const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  scanFolder: (folderPath) => ipcRenderer.invoke('scan-folder', folderPath),
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  loadLibrary: () => ipcRenderer.invoke('load-library'),
  saveLibrary: (data) => ipcRenderer.invoke('save-library', data),
  getCoverPath: (coverPath) => ipcRenderer.invoke('get-cover-path', coverPath),
  loadCoverDataUrl: (coverPath) => ipcRenderer.invoke('load-cover-data-url', coverPath),
  windowMinimize: () => ipcRenderer.invoke('window-minimize'),
  windowMaximize: () => ipcRenderer.invoke('window-maximize'),
  windowClose: () => ipcRenderer.invoke('window-close'),
  showFileInFolder: (filePath) => ipcRenderer.invoke('show-file-in-folder', filePath),
  renameFile: (filePath, newName) => ipcRenderer.invoke('rename-file', filePath, newName),
  // LLM Summary
  loadApiKey: () => ipcRenderer.invoke('load-api-key'),
  saveApiKey: (key) => ipcRenderer.invoke('save-api-key', key),
  generateSummary: (bookId, filePath, depth) => ipcRenderer.invoke('generate-summary', bookId, filePath, depth),
  cancelSummary: () => ipcRenderer.invoke('cancel-summary'),
  loadSummary: (bookId, depth) => ipcRenderer.invoke('load-summary', bookId, depth),
  deleteSummary: (bookId, depth) => ipcRenderer.invoke('delete-summary', bookId, depth),
  onSummaryProgress: (cb) => ipcRenderer.on('summary-progress', (_e, data) => cb(data)),
  offSummaryProgress: () => ipcRenderer.removeAllListeners('summary-progress'),
  // Translation
  translateSummary: (summaryText) => ipcRenderer.invoke('translate-summary', summaryText),
  cancelTranslation: () => ipcRenderer.invoke('cancel-translation'),
  onTranslateProgress: (cb) => ipcRenderer.on('translate-progress', (_e, data) => cb(data)),
  offTranslateProgress: () => ipcRenderer.removeAllListeners('translate-progress'),
  loadTranslation: (bookId, depth) => ipcRenderer.invoke('load-translation', bookId, depth),
  // Bulk Generation
  startBulkGeneration: () => ipcRenderer.invoke('start-bulk-generation'),
  pauseBulkGeneration: () => ipcRenderer.invoke('pause-bulk-generation'),
  cancelBulkGeneration: () => ipcRenderer.invoke('cancel-bulk-generation'),
  getBulkStatus: () => ipcRenderer.invoke('get-bulk-status'),
  clearBulkJob: () => ipcRenderer.invoke('clear-bulk-job'),
  onBulkProgress: (cb) => ipcRenderer.on('bulk-progress', (_e, data) => cb(data)),
  offBulkProgress: () => ipcRenderer.removeAllListeners('bulk-progress')
});
