/*
 * Punto Fresco — inserta lo que la IA leyó de la foto en las casillas de la cuenta.
 * Devuelve la cuenta nueva + las marcas por casilla (para resaltar lo llenado por la IA y lo dudoso).
 *
 * Reglas:
 *  - Un día puede tener varias fotos por local: los valores de cada foto SE SUMAN a lo que ya hay.
 *    (La misma foto no se puede aplicar dos veces: se lleva la lista de escaneos aplicados en la cuenta.)
 *  - Filas repetidas dentro de la misma hoja (ej. "4p25" dos veces) también se suman.
 *  - No se aceptan valores negativos, salvo en conceptos de deuda o préstamo.
 *  - La IA no hace cuentas: los partidos "a lo largo" (0,5) los suma el código.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calculos'));
  else root.Escaneo = factory(root.Calculos);
})(typeof self !== 'undefined' ? self : this, function (Calculos) {
  'use strict';

  const normal = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const esDeuda = (concepto) => /deuda|presta/.test(normal(concepto));
  const PEOR = { alta: 0, media: 1, baja: 2 };
  const peor = (a, b) => (PEOR[a] >= PEOR[b] ? a : b);

  /**
   * Busca un producto por nombre o alias.
   * @returns {{i:number, exacto:boolean}}  i = -1 si no hay coincidencia
   */
  function emparejar(lista, nombre) {
    const k = normal(nombre);
    if (!k) return { i: -1, exacto: false };
    const nombres = (x) => [x.nombre, ...((x.alias) || [])].map(normal).filter(Boolean); // las filas sin nombre no se emparejan
    let i = lista.findIndex((x) => nombres(x).includes(k));
    if (i >= 0) return { i, exacto: true };
    // Los números deben coincidir ("pernil de 9" ≠ "pernil de 10"; "largo 12" ≠ "largo de 11").
    const numeros = (s) => (s.match(/\d+/g) || []).join(',');
    const nk = numeros(k);
    const candidatos = [];
    lista.forEach((x, j) => nombres(x).forEach((nx) => { if (numeros(nx) === nk) candidatos.push({ j, nx }); }));
    const c1 = candidatos.find((c) => c.nx.startsWith(k) || k.startsWith(c.nx));
    if (c1) return { i: c1.j, exacto: false };
    const raiz = (w) => w.replace(/(es|s)$/, '');
    const palabras = k.split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w) && w !== 'del').map(raiz);
    let mejor = -1, puntos = 0;
    for (const c of candidatos) {
      const p = palabras.filter((w) => c.nx.split(' ').map(raiz).some((y) => y.startsWith(w) || w.startsWith(y))).length;
      if (p > puntos) { puntos = p; mejor = c.j; }
    }
    return puntos >= Math.max(1, Math.ceil(palabras.length / 2)) ? { i: mejor, exacto: false } : { i: -1, exacto: false };
  }
  const buscarProducto = (lista, nombre) => emparejar(lista, nombre).i;

  /**
   * @param {object} cuenta datos actuales de la cuenta (no se modifica)
   * @param {object} ex extracción de Claude (ver server/claude.js ESQUEMA)
   * @param {object} [opciones] { escaneoId }
   * @returns {{cuenta, marcas: Object<string,string>, avisos: string[], validacion: Array, repetido: boolean}}
   */
  /**
   * El esquema de la IA no usa null: los datos únicos vienen en listas de 0 o 1 elementos, los textos ausentes
   * como "" y los números no escritos como 0. Aquí se pasan al formato interno (objeto o null). Acepta ambos formatos.
   */
  const UNICOS = ['pollos_promedio', 'sobro_ayer', 'recibido_otro_local', 'sobra_enteros_promedio_cantidad', 'pollos_partidos', 'pollos_partidos_a_lo_largo', 'llevado_otros', 'efectivo_contado'];
  const cero = (v) => (typeof v === 'number' && v !== 0 ? v : null);
  // Filas "vacías" que la IA podría copiar de la plantilla del formato: se descartan.
  const RELLENO = /^(texto|alta\|media\|baja)?$/i;
  const filaVacia = (f) => {
    if (!f || typeof f !== 'object') return true;
    const cant = ['valor', 'cantidad'].find((k) => k in f); // si la fila trae valor (ej. ventas del mecato), manda el valor
    if (cant && !(typeof f[cant] === 'number' && f[cant] !== 0)) return true;
    if ('precio' in f && 'cantidad' in f && !('nombre' in f) && !(f.precio > 0)) return true; // pollos sin precio
    return false;
  };
  function normalizarLectura(ex) {
    const e = Object.assign({}, ex || {});
    for (const [k, v] of Object.entries(e)) {
      if (Array.isArray(v) && k !== 'envios') e[k] = v.filter((f) => !filaVacia(f)).map((f) => {
        const g = { ...f };
        for (const c of ['nombre', 'producto', 'concepto']) if (typeof g[c] === 'string' && RELLENO.test(g[c].trim())) g[c] = '';
        return g;
      });
      else if (typeof v === 'string' && /^texto$/i.test(v.trim())) e[k] = '';
    }
    if (Array.isArray(e.envios)) e.envios = e.envios.map((v) => ({ ...v, pollos: (v.pollos || []).filter((f) => !filaVacia(f)), piezas: (v.piezas || []).filter((f) => !filaVacia(f)) }))
      .filter((v) => v.pollos.length || v.piezas.length || (v.partido_valor || 0) > 0 || (v.valor || 0) > 0);
    for (const k of UNICOS) if (Array.isArray(e[k])) e[k] = e[k][0] || null;
    for (const k of ['local_escrito', 'fecha_escrita']) if (e[k] === '') e[k] = null;
    const sinPrecio = (f) => ({ ...f, precio: cero(f.precio) });
    for (const k of ['adicionales', 'sobra_partido']) if (Array.isArray(e[k])) e[k] = e[k].map(sinPrecio);
    if (Array.isArray(e.envios)) e.envios = e.envios.map((v) => ({ ...v, piezas: (v.piezas || []).map(sinPrecio), partido_valor: cero(v.partido_valor), valor: cero(v.valor) }));
    if (Array.isArray(e.ventas_anotadas)) e.ventas_anotadas = e.ventas_anotadas.map((v) => ({ ...v, cantidad: cero(v.cantidad), precio: cero(v.precio) }));
    if (Array.isArray(e.ventas_tienda)) e.ventas_tienda = e.ventas_tienda.map((v) => ({ ...v, cantidad: cero(v.cantidad) }));
    return e;
  }

  function aplicar(cuenta, exOriginal, opciones = {}) {
    const ex = normalizarLectura(exOriginal);
    const c = JSON.parse(JSON.stringify(cuenta));
    const marcas = {};
    const avisos = [];
    c.escaneos = c.escaneos || [];
    if (opciones.escaneoId != null && c.escaneos.includes(opciones.escaneoId)) {
      return { cuenta: c, marcas, avisos: ['Esta foto ya se había aplicado a esta cuenta; no se sumó de nuevo.'], validacion: validar(c, ex), repetido: true };
    }
    if (opciones.escaneoId != null) c.escaneos.push(opciones.escaneoId);

    const marcar = (ruta, confianza) => { marcas[ruta] = marcas[ruta] ? peor(marcas[ruta], confianza || 'media') : (confianza || 'media'); };
    const positivo = (v, que) => {
      const x = num(v);
      if (x === null) return null;
      if (x < 0) { avisos.push(`Se ignoró un valor negativo (${x}) en ${que}: revisa la foto.`); return null; }
      return x;
    };
    const sumar = (obj, campo, valor) => { obj[campo] = (num(obj[campo]) || 0) + valor; };

    const ponerFilasPrecio = (destino, filas, base, que) => {
      for (const f of filas || []) {
        const precio = positivo(f.precio, que), cantidad = positivo(f.cantidad, que);
        if (precio === null || cantidad === null) continue;
        let i = destino.findIndex((x) => x.precio === precio);
        if (i < 0) { destino.push({ precio, cantidad: null }); i = destino.length - 1; marcar(`${base}.${i}.precio`, f.confianza); }
        sumar(destino[i], 'cantidad', cantidad);
        marcar(`${base}.${i}.cantidad`, f.confianza);
      }
    };
    const ponerProductos = (destino, filas, base, que) => {
      for (const f of filas || []) {
        const cantidad = positivo(f.cantidad, que);
        if (cantidad === null) continue;
        const precio = positivo(f.precio, que);
        const m = emparejar(destino, f.nombre);
        let i = m.i;
        let conf = f.confianza;
        if (i < 0) {
          // si hay una fila libre en blanco (ej. "Partido y adicionales" del Mercado), se usa esa
          const libre = destino.findIndex((x) => x.nuevo && !String(x.nombre || '').trim() && !(typeof x.cantidad === 'number' && x.cantidad));
          if (libre >= 0) { destino[libre] = { ...destino[libre], nombre: f.nombre || 'Otro', precio }; i = libre; }
          else { destino.push({ nombre: f.nombre || 'Otro', precio, compra: null, especial: false, alias: [], cantidad: null, nuevo: true }); i = destino.length - 1; }
          marcar(`${base}.${i}.nombre`, 'media');
          if (precio === null) { marcar(`${base}.${i}.precio`, 'baja'); avisos.push(`"${f.nombre}" no está en la lista de precios: escribe su precio.`); }
          else marcar(`${base}.${i}.precio`, f.confianza);
        } else {
          if (!m.exacto) { conf = peor(conf, 'media'); }
          if (precio !== null && precio !== destino[i].precio) {
            destino[i].precio = precio;
            marcar(`${base}.${i}.precio`, peor(f.confianza, 'media'));
          }
        }
        sumar(destino[i], 'cantidad', cantidad);
        marcar(`${base}.${i}.cantidad`, conf);
      }
    };
    const ponerConceptos = (destino, filas, base) => {
      for (const f of filas || []) {
        const deuda = esDeuda(f.concepto);
        const valor = deuda ? num(f.valor) : positivo(f.valor, f.concepto || 'caja');
        if (valor === null) continue;
        // usa la primera casilla vacía con el mismo concepto, o una "Otros" vacía, o agrega una
        const k = normal(f.concepto).split(' ')[0];
        let i = destino.findIndex((x) => x.valor === null && k && normal(x.concepto).split(' ')[0] === k);
        if (i < 0) i = destino.findIndex((x) => x.valor === null && /^otro/.test(normal(x.concepto)));
        if (i < 0) { destino.push({ concepto: f.concepto || 'Otros', valor: null }); i = destino.length - 1; }
        if (f.concepto) destino[i].concepto = f.concepto;
        destino[i].valor = valor;
        marcar(`${base}.${i}.valor`, f.confianza);
        marcar(`${base}.${i}.concepto`, f.confianza);
      }
    };
    const ponerValor = (obj, campo, celda, ruta, que, acumular = true) => {
      if (!celda) return;
      const v = positivo(celda.valor, que);
      if (v === null) return;
      if (acumular) sumar(obj, campo, v); else obj[campo] = v;
      marcar(ruta, celda.confianza);
    };

    if (c.tipo === 'principal' || c.tipo === 'satelite') {
      ponerFilasPrecio(c.entregados.filas, ex.pollos_entregados, 'entregados.filas', 'pollos entregados');
      if (ex.pollos_promedio && num(ex.pollos_promedio.cantidad) !== null) {
        const pp = positivo(ex.pollos_promedio.precio, 'precio promedio');
        const cp = positivo(ex.pollos_promedio.cantidad, 'pollos con promedio');
        if (cp !== null) {
          c.entregados.promedio = { precio: pp, cantidad: (num(c.entregados.promedio.cantidad) || 0) + cp };
          marcar('entregados.promedio.precio', ex.pollos_promedio.confianza);
          marcar('entregados.promedio.cantidad', ex.pollos_promedio.confianza);
        }
      }
      ponerProductos(c.adicionales, ex.adicionales, 'adicionales', 'adicionales');
      if (ex.sobro_ayer) { const v = positivo(ex.sobro_ayer.valor, 'sobró ayer'); if (v !== null) { c.sobroAyer = { valor: v, manual: true }; marcar('sobroAyer.valor', ex.sobro_ayer.confianza); } }
      if (ex.recibido_otro_local) { const v = positivo(ex.recibido_otro_local.valor, 'recibido'); if (v !== null) { c.recibido = { valor: v, manual: true }; marcar('recibido.valor', ex.recibido_otro_local.confianza); } }
      ponerFilasPrecio(c.sobraEnteros.filas, ex.sobra_enteros, 'sobraEnteros.filas', 'sobra de pollos');
      ponerValor(c.sobraEnteros, 'promedioCantidad', ex.sobra_enteros_promedio_cantidad, 'sobraEnteros.promedioCantidad', 'sobra con promedio');
      ponerProductos(c.sobraPartido, ex.sobra_partido, 'sobraPartido', 'sobra partido');
      // Pollos partidos: normales cuentan 1, a lo largo cuentan 0,5 (lo calcula el código, no la IA).
      const pn = ex.pollos_partidos ? positivo(ex.pollos_partidos.valor, 'pollos partidos') : null;
      const pl = ex.pollos_partidos_a_lo_largo ? positivo(ex.pollos_partidos_a_lo_largo.valor, 'partidos a lo largo') : null;
      if (pn !== null || pl !== null) {
        sumar(c.partidos, 'cantidad', (pn || 0) + (pl || 0) * 0.5);
        marcar('partidos.cantidad', peor((ex.pollos_partidos || {}).confianza || 'alta', (ex.pollos_partidos_a_lo_largo || {}).confianza || 'alta'));
      }
      ponerValor(c, 'llevadoOtros', ex.llevado_otros, 'llevadoOtros', 'llevado a otros locales');
      ponerEnvios(c, ex.envios, opciones.locales || [], marcar, avisos, positivo);
      for (const v of ex.ventas_anotadas || []) {
        const cant = positivo(v.cantidad, 'venta anotada');
        c.ventasAnotadas = c.ventasAnotadas || [];
        c.ventasAnotadas.push({ producto: v.producto || '', cantidad: cant, precio: positivo(v.precio, 'venta anotada') });
      }
    }
    if (c.tipo === 'tienda') {
      c.ventas = c.ventas || [];
      for (const v of ex.ventas_tienda || []) {
        const valor = positivo(v.valor, 'ventas del mecato');
        if (valor === null) continue;
        c.ventas.push({ producto: v.producto || 'Otro', cantidad: positivo(v.cantidad, 'ventas del mecato'), valor });
        const i = c.ventas.length - 1;
        marcar(`ventas.${i}.producto`, v.confianza);
        marcar(`ventas.${i}.cantidad`, v.confianza);
        marcar(`ventas.${i}.valor`, v.confianza);
      }
    }
    if (c.fueraCaja) ponerConceptos(c.fueraCaja, ex.fuera_caja, 'fueraCaja');
    if (c.adicionalCaja) ponerConceptos(c.adicionalCaja, ex.dinero_adicional, 'adicionalCaja');
    c.costos = c.costos || [];
    ponerConceptos(c.costos, ex.costos, 'costos');

    const a = c.arqueo;
    const ponerDenom = (destino, filas, base) => {
      for (const f of filas || []) {
        const i = destino.findIndex((x) => x.denominacion === num(f.denominacion));
        const cant = positivo(f.cantidad, 'arqueo');
        if (i < 0 || cant === null) continue;
        destino[i].cantidad = cant; // el arqueo es un conteo único: se reemplaza, no se suma
        marcar(`${base}.${i}.cantidad`, f.confianza);
      }
    };
    ponerDenom(a.billetes, ex.billetes, 'arqueo.billetes');
    ponerDenom(a.monedas, ex.monedas, 'arqueo.monedas');
    if (!(ex.billetes || []).length && !(ex.monedas || []).length) ponerValor(a, 'totalDirecto', ex.efectivo_contado, 'arqueo.totalDirecto', 'efectivo contado', false);
    (ex.ventas_despues || []).forEach((v) => {
      const x = positivo(v.valor, 'ventas después de contar');
      if (x === null) return;
      let i = a.ventasDespues.findIndex((y) => y.valor === null);
      if (i < 0) { a.ventasDespues.push({ valor: null }); i = a.ventasDespues.length - 1; }
      a.ventasDespues[i].valor = x;
      marcar(`arqueo.ventasDespues.${i}.valor`, v.confianza);
    });

    return { cuenta: c, marcas, avisos, validacion: validar(c, ex), repetido: false };
  }

  /**
   * Envíos a otros locales anotados en la hoja ("pasa 3p23 al terminal", "lleva al principal 198.000").
   * Cada envío se asigna al destino configurado que más se parezca a lo escrito.
   */
  function ponerEnvios(c, envios, locales, marcar, avisos, positivo) {
    if (!(envios || []).length) return;
    c.envios = c.envios || [];
    const conNombre = c.envios.map((e) => {
      const l = locales.find((x) => x.id === e.destino) || { id: e.destino, nombre: e.destino || '' };
      return { nombre: l.nombre, alias: [l.id, ...(l.nombre || '').split(' ')].filter((w) => w && w.length > 3) };
    });
    for (const env of envios) {
      let i = emparejar(conNombre, env.destino_escrito).i;
      if (i < 0 && c.envios.length === 1) i = 0;
      if (i < 0) { avisos.push(`Hay un envío a "${env.destino_escrito || '?'}" que no corresponde a ningún destino configurado: revísalo.`); continue; }
      const e = c.envios[i];
      const base = `envios.${i}`;
      e.enteros = e.enteros || []; e.piezas = e.piezas || [];
      for (const f of env.pollos || []) {
        const precio = positivo(f.precio, 'envío'), cantidad = positivo(f.cantidad, 'envío');
        if (precio === null || cantidad === null) continue;
        let j = e.enteros.findIndex((x) => x.precio === precio);
        if (j < 0) { e.enteros.push({ precio, cantidad: 0 }); j = e.enteros.length - 1; }
        e.enteros[j].cantidad = (e.enteros[j].cantidad || 0) + cantidad;
        marcar(`${base}.enteros.${j}.cantidad`, f.confianza); marcar(`${base}.enteros.${j}.precio`, f.confianza);
      }
      for (const f of env.piezas || []) {
        const cantidad = positivo(f.cantidad, 'envío');
        if (cantidad === null) continue;
        let precio = positivo(f.precio, 'envío');
        let conf = f.confianza;
        if (precio === null) { // se toma el precio de la sobra partido de este local
          const k = emparejar(c.sobraPartido || [], f.nombre).i;
          if (k >= 0) { precio = c.sobraPartido[k].precio; conf = 'media'; }
        }
        e.piezas.push({ nombre: f.nombre || 'Pieza', precio, cantidad });
        const j = e.piezas.length - 1;
        marcar(`${base}.piezas.${j}.cantidad`, conf); marcar(`${base}.piezas.${j}.precio`, precio === null ? 'baja' : conf);
        if (precio === null) avisos.push(`El envío de "${f.nombre}" no tiene precio: escríbelo.`);
      }
      const pv = positivo(env.partido_valor, 'envío');
      if (pv !== null) { e.partido = (e.partido || 0) + pv; marcar(`${base}.partido`, env.confianza); }
      const ov = positivo(env.valor, 'envío');
      if (ov !== null) { e.otros = (e.otros || 0) + ov; marcar(`${base}.otros`, env.confianza); }
    }
  }

  /** Validación cruzada: compara los totales escritos en la hoja contra los calculados. */
  function validar(cuenta, ex) {
    const r = Calculos.calcular(cuenta);
    if (!r) return [];
    const mapa = { venta_total: ['Venta total', r.venta], debe_haber: ['Debe haber en efectivo', r.debeHaber], hay_efectivo: ['Hay en efectivo', r.hayEfectivo], falta_sobra: ['Falta o sobra', r.faltaSobra], total_traido: ['Total traído hoy', r.totalTraido], total_sobra: ['Total sobra hoy', r.sobraTotal] };
    return (ex.totales_escritos || []).filter((t) => mapa[t.concepto] && num(t.valor) !== null && typeof mapa[t.concepto][1] === 'number').map((t) => {
      const [nombre, calculado] = mapa[t.concepto];
      // "falta 30.000" suele escribirse sin signo: en falta/sobra se compara el valor absoluto
      const cuadra = t.concepto === 'falta_sobra' ? Math.abs(Math.abs(t.valor) - Math.abs(calculado)) < 1 : Math.abs(t.valor - calculado) < 1;
      return { concepto: nombre, escrito: t.valor, calculado, cuadra };
    });
  }

  return { normalizarLectura, aplicar, validar, buscarProducto, emparejar, normal, esDeuda };
});
