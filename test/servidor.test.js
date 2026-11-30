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
