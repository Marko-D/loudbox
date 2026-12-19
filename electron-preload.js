// Bridge between the page and the window: custom title bar buttons, pin-on-top, the phone remote
// and the DJ screen's songs from this PC.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('loudboxWin', {
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
  close: () => ipcRenderer.send('win:close'),
  togglePin: () => ipcRenderer.invoke('win:toggle-pin'),
  getState: () => ipcRenderer.invoke('win:state'),
  onState: (cb) => ipcRenderer.on('win:state', (_e, s) => cb(s)),
});


contextBridge.exposeInMainWorld('loudboxRemote', {
  enable: () => ipcRenderer.invoke('remote:enable'),
  disable: () => ipcRenderer.invoke('remote:disable'),
  status: () => ipcRenderer.invoke('remote:status'),
  publish: (state) => ipcRenderer.send('remote:state', state),
  onCommand: (cb) => ipcRenderer.on('remote:cmd', (_e, cmd) => cb(cmd)),
  onClients: (cb) => ipcRenderer.on('remote:clients', (_e, n) => cb(n)),
});

contextBridge.exposeInMainWorld('loudboxDJ', {
  pick: () => ipcRenderer.invoke('dj:pick'),
  list: () => ipcRenderer.invoke('dj:list'),
  remove: (p) => ipcRenderer.invoke('dj:remove', p),
  clear: () => ipcRenderer.invoke('dj:clear'),
  read: (p) => ipcRenderer.invoke('dj:read', p),
});
