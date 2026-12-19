const { contextBridge, ipcRenderer } = require('electron');

// 只向页面暴露三个固定通道，参数由主进程校验
contextBridge.exposeInMainWorld('electronAPI', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  // lang 是界面正在用的语言，确认框用它来画
  confirmRestart: (lang) => ipcRenderer.invoke('game:confirm-restart', lang),
});
