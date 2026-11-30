/*
 * Punto Fresco — inserta lo que la IA leyó de la foto en las casillas de la cuenta.
 * Devuelve la cuenta nueva + las marcas por casilla (para resaltar lo llenado por la IA y lo dudoso).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calculos'));
  else root.Escaneo = factory(root.Calculos);
})(typeof self !== 'undefined' ? self : this, function (Calculos) {
  'use strict';

  const normal = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);

  function buscarProducto(lista, nombre) {
    const k = normal(nombre);
    if (!k) return -1;
    let i = lista.findIndex((x) => normal(x.nombre) === k);
    if (i >= 0) return i;
    // Los números deben coincidir ("pernil de 9" ≠ "pernil de 10"; "largo 12" ≠ "largo de 11").
    const numeros = (s) => (s.match(/\d+/g) || []).join(',');
    const nk = numeros(k);
    const candidatos = lista.map((x, j) => ({ j, nx: normal(x.nombre) })).filter((c) => numeros(c.nx) === nk);
    const c1 = candidatos.find((c) => c.nx.startsWith(k) || k.startsWith(c.nx));
    if (c1) return c1.j;
    const palabras = k.split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w) && w !== 'del');
    let mejor = -1, puntos = 0;
    for (const c of candidatos) {
      const p = palabras.filter((w) => c.nx.includes(w)).length;
      if (p > puntos) { puntos = p; mejor = c.j; }
    }
    return puntos >= Math.max(1, Math.ceil(palabras.length / 2)) ? mejor : -1;
  }

  /**
   * @param {object} cuenta datos actuales de la cuenta (no se modifica)
   * @param {object} ex extracción de Claude (ver server/claude.js ESQUEMA)
   * @returns {{cuenta, marcas: Object<string,string>, avisos: string[]}}
   */
  function aplicar(cuenta, ex) {
    const c = JSON.parse(JSON.stringify(cuenta));
    const marcas = {};
    const avisos = [];
    const marcar = (ruta, confianza) => { marcas[ruta] = confianza || 'media'; };

    const ponerFilasPrecio = (destino, filas, base) => {
      for (const f of filas || []) {
        const precio = num(f.precio), cantidad = num(f.cantidad);
        if (precio === null || cantidad === null) continue;
        let i = destino.findIndex((x) => x.precio === precio);
        if (i < 0) { destino.push({ precio, cantidad: null }); i = destino.length - 1; marcar(`${base}.${i}.precio`, f.confianza); }
        destino[i].cantidad = cantidad;
        marcar(`${base}.${i}.cantidad`, f.confianza);
      }
    };
    const ponerProductos = (destino, filas, base) => {
      for (const f of filas || []) {
        const cantidad = num(f.cantidad);
        if (cantidad === null) continue;
        let i = buscarProducto(destino, f.nombre);
        if (i < 0) {
          destino.push({ nombre: f.nombre || 'Otro', precio: num(f.precio), compra: null, especial: false, cantidad: null, nuevo: true });
          i = destino.length - 1;
          marcar(`${base}.${i}.nombre`, f.confianza);
          if (num(f.precio) === null) { marcar(`${base}.${i}.precio`, 'baja'); avisos.push(`"${f.nombre}" no tiene precio: escríbelo.`); }
          else marcar(`${base}.${i}.precio`, f.confianza);
        } else if (num(f.precio) !== null && num(f.precio) !== destino[i].precio) {
          destino[i].precio = num(f.precio);
          marcar(`${base}.${i}.precio`, f.confianza === 'alta' ? 'media' : f.confianza);
        }
        destino[i].cantidad = cantidad;
        marcar(`${base}.${i}.cantidad`, f.confianza);
      }
    };
    const ponerConceptos = (destino, filas, base) => {
      for (const f of filas || []) {
        const valor = num(f.valor);
        if (valor === null) continue;
        // usa la primera casilla vacía con el mismo concepto, o la primera vacía, o agrega una
        let i = destino.findIndex((x) => x.valor === null && normal(x.concepto) === normal(f.concepto));
        if (i < 0) i = destino.findIndex((x) => x.valor === null && /^otro/.test(normal(x.concepto)));
        if (i < 0) { destino.push({ concepto: f.concepto || 'Otros', valor: null }); i = destino.length - 1; }
        if (f.concepto) destino[i].concepto = f.concepto;
        destino[i].valor = valor;
        marcar(`${base}.${i}.valor`, f.confianza);
      }
    };
    const ponerValor = (obj, campo, celda, ruta) => {
      if (!celda || num(celda.valor) === null) return;
      obj[campo] = celda.valor;
      marcar(ruta, celda.confianza);
    };

    if (c.tipo !== 'arqueo') {
      ponerFilasPrecio(c.entregados.filas, ex.pollos_entregados, 'entregados.filas');
      if (ex.pollos_promedio && num(ex.pollos_promedio.cantidad) !== null) {
        c.entregados.promedio = { precio: num(ex.pollos_promedio.precio), cantidad: ex.pollos_promedio.cantidad };
        marcar('entregados.promedio.precio', ex.pollos_promedio.confianza);
        marcar('entregados.promedio.cantidad', ex.pollos_promedio.confianza);
      }
      ponerProductos(c.adicionales, ex.adicionales, 'adicionales');
      if (ex.sobro_ayer && num(ex.sobro_ayer.valor) !== null) { c.sobroAyer = { valor: ex.sobro_ayer.valor, manual: true }; marcar('sobroAyer.valor', ex.sobro_ayer.confianza); }
      if (c.tipo === 'principal' && ex.recibido_otro_local && num(ex.recibido_otro_local.valor) !== null) { c.recibido = { valor: ex.recibido_otro_local.valor, manual: true }; marcar('recibido.valor', ex.recibido_otro_local.confianza); }
      ponerFilasPrecio(c.sobraEnteros.filas, ex.sobra_enteros, 'sobraEnteros.filas');
      ponerValor(c.sobraEnteros, 'promedioCantidad', ex.sobra_enteros_promedio_cantidad, 'sobraEnteros.promedioCantidad');
      ponerProductos(c.sobraPartido, ex.sobra_partido, 'sobraPartido');
      ponerValor(c.partidos, 'cantidad', ex.pollos_partidos, 'partidos.cantidad');
      ponerValor(c, 'llevadoOtros', ex.llevado_otros, 'llevadoOtros');
      if (c.tipo === 'satelite') {
        ponerValor(c.lleva, 'partido', ex.lleva_partido, 'lleva.partido');
        ponerValor(c.lleva, 'enteros', ex.lleva_enteros, 'lleva.enteros');
      }
      ponerConceptos(c.fueraCaja, ex.fuera_caja, 'fueraCaja');
      ponerConceptos(c.adicionalCaja, ex.dinero_adicional, 'adicionalCaja');
    }
    ponerConceptos(c.costos, ex.costos, 'costos');

    const a = c.arqueo;
    const ponerDenom = (destino, filas, base) => {
      for (const f of filas || []) {
        const i = destino.findIndex((x) => x.denominacion === num(f.denominacion));
        if (i < 0 || num(f.cantidad) === null) continue;
        destino[i].cantidad = f.cantidad;
        marcar(`${base}.${i}.cantidad`, f.confianza);
      }
    };
    ponerDenom(a.billetes, ex.billetes, 'arqueo.billetes');
    ponerDenom(a.monedas, ex.monedas, 'arqueo.monedas');
    if (!(ex.billetes || []).length && !(ex.monedas || []).length) ponerValor(a, 'totalDirecto', ex.efectivo_contado, 'arqueo.totalDirecto');
    (ex.ventas_despues || []).forEach((v) => {
      if (num(v.valor) === null) return;
      let i = a.ventasDespues.findIndex((x) => x.valor === null);
      if (i < 0) { a.ventasDespues.push({ valor: null }); i = a.ventasDespues.length - 1; }
      a.ventasDespues[i].valor = v.valor;
      marcar(`arqueo.ventasDespues.${i}.valor`, v.confianza);
    });

    return { cuenta: c, marcas, avisos, validacion: validar(c, ex) };
  }

  /** Validación cruzada: compara los totales escritos en la hoja contra los calculados. */
  function validar(cuenta, ex) {
    const r = Calculos.calcular(cuenta);
    if (!r) return [];
    const mapa = { venta_total: ['Venta total', r.venta], debe_haber: ['Debe haber en efectivo', r.debeHaber], hay_efectivo: ['Hay en efectivo', r.hayEfectivo], falta_sobra: ['Falta o sobra', r.faltaSobra], total_traido: ['Total traído hoy', r.totalTraido], total_sobra: ['Total sobra hoy', r.sobraTotal] };
    return (ex.totales_escritos || []).filter((t) => mapa[t.concepto] && num(t.valor) !== null && mapa[t.concepto][1] !== null).map((t) => {
      const [nombre, calculado] = mapa[t.concepto];
      // "falta 30.000" suele escribirse sin signo: en falta/sobra se compara el valor absoluto
      const cuadra = t.concepto === 'falta_sobra' ? Math.abs(Math.abs(t.valor) - Math.abs(calculado)) < 1 : Math.abs(t.valor - calculado) < 1;
      return { concepto: nombre, escrito: t.valor, calculado, cuadra };
    });
  }

  return { aplicar, validar, buscarProducto, normal };
});
