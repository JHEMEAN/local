# Proyecto: Sistema de cuentas para local (escaneo de hojas físicas)

## Contexto
Un local lleva sus cuentas en hojas de papel escritas a mano. Hoy les toman foto y se la pasan a una IA para leerlas.
Objetivo: app propia que reciba la foto desde el celular, la lea con la API de Claude, y haga los cálculos en el PC.
Volumen esperado: ~2 hojas por día (~60/mes).

## Decisiones tomadas
- **Uso 100% local**: sin hosting ni dominio. El PC del local es el servidor; el celular del usuario es el escáner.
- **Sin OCR externo**: Claude (visión) lee la foto directamente y devuelve JSON estructurado.
- **Modelo**: Claude Sonnet 5.5 directo para todo (con este volumen no vale la pena optimizar ni hacer híbrido con Haiku). Costo estimado < $1 USD/mes.
- **La IA NO hace aritmética**: Claude solo extrae datos crudos; sumas, totales y saldos los calcula el código.
- **Pantalla de revisión obligatoria** antes de guardar: el usuario confirma/corrige; resaltar campos de baja confianza.
- **Validación cruzada**: si la hoja trae un total escrito, comparar contra la suma calculada y alertar si no cuadra.

## Arquitectura
- **App de escritorio**: Electron que embebe un servidor Node + Express.
- **Base de datos**: SQLite (un solo archivo) vía sql.js (sin compilación nativa).
- **API key de Claude**: solo en el PC (archivo .env), nunca en el frontend.
- **Conexión celular ↔ PC**:
  - El PC muestra un **QR** con `http://<IP-local>:<puerto>/scan?t=<token>`.
  - La app **detecta su IP al arrancar y regenera el QR** (la IP puede cambiar).
  - El celular abre el modo escáner en el navegador, sin instalar nada.
  - **WebSockets** para que el escaneo aparezca en el PC en tiempo real.
- **Red**: debe funcionar con WiFi del local, zona WiFi del celular (datos compartidos) o anclaje USB. Sin cambios de código entre opciones.
- **Internet** solo se usa para la llamada a Claude.

## Captura de foto (celular)
- Sin HTTPS en red local → no hay `getUserMedia`. Usar `<input type="file" accept="image/*" capture="environment">` (cámara nativa).
- Tras capturar: **jscanify** (OpenCV.js) detecta los bordes de la hoja, corrige perspectiva y muestra el recorte para confirmar/ajustar.
- Antes de enviar: aviso de foto borrosa u oscura, reducir a ~1.200 px de lado mayor, JPEG ~80%, escala de grises opcional.
- (Alternativa descartada por ahora: HTTPS local con mkcert para marco guía en vivo — requiere instalar certificado en cada celular.)

## Robustez
- **Cola de pendientes**: si no hay internet, las fotos se guardan y se procesan al volver la conexión.
- **Respaldo automático** del archivo SQLite (USB o Drive).
- Los datos ya guardados se consultan sin internet.

## Optimización de llamadas a Claude
- Lectura en dos pasos (`config.lecturaIA = 'economico'`, por defecto): si la foto se ve nítida, primero se lee una versión liviana (lado mayor 1.000 px, effort "low"); si más del 12 % de los datos queda con confianza "baja", se relee la foto completa (1.500 px, effort "high"). Los tokens de ambas lecturas se suman en el escaneo. Modo "completo" = siempre calidad completa.
- Reducción de imagen y nitidez en JS puro (`server/imagen.js`, jpeg-js; sin compilación nativa).
- NO se usa la "salida estructurada" (output_config.format): con este esquema la API responde 400 "compiled grammar is too large" (error real en v0.10.4). El formato JSON va descrito en el prompt de sistema (generado desde `ESQUEMA`, cacheado), el código extrae el JSON (`extraerJSON`) y reintenta una vez si no es válido.
- El esquema JSON NO debe tener tipos unión (anyOf / null / type arrays): la API limita a 16 los parámetros con unión (error 400 real en v0.10.2 con 18). Datos opcionales = listas de 0 o 1 elementos, textos ausentes = "", números no escritos = 0; `Escaneo.normalizarLectura` lo pasa al formato interno. Hay una prueba que cuenta las uniones.
- Prompt de sistema + esquema JSON fijos (aptos para prompt caching).
- Salida en JSON compacto, sin explicaciones.
- Usar el endpoint de conteo de tokens para medir el costo real con fotos de prueba.

## Negocio: Punto Fresco (cadena de locales)
- Referencia de estructura: `ejemplo_cuentas.xlsx` (una hoja de Excel = un local).
- 2–3 fotos diarias de hojas físicas; a veces faltan datos → permitir guardar días incompletos y marcar casillas pendientes.
- **Grupos de locales** (3, en este orden en la barra):
  1. **Mercado**.
  2. **Terminal**: **Terminal Pollo** + **Terminal Mecato** (tienda; lista de ventas, temporal hasta la facturación electrónica).
  3. **Principal**: **Local Principal** (se llena a mano, normalmente sin foto).
- **Envíos entre locales**: Mercado → Principal y Mercado → Terminal (todos los días; a veces pollo entero); Terminal → Principal (v16: por defecto TODA la sobra del Terminal va al Principal: `locales[].todaLaSobraA`, envío con `todoSobra`; si se escribe algo en el envío, se usa lo escrito; las cuentas guardadas antes no cambian). Suelen venir en los apuntes de la hoja. Cada local tiene `enviaA: [ids]`; lo enviado sale de la sobra y el destino lo recibe automáticamente en "Llegó de otros locales". Al Principal se le lleva por defecto todo lo partido.
- Totales de efectivo y gastos fijos se agrupan por grupo.
- Precio promedio por defecto: 23.600 (configurable por local).

## Lógica de la cuenta diaria (del Excel)
- Inventario valorado a precio de venta:
  `Venta = (sobró ayer + traído hoy + llegó de otro local) − sobra hoy + (pollos partidos × cobro partido) − efectivo/producto llevado a otros locales`
- Pollos enteros: cantidad por precio (20k–35k, precio "a ojo", sin propiedad de peso/tamaño) o modo promedio (precio promedio × cantidad). Sobra con promedio usa el valor unitario = total/cantidad.
- Piezas/adicionales (para partir, pernil, pechuga, alas, menudencias, bandejas, pescados…): cantidad × precio.
- Partidos "a lo largo" cuentan 0,5.
- Caja: `Debe haber = Venta − (Nequi + fiados + otros fuera de caja) + dinero adicional (abonos de fiados, adelantos)`; `Falta/Sobra = Efectivo contado − Debe haber` (positivo sobra, negativo falta).
- Arqueo por billetes (100k…2k) y monedas (1000…100), o un total contado directo; más ventas hechas después de contar.
- "Sobró ayer" se arrastra automáticamente SOLO en el Local Principal (`locales[].arrastraSobra`). En Mercado y Terminal la hoja ya incluye los pollos que sobraron dentro de la lista de entregados: no se retoma (se contaría dos veces). En los pollos vendidos tampoco se suma "quedaron ayer" para esos locales.
- Mercado y Terminal muestran "Total sobra en local" = sobra contada hoy − lo enviado a otros locales (destacado en la sección de envíos y en el resumen).
- "Llegó de otros locales" se guarda con el total y el desglose por local de origen (`recibido.de`); la pantalla y el resumen lo muestran por separado. En la pantalla se recalcula al momento (`actualizarRecibidos` en app.js) con los envíos escritos en las otras pestañas del mismo día, aunque no se hayan guardado (antes quedaba con el valor de cuando se cargó el día).

## Precios
- **Todos los precios son editables** y pueden variar por local y por día (tablas de precio por local como valor por defecto, modificable en la cuenta del día).
- Productos especiales/de temporada (rosados en el Excel): permitir agregarlos con **precio de venta y precio de compra**.
- Registrar precio de compra donde se tenga (ej. costo de pescado para la contabilidad mensual) para calcular ganancias.

## Cierre definitivo y ahorro
- Pestaña "Cierre definitivo" (junto a los grupos en Cuentas del día): suma los 3 grupos. Cuántos billetes de 100k y 50k, de 20k y 10k, la suma de esos dos totales y el total de efectivo entregado.
- El cierre también muestra la venta total del día (3 grupos), Nequi recibido, fiado, lo sacado por Irma y la suma Nequi + fiado + Irma (también por grupo).
- "Irma" es casilla fija de "dinero sacado de caja" en todos los locales (v7); también 5 casillas de Nequi fijas (v8). Los conceptos se clasifican por la primera palabra: nequi / fiado / irma / otros.
- Ahorro: se separa del cierre de cada día con cuentas: 230.000 de lunes a viernes, 280.000 sábados y domingos (`config.ahorro`). NO se resta de la ganancia; el análisis semanal/mensual muestra el acumulado.

## Sector pescado
- Trucha, bagre, cabezas de pescado, tilapia y cachama (`pescado: true` en el producto). Es parte de la venta del Local Principal, pero se entrega su resultado aparte.
- Venta de pescado = pescado que sobró ayer (automático) + traído hoy − sobra hoy. Ganancia = venta − facturas.
- Facturas de pescado por tanda (`facturasPescado`): kilos = valor / precio por kilo (precio de compra del producto; si no hay, el de venta). Ej. factura de trucha de 200.000 a 20.000/kg = 10 kg.
- Costo del pescado (v0.12.1): por cada pescado, sus facturas del día; si no hay factura de ese pescado, precio de compra × cantidad traída. Sirve también para Mercado/Terminal (sin facturas).
- Los precios de COMPRA se toman de la Configuración ACTUAL al calcular (`Calculos.compraDe`), salvo que la fila del día traiga uno escrito. `calcular(c, precios)` y `costoEstimado(c, precios)` reciben `config.precios[local]`.
- Al abrir una cuenta, `Plantillas.sincronizarConConfig` aplica la Configuración actual a lo que NO tiene cantidad (precios, productos nuevos o quitados, precios de pollo, cobro por partir, precio promedio, casillas de caja nuevas). Lo que ya tiene cantidad conserva el precio de ese día.
- Precios (v5): pechugas 12.000, pechugas con alas 15.000, bagre 14.000. Sobra partido (v11): solo "Pechugas de 11" (11.000) y "Pechugas de 12" (12.000); "pechugas" sin tamaño = la de 12. Si la hoja trae otro precio escrito, el escáner usa ese.
- Dinero adicional: la casilla fija se llama "Pago de fiado" (antes "Abono de fiado").
- Pescado por kilo (v12): trucha compra 20.000 / venta 22.000; bagre compra 10.000 / venta 12.000; cabezas compra 4.500 / venta 8.000.

## Costo del pollo (v6)
- Cada pollo entero que llega a los locales cuesta en promedio 20.000 (`precios[local].costoPollo`).
- En el análisis el costo = pollos VENDIDOS del período × 20.000. Vendidos por local y día = quedaron ayer + entregados + recibidos de otros locales − sobra contada (los partidos cuentan como vendidos; los envíos entre locales se compensan).
- El partido y las piezas NO llevan precio de compra: salen de esos pollos. El cobro por partir (4.000) es la ganancia adicional por pollo partido y ya está en la venta.

## Gastos fijos y ganancia
- (v13) Gastos fijos MENSUALES por defecto (`config.gastosPorDefecto`, editables en Configuración): Mercado: arriendo 140k, empleada 600k, servicios 200k, otros 150k. Terminal: empleada 600k, arriendo 500k, servicios 100k, otros 150k. Principal: arriendo 800k, empleado 500k, servicios 350k, otros 200k. Un mes sin gastos guardados usa el último mes guardado o, si no hay, estos valores.
- Ganancia NETA solo mensual (vista Mes): ventas − costo del pollo (vendidos × 20.000) − costo del pescado − otros costos − gastos fijos del mes. Principal = pollo + pescado; Terminal = pollo + mecato (mostrados por separado). La vista Semana muestra ganancia BRUTA (sin gastos, no prorratea).
- Gastos MENSUALES por unidad: Local Principal, Mercado y Grupo 2 (Terminal + Mecato comparten). Base: Arriendo, Servicios públicos, Empleados; se pueden agregar más (`config.unidadesGasto`, `config.conceptosGasto`, tabla `gastos`).
- Un mes sin gastos guardados usa los del último mes registrado (marcado "mes anterior").
- Mes sin terminar (v0.14): se restan los gastos fijos proporcionales a los días registrados de cada unidad (días/días del mes); con el mes completo, el total. Antes, con 1 día registrado, restaba todo el mes.
- Costo del pollo (v0.14): lo partido/piezas que un local envía a otro lleva su costo al que lo recibe (pollos equivalentes = valor enviado ÷ (precio promedio + cobro por partir)); lo enviado a un local sin cuenta ese día igual se le cuenta.
- Falta/sobra del análisis y de los grupos: solo días con la caja contada (`calcular().cajaContada`); antes un día sin arqueo contaba como si faltara toda la venta.
- OJO: las migraciones de configuración deben ir en orden ascendente (hasta v15 las 10–15 estaban al revés y se saltaban; v16 repara lo que quedó con valores viejos).
- Ganancia = ventas − costos registrados (precio de compra) − gastos fijos. En la vista semanal los gastos se prorratean por días.

## Estado (v0.1)
- Hecho: app base completa (ver README). Cálculos verificados contra el Excel (`npm test`).
- v0.2: prompt y esquema ajustados con 4 fotos reales (transcritas en `test/fotos/*.json`, usadas en las pruebas). Aún sin probar contra la API real (falta clave).
- Cómo escriben las hojas: "4p25" = 4 pollos de 25.000; "Corte" = pollos partidos ("a lo largo" = 0,5, lo suma el código); "Debe X" = fiado; "Paga X de ayer" = abono (dinero adicional); "piernas" = medios pernil de 10 (alias). Las hojas son talonarios/papeles sueltos; una cuenta puede venir en varias fotos.
- Varias fotos del mismo local y día se SUMAN; una misma foto no se aplica dos veces (`datos.escaneos`).
- Mecato es tipo "tienda": lista de ventas (producto + "cantidad registrada en factura de venta", en pesos = campo `valor`) + caja. Tiene "Pagado en facturas" en dinero sacado de caja (v16).
- Local Principal normalmente se llena a mano (no hay foto).
- No se aceptan valores negativos, salvo en conceptos de deuda o préstamo.
- Electron no se probó en el entorno de desarrollo (sin binario); el servidor + interfaz sí (Playwright).
- Instalador Windows: electron-builder (NSIS) armado por GitHub Actions en cada push a main (Release v<version de package.json>). jscanify/OpenCV van copiados en `public/vendor` (no como dependencia: arrastraba canvas/jsdom).
- `PF_SIMULAR_IA=archivo.json` simula la lectura sin llamar a la API.
- Guardado (v0.11): las cuentas llenadas a mano se guardan solas ~1 s después de cada cambio (`guardarSilencioso`, sin redibujar para no quitar el foco); las de un escaneo NO (revisión obligatoria: "Confirmar y guardar"). Al cerrar la ventana lo pendiente se envía con `navigator.sendBeacon` (POST /api/cuenta/...). Electron solo pregunta al cerrar si hay un escaneo sin confirmar (`will-prevent-unload`). El servidor escribe al disco antes de responder; `db.guardar` reintenta si Windows tiene el archivo ocupado y nunca tumba el servidor. `test/servidor.test.js` guarda, reinicia y vuelve a leer.
- Orden de las secciones de la cuenta por local (`locales[].ordenSecciones`, claves en `Plantillas.ORDEN_MERCADO`). Mercado (v14): entregados, partidos, fuera de caja, sobra enteros, envíos, sobra partido, compras y costos, lo que ya había, arqueo, partido y adicionales, comparación. Terminal Pollo (v15): entregados, sobra enteros, sobra partido y el resto como estaba. Sin lista = orden normal.
- "Partido y adicionales que se llevaron" (Mercado y Terminal Pollo, `locales[].adicionalesLibres = 3`): solo 3 filas libres (nombre, precio y cantidad en blanco). Al escribir un nombre conocido, el precio se llena con el de Configuración (editable). El catálogo `precios[local].adicionales` se mantiene para costos y para la IA.
- Enter baja a la casilla de abajo de la misma columna; en la última fila, a la siguiente por llenar.
- Guiado (v0.12): cambia el color de la casilla siguiente; sin animación ni selección del texto. Enter salta precios/nombres ya escritos (se llenan cantidades).
- Cada tabla de la cuenta termina con una fila de total: cuántos (pollos, piezas, billetes, monedas, productos) y cuánto valen. OJO: `select()` en una casilla sin foco la re-enfoca (causaba un rebote infinito de foco hasta v0.10.5).
- Dinero sacado de caja: casillas extra por local (`conceptosFueraCajaPorLocal`; Terminal Pollo: "Pagado en facturas"). El cierre y el análisis clasifican por nombre: nequi / fiado / irma / facturas (contiene "factura") / otros. El análisis muestra TODO lo agregado: cada casilla de caja, dinero adicional, compras y costos, gastos por concepto, productos nuevos y locales sin unidad de gasto.
- OJO (bug corregido en v0.10.2): el filtro `soloPC` de la interfaz NO debe aplicarse a `/api/*`; el celular entra desde otra IP y usa `/api/movil` con token. Las pruebas desde localhost no lo detectan: `test/servidor.test.js` prueba desde la IP de red.

## Pendiente por configurar
- [x] Fotos reales de las hojas (Mercado, Terminal, Mecato).
- [ ] Probar la lectura con la API real y medir el costo por foto.
- [x] Respuestas: "14p23" = 14 pollos de 23. Sección "VENTA" de la hoja = lo que se vendió: NO entra en la cuenta, solo se compara al final (`ventasAnotadas`). "Base C/IN" = base de caja completa/incompleta: se ignora. Pechuga de sobra partido = 12.000. Terminal → Principal y Mercado → Principal/Terminal.
- [ ] Usar la configuración que el cliente ajustó en su PC (pedir el archivo de "Exportar configuración").
- [ ] Orden exacto del guiado (casilla siguiente resaltada) por sección.
- [ ] Mecato: definir cuando tenga facturación electrónica.

## Interfaz
- Blanco de base, detalles solo en rojo y amarillo. Excepción pedida: cada pestaña de Cuentas del día tiene su color de fondo suave (`locales[].color`, `colorCierre`), editable en Configuración. Sencilla, fluida, refinada; pestañas y casillas ordenadas.
- Guiado: al llenar un campo se resalta la siguiente casilla a llenar (orden configurable).
- Llenado manual o automático por escaneo (la IA rellena las casillas; revisión antes de guardar).
- Base de datos de cuentas diarias, separación por meses, análisis semanal y mensual (ventas, ganancias, productos vendidos).
- Notas por día.

## Primer entregable
QR → escaneo en celular → recorte/validación → Claude → pantalla de revisión en PC → guardado en SQLite → cálculos.
