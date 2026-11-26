import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, session, shell, utilityProcess } from 'electron';
import { randomBytes } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { configFields, ncoreCookie, normalizeConfig } from '../server/config.js';

const desktop = dirname(fileURLToPath(import.meta.url));
const settingsPage = join(desktop, 'settings.html');
const settingsUrl = pathToFileURL(settingsPage).href;

app.setName('ncoreflix');
if (process.env.NCOREFLIX_DATA_DIR) app.setPath('userData', resolve(process.env.NCOREFLIX_DATA_DIR));

const dataDir = app.getPath('userData');
const settingsPath = join(dataDir, 'settings.json');
const databasePath = join(dataDir, 'catalog.sqlite');

let mainWindow;
let settingsWindow;
let backend;
let config;
let startupError = '';
let importPath;
let saving = false;
let quitting = false;

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

async function atomicWrite(path, data) {
  const temporary = path + '.' + randomBytes(8).toString('hex') + '.tmp';
  try {
    await writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function readConfig() {
  if (!await exists(settingsPath)) return null;
  const data = JSON.parse(await readFile(settingsPath, 'utf8'));
  if (data.mode === 'demo') return normalizeConfig({});
  if (data.mode !== 'encrypted' || typeof data.value !== 'string') throw new Error('Ismeretlen beállításfájl.');
  const { result } = await safeStorage.decryptStringAsync(Buffer.from(data.value, 'base64'));
  const values = normalizeConfig(JSON.parse(result));
  ncoreCookie(values);
  return values;
}

async function encodeConfig(values) {
  if (configFields.every(field => !values[field])) return JSON.stringify({ mode: 'demo' });
  if (!await safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('A rendszer titkosított tárolója nem érhető el.');
  }
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    throw new Error('A rendszer titkosított tárolója nem érhető el.');
  }
  try {
    const value = await safeStorage.encryptStringAsync(JSON.stringify(values));
    return JSON.stringify({ mode: 'encrypted', value: value.toString('base64') });
  } catch {
    throw new Error('A beállítások titkosítása nem sikerült. Ellenőrizd a rendszer kulcstartóját.');
  }
}

async function stopBackend() {
  const previous = backend;
  backend = null;
  if (!previous || previous.child.pid === undefined) return;
  const exited = new Promise(resolve => previous.child.once('exit', resolve));
  if (previous.child.kill()) await exited;
}

async function startBackend(values) {
  const token = randomBytes(32).toString('base64url');
  const child = utilityProcess.fork(join(desktop, 'backend.js'), [], {
    serviceName: 'ncoreflix katalógus',
    stdio: 'ignore',
  });
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('A katalógus indítása túl sokáig tartott.')), 12000);
      const finish = () => clearTimeout(timer);
      child.once('spawn', () => child.postMessage({ config: values, databasePath, accessToken: token }));
      child.once('message', message => {
        finish();
        if (message.error) reject(new Error(message.error));
        else resolve(message.url);
      });
      child.once('exit', () => {
        finish();
        reject(new Error('A katalógus háttérfolyamata leállt.'));
      });
    });
    backend = { child, url, token };
    child.once('exit', () => {
      if (backend?.child !== child || quitting) return;
      backend = null;
      startupError = 'A katalógus háttérfolyamata leállt. Mentsd a beállításokat az újraindításhoz.';
      openSettings();
    });
  } catch (error) {
    child.kill();
    throw error;
  }
}

function preload(file) {
  return { preload: join(desktop, file), sandbox: true, nodeIntegration: false, contextIsolation: true };
}

function samePage(actual, expected) {
  return typeof actual === 'string' && actual.split('#')[0] === expected;
}

function openMain() {
  if (!mainWindow) {
    mainWindow = new BrowserWindow({
      title: 'ncoreflix', width: 1280, height: 900, minWidth: 390, minHeight: 600,
      backgroundColor: '#f8f7f3', show: false, webPreferences: preload('main-preload.cjs'),
    });
    mainWindow.on('closed', () => { mainWindow = null; });
    const contents = mainWindow.webContents;
    contents.on('will-navigate', (event, url) => {
      if (!samePage(url, backend?.url + '/')) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    });
  }
  return mainWindow.loadURL(backend.url).then(() => mainWindow?.show());
}

function openSettings() {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }
  importPath = null;
  settingsWindow = new BrowserWindow({
    title: config ? 'Beállítások · ncoreflix' : 'Első indítás · ncoreflix',
    parent: mainWindow ?? undefined, modal: Boolean(mainWindow), show: false,
    width: 690, height: 800, minWidth: 390, minHeight: 500,
    backgroundColor: '#f8f7f3', webPreferences: preload('settings-preload.cjs'),
  });
  settingsWindow.on('closed', () => { settingsWindow = null; importPath = null; });
  settingsWindow.webContents.on('will-navigate', event => event.preventDefault());
  settingsWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  settingsWindow.once('ready-to-show', () => settingsWindow?.show());
  settingsWindow.loadFile(settingsPage).catch(() => dialog.showErrorBox('ncoreflix', 'A beállítások felülete nem nyitható meg.'));
}

function checkSender(event, win, url) {
  if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
      !samePage(event.senderFrame?.url, url)) throw new Error('Érvénytelen ablak.');
}

async function importDatabase() {
  if (!importPath) return;
  if (await exists(databasePath)) return;
  const staged = databasePath + '.import-' + randomBytes(8).toString('hex');
  const source = new DatabaseSync(importPath, { readOnly: true });
  try {
    const { count } = source.prepare("SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name IN ('releases','year_sync')").get();
    if (count !== 2) throw new Error('Ez a fájl nem ncoreflix-adatbázis.');
    await backup(source, staged);
    await rename(staged, databasePath);
  } finally {
    source.close();
    await rm(staged, { force: true });
  }
}

function settingsHandle(channel, handler) {
  ipcMain.handle('settings:' + channel, async (event, value) => {
    checkSender(event, settingsWindow, settingsUrl);
    return handler(value);
  });
}

ipcMain.handle('desktop:settings', event => {
  checkSender(event, mainWindow, backend?.url + '/');
  openSettings();
});

settingsHandle('load', async () => ({
  values: config ?? normalizeConfig({}), firstRun: !config, canImportCatalog: !await exists(databasePath),
  error: startupError,
}));
settingsHandle('import-env', async () => {
  const result = await dialog.showOpenDialog(settingsWindow, {
    title: 'ncoreflix .env fájl kiválasztása', properties: ['openFile', 'showHiddenFiles'],
  });
  if (result.canceled) return null;
  const path = result.filePaths[0];
  if ((await stat(path)).size > 65536) throw new Error('A kiválasztott fájl túl nagy egy .env fájlhoz.');
  const parsed = parseEnv(await readFile(path, 'utf8'));
  const values = normalizeConfig(parsed);
  if (!configFields.some(field => Object.hasOwn(parsed, field))) throw new Error('A fájlban nincs ncoreflix-beállítás.');
  return values;
});
settingsHandle('import-catalog', async () => {
  if (await exists(databasePath)) return null;
  const result = await dialog.showOpenDialog(settingsWindow, {
    title: 'Meglévő ncoreflix-adatbázis kiválasztása', properties: ['openFile'],
    filters: [{ name: 'SQLite', extensions: ['sqlite', 'sqlite3', 'db'] }],
  });
  if (result.canceled) return null;
  importPath = result.filePaths[0];
  return basename(importPath);
});
settingsHandle('save', async input => {
  if (saving) return { error: 'A mentés folyamatban van.' };
  saving = true;
  const previous = config;
  try {
    const next = normalizeConfig(input);
    ncoreCookie(next);
    const encoded = await encodeConfig(next);
    await importDatabase();
    await stopBackend();
    try {
      await startBackend(next);
      await atomicWrite(settingsPath, encoded);
    } catch (error) {
      await stopBackend();
      if (previous) {
        try {
          await startBackend(previous);
          await openMain();
        } catch {
          startupError = 'A korábbi beállításokkal sem indult el a katalógus.';
        }
      }
      throw error;
    }
    config = next;
    startupError = '';
    await openMain();
    settingsWindow?.close();
    return { ok: true };
  } catch (error) {
    return { error: error.message };
  } finally {
    saving = false;
  }
});
settingsHandle('cancel', () => settingsWindow?.close());

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => (settingsWindow ?? mainWindow)?.focus());
  app.on('before-quit', () => {
    quitting = true;
    backend?.child.kill();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const desktopSession = session.defaultSession;
    desktopSession.webRequest.onBeforeSendHeaders({ urls: ['http://127.0.0.1/*'] }, (details, callback) => {
      const requestHeaders = details.requestHeaders;
      if (backend && mainWindow && new URL(details.url).origin === backend.url &&
          details.webContentsId === mainWindow.webContents.id &&
          (details.resourceType === 'mainFrame' || details.initiatorOrigin === backend.url)) {
        requestHeaders['X-ncoreflix-desktop'] = backend.token;
      }
      callback({ requestHeaders });
    });
    desktopSession.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'fullscreen'));
    desktopSession.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen');

    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'ncoreflix', submenu: [
        { label: 'Beállítások…', accelerator: 'CmdOrCtrl+,', click: openSettings },
        { type: 'separator' },
        { role: 'quit' },
      ] },
      { role: 'editMenu' },
      { role: 'viewMenu' },
    ]));
    try {
      config = await readConfig();
      if (config) {
        await startBackend(config);
        await openMain();
      } else openSettings();
    } catch {
      startupError = 'A mentett beállításokkal nem indult el a katalógus. Ellenőrizd a kulcstartót vagy add meg újra az adatokat.';
      openSettings();
    }
  }).catch(() => {
    dialog.showErrorBox('ncoreflix', 'Az alkalmazás adatkönyvtára nem érhető el.');
    app.quit();
  });
}
