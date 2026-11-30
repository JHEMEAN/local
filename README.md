# Punto Fresco · Cuentas diarias

App de escritorio para llevar las cuentas diarias de los locales de Punto Fresco:

- Las hojas físicas se escanean con el celular. Solo hay que escanear un QR, sin instalar nada.
- Claude lee la foto y llena las casillas.
- Todos los cálculos los hace el PC.
- Antes de guardar, una pantalla de revisión muestra la foto al lado.

## Cómo arrancar

```bash
npm install
npm start            # abre la app de escritorio (Electron)
npm run servidor     # o solo el servidor: abrir http://localhost:3210 en el navegador del PC
npm test             # pruebas de los cálculos contra el Excel de ejemplo
```

La clave de la API de Claude se escribe en **Configuración** o en el archivo `.env`. Hay un ejemplo en `.env.example`. La clave se queda solo en el PC.

## Estructura

| Carpeta | Contenido |
|---|---|
| `shared/plantillas.js` | Locales, grupos y precios por defecto (sacados del Excel), y la estructura de una cuenta vacía |
| `shared/calculos.js` | Las fórmulas del Excel: venta, caja, falta/sobra, análisis y totales por grupo |
| `shared/escaneo.js` | Pasa lo que leyó la IA a las casillas, marca lo dudoso y compara contra los totales escritos |
| `server/` | Servidor Express + WebSockets, base SQLite (sql.js), cola de escaneos, QR/IP y respaldo |
| `server/claude.js` | Llamada a Claude (visión + JSON estructurado, prompt de sistema fijo con caché) |
| `public/` | Interfaz del PC (pestañas: Cuentas, Escaneos, Análisis, Notas, Configuración) |
| `public/scan/` | Escáner del celular (cámara nativa + recorte con jscanify/OpenCV) |
| `electron/main.js` | Ventana de escritorio |

## Modo de prueba sin API

`PF_SIMULAR_IA=test/lectura-mercado.json npm run servidor` simula la lectura de una hoja del Mercado. Sirve para probar el flujo completo sin gastar en la API.

## Instalador para Windows

Cada vez que se sube algo a `main`, GitHub arma el instalador en una máquina con Windows y lo deja en **Releases**, con el nombre `v` más la versión de `package.json`. Para sacar una versión nueva, sube el número `version` en `package.json`. El flujo está en `.github/workflows/instalador-windows.yml`.

Para instalar en el PC del local:

1. Descarga `PuntoFresco-Instalador-x.y.z.exe` desde Releases.
2. Ábrelo. Windows puede mostrar un aviso porque el instalador no está firmado: toca "Más información" y luego "Ejecutar de todas formas".
3. La primera vez que abras la app, permite el acceso en **Redes privadas** para que el celular se pueda conectar.

En la versión instalada, los datos (base de datos, fotos, respaldos y la clave `.env`) se guardan en `%APPDATA%\Punto Fresco\`. Al desinstalar no se borran.
