// Base de datos SQLite (un solo archivo) usando sql.js (sin compilación nativa).
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

let SQL = null;
let db = null;
let archivo = null;

async function abrir(rutaArchivo) {
  archivo = rutaArchivo;
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  SQL = SQL || (await initSqlJs({ locateFile: (f) => require.resolve('sql.js/dist/' + f) }));
  db = fs.existsSync(archivo) ? new SQL.Database(fs.readFileSync(archivo)) : new SQL.Database();
  db.run(`
    CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cuentas (
      local TEXT NOT NULL, fecha TEXT NOT NULL, datos TEXT NOT NULL, resumen TEXT,
      pendientes TEXT, actualizado TEXT NOT NULL, PRIMARY KEY (local, fecha));
    CREATE INDEX IF NOT EXISTS idx_cuentas_fecha ON cuentas(fecha);
    CREATE TABLE IF NOT EXISTS notas (
      id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, local TEXT, texto TEXT NOT NULL,
      hecho INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_notas_fecha ON notas(fecha);
    CREATE TABLE IF NOT EXISTS gastos (
      mes TEXT NOT NULL, unidad TEXT NOT NULL, items TEXT NOT NULL, actualizado TEXT NOT NULL,
      PRIMARY KEY (mes, unidad));
    CREATE TABLE IF NOT EXISTS escaneos (
      id INTEGER PRIMARY KEY AUTOINCREMENT, local TEXT, fecha TEXT NOT NULL, archivo TEXT NOT NULL,
      estado TEXT NOT NULL, resultado TEXT, error TEXT, intentos INTEGER NOT NULL DEFAULT 0,
      uso TEXT, aplicado INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL, procesado TEXT);
  `);
  guardar();
}

let pendienteGuardar = null;
let ultimoError = null;
const esperar = (ms) => { const fin = Date.now() + ms; while (Date.now() < fin) { /* espera corta y sincrónica */ } };
/**
 * Escribe la base al disco de forma segura: primero a un archivo temporal y luego lo reemplaza.
 * En Windows el antivirus, el indexador o el respaldo pueden tener el archivo abierto un instante:
 * se reintenta y, si sigue ocupado, se escribe directo. Nunca tumba el servidor.
 */
function guardar() {
  const datos = Buffer.from(db.export());
  const tmp = archivo + '.tmp';
  for (let intento = 1; intento <= 5; intento++) {
    try {
      fs.writeFileSync(tmp, datos);
      fs.renameSync(tmp, archivo);
      ultimoError = null;
      return true;
    } catch (e) {
      ultimoError = e;
      esperar(60 * intento);
    }
  }
  try {
    fs.writeFileSync(archivo, datos);
    ultimoError = null;
    return true;
  } catch (e) {
    ultimoError = e;
    console.error('No se pudo guardar la base de datos:', e.message);
    return false;
  }
}
// Agrupa varias escrituras seguidas en un solo guardado.
function guardarPronto() {
  if (pendienteGuardar) return;
  pendienteGuardar = setImmediate(() => { pendienteGuardar = null; guardar(); });
}

function todos(sql, params = []) {
  const st = db.prepare(sql);
  st.bind(params);
  const filas = [];
  while (st.step()) filas.push(st.getAsObject());
  st.free();
  return filas;
}
const uno = (sql, params) => todos(sql, params)[0] || null;
function ejecutar(sql, params = []) {
  db.run(sql, params);
  const id = uno('SELECT last_insert_rowid() AS id').id;
  guardarPronto();
  return id;
}

module.exports = { abrir, todos, uno, ejecutar, guardar, ruta: () => archivo, ultimoError: () => ultimoError };
