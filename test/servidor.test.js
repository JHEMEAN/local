// El celular entra desde otra dirección de la red: debe poder usar /api/movil con el token,
// y NO debe poder abrir la interfaz ni la API del PC.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const ipRed = Object.values(os.networkInterfaces()).flat().find((i) => i && (i.family === 'IPv4' || i.family === 4) && !i.internal);

test('Celular en la red local: lista de locales y envío de foto con el token; PC protegido', { skip: !ipRed && 'sin IP de red en este equipo' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  process.env.PF_DATOS = dir;
  process.env.PF_ENV = path.join(dir, '.env');
  const { iniciar } = require('../server/index.js');
  const srv = await iniciar({ puerto: 3399 });
  try {
    const local = 'http://127.0.0.1:3399', red = `http://${ipRed.address}:3399`;
    const { token } = await (await fetch(local + '/api/conexion')).json();
    const info = await fetch(`${red}/api/movil/info?t=${token}`);
    assert.strictEqual(info.status, 200);
    assert.ok((await info.json()).locales.length >= 4);
    const foto = await fetch(`${red}/api/movil/escaneo?t=${token}`, { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-local': 'mercado' }, body: fs.readFileSync(path.join(__dirname, 'fotos', 'hoja-prueba.jpg')) });
    assert.strictEqual(foto.status, 200);
    assert.strictEqual((await fetch(`${red}/api/movil/info`)).status, 401); // sin token
    assert.strictEqual((await fetch(`${red}/api/config`)).status, 403); // API del PC
    assert.strictEqual((await fetch(`${red}/`)).status, 403); // interfaz del PC
    assert.strictEqual((await fetch(`${red}/scan?t=${token}`)).status, 200);
    assert.strictEqual((await fetch(`${red}/vendor/jscanify.js`)).status, 200);
  } finally {
    await srv.cerrar();
  }
});

test('Todo lo que se guarda sigue ahí después de reiniciar la app (cuenta, configuración, gastos, notas)', async () => {
  if (!process.env.PF_DATOS) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
    process.env.PF_DATOS = dir; process.env.PF_ENV = path.join(dir, '.env');
  }
  const { iniciar } = require('../server/index.js');
  const base = 'http://127.0.0.1:3398';
  const j = async (ruta, opciones) => { const r = await fetch(base + ruta, opciones); return { status: r.status, cuerpo: await r.json() }; };
  const enviar = (metodo, ruta, cuerpo) => j(ruta, { method: metodo, headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });

  let srv = await iniciar({ puerto: 3398 });
  try {
    const dia = (await j('/api/dia/2026-12-01')).cuerpo;
    const t = dia.cuentas.terminal.datos;
    assert.ok(t.fueraCaja.some((x) => x.concepto === 'Pagado en facturas'), 'Terminal Pollo trae "Pagado en facturas"');
    t.entregados.filas.find((f) => f.precio === 23000).cantidad = 7;
    t.fueraCaja.find((x) => x.concepto === 'Pagado en facturas').valor = 85000;
    t.fueraCaja.push({ concepto: 'Préstamo a Juan', valor: 10000 }); // casilla agregada en el día
    t.costos.push({ concepto: 'Gas', valor: 30000 });
    assert.strictEqual((await enviar('PUT', '/api/cuenta/terminal/2026-12-01', { datos: t })).status, 200);
    // guardado al cerrar la ventana (sendBeacon usa POST)
    const m = dia.cuentas.mercado.datos;
    m.entregados.filas.find((f) => f.precio === 22000).cantidad = 3;
    assert.strictEqual((await enviar('POST', '/api/cuenta/mercado/2026-12-01', { datos: m })).status, 200);
    const cfg = (await j('/api/config')).cuerpo;
    cfg.ahorro.semana = 250000;
    assert.strictEqual((await enviar('PUT', '/api/config', cfg)).status, 200);
    assert.strictEqual((await enviar('PUT', '/api/gastos/2026-12/g2', { items: [{ concepto: 'Arriendo', valor: 900000 }, { concepto: 'Internet', valor: 80000 }] })).status, 200);
    assert.strictEqual((await enviar('POST', '/api/notas', { fecha: '2026-12-01', texto: 'Revisar la nevera' })).status, 200);
  } finally { await srv.cerrar(); }

  srv = await iniciar({ puerto: 3398 }); // "reinicio" de la app: lee la base desde el disco
  try {
    const dia = (await j('/api/dia/2026-12-01')).cuerpo;
    assert.ok(dia.cuentas.terminal.guardada);
    assert.strictEqual(dia.cuentas.terminal.datos.entregados.filas.find((f) => f.precio === 23000).cantidad, 7);
    assert.strictEqual(dia.cuentas.mercado.datos.entregados.filas.find((f) => f.precio === 22000).cantidad, 3);
    assert.strictEqual(dia.cierre.facturas, 85000);
    assert.strictEqual(dia.cierre.otrosCaja, 10000);
    assert.strictEqual(dia.cierre.totalFueraCaja, 95000);
    assert.strictEqual((await j('/api/config')).cuerpo.ahorro.semana, 250000);
    assert.ok(dia.notas.some((n) => n.texto === 'Revisar la nevera'));
    const a = (await j('/api/analisis?desde=2026-12-01&hasta=2026-12-31')).cuerpo;
    assert.strictEqual(a.cajaTipos.facturas, 85000);
    assert.ok(a.fueraCajaPorConcepto.some((x) => x.concepto === 'Préstamo a Juan' && x.tipo === 'otros'));
    assert.ok(a.costosPorConcepto.some((x) => x.concepto === 'Gas' && x.valor === 30000));
    assert.ok(a.gastosPorConcepto.some((x) => x.concepto === 'Internet'));
    assert.ok(!fs.existsSync(path.join(process.env.PF_DATOS, 'puntofresco.sqlite.tmp')));
  } finally { await srv.cerrar(); }
});

test('Análisis: el mes usa los gastos por defecto (ganancia neta); la semana no resta gastos (ganancia bruta)', async () => {
  const { iniciar } = require('../server/index.js');
  const srv = await iniciar({ puerto: 3397 });
  try {
    const j = async (r) => (await fetch('http://127.0.0.1:3397' + r)).json();
    const mes = await j('/api/analisis?desde=2027-01-01&hasta=2027-01-31&modo=mes');
    assert.strictEqual(mes.mensual, true);
    const u = (id) => mes.gananciaPorUnidad.find((x) => x.unidad === id);
    // Mercado y Principal no tienen gastos guardados: usan los valores por defecto
    assert.ok(u('mercado').porDefecto && u('principal').porDefecto);
    assert.strictEqual(u('mercado').totalMes, 1090000);
    assert.strictEqual(u('principal').totalMes, 1850000);
    // mes sin días registrados: no se resta nada todavía (los gastos van por los días registrados)
    assert.strictEqual(u('mercado').total, 0);
    assert.strictEqual(mes.mesIncompleto, true);
    // el Terminal tiene gastos guardados en diciembre (otra prueba): enero copia el último mes guardado
    assert.strictEqual(u('g2').totalMes, 980000);
    assert.ok(u('g2').estimado && !u('g2').porDefecto);
    const sem = await j('/api/analisis?desde=2027-01-04&hasta=2027-01-10&modo=semana');
    assert.strictEqual(sem.mensual, false);
    assert.strictEqual(sem.gastos, 0);
  } finally { await srv.cerrar(); }
});
