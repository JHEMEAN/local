// Lectura en dos pasos (ahorro de tokens) con un cliente de API simulado: no llama a la API real.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const claude = require('../server/claude');
const imagen = require('../server/imagen');

const FOTO = path.join(__dirname, 'fotos', 'hoja-prueba.jpg');
const jpeg = require('jpeg-js');
if (!fs.existsSync(FOTO)) {
  // hoja sintética nítida de 1200×1600 (rayas negras sobre blanco)
  const w = 1200, h = 1600, d = Buffer.alloc(w * h * 4, 255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((y % 40 < 3) || (x % 97 < 2)) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
  fs.writeFileSync(FOTO, jpeg.encode({ data: d, width: w, height: h }, 85).data);
}

function clienteFalso(respuestas) {
  const llamadas = [];
  return {
    llamadas,
    beta: { messages: { create: async (p) => {
      const img = Buffer.from(p.messages[0].content[0].source.data, 'base64');
      const { width, height } = jpeg.decode(img);
      llamadas.push({ esfuerzo: p.output_config.effort, lado: Math.max(width, height) });
      assert.ok(!p.output_config.format, 'no debe usar salida estructurada (la gramática es demasiado grande)');
      const datos = respuestas[llamadas.length - 1];
      const texto = typeof datos === 'string' ? datos : JSON.stringify(datos);
      return { stop_reason: 'end_turn', model: 'claude-sonnet-5-5', usage: { input_tokens: 100 * llamadas.length, output_tokens: 50 }, content: [{ type: 'text', text: texto }] };
    } } },
  };
}
const fila = (confianza) => ({ precio: 23000, cantidad: 2, confianza });

test('Foto clara: se queda con la lectura liviana (imagen pequeña y esfuerzo bajo)', async () => {
  const c = clienteFalso([{ pollos_entregados: [fila('alta'), fila('alta'), fila('media')] }]);
  const r = await claude.leerHoja(FOTO, null, null, { cliente: c, modo: 'economico' });
  assert.deepStrictEqual(r.lectura.pasos, ['economica']);
  assert.strictEqual(c.llamadas.length, 1);
  assert.strictEqual(c.llamadas[0].esfuerzo, 'low');
  assert.strictEqual(c.llamadas[0].lado, 1000);
});

test('Lectura con dudas: se relee en calidad completa y se suman los tokens', async () => {
  const c = clienteFalso([
    { pollos_entregados: [fila('baja'), fila('baja'), fila('alta')] },
    { pollos_entregados: [fila('alta'), fila('alta'), fila('alta')] },
  ]);
  const r = await claude.leerHoja(FOTO, null, null, { cliente: c, modo: 'economico' });
  assert.deepStrictEqual(r.lectura.pasos, ['economica', 'completa']);
  assert.deepStrictEqual(c.llamadas.map((x) => x.esfuerzo), ['low', 'high']);
  assert.strictEqual(c.llamadas[1].lado, 1600);
  assert.strictEqual(r.uso.input_tokens, 100 + 200);
  assert.ok(r.datos.pollos_entregados.every((f) => f.confianza === 'alta'));
});

test('Modo completo: una sola lectura en calidad completa', async () => {
  const c = clienteFalso([{ pollos_entregados: [fila('alta')] }]);
  const r = await claude.leerHoja(FOTO, null, null, { cliente: c, modo: 'completo' });
  assert.deepStrictEqual(r.lectura.pasos, ['completa']);
  assert.strictEqual(c.llamadas[0].esfuerzo, 'high');
});

test('La versión liviana gasta menos tokens de imagen', () => {
  const r = imagen.reducir(fs.readFileSync(FOTO), 1000);
  assert.ok(imagen.tokensImagen(r.ancho, r.alto) < imagen.tokensImagen(1200, 1600) * 0.6);
});

test('El esquema de lectura no tiene tipos unión (la API acepta máximo 16; usamos 0)', () => {
  let uniones = 0;
  const recorrer = (x) => {
    if (Array.isArray(x)) return x.forEach(recorrer);
    if (x && typeof x === 'object') {
      if (x.anyOf || x.oneOf || Array.isArray(x.type)) uniones++;
      Object.values(x).forEach(recorrer);
    }
  };
  recorrer(claude.ESQUEMA);
  assert.strictEqual(uniones, 0);
});

test('Lectura en el formato nuevo (listas de 0 o 1, ceros y textos vacíos) llena igual las casillas', () => {
  const P = require('../shared/plantillas'), C = require('../shared/calculos'), E = require('../shared/escaneo');
  const config = P.configPorDefecto();
  const terminal = config.locales.find((l) => l.id === 'terminal');
  const viejo = require('./fotos/terminal.json');
  const nuevo = JSON.parse(JSON.stringify(viejo));
  nuevo.local_escrito = ''; nuevo.fecha_escrita = '27 Nov 2026';
  for (const k of ['pollos_promedio', 'sobro_ayer', 'recibido_otro_local', 'sobra_enteros_promedio_cantidad', 'pollos_partidos', 'pollos_partidos_a_lo_largo', 'llevado_otros', 'efectivo_contado']) nuevo[k] = nuevo[k] ? [nuevo[k]] : [];
  nuevo.sobra_partido = nuevo.sobra_partido.map((f) => ({ ...f, precio: f.precio ?? 0 }));
  nuevo.ventas_anotadas = nuevo.ventas_anotadas.map((v) => ({ ...v, precio: v.precio ?? 0 }));
  const a = C.calcular(E.aplicar(P.cuentaVacia(config, terminal), viejo).cuenta);
  const b = C.calcular(E.aplicar(P.cuentaVacia(config, terminal), nuevo).cuenta);
  assert.strictEqual(b.venta, 83000);
  assert.strictEqual(b.venta, a.venta);
  assert.strictEqual(b.pollosPartidos, 5);
  assert.strictEqual(b.sobraPartido, a.sobraPartido); // precio 0 = "no escrito": usa el precio configurado
});

test('Respuesta con texto o bloque de código alrededor: se extrae el JSON', () => {
  assert.deepStrictEqual(claude.extraerJSON('Aquí está:\n```json\n{"a": [1]}\n```'), { a: [1] });
  assert.throws(() => claude.extraerJSON('no hay nada'));
});

test('Si la respuesta no es JSON válido se pide una vez más', async () => {
  const c = clienteFalso(['esto no es json', { pollos_entregados: [fila('alta')] }]);
  const r = await claude.leerHoja(FOTO, null, null, { cliente: c, modo: 'completo' });
  assert.strictEqual(c.llamadas.length, 2);
  assert.strictEqual(r.datos.pollos_entregados.length, 1);
});

test('El prompt describe el formato con todas las claves del esquema', () => {
  for (const k of Object.keys(claude.ESQUEMA.properties)) assert.ok(claude.SISTEMA_COMPLETO.includes(`"${k}"`), k);
});

test('Si la IA copia la plantilla con ceros, esas filas se descartan', () => {
  const P = require('../shared/plantillas'), C = require('../shared/calculos'), E = require('../shared/escaneo');
  const config = P.configPorDefecto();
  const plantilla = JSON.parse(claude.SISTEMA_COMPLETO.slice(claude.SISTEMA_COMPLETO.lastIndexOf('\n{') + 1));
  const { cuenta, marcas } = E.aplicar(P.cuentaVacia(config, config.locales.find((l) => l.id === 'mercado')), plantilla);
  assert.deepStrictEqual(marcas, {});
  assert.strictEqual(C.calcular(cuenta).venta, 0);
  assert.ok(cuenta.entregados.filas.every((f) => f.precio > 0));
});

test('Petición a la API: parámetros esperados y sin salida estructurada', () => {
  const p = claude.construirParams(Buffer.from('x'), 'contexto', 'low');
  assert.strictEqual(p.model, 'claude-sonnet-5-5');
  assert.deepStrictEqual(p.output_config, { effort: 'low' });
  assert.strictEqual(p.fallbacks, 'default');
  assert.deepStrictEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.ok(!('temperature' in p) && !('thinking' in p) && !('tools' in p));
  assert.strictEqual(p.messages[0].content[0].source.media_type, 'image/jpeg');
});
