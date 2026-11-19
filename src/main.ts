import { app, BrowserWindow, dialog, ipcMain, nativeImage, systemPreferences } from 'electron';
import { basename, dirname, extname, join } from 'node:path';
import { mkdirSync, watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import squirrelStartup from 'electron-squirrel-startup';
import { JournalStore } from './storage.ts';
import { storeCommands } from './bridge.ts';
import { dateKey, imageTypes, type Attachment } from './model.ts';

declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

let window: BrowserWindow | null = null;
let store: JournalStore | null = null;

async function openWindow() {
  window = new BrowserWindow({
    title: 'Bitácora Trading',
    width: 1360,
    height: 900,
    minWidth: 820,
    minHeight: 640,
    show: false,
    backgroundColor: '#151722',
    icon: app.isPackaged ? undefined : join(process.cwd(), 'assets', 'bitacora.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  const contents = window.webContents;
  const session = contents.session;
  if (!app.isPackaged) {
    contents.on('console-message', details => {
      if (details.level === 'error') console.error(`[Interfaz] ${details.message}`);
    });
    // Reload from Electron so the dev server client never enters the sandboxed preload.
    let debounce: NodeJS.Timeout | undefined;
    const watcher = watch(dirname(MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY), (_kind, filename) => {
      if (!filename || !['index.js', 'index.html', 'preload.cjs'].includes(filename)) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => { if (!contents.isDestroyed()) contents.reloadIgnoringCache(); }, 350);
    });
    contents.once('destroyed', () => { clearTimeout(debounce); watcher.close(); });
  }
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  session.setPermissionCheckHandler((source, permission, _origin, details) =>
    source === contents && details.isMainFrame && permission === 'media' && details.mediaType === 'audio');
  session.setPermissionRequestHandler((source, permission, reply, details) => {
    const types = 'mediaTypes' in details ? details.mediaTypes : undefined;
    reply(source === contents && details.isMainFrame && permission === 'media' && Boolean(types?.length && types.every(type => type === 'audio')));
  });
  if (app.isPackaged) {
    session.webRequest.onHeadersReceived((details, reply) => {
      const headers = details.responseHeaders ?? {};
      if (details.resourceType === 'mainFrame') {
        headers['Content-Security-Policy'] = [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'",
        ];
      }
      reply({ responseHeaders: headers });
    });
  }
  window.once('ready-to-show', () => window?.show());
  window.on('closed', () => { window = null; });
  await window.loadURL(MAIN_WINDOW_WEBPACK_ENTRY);
}

function boot() {
  const folder = app.getPath('userData');
  mkdirSync(folder, { recursive: true });
  const database = new JournalStore(join(folder, 'diario.sqlite'));
  store = database;
  const trusted = (event: Electron.IpcMainInvokeEvent) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('La petición no procede de la ventana del diario.');
    }
  };
  for (const command of storeCommands) {
    const run = database[command].bind(database) as (...args: unknown[]) => unknown;
    ipcMain.handle('journal:' + command, (event, ...args: unknown[]) => {
      trusted(event);
      return run(...args);
    });
  }
  ipcMain.handle('journal:microphoneStatus', event => {
    trusted(event);
    return process.platform === 'win32' || process.platform === 'darwin'
      ? systemPreferences.getMediaAccessStatus('microphone') : 'unknown';
  });
  ipcMain.handle('journal:readThumbnail', (event, account: string, id: string) => {
    trusted(event);
    const { mime, data } = database.readMedia(account, id);
    if (!mime.startsWith('image/')) return null;
    const image = nativeImage.createFromBuffer(Buffer.from(data));
    if (image.isEmpty()) return null;
    const { width, height } = image.getSize();
    const thumbnail = Math.max(width, height) <= 240 ? image : image.resize(width >= height ? { width: 240 } : { height: 240 });
    return { data: new Uint8Array(thumbnail.toJPEG(85)), mime: 'image/jpeg' };
  });
  ipcMain.handle('journal:chooseImages', async (event, account: string) => {
    trusted(event);
    if (!database.profileState().accounts.some(item => item.id === account)) throw new Error('La cuenta no pertenece al perfil activo.');
    const chosen = await dialog.showOpenDialog(window!, {
      title: 'Añadir imágenes a la operación',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imágenes', extensions: Object.keys(imageTypes) }],
    });
    const attachments: Attachment[] = [];
    const errors: string[] = [];
    if (!chosen.canceled) {
      for (const path of chosen.filePaths) {
        const name = basename(path);
        const mime = imageTypes[extname(name).slice(1).toLowerCase()];
        try {
          if (!mime) throw new Error('Formato de imagen desconocido.');
          attachments.push(database.stageMedia(account, name, mime, 'image', await readFile(path)));
        } catch {
          errors.push(`No se pudo añadir «${name}».`);
        }
      }
    }
    return { attachments, errors };
  });
  const filters = [{ name: 'Copia de Bitácora Trading', extensions: ['bitacora'] }];
  ipcMain.handle('journal:exportBackup', async event => {
    trusted(event);
    database.profileState();
    const selected = await dialog.showSaveDialog(window!, {
      title: 'Exportar una copia completa',
      defaultPath: `Bitacora-${dateKey()}.bitacora`,
      filters,
    });
    if (selected.canceled || !selected.filePath) return false;
    database.exportBackup(selected.filePath);
    return true;
  });
  ipcMain.handle('journal:restoreBackup', async event => {
    trusted(event);
    database.profileState();
    const selected = await dialog.showOpenDialog(window!, {
      title: 'Restaurar una copia completa', filters, properties: ['openFile'],
    });
    if (selected.canceled) return null;
    const file = selected.filePaths[0];
    database.validateBackup(file);
    const choice = await dialog.showMessageBox(window!, {
      type: 'warning', title: 'Restaurar el diario', message: '¿Restaurar esta copia?',
      detail: 'La copia sustituirá todos los perfiles y cuentas actuales. Se guardará una copia de recuperación en la carpeta local del diario.',
      buttons: ['Cancelar', 'Restaurar'], defaultId: 0, cancelId: 0,
    });
    if (choice.response !== 1) return null;
    const suffix = new Date().toISOString().replace(/[:.]/g, '-');
    database.exportBackup(join(folder, `Recuperacion-${suffix}.bitacora`));
    return database.restoreBackup(file);
  });
  return openWindow();
}

if (!app.isPackaged) {
  app.setPath('userData', process.env.BITACORA_DEV_DATA || join(app.getPath('appData'), 'Bitacora Trading Desarrollo'));
}
if (process.platform === 'win32') app.setAppUserModelId('com.squirrel.BitacoraTrading.BitacoraTrading');

if (squirrelStartup || !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(boot).catch(error => {
    console.error(error);
    dialog.showErrorBox('No se pudo abrir Bitácora Trading', String(error.message ?? error));
    app.quit();
  });
  app.on('activate', () => { if (!window && store) void openWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { store?.close(); store = null; });
}
