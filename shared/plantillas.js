/*
 * Punto Fresco — configuración por defecto y estructura de las cuentas.
 * Se usa tanto en el servidor (Node) como en el navegador (window.Plantillas).
 *
 * Tipos de local:
 *   - "principal": local de pollo que recibe de otros (ej. Local Principal).
 *   - "satelite":  local de pollo que envía partido/enteros a otros (ej. Mercado, Terminal Pollo).
 *   arrastraSobra: solo el Local Principal trae automáticamente "sobró ayer"; en el Mercado y el Terminal la hoja
 *   ya incluye los pollos que sobraron dentro de la lista de entregados (no se retoma para no contarlos dos veces).
 *   Cualquier local de pollo puede enviar a varios destinos (config.locales[].enviaA = [ids]) y recibir de varios.
 *   - "tienda":    tienda con lista de ventas por producto + caja (ej. Mecato, hasta la facturación electrónica).
 *   - "arqueo":    solo conteo de caja.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Plantillas = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PRECIOS_POLLO = [20000, 21000, 22000, 23000, 24000, 25000, 26000, 27000, 28000, 30000, 32000, 35000];
  const BILLETES = [100000, 50000, 20000, 10000, 5000, 2000];
  const MONEDAS = [1000, 500, 200, 100];

  // alias: otras formas en que lo escriben en las hojas (ayuda a la IA y al emparejado).
  const p = (nombre, precio, extra) => Object.assign({ nombre, precio, compra: null, especial: false, alias: [] }, extra || {});

  const ADIC_PRINCIPAL = [
    p('Para partir', 21000), p('Medios pierna', 9000), p('Menudencias', 2000), p('Pechugas', 12000),
    p('Medios a lo largo', 12000), p('Alas', 3000), p('Pechugas con alas', 15000),
    p('Trucha', 22000, { compra: 20000 }), p('Bagre', 12000, { compra: 10000 }), p('Cabezas de pescado', 8000, { compra: 4500 }), p('Tilapia', 16000), p('Cachama', 15000),
  ];
  const PARTIDO_PRINCIPAL = [
    p('Medios pernil de 9', 9000), p('Medios pernil de 10', 10000, { alias: ['piernas', 'medios de pernil'] }), p('Cuartos', 5000), p('Medios a lo largo', 12000),
    p('Pechugas de 11', 11000), p('Pechugas de 12', 12000, { alias: ['pechugas'] }), p('Alas', 3000), p('Menudencias', 2000),
    p('Bandejas', 8000), p('Trucha', 22000, { compra: 20000 }), p('Bagre', 12000, { compra: 10000 }), p('Cabezas de pescado', 8000, { compra: 4500 }),
    p('Para partir', 21000), p('Tilapia', 16000), p('Cachama', 15000),
  ];
  const ADIC_SATELITE = [
    p('Para partir', 21000), p('Menudencias', 2000), p('Pechugas', 12000), p('Alas', 3000), p('Pechugas con alas', 15000),
    p('Trucha', 22000, { especial: true, compra: 20000 }), p('Bagre', 12000, { especial: true, compra: 10000 }), p('Cabezas de pescado', 8000, { especial: true, compra: 4500 }),
  ];
  const PARTIDO_SATELITE = [
    p('Medios pernil de 9', 9000), p('Medios pernil de 10', 10000, { alias: ['piernas', 'medios de pernil'] }), p('Cuartos', 5000),
    p('Medios a lo largo de 11', 11000), p('Medios a lo largo de 12', 12000),
    p('Pechugas de 11', 11000), p('Pechugas de 12', 12000, { alias: ['pechugas'] }), p('Alas', 3000), p('Menudencias', 2000),
    p('Bandejas', 7000, { especial: true }), p('Bagre', 12000, { compra: 10000 }), p('Trucha', 22000, { compra: 20000 }),
  ];

  // Sector pescado: se lleva como parte del local, pero con su propia cuenta y ganancia.
  const PESCADOS = /trucha|bagre|cabeza|tilapia|cachama/i;
  const esPescado = (x) => (x && x.pescado !== undefined ? !!x.pescado : PESCADOS.test((x && x.nombre) || ''));
  for (const lista of [ADIC_PRINCIPAL, PARTIDO_PRINCIPAL, ADIC_SATELITE, PARTIDO_SATELITE]) for (const x of lista) x.pescado = PESCADOS.test(x.nombre);

  const clonar = (x) => JSON.parse(JSON.stringify(x));
  const CONCEPTOS_GASTO = ['Arriendo', 'Servicios públicos', 'Empleados'];
  const PRECIO_PROMEDIO = 23600;
  // Orden de las secciones de la cuenta del Mercado (como se llena la hoja). Claves de las secciones:
  // entregados, partidos, fueraCaja, sobraEnteros, envios, sobraPartido, costos, antes, arqueo, adicionales, pescado, comparacion.
  const ORDEN_MERCADO = ['entregados', 'partidos', 'fueraCaja', 'sobraEnteros', 'envios', 'sobraPartido', 'costos', 'antes', 'arqueo', 'adicionales', 'comparacion'];
  const ORDEN_TERMINAL = ['entregados', 'sobraEnteros', 'sobraPartido', 'adicionales', 'antes', 'partidos', 'envios', 'fueraCaja', 'arqueo', 'comparacion', 'costos'];
  // "Partido y adicionales que se llevaron" (Mercado y Terminal Pollo): filas libres en blanco en vez de la lista de productos.
  const ADICIONALES_LIBRES = 3;
  const filaLibre = () => ({ nombre: '', precio: null, compra: null, especial: false, alias: [], cantidad: null, nuevo: true }); // sin "pescado": se deduce del nombre que se escriba
  const NEQUI_FIJOS = 5; // casillas de Nequi fijas en "dinero sacado de caja"
  // Color de fondo de cada pestaña (tonos suaves para identificarla de un vistazo).
  const COLORES = { mercado: '#fff5d6', terminal: '#ffe9dc', mecato: '#f3ecfb', principal: '#fde3e0' };
  // Costo promedio de cada pollo entero que llega a los locales. El partido sale de estos pollos
  // (al partirlo se gana el cobro por partir, 4.000), por eso el partido y las piezas no llevan precio de compra.
  const COSTO_POLLO = 20000;
  const COMPRA_PESCADO = { trucha: 20000, bagre: 10000, cabeza: 4500 };
  const VENTA_PESCADO = { bagre: 12000, cabeza: 8000 };
  // Gastos fijos: mismas unidades que los grupos (Terminal Pollo y Terminal Mecato comparten).
  const unidadesGastoPorDefecto = () => [
    { id: 'mercado', nombre: 'Mercado', locales: ['mercado'] },
    { id: 'g2', nombre: 'Terminal (Pollo y Mecato)', locales: ['terminal', 'mecato'] },
    { id: 'principal', nombre: 'Local Principal', locales: ['principal'] },
  ];
  const g = (concepto, valor) => ({ concepto, valor });
  const gastosPorDefecto = () => ({
    mercado: [g('Arriendo', 140000), g('Empleada', 600000), g('Servicios públicos', 200000), g('Otros', 150000)],
    g2: [g('Empleada', 600000), g('Arriendo', 500000), g('Servicios públicos', 100000), g('Otros', 150000)],
    principal: [g('Arriendo', 800000), g('Empleado', 500000), g('Servicios públicos', 350000), g('Otros', 200000)],
  });
  // El orden de los grupos es el orden en que se muestran en la barra.
  const gruposPorDefecto = () => [
    { id: 'gm', nombre: 'Mercado' },
    { id: 'g2', nombre: 'Terminal' },
    { id: 'g1', nombre: 'Principal' },
  ];

  function configPorDefecto() {
    return {
      version: 16,
      negocio: 'Punto Fresco',
      grupos: gruposPorDefecto(),
      locales: [
        { id: 'mercado', arrastraSobra: false, nombre: 'Mercado', tipo: 'satelite', grupo: 'gm', activo: true, enviaA: ['principal', 'terminal'], color: COLORES.mercado, ordenSecciones: ORDEN_MERCADO.slice(), adicionalesLibres: ADICIONALES_LIBRES },
        { id: 'terminal', arrastraSobra: false, nombre: 'Terminal Pollo', tipo: 'satelite', grupo: 'g2', activo: true, enviaA: ['principal'], todaLaSobraA: 'principal', color: COLORES.terminal, ordenSecciones: ORDEN_TERMINAL.slice(), adicionalesLibres: ADICIONALES_LIBRES },
        { id: 'mecato', arrastraSobra: false, nombre: 'Terminal Mecato', tipo: 'tienda', grupo: 'g2', activo: true, enviaA: [], color: COLORES.mecato },
        { id: 'principal', arrastraSobra: true, nombre: 'Local Principal', tipo: 'principal', grupo: 'g1', activo: true, enviaA: [], color: COLORES.principal },
      ],
      precios: {
        principal: { pollos: PRECIOS_POLLO.slice(), precioPromedio: PRECIO_PROMEDIO, adicionales: clonar(ADIC_PRINCIPAL), partido: clonar(PARTIDO_PRINCIPAL), cobroPartido: 4000, costoPollo: COSTO_POLLO },
        mercado: { pollos: PRECIOS_POLLO.slice(), precioPromedio: PRECIO_PROMEDIO, adicionales: clonar(ADIC_SATELITE), partido: clonar(PARTIDO_SATELITE), cobroPartido: 4000, costoPollo: COSTO_POLLO },
        terminal: { pollos: PRECIOS_POLLO.slice(), precioPromedio: PRECIO_PROMEDIO, adicionales: clonar(ADIC_SATELITE), partido: clonar(PARTIDO_SATELITE), cobroPartido: 4000, costoPollo: COSTO_POLLO },
        mecato: { pollos: [], adicionales: [], partido: [], cobroPartido: 0, costoPollo: null },
      },
      billetes: BILLETES.slice(),
      monedas: MONEDAS.slice(),
      conceptosFueraCaja: ['Nequi', 'Nequi', 'Nequi', 'Nequi', 'Nequi', 'Fiado', 'Irma', 'Otros', 'Otros'],
      // Casillas fijas extra de "dinero sacado de caja" para un local (se agregan antes de "Otros").
      conceptosFueraCajaPorLocal: { terminal: ['Pagado en facturas'], mecato: ['Pagado en facturas'] },
      // Color de fondo de la pestaña del cierre definitivo (cada local tiene el suyo en locales[].color).
      colorCierre: '#eef0f4',
      // Gastos fijos mensuales (para la ganancia). Terminal y Mecato comparten los gastos del Grupo 2.
      unidadesGasto: unidadesGastoPorDefecto(),
      // Gastos fijos MENSUALES por defecto (se usan en cualquier mes que no tenga gastos guardados).
      gastosPorDefecto: gastosPorDefecto(),
      conceptosGasto: CONCEPTOS_GASTO.slice(),
      // Lectura de fotos: "economico" = primero una versión liviana y solo si hay dudas se relee completa.
      lecturaIA: 'economico',
      // Ahorro que se separa del cierre definitivo cada día (no se resta de la ganancia).
      ahorro: { semana: 230000, finDeSemana: 280000 },
      respaldo: { carpeta: '', conservar: 30 },
    };
  }

  function preciosDe(config, localId) {
    return (config.precios && config.precios[localId]) || { pollos: [], adicionales: [], partido: [], cobroPartido: 4000, costoPollo: null };
  }

  /** Cuenta vacía para un local, con las filas de precio tomadas de la configuración. */
  function cuentaVacia(config, local) {
    const pr = preciosDe(config, local.id);
    const filaPollo = (precio) => ({ precio, cantidad: null });
    const filaProd = (x) => ({ nombre: x.nombre, precio: x.precio, compra: x.compra ?? null, especial: !!x.especial, pescado: esPescado(x), alias: x.alias || [], cantidad: null });
    if (local.tipo === 'arqueo') {
      return { tipo: 'arqueo', arqueo: arqueoVacio(config), costos: [] };
    }
    if (local.tipo === 'tienda') {
      return {
        tipo: 'tienda',
        ventas: [], // { producto, valor } — valor: lo registrado en la factura de venta (cantidad: datos viejos)
        fueraCaja: [...Array(NEQUI_FIJOS)].map(() => ({ concepto: 'Nequi', valor: null })).concat([{ concepto: 'Fiado', valor: null }, { concepto: 'Irma', valor: null }], ((config.conceptosFueraCajaPorLocal || {})[local.id] || []).map((c) => ({ concepto: c, valor: null }))),
        adicionalCaja: [{ concepto: 'Otros', valor: null }],
        arqueo: arqueoVacio(config),
        costos: [],
      };
    }
    return {
      tipo: local.tipo,
      entregados: { filas: pr.pollos.map(filaPollo), promedio: { precio: pr.precioPromedio ?? PRECIO_PROMEDIO, cantidad: null } },
      adicionales: local.adicionalesLibres ? [...Array(local.adicionalesLibres)].map(filaLibre) : pr.adicionales.map(filaProd),
      sobroAyer: { valor: null, manual: false },
      recibido: { valor: null, manual: false }, // lo que llegó de otros locales (se llena solo con sus envíos)
      sobraEnteros: { filas: pr.pollos.map(filaPollo), promedioCantidad: null },
      sobraPartido: pr.partido.map(filaProd),
      partidos: { cantidad: null, cobro: pr.cobroPartido },
      llevadoOtros: null,
      envios: enviosVacios(config, local),
      ventasAnotadas: [], // "VENTA" anotada en la hoja: solo para comparar al final
      fueraCaja: conceptosCaja(config, local.id).map((c) => ({ concepto: c, valor: null })),
      adicionalCaja: [{ concepto: 'Pago de fiado', valor: null }, { concepto: 'Adelanto', valor: null }, { concepto: 'Otros', valor: null }],
      arqueo: arqueoVacio(config),
      facturasPescado: [], // { pescado, valor } — lo que costó cada tanda; los kilos se calculan con el precio por kilo
      pescadoAyer: { valor: null, manual: false }, // pescado que sobró el día anterior (se llena solo)
      costos: [],
    };
  }

  /** Un envío por cada destino configurado. Al local principal se le lleva por defecto todo lo partido. */
  function enviosVacios(config, local) {
    const destinos = Array.isArray(local.enviaA) ? local.enviaA : local.enviaA ? [local.enviaA] : [];
    return destinos.map((d) => envioVacio(config, d, local));
  }
  function envioVacio(config, destino, origen) {
    const dl = (config.locales || []).find((l) => l.id === destino);
    // todoSobra: por defecto se lleva toda la sobra a ese local (ej. Terminal → Principal)
    return { destino, todoPartido: !!dl && dl.tipo === 'principal', todoSobra: !!origen && origen.todaLaSobraA === destino, partido: null, enteros: [], piezas: [], otros: null };
  }

  /**
   * Pone al día una cuenta guardada con una versión anterior (ej. "lleva" → "envios") y
   * agrega los envíos a destinos nuevos de la configuración. No borra datos.
   */
  function normalizarCuenta(datos, config, local) {
    if (!datos || datos.tipo === 'arqueo') return datos;
    // "Irma" es una casilla fija de "dinero sacado de caja" en todos los locales.
    if (Array.isArray(datos.fueraCaja) && !datos.fueraCaja.some((x) => /^irma/i.test(String(x.concepto || '').trim()))) {
      const i = datos.fueraCaja.findIndex((x) => /^otro/i.test(String(x.concepto || '')));
      datos.fueraCaja.splice(i >= 0 ? i : datos.fueraCaja.length, 0, { concepto: 'Irma', valor: null });
    }
    // Al menos 5 casillas de Nequi (se agregan vacías antes de "Fiado").
    if (Array.isArray(datos.fueraCaja)) {
      const nequis = datos.fueraCaja.filter((x) => /^nequi/i.test(String(x.concepto || '').trim())).length;
      if (nequis < NEQUI_FIJOS) {
        let i = datos.fueraCaja.map((x) => /^nequi/i.test(String(x.concepto || '').trim())).lastIndexOf(true) + 1;
        if (i === 0) i = 0;
        datos.fueraCaja.splice(i, 0, ...[...Array(NEQUI_FIJOS - nequis)].map(() => ({ concepto: 'Nequi', valor: null })));
      }
    }
    if (Array.isArray(datos.fueraCaja) && config && local) {
      for (const extra of (config.conceptosFueraCajaPorLocal || {})[local.id] || []) {
        if (datos.fueraCaja.some((x) => String(x.concepto || '').trim().toLowerCase() === extra.toLowerCase())) continue;
        const i = datos.fueraCaja.findIndex((x) => /^otro/i.test(String(x.concepto || '')));
        datos.fueraCaja.splice(i >= 0 ? i : datos.fueraCaja.length, 0, { concepto: extra, valor: null });
      }
    }
    if (datos.tipo === 'tienda') return datos;
    if (!Array.isArray(datos.envios)) {
      datos.envios = enviosVacios(config, local);
      if (datos.lleva && datos.envios[0]) {
        datos.envios[0].partido = datos.lleva.partido ?? null;
        datos.envios[0].otros = datos.lleva.enteros ?? null;
      }
    }
    delete datos.lleva;
    for (const e of enviosVacios(config, local)) if (!datos.envios.some((x) => x.destino === e.destino)) datos.envios.push(e);
    for (const x of datos.adicionalCaja || []) if (/^abono de fiado$/i.test(String(x.concepto || '').trim())) x.concepto = 'Pago de fiado';
    if (!Array.isArray(datos.ventasAnotadas)) datos.ventasAnotadas = [];
    if (!Array.isArray(datos.facturasPescado)) datos.facturasPescado = [];
    if (!datos.pescadoAyer) datos.pescadoAyer = { valor: null, manual: false };
    for (const x of [...(datos.adicionales || []), ...(datos.sobraPartido || [])]) if (x.pescado === undefined) x.pescado = esPescado(x);
    if (!datos.recibido) datos.recibido = { valor: null, manual: false };
    return datos;
  }

  /** Casillas de "dinero sacado de caja" de un local: las generales + las extra del local (antes de "Otros"). */
  function conceptosCaja(config, localId) {
    const base = (config.conceptosFueraCaja || []).slice();
    const extra = ((config.conceptosFueraCajaPorLocal || {})[localId] || []).filter((x) => !base.includes(x));
    const i = base.findIndex((x) => /^otro/i.test(x));
    base.splice(i >= 0 ? i : base.length, 0, ...extra);
    return base;
  }

  /**
   * Aplica la configuración actual a una cuenta ya creada, SIN tocar lo que ya tiene cantidad:
   * - filas de productos sin cantidad: toman precio, compra, especial, pescado y alias de la configuración;
   *   se agregan los productos nuevos de la configuración y se quitan los que ya no están (si no tienen cantidad);
   * - filas de pollos por precio sin cantidad: se reemplazan por los precios de la configuración;
   * - cobro por partir y precio promedio: si todavía no se usaron, toman el de la configuración.
   * Las filas con cantidad conservan el precio de ese día (no se alteran días pasados).
   */
  function sincronizarConConfig(datos, config, local) {
    if (!datos || datos.tipo === 'arqueo' || datos.tipo === 'tienda') return datos;
    const pr = preciosDe(config, local.id);
    const llena = (f) => typeof f.cantidad === 'number' && f.cantidad !== 0;
    const igual = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const productos = (filas, lista) => {
      filas = filas || [];
      const out = [];
      for (const conf of lista || []) {
        const f = filas.find((x) => igual(x.nombre, conf.nombre));
        if (f && llena(f)) { out.push({ ...f, compra: f.compra ?? conf.compra ?? null, pescado: f.pescado ?? esPescado(conf), alias: conf.alias || f.alias || [] }); continue; }
        out.push({ nombre: conf.nombre, precio: conf.precio, compra: conf.compra ?? null, especial: !!conf.especial, pescado: esPescado(conf), alias: conf.alias || [], cantidad: f ? f.cantidad : null });
      }
      // lo que no está en la configuración: se conserva si tiene cantidad o si se agregó a mano en el día
      for (const f of filas) if (!(lista || []).some((c) => igual(c.nombre, f.nombre)) && (llena(f) || f.nuevo)) out.push(f);
      return out;
    };
    if (local.adicionalesLibres) {
      // filas libres: se conserva lo escrito y se completa con filas en blanco hasta tener las configuradas (3)
      const escritas = (datos.adicionales || []).filter((f) => llena(f) || String(f.nombre || '').trim() || typeof f.precio === 'number');
      datos.adicionales = escritas.concat([...Array(Math.max(0, local.adicionalesLibres - escritas.length))].map(filaLibre));
    } else {
      datos.adicionales = productos(datos.adicionales, pr.adicionales);
    }
    datos.sobraPartido = productos(datos.sobraPartido, pr.partido);
    const pollos = (filas) => {
      const conCantidad = (filas || []).filter(llena);
      const precios = [...new Set([...(pr.pollos || []), ...conCantidad.map((f) => f.precio)])].sort((a, b) => a - b);
      return precios.map((precio) => conCantidad.find((f) => f.precio === precio) || { precio, cantidad: null });
    };
    if (datos.entregados) {
      datos.entregados.filas = pollos(datos.entregados.filas);
      const pm = datos.entregados.promedio || (datos.entregados.promedio = { precio: null, cantidad: null });
      if (!(typeof pm.cantidad === 'number' && pm.cantidad)) pm.precio = pr.precioPromedio ?? PRECIO_PROMEDIO;
    }
    if (datos.sobraEnteros) datos.sobraEnteros.filas = pollos(datos.sobraEnteros.filas);
    if (datos.partidos && !(typeof datos.partidos.cantidad === 'number' && datos.partidos.cantidad)) datos.partidos.cobro = pr.cobroPartido;
    // casillas de "dinero sacado de caja" agregadas en Configuración: también en las cuentas ya creadas
    if (Array.isArray(datos.fueraCaja)) {
      const cuenta = (lista, c) => lista.filter((x) => igual(typeof x === 'string' ? x : x.concepto, c)).length;
      const deseadas = conceptosCaja(config, local.id);
      for (const c of new Set(deseadas)) {
        for (let k = cuenta(datos.fueraCaja, c); k < cuenta(deseadas, c); k++) {
          const i = datos.fueraCaja.findIndex((x) => /^otro/i.test(String(x.concepto || '')));
          datos.fueraCaja.splice(i >= 0 ? i : datos.fueraCaja.length, 0, { concepto: c, valor: null });
        }
      }
    }
    return datos;
  }

  function arqueoVacio(config) {
    return {
      billetes: config.billetes.map((d) => ({ denominacion: d, cantidad: null })),
      monedas: config.monedas.map((d) => ({ denominacion: d, cantidad: null })),
      totalDirecto: null,
      ventasDespues: [{ valor: null }, { valor: null }, { valor: null }],
    };
  }

  return { ORDEN_TERMINAL, ADICIONALES_LIBRES, ORDEN_MERCADO, gastosPorDefecto, VENTA_PESCADO, sincronizarConConfig, conceptosCaja, NEQUI_FIJOS, COLORES, esPescado, PESCADOS, COSTO_POLLO, COMPRA_PESCADO, configPorDefecto, unidadesGastoPorDefecto, gruposPorDefecto, CONCEPTOS_GASTO, PRECIO_PROMEDIO, cuentaVacia, normalizarCuenta, envioVacio, enviosVacios, preciosDe, arqueoVacio, PRECIOS_POLLO, BILLETES, MONEDAS };
});
