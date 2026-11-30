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
      const datos = respuestas[llamadas.length - 1];
      return { stop_reason: 'end_turn', model: 'claude-sonnet-5-5', usage: { input_tokens: 100 * llamadas.length, output_tokens: 50 }, content: [{ type: 'text', text: JSON.stringify(datos) }] };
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
