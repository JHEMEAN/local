// Servidor local de Punto Fresco: API para el PC, modo escáner para el celular, WebSockets y cola de escaneos.
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

const RAIZ = path.join(__dirname, '..');
const ARCHIVO_ENV = process.env.PF_ENV || path.join(RAIZ, '.env');
require('dotenv').config({ path: ARCHIVO_ENV, quiet: true });

const express = require('express');
const { WebSocketServer } = require('ws');
const db = require('./db');
const red = require('./red');
const claude = require('./claude');
const Plantillas = require('../shared/plantillas');
const Calculos = require('../shared/calculos');

const DATOS = process.env.PF_DATOS || path.join(RAIZ, 'datos');
const DIR_ESCANEOS = path.join(DATOS, 'escaneos');
const DIR_RESPALDOS = path.join(DATOS, 'respaldos');

// ---------- utilidades ----------
const ahora = () => new Date().toISOString();
const dosDig = (x) => String(x).padStart(2, '0');
const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${dosDig(d.getMonth() + 1)}-${dosDig(d.getDate())}`;
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const json = (s, def = null) => { try { return s ? JSON.parse(s) : def; } catch { return def; } };

// ---------- configuración ----------
function leerConfig() {
  const fila = db.uno("SELECT valor FROM config WHERE clave = 'config'");
  const def = Plantillas.configPorDefecto();
  if (!fila) return def;
  const c = json(fila.valor, def);
  for (const k of Object.keys(def)) if (c[k] === undefined) c[k] = def[k];
  for (const l of c.locales) if (!c.precios[l.id]) c.precios[l.id] = def.precios[l.id] || { pollos: Plantillas.PRECIOS_POLLO.slice(), adicionales: [], partido: [], cobroPartido: 4000, costoPollo: null };
  if ((c.version || 1) < 2) migrarConfigV2(c, def);
  if ((c.version || 1) < 3) {
    c.unidadesGasto = c.unidadesGasto || Plantillas.unidadesGastoPorDefecto();
    c.conceptosGasto = c.conceptosGasto || Plantillas.CONCEPTOS_GASTO.slice();
    c.version = 3;
    guardarConfig(c);
  }
  if ((c.version || 1) < 4) migrarConfigV4(c);
  if ((c.version || 1) < 5) migrarConfigV5(c);
  if ((c.version || 1) < 6) migrarConfigV6(c);
  if ((c.version || 1) < 7) {
    // v7: "Irma" como casilla fija de dinero sacado de caja
    if (!(c.conceptosFueraCaja || []).some((x) => /^irma/i.test(x))) {
      const i = c.conceptosFueraCaja.findIndex((x) => /^otro/i.test(x));
      c.conceptosFueraCaja.splice(i >= 0 ? i : c.conceptosFueraCaja.length, 0, 'Irma');
    }
    c.version = 7;
    guardarConfig(c);
  }
  if ((c.version || 1) < 8) {
    // v8: 5 casillas de Nequi fijas y un color de fondo por pestaña
    const nequis = (c.conceptosFueraCaja || []).filter((x) => /^nequi/i.test(x)).length;
    if (nequis < Plantillas.NEQUI_FIJOS) {
      const i = c.conceptosFueraCaja.map((x) => /^nequi/i.test(x)).lastIndexOf(true) + 1;
      c.conceptosFueraCaja.splice(i, 0, ...Array(Plantillas.NEQUI_FIJOS - nequis).fill('Nequi'));
    }
    const extra = ['#eef6ff', '#eefaf0', '#f4efff'];
    let k = 0;
    for (const l of c.locales) if (!l.color) l.color = Plantillas.COLORES[l.id] || extra[k++ % extra.length];
    if (!c.colorCierre) c.colorCierre = '#eef0f4';
    c.version = 8;
    guardarConfig(c);
  }
  if ((c.version || 1) < 9) {
    // v9: solo el Local Principal arrastra "sobró ayer"
    for (const l of c.locales) if (l.arrastraSobra === undefined) l.arrastraSobra = l.tipo === 'principal';
    c.version = 9;
    guardarConfig(c);
  }
  if ((c.version || 1) < 10) {
    // v10: "Pagado en facturas" como casilla fija de dinero sacado de caja en Terminal Pollo
    c.conceptosFueraCajaPorLocal = c.conceptosFueraCajaPorLocal || { terminal: ['Pagado en facturas'] };
    c.version = 10;
    guardarConfig(c);
  }
  if ((c.version || 1) < 11) {
    // v11: en la sobra partido solo quedan "Pechugas de 11" (11.000) y "Pechugas de 12" (12.000).
    // La que se llamaba "Pechugas de 10" valía 12.000: pasa a ser la de 12.
    for (const pr of Object.values(c.precios || {})) {
      const lista = pr.partido || [];
      const i = lista.findIndex((x) => /^pechugas? de \d+$/i.test(String(x.nombre || '').trim()));
      if (i < 0) continue;
      const nuevas = [
        { nombre: 'Pechugas de 11', precio: 11000, compra: null, especial: false, pescado: false, alias: [] },
        { nombre: 'Pechugas de 12', precio: 12000, compra: null, especial: false, pescado: false, alias: ['pechugas'] },
      ];
      pr.partido = lista.filter((x) => !/^pechugas? de \d+$/i.test(String(x.nombre || '').trim()));
      pr.partido.splice(i, 0, ...nuevas);
    }
    c.version = 11;
    guardarConfig(c);
  }
  if ((c.version || 1) < 12) {
    // v12: bagre compra 10.000 y venta 12.000; cabezas de pescado compra 4.500 y venta 8.000 (en todos los locales)
    for (const pr of Object.values(c.precios || {})) {
      for (const x of [...(pr.adicionales || []), ...(pr.partido || [])]) {
        const k = String(x.nombre || '').toLowerCase();
        if (k.startsWith('bagre')) { x.compra = 10000; x.precio = 12000; }
        else if (k.startsWith('cabeza')) { x.compra = 4500; x.precio = 8000; }
      }
    }
    c.version = 12;
    guardarConfig(c);
  }
  if ((c.version || 1) < 13) {
    // v13: gastos fijos mensuales por defecto de cada local
    if (!c.gastosPorDefecto) c.gastosPorDefecto = Plantillas.gastosPorDefecto();
    c.version = 13;
    guardarConfig(c);
  }
  if ((c.version || 1) < 14) {
    // v14: orden de las secciones de la cuenta del Mercado
    const m = c.locales.find((l) => l.id === 'mercado');
    if (m && !m.ordenSecciones) m.ordenSecciones = Plantillas.ORDEN_MERCADO.slice();
    c.version = 14;
    guardarConfig(c);
  }
  if ((c.version || 1) < 15) {
    // v15: orden de secciones del Terminal Pollo y filas libres en "Partido y adicionales que se llevaron"
    for (const l of c.locales) {
      if (l.id === 'terminal' && !l.ordenSecciones) l.ordenSecciones = Plantillas.ORDEN_TERMINAL.slice();
      if ((l.id === 'mercado' || l.id === 'terminal') && l.adicionalesLibres == null) l.adicionalesLibres = Plantillas.ADICIONALES_LIBRES;
    }
    c.version = 15;
    guardarConfig(c);
  }
  if ((c.version || 1) < 16) {
    // v16: el Terminal Pollo lleva por defecto toda la sobra al Local Principal; "Pagado en facturas" también en Mecato.
    for (const l of c.locales) if (l.id === 'terminal' && l.todaLaSobraA === undefined) l.todaLaSobraA = 'principal';
    const porLocal = c.conceptosFueraCajaPorLocal || (c.conceptosFueraCajaPorLocal = {});
    if (c.locales.some((l) => l.id === 'mecato')) {
      porLocal.mecato = porLocal.mecato || [];
      if (!porLocal.mecato.some((x) => /factura/i.test(x))) porLocal.mecato.push('Pagado en facturas');
    }
    // Hasta v15 las migraciones 10 a 15 corrían en orden inverso: si se saltó una versión, algunas no se aplicaron.
    // Se reparan solo si la configuración sigue con los valores viejos (no se pisa lo que el usuario cambió).
    const m = c.locales.find((l) => l.id === 'mercado');
    if (m && !m.ordenSecciones) m.ordenSecciones = Plantillas.ORDEN_MERCADO.slice();
    for (const pr of Object.values(c.precios || {})) {
      const lista = pr.partido || [];
      const i = lista.findIndex((x) => /^pechugas? de 10$/i.test(String(x.nombre || '').trim()));
      if (i >= 0 && !lista.some((x) => /^pechugas de 1[12]$/i.test(String(x.nombre || '').trim()))) {
        lista.splice(i, 1,
          { nombre: 'Pechugas de 11', precio: 11000, compra: null, especial: false, pescado: false, alias: [] },
          { nombre: 'Pechugas de 12', precio: 12000, compra: null, especial: false, pescado: false, alias: ['pechugas'] });
      }
      for (const x of [...(pr.adicionales || []), ...lista]) {
        const k = String(x.nombre || '').toLowerCase();
        if (k.startsWith('bagre') && x.compra === 12000 && x.precio === 14000) { x.compra = 10000; x.precio = 12000; }
        else if (k.startsWith('cabeza') && x.compra === 4000) { x.compra = 4500; x.precio = 8000; }
      }
    }
    c.version = 16;
    guardarConfig(c);
  }
  for (const l of c.locales) if (!Array.isArray(l.enviaA)) l.enviaA = l.enviaA ? [l.enviaA] : [];
  return c;
}

// v6: costo promedio del pollo 20.000 (locales de pollo), cobro por partir 4.000, compra del pescado por kilo
// (trucha 20.000, bagre 12.000, cabezas 4.000). Partido y piezas sin precio de compra.
function migrarConfigV6(c) {
  for (const l of c.locales) {
    const pr = c.precios[l.id];
    if (!pr || (l.tipo !== 'principal' && l.tipo !== 'satelite')) continue;
    pr.costoPollo = Plantillas.COSTO_POLLO;
    if (pr.cobroPartido == null) pr.cobroPartido = 4000;
    for (const x of [...(pr.adicionales || []), ...(pr.partido || [])]) {
      const k = String(x.nombre || '').toLowerCase();
      const pez = Object.keys(Plantillas.COMPRA_PESCADO).find((p) => k.includes(p));
      if (pez && x.pescado !== false) x.compra = Plantillas.COMPRA_PESCADO[pez];
      else if (!x.pescado) x.compra = null;
    }
  }
  c.version = 6;
  guardarConfig(c);
}

// v5: precios pedidos (pechugas 12.000, pechugas con alas 15.000, bagre 14.000), sector pescado y ahorro diario.
function migrarConfigV5(c) {
  for (const pr of Object.values(c.precios || {})) {
    for (const lista of [pr.adicionales || [], pr.partido || []]) {
      for (const x of lista) {
        const k = String(x.nombre || '').toLowerCase().trim();
        if (/^pechugas? con alas?$/.test(k)) x.precio = 15000;
        else if (/^pechugas?( de \d+)?$/.test(k)) x.precio = 12000;
        else if (/^bagre/.test(k)) x.precio = 14000;
        if (x.pescado === undefined) x.pescado = Plantillas.esPescado(x);
      }
    }
  }
  if (!c.ahorro) c.ahorro = { semana: 230000, finDeSemana: 280000 };
  c.version = 5;
  guardarConfig(c);
}

// v4: tres grupos (Mercado, Terminal, Principal) en ese orden; Mercado envía al Principal y al Terminal,
// Terminal envía al Principal; precio promedio por defecto 23.600; la pechuga sobrante del Principal vale 12.000.
// Respeta los precios y nombres que el local ya haya cambiado.
function migrarConfigV4(c) {
  c.grupos = Plantillas.gruposPorDefecto();
  const ajustes = {
    mercado: { grupo: 'gm', enviaA: ['principal', 'terminal'] },
    terminal: { grupo: 'g2', enviaA: ['principal'], nombreViejo: 'Pollo Terminal', nombre: 'Terminal Pollo' },
    mecato: { grupo: 'g2', enviaA: [], nombreViejo: 'Mecato', nombre: 'Terminal Mecato' },
    principal: { grupo: 'g1', enviaA: [] },
  };
  for (const l of c.locales) {
    const a = ajustes[l.id];
    if (!a) { l.enviaA = Array.isArray(l.enviaA) ? l.enviaA : l.enviaA ? [l.enviaA] : []; if (!c.grupos.some((g) => g.id === l.grupo)) l.grupo = 'g1'; continue; }
    l.grupo = a.grupo;
    l.enviaA = a.enviaA.slice();
    if (a.nombreViejo && l.nombre === a.nombreViejo) l.nombre = a.nombre;
  }
  const orden = ['mercado', 'terminal', 'mecato', 'principal'];
  c.locales.sort((x, y) => (orden.indexOf(x.id) + 1 || 99) - (orden.indexOf(y.id) + 1 || 99));
  for (const [id, pr] of Object.entries(c.precios || {})) {
    if (id !== 'mecato' && pr.precioPromedio == null) pr.precioPromedio = Plantillas.PRECIO_PROMEDIO;
  }
  const pp = c.precios.principal && c.precios.principal.partido;
  if (pp) {
    const p11 = pp.find((x) => x.nombre === 'Pechugas de 11'), p12 = pp.find((x) => x.nombre === 'Pechugas de 12');
    if (p11 && p12 && (p11.alias || []).includes('pechugas') && !(p12.alias || []).length) { p11.alias = p11.alias.filter((a) => a !== 'pechugas'); p12.alias = ['pechugas']; }
  }
  const nuevas = Plantillas.unidadesGastoPorDefecto();
  if (Array.isArray(c.unidadesGasto)) {
    for (const u of c.unidadesGasto) { const n = nuevas.find((x) => x.id === u.id); if (n && u.id === 'g2' && /Grupo 2/.test(u.nombre)) u.nombre = n.nombre; }
    c.unidadesGasto.sort((x, y) => (nuevas.findIndex((n) => n.id === x.id) + 1 || 99) - (nuevas.findIndex((n) => n.id === y.id) + 1 || 99));
  }
  c.version = 4;
  guardarConfig(c);
}

// v2: el Mecato pasa a ser "tienda" (lista de ventas) y los productos traen alias de cómo se escriben en las hojas.
function migrarConfigV2(c, def) {
  for (const l of c.locales) if (l.id === 'mecato' && l.tipo === 'arqueo') l.tipo = 'tienda';
  for (const [id, pr] of Object.entries(c.precios)) {
    const base = def.precios[id];
    if (!base) continue;
    for (const lista of ['adicionales', 'partido']) {
      for (const x of pr[lista] || []) {
        if (x.alias) continue;
        const igual = (base[lista] || []).find((y) => y.nombre === x.nombre);
        x.alias = igual ? igual.alias.slice() : [];
      }
    }
  }
  c.version = 2;
  guardarConfig(c);
}
function guardarConfig(c) {
  db.ejecutar("INSERT INTO config (clave, valor) VALUES ('config', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", [JSON.stringify(c)]);
}
function valorConfig(clave, def) {
  const f = db.uno('SELECT valor FROM config WHERE clave = ?', [clave]);
  return f ? f.valor : def;
}
function ponerValorConfig(clave, valor) {
  db.ejecutar('INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [clave, String(valor)]);
}

// ---------- cuentas ----------
function filaCuenta(local, fecha) {
  return db.uno('SELECT * FROM cuentas WHERE local = ? AND fecha = ?', [local, fecha]);
}

/** Llena los valores automáticos: "sobró ayer" (del último día anterior) y lo recibido de otros locales. */
function aplicarAutos(datos, local, fecha, config) {
  const autos = {};
  if (datos.tipo === 'arqueo' || datos.tipo === 'tienda') return autos;
  if (local.arrastraSobra === false) {
    // La hoja de este local ya trae los pollos que sobraron dentro de los entregados: no se retoma "sobró ayer".
    if (!datos.sobroAyer || !datos.sobroAyer.manual) datos.sobroAyer = { valor: null, manual: false, noAplica: true };
    autos.sobroAyer = { noAplica: true };
  } else if (!datos.sobroAyer || !datos.sobroAyer.manual) {
    const prev = db.uno('SELECT fecha, datos FROM cuentas WHERE local = ? AND fecha < ? ORDER BY fecha DESC LIMIT 1', [local.id, fecha]);
    const valor = prev ? Calculos.sobraParaManana(json(prev.datos)) : null;
    datos.sobroAyer = { valor, manual: false };
    autos.sobroAyer = prev ? { desde: prev.fecha } : { desde: null };
  }
  if (!datos.pescadoAyer || !datos.pescadoAyer.manual) {
    const prev = db.uno('SELECT fecha, datos FROM cuentas WHERE local = ? AND fecha < ? ORDER BY fecha DESC LIMIT 1', [local.id, fecha]);
    const pz = prev ? Calculos.calcularPescado(json(prev.datos)) : null;
    datos.pescadoAyer = { valor: pz && pz.sobra ? pz.sobra : null, manual: false };
  }
  // Lo que llegó de otros locales: la suma de lo que cada uno le envió a este local ese día.
  const emisores = config.locales.filter((l) => (l.enviaA || []).includes(local.id) && l.activo !== false);
  if (emisores.length && (!datos.recibido || !datos.recibido.manual)) {
    let total = 0; const de = [];
    for (const e of emisores) {
      const f = filaCuenta(e.id, fecha);
      if (!f) continue;
      const v = Calculos.enviadoA(Plantillas.normalizarCuenta(json(f.datos), config, e), local.id);
      total += v;
      de.push({ local: e.id, nombre: e.nombre, valor: v });
    }
    // Se guarda el total y, por separado, cuánto llegó de cada local.
    datos.recibido = { valor: de.length ? total : null, manual: false, de };
  }
  if (emisores.length) autos.recibido = { de: emisores.filter((e) => filaCuenta(e.id, fecha)).map((e) => e.nombre), esperados: emisores.map((e) => e.nombre) };
  return autos;
}

function cargarCuenta(local, fecha, config) {
  const f = filaCuenta(local.id, fecha);
  let datos = f ? json(f.datos) : Plantillas.cuentaVacia(config, local);
  if (datos.tipo !== local.tipo) {
    // El tipo del local cambió (ej. Mecato de "arqueo" a "tienda"): se conserva el arqueo y lo que coincida.
    const nueva = Plantillas.cuentaVacia(config, local);
    for (const k of Object.keys(nueva)) if (k !== 'tipo' && datos[k] !== undefined) nueva[k] = datos[k];
    datos = nueva;
  }
  Plantillas.normalizarCuenta(datos, config, local);
  Plantillas.sincronizarConConfig(datos, config, local); // lo que no tiene cantidad toma la configuración actual
  const autos = aplicarAutos(datos, local, fecha, config);
  return { local: local.id, fecha, datos, guardada: !!f, actualizado: f ? f.actualizado : null, autos, pendientes: Calculos.pendientes(datos) };
}

function guardarCuenta(local, fecha, datos, config) {
  Plantillas.normalizarCuenta(datos, config, local);
  aplicarAutos(datos, local, fecha, config);
  const resumen = Calculos.calcular(datos);
  const pend = Calculos.pendientes(datos);
  db.ejecutar(`INSERT INTO cuentas (local, fecha, datos, resumen, pendientes, actualizado) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(local, fecha) DO UPDATE SET datos = excluded.datos, resumen = excluded.resumen, pendientes = excluded.pendientes, actualizado = excluded.actualizado`,
  [local.id, fecha, JSON.stringify(datos), JSON.stringify(resumen), JSON.stringify(pend), ahora()]);
  programarRespaldo();
}

function cuentasDelPeriodo(desde, hasta, config) {
  const filas = db.todos('SELECT local, fecha FROM cuentas WHERE fecha >= ? AND fecha <= ? ORDER BY fecha', [desde, hasta]);
  return filas.map((f) => {
    const local = config.locales.find((l) => l.id === f.local);
    if (!local) return null;
    const c = cargarCuenta(local, f.fecha, config);
    return { local: f.local, fecha: f.fecha, datos: c.datos };
  }).filter(Boolean);
}

// ---------- gastos fijos mensuales ----------
const diasDelMes = (mes) => { const [y, m] = mes.split('-').map(Number); return new Date(y, m, 0).getDate(); };
/** Gastos de una unidad en un mes: los guardados, o si no hay, los del último mes anterior (copiados). */
function gastosDe(mes, unidad, config) {
  const f = db.uno('SELECT items, actualizado FROM gastos WHERE mes = ? AND unidad = ?', [mes, unidad]);
  if (f) return { items: json(f.items, []), guardado: true, actualizado: f.actualizado };
  const prev = db.uno('SELECT mes, items FROM gastos WHERE unidad = ? AND mes < ? ORDER BY mes DESC LIMIT 1', [unidad, mes]);
  if (prev) return { items: json(prev.items, []), guardado: false, copiadoDe: prev.mes };
  const def = (config.gastosPorDefecto || {})[unidad];
  if (def && def.length) return { items: def.map((x) => ({ ...x })), guardado: false, porDefecto: true };
  return { items: (config.conceptosGasto || []).map((c) => ({ concepto: c, valor: null })), guardado: false, vacio: true };
}
/** Gastos de cada unidad prorrateados al período (los días del período dentro de cada mes / días del mes). */
function gastosDelPeriodo(desde, hasta, config) {
  const meses = [];
  for (let d = new Date(desde.slice(0, 7) + '-01T12:00:00'); fechaLocal(d) <= hasta; d.setMonth(d.getMonth() + 1)) meses.push(fechaLocal(d).slice(0, 7));
  return (config.unidadesGasto || []).map((u) => {
    let total = 0, estimado = false, vacio = false;
    const items = {};
    for (const mes of meses) {
      const ini = desde > mes + '-01' ? desde : mes + '-01';
      const finMes = `${mes}-${String(diasDelMes(mes)).padStart(2, '0')}`;
      const fin = hasta < finMes ? hasta : finMes;
      const dias = Math.round((new Date(fin + 'T12:00:00') - new Date(ini + 'T12:00:00')) / 864e5) + 1;
      const parte = dias / diasDelMes(mes);
      const g = gastosDe(mes, u.id, config);
      if (!g.guardado && !g.porDefecto) estimado = true;
      if (g.vacio) vacio = true;
      for (const it of g.items) {
        const v = (typeof it.valor === 'number' ? it.valor : 0) * parte;
        total += v;
        items[it.concepto] = (items[it.concepto] || 0) + v;
      }
    }
    return { unidad: u.id, nombre: u.nombre, locales: u.locales, total: Math.round(total), items: Object.entries(items).map(([concepto, valor]) => ({ concepto, valor: Math.round(valor) })), estimado, vacio, porDefecto: meses.every((mes) => gastosDe(mes, u.id, config).porDefecto) };
  });
}

// ---------- respaldo automático ----------
let ultimoRespaldo = null;
let temporizadorRespaldo = null;
function respaldar() {
  const config = leerConfig();
  const nombre = `puntofresco-${fechaLocal()}.sqlite`;
  const destinos = [DIR_RESPALDOS];
  if (config.respaldo && config.respaldo.carpeta) destinos.push(config.respaldo.carpeta);
  const resultado = [];
  db.guardar();
  for (const dir of destinos) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(db.ruta(), path.join(dir, nombre));
      const viejos = fs.readdirSync(dir).filter((x) => /^puntofresco-\d{4}-\d{2}-\d{2}\.sqlite$/.test(x)).sort().reverse();
      for (const v of viejos.slice(config.respaldo?.conservar || 30)) fs.unlinkSync(path.join(dir, v));
      resultado.push({ dir, ok: true });
    } catch (e) {
      resultado.push({ dir, ok: false, error: e.message });
    }
  }
  ultimoRespaldo = { fecha: ahora(), resultado };
  return ultimoRespaldo;
}
function programarRespaldo() {
  clearTimeout(temporizadorRespaldo);
  temporizadorRespaldo = setTimeout(respaldar, 2 * 60 * 1000);
  if (temporizadorRespaldo.unref) temporizadorRespaldo.unref(); // no mantiene vivo el proceso al cerrar
}

// ---------- WebSockets ----------
let wss = null;
function emitir(tipo, datos, soloPC = false) {
  if (!wss) return;
  const msg = JSON.stringify({ tipo, datos });
  for (const c of wss.clients) {
    if (c.readyState !== 1) continue;
    if (soloPC && !c.esPC) continue;
    c.send(msg);
  }
}

// ---------- cola de escaneos ----------
let procesando = false;
let reintento = null;
function filaEscaneo(id) {
  const f = db.uno('SELECT * FROM escaneos WHERE id = ?', [id]);
  if (!f) return null;
  return { id: f.id, local: f.local, fecha: f.fecha, estado: f.estado, resultado: json(f.resultado), error: f.error, intentos: f.intentos, uso: json(f.uso), aplicado: !!f.aplicado, creado: f.creado, procesado: f.procesado };
}
function avisarEscaneo(id) {
  const e = filaEscaneo(id);
  if (!e) return;
  emitir('escaneo', { ...e, resultado: undefined, tieneResultado: !!e.resultado });
}

async function procesarCola() {
  if (procesando) return;
  procesando = true;
  try {
    for (;;) {
      const f = db.uno("SELECT id FROM escaneos WHERE estado IN ('pendiente', 'sin_conexion', 'sin_clave') ORDER BY id LIMIT 1");
      if (!f) break;
      const e = filaEscaneo(f.id);
      if (!claude.hayClave()) {
        db.ejecutar("UPDATE escaneos SET estado = 'sin_clave' WHERE estado IN ('pendiente', 'sin_conexion')");
        emitir('cola', estadoCola());
        break;
      }
      db.ejecutar("UPDATE escaneos SET estado = 'leyendo', intentos = intentos + 1 WHERE id = ?", [e.id]);
      avisarEscaneo(e.id);
      const config = leerConfig();
      const local = config.locales.find((l) => l.id === e.local) || null;
      try {
        const ctx = local && { ...local, destinos: (local.enviaA || []).map((id) => (config.locales.find((x) => x.id === id) || {}).nombre).filter(Boolean) };
        const r = await claude.leerHoja(path.join(DIR_ESCANEOS, db.uno('SELECT archivo FROM escaneos WHERE id = ?', [e.id]).archivo), ctx, local ? Plantillas.preciosDe(config, local.id) : null, { modo: config.lecturaIA || 'economico' });
        if (r.lectura) r.uso = { ...(r.uso || {}), lectura: r.lectura };
        let localId = e.local;
        if (!localId && r.datos.local_escrito && r.datos.local_escrito.trim()) {
          const Esc = require('../shared/escaneo');
          const i = Esc.buscarProducto(config.locales, r.datos.local_escrito);
          if (i >= 0) localId = config.locales[i].id;
        }
        db.ejecutar("UPDATE escaneos SET estado = 'listo', resultado = ?, uso = ?, error = NULL, procesado = ?, local = ? WHERE id = ?", [JSON.stringify(r.datos), JSON.stringify(r.uso), ahora(), localId, e.id]);
      } catch (err) {
        if (err.codigo === 'sin_clave') {
          db.ejecutar("UPDATE escaneos SET estado = 'sin_clave' WHERE id = ?", [e.id]);
          avisarEscaneo(e.id);
          break;
        }
        if (claude.esErrorDeConexion(err)) {
          db.ejecutar("UPDATE escaneos SET estado = 'sin_conexion', error = ? WHERE id = ?", ['Sin conexión a internet o servicio ocupado. Se reintentará automáticamente.', e.id]);
          avisarEscaneo(e.id);
          clearTimeout(reintento);
          reintento = setTimeout(procesarCola, 60 * 1000);
          if (reintento.unref) reintento.unref();
          break;
        }
        db.ejecutar("UPDATE escaneos SET estado = 'error', error = ? WHERE id = ?", [claude.mensajeError(err), e.id]);
        registrar(`Error leyendo el escaneo ${e.id}: ${err.status || ''} ${err.message}`);
        console.error('Error leyendo escaneo', e.id, err.message);
      }
      avisarEscaneo(e.id);
    }
  } finally {
    procesando = false;
    emitir('cola', estadoCola());
  }
}
function estadoCola() {
  const filas = db.todos('SELECT estado, COUNT(*) AS n FROM escaneos WHERE aplicado = 0 GROUP BY estado');
  const r = {};
  for (const f of filas) r[f.estado] = f.n;
  return r;
}

// ---------- registro de errores (datos/registro.log) ----------
function registrar(texto) {
  try {
    const archivo = path.join(DATOS, 'registro.log');
    fs.appendFileSync(archivo, `${new Date().toISOString()} ${texto}\n`);
    const st = fs.statSync(archivo);
    if (st.size > 512 * 1024) fs.writeFileSync(archivo, fs.readFileSync(archivo, 'utf8').slice(-256 * 1024));
  } catch { /* sin registro */ }
}

// ---------- servidor ----------
function esLocal(req) {
  const ip = req.socket.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}
function soloPC(req, res, next) {
  if (esLocal(req)) return next();
  res.status(403).json({ error: 'Solo disponible desde el PC.' });
}

async function iniciar(opciones = {}) {
  const puerto = Number(opciones.puerto || process.env.PORT || 3210);
  fs.mkdirSync(DIR_ESCANEOS, { recursive: true });
  await db.abrir(path.join(DATOS, 'puntofresco.sqlite'));
  if (!db.uno("SELECT valor FROM config WHERE clave = 'config'")) guardarConfig(Plantillas.configPorDefecto());
  let token = valorConfig('token', null);
  if (!token) { token = crypto.randomBytes(9).toString('base64url'); ponerValorConfig('token', token); }
  const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();
  const tokenValido = (t) => typeof t === 'string' && t.length > 0 && crypto.timingSafeEqual(hash(t), hash(token));
  const soloCelular = (req, res, next) => {
    if (tokenValido(req.query.t || req.get('x-token')) || esLocal(req)) return next();
    registrar(`Celular rechazado (código QR vencido) desde ${req.socket.remoteAddress} en ${req.path}`);
    res.status(401).json({ error: 'Código QR vencido. Escanea de nuevo el QR del PC.' });
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // --- archivos estáticos ---
  app.use('/shared', express.static(path.join(RAIZ, 'shared')));
  // jscanify y OpenCV.js (copiados en public/vendor) para el escáner del celular.
  app.use('/vendor', express.static(path.join(RAIZ, 'public', 'vendor'), { maxAge: '30d' }));
  app.get('/scan', (req, res) => {
    if (!tokenValido(req.query.t) && !esLocal(req)) return res.status(401).send('<meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:24px">Este enlace venció. Escanea otra vez el código QR que aparece en el PC.</p>');
    res.sendFile(path.join(RAIZ, 'public', 'scan', 'index.html'));
  });
  app.use('/scan', express.static(path.join(RAIZ, 'public', 'scan')));
  // La interfaz del PC solo se sirve al propio PC. Ojo: este filtro NO debe aplicarse a /api
  // (las rutas del celular, /api/movil, tienen su propio control por token).
  const estaticoPC = express.static(path.join(RAIZ, 'public'));
  app.use((req, res, next) => (req.path.startsWith('/api/') ? next() : soloPC(req, res, () => estaticoPC(req, res, next))));

  // --- API del celular ---
  app.get('/api/movil/info', soloCelular, (req, res) => {
    const c = leerConfig();
    res.json({ negocio: c.negocio, hoy: fechaLocal(), locales: c.locales.filter((l) => l.activo !== false).map((l) => ({ id: l.id, nombre: l.nombre, grupo: l.grupo })) });
  });
  app.post('/api/movil/escaneo', soloCelular, express.raw({ type: ['image/jpeg', 'image/*', 'application/octet-stream'], limit: '20mb' }), (req, res) => {
    if (!req.body || !req.body.length) { registrar(`Foto vacía desde el celular (${req.get('content-type')})`); return res.status(400).json({ error: 'No llegó la foto.' }); }
    const config = leerConfig();
    const localId = req.get('x-local') || '';
    const local = config.locales.find((l) => l.id === localId) ? localId : null;
    const fecha = esFecha(req.get('x-fecha')) ? req.get('x-fecha') : fechaLocal();
    const archivo = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(DIR_ESCANEOS, archivo), req.body);
    const id = db.ejecutar("INSERT INTO escaneos (local, fecha, archivo, estado, creado) VALUES (?, ?, ?, 'pendiente', ?)", [local, fecha, archivo, ahora()]);
    avisarEscaneo(id);
    setImmediate(procesarCola);
    res.json({ id });
  });
  app.get('/api/movil/escaneos', soloCelular, (req, res) => {
    const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean).slice(0, 50);
    res.json(ids.map((id) => { const e = filaEscaneo(id); return e && { id: e.id, estado: e.estado, error: e.error, local: e.local }; }).filter(Boolean));
  });

  // --- API del PC (solo desde el propio PC) ---
  const api = express.Router();
  api.use(soloPC);

  api.get('/estado', (req, res) => {
    const clave = process.env.ANTHROPIC_API_KEY || '';
    res.json({ registro: path.join(DATOS, 'registro.log'), hoy: fechaLocal(), clave: !!clave, claveFin: clave ? clave.slice(-4) : '', modelo: claude.MODELO, cola: estadoCola(), respaldo: ultimoRespaldo, datos: DATOS });
  });
  api.get('/config', (req, res) => res.json(leerConfig()));
  api.put('/config', (req, res) => {
    const c = req.body;
    if (!c || !Array.isArray(c.locales) || !c.precios) return res.status(400).json({ error: 'Configuración inválida.' });
    guardarConfig(c);
    if (!db.guardar()) return res.status(500).json({ error: 'No se pudo escribir la configuración en el disco.' });
    emitir('config', {}, true);
    res.json(leerConfig());
  });
  api.post('/config/restablecer', (req, res) => { guardarConfig(Plantillas.configPorDefecto()); emitir('config', {}, true); res.json(leerConfig()); });

  api.post('/clave', (req, res) => {
    const clave = String((req.body && req.body.clave) || '').trim();
    if (!/^sk-ant-[A-Za-z0-9_\-]{10,}$/.test(clave)) return res.status(400).json({ error: 'La clave no tiene el formato esperado (empieza por sk-ant-).' });
    let env = fs.existsSync(ARCHIVO_ENV) ? fs.readFileSync(ARCHIVO_ENV, 'utf8') : '';
    env = /^ANTHROPIC_API_KEY=.*$/m.test(env) ? env.replace(/^ANTHROPIC_API_KEY=.*$/m, `ANTHROPIC_API_KEY=${clave}`) : `${env}${env && !env.endsWith('\n') ? '\n' : ''}ANTHROPIC_API_KEY=${clave}\n`;
    fs.writeFileSync(ARCHIVO_ENV, env, { mode: 0o600 });
    process.env.ANTHROPIC_API_KEY = clave;
    db.ejecutar("UPDATE escaneos SET estado = 'pendiente' WHERE estado = 'sin_clave'");
    setImmediate(procesarCola);
    res.json({ ok: true, claveFin: clave.slice(-4) });
  });

  api.post('/clave/probar', async (req, res) => {
    try { res.json(await claude.probarClave()); }
    catch (e) { res.status(400).json({ error: claude.esErrorDeConexion(e) ? 'Sin conexión con la API de Claude. Revisa el internet del PC.' : claude.mensajeError(e) }); }
  });

  let ipElegida = null;
  api.get('/conexion', async (req, res) => res.json({ ...(await red.infoConexion(puerto, token, ipElegida)), token }));
  api.post('/conexion/ip', async (req, res) => { ipElegida = req.body && req.body.ip; res.json(await red.infoConexion(puerto, token, ipElegida)); });
  api.post('/conexion/token', async (req, res) => {
    token = crypto.randomBytes(9).toString('base64url');
    ponerValorConfig('token', token);
    res.json(await red.infoConexion(puerto, token, ipElegida));
  });

  api.get('/dia/:fecha', (req, res) => {
    const fecha = req.params.fecha;
    if (!esFecha(fecha)) return res.status(400).json({ error: 'Fecha inválida' });
    const config = leerConfig();
    const cuentas = {};
    for (const l of config.locales.filter((x) => x.activo !== false)) cuentas[l.id] = cargarCuenta(l, fecha, config);
    const datosDia = Object.fromEntries(Object.entries(cuentas).map(([k, v]) => [k, v.datos]));
    const notas = db.todos('SELECT * FROM notas WHERE fecha = ? ORDER BY id', [fecha]);
    res.json({ fecha, cuentas, grupos: Calculos.totalesGrupo(datosDia, config), cierre: Calculos.cierreDefinitivo(datosDia, config, fecha), notas });
  });
  api.get('/cuenta/:local/:fecha', (req, res) => {
    const config = leerConfig();
    const local = config.locales.find((l) => l.id === req.params.local);
    if (!local || !esFecha(req.params.fecha)) return res.status(404).json({ error: 'No existe' });
    res.json(cargarCuenta(local, req.params.fecha, config));
  });
  const guardarCuentaRuta = (req, res) => {
    const config = leerConfig();
    const local = config.locales.find((l) => l.id === req.params.local);
    if (!local || !esFecha(req.params.fecha)) return res.status(404).json({ error: 'No existe' });
    const datos = req.body && req.body.datos;
    if (!datos || typeof datos !== 'object') return res.status(400).json({ error: 'Faltan datos' });
    datos.tipo = local.tipo;
    guardarCuenta(local, req.params.fecha, datos, config);
    if (Array.isArray(req.body.escaneos)) for (const id of req.body.escaneos) db.ejecutar('UPDATE escaneos SET aplicado = 1 WHERE id = ?', [Number(id)]);
    // Se escribe al disco antes de responder: "guardado" significa que ya está en el archivo.
    if (!db.guardar()) return res.status(500).json({ error: 'No se pudo escribir en el disco: ' + ((db.ultimoError() || {}).message || 'error desconocido') });
    emitir('cuenta', { local: local.id, fecha: req.params.fecha }, true);
    res.json(cargarCuenta(local, req.params.fecha, config));
  };
  api.put('/cuenta/:local/:fecha', guardarCuentaRuta);
  api.post('/cuenta/:local/:fecha', guardarCuentaRuta); // navigator.sendBeacon al cerrar la ventana
  api.delete('/cuenta/:local/:fecha', (req, res) => {
    db.ejecutar('DELETE FROM cuentas WHERE local = ? AND fecha = ?', [req.params.local, req.params.fecha]);
    emitir('cuenta', { local: req.params.local, fecha: req.params.fecha }, true);
    res.json({ ok: true });
  });

  api.get('/meses', (req, res) => {
    res.json(db.todos("SELECT substr(fecha, 1, 7) AS mes, COUNT(DISTINCT fecha) AS dias, COUNT(*) AS cuentas FROM cuentas GROUP BY mes ORDER BY mes DESC"));
  });
  api.get('/calendario/:mes', (req, res) => {
    const mes = req.params.mes;
    const cuentas = db.todos('SELECT local, fecha, pendientes FROM cuentas WHERE substr(fecha, 1, 7) = ?', [mes]);
    const notas = db.todos('SELECT fecha, COUNT(*) AS n, SUM(CASE WHEN hecho = 0 THEN 1 ELSE 0 END) AS abiertas FROM notas WHERE substr(fecha, 1, 7) = ? GROUP BY fecha', [mes]);
    res.json({ cuentas: cuentas.map((c) => ({ local: c.local, fecha: c.fecha, pendientes: json(c.pendientes, []) })), notas });
  });
  api.get('/analisis', (req, res) => {
    const { desde, hasta } = req.query;
    if (!esFecha(desde) || !esFecha(hasta)) return res.status(400).json({ error: 'Rango inválido' });
    const config = leerConfig();
    // Pollos que quedaron en cada local al cierre anterior al período (para contar los vendidos).
    const pollosPrevios = {};
    for (const l of config.locales) {
      const prev = db.uno('SELECT datos FROM cuentas WHERE local = ? AND fecha < ? ORDER BY fecha DESC LIMIT 1', [l.id, desde]);
      if (prev) pollosPrevios[l.id] = Calculos.inventarioPollos(Plantillas.normalizarCuenta(json(prev.datos), config, l));
    }
    const a = Calculos.analizar(cuentasDelPeriodo(desde, hasta, config), config, { pollosPrevios });
    // La ganancia NETA (con gastos fijos) es mensual: en la vista semanal se muestra la ganancia bruta, sin gastos.
    const mensual = req.query.modo !== 'semana';
    // Mes sin terminar: se restan los gastos fijos proporcionales a los días registrados de cada local
    // (con 1 día registrado no tiene sentido restar el arriendo de todo el mes). Con el mes completo, el total.
    const diasMes = diasDelMes(desde.slice(0, 7));
    const gastos = gastosDelPeriodo(desde, hasta, config).map((g) => {
      if (!mensual) return { ...g, total: 0, items: [], vacio: false, estimado: false };
      const dias = a.porDia.filter((d) => (g.locales || []).some((id) => id in d.porLocal)).length;
      const parte = Math.min(1, dias / diasMes);
      return { ...g, totalMes: g.total, dias, diasMes, total: Math.round(g.total * parte), items: g.items.map((it) => ({ ...it, valor: Math.round((it.valor || 0) * parte) })) };
    });
    const mesIncompleto = mensual && gastos.some((g) => g.dias < diasMes);
    res.json({ desde, hasta, mensual, diasMes, mesIncompleto, gastosMes: gastos.reduce((t, g) => t + (g.totalMes || 0), 0), ...Calculos.conGastos(a, gastos) });
  });

  // gastos fijos mensuales por unidad (Principal, Mercado, Grupo 2)
  api.get('/gastos/:mes', (req, res) => {
    if (!/^\d{4}-\d{2}$/.test(req.params.mes)) return res.status(400).json({ error: 'Mes inválido' });
    const config = leerConfig();
    res.json({ mes: req.params.mes, conceptos: config.conceptosGasto, unidades: (config.unidadesGasto || []).map((u) => ({ ...u, ...gastosDe(req.params.mes, u.id, config) })) });
  });
  api.put('/gastos/:mes/:unidad', (req, res) => {
    const config = leerConfig();
    if (!/^\d{4}-\d{2}$/.test(req.params.mes) || !(config.unidadesGasto || []).some((u) => u.id === req.params.unidad)) return res.status(400).json({ error: 'Mes o local inválido' });
    const items = (Array.isArray(req.body && req.body.items) ? req.body.items : [])
      .map((x) => ({ concepto: String(x.concepto || '').trim(), valor: typeof x.valor === 'number' && isFinite(x.valor) ? x.valor : null }))
      .filter((x) => x.concepto);
    if (items.some((x) => x.valor !== null && x.valor < 0)) return res.status(400).json({ error: 'Los gastos no pueden ser negativos.' });
    db.ejecutar(`INSERT INTO gastos (mes, unidad, items, actualizado) VALUES (?, ?, ?, ?)
      ON CONFLICT(mes, unidad) DO UPDATE SET items = excluded.items, actualizado = excluded.actualizado`, [req.params.mes, req.params.unidad, JSON.stringify(items), ahora()]);
    programarRespaldo();
    if (!db.guardar()) return res.status(500).json({ error: 'No se pudieron escribir los gastos en el disco.' });
    res.json({ ok: true });
  });

  // notas por día
  api.get('/notas', (req, res) => {
    const { desde, hasta } = req.query;
    if (esFecha(desde) && esFecha(hasta)) return res.json(db.todos('SELECT * FROM notas WHERE fecha >= ? AND fecha <= ? ORDER BY fecha DESC, id DESC', [desde, hasta]));
    res.json(db.todos('SELECT * FROM notas ORDER BY fecha DESC, id DESC LIMIT 200'));
  });
  api.post('/notas', (req, res) => {
    const { fecha, local, texto } = req.body || {};
    if (!esFecha(fecha) || !String(texto || '').trim()) return res.status(400).json({ error: 'Escribe la nota.' });
    const id = db.ejecutar('INSERT INTO notas (fecha, local, texto, creado) VALUES (?, ?, ?, ?)', [fecha, local || null, String(texto).trim(), ahora()]);
    emitir('notas', { fecha }, true);
    res.json(db.uno('SELECT * FROM notas WHERE id = ?', [id]));
  });
  api.put('/notas/:id', (req, res) => {
    const n = db.uno('SELECT * FROM notas WHERE id = ?', [Number(req.params.id)]);
    if (!n) return res.status(404).json({ error: 'No existe' });
    const texto = req.body.texto !== undefined ? String(req.body.texto).trim() : n.texto;
    const hecho = req.body.hecho !== undefined ? (req.body.hecho ? 1 : 0) : n.hecho;
    db.ejecutar('UPDATE notas SET texto = ?, hecho = ? WHERE id = ?', [texto, hecho, n.id]);
    emitir('notas', { fecha: n.fecha }, true);
    res.json(db.uno('SELECT * FROM notas WHERE id = ?', [n.id]));
  });
  api.delete('/notas/:id', (req, res) => {
    const n = db.uno('SELECT * FROM notas WHERE id = ?', [Number(req.params.id)]);
    db.ejecutar('DELETE FROM notas WHERE id = ?', [Number(req.params.id)]);
    if (n) emitir('notas', { fecha: n.fecha }, true);
    res.json({ ok: true });
  });

  // escaneos
  api.get('/escaneos', (req, res) => {
    const filas = db.todos('SELECT id FROM escaneos ORDER BY id DESC LIMIT 60');
    res.json(filas.map((f) => { const e = filaEscaneo(f.id); return { ...e, resultado: undefined, tieneResultado: !!e.resultado }; }));
  });
  api.get('/escaneos/:id', (req, res) => {
    const e = filaEscaneo(Number(req.params.id));
    if (!e) return res.status(404).json({ error: 'No existe' });
    res.json(e);
  });
  api.get('/escaneos/:id/imagen', (req, res) => {
    const f = db.uno('SELECT archivo FROM escaneos WHERE id = ?', [Number(req.params.id)]);
    if (!f) return res.status(404).end();
    res.sendFile(path.join(DIR_ESCANEOS, f.archivo));
  });
  api.put('/escaneos/:id', (req, res) => {
    const e = filaEscaneo(Number(req.params.id));
    if (!e) return res.status(404).json({ error: 'No existe' });
    const local = req.body.local !== undefined ? req.body.local : e.local;
    const fecha = esFecha(req.body.fecha) ? req.body.fecha : e.fecha;
    const aplicado = req.body.aplicado !== undefined ? (req.body.aplicado ? 1 : 0) : (e.aplicado ? 1 : 0);
    db.ejecutar('UPDATE escaneos SET local = ?, fecha = ?, aplicado = ? WHERE id = ?', [local, fecha, aplicado, e.id]);
    avisarEscaneo(e.id);
    res.json(filaEscaneo(e.id));
  });
  api.post('/escaneos/:id/reintentar', (req, res) => {
    db.ejecutar("UPDATE escaneos SET estado = 'pendiente', error = NULL WHERE id = ?", [Number(req.params.id)]);
    avisarEscaneo(Number(req.params.id));
    setImmediate(procesarCola);
    res.json({ ok: true });
  });
  api.delete('/escaneos/:id', (req, res) => {
    const f = db.uno('SELECT archivo FROM escaneos WHERE id = ?', [Number(req.params.id)]);
    if (f) { try { fs.unlinkSync(path.join(DIR_ESCANEOS, f.archivo)); } catch { /* ya no está */ } }
    db.ejecutar('DELETE FROM escaneos WHERE id = ?', [Number(req.params.id)]);
    emitir('escaneo', { id: Number(req.params.id), borrado: true });
    res.json({ ok: true });
  });
  // Subir una foto desde el PC (ej. foto enviada por WhatsApp).
  api.post('/escaneos', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '20mb' }), (req, res) => {
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'No llegó la foto.' });
    const archivo = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(DIR_ESCANEOS, archivo), req.body);
    const fecha = esFecha(req.get('x-fecha')) ? req.get('x-fecha') : fechaLocal();
    const lid = req.get('x-local') || '';
    const id = db.ejecutar("INSERT INTO escaneos (local, fecha, archivo, estado, creado) VALUES (?, ?, ?, 'pendiente', ?)", [leerConfig().locales.some((l) => l.id === lid) ? lid : null, fecha, archivo, ahora()]);
    avisarEscaneo(id);
    setImmediate(procesarCola);
    res.json({ id });
  });

  api.post('/respaldo', (req, res) => res.json(respaldar()));
  api.get('/registro', (req, res) => {
    const archivo = path.join(DATOS, 'registro.log');
    const lineas = fs.existsSync(archivo) ? fs.readFileSync(archivo, 'utf8').trim().split('\n').filter(Boolean).slice(-60).reverse() : [];
    res.json({ archivo, lineas });
  });

  app.use('/api', api);
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    console.error(err);
    registrar(`${req.method} ${req.path} → ${err.status || 500}: ${err.message}`);
    res.status(err.status || 500).json({ error: err.type === 'entity.too.large' ? 'La foto es demasiado grande.' : 'Error interno: ' + err.message });
  });

  const servidor = http.createServer(app);
  wss = new WebSocketServer({ server: servidor, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    ws.esPC = esLocal(req);
    if (!ws.esPC && !tokenValido(url.searchParams.get('t'))) return ws.close(4001, 'token');
    ws.send(JSON.stringify({ tipo: 'hola', datos: { cola: estadoCola() } }));
  });

  // La IP puede cambiar (WiFi, zona WiFi del celular, USB): se revisa y se avisa al PC.
  let ipsAntes = JSON.stringify(red.ipsLocales());
  setInterval(async () => {
    const ips = JSON.stringify(red.ipsLocales());
    if (ips !== ipsAntes) { ipsAntes = ips; emitir('conexion', await red.infoConexion(puerto, token, ipElegida), true); }
  }, 5000).unref();

  await new Promise((ok, mal) => { servidor.once('error', mal); servidor.listen(puerto, '0.0.0.0', ok); });
  respaldar();
  setInterval(() => { if (!ultimoRespaldo || ultimoRespaldo.fecha.slice(0, 10) !== new Date().toISOString().slice(0, 10)) respaldar(); }, 60 * 60 * 1000).unref();
  db.ejecutar("UPDATE escaneos SET estado = 'pendiente' WHERE estado = 'leyendo'");
  setImmediate(procesarCola);

  const info = await red.infoConexion(puerto, token, null);
  console.log(`Punto Fresco listo en http://localhost:${puerto}  ·  celular: ${info.url}`);
  return {
    servidor, puerto,
    cerrar: () => new Promise((ok) => {
      if (temporizadorRespaldo) { clearTimeout(temporizadorRespaldo); temporizadorRespaldo = null; try { respaldar(); } catch { /* sin respaldo */ } }
      for (const c of wss.clients) c.terminate();
      wss.close();
      servidor.close(() => { db.guardar(); ok(); });
      if (servidor.closeAllConnections) servidor.closeAllConnections();
    }),
  };
}

module.exports = { iniciar };
if (require.main === module) iniciar().catch((e) => { console.error(e); process.exit(1); });
