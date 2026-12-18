'use strict';
// 主进程和页面之间唯一的通道。只给最外层页用（猫页在 iframe 里，同源，经 parent 拿）。
const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (fn) => { ipcRenderer.on(ch, (_e, ...a) => fn(...a)); };
contextBridge.exposeInMainWorld('deskBridge', {
  onKey: on('desk:key'),           // (code, down)
  onCursor: on('desk:cursor'),     // (x, y, inside, locked)：鼠标在窗口里的坐标，可以在窗口外
  onMode: on('desk:mode'),         // ({ language, moving, locked, hook, visible, throttle, drag, sound, volume })
  hit: (v) => ipcRenderer.send('desk:hit', !!v),
  ready: (info) => ipcRenderer.send('desk:ready', info),
  dragStart: (x, y) => ipcRenderer.send('desk:drag', true, x, y),          // 平移：按下的那一点（窗口里的坐标）跟着鼠标
  dragEnd: () => ipcRenderer.send('desk:drag', false),
  carryStart: (o) => ipcRenderer.send('desk:carry', true, o),              // 拎着走：{ x, y 按下的点, seatX, seatY 坐着时后颈 }
  carryEnd: () => ipcRenderer.send('desk:carry', false),
  onCarry: on('desk:carry'),       // (x, y, dx, dy)：猫的后颈在窗口里的位置、窗口这一下挪了多少
  menu: () => ipcRenderer.send('desk:menu')
});
