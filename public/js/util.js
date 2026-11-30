// Utilidades de la interfaz: DOM, formato de números/fechas, íconos, avisos y llamadas a la API.

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => Array.from(raiz.querySelectorAll(sel));

/** Crea un elemento: el('div.clase#id', {atributos}, hijos...) */
export function el(tag, attrs, ...hijos) {
  const [, nombre, resto] = tag.match(/^([a-z0-9]+)?(.*)$/i);
  const e = document.createElement(nombre || 'div');
  for (const m of resto.matchAll(/([.#])([\w-]+)/g)) {
    if (m[1] === '.') e.classList.add(m[2]); else e.id = m[2];
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { hijos.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k === 'class') e.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const h of hijos.flat(Infinity)) {
    if (h === null || h === undefined || h === false) continue;
    e.append(h instanceof Node ? h : document.createTextNode(String(h)));
  }
  return e;
}

// ---------- números ----------
const fmtNum = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
export const pesos = (v) => (typeof v === 'number' && isFinite(v) ? (v < 0 ? '−$ ' : '$ ') + fmtNum.format(Math.abs(Math.round(v))) : '—');
export const pesosSigno = (v) => (typeof v === 'number' ? (v > 0 ? '+' : v < 0 ? '−' : '') + '$ ' + fmtNum.format(Math.abs(Math.round(v))) : '—');
export const numero = (v) => (typeof v === 'number' && isFinite(v) ? fmtNum.format(v) : '');
export const pesosCorto = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return '$' + (v / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' M';
  if (a >= 1e3) return '$' + Math.round(v / 1e3).toLocaleString('es-CO') + ' mil';
  return '$' + Math.round(v);
};

/** Interpreta lo que escribe el usuario: "1.234.000", "22000", "11,5", "$ 3.000" */
export function leerNumero(texto) {
  let s = String(texto ?? '').trim().replace(/[$\s]/g, '');
  if (!s) return null;
  const neg = s.startsWith('-') || s.startsWith('−');
  s = s.replace(/^[-−]/, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const v = Number(s);
  if (!isFinite(v)) return NaN;
  return neg ? -v : v;
}

// ---------- fechas ----------
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dd = (x) => String(x).padStart(2, '0');
export const aFecha = (d) => `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
export const deFecha = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const hoy = () => aFecha(new Date());
export const sumarDias = (s, n) => { const d = deFecha(s); d.setDate(d.getDate() + n); return aFecha(d); };
export const fechaLarga = (s) => { const d = deFecha(s); const ds = DIAS[d.getDay()]; return `${ds[0].toUpperCase() + ds.slice(1)} ${d.getDate()} de ${MESES[d.getMonth()]}`; };
export const fechaCorta = (s) => { const d = deFecha(s); return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`; };
export const nombreMes = (mes) => { const [y, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };
export const diaSemana = (s) => DIAS[deFecha(s).getDay()];
export const inicioSemana = (s) => { const d = deFecha(s); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return aFecha(d); };
export const finDeMes = (mes) => { const [y, m] = mes.split('-').map(Number); return aFecha(new Date(y, m, 0)); };
export { MESES, DIAS };

// ---------- íconos (trazos simples) ----------
const ICONOS = {
  check: 'M20 6 9 17l-5-5',
  alerta: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  camara: 'M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3',
  izq: 'm15 18-6-6 6-6',
  der: 'm9 18 6-6-6-6',
  mas: 'M12 5v14M5 12h14',
  basura: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14',
  guardar: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8',
  nota: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
  grafica: 'M3 3v18h18M7 16v-4M12 16V8M17 16v-7',
  ajustes: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  hoja: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h6M9 9h1',
  cerrar: 'M18 6 6 18M6 6l12 12',
  recargar: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  subir: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  lapiz: 'M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z',
  candado: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  reloj: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  ojo: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  estrella: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  wifi: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0M12 20h.01',
  ia: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
export function icono(nombre, clase = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ico ' + clase);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONOS[nombre] || '');
  s.append(p);
  return s;
}

// ---------- avisos ----------
export function aviso(texto, tipo = 'info', opciones = {}) {
  let caja = $('#avisos');
  if (!caja) { caja = el('div#avisos'); document.body.append(caja); }
  // Sin repetidos y como máximo 3 a la vez, para no tapar la pantalla.
  for (const viejo of Array.from(caja.children)) if (viejo.dataset.texto === texto) viejo.remove();
  while (caja.children.length >= 3) caja.firstElementChild.remove();
  const a = el('div.aviso.' + tipo, { role: 'status', dataset: { texto } },
    icono(tipo === 'error' ? 'alerta' : tipo === 'ok' ? 'check' : tipo === 'ia' ? 'ia' : 'reloj'),
    el('span', texto),
    opciones.accion ? el('button.btn.btn-mini', { onclick: () => { opciones.accion.fn(); quitar(); } }, opciones.accion.texto) : null,
    el('button.cerrar', { 'aria-label': 'Cerrar', onclick: () => quitar() }, icono('cerrar')));
  const quitar = () => { a.classList.add('saliendo'); setTimeout(() => a.remove(), 200); };
  caja.append(a);
  setTimeout(quitar, opciones.duracion || (opciones.accion ? 12000 : 4000));
}

export function modal(titulo, contenido, opciones = {}) {
  const fondo = el('div.modal-fondo');
  const cerrar = () => { fondo.classList.add('saliendo'); setTimeout(() => fondo.remove(), 150); opciones.alCerrar && opciones.alCerrar(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') cerrar(); };
  const caja = el('div.modal' + (opciones.ancho ? '.ancho' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
    el('div.modal-cab', el('h2', titulo), el('button.cerrar', { 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div.modal-cuerpo', contenido));
  fondo.append(caja);
  fondo.addEventListener('mousedown', (e) => { if (e.target === fondo) cerrar(); });
  document.addEventListener('keydown', esc);
  document.body.append(fondo);
  return { cerrar, caja };
}

export function confirmar(texto, siTexto = 'Sí, continuar') {
  return new Promise((ok) => {
    const m = modal('Confirmar', [
      el('p', texto),
      el('div.acciones', el('button.btn', { onclick: () => { m.cerrar(); ok(false); } }, 'Cancelar'), el('button.btn.btn-rojo', { onclick: () => { m.cerrar(); ok(true); } }, siTexto)),
    ]);
  });
}

// ---------- API ----------
export async function api(ruta, opciones = {}) {
  const o = { ...opciones, headers: { ...(opciones.headers || {}) } };
  if (o.body && typeof o.body === 'object' && !(o.body instanceof Blob) && !(o.body instanceof ArrayBuffer)) {
    o.body = JSON.stringify(o.body);
    o.headers['content-type'] = 'application/json';
  }
  const r = await fetch('/api' + ruta, o);
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

export const clonar = (x) => JSON.parse(JSON.stringify(x));

/** Lee/escribe una ruta tipo "entregados.filas.3.cantidad" */
export function leerRuta(obj, ruta) { return ruta.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
export function ponerRuta(obj, ruta, valor) {
  const partes = ruta.split('.');
  let o = obj;
  for (let i = 0; i < partes.length - 1; i++) { if (o[partes[i]] == null) o[partes[i]] = {}; o = o[partes[i]]; }
  o[partes[partes.length - 1]] = valor;
}

/** Reemplaza el contenido de un nodo; ignora null/false y aplana listas. */
export function poner(nodo, ...hijos) {
  nodo.replaceChildren(...hijos.flat(Infinity).filter((h) => h !== null && h !== undefined && h !== false).map((h) => (h instanceof Node ? h : document.createTextNode(String(h)))));
  return nodo;
}
