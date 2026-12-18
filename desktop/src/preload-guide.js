'use strict';
// 权限引导小窗和主进程之间的通道：只有"点了哪个按钮"和"现在什么状态"
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deskGuide', {
  onState: (fn) => ipcRenderer.on('guide:state', (_e, s) => fn(s)),
  act: (what) => ipcRenderer.send('guide:act', String(what))
});
