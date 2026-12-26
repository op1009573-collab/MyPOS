const { contextBridge, ipcRenderer } = require('electron');

// Expose desktop configuration helpers only to the local bundled fallback page.
if (window.location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('ncfhDesktop', {
    getState: () => ipcRenderer.invoke('ncfh:get-state'),
    saveUrl: (url) => ipcRenderer.invoke('ncfh:save-url', url),
    retry: () => ipcRenderer.invoke('ncfh:retry'),
  });
}
