// Lectura de la foto con Claude (visión). Claude SOLO extrae datos crudos; los cálculos los hace el código.
const fs = require('fs');
const Anthropic = require('@anthropic-ai/sdk');

const MODELO = process.env.PF_MODELO || 'claude-sonnet-5-5';

// Prompt de sistema FIJO (no incluir fechas ni datos variables aquí: así se aprovecha el prompt caching).
const SISTEMA = `Eres un lector de hojas de cuentas escritas a mano de "Punto Fresco", una cadena de locales que vende pollo, piezas de pollo y pescado en Colombia.
Tu única tarea es TRANSCRIBIR los datos que aparecen en la foto al JSON pedido. No calcules, no sumes, no corrijas ni completes datos que no estén escritos.

Cómo son las hojas:
- "Pollos entregados al local": filas de precio (20.000 a 35.000 COP) con la cantidad de pollos enteros recibidos a ese precio. A veces se anota un precio promedio y una cantidad total ("promedio").
- "Adicionales" o lo "traído hoy": piezas y productos (para partir, menudencias, pechugas, alas, trucha, bagre, tilapia, cachama, cabezas...) con cantidad y a veces precio.
- "Sobró ayer": valor en pesos de lo que quedó del día anterior.
- "Sobra pollos enteros": pollos enteros que quedaron, por precio; o una cantidad con promedio.
- "Sobra partido": piezas que quedaron (medios pernil de 9 o 10, cuartos, medios a lo largo, pechugas, alas, menudencias, bandejas, pescados...).
- "Pollos partidos hoy": cantidad de pollos que se partieron (los partidos a lo largo cuentan 0,5; ej. 3,5).
- "Lleva" / "llevado al local principal": valor en pesos de partido o enteros que este local manda a otro local.
- "Efectivo llevado a otros locales": pollos u otros que salieron sin venderse.
- "Dinero sacado de caja" o ventas que no están en caja: Nequi, fiados, otros (concepto y valor).
- "Dinero adicional": abonos de fiados, adelantos y otros ingresos que no son ventas del día.
- "Arqueo": cantidad de billetes por denominación (100.000, 50.000, 20.000, 10.000, 5.000, 2.000) y de monedas (1.000, 500, 200, 100), o un total de efectivo contado.
- "Ventas después de contar": valores vendidos después del arqueo.
- Compras o costos (ej. compra de pescado).

Reglas:
- Números: escribe valores en pesos como número entero sin puntos (ej. "22.000" o "22 mil" -> 22000; "22" junto a un precio de pollo suele significar 22000). Cantidades pueden tener decimales (11,5 -> 11.5).
- Si un dato no aparece en la hoja, usa null o una lista vacía. Nunca inventes.
- confianza: "alta" si se lee claramente, "media" si hay alguna duda, "baja" si es casi ilegible o es una interpretación.
- Si la hoja trae totales escritos a mano (venta total, debe haber, hay en efectivo, falta o sobra, total traído, total sobra), cópialos en totales_escritos tal como están, para compararlos después.
- En nombres de productos usa el nombre más parecido de la lista de productos conocidos que se te da, si corresponde.
- observaciones: texto breve con cualquier cosa importante (tachones, notas al margen, datos dudosos). Vacío si no hay nada.`;

const conf = { type: 'string', enum: ['alta', 'media', 'baja'] };
const obj = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
const nulo = (s) => ({ anyOf: [s, { type: 'null' }] });
const celda = obj({ valor: { type: 'number' }, confianza: conf });
const filaPrecio = obj({ precio: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf });
const filaProd = obj({ nombre: { type: 'string' }, precio: nulo({ type: 'number' }), cantidad: { type: 'number' }, confianza: conf });
const concepto = obj({ concepto: { type: 'string' }, valor: { type: 'number' }, confianza: conf });
const denom = obj({ denominacion: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf });
const lista = (s) => ({ type: 'array', items: s });

const ESQUEMA = obj({
  local_escrito: nulo({ type: 'string' }),
  fecha_escrita: nulo({ type: 'string' }),
  pollos_entregados: lista(filaPrecio),
  pollos_promedio: nulo(obj({ precio: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf })),
  adicionales: lista(filaProd),
  sobro_ayer: nulo(celda),
  recibido_otro_local: nulo(celda),
  sobra_enteros: lista(filaPrecio),
  sobra_enteros_promedio_cantidad: nulo(celda),
  sobra_partido: lista(filaProd),
  pollos_partidos: nulo(celda),
  llevado_otros: nulo(celda),
  lleva_partido: nulo(celda),
  lleva_enteros: nulo(celda),
  fuera_caja: lista(concepto),
  dinero_adicional: lista(concepto),
  billetes: lista(denom),
  monedas: lista(denom),
  efectivo_contado: nulo(celda),
  ventas_despues: lista(celda),
  costos: lista(concepto),
  totales_escritos: lista(obj({ concepto: { type: 'string', enum: ['venta_total', 'debe_haber', 'hay_efectivo', 'falta_sobra', 'total_traido', 'total_sobra', 'otro'] }, valor: { type: 'number' }, confianza: conf })),
  observaciones: { type: 'string' },
});

let cliente = null;
function obtenerCliente() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!cliente || cliente._clave !== process.env.ANTHROPIC_API_KEY) {
    cliente = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120000 });
    cliente._clave = process.env.ANTHROPIC_API_KEY;
  }
  return cliente;
}

function contextoLocal(local, precios) {
  const nombres = (xs) => (xs || []).map((x) => `${x.nombre} (${x.precio})`).join(', ');
  return [
    `Local de esta hoja: ${local ? local.nombre : 'desconocido (indícalo en local_escrito si aparece)'}.`,
    precios ? `Precios de pollo entero habituales: ${(precios.pollos || []).join(', ')}.` : '',
    precios ? `Productos conocidos que llegan: ${nombres(precios.adicionales)}.` : '',
    precios ? `Piezas conocidas de sobra partido: ${nombres(precios.partido)}.` : '',
    'Transcribe la hoja de la foto al JSON.',
  ].filter(Boolean).join('\n');
}

/**
 * Extrae los datos de una foto.
 * @returns {Promise<{datos: object, uso: object, modelo: string}>}
 */
async function leerHoja(rutaImagen, local, precios) {
  // Modo de prueba: devuelve una lectura fija sin llamar a la API (PF_SIMULAR_IA=ruta/a/lectura.json).
  if (process.env.PF_SIMULAR_IA) {
    await new Promise((ok) => setTimeout(ok, 1500));
    return { datos: JSON.parse(fs.readFileSync(process.env.PF_SIMULAR_IA, 'utf8')), uso: { simulado: true }, modelo: 'simulado' };
  }
  const client = obtenerCliente();
  if (!client) { const e = new Error('Falta la clave de la API de Claude (ANTHROPIC_API_KEY en el archivo .env).'); e.codigo = 'sin_clave'; throw e; }
  const imagen = fs.readFileSync(rutaImagen).toString('base64');
  const params = {
    model: MODELO,
    max_tokens: 16000,
    system: [{ type: 'text', text: SISTEMA, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imagen } },
        { type: 'text', text: contextoLocal(local, precios) },
      ],
    }],
    output_config: { format: { type: 'json_schema', schema: ESQUEMA } },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  };

  const resp = await client.beta.messages.create(params);
  if (resp.stop_reason === 'refusal') throw new Error('Claude no pudo procesar esta imagen.');
  if (resp.stop_reason === 'max_tokens') throw new Error('La respuesta quedó incompleta (límite de tokens).');
  const texto = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let datos;
  try { datos = JSON.parse(texto); } catch { throw new Error('La respuesta de Claude no es un JSON válido.'); }
  return { datos, uso: resp.usage, modelo: resp.model };
}

/** Cuenta los tokens de una foto de prueba (para medir el costo real). */
async function contarTokens(rutaImagen, local, precios) {
  const client = obtenerCliente();
  if (!client) throw new Error('Falta ANTHROPIC_API_KEY');
  const imagen = fs.readFileSync(rutaImagen).toString('base64');
  const r = await client.messages.countTokens({
    model: MODELO,
    system: [{ type: 'text', text: SISTEMA }],
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imagen } },
      { type: 'text', text: contextoLocal(local, precios) },
    ] }],
    output_config: { format: { type: 'json_schema', schema: ESQUEMA } },
  });
  return r.input_tokens;
}

const esErrorDeConexion = (e) => e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.RateLimitError || (e && e.status === 529);

module.exports = { leerHoja, contarTokens, esErrorDeConexion, hayClave: () => !!process.env.ANTHROPIC_API_KEY || !!process.env.PF_SIMULAR_IA, MODELO, ESQUEMA };
