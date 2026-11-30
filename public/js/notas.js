// Notas por día: calendario del mes + lista de notas del día elegido.
import { poner, el, icono, api, aviso, modal, fechaLarga, nombreMes, hoy, deFecha, aFecha, DIAS } from './util.js';

let mes = hoy().slice(0, 7);
let elegido = hoy();

export async function mostrar(v, app) {
  const [cal, notas] = await Promise.all([api('/calendario/' + mes), api(`/notas?desde=${mes}-01&hasta=${mes}-31`)]);
  const porDia = {};
  for (const n of notas) (porDia[n.fecha] = porDia[n.fecha] || []).push(n);
  const cuentasPorDia = {};
  for (const c of cal.cuentas) (cuentasPorDia[c.fecha] = cuentasPorDia[c.fecha] || []).push(c);

  const mover = (k) => { const d = deFecha(mes + '-01'); d.setMonth(d.getMonth() + k); mes = aFecha(d).slice(0, 7); mostrar(v, app); };
  const primero = deFecha(mes + '-01');
  const vacios = (primero.getDay() + 6) % 7;
  const diasMes = new Date(primero.getFullYear(), primero.getMonth() + 1, 0).getDate();
  const celdas = [];
  for (let i = 0; i < vacios; i++) celdas.push(el('span.dia.fuera'));
  for (let d = 1; d <= diasMes; d++) {
    const f = `${mes}-${String(d).padStart(2, '0')}`;
    const ns = porDia[f] || [];
    const cs = cuentasPorDia[f] || [];
    const incompleto = cs.some((c) => c.pendientes.length);
    celdas.push(el('button.dia' + (f === elegido ? '.elegido' : '') + (f === hoy() ? '.hoy' : ''), { type: 'button', onclick: () => { elegido = f; mostrar(v, app); }, 'aria-label': fechaLarga(f) },
      el('span.num', String(d)),
      el('span.marcas',
        cs.length ? el('span.m-cuenta' + (incompleto ? '.incompleta' : ''), { title: `${cs.length} cuenta(s)${incompleto ? ', con datos faltantes' : ''}` }) : null,
        ns.length ? el('span.m-nota', { title: `${ns.length} nota(s)` }, String(ns.length)) : null)));
  }

  const delDia = porDia[elegido] || [];
  const texto = el('textarea', { rows: 3, placeholder: 'Escribe algo para recordar este día…', 'aria-label': 'Nueva nota' });
  const selLocal = el('select', { 'aria-label': 'Local de la nota' }, el('option', { value: '' }, 'General'), app.localesActivos().map((l) => el('option', { value: l.id }, l.nombre)));
  const agregar = async () => {
    if (!texto.value.trim()) return texto.focus();
    await api('/notas', { method: 'POST', body: { fecha: elegido, local: selLocal.value || null, texto: texto.value } });
    aviso('Nota guardada', 'ok');
    mostrar(v, app);
  };
  texto.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) agregar(); });

  poner(v, el('div.pagina',
    el('div.pagina-cab', el('div', el('h1', 'Notas'), el('p.ayuda', 'Recordatorios por día: pedidos, deudas, cambios de precio, lo que haga falta.'))),
    el('div.notas-layout',
      el('div.tarjeta.calendario',
        el('div.cal-cab', el('button.btn-icono', { type: 'button', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, icono('izq')), el('strong', nombreMes(mes)), el('button.btn-icono', { type: 'button', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, icono('der'))),
        el('div.cal-semana', ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((d) => el('span', d))),
        el('div.cal-dias', celdas),
        el('div.leyenda', el('span.m-cuenta'), 'Cuenta guardada', el('span.m-cuenta.incompleta'), 'Con datos faltantes', el('span.m-nota', '1'), 'Notas')),
      el('div.tarjeta.notas-dia-lista',
        el('h2', fechaLarga(elegido)),
        el('div.nueva-nota', texto, el('div.fila-acciones', selLocal, el('button.btn.btn-rojo', { type: 'button', onclick: agregar }, icono('mas'), 'Agregar nota'))),
        delDia.length ? el('ul.notas', delDia.map((n) => itemNota(n, app, () => mostrar(v, app)))) : el('p.ayuda.vacio-txt', 'No hay notas para este día.'),
        el('button.btn.btn-texto', { type: 'button', onclick: async () => { if (app.sucio.size) return aviso('Guarda primero los cambios del día abierto.', 'error'); await app.cargarDia(elegido); app.ir('cuentas'); } }, icono('hoja'), 'Ver las cuentas de este día')))));
}

function itemNota(n, app, despues) {
  return el('li.nota' + (n.hecho ? '.hecha' : ''),
    el('label.check', el('input', { type: 'checkbox', checked: !!n.hecho, onchange: async (e) => { await api('/notas/' + n.id, { method: 'PUT', body: { hecho: e.target.checked } }); despues(); } }), el('span.caja-check')),
    el('div.nota-texto', n.local ? el('span.chip', app.nombreLocal(n.local)) : null, el('span', n.texto)),
    el('button.btn-icono', { type: 'button', 'aria-label': 'Borrar nota', title: 'Borrar', onclick: async () => { await api('/notas/' + n.id, { method: 'DELETE' }); despues(); } }, icono('basura')));
}

/** Ventana rápida para agregar una nota desde la cuenta del día. */
export function notaRapida(app, fecha, local) {
  const texto = el('textarea', { rows: 4, placeholder: 'Ej: Don Carlos queda debiendo 20.000 · Llegó pollo pequeño · Revisar precio de bagre', 'aria-label': 'Nota' });
  const selLocal = el('select', { 'aria-label': 'Local' }, el('option', { value: '' }, 'General'), app.localesActivos().map((l) => el('option', { value: l.id, selected: l.id === local }, l.nombre)));
  const lista = ((app.dia && app.dia.notas) || []);
  const m = modal('Notas · ' + fechaLarga(fecha), [
    lista.length ? el('ul.notas', lista.map((n) => itemNota(n, app, async () => { m.cerrar(); await app.cargarDia(); app.ir('cuentas'); }))) : null,
    texto,
    el('div.acciones', selLocal, el('button.btn.btn-rojo', { type: 'button', onclick: async () => {
      if (!texto.value.trim()) return texto.focus();
      await api('/notas', { method: 'POST', body: { fecha, local: selLocal.value || null, texto: texto.value } });
      m.cerrar(); aviso('Nota guardada', 'ok');
      await app.cargarDia(); app.ir('cuentas');
    } }, icono('mas'), 'Guardar nota')),
  ]);
  setTimeout(() => texto.focus(), 50);
}

export { DIAS };
