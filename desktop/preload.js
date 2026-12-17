// Lets the page tell the app window which theme is active, so the window's top bar matches it.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopApp', {
  setTheme: (theme) => ipcRenderer.send('app-theme', theme === 'light' ? 'light' : 'dark'),
});
