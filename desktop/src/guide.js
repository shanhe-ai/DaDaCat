'use strict';
// 权限引导（Mac），一步一步带用户把"输入监控"打开。两个样子：
//   大窗：问要不要开。普通的小窗，能点、能拿焦点。用户没点"去打开"之前，什么都不向系统要。
//   小板：点了"去打开"以后，贴在系统设置的窗口里，能把哒哒猫的图标拖进名单。一直浮在最上面，不抢焦点。
const { BrowserWindow, ipcMain, screen, shell, app, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const scheme = require('./scheme');
const winpos = require('./winpos');
const { translations } = require('./i18n');

const SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent';
const SLOW_MS = 25000;  // 等了这么久还没开好：露出"重开哒哒猫"
const DONE_MS = 6000;   // "好了"显示这么久自己关
const GONE_MS = 2500;   // 系统设置关了这么久还没开好：当成"等你有空再弄"
const BOARD = { width: 456, height: 146, row: 44 }; // 每多一行提示，小板增高 row
const INTRO = { width: 464, height: 398 };

// 这个程序自己的 .app 在哪（给用户拖的就是它）。没有就是 null：直接用 electron 起的（权限算不到"哒哒猫"头上）、系统把它搬到临时地方跑的（拖了也没用）
function appBundle(exe) {
  const m = /^(.*\/([^/]+)\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe || process.execPath);
  return m && m[2] !== 'Electron' && !m[1].includes('/AppTranslocation/') ? m[1] : null;
}
async function bundleIcon(file) { // 程序自己的图标；拿不到就用猫头
  const tries = [() => nativeImage.createThumbnailFromPath(file, { width: 128, height: 128 }), () => app.getFileIcon(file, { size: 'normal' })];
  for (const f of tries) { try { const i = await f(); if (i && !i.isEmpty()) return i; } catch (e) { /* 换下一个 */ } }
  return nativeImage.createFromPath(path.join(__dirname, '../assets/tray.png'));
}

// o：{ hook, settings, name, want, ensureOn, focus, openURL?, relaunch?, bundle?, startDrag?, watch? }（带问号的测试时换掉）
function makeGuide(o) {
  const G = { win: null, view: null, st: 'ask', slow: false, moved: false, timer: null, slowTimer: null, goneTimer: null, showTimer: null, stop: null, at: null, seen: false, byHand: false, went: false };
  const locale = o.language || (() => 'zh-CN');
  const bundle = o.bundle !== undefined ? o.bundle : appBundle();
  let icon = null;
  const alive = () => !!(G.win && !G.win.isDestroyed());
  const rows = () => (G.st === 'wait' ? (G.moved ? 1 : G.slow ? 1 : 0) + (G.at && G.went ? 0 : 1) : 0);
  const size = () => ({ width: BOARD.width, height: BOARD.height + BOARD.row * rows() });
  const push = () => {
    if (!alive()) return;
    if (G.view === 'board') fit();
    const language = locale();
    const { title, guide } = translations[language];
    G.win.webContents.send('guide:state', { language, title, messages: guide, st: G.st, slow: G.slow, name: o.name(), file: !!bundle, at: !!G.at, went: G.went, moved: G.moved, icon: G.view === 'board' && icon ? icon.toDataURL({ scaleFactor: 2 }) : null });
  };
  const stopTimers = () => { clearInterval(G.timer); clearTimeout(G.timer); for (const k of ['slowTimer', 'goneTimer', 'showTimer']) { clearTimeout(G[k]); G[k] = null; } G.timer = null; if (G.stop) { G.stop(); G.stop = null; } };
  function to(st, went) { // went：这一回真的替用户打开过“输入监控”那一页（重开以后接着等的不算，那时系统设置可能停在别的页）
    stopTimers();
    G.went = !!went;
    G.st = st; G.slow = false; G.moved = false;
    show(st === 'wait' ? 'board' : st === 'ask' ? 'big' : G.view || 'big');
    if (st === 'wait') {
      o.settings.set('guideWaiting', true);
      G.timer = setInterval(() => o.hook.check(), 1000);       // 每秒看一次开关开了没有
      G.slowTimer = setTimeout(() => { G.slow = true; push(); }, SLOW_MS);
      G.at = null; G.seen = false; G.byHand = false;
      G.stop = (o.watch || winpos.watch)(seen);
    } else o.settings.set('guideWaiting', false);
    if (st === 'done') { o.settings.set('guideLater', false); G.timer = setTimeout(close, DONE_MS); }
    push();
  }
  function close() { stopTimers(); const w = G.win; G.win = null; G.view = null; if (w && !w.isDestroyed()) w.destroy(); }
  function later() { o.settings.set('guideLater', true); o.settings.set('guideWaiting', false); close(); }

  // ───────── 两个窗口 ─────────
  function show(view) {
    if (alive() && G.view === view) return;
    const old = G.win, big = view === 'big', wa = screen.getPrimaryDisplay().workArea, w = INTRO.width, h = INTRO.height;
    const shape = big ? { width: w, height: h, x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) * 0.3), useContentSize: true, titleBarStyle: 'hiddenInset' }
      : { ...size(), ...winpos.fallback(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, size()), frame: false, type: 'panel', focusable: false, acceptFirstMouse: true, enableLargerThanScreen: true };
    const win = G.win = new BrowserWindow({ ...shape, show: false, title: translations[locale()].title, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#f6f5f3',
      webPreferences: { preload: path.join(__dirname, 'preload-guide.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webviewTag: false, devTools: false } });
    G.view = view;
    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    win.setMenu(null);
    win.on('close', () => { if (G.win === win && G.st !== 'done') { o.settings.set('guideLater', true); o.settings.set('guideWaiting', false); } });
    win.on('closed', () => { if (G.win === win) close(); });
    if (big) win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.show(); if (o.focus !== false) app.focus({ steal: true }); } });
    else {
      win.setAlwaysOnTop(true, 'floating');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true });
      win.on('will-move', () => { G.byHand = true; }); // 用户自己把小板挪开了（比如它挡着名单里的开关）：就不再跟着系统设置走
      win.once('ready-to-show', () => { if (win.isDestroyed() || G.win !== win) return; win.painted = true; if (G.at) reveal(); else G.showTimer = setTimeout(reveal, 1200); }); // 等一下系统设置的窗口出来，免得先在中间闪一下
      if (bundle && !icon) bundleIcon(bundle).then((i) => { icon = i; push(); });
    }
    win.loadURL(scheme.ORIGIN + '/__desk/guide.html?' + view);
    if (old && !old.isDestroyed()) old.destroy();
  }
  function reveal() { clearTimeout(G.showTimer); G.showTimer = null; if (alive() && G.view === 'board' && G.win.painted && !G.win.isVisible()) G.win.showInactive(); }
  function fit() { // 小板的大小和位置
    const b = G.win.getBounds(), s = size();
    let p = { x: b.x, y: b.y + b.height - s.height }; // 没得贴：底边不动
    if (G.at && !G.byHand) p = winpos.spot(G.at, screen.getDisplayMatching(G.at).workArea, s);
    if (p.x !== b.x || p.y !== b.y || s.width !== b.width || s.height !== b.height) G.win.setBounds({ ...p, ...s });
  }
  function seen(v) { // 系统设置的窗口在哪（winpos 说的）
    if (G.st !== 'wait' || !alive()) return;
    const had = !!G.at;
    G.at = typeof v === 'object' ? v : null;
    clearTimeout(G.goneTimer); G.goneTimer = null;
    if (G.at) { G.seen = true; }
    else if (v === 'none' && G.seen) G.goneTimer = setTimeout(later, GONE_MS); // 用户把系统设置关了
    if (had !== !!G.at) push(); else if (G.at) fit();
    if (G.at) reveal();
  }
  function drag() { // 用户拖小板上的图标：真的拖出这个程序本身。手一松才接着往下走
    if (!bundle || !icon) return;
    const wc = G.win.webContents;
    try { (o.startDrag || ((x) => wc.startDrag(x)))({ file: bundle, icon: icon.resize({ width: 64, height: 64 }) }); } catch (e) { console.warn('拖放应用图标失败'); return; }
    for (const ms of [800, 3000]) setTimeout(() => { if (G.st !== 'wait' || !alive()) return; const m = !fs.existsSync(bundle); if (m !== G.moved) { G.moved = m; push(); } }, ms); // 松错了地方（桌面、文件夹），程序可能被挪走：说一声
  }

  function open(st) {
    const on = o.hook.permitted && o.hook.running, was = alive();
    const still = was && G.st === 'wait';                       // 正等着又从菜单叫一次：接着等
    to(on ? 'done' : st || (still ? 'wait' : 'ask'), still && G.went);
    if (was && G.view === 'big') { G.win.show(); if (o.focus !== false) app.focus({ steal: true }); }
  }
  function go() { // 用户点了"去打开"
    o.ensureOn();                                               // "在别的软件里打字也跟着敲"关着的话先打开，不然小程序没起来
    o.hook.ask();                                               // 请系统把"哒哒猫"列进名单（有的电脑上系统不列，所以还要能拖）
    setTimeout(() => { (o.openURL || ((u) => shell.openExternal(u).catch(() => {})))(SETTINGS_URL); }, 400); // 先让它进名单，再打开那一页
    to('wait', true);
  }
  function relaunch() { // 真的重开：等这个程序完全退了，再用"打开程序"的办法打开它（这样权限还算在"哒哒猫"头上）
    const m = /^(.*?\.app)\//.exec(process.execPath);
    if (m) spawn('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; exec /usr/bin/open "$2"', 'sh', String(process.pid), m[1]], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
  }
  ipcMain.on('guide:act', (e, what) => {
    if (!alive() || e.sender !== G.win.webContents || !e.senderFrame || !e.senderFrame.url.startsWith(scheme.ORIGIN + '/__desk/guide.html')) return;
    if (what === 'hello') push(); else if (what === 'go') go(); else if (what === 'later') later(); else if (what === 'drag') drag(); else if (what === 'restart') (o.relaunch || relaunch)();
  });
  // 听键的状态变了：等着的时候开好了就说"好了"；第一次知道没权限就弹（没点过"以后再说"、这次打开还没弹过）
  let shown = false;
  function changed() {
    if (o.hook.running && alive() && G.st !== 'done') { to('done'); if (!G.win.isFocused()) G.win.showInactive(); }
    else if (o.hook.perm === false && alive() && G.st === 'done') to('ask');
    if (!shown && o.want() && o.hook.perm === false) { shown = true; if (o.settings.get('guideWaiting')) open('wait'); else if (!o.settings.get('guideLater')) open(); }
    if (!shown && o.hook.running && o.settings.get('guideWaiting')) { shown = true; open(); } // 等开关的时候重开过（系统让重开，或者点了"重开哒哒猫"）：开好了也说一声
  }
  return { G, open, close, changed, refresh: push, SETTINGS_URL };
}
module.exports = { makeGuide, appBundle, BOARD, INTRO };
