const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ncoreflixSettings', {
  load: () => ipcRenderer.invoke('settings:load'),
  importEnv: () => ipcRenderer.invoke('settings:import-env'),
  importCatalog: () => ipcRenderer.invoke('settings:import-catalog'),
  save: values => ipcRenderer.invoke('settings:save', values),
  cancel: () => ipcRenderer.invoke('settings:cancel'),
});
