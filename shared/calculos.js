/*
 * Punto Fresco — cálculos de la cuenta diaria (réplica de las fórmulas del Excel).
 * La IA nunca hace aritmética: todo total sale de aquí.
 * Se usa en el servidor (Node) y en el navegador (window.Calculos).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calculos = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const n = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const tiene = (v) => typeof v === 'number' && isFinite(v);
  const suma = (arr, f) => (arr || []).reduce((s, x) => s + n(f(x)), 0);
  const redondear = (v) => Math.round(v);

  function calcularArqueo(a) {
    const billetes = suma(a.billetes, (b) => n(b.denominacion) * n(b.cantidad));
    const monedas = suma(a.monedas, (m) => n(m.denominacion) * n(m.cantidad));
    const contado = billetes + monedas;
    const base = contado > 0 ? contado : n(a.totalDirecto);
    const despues = suma(a.ventasDespues, (v) => v.valor);
    const porDenominacion = {};
    for (const b of a.billetes || []) porDenominacion[b.denominacion] = n(b.denominacion) * n(b.cantidad);
    // ¿Se contó la caja? (algún billete o moneda escrito, o el total contado directo)
    const contada = [...(a.billetes || []), ...(a.monedas || [])].some((x) => tiene(x.cantidad)) || tiene(a.totalDirecto) || despues > 0;
    return {
      billetes, monedas, contado, despues, contada,
      usaTotalDirecto: contado === 0 && tiene(a.totalDirecto),
      total: base + despues,
      porDenominacion,
    };
  }

  /**
   * Calcula todos los totales de una cuenta.
   * @param {object} c datos de la cuenta (ver Plantillas.cuentaVacia)
   * @returns {object} resumen con todos los valores calculados
   */
  function calcular(c, precios) {
    if (!c) return null;
    const arqueo = calcularArqueo(c.arqueo || { billetes: [], monedas: [], ventasDespues: [] });
    if (c.tipo === 'arqueo') {
      return { tipo: 'arqueo', arqueo, hayEfectivo: arqueo.total, venta: null, faltaSobra: null, costos: suma(c.costos, (x) => x.valor) };
    }
    if (c.tipo === 'tienda') {
      // En la hoja del mecato cada línea trae el valor total vendido (ej. "5 Tumix 1.500").
      const venta = suma(c.ventas, (x) => x.valor);
      const fueraCaja = suma(c.fueraCaja, (x) => x.valor);
      const adicionalCaja = suma(c.adicionalCaja, (x) => x.valor);
      const debeHaber = venta - fueraCaja + adicionalCaja;
      return {
        tipo: 'tienda', venta, productosVendidos: suma(c.ventas, (x) => (tiene(x.cantidad) ? x.cantidad : 1)), lineas: (c.ventas || []).filter((x) => tiene(x.valor)).length,
        fueraCaja, adicionalCaja, debeHaber, arqueo, hayEfectivo: arqueo.total, faltaSobra: arqueo.total - debeHaber, cajaContada: arqueo.contada,
        pollosEntregados: 0, pollosPartidos: 0, costos: suma(c.costos, (x) => x.valor),
      };
    }

    const ent = c.entregados || { filas: [], promedio: {} };
    const entConPrecio = suma(ent.filas, (f) => n(f.precio) * n(f.cantidad));
    const entPromedio = n(ent.promedio && ent.promedio.precio) * n(ent.promedio && ent.promedio.cantidad);
    const pollosEntregados = suma(ent.filas, (f) => f.cantidad) + n(ent.promedio && ent.promedio.cantidad);
    const totalPollos = entConPrecio + entPromedio;
    const valorUnitario = pollosEntregados > 0 ? totalPollos / pollosEntregados : 0;

    const totalAdicionales = suma(c.adicionales, (x) => n(x.precio) * n(x.cantidad));
    const totalTraido = totalPollos + totalAdicionales;
    const sobroAyer = n(c.sobroAyer && c.sobroAyer.valor);
    const recibido = n(c.recibido && c.recibido.valor); // lo que llegó de otros locales (Mercado → Terminal, Terminal → Principal…)
    const totalInicio = totalTraido + sobroAyer + recibido;

    const se = c.sobraEnteros || { filas: [] };
    const sobraEnterosPrecio = suma(se.filas, (f) => n(f.precio) * n(f.cantidad));
    const sobraEnterosPromedio = n(se.promedioCantidad) * valorUnitario;
    const sobraEnteros = sobraEnterosPrecio + sobraEnterosPromedio;
    const pollosSobrantes = suma(se.filas, (f) => f.cantidad) + n(se.promedioCantidad);
    const sobraPartido = suma(c.sobraPartido, (x) => n(x.precio) * n(x.cantidad));
    const sobraTotal = sobraEnteros + sobraPartido;

    const pollosPartidos = n(c.partidos && c.partidos.cantidad);
    const cobroPartidos = pollosPartidos * n(c.partidos && c.partidos.cobro);
    const llevadoOtros = n(c.llevadoOtros);

    // Envíos a otros locales: salen de la sobra. Al principal se le lleva por defecto todo lo partido.
    // "Toda la sobra" (ej. Terminal → Principal): si no se escribió nada en el envío, se lleva la sobra completa
    // (enteros y partido) menos lo que se haya enviado a otros locales.
    let partidoAsignado = false;
    const escrito = (e) => tiene(e.partido) || tiene(e.otros) || (e.enteros || []).some((f) => tiene(f.cantidad) && f.cantidad) || (e.piezas || []).some((f) => tiene(f.cantidad) && f.cantidad);
    const listaEnvios = c.envios || legacyEnvios(c);
    const todaSobra = listaEnvios.find((e) => e.todoSobra && !escrito(e));
    const envios = listaEnvios.map((e) => {
      if (e === todaSobra) return null;
      let partido = n(e.partido);
      if (!tiene(e.partido) && e.todoPartido && !partidoAsignado && !todaSobra) partido = sobraPartido;
      if (e.todoPartido) partidoAsignado = true;
      const enteros = suma(e.enteros, (f) => n(f.precio) * n(f.cantidad));
      const piezas = suma(e.piezas, (f) => n(f.precio) * n(f.cantidad));
      const pollos = suma(e.enteros, (f) => f.cantidad);
      return { destino: e.destino, partido, enteros, piezas, otros: n(e.otros), pollos, valor: partido + enteros + piezas + n(e.otros) };
    });
    if (todaSobra) {
      const i = listaEnvios.indexOf(todaSobra);
      const otros = envios.filter(Boolean);
      const enteros = Math.max(0, sobraEnteros - suma(otros, (e) => e.enteros));
      const partido = Math.max(0, sobraPartido - suma(otros, (e) => e.partido + e.piezas + e.otros));
      const pollos = Math.max(0, pollosSobrantes - suma(otros, (e) => e.pollos));
      envios[i] = { destino: todaSobra.destino, partido: redondear(partido), enteros: redondear(enteros), piezas: 0, otros: 0, pollos, valor: redondear(partido + enteros), todaLaSobra: true };
    }
    const llevaTotal = suma(envios, (e) => e.valor);
    const llevaPartido = suma(envios, (e) => e.partido);
    const llevaEnteros = suma(envios, (e) => e.enteros + e.otros);
    const sobraManana = sobraTotal - llevaTotal;
    // Comparación con la "VENTA" anotada en la hoja: pollos enteros vendidos = entregados − sobrantes − partidos.
    const pollosVendidos = pollosEntregados - pollosSobrantes - pollosPartidos;

    const pescado = calcularPescado(c, precios);

    const venta = totalInicio - sobraTotal + cobroPartidos - llevadoOtros;
    const fueraCaja = suma(c.fueraCaja, (x) => x.valor);
    const adicionalCaja = suma(c.adicionalCaja, (x) => x.valor);
    const debeHaber = venta - fueraCaja + adicionalCaja;
    const hayEfectivo = arqueo.total;
    const faltaSobra = hayEfectivo - debeHaber;

    return {
      tipo: c.tipo,
      pollosEntregados, totalPollos: redondear(totalPollos), valorUnitario: redondear(valorUnitario),
      totalAdicionales, totalTraido: redondear(totalTraido), sobroAyer, recibido, totalInicio: redondear(totalInicio),
      sobraEnteros: redondear(sobraEnteros), pollosSobrantes, sobraPartido, sobraTotal: redondear(sobraTotal),
      pollosPartidos, cobroPartidos, llevadoOtros,
      envios, llevaPartido, llevaEnteros, llevaTotal, sobraManana: redondear(sobraManana), pollosVendidos, pescado,
      venta: redondear(venta), fueraCaja, adicionalCaja, debeHaber: redondear(debeHaber),
      arqueo, hayEfectivo, faltaSobra: redondear(faltaSobra), cajaContada: arqueo.contada,
      costos: suma(c.costos, (x) => x.valor),
    };
  }

  // ---------- Sector pescado ----------
  const PESCADOS = /trucha|bagre|cabeza|tilapia|cachama/i;
  const esPescado = (x) => (x && x.pescado !== undefined ? !!x.pescado : PESCADOS.test((x && x.nombre) || ''));
  const clavePescado = (nombre) => {
    const k = String(nombre || '').toLowerCase();
    const m = k.match(PESCADOS);
    return m ? m[0] : k.trim();
  };

  /**
   * Cuenta del pescado de un día. Es parte de la venta del local, pero se entrega su resultado aparte.
   * Venta de pescado = sobró ayer (pescado) + traído hoy − sobra hoy. Ganancia = venta − facturas.
   * Kilos de cada factura = valor / precio por kilo (precio de compra si está configurado; si no, el de venta).
   */
  /** Precio de compra de un producto: el de la fila del día si se escribió; si no, el de la configuración actual. */
  function compraDe(x, precios, lista) {
    if (tiene(x.compra) && x.compra > 0) return x.compra;
    const conf = ((precios && precios[lista]) || []).find((y) => String(y.nombre).trim().toLowerCase() === String(x.nombre || '').trim().toLowerCase());
    return conf && tiene(conf.compra) && conf.compra > 0 ? conf.compra : null;
  }

  /**
   * Cuenta del pescado de un día. Es parte de la venta del local, pero se entrega su resultado aparte.
   * Venta de pescado = sobró ayer (pescado) + traído hoy − sobra hoy.
   * Costo de cada pescado: sus facturas del día; si no hay factura de ese pescado, precio de compra (configuración) × cantidad traída.
   * Kilos de cada factura = valor / precio por kilo (precio de compra; si no hay, el de venta).
   */
  function calcularPescado(c, precios) {
    const tipos = {};
    const T = (nombre, precioKilo) => {
      const k = clavePescado(nombre);
      const t = tipos[k] || (tipos[k] = { nombre, traido: 0, cantidadTraida: 0, sobra: 0, cantidadSobra: 0, facturas: 0, kilosFacturados: 0, precioKilo: null, compra: null });
      if (precioKilo && !t.precioKilo) t.precioKilo = precioKilo;
      return t;
    };
    for (const x of c.adicionales || []) {
      if (!esPescado(x)) continue;
      const compra = compraDe(x, precios, 'adicionales');
      const t = T(x.nombre, compra || x.precio);
      if (compra) { t.compra = compra; t.precioKilo = compra; }
      t.traido += n(x.precio) * n(x.cantidad); t.cantidadTraida += n(x.cantidad);
    }
    for (const x of c.sobraPartido || []) {
      if (!esPescado(x)) continue;
      const compra = compraDe(x, precios, 'partido') || compraDe(x, precios, 'adicionales');
      const t = T(x.nombre, compra || x.precio);
      if (compra && !t.compra) { t.compra = compra; t.precioKilo = compra; }
      t.sobra += n(x.precio) * n(x.cantidad); t.cantidadSobra += n(x.cantidad);
    }
    const facturas = (c.facturasPescado || []).map((f) => {
      const t = T(f.pescado || 'Pescado');
      if (!t.compra) {
        const conf = compraDe({ nombre: f.pescado }, precios, 'adicionales');
        if (conf) { t.compra = conf; t.precioKilo = conf; }
      }
      const precioKilo = n(f.precioKilo) || t.precioKilo;
      const kilos = precioKilo ? n(f.valor) / precioKilo : null;
      t.facturas += n(f.valor);
      if (kilos) t.kilosFacturados += kilos;
      return { pescado: f.pescado, valor: n(f.valor), precioKilo, kilos };
    });
    // Costo por pescado: factura si la hay; si no, compra × cantidad traída.
    let sinCosto = false;
    for (const t of Object.values(tipos)) {
      if (t.facturas > 0) t.costo = t.facturas;
      else if (t.compra && t.cantidadTraida) t.costo = t.compra * t.cantidadTraida;
      else { t.costo = 0; if (t.cantidadTraida) sinCosto = true; }
    }
    const traido = suma(Object.values(tipos), (t) => t.traido);
    const sobra = suma(Object.values(tipos), (t) => t.sobra);
    const totalFacturas = suma(facturas, (f) => f.valor);
    const costo = suma(Object.values(tipos), (t) => t.costo);
    const ayer = n(c.pescadoAyer && c.pescadoAyer.valor);
    const venta = ayer + traido - sobra;
    return { hay: traido > 0 || sobra > 0 || totalFacturas > 0 || ayer > 0, ayer, traido, sobra, venta, facturas, totalFacturas, costo, sinCosto, ganancia: venta - costo, tipos: Object.values(tipos) };
  }

  // Cuentas guardadas antes de los envíos múltiples ("lleva" a un solo local).
  function legacyEnvios(c) {
    if (!c.lleva) return [];
    return [{ destino: null, todoPartido: c.tipo === 'satelite', partido: c.lleva.partido, enteros: [], piezas: [], otros: c.lleva.enteros }];
  }

  /** Lo que este local deja como "sobró ayer" para el día siguiente (la sobra menos lo que envió). */
  function sobraParaManana(c) {
    const r = calcular(c);
    if (!r || r.tipo === 'arqueo' || r.tipo === 'tienda') return null;
    return r.sobraManana;
  }

  /** Valor que un local le envió a otro (para llenar "llegó de otros locales" del destino). */
  function enviadoA(c, destino) {
    const r = calcular(c);
    if (!r || !r.envios) return 0;
    return suma(r.envios.filter((e) => e.destino === destino), (e) => e.valor);
  }

  /** Secciones que faltan por llenar (los días pueden guardarse incompletos). */
  function pendientes(c) {
    const r = calcular(c);
    const faltan = [];
    if (!r) return faltan;
    if (r.tipo === 'tienda' && !(c.ventas || []).some((x) => tiene(x.valor))) faltan.push('Ventas');
    if (r.tipo !== 'arqueo' && r.tipo !== 'tienda') {
      if (r.pollosEntregados === 0 && r.totalAdicionales === 0) faltan.push('Pollos entregados');
      const s = c.sobraEnteros || {};
      const llenoSobra = (s.filas || []).some((f) => tiene(f.cantidad)) || tiene(s.promedioCantidad) || (c.sobraPartido || []).some((x) => tiene(x.cantidad));
      if (!llenoSobra) faltan.push('Sobra del día');
      if (!(c.sobroAyer && c.sobroAyer.noAplica) && !tiene(c.sobroAyer && c.sobroAyer.valor)) faltan.push('Sobró ayer');
    }
    const a = c.arqueo || {};
    const llenoArqueo = (a.billetes || []).some((b) => tiene(b.cantidad)) || (a.monedas || []).some((m) => tiene(m.cantidad)) || tiene(a.totalDirecto);
    if (!llenoArqueo) faltan.push('Arqueo de caja');
    return faltan;
  }

  /** Costo registrado (para ganancia estimada): compras + productos con precio de compra + pollo con costo. */
  /**
   * Costos directos registrados en la cuenta del día: facturas de pescado + compras/costos anotados.
   * El pollo NO va aquí: se costea por pollos vendidos en el período (ver pollosVendidosPorLocal).
   * El partido y las piezas no tienen precio de compra: salen de los mismos pollos enteros.
   */
  function costoEstimado(c, precios) {
    if (!c || c.tipo === 'arqueo' || c.tipo === 'tienda') return { total: n(c && suma(c.costos, (x) => x.valor)), cubierto: true }; // la tienda no tiene costo de compra registrado (temporal)
    const r = calcular(c, precios);
    let total = r.costos + (r.pescado ? r.pescado.costo : 0);
    // Otros productos con precio de compra en la configuración (ej. especiales de temporada). El partido y las piezas no llevan.
    for (const x of c.adicionales || []) {
      if (esPescado(x) || !tiene(x.cantidad) || !x.cantidad) continue;
      const compra = compraDe(x, precios, 'adicionales');
      if (compra) total += compra * x.cantidad;
    }
    return { total: redondear(total), cubierto: !(r.pescado && r.pescado.sinCosto) };
  }

  /** Pollos enteros que quedan en el local al final del día (sobra contada − enteros enviados). */
  function inventarioPollos(c) {
    const r = calcular(c);
    if (!r || !('pollosSobrantes' in r)) return 0;
    return r.pollosSobrantes - suma(r.envios, (e) => e.pollos);
  }

  /**
   * Pollos vendidos por local en el período (los partidos cuentan: salen de los mismos pollos).
   * Cada día: vendidos = quedaron ayer + entregados + recibidos de otros locales − sobra contada hoy.
   * @param cuentas   [{local, fecha, datos}] del período
   * @param previos   {localId: pollos que quedaron al cierre anterior al período}
   */
  function pollosVendidosPorLocal(cuentas, previos, sinArrastre, preciosPorLocal) {
    const noArrastra = new Set(sinArrastre || []);
    const porFecha = {};
    for (const cu of cuentas) (porFecha[cu.fecha] = porFecha[cu.fecha] || []).push(cu);
    // El partido y las piezas que se envían a otro local salen de pollos partidos aquí: su costo se va con ellos.
    // Pollos equivalentes = valor enviado ÷ valor de un pollo partido (precio promedio + cobro por partir).
    const equivalentes = (cu, e) => {
      const pr = (preciosPorLocal || {})[cu.local] || {};
      const unPollo = n(pr.precioPromedio || 23600) + n(pr.cobroPartido);
      return unPollo > 0 ? (e.valor - e.enteros) / unPollo : 0;
    };
    const recibidos = (local, fecha) => suma(porFecha[fecha] || [], (cu) => {
      const r = calcular(cu.datos);
      return suma((r.envios || []).filter((e) => e.destino === local), (e) => e.pollos + equivalentes(cu, e));
    });
    const partidoEnviado = (cu, r) => suma(r.envios || [], (e) => equivalentes(cu, e));
    const res = {};
    const porLocal = {};
    for (const cu of cuentas) if (cu.datos && (cu.datos.tipo === 'principal' || cu.datos.tipo === 'satelite')) (porLocal[cu.local] = porLocal[cu.local] || []).push(cu);
    for (const [local, lista] of Object.entries(porLocal)) {
      lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
      let quedaron = n((previos || {})[local]);
      let total = 0;
      for (const cu of lista) {
        const r = calcular(cu.datos);
        // En los locales que no arrastran la sobra, los pollos que quedaron vienen otra vez en la lista de entregados.
        total += (noArrastra.has(local) ? 0 : quedaron) + r.pollosEntregados + recibidos(local, cu.fecha) - r.pollosSobrantes - partidoEnviado(cu, r);
        quedaron = inventarioPollos(cu.datos);
      }
      res[local] = Math.max(0, Math.round(total * 10) / 10);
    }
    // Lo enviado a un local que no tiene cuenta ese día igual se vendió allá: su costo no se pierde.
    for (const [fecha, lista] of Object.entries(porFecha)) {
      const conCuenta = new Set(lista.map((cu) => cu.local));
      for (const cu of lista) {
        if (!cu.datos || (cu.datos.tipo !== 'principal' && cu.datos.tipo !== 'satelite')) continue;
        for (const e of calcular(cu.datos).envios || []) {
          if (!e.destino || conCuenta.has(e.destino)) continue;
          res[e.destino] = Math.round(((res[e.destino] || 0) + e.pollos + equivalentes(cu, e)) * 10) / 10;
        }
      }
    }
    return res;
  }

  /**
   * Análisis de un período.
   * @param {Array<{local, fecha, datos}>} cuentas
   * @param {object} config
   */
  function analizar(cuentas, config, extra = {}) {
    const locales = config.locales || [];
    const porLocal = {};
    for (const l of locales) porLocal[l.id] = { id: l.id, nombre: l.nombre, grupo: l.grupo, tipo: l.tipo, dias: 0, incompletos: 0, venta: 0, faltaSobra: 0, efectivo: 0, pollosEntregados: 0, pollosPartidos: 0, fueraCaja: 0, fiados: 0, nequi: 0, costo: 0, costoCubierto: true };
    const porDia = {};
    const productos = {};
    const conceptos = {};
    // Todo lo que se puede agregar en una cuenta queda en el análisis, agrupado por nombre (sin importar mayúsculas).
    const porConcepto = { fueraCaja: {}, adicional: {}, costos: {} };
    const cajaTipos = { nequi: 0, fiado: 0, irma: 0, facturas: 0, otros: 0 };
    const acumular = (grupo, concepto, valor, extra) => {
      const nombre = String(concepto || 'Sin nombre').trim() || 'Sin nombre';
      const k = nombre.toLowerCase();
      const x = porConcepto[grupo][k] || (porConcepto[grupo][k] = { concepto: nombre, valor: 0, veces: 0, ...(extra || {}) });
      x.valor += valor; x.veces++;
    };
    const tienda = {};
    const pez = { venta: 0, facturas: 0, ganancia: 0, traido: 0, sobra: 0, kilos: 0, tipos: {} };
    const diasConCierre = new Set();
    let costoCubierto = true;

    for (const cu of cuentas) {
      const r = calcular(cu.datos, (config.precios || {})[cu.local]);
      if (!r) continue;
      const L = porLocal[cu.local] || (porLocal[cu.local] = { id: cu.local, nombre: cu.local, dias: 0, incompletos: 0, venta: 0, faltaSobra: 0, efectivo: 0, pollosEntregados: 0, pollosPartidos: 0, fueraCaja: 0, fiados: 0, nequi: 0, costo: 0, costoCubierto: true });
      L.dias++;
      diasConCierre.add(cu.fecha);
      if (r.pescado && r.pescado.hay) {
        L.ventaPescado = (L.ventaPescado || 0) + r.pescado.venta; L.costoPescado = (L.costoPescado || 0) + r.pescado.costo;
        pez.venta += r.pescado.venta; pez.facturas += r.pescado.totalFacturas; pez.costo = (pez.costo || 0) + r.pescado.costo; pez.ganancia += r.pescado.ganancia;
        pez.traido += r.pescado.traido; pez.sobra += r.pescado.sobra;
        for (const t of r.pescado.tipos) {
          const k = clavePescado(t.nombre);
          const P = pez.tipos[k] || (pez.tipos[k] = { nombre: t.nombre, traido: 0, cantidadTraida: 0, sobra: 0, facturas: 0, costo: 0, kilos: 0 });
          P.traido += t.traido; P.cantidadTraida += t.cantidadTraida; P.sobra += t.sobra; P.facturas += t.facturas; P.costo += t.costo; P.kilos += t.kilosFacturados;
          pez.kilos += t.kilosFacturados;
        }
      }
      if (pendientes(cu.datos).length) L.incompletos++;
      L.efectivo += n(r.hayEfectivo);
      const d = porDia[cu.fecha] || (porDia[cu.fecha] = { fecha: cu.fecha, venta: 0, faltaSobra: 0, porLocal: {} });
      if (r.tipo !== 'arqueo') {
        L.venta += r.venta; L.pollosEntregados += r.pollosEntregados; L.pollosPartidos += r.pollosPartidos; L.fueraCaja += r.fueraCaja;
        d.venta += r.venta; d.porLocal[cu.local] = r.venta;
        // Falta/sobra: solo cuenta si se contó la caja ese día (si no, saldría que falta todo el dinero).
        if (r.cajaContada) { L.faltaSobra += r.faltaSobra; d.faltaSobra += r.faltaSobra; L.diasCaja = (L.diasCaja || 0) + 1; }
        else L.sinCaja = (L.sinCaja || 0) + 1;
        for (const x of cu.datos.fueraCaja || []) {
          if (!tiene(x.valor)) continue;
          const k = (x.concepto || 'Otros').trim().toLowerCase();
          if (k.startsWith('fiado')) L.fiados += x.valor;
          else if (k.startsWith('irma')) L.irma = (L.irma || 0) + x.valor;
          else if (k.startsWith('nequi')) L.nequi += x.valor;
          conceptos[x.concepto || 'Otros'] = (conceptos[x.concepto || 'Otros'] || 0) + x.valor;
          const t = tipoCaja(x.concepto);
          cajaTipos[t] += x.valor;
          acumular('fueraCaja', x.concepto, x.valor, { tipo: t });
        }
        for (const x of cu.datos.adicionalCaja || []) if (tiene(x.valor) && x.valor !== 0) acumular('adicional', x.concepto, x.valor);
        for (const x of cu.datos.costos || []) if (tiene(x.valor) && x.valor !== 0) acumular('costos', x.concepto, x.valor);
        if (r.tipo === 'tienda') {
          for (const x of cu.datos.ventas || []) {
            if (!tiene(x.valor)) continue;
            const k = (x.producto || 'Otro').trim();
            const clave = k.toLowerCase();
            const T = tienda[clave] || (tienda[clave] = { nombre: k, cantidad: 0, valor: 0, local: cu.local });
            T.cantidad += 1; T.valor += x.valor;
          }
        }
        const agregar = (x, campo) => {
          if (!tiene(x.cantidad) || x.cantidad === 0) return;
          const k = x.nombre;
          const P = productos[k] || (productos[k] = { nombre: k, traido: 0, valorTraido: 0, sobra: 0, valorSobra: 0, especial: false });
          P[campo] += x.cantidad; P[campo === 'traido' ? 'valorTraido' : 'valorSobra'] += n(x.precio) * x.cantidad;
          if (x.especial) P.especial = true;
        };
        (cu.datos.adicionales || []).forEach((x) => agregar(x, 'traido'));
        (cu.datos.sobraPartido || []).forEach((x) => agregar(x, 'sobra'));
        const pr = (config.precios || {})[cu.local] || {};
        const co = costoEstimado(cu.datos, (config.precios || {})[cu.local]);
        L.costo += co.total; if (!co.cubierto) { L.costoCubierto = false; costoCubierto = false; }
      }
    }

    // Costo del pollo: pollos vendidos en el período × costo promedio por pollo (configurable por local).
    const vendidos = pollosVendidosPorLocal(cuentas, extra.pollosPrevios, locales.filter((l) => l.arrastraSobra === false).map((l) => l.id), config.precios);
    for (const [local, cant] of Object.entries(vendidos)) {
      const L = porLocal[local];
      if (!L) continue;
      const pr = (config.precios || {})[local] || {};
      L.pollosVendidos = cant;
      if (tiene(pr.costoPollo)) { L.costoPollo = cant * pr.costoPollo; L.costo += L.costoPollo; }
      else if (cant > 0) { L.costoCubierto = false; costoCubierto = false; }
    }
    const lista = Object.values(porLocal);
    const grupos = (config.grupos || []).map((g) => {
      const ls = lista.filter((l) => l.grupo === g.id);
      return { id: g.id, nombre: g.nombre, venta: suma(ls, (l) => l.venta), efectivo: suma(ls, (l) => l.efectivo), faltaSobra: suma(ls, (l) => l.faltaSobra) };
    });
    const venta = suma(lista, (l) => l.venta);
    const costo = suma(lista, (l) => l.costo);
    return {
      venta, costo, ganancia: venta - costo, costoCubierto,
      faltaSobra: suma(lista, (l) => l.faltaSobra),
      sinCaja: suma(lista, (l) => l.sinCaja || 0),
      efectivo: suma(lista, (l) => l.efectivo),
      pollosEntregados: suma(lista, (l) => l.pollosEntregados),
      pollosVendidos: suma(lista, (l) => l.pollosVendidos || 0),
      costoPollos: suma(lista, (l) => l.costoPollo || 0),
      pollosPartidos: suma(lista, (l) => l.pollosPartidos),
      fiados: suma(lista, (l) => l.fiados),
      nequi: suma(lista, (l) => l.nequi),
      dias: Object.keys(porDia).length,
      incompletos: suma(lista, (l) => l.incompletos),
      porLocal: lista, grupos,
      porDia: Object.values(porDia).sort((a, b) => a.fecha.localeCompare(b.fecha)),
      productos: Object.values(productos).sort((a, b) => b.valorTraido - a.valorTraido),
      productosTienda: Object.values(tienda).sort((a, b) => b.valor - a.valor),
      pescado: { ...pez, tipos: Object.values(pez.tipos) },
      ahorro: ahorroDe([...diasConCierre], config.ahorro),
      conceptosFueraCaja: conceptos,
      cajaTipos,
      fueraCajaPorConcepto: Object.values(porConcepto.fueraCaja).sort((a, b) => b.valor - a.valor),
      adicionalPorConcepto: Object.values(porConcepto.adicional).sort((a, b) => b.valor - a.valor),
      costosPorConcepto: Object.values(porConcepto.costos).sort((a, b) => b.valor - a.valor),
    };
  }

  /**
   * Agrega los gastos fijos al análisis y calcula la ganancia por unidad de gasto.
   * @param {object} a resultado de analizar()
   * @param {Array<{unidad, nombre, locales, total, items, estimado}>} gastos ya prorrateados al período
   */
  function conGastos(a, gastosEntrada) {
    // Locales que no están en ninguna unidad de gasto (ej. un local nuevo): igual cuentan en la ganancia.
    const cubiertos = new Set(gastosEntrada.flatMap((g) => g.locales || []));
    const sueltos = a.porLocal.filter((l) => !cubiertos.has(l.id) && (l.dias > 0 || l.venta));
    const gastos = sueltos.length ? gastosEntrada.concat([{ unidad: '_sin_grupo', nombre: 'Otros locales (sin gastos fijos)', locales: sueltos.map((l) => l.id), total: 0, items: [], estimado: false, vacio: false }]) : gastosEntrada;
    const gastosPorConcepto = {};
    for (const g of gastos) for (const it of g.items || []) {
      const k = String(it.concepto || '').trim().toLowerCase();
      const x = gastosPorConcepto[k] || (gastosPorConcepto[k] = { concepto: String(it.concepto || '').trim(), valor: 0, unidades: [] });
      x.valor += n(it.valor); if (n(it.valor)) x.unidades.push(g.nombre);
    }
    const porUnidad = gastos.map((g) => {
      const ls = a.porLocal.filter((l) => (g.locales || []).includes(l.id));
      const venta = suma(ls, (l) => l.venta);
      const costo = suma(ls, (l) => l.costo);
      // Ventas conjuntas por tipo: pollo, pescado (Principal) y mecato (Terminal).
      const ventaMecato = suma(ls.filter((l) => l.tipo === 'tienda'), (l) => l.venta);
      const ventaPescado = suma(ls, (l) => l.ventaPescado || 0);
      const ventaPollo = venta - ventaMecato - ventaPescado;
      const costoPollo = suma(ls, (l) => l.costoPollo || 0);
      const costoPescado = suma(ls, (l) => l.costoPescado || 0);
      const pollosVendidos = suma(ls, (l) => l.pollosVendidos || 0);
      return {
        pollosVendidos,
        ...g, venta, ventaPollo, ventaPescado, ventaMecato, costo, costoPollo, costoPescado, costoOtros: costo - costoPollo - costoPescado,
        gananciaBruta: venta - costo, ganancia: venta - costo - g.total,
      };
    });
    const totalGastos = suma(gastos, (g) => g.total);
    return { ...a, gastosPorConcepto: Object.values(gastosPorConcepto).filter((x) => x.valor).sort((x, y) => y.valor - x.valor), gastos: totalGastos, ganancia: a.venta - a.costo - totalGastos, gananciaPorUnidad: porUnidad, gastosEstimados: gastos.some((g) => g.estimado), gastosFaltantes: gastos.some((g) => g.vacio) };
  }

  /** Clasifica un concepto de "dinero sacado de caja": nequi, fiado, irma u otros. */
  function tipoCaja(concepto) {
    const k = String(concepto || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (k.startsWith('nequi')) return 'nequi';
    if (k.startsWith('fiado')) return 'fiado';
    if (k.startsWith('irma')) return 'irma';
    if (k.includes('factura')) return 'facturas';
    return 'otros';
  }

  /** Ahorro que se separa del cierre de un día: lunes a viernes un valor, sábados y domingos otro. */
  function ahorroDelDia(fecha, cfg) {
    const a = cfg || { semana: 230000, finDeSemana: 280000 };
    const [y, m, d] = fecha.split('-').map(Number);
    const dia = new Date(y, m - 1, d).getDay();
    return dia === 0 || dia === 6 ? n(a.finDeSemana) : n(a.semana);
  }
  function ahorroDe(fechas, cfg) {
    const dias = fechas.sort().map((f) => ({ fecha: f, valor: ahorroDelDia(f, cfg) }));
    return { total: suma(dias, (x) => x.valor), dias };
  }

  /**
   * Cierre definitivo del día: los 3 grupos juntos. Cuántos billetes de 100k y 50k, de 20k y 10k,
   * el efectivo total entregado y el ahorro que se separa (no se resta de la ganancia).
   */
  function cierreDefinitivo(cuentasDelDia, config, fecha) {
    const grupos = totalesGrupo(cuentasDelDia, config);
    const cuenta = (d) => suma(grupos, (g) => g.billetes[d] || 0);
    const conteo = { 100000: cuenta(100000), 50000: cuenta(50000), 20000: cuenta(20000), 10000: cuenta(10000) };
    const altos = conteo[100000] * 100000 + conteo[50000] * 50000;
    const bajos = conteo[20000] * 20000 + conteo[10000] * 10000;
    const efectivo = suma(grupos, (g) => g.efectivo);
    const ahorro = ahorroDelDia(fecha, config.ahorro);
    return {
      grupos, conteo, altos, bajos, sumaAltosBajos: altos + bajos,
      otros: efectivo - altos - bajos, efectivo,
      nequi: suma(grupos, (g) => g.nequi), fiado: suma(grupos, (g) => g.fiado), irma: suma(grupos, (g) => g.irma),
      facturas: suma(grupos, (g) => g.facturas), otrosCaja: suma(grupos, (g) => g.otros),
      nequiFiadoIrma: suma(grupos, (g) => g.nequi + g.fiado + g.irma),
      totalFueraCaja: suma(grupos, (g) => g.fueraCaja),
      venta: suma(grupos, (g) => g.venta), faltaSobra: suma(grupos, (g) => g.faltaSobra),
      ahorro, despuesDeAhorro: efectivo - ahorro,
    };
  }

  /** Totales de efectivo por grupo para un día (lo que en el Excel era "TOTAL LOCAL 1 Y 2"). */
  function totalesGrupo(cuentasDelDia, config) {
    return (config.grupos || []).map((g) => {
      const ls = (config.locales || []).filter((l) => l.grupo === g.id && l.activo !== false);
      let efectivo = 0, b100y50 = 0, b20y10 = 0, venta = 0, faltaSobra = 0;
      const billetes = {};
      const caja = { nequi: 0, fiado: 0, irma: 0, facturas: 0, otros: 0 };
      for (const l of ls) {
        const c = cuentasDelDia[l.id];
        if (!c) continue;
        const r = calcular(c);
        efectivo += r.hayEfectivo;
        const pd = r.arqueo.porDenominacion;
        for (const b of (c.arqueo && c.arqueo.billetes) || []) billetes[b.denominacion] = (billetes[b.denominacion] || 0) + n(b.cantidad);
        b100y50 += n(pd[100000]) + n(pd[50000]);
        b20y10 += n(pd[20000]) + n(pd[10000]);
        if (r.tipo !== 'arqueo') { venta += r.venta; if (r.cajaContada) faltaSobra += r.faltaSobra; }
        for (const x of c.fueraCaja || []) caja[tipoCaja(x.concepto)] += n(x.valor);
      }
      return { id: g.id, nombre: g.nombre, locales: ls.map((l) => l.nombre), efectivo, b100y50, b20y10, venta, faltaSobra, billetes, ...caja, fueraCaja: caja.nequi + caja.fiado + caja.irma + caja.facturas + caja.otros };
    });
  }

  return { compraDe, tipoCaja, calcular, inventarioPollos, pollosVendidosPorLocal, calcularPescado, cierreDefinitivo, ahorroDelDia, esPescado, enviadoA, conGastos, calcularArqueo, sobraParaManana, pendientes, costoEstimado, analizar, totalesGrupo, tiene };
});
