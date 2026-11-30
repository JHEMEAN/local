/*
 * Punto Fresco — configuración por defecto y estructura de las cuentas.
 * Se usa tanto en el servidor (Node) como en el navegador (window.Plantillas).
 *
 * Tipos de local:
 *   - "principal": recibe pollo de otros locales (ej. Local Principal).
 *   - "satelite":  le manda partido/enteros a otro local (ej. Mercado, Pollo Terminal).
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
    p('Para partir', 21000), p('Medios pierna', 9000), p('Menudencias', 2000), p('Pechugas', 11000),
    p('Medios a lo largo', 12000), p('Alas', 3000), p('Pechugas con alas', 13000),
    p('Trucha', 22000), p('Bagre', 15000), p('Cabezas de pescado', 7000), p('Tilapia', 16000), p('Cachama', 15000),
  ];
  const PARTIDO_PRINCIPAL = [
    p('Medios pernil de 9', 9000), p('Medios pernil de 10', 10000, { alias: ['piernas', 'medios de pernil'] }), p('Cuartos', 5000), p('Medios a lo largo', 12000),
    p('Pechugas de 11', 11000, { alias: ['pechugas'] }), p('Pechugas de 12', 12000), p('Alas', 3000), p('Menudencias', 2000),
    p('Bandejas', 8000), p('Trucha', 22000), p('Bagre', 15000), p('Cabezas de pescado', 7000),
    p('Para partir', 21000), p('Tilapia', 16000), p('Cachama', 15000),
  ];
  const ADIC_SATELITE = [
    p('Para partir', 21000), p('Menudencias', 2000), p('Pechugas', 11000), p('Alas', 3000), p('Pechugas con alas', 13000),
    p('Trucha', 22000, { especial: true }), p('Bagre', 15000, { especial: true }), p('Cabezas de pescado', 7000, { especial: true }),
  ];
  const PARTIDO_SATELITE = [
    p('Medios pernil de 9', 9000), p('Medios pernil de 10', 10000, { alias: ['piernas', 'medios de pernil'] }), p('Cuartos', 5000),
    p('Medios a lo largo de 11', 11000), p('Medios a lo largo de 12', 12000),
    p('Pechugas de 10', 10000), p('Pechugas de 11', 12000, { alias: ['pechugas'] }), p('Alas', 3000), p('Menudencias', 2000),
    p('Bandejas', 7000, { especial: true }), p('Bagre', 15000), p('Trucha', 22000),
  ];

  const clonar = (x) => JSON.parse(JSON.stringify(x));
  const CONCEPTOS_GASTO = ['Arriendo', 'Servicios públicos', 'Empleados'];
  const unidadesGastoPorDefecto = () => [
    { id: 'principal', nombre: 'Local Principal', locales: ['principal'] },
    { id: 'mercado', nombre: 'Mercado', locales: ['mercado'] },
    { id: 'g2', nombre: 'Grupo 2 · Terminal y Mecato', locales: ['terminal', 'mecato'] },
  ];

  function configPorDefecto() {
    return {
      version: 3,
      negocio: 'Punto Fresco',
      grupos: [
        { id: 'g1', nombre: 'Grupo 1 · Principal y Mercado' },
        { id: 'g2', nombre: 'Grupo 2 · Terminal y Mecato' },
      ],
      locales: [
        { id: 'principal', nombre: 'Local Principal', tipo: 'principal', grupo: 'g1', activo: true, enviaA: null },
        { id: 'mercado', nombre: 'Mercado', tipo: 'satelite', grupo: 'g1', activo: true, enviaA: 'principal' },
        // Pendiente por confirmar si Terminal le envía al Principal (en el Excel no se sumaba).
        { id: 'terminal', nombre: 'Pollo Terminal', tipo: 'satelite', grupo: 'g2', activo: true, enviaA: null },
        { id: 'mecato', nombre: 'Mecato', tipo: 'tienda', grupo: 'g2', activo: true, enviaA: null },
      ],
      precios: {
        principal: { pollos: PRECIOS_POLLO.slice(), adicionales: clonar(ADIC_PRINCIPAL), partido: clonar(PARTIDO_PRINCIPAL), cobroPartido: 4000, costoPollo: null },
        mercado: { pollos: PRECIOS_POLLO.slice(), adicionales: clonar(ADIC_SATELITE), partido: clonar(PARTIDO_SATELITE), cobroPartido: 4000, costoPollo: null },
        terminal: { pollos: PRECIOS_POLLO.slice(), adicionales: clonar(ADIC_SATELITE), partido: clonar(PARTIDO_SATELITE), cobroPartido: 4000, costoPollo: null },
        mecato: { pollos: [], adicionales: [], partido: [], cobroPartido: 0, costoPollo: null },
      },
      billetes: BILLETES.slice(),
      monedas: MONEDAS.slice(),
      conceptosFueraCaja: ['Nequi', 'Nequi', 'Fiado', 'Otros', 'Otros'],
      // Gastos fijos mensuales (para la ganancia). Terminal y Mecato comparten los gastos del Grupo 2.
      unidadesGasto: unidadesGastoPorDefecto(),
      conceptosGasto: CONCEPTOS_GASTO.slice(),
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
    const filaProd = (x) => ({ nombre: x.nombre, precio: x.precio, compra: x.compra ?? null, especial: !!x.especial, alias: x.alias || [], cantidad: null });
    if (local.tipo === 'arqueo') {
      return { tipo: 'arqueo', arqueo: arqueoVacio(config), costos: [] };
    }
    if (local.tipo === 'tienda') {
      return {
        tipo: 'tienda',
        ventas: [], // { producto, cantidad, valor } — valor es el total de la línea, como se anota en la hoja
        fueraCaja: [{ concepto: 'Nequi', valor: null }, { concepto: 'Fiado', valor: null }],
        adicionalCaja: [{ concepto: 'Otros', valor: null }],
        arqueo: arqueoVacio(config),
        costos: [],
      };
    }
    return {
      tipo: local.tipo,
      entregados: { filas: pr.pollos.map(filaPollo), promedio: { precio: null, cantidad: null } },
      adicionales: pr.adicionales.map(filaProd),
      sobroAyer: { valor: null, manual: false },
      recibido: { valor: null, manual: false }, // solo principal: lo que llegó de otros locales
      sobraEnteros: { filas: pr.pollos.map(filaPollo), promedioCantidad: null },
      sobraPartido: pr.partido.map(filaProd),
      partidos: { cantidad: null, cobro: pr.cobroPartido },
      llevadoOtros: null,
      lleva: { partido: null, enteros: null }, // solo satélite
      fueraCaja: config.conceptosFueraCaja.map((c) => ({ concepto: c, valor: null })),
      adicionalCaja: [{ concepto: 'Abono de fiado', valor: null }, { concepto: 'Adelanto', valor: null }, { concepto: 'Otros', valor: null }],
      arqueo: arqueoVacio(config),
      costos: [{ concepto: 'Compra de pescado', valor: null }, { concepto: 'Compra de pescado', valor: null }],
    };
  }

  function arqueoVacio(config) {
    return {
      billetes: config.billetes.map((d) => ({ denominacion: d, cantidad: null })),
      monedas: config.monedas.map((d) => ({ denominacion: d, cantidad: null })),
      totalDirecto: null,
      ventasDespues: [{ valor: null }, { valor: null }, { valor: null }],
    };
  }

  return { configPorDefecto, unidadesGastoPorDefecto, CONCEPTOS_GASTO, cuentaVacia, preciosDe, arqueoVacio, PRECIOS_POLLO, BILLETES, MONEDAS };
});
