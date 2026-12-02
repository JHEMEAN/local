// App de escritorio: arranca el servidor local y abre la ventana de Punto Fresco.
const path = require('path');
const { app, BrowserWindow, shell, dialog, Menu } = require('electron');

// Los datos (base SQLite, fotos y respaldos) van en la carpeta de datos del usuario cuando la app está empaquetada.
if (app.isPackaged && !process.env.PF_DATOS) process.env.PF_DATOS = path.join(app.getPath('userData'), 'datos');
if (app.isPackaged && !process.env.PF_ENV) process.env.PF_ENV = path.join(app.getPath('userData'), '.env');

const { iniciar } = require('../server/index.js');

let ventana = null;
let servidor = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); } });

  app.whenReady().then(async () => {
    try {
      servidor = await iniciar();
    } catch (e) {
      dialog.showErrorBox('Punto Fresco', e.code === 'EADDRINUSE'
        ? `El puerto ${process.env.PORT || 3210} ya está en uso. Cierra la otra ventana de Punto Fresco o cambia PORT en el archivo .env.`
        : 'No se pudo iniciar: ' + e.message);
      app.quit();
      return;
    }
    Menu.setApplicationMenu(null);
    ventana = new BrowserWindow({
      width: 1400, height: 900, minWidth: 900, minHeight: 600,
      title: 'Punto Fresco', backgroundColor: '#ffffff', show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    ventana.once('ready-to-show', () => ventana.show());
    // La página pide confirmar solo si hay un escaneo sin confirmar; lo llenado a mano ya se guardó.
    ventana.webContents.on('will-prevent-unload', (e) => {
      const r = dialog.showMessageBoxSync(ventana, {
        type: 'question', buttons: ['Salir de todas formas', 'Quedarme'], defaultId: 1, cancelId: 1,
        title: 'Punto Fresco', message: 'Hay un escaneo sin confirmar.',
        detail: 'Lo que escribiste a mano ya está guardado. El escaneo sin confirmar se puede volver a abrir desde Escaneos.',
      });
      if (r === 0) e.preventDefault(); // preventDefault aquí = ignorar el aviso y cerrar
    });
    ventana.loadURL(`http://localhost:${servidor.puerto}/`);
    // Enlaces externos (ej. abrir la foto) en el navegador del sistema.
    ventana.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(`http://localhost:${servidor.puerto}/api/escaneos/`)) return { action: 'allow' };
      shell.openExternal(url);
      return { action: 'deny' };
    });
  });

  app.on('window-all-closed', async () => {
    if (servidor) await servidor.cerrar();
    app.quit();
  });
}
