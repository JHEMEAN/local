// Análisis semanal y mensual: ventas, ganancia estimada, falta/sobra, pollos y productos.
import { poner, el, icono, api, aviso, modal, leerNumero, pesos, pesosSigno, pesosCorto, numero, hoy, sumarDias, inicioSemana, finDeMes, nombreMes, fechaCorta, fechaLarga, diaSemana, deFecha, aFecha } from './util.js';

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
    api(`/analisis?desde=${r.desde}&hasta=${r.hasta}&modo=${modo}`),
    api(`/analisis?desde=${ra.desde}&hasta=${ra.hasta}&modo=${modo}`),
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
        kpi(a.mensual ? 'Ganancia neta del mes' : 'Ganancia bruta (sin gastos fijos)', pesos(a.ganancia), !a.mensual ? 'La ganancia neta se calcula por mes (vista Mes)' : a.gastosFaltantes ? 'Faltan gastos del mes por registrar' : !a.costoCubierto ? 'Parcial: falta el costo de algún pescado' : a.mesIncompleto ? `Mes sin terminar: gastos fijos por los días registrados (${pesos(a.gastos || 0)} de ${pesos(a.gastosMes || 0)} del mes)` : 'Ventas − costo del pollo − pescado − gastos del mes', a.gastosFaltantes || !a.costoCubierto),
        kpi('Ganancia del pescado', pesos(a.pescado ? a.pescado.ganancia : 0), a.pescado && a.pescado.venta ? `Venta de pescado ${pesos(a.pescado.venta)} − costo ${pesos(a.pescado.costo || 0)}` : 'Sin movimiento de pescado', false),
        kpi('Ahorro separado', pesos(a.ahorro ? a.ahorro.total : 0), a.ahorro && a.ahorro.dias.length ? `${a.ahorro.dias.length} cierre(s) · sigue siendo ganancia` : 'Sin cierres en el período'),
        kpi('Falta / sobra en caja', pesosSigno(a.faltaSobra), (a.faltaSobra < 0 ? 'Faltante acumulado' : 'Sobrante acumulado') + ' · solo días con la caja contada' + (a.sinCaja ? ` · ${a.sinCaja} cuenta(s) sin contar la caja no cuentan` : ''), a.faltaSobra < 0),
        kpi('Pollos vendidos', numero(a.pollosVendidos || 0), `Costo ${pesos(a.costoPollos || 0)} · ${numero(a.pollosEntregados)} entregados · ${numero(a.pollosPartidos)} partidos`),
        kpi('Fiados', pesos(a.fiados), `Nequi: ${pesos(a.nequi)}`),
        kpi('Días registrados', String(a.dias), a.incompletos ? `${a.incompletos} cuenta(s) con datos faltantes` : 'Todas completas', a.incompletos > 0)),
      el('div.tarjeta.grafico-tarjeta',
        el('div.tarjeta-cab', el('h2', 'Ventas por día'), el('span.ayuda', 'Todos los locales')),
        graficoBarras(a.porDia, r, app)),
      tarjetaGanancia(a, r, recargar),
      el('div.dos-col.ancho',
        el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Por local')), tablaLocales(a)),
        el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Por grupo')), tablaGrupos(a))),
      el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Productos'), el('span.ayuda', 'Adicionales que llegaron y lo que sobró partido')), tablaProductos(a)),
      tarjetaCaja(a),
      el('div.dos-col.ancho',
        el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Dinero adicional'), el('span.ayuda', 'Abonos, adelantos y lo que se agregue')), tablaConceptos(a.adicionalPorConcepto, 'No hubo dinero adicional.')),
        el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Compras y costos'), el('span.ayuda', 'Casillas de "Compras y costos"')), tablaConceptos(a.costosPorConcepto, 'No se registraron compras ni costos.'))),
      a.mensual && (a.gastosPorConcepto || []).length ? el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Gastos fijos por concepto'), el('span.ayuda', 'Del mes')),
        tabla(['Concepto', 'Valor', 'Locales'], a.gastosPorConcepto.map((g) => [g.concepto, pesos(g.valor), g.unidades.join(', ')]), ['Total', pesos(a.gastos || 0), ''])) : null,
      a.pescado && a.pescado.tipos.length ? el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Pescado'), el('span.ayuda', 'Parte del Local Principal, con su ganancia aparte')), tablaPescado(a.pescado)) : null,
      a.ahorro && a.ahorro.dias.length ? el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Ahorro'), el('span.ayuda', 'Se separa del cierre definitivo de cada día; no se resta de la ganancia')), tablaAhorro(a.ahorro)) : null,
      (a.productosTienda || []).length ? el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Productos vendidos en la tienda'), el('span.ayuda', 'Mecato · según lo registrado en las facturas de venta')), tablaTienda(a)) : null,
      el('div.tarjeta', el('div.tarjeta-cab', el('h2', 'Detalle por día')), tablaDias(a, app)),
    ]));
}

// ---------- ganancia y gastos fijos ----------
function tarjetaGanancia(a, r, recargar) {
  const mes = r.desde.slice(0, 7);
  const lista = a.gananciaPorUnidad || [];
  const ventas = (u) => {
    const partes = [];
    if (u.ventaPollo) partes.push(`pollo ${pesos(u.ventaPollo)}`);
    if (u.ventaPescado) partes.push(`pescado ${pesos(u.ventaPescado)}`);
    if (u.ventaMecato) partes.push(`mecato ${pesos(u.ventaMecato)}`);
    return el('span', { title: partes.join(' + ') }, el('strong', pesos(u.venta)), partes.length > 1 ? el('span.desglose-venta', partes.join(' + ')) : null);
  };
  const etiquetaGastos = (u) => el('span', pesos(u.total), u.diasMes && u.dias < u.diasMes ? el('span.desglose-venta', `${u.dias} de ${u.diasMes} días · mes: ${pesos(u.totalMes)}`) : null, u.vacio ? el('span.chip.chip-amarillo', 'sin gastos') : u.porDefecto ? el('span.chip', { title: 'Valores por defecto de Configuración' }, 'por defecto') : u.estimado ? el('span.chip', { title: 'Se usaron los gastos del último mes registrado' }, 'mes anterior') : null);
  const cab = a.mensual
    ? ['Local', 'Ventas', 'Costo pollo', 'Costo pescado', 'Otros costos', a.mesIncompleto ? 'Gastos fijos (días registrados)' : 'Gastos fijos del mes', 'Ganancia neta']
    : ['Local', 'Ventas', 'Costo pollo', 'Costo pescado', 'Otros costos', 'Ganancia bruta'];
  const filas = lista.map((u) => [
    u.nombre, ventas(u), el('span', pesos(u.costoPollo), u.pollosVendidos ? el('span.desglose-venta', `${numero(u.pollosVendidos)} pollos × costo`) : null), pesos(u.costoPescado), pesos(u.costoOtros),
    ...(a.mensual ? [etiquetaGastos(u)] : []),
    el('strong.' + (u.ganancia < 0 ? 'neg' : 'pos'), pesosSigno(a.mensual ? u.ganancia : u.gananciaBruta)),
  ]);
  const suma = (k) => lista.reduce((t, u) => t + (u[k] || 0), 0);
  const pie = ['Total', pesos(suma('venta')), pesos(suma('costoPollo')), pesos(suma('costoPescado')), pesos(suma('costoOtros')), ...(a.mensual ? [pesos(a.gastos || 0)] : []), el('strong.' + (a.ganancia < 0 ? 'neg' : 'pos'), pesosSigno(a.ganancia))];
  return el('div.tarjeta',
    el('div.tarjeta-cab',
      el('div', el('h2', a.mensual ? 'Ganancia neta por local (mes)' : 'Ganancia bruta por local (semana)'),
        el('span.ayuda', a.mensual
          ? 'Ventas − costo del pollo − costo del pescado − otros costos − gastos fijos del mes. Principal: pollo + pescado. Terminal: pollo + mecato.'
          : 'Sin gastos fijos: la ganancia neta se calcula por mes. Cambia a "Mes" para verla.'),
        el('p.ayuda', 'Costo del pollo = pollos vendidos × costo por pollo. Lo partido que se envía a otro local lleva su costo a ese local (pollos equivalentes = valor enviado ÷ (precio promedio + cobro por partir)), porque allá se vende.')),
      el('button.btn', { type: 'button', onclick: () => editarGastos(mes, recargar) }, icono('lapiz'), `Gastos de ${nombreMes(mes)}`)),
    tabla(cab, filas, pie));
}

async function editarGastos(mes, alGuardar) {
  const g = await api('/gastos/' + mes);
  const bloques = g.unidades.map((u) => {
    const items = u.items.map((x) => ({ ...x }));
    const lista = el('div.tabla.t-concepto');
    const total = el('strong');
    const recalcular = () => { total.textContent = pesos(items.reduce((s, x) => s + (typeof x.valor === 'number' ? x.valor : 0), 0)); };
    const dibujar = () => {
      poner(lista, items.map((x, i) => el('div.fila',
        el('input.c.texto', { type: 'text', value: x.concepto, 'aria-label': 'Concepto', oninput: (e) => { x.concepto = e.target.value; } }),
        el('input.c.pesos', { type: 'text', inputmode: 'decimal', value: x.valor == null ? '' : numero(x.valor), placeholder: '$ 0', 'aria-label': `Valor de ${x.concepto}`,
          oninput: (e) => { const v = leerNumero(e.target.value); const mal = Number.isNaN(v) || (typeof v === 'number' && v < 0); e.target.classList.toggle('invalido', mal); if (!mal) { x.valor = v; recalcular(); } },
          onblur: (e) => { if (!e.target.classList.contains('invalido')) e.target.value = x.valor == null ? '' : numero(x.valor); } }),
        el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar', onclick: () => { items.splice(i, 1); dibujar(); recalcular(); } }, icono('basura')))));
    };
    dibujar(); recalcular();
    const caja = el('div.gasto-unidad',
      el('div.gasto-cab', el('h3', u.nombre), total),
      u.copiadoDe ? el('p.ayuda', `Copiado de ${nombreMes(u.copiadoDe)}. Corrige lo que cambió y guarda.`) : u.porDefecto ? el('p.ayuda', 'Valores por defecto de Configuración. Corrige lo que cambió y guarda.') : u.vacio ? el('p.ayuda', 'Aún no hay gastos registrados.') : null,
      lista,
      el('button.btn.btn-texto', { type: 'button', onclick: () => { items.push({ concepto: '', valor: null }); dibujar(); lista.querySelector('.fila:last-child input').focus(); } }, icono('mas'), 'Agregar gasto'));
    return { u, items, caja };
  });
  const m = modal(`Gastos fijos · ${nombreMes(mes)}`, [
    el('p.ayuda', 'Gastos mensuales de cada local. Terminal y Mecato comparten los del Grupo 2.'),
    el('div.gastos-grid', bloques.map((b) => b.caja)),
    el('div.acciones',
      el('button.btn', { type: 'button', onclick: () => m.cerrar() }, 'Cancelar'),
      el('button.btn.btn-rojo', { type: 'button', onclick: async () => {
        try {
          for (const b of bloques) await api(`/gastos/${mes}/${b.u.id}`, { method: 'PUT', body: { items: b.items } });
          m.cerrar(); aviso(`Gastos de ${nombreMes(mes)} guardados`, 'ok'); alGuardar();
        } catch (e) { aviso(e.message, 'error'); }
      } }, icono('guardar'), 'Guardar gastos')),
  ], { ancho: true });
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
    ls.map((l) => [l.nombre, l.tipo === 'arqueo' ? '—' : pesos(l.venta), l.tipo === 'arqueo' ? '—' : el('span', el('span.' + (l.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(l.faltaSobra)), l.sinCaja ? el('span.chip.chip-amarillo', { title: 'Días sin contar la caja: no se suman en falta/sobra' }, `${l.sinCaja} sin contar`) : null), l.tipo === 'arqueo' ? '—' : numero(l.pollosEntregados), pesos(l.fiados), pesos(l.efectivo), l.incompletos ? el('span', `${l.dias} `, el('span.chip.chip-amarillo', `${l.incompletos} incompl.`)) : String(l.dias)]),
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
const NOMBRE_CAJA = { nequi: 'Nequi', fiado: 'Fiado', irma: 'Irma', facturas: 'Pagado en facturas', otros: 'Otros' };
function tarjetaCaja(a) {
  const t = a.cajaTipos || {};
  const total = Object.values(t).reduce((x, y) => x + y, 0);
  return el('div.tarjeta',
    el('div.tarjeta-cab', el('h2', 'Dinero que no está en caja'), el('span.ayuda', 'Todas las casillas, también las que se agregaron en el día')),
    el('div.cierre-caja-grid', Object.keys(NOMBRE_CAJA).map((k) => el('div', el('span.etq', NOMBRE_CAJA[k]), el('strong', pesos(t[k] || 0)))), el('div.suma', el('span.etq', 'Total'), el('strong', pesos(total)))),
    (a.fueraCajaPorConcepto || []).length ? el('details.detalle', el('summary', 'Ver cada casilla'),
      tabla(['Casilla', 'Se suma en', 'Veces', 'Valor'], a.fueraCajaPorConcepto.map((x) => [x.concepto, NOMBRE_CAJA[x.tipo] || 'Otros', String(x.veces), pesos(x.valor)]))) : null);
}
function tablaConceptos(lista, vacio) {
  if (!(lista || []).length) return el('p.ayuda', vacio);
  return tabla(['Concepto', 'Veces', 'Valor'], lista.map((x) => [x.concepto, String(x.veces), pesos(x.valor)]), ['Total', '', pesos(lista.reduce((s2, x) => s2 + x.valor, 0))]);
}
function tablaPescado(p) {
  return tabla(['Pescado', 'Llegó', 'Valor llegó', 'Valor sobra', 'Facturas', 'Costo', 'Kilos facturados'],
    p.tipos.map((t) => [t.nombre, numero(t.cantidadTraida), pesos(t.traido), pesos(t.sobra), pesos(t.facturas), el('span', { title: t.facturas ? 'Según las facturas' : 'Sin factura: precio de compra de Configuración × cantidad' }, pesos(t.costo || 0)), t.kilos ? numero(Math.round(t.kilos * 10) / 10) + ' kg' : '—']),
    ['Total', '', pesos(p.traido), pesos(p.sobra), pesos(p.facturas), pesos(p.costo || 0), p.kilos ? numero(Math.round(p.kilos * 10) / 10) + ' kg' : '']);
}
function tablaAhorro(ah) {
  return tabla(['Día', 'Ahorro', 'Acumulado'], (() => { let acc = 0; return ah.dias.map((d) => { acc += d.valor; return [fechaLarga(d.fecha), pesos(d.valor), pesos(acc)]; }); })(),
    ['Total', pesos(ah.total), '']);
}
function tablaTienda(a) {
  const total = a.productosTienda.reduce((s, p) => s + p.valor, 0);
  return tabla(['Producto', 'Veces', 'Valor', '% de la tienda'],
    a.productosTienda.map((p) => [p.nombre, numero(p.cantidad), pesos(p.valor), (total ? ((p.valor / total) * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 }) : 0) + '%']),
    ['Total', '', pesos(total), '100%']);
}
function tablaDias(a, app) {
  const ids = a.porLocal.filter((l) => l.tipo !== 'arqueo' && l.dias > 0);
  return tabla(['Día', ...ids.map((l) => l.nombre), 'Total', 'Falta/sobra'],
    a.porDia.map((d) => [fechaLarga(d.fecha), ...ids.map((l) => (d.porLocal[l.id] !== undefined ? pesos(d.porLocal[l.id]) : '—')), el('strong', pesos(d.venta)), el('span.' + (d.faltaSobra < 0 ? 'neg' : 'pos'), pesosSigno(d.faltaSobra))]));
}
