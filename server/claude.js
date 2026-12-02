// Lectura de la foto con Claude (visión). Claude SOLO extrae datos crudos; los cálculos los hace el código.
const fs = require('fs');
const Anthropic = require('@anthropic-ai/sdk');
const imagen = require('./imagen');

const MODELO = process.env.PF_MODELO || 'claude-sonnet-5-5';

// Prompt de sistema FIJO (no incluir fechas ni datos variables aquí: así se aprovecha el prompt caching).
const SISTEMA = `Eres un lector de hojas de cuentas escritas a mano de "Punto Fresco", una cadena de locales que vende pollo, piezas de pollo y pescado en Colombia, y que tiene una pequeña tienda ("mecato").
Tu única tarea es TRANSCRIBIR los datos de la foto al JSON pedido. No calcules, no sumes, no corrijas ni completes datos que no estén escritos.

Las hojas son talonarios o papeles sueltos ("cuenta de cobro", "remisión", hojas en blanco). Ignora el texto impreso del formulario (CLIENTE, DIRECCIÓN, VR. UNITARIO, TOTAL $, FABRIFOLDER, etc.): solo cuenta lo escrito a mano. Una misma cuenta puede venir en varias fotos; transcribe solo lo que se ve en esta.

Cómo escriben:
- "p" o "pollo" = pollo entero. "4p25" o "4 pollo 25$" = 4 pollos de 25.000. Un número de 2 cifras junto a un pollo es el precio en miles ("23" o "23$" -> 23000). "$" después de un número suele significar "mil".
- Listas de pollos al inicio de la hoja = pollos entregados al local. Si hay varias listas o la misma fila repetida, transcribe CADA fila tal como está (no las sumes).
- "Sobra", "sobró" = lo que quedó al final del día: pollos enteros (con su precio) y piezas o partido.
- Piezas comunes: para partir, medios pernil de 9 o de 10 (también escriben "piernas" o "medios de pernil"), cuartos, medios a lo largo, pechugas de 11 o de 12 (si solo dice "pechugas", es la de 12), alas, menudencias, bandejas, trucha, bagre, tilapia, cachama, cabezas de pescado.
- "Corte", "cortes" o "partidos" = pollos que se partieron hoy (ej. "Corte 5 de 23" -> 5). Si dice "corte a lo largo" o "a lo largo", va aparte en pollos_partidos_a_lo_largo (cuenta de pollos, sin multiplicar).
- "Debe <nombre> <valor>" o "fiado" = venta fiada: va en fuera_caja con concepto "Fiado <nombre>".
- "Nequi", "paga a Nequi" = pago por Nequi: va en fuera_caja con concepto "Nequi".
- "Paga <valor> de ayer", "abono", "paga lo que debía" = dinero adicional (pago de un fiado): va en dinero_adicional con concepto "Pago de fiado <nombre si aparece>".
- "Base", "Base C", "Base IN", "base completa" = dinero que se deja en caja. IGNÓRALO por completo.
- Una sección "VENTA" con productos (ej. "VENTA. 5 pechugas, 1 pollo 23") es lo que la persona anotó como vendido: NO es entrega ni sobra. Va solo en ventas_anotadas (se compara al final).
- Hoja del mecato (tienda): lista de productos vendidos con su valor; a veces con una cantidad delante (ej. "5 Tumix 1500" -> cantidad 5, valor 1500). El valor escrito es el TOTAL de la línea. Va en ventas_tienda.
- Lo tachado o rayado NO cuenta. Si algo se sobrescribió, usa el valor final y baja la confianza.

Reglas:
- Números: valores en pesos como número entero sin puntos ("67.000" -> 67000; "2.800" -> 2800). Cantidades pueden tener decimales (11,5 -> 11.5).
- Nunca escribas valores negativos. Una deuda o un préstamo se escribe con su valor positivo y el concepto lo indica.
- Si un dato no aparece: lista vacía (también en los campos de un solo dato, como sobro_ayer o pollos_partidos, que son listas de 0 o 1 elementos), texto vacío "" o el número 0 cuando un precio, cantidad o valor no está escrito. Nunca inventes.
- confianza: "alta" si se lee claramente, "media" si hay alguna duda, "baja" si es casi ilegible o es una interpretación tuya.
- Si la hoja trae totales escritos (venta total, debe haber, hay en efectivo, falta o sobra, total traído, total sobra), cópialos en totales_escritos.
- Para nombres de productos usa el nombre más parecido de la lista de productos conocidos que se te da, si corresponde.
- observaciones: texto breve con lo importante que no cabe en otro campo (notas al margen, tachones, datos dudosos). Vacío si no hay nada.`;

// Esquema SIN tipos unión (anyOf / null): la API limita los parámetros con unión a 16 y su costo de compilación crece mucho.
// Por eso: un dato que puede faltar va en una lista de 0 o 1 elementos; un texto ausente es ""; un número no escrito es 0.
// (shared/escaneo.js normaliza esto antes de llenar las casillas.)
const conf = { type: 'string', enum: ['alta', 'media', 'baja'] };
const obj = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
const lista = (s) => ({ type: 'array', items: s });
const celda = obj({ valor: { type: 'number' }, confianza: conf });
const unaCelda = lista(celda); // 0 o 1 elementos
const filaPrecio = obj({ precio: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf });
const filaProd = obj({ nombre: { type: 'string' }, precio: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf });
const concepto = obj({ concepto: { type: 'string' }, valor: { type: 'number' }, confianza: conf });
const denom = obj({ denominacion: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf });

const ESQUEMA = obj({
  local_escrito: { type: 'string' },
  fecha_escrita: { type: 'string' },
  pollos_entregados: lista(filaPrecio),
  pollos_promedio: lista(obj({ precio: { type: 'number' }, cantidad: { type: 'number' }, confianza: conf })),
  adicionales: lista(filaProd),
  sobro_ayer: unaCelda,
  recibido_otro_local: unaCelda,
  sobra_enteros: lista(filaPrecio),
  sobra_enteros_promedio_cantidad: unaCelda,
  sobra_partido: lista(filaProd),
  pollos_partidos: unaCelda,
  pollos_partidos_a_lo_largo: unaCelda,
  llevado_otros: unaCelda,
  envios: lista(obj({
    destino_escrito: { type: 'string' },
    pollos: lista(filaPrecio),
    piezas: lista(filaProd),
    partido_valor: { type: 'number' },
    valor: { type: 'number' },
    confianza: conf,
  })),
  ventas_anotadas: lista(obj({ producto: { type: 'string' }, cantidad: { type: 'number' }, precio: { type: 'number' }, confianza: conf })),
  fuera_caja: lista(concepto),
  dinero_adicional: lista(concepto),
  billetes: lista(denom),
  monedas: lista(denom),
  efectivo_contado: unaCelda,
  ventas_despues: lista(celda),
  costos: lista(concepto),
  ventas_tienda: lista(obj({ producto: { type: 'string' }, cantidad: { type: 'number' }, valor: { type: 'number' }, confianza: conf })),
  totales_escritos: lista(obj({ concepto: { type: 'string', enum: ['venta_total', 'debe_haber', 'hay_efectivo', 'falta_sobra', 'total_traido', 'total_sobra', 'otro'] }, valor: { type: 'number' }, confianza: conf })),
  observaciones: { type: 'string' },
});

// Sin "salida estructurada" de la API: con tantas secciones su gramática compilada supera el límite
// ("compiled grammar is too large"). El formato va descrito en el prompt y el código revisa la respuesta.
function plantillaDe(e) {
  if (e.type === 'object') return Object.fromEntries(Object.entries(e.properties).map(([k, v]) => [k, plantillaDe(v)]));
  if (e.type === 'array') return [plantillaDe(e.items)];
  if (e.type === 'string') return e.enum ? e.enum.join('|') : 'texto';
  return 0;
}
const FORMATO = `

FORMATO DE RESPUESTA (obligatorio):
- Responde ÚNICAMENTE con un objeto JSON válido: sin texto antes ni después y sin bloques de código.
- Usa exactamente estas claves (todas). En cada lista, un elemento por dato escrito en la hoja; lista vacía [] si no hay ninguno.
- Los valores de este ejemplo solo indican el tipo: 0 = número, "texto" = texto, "alta|media|baja" = uno de esos valores.
${JSON.stringify(plantillaDe(ESQUEMA))}`;
const SISTEMA_COMPLETO = SISTEMA + FORMATO;

/** Saca el objeto JSON de la respuesta (tolera bloques de código o texto alrededor). */
function extraerJSON(texto) {
  const t = String(texto || '').replace(/```(?:json)?/gi, '');
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) throw new Error('sin JSON');
  const datos = JSON.parse(t.slice(i, j + 1));
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw new Error('JSON sin objeto');
  return datos;
}

let cliente = null;
function obtenerCliente() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!cliente || cliente._clave !== process.env.ANTHROPIC_API_KEY) {
    cliente = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120000 });
    cliente._clave = process.env.ANTHROPIC_API_KEY;
  }
  return cliente;
}

const TIPOS = {
  principal: 'local principal de pollo (recibe pollo de otros locales)',
  satelite: 'local de pollo (envía partido y a veces pollos enteros a otros locales)',
  tienda: 'tienda / mecato: la hoja es una lista de productos vendidos con su valor',
  arqueo: 'solo conteo de caja',
};
function contextoLocal(local, precios) {
  const nombres = (xs) => (xs || []).map((x) => `${x.nombre} (${x.precio})${(x.alias || []).length ? ` [también: ${x.alias.join(', ')}]` : ''}`).join(', ');
  const conPollo = local && (local.tipo === 'principal' || local.tipo === 'satelite');
  return [
    `Local de esta hoja: ${local ? `${local.nombre} — ${TIPOS[local.tipo] || local.tipo}` : 'desconocido (indícalo en local_escrito si aparece)'}.`,
    local && (local.destinos || []).length ? `Este local envía a: ${local.destinos.join(', ')}.` : '',
    precios && conPollo ? `Precios de pollo entero habituales: ${(precios.pollos || []).join(', ')}.` : '',
    precios && conPollo ? `Productos conocidos que llegan: ${nombres(precios.adicionales)}.` : '',
    precios && conPollo ? `Piezas conocidas de sobra partido: ${nombres(precios.partido)}.` : '',
    'Transcribe la hoja de la foto al JSON.',
  ].filter(Boolean).join('\n');
}

/**
 * Extrae los datos de una foto.
 * @returns {Promise<{datos: object, uso: object, modelo: string}>}
 */
async function leerHoja(rutaImagen, local, precios, opciones) {
  // Modo de prueba: devuelve una lectura fija sin llamar a la API (PF_SIMULAR_IA=ruta/a/lectura.json).
  // Si es una carpeta, se usan sus .json en orden, uno por foto.
  if (process.env.PF_SIMULAR_IA) {
    await new Promise((ok) => setTimeout(ok, 1500));
    let ruta = process.env.PF_SIMULAR_IA;
    if (fs.statSync(ruta).isDirectory()) {
      const archivos = fs.readdirSync(ruta).filter((f) => f.endsWith('.json')).sort();
      leerHoja.n = (leerHoja.n || 0) + 1;
      ruta = require('path').join(ruta, archivos[(leerHoja.n - 1) % archivos.length]);
    }
    return { datos: JSON.parse(fs.readFileSync(ruta, 'utf8')), uso: { simulado: true }, modelo: 'simulado' };
  }
  const client = (opciones && opciones.cliente) || obtenerCliente(); // opciones.cliente: solo para pruebas
  if (!client) { const e = new Error('Falta la clave de la API de Claude (ANTHROPIC_API_KEY en el archivo .env).'); e.codigo = 'sin_clave'; throw e; }
  const original = fs.readFileSync(rutaImagen);
  const modo = (opciones && opciones.modo) || 'economico';
  const contexto = contextoLocal(local, precios);

  // Lectura en dos pasos para ahorrar tokens:
  // 1) versión liviana (foto más pequeña y la IA "piensa" poco) si la foto se ve nítida;
  // 2) si la lectura sale con dudas o los totales escritos no cuadran, se relee en calidad completa.
  if (modo === 'economico') {
    let nitida = true;
    try { nitida = imagen.nitidez(original) >= NITIDEZ_MINIMA; } catch { nitida = true; }
    if (nitida) {
      const liviana = imagen.reducir(original, LADO_ECONOMICO);
      const r1 = await llamar(client, liviana.buffer, contexto, 'low');
      const calidad = evaluarLectura(r1.datos);
      if (calidad.ok) return { ...r1, lectura: { pasos: ['economica'], motivo: null, lado: Math.max(liviana.ancho, liviana.alto) } };
      const r2 = await llamar(client, original, contexto, 'high');
      return { ...r2, uso: sumarUso(r1.uso, r2.uso), lectura: { pasos: ['economica', 'completa'], motivo: calidad.motivo } };
    }
    const r = await llamar(client, original, contexto, 'high');
    return { ...r, lectura: { pasos: ['completa'], motivo: 'La foto no se ve muy nítida: se leyó directo en calidad completa.' } };
  }
  const r = await llamar(client, original, contexto, 'high');
  return { ...r, lectura: { pasos: ['completa'], motivo: null } };
}

// Lado mayor de la versión liviana (aprox. 1.000 × 1.330 px ≈ 1.800 tokens de imagen, contra ~3.000 a 1.500 px).
const LADO_ECONOMICO = Number(process.env.PF_LADO_ECONOMICO || 1000);
const NITIDEZ_MINIMA = Number(process.env.PF_NITIDEZ_MINIMA || 60);
// Si más de este porcentaje de los datos leídos queda con confianza "baja", se relee en calidad completa.
const MAX_DUDOSOS = 0.12;

/** Parámetros exactos de la petición a la API (se verifican contra los tipos del SDK en las pruebas). */
function construirParams(buffer, contexto, esfuerzo) {
  return {
    model: MODELO,
    max_tokens: 16000,
    system: [{ type: 'text', text: SISTEMA_COMPLETO, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buffer.toString('base64') } },
        { type: 'text', text: contexto },
      ],
    }],
    output_config: { effort: esfuerzo },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  };
}

async function llamar(client, buffer, contexto, esfuerzo) {
  const params = construirParams(buffer, contexto, esfuerzo);
  let uso = null;
  // Si la respuesta no trae un JSON válido, se pide una vez más.
  for (let intento = 1; intento <= 2; intento++) {
    const resp = await client.beta.messages.create(params);
    uso = sumarUso(uso || {}, resp.usage || {});
    if (resp.stop_reason === 'refusal') throw new Error('Claude no pudo procesar esta imagen.');
    const texto = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    try {
      return { datos: extraerJSON(texto), uso, modelo: resp.model };
    } catch {
      if (intento === 2) throw new Error(resp.stop_reason === 'max_tokens' ? 'La respuesta quedó incompleta (límite de tokens).' : 'La respuesta de Claude no es un JSON válido.');
    }
  }
}

/** ¿La lectura liviana es suficiente? Pocas casillas dudosas y los totales escritos cuadran. */
function evaluarLectura(datos) {
  const confianzas = [];
  const recorrer = (x) => {
    if (Array.isArray(x)) return x.forEach(recorrer);
    if (x && typeof x === 'object') { if (typeof x.confianza === 'string') confianzas.push(x.confianza); Object.values(x).forEach(recorrer); }
  };
  recorrer(datos);
  if (!confianzas.length) return { ok: false, motivo: 'La lectura liviana no encontró datos: se releyó en calidad completa.' };
  const bajas = confianzas.filter((c) => c === 'baja').length;
  if (bajas / confianzas.length > MAX_DUDOSOS) return { ok: false, motivo: `${bajas} de ${confianzas.length} datos quedaron dudosos en la lectura liviana: se releyó en calidad completa.` };
  return { ok: true, motivo: null, bajas, total: confianzas.length };
}

function sumarUso(a = {}, b = {}) {
  const r = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (typeof (a[k] ?? b[k]) === 'number') r[k] = (a[k] || 0) + (b[k] || 0);
  return r;
}

/** Cuenta los tokens de una foto de prueba (para medir el costo real). */
async function contarTokens(rutaImagen, local, precios) {
  const client = obtenerCliente();
  if (!client) throw new Error('Falta ANTHROPIC_API_KEY');
  const imagen = fs.readFileSync(rutaImagen).toString('base64');
  const r = await client.messages.countTokens({
    model: MODELO,
    system: [{ type: 'text', text: SISTEMA_COMPLETO }],
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imagen } },
      { type: 'text', text: contextoLocal(local, precios) },
    ] }],
  });
  return r.input_tokens;
}

/** Verifica la clave y el modelo con el conteo de tokens (no consume saldo). */
async function probarClave() {
  const client = obtenerCliente();
  if (!client) throw new Error('No hay clave configurada.');
  const r = await client.messages.countTokens({ model: MODELO, system: SISTEMA_COMPLETO, messages: [{ role: 'user', content: 'Prueba de conexión' }] });
  return { ok: true, modelo: MODELO, tokensPrompt: r.input_tokens };
}

/** Traduce los errores de la API a un mensaje claro para el local. */
function mensajeError(e) {
  const texto = String((e && e.message) || e);
  if (e instanceof Anthropic.AuthenticationError || (e && e.status === 401)) return 'La clave de la API no es válida o fue borrada. Revísala en Configuración.';
  if (e instanceof Anthropic.PermissionDeniedError || (e && e.status === 403)) return 'La clave no tiene permiso para usar este modelo. Revisa la cuenta en platform.claude.com.';
  if (/credit balance|billing|saldo/i.test(texto)) return 'Se acabó el saldo de la API. Recarga en platform.claude.com → Billing y luego toca "Reintentar".';
  if (e instanceof Anthropic.NotFoundError || (e && e.status === 404)) return `El modelo "${MODELO}" no está disponible para esta cuenta.`;
  if (e && e.status === 413) return 'La foto es demasiado grande para la API.';
  // Errores de la API: mostrar solo el mensaje, sin el JSON completo.
  const interno = e && e.error && e.error.error && e.error.error.message;
  if (interno) return `La API de Claude rechazó la lectura (${e.status}): ${interno}`;
  return texto;
}

const esErrorDeConexion = (e) => e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.RateLimitError || (e && e.status === 529);

module.exports = { construirParams, contextoLocal, extraerJSON, SISTEMA_COMPLETO, evaluarLectura, sumarUso, leerHoja, contarTokens, probarClave, esErrorDeConexion, mensajeError, hayClave: () => !!process.env.ANTHROPIC_API_KEY || !!process.env.PF_SIMULAR_IA, MODELO, ESQUEMA };
