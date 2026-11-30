// Vista de escaneos: cola de fotos recibidas, estado de lectura y acceso a la revisión.
import { poner, el, icono, api, aviso, confirmar, fechaLarga } from './util.js';

let contenedor = null;

export function mostrar(v, app) {
  contenedor = el('div.lista-escaneos');
  poner(v, el('div.pagina',
    el('div.pagina-cab',
      el('div', el('h1', 'Escaneos'), el('p.ayuda', 'Fotos de las hojas que llegan del celular. Revisa cada una antes de guardarla en la cuenta.')),
      el('button.btn.btn-amarillo', { type: 'button', onclick: () => document.getElementById('btn-conectar').click() }, icono('qr'), 'Conectar celular')),
    estadoClave(app),
    contenedor));
  refrescar(app);
}

function estadoClave(app) {
  if (app.estado && app.estado.clave) return null;
  return el('div.alerta-caja', icono('candado'), 'Falta la clave de la API de Claude: las fotos quedan en cola hasta configurarla. ',
    el('button.btn.btn-mini', { type: 'button', onclick: () => app.ir('config') }, 'Configurar'));
}

const ETIQUETAS = {
  pendiente: ['En cola', 'reloj', 'gris'], leyendo: ['Leyendo con IA…', 'ia', 'amarillo'], listo: ['Lista para revisar', 'check', 'rojo'],
  error: ['No se pudo leer', 'alerta', 'error'], sin_conexion: ['Esperando internet', 'wifi', 'gris'], sin_clave: ['Falta clave de la API', 'candado', 'gris'],
};

// Precio aproximado de Claude Sonnet 5.5 (USD por millón de tokens). Verificar en platform.claude.com → Usage.
const PRECIO = { entrada: 2, salida: 10, cacheEscritura: 2.5, cacheLectura: 0.1 };
function costo(u) {
  const usd = ((u.input_tokens || 0) * PRECIO.entrada + (u.output_tokens || 0) * PRECIO.salida + (u.cache_creation_input_tokens || 0) * PRECIO.cacheEscritura + (u.cache_read_input_tokens || 0) * PRECIO.cacheLectura) / 1e6;
  const entrada = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  return `Tokens: ${entrada.toLocaleString('es-CO')} de entrada · ${(u.output_tokens || 0).toLocaleString('es-CO')} de salida · ≈ US$ ${usd.toLocaleString('es-CO', { maximumFractionDigits: 4 })}`;
}

export function refrescar(app) {
  if (!contenedor || !contenedor.isConnected) return;
  const lista = app.escaneos;
  if (!lista.length) {
    poner(contenedor, el('div.vacio', icono('camara'), el('p', 'Aún no hay escaneos.'), el('p.ayuda', 'Toca "Conectar celular", escanea el QR y toma la foto de la hoja.')));
    return;
  }
  poner(contenedor, ...lista.map((e) => {
    const [txt, ic, color] = e.aplicado ? ['Guardada en la cuenta', 'guardar', 'verde'] : ETIQUETAS[e.estado] || [e.estado, 'reloj', 'gris'];
    return el('article.tarjeta.escaneo' + (e.aplicado ? '.aplicado' : ''),
      el('a.miniatura', { href: `/api/escaneos/${e.id}/imagen`, target: '_blank' }, el('img', { src: `/api/escaneos/${e.id}/imagen`, alt: 'Foto de la hoja', loading: 'lazy' })),
      el('div.esc-info',
        el('strong', e.local ? app.nombreLocal(e.local) : 'Local sin definir'),
        el('span.ayuda', fechaLarga(e.fecha), ' · recibida ', new Date(e.creado).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })),
        el('span.estado-esc.' + color, icono(ic), txt),
        e.error && !e.aplicado ? el('span.ayuda.error-txt', e.error) : null,
        e.uso && !e.uso.simulado ? el('span.ayuda.uso', costo(e.uso)) : null,
        e.uso && e.uso.lectura ? el('span.ayuda.lectura', e.uso.lectura.pasos.length === 1 && e.uso.lectura.pasos[0] === 'economica' ? 'Lectura económica: la foto se leyó bien en versión liviana.' : (e.uso.lectura.motivo || 'Leída en calidad completa.')) : null),
      el('div.esc-acciones',
        e.estado === 'listo' ? el('button.btn' + (e.aplicado ? '' : '.btn-rojo'), { type: 'button', onclick: () => app.revisarEscaneo(e.id) }, icono('ojo'), e.aplicado ? 'Volver a cargar' : 'Revisar') : null,
        ['error', 'sin_conexion'].includes(e.estado) ? el('button.btn', { type: 'button', onclick: async () => { await api(`/escaneos/${e.id}/reintentar`, { method: 'POST' }); app.actualizarContador(); } }, icono('recargar'), 'Reintentar') : null,
        el('button.btn-icono', { type: 'button', title: 'Borrar', 'aria-label': 'Borrar escaneo', onclick: async () => {
          if (!(await confirmar('¿Borrar esta foto? Los datos ya guardados en la cuenta no se borran.', 'Borrar'))) return;
          await api('/escaneos/' + e.id, { method: 'DELETE' }); aviso('Escaneo borrado', 'ok'); app.actualizarContador();
        } }, icono('basura'))));
  }));
}
