// Punto Fresco — aplicación del PC.
import { poner, $, $$, el, icono, api, aviso, modal, confirmar, pesos, pesosSigno, hoy, sumarDias, fechaLarga, fechaCorta, deFecha } from './util.js';
import { crearEditor } from './cuenta.js';
import * as vistaEscaneos from './escaneos.js';
import * as vistaAnalisis from './analisis.js';
import * as vistaNotas from './notas.js';
import * as vistaConfig from './config.js';
import { abrirConexion, refrescarConexion } from './conexion.js';

const CIERRE = '__cierre';
const app = {
  vista: 'cuentas',
  config: null,
  estado: null,
  fecha: hoy(),
  local: null,
  dia: null,            // respuesta de /api/dia
  sucio: new Set(),     // locales con cambios sin guardar
  revision: {},         // local -> { ids, marcas, avisos, validacion, imagen }
  escaneos: [],
};
window.app = app; // útil para depurar

// ---------- navegación ----------
const vistas = {
  cuentas: () => mostrarCuentas(),
  escaneos: () => vistaEscaneos.mostrar($('#vista'), app),
  analisis: () => vistaAnalisis.mostrar($('#vista'), app),
  notas: () => vistaNotas.mostrar($('#vista'), app),
  config: () => vistaConfig.mostrar($('#vista'), app),
};
app.ir = function ir(vista) {
  if (app.vista === 'cuentas' && vista !== 'cuentas') app.guardarPendientes();
  app.vista = vista;
  if (vista !== 'cuentas') colorDeFondo(null);
  for (const b of $$('.pestanas button')) { b.classList.toggle('activa', b.dataset.vista === vista); b.setAttribute('aria-selected', b.dataset.vista === vista); }
  window.scrollTo(0, 0);
  vistas[vista]();
};
for (const b of $$('.pestanas button')) b.addEventListener('click', () => app.ir(b.dataset.vista));

// ---------- datos ----------
app.cargarConfig = async () => { app.config = await api('/config'); return app.config; };
app.localesActivos = () => app.config.locales.filter((l) => l.activo !== false);
app.nombreLocal = (id) => (app.config.locales.find((l) => l.id === id) || {}).nombre || 'Sin local';

app.cargarDia = async function cargarDia(fecha = app.fecha) {
  const nuevo = await api('/dia/' + fecha);
  if (app.dia && app.dia.fecha === fecha) {
    for (const id of app.sucio) if (app.dia.cuentas[id]) nuevo.cuentas[id] = app.dia.cuentas[id];
  }
  app.dia = nuevo;
  app.fecha = fecha;
  if (!app.local || (app.local !== CIERRE && !nuevo.cuentas[app.local])) app.local = Object.keys(nuevo.cuentas)[0];
  return nuevo;
};

async function cambiarFecha(fecha) {
  if (fecha === app.fecha) return;
  await app.guardarPendientes();
  if (app.hayRevisionPendiente() && !(await confirmar('Hay un escaneo sin confirmar en este día. Si cambias de fecha tendrás que volver a abrirlo desde Escaneos.', 'Cambiar de fecha'))) return;
  app.sucio.clear(); app.revision = {};
  await app.cargarDia(fecha);
  mostrarCuentas();
}

/**
 * "Llegó de otros locales" al momento: con lo que cada local tiene escrito en pantalla en
 * "Envíos a otros locales" ese mismo día (aunque aún no se haya guardado). Lo escrito a mano no se toca.
 */
function actualizarRecibidos() {
  if (!app.dia) return;
  for (const l of app.localesActivos()) {
    const c = app.dia.cuentas[l.id];
    if (!c || !c.datos || c.datos.tipo === 'arqueo' || c.datos.tipo === 'tienda') continue;
    if (c.datos.recibido && c.datos.recibido.manual) continue;
    const emisores = app.localesActivos().filter((e) => (e.enviaA || []).includes(l.id));
    if (!emisores.length) continue;
    const conCuenta = emisores.filter((e) => app.dia.cuentas[e.id] && (app.dia.cuentas[e.id].guardada || app.sucio.has(e.id)));
    const de = conCuenta.map((e) => ({ local: e.id, nombre: e.nombre, valor: window.Calculos.enviadoA(app.dia.cuentas[e.id].datos, l.id) }));
    c.datos.recibido = { valor: de.length ? de.reduce((t, d) => t + d.valor, 0) : null, manual: false, de };
    c.autos = { ...(c.autos || {}), recibido: { de: conCuenta.map((e) => e.nombre), esperados: emisores.map((e) => e.nombre) } };
  }
}

// ---------- vista: cuentas del día ----------
let editor = null;
function mostrarCuentas() {
  const v = $('#vista');
  if (!app.dia) { poner(v, el('p.cargando', 'Cargando…')); app.cargarDia().then(mostrarCuentas); return; }
  actualizarRecibidos();
  const fechaInput = el('input.fecha-input', { type: 'date', value: app.fecha, 'aria-label': 'Elegir fecha', onchange: (e) => e.target.value && cambiarFecha(e.target.value) });
  const esHoy = app.fecha === hoy();
  const form = el('div.formulario');
  const panel = el('aside.panel');

  const grupos = app.config.grupos.map((g) => {
    const ls = app.localesActivos().filter((l) => l.grupo === g.id);
    if (!ls.length) return null;
    return el('div.grupo-locales', el('span.grupo-nombre', g.nombre.split('·')[0].trim()),
      ls.map((l) => {
        const c = app.dia.cuentas[l.id];
        const pend = window.Calculos.pendientes(c.datos);
        const est = app.sucio.has(l.id) ? ['sin-guardar', 'Cambios sin guardar'] : !c.guardada ? ['vacia', 'Sin registrar'] : pend.length ? ['incompleta', `Faltan: ${pend.join(', ')}`] : ['completa', 'Completa'];
        return el('button.local-tab' + (l.id === app.local ? '.activa' : ''), { type: 'button', title: est[1], dataset: { local: l.id }, style: { '--tab-color': l.color || '#ffffff' }, onclick: () => { app.local = l.id; mostrarCuentas(); } },
          el('span.punto-estado.' + est[0]), l.nombre, app.revision[l.id] ? el('span.mini-ia', { title: 'En revisión de escaneo' }, icono('ia')) : null);
      }));
  });

  poner(v, el('div.cuentas',
    el('div.cab-dia',
      el('div.nav-fecha',
        el('button.btn-icono', { type: 'button', 'aria-label': 'Día anterior', onclick: () => cambiarFecha(sumarDias(app.fecha, -1)) }, icono('izq')),
        el('label.fecha-grande', el('span', fechaLarga(app.fecha)), fechaInput),
        el('button.btn-icono', { type: 'button', 'aria-label': 'Día siguiente', onclick: () => cambiarFecha(sumarDias(app.fecha, 1)) }, icono('der')),
        esHoy ? el('span.chip.chip-amarillo', 'Hoy') : el('button.btn.btn-texto', { type: 'button', onclick: () => cambiarFecha(hoy()) }, 'Ir a hoy')),
      el('div.acciones-dia',
        el('button.btn', { type: 'button', onclick: () => vistaNotas.notaRapida(app, app.fecha, app.local) }, icono('nota'), 'Nota del día', notasDelDia().length ? el('span.contador', String(notasDelDia().length)) : null),
        el('button.btn', { type: 'button', onclick: subirFoto }, icono('subir'), 'Subir foto'),
        el('button.btn.btn-amarillo', { type: 'button', onclick: abrirConexion }, icono('camara'), 'Escanear con el celular'))),
    el('div.tabs-locales', grupos,
      el('div.grupo-locales', el('button.local-tab.tab-cierre' + (app.local === CIERRE ? '.activa' : ''), { type: 'button', style: { '--tab-color': app.config.colorCierre || '#eef0f4' }, onclick: () => { app.local = CIERRE; mostrarCuentas(); } }, icono('check'), 'Cierre definitivo'))),
    notasDelDia().length ? el('div.notas-dia', notasDelDia().map((n) => el('div.nota-linea' + (n.hecho ? '.hecha' : ''), icono('nota'), el('span', n.local ? `${app.nombreLocal(n.local)}: ` : '', n.texto)))) : null,
    el('div.cuerpo-cuenta', form, panel),
    el('div.grupos-totales', { id: 'grupos-totales' })));

  colorDeFondo(app.local === CIERRE ? (app.config.colorCierre || '#eef0f4') : ((app.config.locales.find((l) => l.id === app.local) || {}).color || null));
  if (app.local === CIERRE) {
    form.parentNode.replaceWith(vistaCierre());
    return;
  }
  const local = app.config.locales.find((l) => l.id === app.local);
  const cuenta = app.dia.cuentas[app.local];
  const rev = app.revision[app.local];
  editor = crearEditor({
    form, panel, local, cuenta, config: app.config,
    revision: rev,
    alCambiar: () => {
      const id = app.local;
      app.version[id] = (app.version[id] || 0) + 1;
      if (!app.sucio.has(id)) { app.sucio.add(id); const t = $('.local-tab.activa .punto-estado'); if (t) t.className = 'punto-estado sin-guardar'; }
      programarAutoguardado(id);
      actualizarRecibidos(); // los envíos de este local llegan ya a la cuenta del destino
      dibujarGrupos();
    },
    alGuardar: guardar,
    alDescartar: async () => {
      if (!(await confirmar('Se descartan los datos leídos de la foto y se vuelve a la cuenta guardada.', 'Descartar'))) return;
      delete app.revision[app.local];
      app.sucio.delete(app.local);
      await app.cargarDia();
      mostrarCuentas();
    },
  });
  dibujarGrupos();
}

// ---------- Cierre definitivo: los 3 grupos juntos ----------
function vistaCierre() {
  const datos = Object.fromEntries(Object.entries(app.dia.cuentas).map(([k, v]) => [k, v.datos]));
  const k = window.Calculos.cierreDefinitivo(datos, app.config, app.fecha);
  const sinGuardar = app.sucio.size ? el('p.alerta-caja', icono('alerta'), 'Hay cuentas con cambios sin guardar: el cierre las incluye tal como están en pantalla.') : null;
  const faltan = app.localesActivos().filter((l) => !app.dia.cuentas[l.id] || !app.dia.cuentas[l.id].guardada);
  const filaB = (titulo, d1, d2) => {
    const v = k.conteo[d1] * d1 + k.conteo[d2] * d2;
    return el('div.cierre-fila',
      el('span.etq', titulo),
      el('div.cierre-conteo', el('span', `${k.conteo[d1]} de ${pesos(d1)}`), el('span', `${k.conteo[d2]} de ${pesos(d2)}`)),
      el('strong', pesos(v)));
  };
  return el('div.cierre',
    sinGuardar,
    faltan.length ? el('p.ayuda', 'Sin registrar todavía: ', faltan.map((l) => l.nombre).join(', '), '.') : null,
    el('div.cierre-grid',
      el('div.tarjeta.cierre-billetes',
        el('h2', 'Billetes de los 3 grupos'),
        filaB('Billetes de 100 mil y 50 mil', 100000, 50000),
        filaB('Billetes de 20 mil y 10 mil', 20000, 10000),
        el('div.cierre-fila.suma', el('span.etq', 'Suma de los dos totales'), el('span'), el('strong', pesos(k.sumaAltosBajos))),
        el('div.cierre-fila', el('span.etq', 'Otros billetes y monedas'), el('span'), el('span', pesos(k.otros)))),
      el('div.tarjeta.cierre-total',
        el('span.etq', 'Venta total del día (3 grupos)'),
        el('strong.cifra', pesos(k.venta)),
        el('div.cierre-sub', el('span.etq', 'Total de efectivo entregado'), el('strong', pesos(k.efectivo))),
        el('div.cierre-ahorro',
          el('div', el('span.etq', `Ahorro de hoy (${/sábado|domingo/i.test(fechaLarga(app.fecha)) ? 'fin de semana' : 'lunes a viernes'})`), el('strong', pesos(k.ahorro))),
          el('div', el('span.etq', 'Efectivo después de separar el ahorro'), el('strong', pesos(k.despuesDeAhorro)))),
        el('p.ayuda', 'El ahorro se separa del efectivo, pero sigue contando como ganancia.'))),
    el('div.tarjeta.cierre-caja',
      el('h2', 'Dinero que no está en caja (3 grupos)'),
      el('div.cierre-caja-grid',
        el('div', el('span.etq', 'Nequi recibido'), el('strong', pesos(k.nequi))),
        el('div', el('span.etq', 'Fiado'), el('strong', pesos(k.fiado))),
        el('div', el('span.etq', 'Sacado por Irma'), el('strong', pesos(k.irma))),
        el('div', el('span.etq', 'Pagado en facturas'), el('strong', pesos(k.facturas))),
        el('div', { title: 'Casillas que no son Nequi, fiado, Irma ni facturas' }, el('span.etq', 'Otros (sin clasificación)'), el('strong', pesos(k.otrosCaja))),
        el('div.suma', el('span.etq', 'Total que no está en caja'), el('strong', pesos(k.totalFueraCaja)))),
      el('p.ayuda', 'Se clasifica por el nombre de cada casilla: Nequi…, Fiado…, Irma…, …factura…; todo lo demás va a "Otros".')),
    el('div.tarjeta',
      el('h2', 'Por grupo'),
      el('div.tabla-scroll', el('table.datos',
        el('thead', el('tr', ['Grupo', 'Billetes 100k + 50k', 'Billetes 20k + 10k', 'Efectivo', 'Nequi', 'Fiado', 'Irma', 'Facturas', 'Otros', 'Ventas', 'Falta / sobra'].map((h, i) => el('th' + (i ? '.num' : ''), h)))),
        el('tbody', k.grupos.map((g) => el('tr',
          el('td', el('strong', g.nombre), el('span.ayuda', ' · ', g.locales.join(' + '))),
          el('td.num', `${(g.billetes[100000] || 0)} + ${(g.billetes[50000] || 0)} · ${pesos(g.b100y50)}`),
          el('td.num', `${(g.billetes[20000] || 0)} + ${(g.billetes[10000] || 0)} · ${pesos(g.b20y10)}`),
          el('td.num', pesos(g.efectivo)), el('td.num', pesos(g.nequi)), el('td.num', pesos(g.fiado)), el('td.num', pesos(g.irma)), el('td.num', pesos(g.facturas)), el('td.num', pesos(g.otros)), el('td.num', pesos(g.venta)), el('td.num', el('span.' + (g.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(g.faltaSobra)))))),
        el('tfoot', el('tr', el('td', 'Total'), el('td.num', pesos(k.altos)), el('td.num', pesos(k.bajos)), el('td.num', pesos(k.efectivo)), el('td.num', pesos(k.nequi)), el('td.num', pesos(k.fiado)), el('td.num', pesos(k.irma)), el('td.num', pesos(k.facturas)), el('td.num', pesos(k.otrosCaja)), el('td.num', pesos(k.venta)), el('td.num', pesosSigno(k.faltaSobra))))))));
}

/** Pinta el fondo de la página con el color de la pestaña abierta (para identificarla de un vistazo). */
function colorDeFondo(color) {
  if (color) document.body.style.setProperty('--fondo-pestana', color);
  else document.body.style.removeProperty('--fondo-pestana');
  document.body.classList.toggle('con-color', !!color);
}

function notasDelDia() { return (app.dia && app.dia.notas) || []; }

function dibujarGrupos() {
  const caja = $('#grupos-totales');
  if (!caja) return;
  const datos = Object.fromEntries(Object.entries(app.dia.cuentas).map(([k, v]) => [k, v.datos]));
  const grupos = window.Calculos.totalesGrupo(datos, app.config);
  poner(caja, ...grupos.map((g) => el('div.tarjeta.grupo',
    el('div.grupo-cab', el('strong', g.nombre), el('span.ayuda', g.locales.join(' + '))),
    el('div.grupo-datos',
      el('div', el('span.etq', 'Efectivo total'), el('strong', pesos(g.efectivo))),
      el('div', el('span.etq', 'Ventas'), el('strong', pesos(g.venta))),
      el('div', el('span.etq', 'Falta / sobra'), el('strong.' + (g.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(g.faltaSobra))),
      el('div', el('span.etq', 'Billetes de 100 y 50'), el('span', pesos(g.b100y50))),
      el('div', el('span.etq', 'Billetes de 20 y 10'), el('span', pesos(g.b20y10)))))));
}

// ---------- Guardado automático ----------
// Las cuentas llenadas a mano se guardan solas ~1 segundo después de cada cambio.
// Las que vienen de un escaneo NO: la revisión es obligatoria ("Confirmar y guardar").
const temporizadores = {};
app.version = {};
function programarAutoguardado(id) {
  if (app.revision[id]) return;
  clearTimeout(temporizadores[id]);
  const fecha = app.fecha;
  temporizadores[id] = setTimeout(() => guardarSilencioso(id, fecha), 1000);
}
async function guardarSilencioso(id, fecha = app.fecha) {
  clearTimeout(temporizadores[id]);
  delete temporizadores[id];
  if (!app.dia || app.dia.fecha !== fecha || !app.sucio.has(id) || app.revision[id]) return true;
  const cuenta = app.dia.cuentas[id];
  const version = app.version[id] || 0;
  try {
    const r = await api(`/cuenta/${id}/${fecha}`, { method: 'PUT', body: { datos: cuenta.datos } });
    cuenta.guardada = true;
    cuenta.actualizado = r.actualizado;
    if ((app.version[id] || 0) === version) {
      app.sucio.delete(id);
      const tab = document.querySelector(`.local-tab[data-local="${id}"] .punto-estado`);
      if (tab) tab.className = 'punto-estado ' + (r.pendientes && r.pendientes.length ? 'incompleta' : 'completa');
    }
    if (id === app.local && editor && editor.refrescar) editor.refrescar();
    return true;
  } catch (e) {
    aviso('No se pudo guardar automáticamente: ' + e.message, 'error', { duracion: 10000 });
    return false;
  }
}
/** Guarda ya todo lo que esté esperando el guardado automático (antes de cambiar de fecha, de vista o de cerrar). */
app.guardarPendientes = async function guardarPendientes() {
  const ids = [...new Set([...Object.keys(temporizadores), ...[...app.sucio].filter((id) => !app.revision[id])])];
  let ok = true;
  for (const id of ids) ok = (await guardarSilencioso(id)) && ok;
  return ok;
};
app.hayRevisionPendiente = () => Object.keys(app.revision).length > 0;

async function guardar() {
  const id = app.local;
  const datos = app.dia.cuentas[id].datos;
  const rev = app.revision[id];
  try {
    const r = await api(`/cuenta/${id}/${app.fecha}`, { method: 'PUT', body: { datos, escaneos: rev ? rev.ids : [] } });
    app.dia.cuentas[id] = r;
    app.sucio.delete(id);
    delete app.revision[id];
    aviso(`Cuenta de ${app.nombreLocal(id)} guardada`, 'ok');
    await app.cargarDia();
    if (app.vista === 'cuentas') mostrarCuentas();
    actualizarContador();
  } catch (e) {
    aviso('No se pudo guardar: ' + e.message, 'error');
  }
}

// Ctrl+S guarda la cuenta abierta.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && app.vista === 'cuentas') { e.preventDefault(); guardar(); }
});
window.addEventListener('beforeunload', (e) => {
  // Lo llenado a mano se envía al servidor aunque la ventana se esté cerrando.
  if (app.dia) {
    for (const id of app.sucio) {
      if (app.revision[id]) continue;
      const cuerpo = new Blob([JSON.stringify({ datos: app.dia.cuentas[id].datos })], { type: 'application/json' });
      navigator.sendBeacon(`/api/cuenta/${id}/${app.dia.fecha}`, cuerpo);
    }
  }
  // Un escaneo sin confirmar sí se avisa (la app de escritorio muestra la pregunta).
  if (app.hayRevisionPendiente()) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- escaneos ----------
/** Convierte cualquier imagen (PNG, WebP, JPEG grande…) a JPEG de máximo 1.500 px antes de subirla. */
async function aJpeg(archivo) {
  try {
    const bmp = await createImageBitmap(archivo);
    const esc = Math.min(1, 1500 / Math.max(bmp.width, bmp.height));
    const c = el('canvas', { width: Math.round(bmp.width * esc), height: Math.round(bmp.height * esc) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const bl = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    return bl || archivo;
  } catch (e) {
    return archivo; // el servidor lo intentará con el archivo original
  }
}

function subirFoto() {
  const inp = el('input', { type: 'file', accept: 'image/*', multiple: true });
  inp.onchange = async () => {
    const local = app.local && app.local !== CIERRE ? app.local : '';
    let bien = 0;
    for (const f of inp.files) {
      try {
        const cuerpo = await aJpeg(f);
        const r = await fetch('/api/escaneos', { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-local': local, 'x-fecha': app.fecha }, body: cuerpo });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `código ${r.status}`);
        bien++;
      } catch (e) { aviso(`No se pudo subir "${f.name}": ${e.message}`, 'error', { duracion: 12000 }); }
    }
    if (bien) aviso(bien > 1 ? `${bien} fotos recibidas: la IA las está leyendo…` : 'Foto recibida: la IA la está leyendo…', 'ia');
    actualizarContador();
  };
  inp.click();
}

/** Abre un escaneo listo y lo vuelca en las casillas de la cuenta para revisarlo. */
app.revisarEscaneo = async function revisarEscaneo(id) {
  const e = await api('/escaneos/' + id);
  if (!e.resultado) return aviso('Este escaneo aún no tiene datos leídos.', 'error');
  let localId = e.local;
  if (!localId) {
    localId = await elegirLocal(e.resultado.local_escrito);
    if (!localId) return;
    await api('/escaneos/' + id, { method: 'PUT', body: { local: localId } });
  }
  if (e.fecha !== app.fecha) {
    if (app.sucio.size && !(await confirmar(`Este escaneo es del ${fechaLarga(e.fecha)}. Hay cambios sin guardar en el día abierto que se perderán.`, 'Abrir el escaneo'))) return;
    app.sucio.clear(); app.revision = {};
    await app.cargarDia(e.fecha);
  }
  const cuenta = app.dia.cuentas[localId];
  if (!cuenta) return aviso('Ese local no está activo.', 'error');
  // Un día puede tener varias fotos del mismo local: se aplican todas las que estén listas, en orden.
  const otras = app.escaneos.filter((x) => x.id !== id && x.estado === 'listo' && !x.aplicado && x.local === localId && x.fecha === e.fecha);
  const lote = [e];
  for (const x of otras.sort((p, q) => p.id - q.id)) lote.push(await api('/escaneos/' + x.id));
  lote.sort((p, q) => p.id - q.id);
  const prev = app.revision[localId] || { ids: [], marcas: {}, avisos: [], imagenes: [], observaciones: [] };
  let datos = cuenta.datos;
  let ultima = null;
  for (const x of lote) {
    const r = window.Escaneo.aplicar(datos, x.resultado, { escaneoId: x.id, locales: app.config.locales });
    datos = r.cuenta;
    ultima = r;
    if (r.repetido) { prev.avisos.push(`La foto #${x.id} ya estaba aplicada a esta cuenta; no se sumó otra vez.`); continue; }
    prev.ids = [...new Set([...prev.ids, x.id])];
    for (const [k, v] of Object.entries(r.marcas)) prev.marcas[k] = v;
    prev.avisos.push(...r.avisos);
    prev.imagenes.push(`/api/escaneos/${x.id}/imagen`);
    if (x.resultado.observaciones) prev.observaciones.push(x.resultado.observaciones);
  }
  cuenta.datos = datos;
  app.revision[localId] = {
    ...prev,
    avisos: [...new Set(prev.avisos)],
    validacion: ultima ? ultima.validacion : [],
    observaciones: prev.observaciones.join(' · '),
  };
  app.sucio.add(localId);
  app.local = localId;
  app.ir('cuentas');
  aviso(lote.length > 1 ? `Se cargaron ${lote.length} fotos de ${app.nombreLocal(localId)} y se sumaron. Revisa las casillas resaltadas y guarda.` : 'Datos de la foto cargados. Revisa las casillas resaltadas y guarda.', 'ia', { duracion: 7000 });
};

function elegirLocal(sugerido) {
  return new Promise((ok) => {
    const m = modal('¿De qué local es esta hoja?', [
      sugerido ? el('p.ayuda', `En la hoja dice: "${sugerido}"`) : null,
      el('div.lista-botones', app.localesActivos().map((l) => el('button.btn', { type: 'button', onclick: () => { m.cerrar(); ok(l.id); } }, l.nombre))),
    ], { alCerrar: () => ok(null) });
  });
}

app.escaneosAbiertos = () => app.escaneos.filter((e) => !e.aplicado && e.estado !== 'borrado');
async function actualizarContador() {
  try { app.escaneos = await api('/escaneos'); } catch { return; }
  const listos = app.escaneos.filter((e) => !e.aplicado && e.estado === 'listo').length;
  const c = $('#contador-escaneos');
  c.hidden = !listos; c.textContent = listos;
  if (app.vista === 'escaneos') vistaEscaneos.refrescar(app);
}
app.actualizarContador = actualizarContador;

// ---------- tiempo real ----------
const NOMBRES_ESTADO = { pendiente: 'en cola', leyendo: 'leyendo…', listo: 'lista para revisar', error: 'con error', sin_conexion: 'esperando internet', sin_clave: 'esperando la clave de la API' };
function conectarWS() {
  const ws = new WebSocket(`ws://${location.host}/ws`);
  const punto = $('#estado-ws');
  ws.onopen = () => { punto.className = 'estado-red ok'; punto.title = 'Conectado'; };
  ws.onclose = () => { punto.className = 'estado-red mal'; punto.title = 'Sin conexión con el servidor. Reintentando…'; setTimeout(conectarWS, 2000); };
  ws.onmessage = async (m) => {
    const { tipo, datos } = JSON.parse(m.data);
    if (tipo === 'escaneo') {
      await actualizarContador();
      if (datos.borrado) return;
      const quien = datos.local ? app.nombreLocal(datos.local) : 'sin local';
      if (datos.estado === 'pendiente' && datos.intentos === 0) aviso(`Llegó una hoja nueva (${quien}). La IA la está leyendo…`, 'ia');
      if (datos.estado === 'listo' && !datos.aplicado) aviso(`Hoja de ${quien} ${NOMBRES_ESTADO.listo}`, 'ia', { accion: { texto: 'Revisar', fn: () => app.revisarEscaneo(datos.id) } });
      if (datos.estado === 'error') aviso(`No se pudo leer la hoja de ${quien}: ${datos.error || ''}`, 'error');
      if (datos.estado === 'sin_clave') aviso('Falta configurar la clave de la API de Claude. Las fotos quedan en cola.', 'error', { accion: { texto: 'Configurar', fn: () => app.ir('config') } });
    } else if (tipo === 'cuenta') {
      const escribiendo = document.activeElement && document.activeElement.matches && document.activeElement.matches('input, textarea, select');
      if (datos.fecha === app.fecha && datos.local !== app.local && !app.sucio.has(datos.local) && !app.sucio.has(app.local) && !escribiendo && app.vista === 'cuentas') { await app.cargarDia(); mostrarCuentas(); }
    } else if (tipo === 'notas') {
      if (app.dia && datos.fecha === app.fecha) { await app.cargarDia(); if (app.vista === 'cuentas') mostrarCuentas(); }
      if (app.vista === 'notas') vistaNotas.mostrar($('#vista'), app);
    } else if (tipo === 'config') {
      await app.cargarConfig();
    } else if (tipo === 'conexion') {
      refrescarConexion(datos);
      aviso('Cambió la red del PC. El código QR se actualizó.', 'info');
    }
  };
}
app.NOMBRES_ESTADO = NOMBRES_ESTADO;

// ---------- inicio ----------
(async function inicio() {
  $('#btn-conectar').append(icono('qr'), 'Conectar celular');
  $('#btn-conectar').addEventListener('click', abrirConexion);
  await app.cargarConfig();
  app.estado = await api('/estado');
  if (!app.estado.clave) aviso('Configura la clave de la API de Claude para leer fotos. Mientras tanto puedes llenar las cuentas a mano.', 'info', { accion: { texto: 'Configurar', fn: () => app.ir('config') }, duracion: 9000 });
  await app.cargarDia(hoy());
  mostrarCuentas();
  conectarWS();
  actualizarContador();
})();

export { app, fechaCorta, deFecha };
