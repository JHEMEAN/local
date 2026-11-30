// Utilidades de imagen en JavaScript puro (sin compilación nativa): reducir tamaño y medir nitidez.
const jpeg = require('jpeg-js');

function decodificar(buffer) {
  return jpeg.decode(buffer, { useTArray: true, maxMemoryUsageInMB: 512 });
}

/**
 * Reduce una foto JPEG para que su lado mayor sea como máximo `lado` píxeles.
 * Menos píxeles = menos tokens de imagen (aprox. ancho × alto / 750).
 * @returns {{buffer: Buffer, ancho: number, alto: number, reducida: boolean}}
 */
function reducir(buffer, lado, calidad = 80) {
  const im = decodificar(buffer);
  const esc = Math.min(1, lado / Math.max(im.width, im.height));
  if (esc >= 1) return { buffer, ancho: im.width, alto: im.height, reducida: false };
  const w = Math.max(1, Math.round(im.width * esc)), h = Math.max(1, Math.round(im.height * esc));
  const out = Buffer.alloc(w * h * 4);
  // Promedio de área (caja): mantiene legibles los trazos finos al reducir.
  const fx = im.width / w, fy = im.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * im.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) { r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; n++; }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { buffer: Buffer.from(jpeg.encode({ data: out, width: w, height: h }, calidad).data), ancho: w, alto: h, reducida: true };
}

/** Nitidez aproximada (varianza del laplaciano en una versión pequeña). Más alto = más nítida. */
function nitidez(buffer) {
  const peq = decodificar(reducir(buffer, 480).buffer);
  const { width: w, height: h, data } = peq;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let m = 0, m2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const l = g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4 * g[i];
    m += l; m2 += l * l; n++;
  }
  return n ? m2 / n - (m / n) ** 2 : 0;
}

const tokensImagen = (ancho, alto) => Math.round((ancho * alto) / 750);

module.exports = { reducir, nitidez, tokensImagen };
