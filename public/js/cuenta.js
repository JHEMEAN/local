// Editor de la cuenta diaria de un local: casillas ordenadas por secciones, guiado y resumen en vivo.
import { poner, el, $$, icono, pesos, pesosSigno, numero, leerNumero, leerRuta, ponerRuta, fechaLarga, fechaCorta } from './util.js';

const C = window.Calculos;

/**
 * @param {object} o
 * @param {HTMLElement} o.form   contenedor del formulario
 * @param {HTMLElement} o.panel  contenedor del resumen
 * @param {object} o.local       local de la configuración
 * @param {object} o.cuenta      respuesta de /api/cuenta (datos, autos, guardada…)
 * @param {object} o.config
 * @param {object} [o.revision]  { marcas, avisos, validacion } cuando se revisa un escaneo
 * @param {Function} o.alCambiar se llama cuando cambia algo (para marcar "sin guardar")
 * @param {Function} o.alGuardar
 */
export function crearEditor(o) {
  const datos = o.cuenta.datos;
  const tipo = datos.tipo;
  const marcas = (o.revision && o.revision.marcas) || {};
  const autoSobro = datos.sobroAyer && !datos.sobroAyer.manual ? datos.sobroAyer.valor : null;
  const autoRecibido = datos.recibido && !datos.recibido.manual ? datos.recibido.valor : null;
  const autoPescado = datos.pescadoAyer && !datos.pescadoAyer.manual ? datos.pescadoAyer.valor : null;
  let ultimo = null;

  // ---------- casillas ----------
  function casilla(ruta, clase = 'pesos', extra = {}) {
    const v = leerRuta(datos, ruta);
    const inp = el('input.c', {
      type: 'text', inputmode: clase === 'texto' ? 'text' : 'decimal', autocomplete: 'off', spellcheck: false,
      value: clase === 'texto' ? (v ?? '') : numero(v),
      dataset: { ruta, clase },
      placeholder: extra.placeholder || '',
      'aria-label': extra.etiqueta || ruta,
      class: clase + (marcas[ruta] ? ` ia conf-${marcas[ruta]}` : ''),
      readOnly: !!extra.soloLectura,
    });
    if (marcas[ruta]) inp.title = marcas[ruta] === 'baja' ? 'La IA no está segura de este dato: revísalo con la foto' : marcas[ruta] === 'media' ? 'Leído por la IA con algo de duda' : 'Leído por la IA';
    inp.addEventListener('input', () => {
      const valor = clase === 'texto' ? inp.value : leerNumero(inp.value);
      // No se permiten negativos, salvo en conceptos de deuda o préstamo.
      const negativo = typeof valor === 'number' && valor < 0 && !(extra.permiteNegativo && extra.permiteNegativo());
      inp.classList.toggle('invalido', Number.isNaN(valor) || negativo);
      inp.title = negativo ? 'No se permiten valores negativos (solo en deudas o préstamos)' : (inp.title.startsWith('No se permiten') ? '' : inp.title);
      if (Number.isNaN(valor) || negativo) return;
      ponerRuta(datos, ruta, valor);
      if (/\.precio$/.test(ruta)) { const f = leerRuta(datos, ruta.replace(/\.precio$/, '')); if (f && f.autoPrecio) f.autoPrecio = false; }
      inp.classList.remove('conf-baja', 'conf-media');
      if (extra.alEscribir) extra.alEscribir(valor);
      cambio();
    });
    inp.addEventListener('focus', () => { inp.classList.remove('siguiente'); });
    inp.addEventListener('blur', () => {
      if (clase !== 'texto') { const v2 = leerRuta(datos, ruta); if (!inp.classList.contains('invalido')) inp.value = numero(v2); }
      if (inp.value.trim() !== '') marcarSiguiente(inp);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const abajo = casillaDeAbajo(inp);
        if (abajo) { abajo.focus(); marcarSiguiente(abajo); } // baja a la casilla de abajo (misma columna)
        else marcarSiguiente(inp);
      }
    });
    return inp;
  }

  const total = (calc, clase = '') => el('span.total' + (clase ? '.' + clase : ''), { dataset: { calc } }, '—');
  const totalFila = (ruta, campoPrecio = 'precio') => el('span.total-fila', { dataset: { fila: ruta, precio: campoPrecio } }, '');

  function seccion(num, titulo, ayuda, calc, ...contenido) {
    return el('section.tarjeta.seccion', { dataset: { num } },
      el('header.sec-cab',
        el('span.sec-num', String(num)),
        el('div.sec-tit', el('h3', titulo), ayuda ? el('p.ayuda', ayuda) : null),
        calc ? total(calc, 'grande') : null),
      el('div.sec-cuerpo', contenido));
  }

  /** Fila final con el total de cantidades y de valor de una tabla (se actualiza al escribir). */
  function filaTotal(base, campoPrecio, unidad, columnasAntes = 1, columnasDespues = 0) {
    return el('div.fila.pie',
      el('span.etq-total', 'Total'),
      ...Array(Math.max(0, columnasAntes - 1)).fill(0).map(() => el('span')),
      el('span.suma-cant', { dataset: { sumaCant: base, unidad } }, ''),
      el('span.total-fila.suma-valor', { dataset: { sumaValor: base, precio: campoPrecio } }, ''),
      ...Array(columnasDespues).fill(0).map(() => el('span')));
  }

  function tablaPrecios(base, filas, etiqueta) {
    return el('div.tabla.t-precio',
      el('div.fila.cab', el('span', 'Precio'), el('span', 'Cantidad'), el('span.der', 'Total')),
      filas.map((f, i) => el('div.fila',
        casilla(`${base}.${i}.precio`, 'pesos', { etiqueta: `Precio ${etiqueta}` }),
        casilla(`${base}.${i}.cantidad`, 'cant', { etiqueta: `Cantidad de ${etiqueta} a ${numero(f.precio)}` }),
        totalFila(`${base}.${i}`))),
      filaTotal(base, 'precio', 'pollos'),
      el('button.btn.btn-texto', { type: 'button', onclick: () => { filas.push({ precio: null, cantidad: null }); redibujar(`${base}.${filas.length - 1}.precio`); } }, icono('mas'), 'Agregar otro precio'));
  }

  /** Al escribir el nombre de un producto conocido (Configuración), se llena su precio si estaba vacío. */
  function precioDelCatalogo(base, i, nombre) {
    const fila = leerRuta(datos, `${base}.${i}`);
    if (!fila || (typeof fila.precio === 'number' && !fila.autoPrecio)) return;
    const pr = (o.config.precios || {})[o.local.id] || {};
    const k = String(nombre || '').trim().toLowerCase();
    const cat = [...(pr.adicionales || []), ...(pr.partido || [])].find((x) => String(x.nombre).trim().toLowerCase() === k);
    const inp = o.form.querySelector(`input.c[data-ruta="${base}.${i}.precio"]`);
    if (cat) {
      fila.precio = cat.precio; fila.autoPrecio = true;
      if (window.Calculos.esPescado(cat)) fila.pescado = true;
      if (inp) inp.value = numero(cat.precio);
    } else if (fila.autoPrecio) {
      fila.precio = null; fila.autoPrecio = false;
      if (inp) inp.value = '';
    }
  }

  function tablaProductos(base, filas, conCompra) {
    return el('div.tabla.t-prod',
      el('div.fila.cab', el('span', 'Producto'), el('span', 'Precio'), el('span', 'Cantidad'), el('span.der', 'Total'), el('span')),
      filas.map((f, i) => [
        el('div.fila' + (f.especial ? '.especial' : ''),
          el('span.prod',
            f.especial ? el('span.insignia', { title: 'Producto especial / de temporada' }, icono('estrella')) : null,
            f.nuevo ? casilla(`${base}.${i}.nombre`, 'texto', { placeholder: 'Escribe el producto', etiqueta: 'Nombre del producto', alEscribir: (v) => precioDelCatalogo(base, i, v) }) : el('span.nombre', f.nombre)),
          casilla(`${base}.${i}.precio`, 'pesos', { etiqueta: `Precio de ${f.nombre || 'producto'}` }),
          casilla(`${base}.${i}.cantidad`, 'cant', { etiqueta: `Cantidad de ${f.nombre || 'producto'}` }),
          totalFila(`${base}.${i}`),
          el('button.btn-icono', { type: 'button', title: 'Quitar de esta cuenta', 'aria-label': `Quitar ${f.nombre}`, onclick: () => { filas.splice(i, 1); redibujar(); cambio(); } }, icono('basura'))),
        conCompra && f.especial ? el('div.fila.sub',
          el('span.ayuda', 'Precio de compra (para la ganancia)'),
          casilla(`${base}.${i}.compra`, 'pesos', { etiqueta: `Precio de compra de ${f.nombre}`, placeholder: 'Compra' }),
          el('span'), el('span'), el('span')) : null,
      ]),
      filaTotal(base, 'precio', 'unidades', 2, 1),
      el('div.acciones-fila',
        el('button.btn.btn-texto', { type: 'button', onclick: () => { filas.push({ nombre: '', precio: null, compra: null, especial: false, cantidad: null, nuevo: true }); redibujar(`${base}.${filas.length - 1}.nombre`); } }, icono('mas'), 'Agregar producto'),
        conCompra ? el('button.btn.btn-texto', { type: 'button', onclick: () => { filas.push({ nombre: '', precio: null, compra: null, especial: true, cantidad: null, nuevo: true }); redibujar(`${base}.${filas.length - 1}.nombre`); } }, icono('estrella'), 'Agregar producto especial') : null));
  }

  function tablaConceptos(base, filas, textoAgregar) {
    return el('div.tabla.t-concepto',
      filas.map((f, i) => el('div.fila',
        casilla(`${base}.${i}.concepto`, 'texto', { etiqueta: 'Concepto', placeholder: 'Concepto' }),
        casilla(`${base}.${i}.valor`, 'pesos', { etiqueta: `Valor de ${f.concepto}`, permiteNegativo: () => window.Escaneo.esDeuda(f.concepto) }),
        el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar', title: 'Quitar', onclick: () => { filas.splice(i, 1); redibujar(); cambio(); } }, icono('basura')))),
      el('button.btn.btn-texto', { type: 'button', onclick: () => { filas.push({ concepto: '', valor: null }); redibujar(`${base}.${filas.length - 1}.concepto`); } }, icono('mas'), textoAgregar));
  }

  // ---------- Sector pescado: cuenta aparte dentro del local ----------
  function seccionPescado(num) {
    const facturas = datos.facturasPescado || (datos.facturasPescado = []);
    const nombres = [...new Set((datos.adicionales || []).filter((x) => window.Calculos.esPescado(x)).map((x) => x.nombre))];
    return seccion(num, 'Pescado', 'Trucha, bagre, cabezas, tilapia y cachama. Sigue siendo parte de la venta del local; aquí se saca su ganancia aparte.', 'pescado.ganancia',
      el('div.par',
        valorAuto('pescadoAyer.valor', 'Pescado que sobró ayer', 'Automático · sobra de pescado de la cuenta anterior', autoPescado),
        el('div.mini-total', el('span.etq', 'Pescado traído hoy'), total('pescado.traido')),
        el('div.mini-total', el('span.etq', 'Pescado que sobró hoy'), total('pescado.sobra')),
        el('div.mini-total', el('span.etq', 'Venta de pescado'), total('pescado.venta'))),
      el('div.sub-bloque',
        el('h4', 'Facturas de pescado'),
        el('p.ayuda', 'Lo que costó cada tanda. Los kilos se calculan con el precio por kilo de Configuración (precio de compra; si no hay, el de venta).'),
        el('div.tabla.t-factura',
          facturas.length ? el('div.fila.cab', el('span', 'Pescado'), el('span', 'Valor de la factura'), el('span.der', 'Kilos'), el('span')) : null,
          facturas.map((f, i) => el('div.fila',
            el('select', { 'aria-label': 'Pescado de la factura', onchange: (e) => { f.pescado = e.target.value; cambio(); } },
              nombres.map((nb) => el('option', { value: nb, selected: f.pescado === nb }, nb))),
            casilla(`facturasPescado.${i}.valor`, 'pesos', { etiqueta: `Valor de la factura de ${f.pescado}` }),
            el('span.total-fila', { dataset: { kilos: String(i) } }, ''),
            el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar factura', onclick: () => { facturas.splice(i, 1); redibujar(); cambio(); } }, icono('basura'))))),
        el('button.btn.btn-texto', { type: 'button', onclick: () => { facturas.push({ pescado: nombres[0] || 'Trucha', valor: null }); redibujar(`facturasPescado.${facturas.length - 1}.valor`); } }, icono('mas'), 'Agregar factura')),
      el('div.par',
        el('div.mini-total', el('span.etq', 'Total facturas'), total('pescado.totalFacturas')),
        el('div.mini-total', { title: 'Facturas; si un pescado no tiene factura, su precio de compra de Configuración × cantidad traída' }, el('span.etq', 'Costo del pescado'), total('pescado.costo')),
        el('div.mini-total.destacado', el('span.etq', 'Ganancia del pescado'), total('pescado.ganancia'))));
  }

  function nombreLocal(id) { return ((o.config.locales || []).find((l) => l.id === id) || {}).nombre || id || 'Otro local'; }

  function bloqueEnvio(e, i) {
    const base = `envios.${i}`;
    e.enteros = e.enteros || []; e.piezas = e.piezas || [];
    const todaSobra = !!e.todoSobra;
    return el('div.sub-bloque.envio',
      el('div.envio-cab', el('h4', 'Para ', nombreLocal(e.destino)), total(`envios.${i}.valor`)),
      el('label.toda-sobra',
        el('input', { type: 'checkbox', checked: todaSobra, onchange: (ev) => { e.todoSobra = ev.target.checked; redibujar(); cambio(); } }),
        el('span', 'Se lleva toda la sobra (pollos enteros y partido)'),
        todaSobra ? el('span.ayuda', ' · si escribes valores abajo, se usa lo escrito') : null),
      el('div.par',
        el('label', el('span.etq', 'Partido ($)'), casilla(`${base}.partido`, 'pesos', { etiqueta: `Partido para ${nombreLocal(e.destino)}`, placeholder: todaSobra ? 'Toda la sobra' : e.todoPartido ? 'Todo lo partido' : '$ 0' })),
        el('label', el('span.etq', 'Otro valor ($)'), casilla(`${base}.otros`, 'pesos', { etiqueta: `Otro valor para ${nombreLocal(e.destino)}`, placeholder: 'Opcional' }))),
      e.enteros.length ? el('div.tabla.t-precio',
        el('div.fila.cab', el('span', 'Pollo de'), el('span', 'Cantidad'), el('span.der', 'Total')),
        e.enteros.map((f, j) => el('div.fila',
          casilla(`${base}.enteros.${j}.precio`, 'pesos', { etiqueta: 'Precio del pollo enviado' }),
          casilla(`${base}.enteros.${j}.cantidad`, 'cant', { etiqueta: 'Pollos enviados' }),
          totalFila(`${base}.enteros.${j}`))),
        filaTotal(`${base}.enteros`, 'precio', 'pollos')) : null,
      e.piezas.length ? el('div.tabla.t-prod',
        el('div.fila.cab', el('span', 'Pieza'), el('span', 'Precio'), el('span', 'Cantidad'), el('span.der', 'Total'), el('span')),
        e.piezas.map((f, j) => el('div.fila',
          casilla(`${base}.piezas.${j}.nombre`, 'texto', { etiqueta: 'Pieza enviada', placeholder: 'Pieza' }),
          casilla(`${base}.piezas.${j}.precio`, 'pesos', { etiqueta: 'Precio de la pieza' }),
          casilla(`${base}.piezas.${j}.cantidad`, 'cant', { etiqueta: 'Cantidad enviada' }),
          totalFila(`${base}.piezas.${j}`),
          el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar', onclick: () => { e.piezas.splice(j, 1); redibujar(); cambio(); } }, icono('basura'))))) : null,
      el('div.acciones-fila',
        el('button.btn.btn-texto', { type: 'button', onclick: () => { e.enteros.push({ precio: 23000, cantidad: null }); redibujar(`${base}.enteros.${e.enteros.length - 1}.cantidad`); } }, icono('mas'), 'Pollos enteros'),
        el('button.btn.btn-texto', { type: 'button', onclick: () => { e.piezas.push({ nombre: '', precio: null, cantidad: null }); redibujar(`${base}.piezas.${e.piezas.length - 1}.nombre`); } }, icono('mas'), 'Piezas')));
  }

  function valorAuto(ruta, titulo, autoInfo, autoValor) {
    const obj = leerRuta(datos, ruta.replace(/\.valor$/, ''));
    const manual = obj && obj.manual;
    const caja = el('div.auto' + (manual ? '.manual' : ''));
    const inp = casilla(ruta, 'pesos', { etiqueta: titulo, soloLectura: !manual, placeholder: manual ? 'Escribe el valor' : 'Sin dato' });
    if (!manual) inp.classList.add('calculado');
    caja.append(
      el('label.etq', titulo),
      inp,
      el('div.auto-info',
        manual ? el('span', icono('lapiz'), 'Escrito a mano') : el('span', icono('recargar'), autoInfo),
        el('button.btn.btn-texto', { type: 'button', onclick: () => {
          obj.manual = !manual;
          if (!obj.manual) obj.valor = ruta.startsWith('sobro') ? autoSobro : ruta.startsWith('pescado') ? autoPescado : autoRecibido;
          redibujar(obj.manual ? ruta : null); cambio();
        } }, manual ? 'Volver a automático' : 'Corregir')));
    return caja;
  }

  // ---------- secciones por tipo de local ----------
  function construir() {
    const partes = [];
    let k = 1;
    if (tipo === 'tienda') {
      const ventas = datos.ventas || (datos.ventas = []);
      partes.push(conClave('ventas', seccion(k++, 'Ventas del día', 'Cada producto con la cantidad registrada en la factura de venta.', 'venta',
        el('div.tabla.t-venta',
          el('div.fila.cab', el('span', 'Producto'), el('span', 'Cantidad registrada en factura de venta'), el('span')),
          ventas.map((v, i) => el('div.fila',
            casilla(`ventas.${i}.producto`, 'texto', { etiqueta: 'Producto', placeholder: 'Producto' }),
            casilla(`ventas.${i}.valor`, 'pesos', { etiqueta: `Cantidad registrada en factura de venta de ${v.producto || 'producto'}` }),
            el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar', title: 'Quitar', onclick: () => { ventas.splice(i, 1); redibujar(); cambio(); } }, icono('basura')))),
          ventas.length ? el('div.fila.pie', el('span.etq-total', 'Total'), el('span.total-fila.suma-valor', { dataset: { sumaValor: 'ventas', precio: 'valor' } }, ''), el('span')) : null,
          el('button.btn.btn-texto', { type: 'button', onclick: () => { ventas.push({ producto: '', valor: null }); redibujar(`ventas.${ventas.length - 1}.producto`); } }, icono('mas'), 'Agregar venta')))));
      partes.push(conClave('fueraCaja', seccion(k++, 'Ventas que no están en caja', 'Nequi, fiados y otros.', 'fueraCaja',
        tablaConceptos('fueraCaja', datos.fueraCaja || (datos.fueraCaja = []), 'Agregar otro'),
        el('div.sub-bloque',
          el('h4', 'Dinero adicional que debe haber'),
          el('p.ayuda', 'Abonos de fiados, plata de ayer que se puso en caja, etc.'),
          tablaConceptos('adicionalCaja', datos.adicionalCaja || (datos.adicionalCaja = []), 'Agregar otro')))));
    }
    if (tipo === 'principal' || tipo === 'satelite') {
      const ent = datos.entregados;
      partes.push(conClave('entregados', seccion(k++, 'Pollos entregados al local', 'Cantidad de pollos enteros por precio.', 'totalPollos',
        tablaPrecios('entregados.filas', ent.filas, 'pollo entregado'),
        el('div.sub-bloque',
          el('h4', 'Con promedio ', el('span.opcional', 'opcional')),
          el('p.ayuda', 'Si la cuenta se saca con un precio promedio: escribe el promedio aproximado y la cantidad de pollos traídos.'),
          el('div.par',
            el('label', el('span.etq', 'Precio promedio'), casilla('entregados.promedio.precio', 'pesos', { etiqueta: 'Precio promedio' })),
            el('label', el('span.etq', 'Cantidad de pollos'), casilla('entregados.promedio.cantidad', 'cant', { etiqueta: 'Cantidad con promedio' })),
            el('div.mini-total', el('span.etq', 'Valor unitario'), total('valorUnitario')))))));

      partes.push(conClave('adicionales', seccion(k++, tipo === 'principal' ? 'Adicionales traídos hoy' : 'Partido y adicionales que se llevaron', tipo === 'principal' ? 'Piezas, pescado y otros productos que llegaron hoy.' : 'Llenar solo si se llevó pollo partido u otros productos al local.', 'totalAdicionales',
        tablaProductos('adicionales', datos.adicionales, true))));

      const antes = [];
      const info = o.cuenta.autos || {};
      if (datos.sobroAyer && datos.sobroAyer.noAplica && !datos.sobroAyer.manual) {
        antes.push(el('div.auto.no-aplica',
          el('label.etq', 'Sobró ayer'),
          el('p.ayuda', 'No se retoma: en este local los pollos que sobraron ya vienen en la lista de entregados.'),
          el('div.auto-info', el('span'), el('button.btn.btn-texto', { type: 'button', onclick: () => { datos.sobroAyer = { valor: null, manual: true, noAplica: true }; redibujar('sobroAyer.valor'); cambio(); } }, 'Escribir un valor'))));
      } else antes.push(valorAuto('sobroAyer.valor', 'Sobró ayer', info.sobroAyer && info.sobroAyer.desde ? `Automático · de la cuenta del ${fechaLarga(info.sobroAyer.desde)}` : 'Automático · no hay cuenta del día anterior', autoSobro));
      if (info.recibido) {
        const r = info.recibido || {};
        const texto = (r.esperados || []).length ? (r.de || []).length ? `Automático · lo que mandó ${r.de.join(' y ')}` : `Automático · esperando la cuenta de ${r.esperados.join(' y ')}` : 'Ningún local está configurado para enviar aquí';
        const caja = valorAuto('recibido.valor', 'Llegó de otros locales', texto, autoRecibido);
        // Por separado: cuánto llegó de cada local.
        const desglose = (datos.recibido && datos.recibido.de) || [];
        if (desglose.length && !(datos.recibido && datos.recibido.manual)) {
          caja.insertBefore(el('div.desglose', desglose.map((d) => el('div.linea', el('span', `De ${d.nombre}`), el('span.v', pesos(d.valor))))), caja.querySelector('.auto-info'));
        }
        antes.push(caja);
      }
      partes.push(conClave('antes', seccion(k++, 'Lo que ya había', 'Estos valores se llenan solos con las otras cuentas. Corrígelos solo si es necesario.', 'totalInicio', el('div.par', antes))));

      partes.push(conClave('sobraEnteros', seccion(k++, 'Sobra de pollos enteros', 'Pollos enteros que quedaron hoy.', 'sobraEnteros',
        tablaPrecios('sobraEnteros.filas', datos.sobraEnteros.filas, 'pollo sobrante'),
        el('div.sub-bloque',
          el('h4', 'Sobra con promedio ', el('span.opcional', 'opcional')),
          el('div.par',
            el('label', el('span.etq', 'Cantidad de pollos'), casilla('sobraEnteros.promedioCantidad', 'cant', { etiqueta: 'Sobra de pollos con promedio' })),
            el('div.mini-total', el('span.etq', '× valor unitario'), total('valorUnitario')))))));

      partes.push(conClave('sobraPartido', seccion(k++, 'Sobra de pollos partidos', 'Piezas y productos que quedaron.', 'sobraPartido',
        tablaProductos('sobraPartido', datos.sobraPartido, false))));

      const movs = [
        el('label', el('span.etq', 'Pollos partidos hoy'), casilla('partidos.cantidad', 'cant', { etiqueta: 'Pollos partidos hoy', placeholder: 'Ej. 3,5' })),
        el('label', el('span.etq', 'Cobro por partir'), casilla('partidos.cobro', 'pesos', { etiqueta: 'Cobro por partir cada pollo' })),
        el('div.mini-total', el('span.etq', 'Cobro de partidos'), total('cobroPartidos')),
      ];
      partes.push(conClave('partidos', seccion(k++, 'Pollos partidos', 'Los partidos a lo largo cuentan 0,5 (ej. 3,5).', 'cobroPartidos',
        el('div.par', movs),
        el('div.par', el('label.ancho', el('span.etq', 'Efectivo de pollos y otros llevados a otros locales sin vender'), casilla('llevadoOtros', 'pesos', { etiqueta: 'Llevado a otros locales' }))))));

      if (tipo === 'principal' || (datos.facturasPescado || []).length) partes.push(conClave('pescado', seccionPescado(k++)));

      if ((datos.envios || []).length) {
        partes.push(conClave('envios', seccion(k++, 'Envíos a otros locales', 'Lo que sale de la sobra hacia otros locales. Al Principal se le lleva por defecto todo lo partido.', 'llevaTotal',
          datos.envios.map((e, i) => bloqueEnvio(e, i)),
          el('div.par',
            el('div.mini-total', el('span.etq', 'Sobra contada hoy'), total('sobraTotal')),
            el('div.mini-total', el('span.etq', '− Enviado a otros locales'), total('llevaTotal')),
            el('div.mini-total.destacado', el('span.etq', 'Total sobra en local'), total('sobraManana'))))));
      }

      partes.push(conClave('fueraCaja', seccion(k++, 'Ventas que no están en caja', 'Dinero sacado de caja: Nequi, fiados y otros.', 'fueraCaja',
        tablaConceptos('fueraCaja', datos.fueraCaja, 'Agregar otro'),
        el('div.sub-bloque',
          el('h4', 'Dinero adicional que debe haber'),
          el('p.ayuda', 'Pagos de fiados, adelantos y otros ingresos que no son ventas del día.'),
          tablaConceptos('adicionalCaja', datos.adicionalCaja, 'Agregar otro')))));
    }

    const a = datos.arqueo;
    partes.push(conClave('arqueo', seccion(k++, 'Arqueo de caja', 'Cuenta los billetes y monedas. Si se contó de otra forma, escribe el total contado abajo.', 'hayEfectivo',
      el('div.dos-col',
        el('div', el('h4', 'Billetes'), el('div.tabla.t-denom',
          a.billetes.map((b, i) => el('div.fila', el('span.denom', pesos(b.denominacion)), casilla(`arqueo.billetes.${i}.cantidad`, 'cant', { etiqueta: `Billetes de ${numero(b.denominacion)}` }), totalFila(`arqueo.billetes.${i}`, 'denominacion'))),
          filaTotal('arqueo.billetes', 'denominacion', 'billetes'))),
        el('div', el('h4', 'Monedas'), el('div.tabla.t-denom',
          a.monedas.map((m, i) => el('div.fila', el('span.denom', pesos(m.denominacion)), casilla(`arqueo.monedas.${i}.cantidad`, 'cant', { etiqueta: `Monedas de ${numero(m.denominacion)}` }), totalFila(`arqueo.monedas.${i}`, 'denominacion'))),
          filaTotal('arqueo.monedas', 'denominacion', 'monedas')))),
      el('div.par',
        el('label', el('span.etq', 'O total contado sin arqueo'), casilla('arqueo.totalDirecto', 'pesos', { etiqueta: 'Total contado sin arqueo' })),
        el('div.mini-total', el('span.etq', 'Billetes + monedas'), total('arqueo.contado'))),
      el('div.sub-bloque',
        el('h4', 'Ventas después de contar'),
        el('p.ayuda', 'No olvides quitar de la sobra lo que se vendió después de apuntar.'),
        el('div.tabla.t-simple',
          a.ventasDespues.map((v, i) => el('div.fila', casilla(`arqueo.ventasDespues.${i}.valor`, 'pesos', { etiqueta: `Venta después de contar ${i + 1}` })))),
        el('button.btn.btn-texto', { type: 'button', onclick: () => { a.ventasDespues.push({ valor: null }); redibujar(`arqueo.ventasDespues.${a.ventasDespues.length - 1}.valor`); } }, icono('mas'), 'Agregar venta')))));

    if ((tipo === 'principal' || tipo === 'satelite') && (datos.ventasAnotadas || []).length) {
      partes.push(conClave('comparacion', seccion(k++, 'Comparación: "VENTA" anotada en la hoja', 'Lo que la persona anotó como vendido. No entra en la cuenta: solo se compara con lo calculado.', null,
        el('ul.ventas-anotadas', datos.ventasAnotadas.map((v) => el('li', `${v.cantidad ?? ''} ${v.producto}${v.precio ? ' de ' + pesos(v.precio) : ''}`))),
        el('div.comparacion', { dataset: { comparacion: '1' } }))));
    }

    partes.push(conClave('costos', seccion(k++, 'Compras y costos', 'Para la contabilidad mensual (ej. compra de pescado).', 'costos',
      tablaConceptos('costos', datos.costos || (datos.costos = []), 'Agregar costo'))));
    return ordenar(partes);
  }

  function conClave(clave, seccionEl) { seccionEl.dataset.clave = clave; return seccionEl; }
  /** Ordena las secciones según el orden configurado para el local (las que no estén en la lista van al final) y las renumera. */
  function ordenar(partes) {
    const orden = (o.local && Array.isArray(o.local.ordenSecciones) && o.local.ordenSecciones.length) ? o.local.ordenSecciones : null;
    const lista = partes.filter(Boolean);
    if (orden) lista.sort((x, y) => { const ix = orden.indexOf(x.dataset.clave), iy = orden.indexOf(y.dataset.clave); return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy); });
    lista.forEach((sec, i) => { sec.dataset.num = String(i + 1); const n = sec.querySelector('.sec-num'); if (n) n.textContent = String(i + 1); });
    return lista;
  }

  // ---------- guiado: la casilla siguiente se resalta ----------
  function casillas() { return $$('input.c', o.form).filter((i) => !i.readOnly && i.offsetParent !== null); }
  // Orden del guiado (Enter → siguiente): salta los precios y nombres que ya vienen escritos; se llenan cantidades y valores.
  function casillasGuia(actual) {
    return casillas().filter((i) => i === actual || !(i.value.trim() !== '' && (/\.(precio|cobro|compra)$/.test(i.dataset.ruta) || i.dataset.clase === 'texto')));
  }
  /**
   * Enter = bajar: la casilla de la fila de abajo en la misma columna (misma tabla).
   * Si es la última fila, la siguiente casilla por llenar en el orden de la cuenta.
   */
  function casillaDeAbajo(actual) {
    const campo = (actual.dataset.ruta || '').split('.').pop();
    const tabla = actual.closest('.tabla');
    if (tabla) {
      const columna = $$('input.c', tabla).filter((i) => !i.readOnly && (i.dataset.ruta || '').split('.').pop() === campo);
      const j = columna.indexOf(actual);
      if (j >= 0 && columna[j + 1]) return columna[j + 1];
    }
    const lista = casillasGuia(actual);
    return lista[lista.indexOf(actual) + 1] || null;
  }

  function marcarSiguiente(actual) {
    const lista = casillasGuia(actual);
    for (const i of lista) i.classList.remove('siguiente');
    const idx = lista.indexOf(actual);
    const sig = lista[idx + 1] || null;
    if (sig) sig.classList.add('siguiente');
    return sig;
  }
  function marcarInicio() {
    const lista = casillas();
    const primera = lista.find((i) => i.classList.contains('conf-baja')) || lista.find((i) => i.value.trim() === '' && i.dataset.clase !== 'texto') || lista[0];
    if (primera) primera.classList.add('siguiente');
  }

  // ---------- cálculos en vivo ----------
  function actualizar() {
    const r = C.calcular(datos, (o.config.precios || {})[o.local.id]);
    for (const s of $$('[data-calc]', o.form)) {
      const v = leerRuta(r, s.dataset.calc);
      s.textContent = typeof v === 'number' ? pesos(v) : '—';
      s.classList.toggle('cero', !v);
    }
    // Totales al final de cada tabla: cuántos (pollos, piezas, billetes…) y cuánto valen.
    for (const s of $$('[data-suma-cant]', o.form)) {
      const lista = leerRuta(datos, s.dataset.sumaCant) || [];
      const cant = lista.reduce((t, f) => t + (Number(f.cantidad) || 0), 0);
      s.textContent = cant ? `${numero(cant)} ${s.dataset.unidad}` : '';
    }
    for (const s of $$('[data-suma-valor]', o.form)) {
      const lista = leerRuta(datos, s.dataset.sumaValor) || [];
      const campo = s.dataset.precio;
      const v = lista.reduce((t, f) => t + (campo === 'valor' ? (Number(f.valor) || 0) : (Number(f[campo]) || 0) * (Number(f.cantidad) || 0)), 0);
      s.textContent = v ? pesos(v) : '';
    }
    for (const s of $$('[data-fila]', o.form)) {
      const f = leerRuta(datos, s.dataset.fila);
      const v = f ? (Number(f[s.dataset.precio]) || 0) * (Number(f.cantidad) || 0) : 0;
      s.textContent = v ? pesos(v) : '';
    }
    for (const s of $$('section.seccion', o.form)) {
      const llena = $$('input.c', s).some((i) => i.value.trim() !== '' && !i.readOnly && i.dataset.clase !== 'texto' && !/\.precio$|\.cobro$/.test(i.dataset.ruta));
      s.classList.toggle('llena', llena);
    }
    (datos.envios || []).forEach((e, i) => {
      const ph = o.form.querySelector(`input.c[data-ruta="envios.${i}.partido"]`);
      const calc = (r.envios || [])[i];
      if (ph && calc && calc.todaLaSobra) ph.placeholder = `Toda la sobra: ${pesos(calc.valor)}`;
      else if (ph && e.todoPartido) ph.placeholder = `Todo lo partido: ${pesos(r.sobraPartido)}`;
    });
    for (const k of $$('[data-kilos]', o.form)) {
      const f = r.pescado && r.pescado.facturas[Number(k.dataset.kilos)];
      k.textContent = f && f.kilos ? `${numero(Math.round(f.kilos * 10) / 10)} kg a ${pesos(f.precioKilo)}/kg` : '';
    }
    const comp = o.form.querySelector('[data-comparacion]');
    if (comp) {
      const anotados = (datos.ventasAnotadas || []).filter((v) => /pollo/i.test(v.producto) && !/pechug|ala|pierna|pernil/i.test(v.producto)).reduce((s2, v) => s2 + (Number(v.cantidad) || 0), 0);
      const cuadra = anotados === r.pollosVendidos;
      poner(comp, el('div.linea.' + (cuadra ? 'ok' : 'mal'), el('span', icono(cuadra ? 'check' : 'alerta'), 'Pollos enteros vendidos'),
        el('span.v', `Hoja: ${numero(anotados)} · Cálculo: ${numero(r.pollosVendidos)} (entregados − sobrantes − partidos)`)));
    }
    dibujarPanel(r);
  }

  function linea(texto, valor, clase = '') { return el('div.linea' + (clase ? '.' + clase : ''), el('span', texto), el('span.v', valor)); }
  function dibujarPanel(r) {
    const pend = C.pendientes(datos);
    const fs = r.faltaSobra;
    const sinArqueo = pend.includes('Arqueo de caja');
    const estadoCaja = r.tipo === 'arqueo' ? null : sinArqueo ? ['pendiente', 'Falta contar la caja', icono('reloj')] : fs === 0 ? ['cuadra', 'Cuadra la caja', icono('check')] : fs > 0 ? ['sobra', `Sobran ${pesos(fs)}`, icono('mas')] : ['falta', `Faltan ${pesos(-fs)}`, icono('alerta')];
    const revision = o.revision;
    poner(o.panel, 
      revision ? panelRevision(revision) : null,
      el('div.tarjeta.resumen',
        el('div.res-cab', el('span.etq', r.tipo === 'arqueo' ? 'Total en efectivo' : 'Venta del día'), el('strong.cifra', pesos(r.tipo === 'arqueo' ? r.hayEfectivo : r.venta))),
        estadoCaja ? el('div.caja-estado.' + estadoCaja[0], estadoCaja[2], estadoCaja[1]) : null,
        r.tipo === 'arqueo' ? [
          linea('Billetes', pesos(r.arqueo.billetes)), linea('Monedas', pesos(r.arqueo.monedas)), linea('Ventas después de contar', pesos(r.arqueo.despues)),
        ] : r.tipo === 'tienda' ? [
          linea(`Ventas (${r.lineas} líneas)`, pesos(r.venta), 'fuerte'),
          linea('− Ventas fuera de caja', pesos(r.fueraCaja)),
          linea('+ Dinero adicional', pesos(r.adicionalCaja)),
          linea('Debe haber en efectivo', pesos(r.debeHaber), 'fuerte'),
          linea('Hay en efectivo', pesos(r.hayEfectivo), 'fuerte'),
        ] : [
          linea('Total traído hoy', pesos(r.totalTraido)),
          datos.sobroAyer && datos.sobroAyer.noAplica && !datos.sobroAyer.manual ? null : linea('+ Sobró ayer', pesos(r.sobroAyer)),
          ((datos.recibido && !datos.recibido.manual && datos.recibido.de) || []).length
            ? datos.recibido.de.map((d) => linea(`+ Llegó de ${d.nombre}`, pesos(d.valor)))
            : r.recibido || (o.cuenta.autos && o.cuenta.autos.recibido) ? linea('+ Llegó de otros locales', pesos(r.recibido)) : null,
          linea('= Total inicial', pesos(r.totalInicio), 'fuerte'),
          linea('− Sobra hoy', pesos(r.sobraTotal)),
          linea('+ Cobro de partidos', pesos(r.cobroPartidos)),
          r.llevadoOtros ? linea('− Llevado a otros locales', pesos(r.llevadoOtros)) : null,
          linea('= Venta del día', pesos(r.venta), 'fuerte'),
          r.pescado && r.pescado.hay ? linea('   de la cual pescado', pesos(r.pescado.venta)) : null,
          r.pescado && r.pescado.hay ? linea('Ganancia del pescado', pesos(r.pescado.ganancia)) : null,
          el('hr'),
          linea('− Ventas fuera de caja', pesos(r.fueraCaja)),
          linea('+ Dinero adicional', pesos(r.adicionalCaja)),
          linea('Debe haber en efectivo', pesos(r.debeHaber), 'fuerte'),
          linea('Hay en efectivo', pesos(r.hayEfectivo), 'fuerte'),
          (r.envios || []).length ? [el('hr'), r.envios.map((e) => linea(`Envía a ${nombreLocal(e.destino)}`, pesos(e.valor))), linea('Total sobra en local', pesos(r.sobraManana), 'fuerte')] : null,
        ],
        pend.length ? el('div.pendientes', el('span.etq', 'Faltan datos'), el('div.chips', pend.map((p) => el('span.chip', p)))) : el('div.pendientes.ok', icono('check'), 'Todos los datos principales están llenos'),
        el('button.btn.btn-rojo.btn-bloque', { type: 'button', onclick: () => o.alGuardar() }, icono('guardar'), revision ? 'Confirmar y guardar' : 'Guardar cuenta'),
        el('p.ayuda.centro', revision ? 'Revisa la foto y confirma: los escaneos no se guardan solos.'
          : o.cuenta.guardada ? `Se guarda automáticamente · última vez ${new Date(o.cuenta.actualizado).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Se guarda automáticamente al escribir')));
  }

  function panelRevision(rev) {
    const val = rev.validacion || [];
    return el('div.tarjeta.revision',
      el('div.rev-cab', icono('ia'), el('strong', 'Revisión del escaneo'), el('button.btn.btn-texto', { type: 'button', onclick: () => o.alDescartar && o.alDescartar() }, 'Descartar')),
      el('div.rev-fotos' + ((rev.imagenes || []).length > 1 ? '.varias' : ''), (rev.imagenes || []).map((src, i) => el('a.rev-foto', { href: src, target: '_blank', title: 'Abrir la foto en grande' }, el('img', { src, alt: `Foto ${i + 1} de la hoja escaneada` })))),
      (rev.imagenes || []).length > 1 ? el('p.ayuda', `${rev.imagenes.length} fotos aplicadas a esta cuenta: sus valores se sumaron.`) : null,
      el('div.leyenda', el('span.muestra.ia'), 'Leído por la IA', el('span.muestra.conf-baja'), 'Revisar: dudoso'),
      val.length ? el('div.validacion', el('span.etq', 'Totales escritos en la hoja'),
        val.map((v) => el('div.linea.' + (v.cuadra ? 'ok' : 'mal'), el('span', icono(v.cuadra ? 'check' : 'alerta'), v.concepto), el('span.v', (v.concepto === "Falta o sobra" ? pesosSigno : pesos)(v.calculado) + (v.cuadra ? "" : ` · hoja: ${pesos(v.escrito)}`))))) : null,
      (rev.avisos || []).length ? el('ul.avisos-rev', rev.avisos.map((a) => el('li', a))) : null,
      rev.observaciones ? el('p.ayuda', icono('nota'), ' ', rev.observaciones) : null);
  }

  function cambio() { actualizar(); o.alCambiar && o.alCambiar(); }

  function redibujar(enfocar) {
    const y = window.scrollY;
    poner(o.form, ...construir());
    actualizar();
    window.scrollTo(0, y);
    if (enfocar) {
      const i = o.form.querySelector(`input.c[data-ruta="${enfocar}"]`);
      if (i) { i.focus(); }
    } else marcarInicio();
  }

  redibujar();
  return {
    refrescar: () => actualizar(),
    datos: () => datos,
    resumen: () => C.calcular(datos, (o.config.precios || {})[o.local.id]),
    enfocarPrimera: () => { const i = o.form.querySelector('input.c.siguiente') || casillas()[0]; if (i) i.focus(); },
    ultimo: () => ultimo,
  };
}

export { fechaCorta, pesosSigno };
