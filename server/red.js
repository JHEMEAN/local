// Detección de IP local y generación del QR para conectar el celular.
const os = require('os');
const QRCode = require('qrcode');

/** IPs IPv4 del PC, ordenadas: redes privadas típicas primero (WiFi del local, zona WiFi, anclaje USB). */
function ipsLocales() {
  const res = [];
  for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
    for (const i of lista || []) {
      if (i.family !== 'IPv4' && i.family !== 4) continue;
      if (i.internal) continue;
      res.push({ ip: i.address, interfaz: nombre });
    }
  }
  const prioridad = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : ip.startsWith('169.254.') ? 9 : 5);
  return res.sort((a, b) => prioridad(a.ip) - prioridad(b.ip));
}

async function infoConexion(puerto, token, ipElegida) {
  const ips = ipsLocales();
  const ip = (ipElegida && ips.find((x) => x.ip === ipElegida)?.ip) || ips[0]?.ip || '127.0.0.1';
  const url = `http://${ip}:${puerto}/scan?t=${token}`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: '#1d1d1f', light: '#ffffff' } });
  return { ip, ips, puerto, url, qr, sinRed: ips.length === 0 };
}

module.exports = { ipsLocales, infoConexion };
