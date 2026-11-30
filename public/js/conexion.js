// Ventana "Conectar celular": muestra el QR con la IP local actual.
import { poner, el, icono, api, modal, aviso } from './util.js';

let abierto = null;

export async function abrirConexion() {
  const cuerpo = el('div.conexion', el('p.cargando', 'Generando código…'));
  abierto = { m: modal('Conectar el celular', cuerpo, { alCerrar: () => { abierto = null; } }), cuerpo };
  dibujar(await api('/conexion'));
}

export function refrescarConexion(info) {
  if (abierto && info) dibujar(info);
}

function dibujar(info) {
  if (!abierto) return;
  const { cuerpo } = abierto;
  poner(cuerpo, 
    el('div.qr-caja',
      el('img.qr', { src: info.qr, alt: 'Código QR para abrir el escáner en el celular', width: 260, height: 260 }),
      el('ol.pasos',
        el('li', 'Conecta el celular a la ', el('b', 'misma red'), ' que el PC: WiFi del local, zona WiFi del celular o cable USB.'),
        el('li', 'Abre la cámara del celular y apunta a este código.'),
        el('li', 'Toca el enlace: se abre el escáner en el navegador. No hay que instalar nada.'),
        el('li', 'Elige el local, toma la foto de la hoja y envíala. Aparecerá aquí en segundos.'))),
    info.sinRed ? el('p.alerta-caja', icono('wifi'), 'El PC no está conectado a ninguna red. Conéctalo al WiFi, a la zona WiFi del celular o al celular por USB.') : null,
    el('div.url-caja', el('code', info.url),
      el('button.btn.btn-mini', { type: 'button', onclick: () => navigator.clipboard.writeText(info.url).then(() => aviso('Enlace copiado', 'ok')) }, 'Copiar')),
    info.ips.length > 1 ? el('label.campo', el('span.etq', 'Red del PC (si el celular no abre el enlace, prueba otra)'),
      el('select', { onchange: async (e) => dibujar(await api('/conexion/ip', { method: 'POST', body: { ip: e.target.value } })) },
        info.ips.map((x) => el('option', { value: x.ip, selected: x.ip === info.ip }, `${x.ip} · ${x.interfaz}`)))) : null,
    el('div.acciones',
      el('button.btn.btn-texto', { type: 'button', title: 'Invalida el enlace anterior (por seguridad)', onclick: async () => { dibujar(await api('/conexion/token', { method: 'POST' })); aviso('Código renovado: los celulares deben escanear el nuevo QR.', 'ok'); } }, icono('recargar'), 'Renovar código')));
}
