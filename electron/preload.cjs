const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  pickWatchFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  getPrinters: () => ipcRenderer.invoke('print:get-printers'),
  printHtml: (payload) => ipcRenderer.invoke('print:html', payload),
  printPdfPreview: (payload) => ipcRenderer.invoke('print:pdf-preview', payload),
});
