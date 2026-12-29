// Verifica que los cálculos reproducen los resultados del Excel de ejemplo (ejemplo_cuentas.xlsx).
const test = require('node:test');
const assert = require('node:assert');
const P = require('../shared/plantillas');
const C = require('../shared/calculos');

const config = P.configPorDefecto();
const local = (id) => config.locales.find((l) => l.id === id);
const fila = (filas, precio) => filas.find((f) => f.precio === precio);
const prod = (lista, nombre) => lista.find((x) => x.nombre === nombre);
const contar = (arqueo, billetes, monedas) => {
  for (const [d, c] of Object.entries(billetes)) arqueo.billetes.find((b) => b.denominacion === +d).cantidad = c;
  for (const [d, c] of Object.entries(monedas || {})) arqueo.monedas.find((b) => b.denominacion === +d).cantidad = c;
};

function mercado() {
  const c = P.cuentaVacia(config, local('mercado'));
  fila(c.entregados.filas, 20000).cantidad = 6;
  fila(c.entregados.filas, 22000).cantidad = 9;
  fila(c.entregados.filas, 23000).cantidad = 47;
  fila(c.entregados.filas, 24000).cantidad = 3;
  fila(c.sobraEnteros.filas, 20000).cantidad = 2;
  fila(c.sobraEnteros.filas, 22000).cantidad = 3;
  fila(c.sobraEnteros.filas, 23000).cantidad = 4;
  prod(c.sobraPartido, 'Medios pernil de 10').cantidad = 3;
  prod(c.sobraPartido, 'Medios a lo largo de 12').cantidad = 2;
  prod(c.sobraPartido, 'Menudencias').cantidad = 4;
  // lleva al principal los enteros que sobraron (198.000) y, por defecto, todo lo partido (62.000)
  c.envios.find((e) => e.destino === 'principal').enteros = [{ precio: 20000, cantidad: 2 }, { precio: 22000, cantidad: 3 }, { precio: 23000, cantidad: 4 }];
  c.partidos.cantidad = 11.5;
  c.llevadoOtros = 34000;
  c.fueraCaja[0].valor = 47000; c.fueraCaja[1].valor = 23000; c.fueraCaja[2].valor = 76000; c.fueraCaja[3].valor = 5000;
  contar(c.arqueo, { 100000: 1, 50000: 16, 20000: 6, 5000: 4 }, { 1000: 2 });
  return c;
}

test('Mercado: venta 1.223.000 y faltan 30.000', () => {
  const r = C.calcular(mercado());
  assert.strictEqual(r.totalPollos, 1471000);
  assert.strictEqual(r.sobraTotal, 260000);
  assert.strictEqual(r.llevaTotal, 260000);
  assert.strictEqual(r.sobraManana, 0);
  assert.strictEqual(r.venta, 1223000);
  assert.strictEqual(r.fueraCaja, 151000);
  assert.strictEqual(r.debeHaber, 1072000);
  assert.strictEqual(r.hayEfectivo, 1042000);
  assert.strictEqual(r.faltaSobra, -30000);
});

test('Local Principal: venta 2.357.000 y sobran 66.000', () => {
  const c = P.cuentaVacia(config, local('principal'));
  c.entregados.promedio = { precio: 22000, cantidad: 69 };
  prod(c.adicionales, 'Para partir').cantidad = 11;
  prod(c.adicionales, 'Menudencias').cantidad = 14;
  prod(c.adicionales, 'Pechugas').precio = 11000; // precio del Excel de ejemplo
  prod(c.adicionales, 'Pechugas').cantidad = 4;
  prod(c.adicionales, 'Trucha').cantidad = 10;
  c.adicionales.push({ nombre: 'Otros', precio: 149000, cantidad: 1, compra: null, especial: false });
  c.sobroAyer.valor = 367000;
  c.recibido.valor = C.enviadoA(mercado(), 'principal');
  c.sobraEnteros.promedioCantidad = 6;
  const sp = { 'Medios pernil de 10': 1, Cuartos: 1, Alas: 1, Menudencias: 3, Bandejas: 4, Trucha: 9, Bagre: 4, 'Cabezas de pescado': 2 };
  for (const [k, v] of Object.entries(sp)) prod(c.sobraPartido, k).cantidad = v;
  prod(c.sobraPartido, 'Bagre').precio = 15000; // precios del Excel de ejemplo (hoy la configuración tiene otros)
  prod(c.sobraPartido, 'Cabezas de pescado').precio = 7000;
  c.fueraCaja[0].valor = 22000; c.fueraCaja[2].valor = 60000; c.fueraCaja[3].valor = 40000; c.fueraCaja[4].valor = 200000;
  contar(c.arqueo, { 100000: 2, 50000: 32, 20000: 6, 10000: 6, 5000: 15, 2000: 23 });
  const r = C.calcular(c);
  assert.strictEqual(r.totalTraido, 2190000);
  assert.strictEqual(r.totalInicio, 2817000);
  assert.strictEqual(r.sobraPartido, 328000);
  assert.strictEqual(r.sobraTotal, 460000);
  assert.strictEqual(r.venta, 2357000);
  assert.strictEqual(r.debeHaber, 2035000);
  assert.strictEqual(r.hayEfectivo, 2101000);
  assert.strictEqual(r.faltaSobra, 66000);
  assert.strictEqual(C.sobraParaManana(c), 460000);
  assert.deepStrictEqual(C.pendientes(c), []);
});

test('Pollo Terminal: venta 83.000 y cuadra', () => {
  const c = P.cuentaVacia(config, local('terminal'));
  fila(c.entregados.filas, 23000).cantidad = 6;
  fila(c.entregados.filas, 24000).cantidad = 1;
  fila(c.entregados.filas, 25000).cantidad = 1;
  fila(c.sobraEnteros.filas, 24000).cantidad = 1;
  fila(c.sobraEnteros.filas, 25000).cantidad = 1;
  prod(c.sobraPartido, 'Medios pernil de 10').cantidad = 5;
  prod(c.sobraPartido, 'Alas').cantidad = 5;
  prod(c.sobraPartido, 'Menudencias').cantidad = 5;
  c.envios.find((e) => e.destino === 'principal').enteros = [{ precio: 24000, cantidad: 1 }, { precio: 25000, cantidad: 1 }];
  c.partidos.cantidad = 5;
  contar(c.arqueo, { 50000: 1, 10000: 1, 2000: 7 }, { 1000: 9 });
  const r = C.calcular(c);
  assert.strictEqual(r.venta, 83000);
  assert.strictEqual(r.llevaTotal, 124000);
  assert.strictEqual(r.faltaSobra, 0);
});

test('Mecato: arqueo 107.000', () => {
  const c = P.cuentaVacia(config, local('mecato'));
  contar(c.arqueo, { 10000: 3, 5000: 8, 2000: 17 }, { 1000: 3 });
  assert.strictEqual(C.calcular(c).hayEfectivo, 107000);
});

test('Arqueo con total contado directo y ventas después de contar', () => {
  const a = P.arqueoVacio(config);
  a.totalDirecto = 500000; a.ventasDespues[0].valor = 20000;
  assert.strictEqual(C.calcularArqueo(a).total, 520000);
});

test('Cuenta vacía queda marcada con pendientes', () => {
  assert.deepStrictEqual(C.pendientes(P.cuentaVacia(config, local('mercado'))), ['Pollos entregados', 'Sobra del día', 'Sobró ayer', 'Arqueo de caja']);
});

test('Escaneo: busca productos respetando los números y valida totales', () => {
  const E = require('../shared/escaneo');
  const lista = config.precios.mercado.partido;
  const idx = (n) => (E.buscarProducto(lista, n) >= 0 ? lista[E.buscarProducto(lista, n)].nombre : null);
  assert.strictEqual(idx('medios largo 12'), 'Medios a lo largo de 12');
  assert.strictEqual(idx('Medios pernil de 9'), 'Medios pernil de 9');
  assert.strictEqual(idx('pernil 10'), 'Medios pernil de 10');
  assert.strictEqual(idx('menudencia'), 'Menudencias');
  assert.strictEqual(idx('pechuga 11'), 'Pechugas de 11');
  assert.strictEqual(idx('chorizo'), null);
  const lectura = require('./lectura-mercado.json');
  const { cuenta, marcas, validacion } = E.aplicar(P.cuentaVacia(config, local('mercado')), lectura);
  const r = C.calcular(cuenta);
  assert.strictEqual(r.venta, 1223000);
  assert.strictEqual(r.faltaSobra, -30000);
  assert.strictEqual(marcas['sobraEnteros.filas.3.cantidad'], 'baja');
  assert.ok(validacion.every((v) => v.cuadra));
});

// ---------- Fotos reales (transcritas a mano en test/fotos) ----------
const E2 = require('../shared/escaneo');
const foto = (n) => require('./fotos/' + n + '.json');

test('Foto Pollo Terminal: coincide con la hoja del Excel (venta 83.000)', () => {
  const { cuenta, marcas } = E2.aplicar(P.cuentaVacia(config, local('terminal')), foto('terminal'), { escaneoId: 1 });
  const r = C.calcular(cuenta);
  assert.strictEqual(r.totalPollos, 187000);
  assert.strictEqual(prod(cuenta.sobraPartido, 'Medios pernil de 10').cantidad, 5); // "piernas"
  assert.strictEqual(r.sobraTotal, 124000);
  assert.strictEqual(r.venta, 83000);
  assert.ok(marcas['sobraPartido.1.cantidad']); // marcado como leído por la IA
});

test('Foto Mecato: suma las ventas línea por línea (sin la Coca-Cola tachada)', () => {
  const ex = foto('mecato');
  const { cuenta } = E2.aplicar(P.cuentaVacia(config, local('mecato')), ex, { escaneoId: 2 });
  const r = C.calcular(cuenta);
  assert.strictEqual(r.tipo, 'tienda');
  assert.strictEqual(cuenta.ventas.length, ex.ventas_tienda.length);
  assert.strictEqual(r.venta, ex.ventas_tienda.reduce((s, v) => s + v.valor, 0));
});

test('Mercado en dos fotos: se suman, los cortes a lo largo cuentan 0,5 y no se aplica dos veces', () => {
  let c = P.cuentaVacia(config, local('mercado'));
  c = E2.aplicar(c, foto('mercado-1'), { escaneoId: 3 }).cuenta;
  const r2 = E2.aplicar(c, foto('mercado-2'), { escaneoId: 4 });
  c = r2.cuenta;
  assert.strictEqual(fila(c.entregados.filas, 25000).cantidad, 9); // 4 + 4 + 1 en dos listas
  assert.strictEqual(fila(c.entregados.filas, 23000).cantidad, 24); // 5 + 5 + 14
  assert.strictEqual(c.partidos.cantidad, 4.5);
  assert.strictEqual(fila(c.sobraEnteros.filas, 23000).cantidad, 3);
  assert.strictEqual(prod(c.sobraPartido, 'Medios pernil de 10').cantidad, 3);
  assert.strictEqual(prod(c.sobraPartido, 'Pechugas de 12').cantidad, 3); // "pechugas" sin tamaño = la de 12
  const i12 = c.sobraPartido.findIndex((x) => x.nombre === 'Pechugas de 12');
  assert.strictEqual(r2.marcas[`sobraPartido.${i12}.cantidad`], 'media'); // queda con la confianza que dio la lectura
  const r = C.calcular(c);
  assert.strictEqual(r.fueraCaja, 67000 + 225000);
  assert.strictEqual(r.adicionalCaja, 105000);
  const otra = E2.aplicar(c, foto('mercado-2'), { escaneoId: 4 });
  assert.ok(otra.repetido);
  assert.strictEqual(fila(otra.cuenta.sobraEnteros.filas, 23000).cantidad, 3);
});

test('No se aceptan valores negativos, salvo deudas o préstamos', () => {
  const ex = { pollos_entregados: [{ precio: 23000, cantidad: -2, confianza: 'alta' }], fuera_caja: [{ concepto: 'Nequi', valor: -5000, confianza: 'alta' }], dinero_adicional: [{ concepto: 'Préstamo a Juan', valor: -20000, confianza: 'alta' }] };
  const { cuenta, avisos } = E2.aplicar(P.cuentaVacia(config, local('mercado')), ex);
  assert.strictEqual(fila(cuenta.entregados.filas, 23000).cantidad, null);
  assert.strictEqual(cuenta.fueraCaja[0].valor, null);
  assert.ok(cuenta.adicionalCaja.some((x) => x.valor === -20000));
  assert.strictEqual(avisos.length, 2);
});

test('Ganancia por local resta los gastos fijos (Grupo 2 compartido)', () => {
  const cuentas = [
    { local: 'mercado', fecha: '2026-11-27', datos: (() => { const c = P.cuentaVacia(config, local('mercado')); fila(c.entregados.filas, 23000).cantidad = 10; return c; })() },
    { local: 'terminal', fecha: '2026-11-27', datos: E2.aplicar(P.cuentaVacia(config, local('terminal')), foto('terminal')).cuenta },
    { local: 'mecato', fecha: '2026-11-27', datos: E2.aplicar(P.cuentaVacia(config, local('mecato')), foto('mecato')).cuenta },
  ];
  const a = C.analizar(cuentas, config);
  const g = C.conGastos(a, [
    { unidad: 'mercado', locales: ['mercado'], total: 100000, items: [] },
    { unidad: 'g2', locales: ['terminal', 'mecato'], total: 50000, items: [] },
  ]);
  const g2 = g.gananciaPorUnidad.find((u) => u.unidad === 'g2');
  assert.strictEqual(g2.venta, 83000 + 97400);
  // costo del pollo: vendidos × 20.000. Terminal: 8 entregados − 2 que sobraron = 6, menos lo partido que
  // se lleva al Principal (toda la sobra, por defecto) en pollos equivalentes; Mercado: 10.
  const rt = C.calcular(cuentas[1].datos);
  const vendidosT = Math.round((6 - rt.sobraPartido / (23600 + 4000)) * 10) / 10;
  assert.strictEqual(g2.costo, vendidosT * 20000);
  assert.strictEqual(g2.ganancia, 83000 + 97400 - vendidosT * 20000 - 50000);
  assert.strictEqual(g.gananciaPorUnidad.find((u) => u.unidad === 'mercado').ganancia, 230000 - 10 * 20000 - 100000);
  assert.strictEqual(g.ganancia, a.venta - a.costo - 150000);
});

test('Envíos a varios locales: Mercado manda al Principal y al Terminal; el Terminal lo recibe', () => {
  const m = P.cuentaVacia(config, local('mercado'));
  fila(m.entregados.filas, 23000).cantidad = 20;
  fila(m.sobraEnteros.filas, 23000).cantidad = 5;
  prod(m.sobraPartido, 'Alas').cantidad = 10; // 30.000 de partido → por defecto al principal
  m.envios.find((e) => e.destino === 'terminal').enteros = [{ precio: 23000, cantidad: 3 }];
  const r = C.calcular(m);
  assert.strictEqual(C.enviadoA(m, 'principal'), 30000);
  assert.strictEqual(C.enviadoA(m, 'terminal'), 69000);
  assert.strictEqual(r.sobraManana, r.sobraTotal - 99000);
  assert.strictEqual(r.venta, 20 * 23000 - (5 * 23000 + 30000)); // los envíos no cambian la venta: salen de la sobra
  const t = P.cuentaVacia(config, local('terminal'));
  t.recibido.valor = C.enviadoA(m, 'terminal');
  assert.strictEqual(C.calcular(t).totalInicio, 69000);
});

test('Precio promedio por defecto 23.600 y "VENTA" anotada para comparar', () => {
  const t = E2.aplicar(P.cuentaVacia(config, local('terminal')), foto('terminal')).cuenta;
  assert.strictEqual(t.entregados.promedio.precio, 23600);
  assert.strictEqual(C.calcular(t).pollosVendidos, 1); // 8 entregados − 2 sobrantes − 5 partidos = "1 pollo 23" de la hoja
});

test('Cuenta guardada con el formato anterior ("lleva") se convierte a envíos', () => {
  const vieja = P.cuentaVacia(config, local('mercado'));
  delete vieja.envios;
  vieja.lleva = { partido: null, enteros: 198000 };
  prod(vieja.sobraPartido, 'Menudencias').cantidad = 4;
  P.normalizarCuenta(vieja, config, local('mercado'));
  assert.strictEqual(C.enviadoA(vieja, 'principal'), 8000 + 198000);
  assert.ok(vieja.envios.some((e) => e.destino === 'terminal'));
});

test('Envíos anotados en la hoja se asignan al destino correcto', () => {
  const ex = { envios: [
    { destino_escrito: 'al terminal', pollos: [{ precio: 23000, cantidad: 3, confianza: 'alta' }], piezas: [{ nombre: 'alas', precio: null, cantidad: 4, confianza: 'alta' }], partido_valor: null, valor: null, confianza: 'alta' },
    { destino_escrito: 'Principal', pollos: [], piezas: [], partido_valor: null, valor: 50000, confianza: 'media' },
    { destino_escrito: 'Bodega', pollos: [], piezas: [], partido_valor: 1000, valor: null, confianza: 'alta' },
  ] };
  const { cuenta, avisos } = E2.aplicar(P.cuentaVacia(config, local('mercado')), ex, { locales: config.locales });
  assert.strictEqual(C.enviadoA(cuenta, 'terminal'), 3 * 23000 + 4 * 3000);
  assert.strictEqual(C.enviadoA(cuenta, 'principal'), 50000); // sin sobra partido: solo el valor anotado
  assert.ok(avisos.some((a) => a.includes('Bodega')));
});

test('Pescado: venta = ayer + traído − sobra; kilos de la factura con el precio por kilo', () => {
  const c = P.cuentaVacia(config, local('principal'));
  const trucha = prod(c.adicionales, 'Trucha');
  trucha.cantidad = 10; trucha.compra = 20000; // 22.000 venta, 20.000 compra por kilo
  prod(c.sobraPartido, 'Trucha').cantidad = 2;
  c.pescadoAyer.valor = 44000;
  c.facturasPescado = [{ pescado: 'Trucha', valor: 200000 }];
  const r = C.calcular(c);
  assert.strictEqual(r.pescado.venta, 44000 + 220000 - 44000);
  assert.strictEqual(r.pescado.ganancia, 220000 - 200000);
  assert.strictEqual(r.pescado.facturas[0].kilos, 10); // 200.000 / 20.000
  assert.strictEqual(C.costoEstimado(c, null).total, 200000); // el pescado se costea solo con la factura
});

test('Ahorro: 230.000 de lunes a viernes y 280.000 sábados y domingos', () => {
  assert.strictEqual(C.ahorroDelDia('2026-11-23', config.ahorro), 230000); // lunes
  assert.strictEqual(C.ahorroDelDia('2026-11-27', config.ahorro), 230000); // viernes
  assert.strictEqual(C.ahorroDelDia('2026-11-28', config.ahorro), 280000); // sábado
  assert.strictEqual(C.ahorroDelDia('2026-11-29', config.ahorro), 280000); // domingo
});

test('Cierre definitivo: billetes de 100k+50k y 20k+10k de los 3 grupos (arqueos del Excel)', () => {
  const dia = {};
  const arq = (id, b) => { const c = P.cuentaVacia(config, local(id)); contar(c.arqueo, b); dia[id] = c; };
  arq('principal', { 100000: 2, 50000: 32, 20000: 6, 10000: 6, 5000: 15, 2000: 23 });
  arq('mercado', { 100000: 1, 50000: 16, 20000: 6, 5000: 4 });
  arq('terminal', { 50000: 1, 10000: 1, 2000: 7 });
  arq('mecato', { 10000: 3, 5000: 8, 2000: 17 });
  const k = C.cierreDefinitivo(dia, config, '2026-11-28');
  assert.deepStrictEqual(k.conteo, { 100000: 3, 50000: 49, 20000: 12, 10000: 10 });
  assert.strictEqual(k.altos, 3 * 100000 + 49 * 50000);
  assert.strictEqual(k.bajos, 12 * 20000 + 10 * 10000);
  assert.strictEqual(k.sumaAltosBajos, k.altos + k.bajos);
  assert.strictEqual(k.efectivo, 2101000 + 1040000 + 74000 + 104000);
  assert.strictEqual(k.ahorro, 280000);
  assert.deepStrictEqual(k.grupos.map((g) => g.nombre), ['Mercado', 'Terminal', 'Principal']);
});

test('Pollos vendidos del período: quedaron ayer + entregados + recibidos − sobra (los envíos pasan de un local a otro)', () => {
  const m1 = P.cuentaVacia(config, local('mercado'));
  fila(m1.entregados.filas, 23000).cantidad = 30;
  fila(m1.sobraEnteros.filas, 23000).cantidad = 8;
  m1.envios.find((e) => e.destino === 'terminal').enteros = [{ precio: 23000, cantidad: 5 }]; // quedan 3 en el Mercado
  const t1 = P.cuentaVacia(config, local('terminal'));
  fila(t1.entregados.filas, 23000).cantidad = 10;
  fila(t1.sobraEnteros.filas, 23000).cantidad = 4; // incluye los 5 que llegaron del Mercado
  const m2 = P.cuentaVacia(config, local('mercado'));
  fila(m2.entregados.filas, 23000).cantidad = 20;
  fila(m2.sobraEnteros.filas, 23000).cantidad = 2;
  const v = C.pollosVendidosPorLocal([
    { local: 'mercado', fecha: '2026-11-02', datos: m1 }, { local: 'terminal', fecha: '2026-11-02', datos: t1 },
    { local: 'mercado', fecha: '2026-11-03', datos: m2 },
  ], { mercado: 1 });
  assert.strictEqual(v.mercado, (1 + 30 - 8) + (3 + 20 - 2)); // 23 + 21
  assert.strictEqual(v.terminal, 0 + 10 + 5 - 4); // 11
  // en total: 1 que había + 60 entregados − 2 que quedan en el Mercado − 4 en el Terminal = 55
  assert.strictEqual(v.mercado + v.terminal, 1 + 60 - 2 - 4);
  assert.strictEqual(config.precios.mercado.costoPollo, 20000);
  assert.strictEqual(prod(config.precios.principal.adicionales, 'Bagre').compra, 10000);
});

test('Cierre: venta de los 3 grupos, Nequi, fiado, Irma y su suma; "Irma" es casilla fija', () => {
  const dia = {};
  for (const id of ['mercado', 'terminal', 'mecato', 'principal']) dia[id] = P.cuentaVacia(config, local(id));
  const caja = (id, concepto, valor) => { const x = dia[id].fueraCaja.find((f) => f.concepto === concepto && f.valor === null); x.valor = valor; };
  assert.ok(dia.mercado.fueraCaja.some((x) => x.concepto === 'Irma'));
  assert.ok(dia.mecato.fueraCaja.some((x) => x.concepto === 'Irma'));
  caja('mercado', 'Nequi', 47000); caja('mercado', 'Nequi', 23000); caja('mercado', 'Fiado', 76000); caja('mercado', 'Irma', 50000);
  caja('mecato', 'Nequi', 5000); caja('principal', 'Irma', 100000); caja('principal', 'Fiado', 60000);
  fila(dia.mercado.entregados.filas, 23000).cantidad = 10;
  dia.mecato.ventas = [{ producto: 'Agua', cantidad: 1, valor: 2500 }];
  const k = C.cierreDefinitivo(dia, config, '2026-11-30');
  assert.strictEqual(k.nequi, 75000);
  assert.strictEqual(k.fiado, 136000);
  assert.strictEqual(k.irma, 150000);
  assert.strictEqual(k.nequiFiadoIrma, 75000 + 136000 + 150000);
  assert.strictEqual(k.venta, 230000 + 2500);
  // una cuenta guardada antes de la v7 recibe la casilla Irma
  const vieja = P.cuentaVacia(config, local('terminal'));
  vieja.fueraCaja = vieja.fueraCaja.filter((x) => x.concepto !== 'Irma');
  P.normalizarCuenta(vieja, config, local('terminal'));
  assert.ok(vieja.fueraCaja.some((x) => x.concepto === 'Irma'));
});

test('5 casillas de Nequi fijas en todos los locales (también en cuentas guardadas antes)', () => {
  for (const id of ['mercado', 'terminal', 'mecato', 'principal']) {
    const c = P.cuentaVacia(config, local(id));
    assert.strictEqual(c.fueraCaja.filter((x) => x.concepto === 'Nequi').length, 5, id);
  }
  const vieja = P.cuentaVacia(config, local('mercado'));
  vieja.fueraCaja = [{ concepto: 'Nequi', valor: 47000 }, { concepto: 'Fiado', valor: 1000 }, { concepto: 'Irma', valor: null }];
  P.normalizarCuenta(vieja, config, local('mercado'));
  assert.deepStrictEqual(vieja.fueraCaja.map((x) => x.concepto), ['Nequi', 'Nequi', 'Nequi', 'Nequi', 'Nequi', 'Fiado', 'Irma']);
  assert.strictEqual(vieja.fueraCaja[0].valor, 47000);
  assert.ok(config.locales.every((l) => /^#[0-9a-f]{6}$/i.test(l.color)));
});

test('Mercado y Terminal no retoman "sobró ayer": los pollos que sobraron vienen en la lista de entregados', () => {
  assert.strictEqual(local('principal').arrastraSobra, true);
  assert.strictEqual(local('mercado').arrastraSobra, false);
  assert.strictEqual(local('terminal').arrastraSobra, false);
  const d1 = P.cuentaVacia(config, local('mercado'));
  fila(d1.entregados.filas, 23000).cantidad = 30; fila(d1.sobraEnteros.filas, 23000).cantidad = 4;
  const d2 = P.cuentaVacia(config, local('mercado'));
  fila(d2.entregados.filas, 23000).cantidad = 24; // incluye los 4 que sobraron ayer
  fila(d2.sobraEnteros.filas, 23000).cantidad = 2;
  d2.sobroAyer = { valor: null, manual: false, noAplica: true };
  assert.ok(!C.pendientes(d2).includes('Sobró ayer'));
  const v = C.pollosVendidosPorLocal([{ local: 'mercado', fecha: '2026-11-02', datos: d1 }, { local: 'mercado', fecha: '2026-11-03', datos: d2 }], { mercado: 5 }, ['mercado']);
  assert.strictEqual(v.mercado, (30 - 4) + (24 - 2)); // no se cuentan dos veces los 4 que sobraron
});

test('Un local nuevo sin unidad de gastos igual entra en la ganancia, y un producto agregado en el día aparece en productos', () => {
  const cfg2 = JSON.parse(JSON.stringify(config));
  cfg2.locales.push({ id: 'nuevo', nombre: 'Local Nuevo', tipo: 'satelite', grupo: 'gm', activo: true, enviaA: [], arrastraSobra: false });
  cfg2.precios.nuevo = JSON.parse(JSON.stringify(cfg2.precios.mercado));
  const c = P.cuentaVacia(cfg2, cfg2.locales.find((l) => l.id === 'nuevo'));
  fila(c.entregados.filas, 23000).cantidad = 2;
  c.adicionales.push({ nombre: 'Huevos', precio: 15000, cantidad: 3, nuevo: true });
  const a = C.conGastos(C.analizar([{ local: 'nuevo', fecha: '2026-12-01', datos: c }], cfg2), []);
  assert.ok(a.gananciaPorUnidad.some((u) => u.locales.includes('nuevo') && u.venta === 46000 + 45000));
  assert.ok(a.productos.some((p) => p.nombre === 'Huevos' && p.traido === 3));
});

test('Pechugas: en la sobra partido solo quedan la de 11 (11.000) y la de 12 (12.000); "Pago de fiado"', () => {
  for (const id of ['mercado', 'terminal', 'principal']) {
    const pech = config.precios[id].partido.filter((x) => /^pechugas? de/i.test(x.nombre));
    assert.deepStrictEqual(pech.map((x) => [x.nombre, x.precio]), [['Pechugas de 11', 11000], ['Pechugas de 12', 12000]], id);
  }
  const c = P.cuentaVacia(config, local('mercado'));
  assert.strictEqual(c.adicionalCaja[0].concepto, 'Pago de fiado');
  const vieja = P.cuentaVacia(config, local('mercado'));
  vieja.adicionalCaja[0].concepto = 'Abono de fiado';
  P.normalizarCuenta(vieja, config, local('mercado'));
  assert.strictEqual(vieja.adicionalCaja[0].concepto, 'Pago de fiado');
});

test('Ganancia del Mercado: el costo usa los precios de compra de Configuración aunque la cuenta se haya creado antes', () => {
  const c = P.cuentaVacia(config, local('mercado'));
  // filas libres de "Partido y adicionales que se llevaron", escritas a mano sin precio de compra
  Object.assign(c.adicionales[0], { nombre: 'Trucha', precio: 22000, cantidad: 3 });
  Object.assign(c.adicionales[1], { nombre: 'Bagre', precio: 12000, cantidad: 2 });
  const precios = config.precios.mercado; // compra: trucha 20.000 y bagre 10.000 por kilo
  const co = C.costoEstimado(c, precios);
  assert.strictEqual(co.total, 3 * 20000 + 2 * 10000);
  assert.ok(co.cubierto);
  const r = C.calcular(c, precios);
  assert.strictEqual(r.pescado.costo, 80000);
  assert.strictEqual(r.pescado.ganancia, r.pescado.venta - 80000);
  // con factura, el costo de ese pescado es la factura (no se cuenta dos veces)
  c.facturasPescado = [{ pescado: 'Trucha', valor: 70000 }];
  assert.strictEqual(C.costoEstimado(c, precios).total, 70000 + 2 * 10000);
  // en el análisis también
  const a = C.analizar([{ local: 'mercado', fecha: '2026-12-01', datos: c }], config);
  assert.strictEqual(a.porLocal.find((l) => l.id === 'mercado').costo, 70000 + 20000);
});

test('Cambios de Configuración llegan a la cuenta ya creada: filas sin cantidad toman el precio nuevo, las llenas no cambian', () => {
  const cfg2 = JSON.parse(JSON.stringify(config));
  const c = P.cuentaVacia(cfg2, local('mercado'));
  prod(c.sobraPartido, 'Alas').cantidad = 4; // ya usada: conserva su precio del día
  Object.assign(c.adicionales[0], { nombre: 'Trucha', precio: 22000, cantidad: 2 });
  // después se cambia la configuración
  prod(cfg2.precios.mercado.partido, 'Alas').precio = 3500;
  prod(cfg2.precios.mercado.partido, 'Menudencias').precio = 2500;
  cfg2.precios.mercado.partido.push({ nombre: 'Rabadillas', precio: 1500, compra: null, especial: false, alias: [] });
  cfg2.precios.mercado.cobroPartido = 5000;
  cfg2.precios.mercado.pollos.push(36000);
  P.sincronizarConConfig(c, cfg2, local('mercado'));
  assert.strictEqual(prod(c.sobraPartido, 'Alas').precio, 3000);
  assert.strictEqual(prod(c.sobraPartido, 'Alas').cantidad, 4);
  assert.strictEqual(prod(c.sobraPartido, 'Menudencias').precio, 2500);
  assert.ok(prod(c.sobraPartido, 'Rabadillas'));
  assert.strictEqual(c.partidos.cobro, 5000);
  assert.ok(c.entregados.filas.some((f) => f.precio === 36000));
  // filas libres: la escrita se conserva y quedan 3 filas en total (2 en blanco)
  assert.strictEqual(c.adicionales.length, 3);
  assert.strictEqual(c.adicionales[0].nombre, 'Trucha');
  assert.ok(c.adicionales.slice(1).every((f) => f.nombre === '' && f.precio === null && f.cantidad === null));
});

test('Mercado y Terminal Pollo: "Partido y adicionales" con 3 filas libres en blanco; orden del Terminal Pollo', () => {
  for (const id of ['mercado', 'terminal']) {
    const c = P.cuentaVacia(config, local(id));
    assert.strictEqual(c.adicionales.length, 3, id);
    assert.ok(c.adicionales.every((f) => f.nombre === '' && f.precio === null && f.cantidad === null && f.nuevo), id);
  }
  assert.ok(P.cuentaVacia(config, local('principal')).adicionales.length > 3); // el Principal conserva su lista
  assert.deepStrictEqual(local('terminal').ordenSecciones.slice(0, 3), ['entregados', 'sobraEnteros', 'sobraPartido']);
  // la IA usa una fila libre en vez de agregar otra
  const { cuenta } = E2.aplicar(P.cuentaVacia(config, local('mercado')), { adicionales: [{ nombre: 'Trucha', precio: 22000, cantidad: 4, confianza: 'alta' }] });
  assert.strictEqual(cuenta.adicionales.length, 3);
  assert.strictEqual(cuenta.adicionales[0].nombre, 'Trucha');
  assert.strictEqual(C.costoEstimado(cuenta, config.precios.mercado).total, 4 * 20000);
});

test('Precios del pescado: bagre compra 10.000 / venta 12.000; cabezas compra 4.500 / venta 8.000', () => {
  for (const id of ['mercado', 'terminal', 'principal']) {
    for (const lista of ['adicionales', 'partido']) {
      const b = prod(config.precios[id][lista], 'Bagre');
      if (b) assert.deepStrictEqual([b.precio, b.compra], [12000, 10000], `${id} ${lista} bagre`);
      const k = prod(config.precios[id][lista], 'Cabezas de pescado');
      if (k) assert.deepStrictEqual([k.precio, k.compra], [8000, 4500], `${id} ${lista} cabezas`);
    }
  }
  // una factura de cabezas de 45.000 son 10 kilos
  const c = P.cuentaVacia(config, local('principal'));
  c.facturasPescado = [{ pescado: 'Cabezas de pescado', valor: 45000 }];
  assert.strictEqual(C.calcular(c, config.precios.principal).pescado.facturas[0].kilos, 10);
});

test('Gastos fijos mensuales por defecto de cada local', () => {
  const tot = (u) => config.gastosPorDefecto[u].reduce((t, x) => t + x.valor, 0);
  assert.strictEqual(tot('mercado'), 140000 + 600000 + 200000 + 150000);
  assert.strictEqual(tot('g2'), 600000 + 500000 + 100000 + 150000);
  assert.strictEqual(tot('principal'), 800000 + 500000 + 350000 + 200000);
});

test('Ganancia neta mensual: Principal suma pollo + pescado, Terminal suma pollo + mecato', () => {
  const pr = P.cuentaVacia(config, local('principal'));
  fila(pr.entregados.filas, 23000).cantidad = 10;
  prod(pr.adicionales, 'Trucha').cantidad = 5; // pescado: 5 × 22.000, costo 5 × 20.000
  const te = P.cuentaVacia(config, local('terminal'));
  fila(te.entregados.filas, 24000).cantidad = 4;
  const me = P.cuentaVacia(config, local('mecato'));
  me.ventas = [{ producto: 'Agua', cantidad: 2, valor: 5000 }];
  const cuentas = [{ local: 'principal', fecha: '2026-12-01', datos: pr }, { local: 'terminal', fecha: '2026-12-01', datos: te }, { local: 'mecato', fecha: '2026-12-01', datos: me }];
  const gastos = config.unidadesGasto.map((u) => ({ unidad: u.id, nombre: u.nombre, locales: u.locales, total: config.gastosPorDefecto[u.id].reduce((t, x) => t + x.valor, 0), items: config.gastosPorDefecto[u.id] }));
  const a = C.conGastos(C.analizar(cuentas, config), gastos);
  const P1 = a.gananciaPorUnidad.find((u) => u.unidad === 'principal');
  assert.strictEqual(P1.ventaPollo, 230000);
  assert.strictEqual(P1.ventaPescado, 110000);
  assert.strictEqual(P1.costoPollo, 10 * 20000);
  assert.strictEqual(P1.costoPescado, 5 * 20000);
  assert.strictEqual(P1.ganancia, 230000 + 110000 - 200000 - 100000 - 1850000);
  const T = a.gananciaPorUnidad.find((u) => u.unidad === 'g2');
  assert.strictEqual(T.ventaPollo, 96000);
  assert.strictEqual(T.ventaMecato, 5000);
  assert.strictEqual(T.ganancia, 96000 + 5000 - 4 * 20000 - 1350000);
});

test('Terminal Pollo: por defecto toda la sobra va al Local Principal, con su costo', () => {
  const t = P.cuentaVacia(config, local('terminal'));
  fila(t.entregados.filas, 23000).cantidad = 10;
  fila(t.sobraEnteros.filas, 23000).cantidad = 2;
  prod(t.sobraPartido, 'Alas').cantidad = 10; // 30.000 de partido
  const r = C.calcular(t);
  const e = r.envios.find((x) => x.destino === 'principal');
  assert.strictEqual(e.valor, 2 * 23000 + 30000);
  assert.strictEqual(e.pollos, 2);
  assert.strictEqual(r.sobraManana, 0);
  assert.strictEqual(C.enviadoA(t, 'principal'), 76000);
  // si se escribe algo en el envío, manda lo escrito
  const t2 = JSON.parse(JSON.stringify(t));
  t2.envios[0].partido = 10000;
  assert.strictEqual(C.enviadoA(t2, 'principal'), 10000);
  // los costos: el Terminal no paga lo partido que vende el Principal
  const p = P.cuentaVacia(config, local('principal'));
  const v = C.pollosVendidosPorLocal([{ local: 'terminal', fecha: '2026-12-01', datos: t }, { local: 'principal', fecha: '2026-12-01', datos: p }], {}, ['terminal'], config.precios);
  const eq = Math.round((30000 / 27600) * 10) / 10;
  assert.strictEqual(v.terminal, Math.round((8 - 30000 / 27600) * 10) / 10);
  assert.strictEqual(v.principal, Math.round((2 + 30000 / 27600) * 10) / 10); // los 2 enteros + el partido
  assert.ok(Math.abs(v.terminal + v.principal - 10) < 0.11 && eq > 1);
});

test('Falta/sobra del análisis solo cuenta los días con la caja contada', () => {
  const c1 = P.cuentaVacia(config, local('mercado'));
  fila(c1.entregados.filas, 23000).cantidad = 10; // venta 230.000, sin contar la caja
  const c2 = JSON.parse(JSON.stringify(c1));
  c2.arqueo.totalDirecto = 220000; // faltan 10.000
  assert.strictEqual(C.calcular(c1).cajaContada, false);
  const a = C.analizar([{ local: 'mercado', fecha: '2026-12-01', datos: c1 }, { local: 'mercado', fecha: '2026-12-02', datos: c2 }], config);
  assert.strictEqual(a.faltaSobra, -10000);
  assert.strictEqual(a.sinCaja, 1);
  assert.strictEqual(a.venta, 460000);
});

test('Mecato: casilla de "Pagado en facturas" en dinero sacado de caja', () => {
  const m = P.cuentaVacia(config, local('mecato'));
  assert.ok(m.fueraCaja.some((x) => x.concepto === 'Pagado en facturas'));
  m.ventas.push({ producto: 'Gaseosa', valor: 50000 });
  m.fueraCaja.find((x) => x.concepto === 'Pagado en facturas').valor = 20000;
  const r = C.calcular(m);
  assert.strictEqual(r.venta, 50000);
  assert.strictEqual(r.debeHaber, 30000);
  assert.strictEqual(C.tipoCaja('Pagado en facturas'), 'facturas');
});
