// Loudbox desktop app (Electron). Serves the app folder on 127.0.0.1 because
// YouTube's embedded player refuses to play from file:// pages.
const { app, BrowserWindow, shell, Menu, ipcMain, screen, session, desktopCapturer, dialog } = require('electron');
const { createLocalLibrary, AUDIO } = require('./djfiles');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handleApi } = require('./youtube');
const { createRemoteServer, qrSvg } = require('./remote');

const ROOT = path.join(__dirname, 'app');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};

// Keep one running copy; a second launch focuses the first window.
// Same id as the installer's shortcuts, so a pinned taskbar icon and the open window group together
// and show Loudbox's icon. Run from source it gets an id of its own: then it never borrows the installed
// app's pin, and Windows keeps no old Electron icon for it.
const APP_ID = process.defaultApp ? 'app.loudbox.player.dev' : 'app.loudbox.player';
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) { app.quit(); }

function startServer(port, triesLeft = 10) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      if (await handleApi(req, res)) return;
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(ROOT, p));
      if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(data);
      });
    });
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && triesLeft > 0) resolve(startServer(port + 1, triesLeft - 1));
      else reject(e);
    });
    // A fixed port keeps the same origin, so your library (saved in the app's storage) persists between launches.
    server.listen(port, '127.0.0.1', () => resolve(port));
  });
}

/* ---- remembered window size, position and pin ---- */
const STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');
function loadWinState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
    // only reuse the position if it is still on a connected screen
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return s.x < a.x + a.width - 80 && s.x + s.width > a.x + 80 && s.y >= a.y - 10 && s.y < a.y + a.height - 40;
    });
    if (!visible) { delete s.x; delete s.y; }
    return s;
  } catch { return {}; }
}
let saveTimer;
function saveWinState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    const b = win.getNormalBounds();
    try { fs.writeFileSync(STATE_FILE(), JSON.stringify({ ...b, maximized: win.isMaximized(), pinned: win.isAlwaysOnTop() })); } catch {}
  }, 300);
}

let win;
const winState = () => ({ maximized: win.isMaximized(), pinned: win.isAlwaysOnTop(), focused: win.isFocused() });
const sendState = () => { if (win && !win.isDestroyed()) win.webContents.send('win:state', winState()); };

async function createWindow() {
  const port = await startServer(47170);
  const saved = loadWinState();
  win = new BrowserWindow({
    width: saved.width || 1320, height: saved.height || 840,
    x: saved.x, y: saved.y,
    minWidth: 380, minHeight: 250, // room for the 200x200 minimum player
    frame: false,
    resizable: true,
    backgroundColor: '#100e1a',
    title: 'Loudbox',
    icon: path.join(__dirname, 'app', 'icon-512.png'),
    webPreferences: {
      contextIsolation: true, sandbox: true, backgroundThrottling: false,
      preload: path.join(__dirname, 'electron-preload.js'),
    },
  });
  // What Windows pins to the taskbar for this window: Loudbox's name, icon and a command that starts Loudbox.
  // (Run from source, the program is Electron itself, and a pin would otherwise get Electron's logo and open bare Electron.)
  if (process.platform === 'win32') {
    const dev = !!process.defaultApp;
    win.setAppDetails({
      appId: APP_ID,
      appIconPath: dev ? path.join(__dirname, 'build', 'icon.ico') : process.execPath,
      appIconIndex: 0,
      relaunchCommand: dev ? `"${process.execPath}" "${app.getAppPath()}"` : `"${process.execPath}"`,
      relaunchDisplayName: 'Loudbox',
    });
  }
  Menu.setApplicationMenu(null);
  if (saved.maximized) win.maximize();
  if (saved.pinned) win.setAlwaysOnTop(true, 'floating');

  // "Open on YouTube" and search links go to the default browser.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // the DJ visuals in their own window, to drag onto another screen
    if (frameName === 'loudbox-visuals' && (!url || url === 'about:blank')) {
      return { action: 'allow', overrideBrowserWindowOptions: {
        width: 960, height: 580, minWidth: 320, minHeight: 220, autoHideMenuBar: true,
        // Loudbox's dark title bar; Windows still draws its own minimise, maximise and close buttons on it
        titleBarStyle: 'hidden', titleBarOverlay: { color: '#100e1a', symbolColor: '#f1edf9', height: 40 },
        title: 'Loudbox DJ visuals', backgroundColor: '#0b0a13', icon: path.join(__dirname, 'app', 'icon-512.png'),
      } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://localhost:${port}`)) { e.preventDefault(); shell.openExternal(url); }
  });

  ['maximize', 'unmaximize', 'focus', 'blur', 'always-on-top-changed', 'enter-full-screen', 'leave-full-screen'].forEach((ev) => win.on(ev, sendState));
  ['resize', 'move', 'maximize', 'unmaximize', 'always-on-top-changed'].forEach((ev) => win.on(ev, saveWinState));

  win.on('close', () => { BrowserWindow.getAllWindows().forEach((w) => { if (w !== win && !w.isDestroyed()) w.close(); }); });

  win.loadURL(`http://localhost:${port}/`);
}

ipcMain.on('win:minimize', () => win?.minimize());
ipcMain.on('win:toggle-maximize', () => { if (!win) return; win.isMaximized() ? win.unmaximize() : win.maximize(); });
ipcMain.on('win:close', () => win?.close());
ipcMain.handle('win:toggle-pin', () => {
  const on = !win.isAlwaysOnTop();
  win.setAlwaysOnTop(on, 'floating');
  sendState();
  return winState();
});
ipcMain.handle('win:state', () => winState());

/* ---- phone remote: off until turned on, and off again on every start ---- */
const toPage = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const remote = createRemoteServer({
  appDir: ROOT,
  handleApi,
  onCommand: (cmd) => toPage('remote:cmd', cmd),
  onClientsChange: (n) => toPage('remote:clients', n),
});
let remoteInfo = null; // { url, qr } while on
ipcMain.handle('remote:enable', async () => {
  try {
    const { url } = await remote.start();
    remoteInfo = { url, qr: qrSvg(url) };
    return { ok: true, ...remoteInfo, clients: remote.clientCount() };
  } catch (e) {
    remoteInfo = null;
    return { ok: false, error: e.code === 'EADDRINUSE' ? 'The remote’s network ports are busy. Close other copies of Loudbox and try again.' : e.message || 'Could not turn on the phone remote.' };
  }
});
ipcMain.handle('remote:disable', async () => { remoteInfo = null; await remote.stop(); });
/* ---- DJ screen: songs from this PC (only files picked in the dialog can be read) ---- */
let localLib;
const lib = () => (localLib ||= createLocalLibrary(path.join(app.getPath('userData'), 'dj-local.json')));
ipcMain.handle('dj:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Add songs from this PC',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: AUDIO.map((e) => e.slice(1)) }],
  });
  return r.canceled ? [] : lib().add(r.filePaths);
});
ipcMain.handle('dj:list', () => lib().list());
ipcMain.handle('dj:remove', (_e, p) => { lib().remove(p); });
ipcMain.handle('dj:clear', () => { lib().clear(); });
ipcMain.handle('dj:read', async (_e, p) => {
  try { const b = await lib().read(p); return { ok: true, data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('remote:status', () => (remoteInfo ? { on: true, ...remoteInfo, clients: remote.clientCount() } : { on: false, clients: 0 }));
ipcMain.on('remote:state', (_e, state) => { if (remoteInfo) remote.publish(state); });
app.on('before-quit', () => { remote.stop(); });

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
/* ---- mixing: let Loudbox's own page hear the PC's sound to learn song tempo ----
   Only the app's top-level page (served from this PC) gets it, never YouTube's frames.
   The page analyses the sound live; nothing is recorded. */
function allowTempoListening() {
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    const refuse = () => { try { cb({}); } catch {} }; // an empty answer refuses (Electron may throw while doing so)
    const f = req.frame;
    if (!f || f.parent || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(f.url)) return refuse();
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => (sources[0] ? cb({ video: sources[0], audio: 'loopback' }) : refuse()))
      .catch(refuse);
  });
}

app.whenReady().then(() => { allowTempoListening(); createWindow(); });
app.on('window-all-closed', () => app.quit());
