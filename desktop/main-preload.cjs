const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ncoreflixDesktop', {
  openSettings: () => ipcRenderer.invoke('desktop:settings'),
});
