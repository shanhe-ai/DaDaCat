'use strict';
const { BrowserWindow, Menu } = require('electron');
module.exports = async (T) => {
  const R = T.results, { api } = T, win = api.S.win;
  const fr = async (ms) => { const a = await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames'); await T.sleep(ms); return (await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames')) - a; };
  await T.sleep(1500);
  // 被完全挡住：盖一块不透明的窗口（3 秒后关）
  R.beforeCover = { vis: await T.run('document.visibilityState'), frames1s: await fr(1000) };
  const b = win.getBounds(), cov = new BrowserWindow({ x: b.x - 40, y: b.y - 40, width: b.width + 80, height: b.height + 80, frame: false, show: false, focusable: false, skipTaskbar: true, backgroundColor: '#888888', enableLargerThanScreen: true, hasShadow: false });
  cov.setAlwaysOnTop(true, 'screen-saver'); cov.showInactive(); await T.sleep(2500);
  R.covered = { cover: cov.getBounds(), vis: await T.run('document.visibilityState'), frames1s: await fr(1000) };
  await T.run("(() => { window.testCoveredCount = 0; CatShell.frame().contentWindow.TC.on('key', () => window.testCoveredCount++); })()"); for (let i = 0; i < 20; i++) { T.lib.emit('keydown', { keycode: 0x10 + (i % 8) }); T.lib.emit('keyup', { keycode: 0x10 + (i % 8) }); } await T.sleep(300); R.covered.keysPiledUp = await T.run('window.testCoveredCount');
  cov.destroy(); await T.sleep(1200); R.uncovered = { vis: await T.run('document.visibilityState'), frames1s: await fr(1000) };
  // 主进程忙不忙：Mac 上每按一个键，系统都要等监听库在主进程里走一趟，主进程卡多久，用户打字就慢多久
  const { monitorEventLoopDelay } = require('node:perf_hooks');
  const lag = async (fn) => { const h = monitorEventLoopDelay({ resolution: 1 }); h.enable(); await fn(); h.disable(); return { p50: +(h.percentile(50) / 1e6).toFixed(1), p99: +(h.percentile(99) / 1e6).toFixed(1), max: +(h.max / 1e6).toFixed(1) }; };
  R.mainLag = { 待机: await lag(() => T.sleep(4000)) }; await T.run('__desk.clip(false)'); R.mainLag.换猫载入 = await lag(async () => { await api.switchCat('ragdoll'); await T.sleep(300); }); await api.switchCat('orange'); await T.run('__desk.clip(true)');
  // 藏起来 → 出来
  api.S.hidden = true; api.syncAwake(); await T.sleep(400); R.hidden = { visible: win.isVisible(), frames1s: await fr(1000) }; api.S.hidden = false; api.syncAwake(); await T.sleep(600); R.shown = { visible: win.isVisible(), vis: await T.run('document.visibilityState'), top: win.isAlwaysOnTop(), frames1s: await fr(1000), bounds: win.getBounds() };
  // 窗口属性
  R.win = { focusable: win.isFocusable(), focused: win.isFocused(), onAllSpaces: win.isVisibleOnAllWorkspaces(), top: win.isAlwaysOnTop(), shadow: win.hasShadow() };
  R.dock = T.app.dock ? T.app.dock.isVisible() : null;
  // 菜单真的能弹、能关
  const m = await api.buildMenu(); R.popup = await new Promise((res) => { let shown = false; m.on('menu-will-show', () => { shown = true; }); m.on('menu-will-close', () => res({ shown, closed: true })); m.popup({ window: win, x: 300, y: 300 }); setTimeout(() => m.closePopup(win), 250); setTimeout(() => res({ shown, closed: false }), 2500); });
  // 菜单里的每一项点一遍（除了退出、开权限）
  const item = async (label, sub) => { let x = (await api.buildMenu()).items.find((i) => i.label.startsWith(label)); if (sub) x = x.submenu.items.find((i) => i.label.startsWith(sub)); x.click(); await T.sleep(700); };
  R.click = {};
  await item('头跟着鼠标'); R.click.follow = (await T.st()).follow; await item('头跟着鼠标');
  await item('显示按键'); R.click.keys = (await T.st()).keys; await item('显示按键');
  await item('鼠标穿透锁定'); R.click.locked = api.S.locked; await item('鼠标穿透锁定');
  await item('逗猫棒'); R.click.wand = (await T.st()).wand; await item('逗猫棒'); R.click.wandOff = (await T.st()).wand;
  await item('换猫时放过场动画'); R.click.clip = (await T.st()).clip;
  await item('布偶猫'); await T.sleep(2500); R.click.cat = (await T.st()).cat; await item('橘猫'); await T.sleep(2500); R.click.catBack = (await T.st()).cat; await item('换猫时放过场动画');
  await item('大小', '中'); R.click.size = (await T.st()).size; await item('大小', '桌宠');
  await item('挪位置', '下一次'); R.click.moving = api.S.moving; api.setMoving(false); await item('挪位置', '放回');
  await item('在别的软件'); R.click.keysOff = { want: api.settings.get('globalKeys'), running: api.hook.running }; await item('在别的软件'); R.click.keysOn = api.hook.running;
  // 页面崩了：1 秒后自己重载
  win.webContents.forcefullyCrashRenderer(); await T.sleep(300); const w0 = Date.now(); await T.until(() => api.S.ready, 8000, '崩了以后重新载好'); R.crashReload = Date.now() - w0;
  // 过场放到一半锁屏：不能卡死
  await T.sleep(1500); const p = api.switchCat('ragdoll'); await T.sleep(2500); api.rest(true); await T.sleep(1500); api.rest(false); R.lockInClip = await Promise.race([p.catch((e) => String(e)), T.sleep(25000).then(() => '超时')]); R.lockInClipState = await T.st();
  // 现在真的鼠标位置（只用来核对"穿透时收不收得到系统的移动事件"，用户没动鼠标就没有数）
  T.mouse.real = true; await T.run(`(() => { const w = CatShell.frame().contentWindow; w.__nat = 0; w.addEventListener('pointermove', (e) => { if (e.isTrusted) w.__nat++; }, true); })()`);
  let ins = 0, lp = null; for (let i = 0; i < 100; i++) { const q = T.screen.getCursorScreenPoint(), z = win.getBounds(); if (lp && (q.x !== lp.x || q.y !== lp.y) && q.x > z.x && q.y > z.y && q.x < z.x + z.width && q.y < z.y + z.height && api.S.ignore) ins++; lp = q; await T.sleep(50); }
  R.nativeWhileIgnoring = { realMovesInside: ins, pageGot: await T.run('CatShell.frame().contentWindow.__nat') };
};
