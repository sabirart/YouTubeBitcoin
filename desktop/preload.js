// Lets the page talk to the app window: theme colour and its own minimise / maximise / close buttons.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopApp', {
  setTheme: (theme) => ipcRenderer.send('app-theme', theme === 'light' ? 'light' : 'dark'),
  minimize: () => ipcRenderer.send('win-cmd', 'minimize'),
  toggleMaximize: () => ipcRenderer.send('win-cmd', 'toggle-maximize'),
  close: () => ipcRenderer.send('win-cmd', 'close'),
  isMaximized: () => ipcRenderer.invoke('win-is-max'),
  onMaximizeChange: (callback) => {
    const handler = (_event, value) => callback(!!value);
    ipcRenderer.on('win-max', handler);
    return () => ipcRenderer.removeListener('win-max', handler);
  },
});
