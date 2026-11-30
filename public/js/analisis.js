// Análisis semanal y mensual: ventas, ganancia estimada, falta/sobra, pollos y productos.
import { poner, el, icono, api, pesos, pesosSigno, pesosCorto, numero, hoy, sumarDias, inicioSemana, finDeMes, nombreMes, fechaCorta, fechaLarga, diaSemana, deFecha, aFecha } from './util.js';

let modo = 'mes';
let ancla = hoy();

function rango() {
  if (modo === 'semana') { const d = inicioSemana(ancla); return { desde: d, hasta: sumarDias(d, 6), titulo: `Semana del ${fechaCorta(d)} al ${fechaCorta(sumarDias(d, 6))}` }; }
  const mes = ancla.slice(0, 7);
  return { desde: mes + '-01', hasta: finDeMes(mes), titulo: nombreMes(mes) };
}
function rangoAnterior() {
  if (modo === 'semana') { const d = sumarDias(inicioSemana(ancla), -7); return { desde: d, hasta: sumarDias(d, 6) }; }
  const d = deFecha(ancla.slice(0, 7) + '-01'); d.setMonth(d.getMonth() - 1);
  const mes = aFecha(d).slice(0, 7);
  return { desde: mes + '-01', hasta: finDeMes(mes) };
}
function mover(k) {
  if (modo === 'semana') ancla = sumarDias(ancla, 7 * k);
  else { const d = deFecha(ancla.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + k); ancla = aFecha(d); }
}

export async function mostrar(v, app) {
  const r = rango();
  const ra = rangoAnterior();
  const [a, ant, meses] = await Promise.all([
    api(`/analisis?desde=${r.desde}&hasta=${r.hasta}`),
    api(`/analisis?desde=${ra.desde}&hasta=${ra.hasta}`),
    api('/meses'),
  ]);
  const recargar = () => mostrar(v, app);

  poner(v, el('div.pagina.analisis',
    el('div.pagina-cab',
      el('div', el('h1', 'Análisis'), el('p.ayuda', 'Resumen de las cuentas guardadas. Los días sin registrar no cuentan.')),
      el('div.filtros',
        el('div.segmentado', { role: 'group', 'aria-label': 'Período' },
          el('button' + (modo === 'semana' ? '.activo' : ''), { type: 'button', onclick: () => { modo = 'semana'; recargar(); } }, 'Semana'),
          el('button' + (modo === 'mes' ? '.activo' : ''), { type: 'button', onclick: () => { modo = 'mes'; recargar(); } }, 'Mes')),
        el('div.nav-periodo',
          el('button.btn-icono', { type: 'button', 'aria-label': 'Anterior', onclick: () => { mover(-1); recargar(); } }, icono('izq')),
          el('strong', r.titulo),
          el('button.btn-icono', { type: 'button', 'aria-label': 'Siguiente', onclick: () => { mover(1); recargar(); } }, icono('der'))),
        modo === 'mes' && meses.length ? el('select', { 'aria-label': 'Ir a un mes', onchange: (e) => { ancla = e.target.value + '-01'; recargar(); } },
          el('option', { value: '' }, 'Meses con datos…'), meses.map((m) => el('option', { value: m.mes, selected: m.mes === ancla.slice(0, 7) }, `${nombreMes(m.mes)} · ${m.dias} ${m.dias === 1 ? "día" : "días"}`))) : null)),

    a.dias === 0 ? el('div.vacio', icono('grafica'), el('p', 'No hay cuentas guardadas en este período.'), el('p.ayuda', 'Guarda las cuentas diarias y aquí verás el análisis.')) : [
      el('div.kpis',
        kpi('Ventas', pesos(a.venta), cambio(a.venta, ant.venta)),
        kpi('Ganancia estimada', pesos(a.ganancia), a.costoCubierto ? 'Ventas − costos registrados' : 'Parcial: faltan precios de compra', !a.costoCubierto),
        kpi('Falta / sobra en caja', pesosSigno(a.faltaSobra), a.faltaSobra < 0 ? 'Faltante acumulado' : 'Sobrante acumulado', a.faltaSobra < 0),
        kpi('Pollos entregados', numero(a.pollosEntregados), `${numero(a.pollosPartidos)} partidos`),
        kpi('Fiados', pesos(a.fiados), `Nequi: ${pesos(a.nequi)}`),
        kpi('Días registrados', String(a.dias), a.incompletos ? `${a.incompletos} cuenta(s) con datos faltantes` : 'Todas completas', a.incompletos > 0)),
      el('div.tarjeta.grafico-tarjeta',
        el('div.tarjeta-cab', el('h2', 'Ventas por día'), el('span.ayuda', 'Todos los locales')),
        graficoBarras(a.porDia, r, app)),
      el('div.dos-col.ancho',
        el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Por local')), tablaLocales(a)),
        el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Por grupo')), tablaGrupos(a))),
      el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Productos'), el('span.ayuda', 'Adicionales que llegaron y lo que sobró partido')), tablaProductos(a)),
      (a.productosTienda || []).length ? el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Productos vendidos en la tienda'), el('span.ayuda', 'Mecato · según las líneas de la hoja')), tablaTienda(a)) : null,
      el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Detalle por día')), tablaDias(a, app)),
    ]));
}

function kpi(titulo, valor, sub, alerta) {
  return el('div.tarjeta.kpi', el('span.etq', titulo), el('strong.cifra', valor), sub ? el('span.sub' + (alerta ? '.alerta' : ''), sub) : null);
}
function cambio(actual, anterior) {
  if (!anterior) return 'Sin datos del período anterior';
  const p = ((actual - anterior) / anterior) * 100;
  return `${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toLocaleString('es-CO', { maximumFractionDigits: 1 })}% vs. período anterior`;
}

// Barras simples (una sola serie). Tooltip al pasar el mouse.
function graficoBarras(porDia, r, app) {
  const dias = [];
  for (let f = r.desde; f <= r.hasta; f = sumarDias(f, 1)) dias.push(f);
  const mapa = Object.fromEntries(porDia.map((d) => [d.fecha, d]));
  const max = Math.max(1, ...porDia.map((d) => d.venta));
  const pasos = escala(max);
  const W = 900, H = 260, ml = 64, mb = 28, mt = 12, mr = 8;
  const ancho = (W - ml - mr) / dias.length;
  const barra = Math.max(4, Math.min(36, ancho - 2));
  const y = (val) => mt + (H - mt - mb) * (1 - val / pasos.tope);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'grafico');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ventas por día');
  const mk = (tag, attrs, texto) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (texto !== undefined) e.textContent = texto; svg.append(e); return e; };
  for (const t of pasos.marcas) {
    mk('line', { x1: ml, x2: W - mr, y1: y(t), y2: y(t), class: 'rejilla' });
    mk('text', { x: ml - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'eje' }, pesosCorto(t));
  }
  const tip = el('div.tooltip', { hidden: true });
  const cada = Math.ceil(dias.length / 16);
  dias.forEach((f, i) => {
    const d = mapa[f];
    const cx = ml + ancho * i + ancho / 2;
    if (i % cada === 0) mk('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'eje' }, modo === 'semana' ? diaSemana(f).slice(0, 3) : String(deFecha(f).getDate()));
    if (d && d.venta > 0) {
      const top = y(d.venta), base = y(0), h = base - top, rr = Math.min(4, barra / 2, h);
      mk('path', { class: 'barra', d: `M${cx - barra / 2},${base} V${top + rr} Q${cx - barra / 2},${top} ${cx - barra / 2 + rr},${top} H${cx + barra / 2 - rr} Q${cx + barra / 2},${top} ${cx + barra / 2},${top + rr} V${base} Z` });
    }
    const zona = mk('rect', { x: ml + ancho * i, y: mt, width: ancho, height: H - mt - mb, class: 'zona' });
    zona.addEventListener('mouseenter', () => {
      zona.classList.add('activa');
      const filas = d ? Object.entries(d.porLocal).map(([k, val]) => el('div.tip-linea', el('span', app.nombreLocal(k)), el('span', pesos(val)))) : [el('div.ayuda', 'Sin cuentas')];
      poner(tip, el('strong', fechaLarga(f)), d ? el('div.tip-total', pesos(d.venta)) : null, filas, d ? el('div.tip-linea', el('span', 'Falta/sobra'), el('span', pesosSigno(d.faltaSobra))) : null);
      tip.hidden = false;
      const caja = svg.getBoundingClientRect();
      const px = (cx / W) * caja.width;
      tip.style.left = Math.min(caja.width - 200, Math.max(0, px - 90)) + 'px';
    });
    zona.addEventListener('mouseleave', () => { zona.classList.remove('activa'); tip.hidden = true; });
  });
  mk('line', { x1: ml, x2: W - mr, y1: y(0), y2: y(0), class: 'base' });
  return el('div.grafico-caja', svg, tip);
}
function escala(max) {
  const bruto = max / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= bruto) || bruto;
  const tope = Math.ceil(max / paso) * paso;
  const marcas = [];
  for (let t = 0; t <= tope + 1e-9; t += paso) marcas.push(t);
  return { tope, marcas };
}

function tabla(cabeceras, filas, pie) {
  return el('div.tabla-scroll', el('table.datos',
    el('thead', el('tr', cabeceras.map((c, i) => el('th' + (i ? '.num' : ''), c)))),
    el('tbody', filas.map((f) => el('tr', f.map((c, i) => el('td' + (i ? '.num' : ''), c))))),
    pie ? el('tfoot', el('tr', pie.map((c, i) => el('td' + (i ? '.num' : ''), c)))) : null));
}
function tablaLocales(a) {
  const ls = a.porLocal.filter((l) => l.dias > 0);
  return tabla(['Local', 'Ventas', 'Falta/sobra', 'Pollos', 'Fiados', 'Efectivo', 'Días'],
    ls.map((l) => [l.nombre, l.tipo === 'arqueo' ? '—' : pesos(l.venta), l.tipo === 'arqueo' ? '—' : el('span.' + (l.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(l.faltaSobra)), l.tipo === 'arqueo' ? '—' : numero(l.pollosEntregados), pesos(l.fiados), pesos(l.efectivo), l.incompletos ? el('span', `${l.dias} `, el('span.chip.chip-amarillo', `${l.incompletos} incompl.`)) : String(l.dias)]),
    ['Total', pesos(a.venta), pesosSigno(a.faltaSobra), numero(a.pollosEntregados), pesos(a.fiados), pesos(a.efectivo), '']);
}
function tablaGrupos(a) {
  return tabla(['Grupo', 'Ventas', 'Efectivo', 'Falta/sobra'], a.grupos.map((g) => [g.nombre, pesos(g.venta), pesos(g.efectivo), el('span.' + (g.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(g.faltaSobra))]));
}
function tablaProductos(a) {
  if (!a.productos.length) return el('p.ayuda', 'No se registraron adicionales ni sobra partido en este período.');
  return tabla(['Producto', 'Llegó (cant.)', 'Valor llegó', 'Sobró (cant.)', 'Valor sobra'],
    a.productos.map((p) => [el('span', p.especial ? el('span.insignia', icono('estrella')) : null, p.nombre), numero(p.traido), pesos(p.valorTraido), numero(p.sobra), pesos(p.valorSobra)]));
}
function tablaTienda(a) {
  const total = a.productosTienda.reduce((s, p) => s + p.valor, 0);
  return tabla(['Producto', 'Cantidad', 'Valor', '% de la tienda'],
    a.productosTienda.map((p) => [p.nombre, numero(p.cantidad), pesos(p.valor), (total ? ((p.valor / total) * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 }) : 0) + '%']),
    ['Total', '', pesos(total), '100%']);
}
function tablaDias(a, app) {
  const ids = a.porLocal.filter((l) => l.tipo !== 'arqueo' && l.dias > 0);
  return tabla(['Día', ...ids.map((l) => l.nombre), 'Total', 'Falta/sobra'],
    a.porDia.map((d) => [fechaLarga(d.fecha), ...ids.map((l) => (d.porLocal[l.id] !== undefined ? pesos(d.porLocal[l.id]) : '—')), el('strong', pesos(d.venta)), el('span.' + (d.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(d.faltaSobra))]));
}
