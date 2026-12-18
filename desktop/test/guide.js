'use strict';
// 权限引导：用测试用的小程序（权限是一个文件在不在），不碰系统权限、不打开系统设置
const fs = require('node:fs'), path = require('node:path');
module.exports = async (T) => {
  const R = T.results, { api } = T, g = api.guide, G = g.G, PERM = path.join(T.out, 'perm'), ASKED = path.join(T.out, 'asked');
  const gjs = (js) => G.win.webContents.executeJavaScript(js, true), st = () => gjs("({ st: document.body.dataset.st, slow: !!document.body.dataset.slow, text: document.body.innerText.split('\\n').filter(Boolean) })");
  const shot = async (n) => fs.writeFileSync(path.join(T.out, n), (await G.win.webContents.capturePage()).toPNG());
  const click = (id) => gjs(`document.getElementById('${id}').click()`), open = () => !!(G.win && !G.win.isDestroyed());
  const GONE = 3200, left = () => ['slowTimer', 'goneTimer', 'showTimer', 'stop'].filter((k) => G[k]).concat(G.timer && !G.timer._destroyed ? ['timer'] : []);
  const menu = async () => (await api.buildMenu()).items.map((i) => i.label).filter((l) => /听|权限|跟着敲/.test(l));
  T.app.on('browser-window-created', (_e, w) => w.setIgnoreMouseEvents(true)); // 用户可能正在用电脑：测试的小窗不理真鼠标
  fs.rmSync(PERM, { force: true }); fs.rmSync(ASKED, { force: true });
  R.第一次打开自己弹 = await T.until(() => open() && G.win.isVisible(), 8000, '小窗'); await T.sleep(700);
  R.窗口 = { 能拿焦点: G.win.isFocusable(), 大小: G.win.getContentSize(), 置顶: G.win.isAlwaysOnTop(), 猫的窗口还是拿不到焦点: !api.S.win.isFocusable() };
  R.一开始 = await st(); await shot('1-一开始.png'); R.菜单_没权限 = await menu();
  R.内容有没有超出 = await gjs('[document.querySelector("main").scrollHeight, document.querySelector("main").clientHeight]');
  // 点"去打开"：大窗换成小板
  const { screen } = T, wa = screen.getPrimaryDisplay().workArea, W = { x: wa.x + 300, y: wa.y + 120, width: 723, height: 631, over: 0 }, B = () => G.win.getBounds(), vis = () => G.win.isVisible();
  const rel = () => { const b = B(); return { 左: b.x - W.x, 离窗口底: W.y + W.height - b.y - b.height, 宽: b.width, 高: b.height, 在右边内容区里: b.x >= W.x + 225 && b.x + b.width <= W.x + W.width && b.y >= W.y && b.y + b.height <= W.y + W.height }; };
  R.没点之前没在看窗口 = T.watching === 0;
  await click('go'); await T.sleep(700);
  R.点去打开 = { 问了系统几次: fs.existsSync(ASKED) ? fs.readFileSync(ASKED, 'utf8').length : 0, 打开的网址: T.opened.slice(), 样子: G.view, 在看窗口: T.watching, 只有一个小窗: require('electron').BrowserWindow.getAllWindows().length === 2, 还没看到系统设置时先不露面: !vis() };
  await T.until(vis, 3000, '小板露面'); const f = B(); R.拿不到位置 = { 状态: await st(), 位置: f, 在屏幕中下方: Math.abs(f.x + f.width / 2 - wa.x - wa.width / 2) < wa.width && f.y > wa.y + wa.height / 2, 能拖: await gjs("getComputedStyle(document.getElementById('icon')).display !== 'none'"), 置顶: G.win.isAlwaysOnTop(), 不抢焦点: !G.win.isFocusable() }; await shot('2-小板-拿不到位置.png');
  T.settingsAt(W); await T.sleep(300); R.贴着 = { ...rel(), 状态: await st() }; await shot('3-小板-贴着.png'); R.贴着.字有没有超出 = await gjs("[...document.querySelectorAll('.big,.mid,.tiny')].filter((e) => e.scrollWidth > e.clientWidth || e.getClientRects().length > 1).length + ' ' + (document.querySelector('.text').scrollHeight <= 122)");
  W.x += 137; W.y += 41; T.settingsAt({ ...W }); await T.sleep(100); R.窗口挪了跟着走 = rel();
  T.settingsAt({ ...W, over: 1 }); await T.sleep(100); { const b = B(); R.上面压着选文件的窗_让到外面 = b.x >= W.x + W.width || b.x + b.width <= W.x || b.y >= W.y + W.height || b.y + b.height <= W.y; } T.settingsAt({ ...W }); await T.sleep(100); R.窗口没了又贴回来 = rel().在右边内容区里;
  T.settingsAt('hidden'); await T.sleep(GONE); R.最小化_小板还在 = open() && G.st === 'wait'; T.settingsAt('lost'); await T.sleep(200); R.小工具坏了_还在还能拖 = open() && (await st()).text.join(' '); T.settingsAt({ ...W }); await T.sleep(100);
  // 拖图标：给出去的是不是这个程序
  await T.until(async () => (await gjs("document.getElementById('img').naturalWidth")) > 0, 5000, '图标'); R.拖 = { 图标多大: await gjs("[document.getElementById('img').naturalWidth, document.getElementById('img').naturalHeight]"), 能拖的是: await gjs("document.getElementById('icon').draggable") };
  R.拖.页面自己没拖 = await gjs("(() => { const e = new DragEvent('dragstart', { bubbles: true, cancelable: true }); document.getElementById('icon').dispatchEvent(e); return e.defaultPrevented; })()"); await T.sleep(200);
  { const n = T.drags.length, r = await gjs("(() => { const r = document.getElementById('icon').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()"), wc = G.win.webContents, ev = (type, dx, dy, o) => wc.sendInputEvent({ type, x: Math.round(r[0] + dx), y: Math.round(r[1] + dy), button: 'left', clickCount: 1, ...o });
    ev('mouseMove', 0, 0, { button: undefined }); ev('mouseDown', 0, 0); for (let i = 1; i <= 10; i++) { ev('mouseMove', 0, -2 * i, { modifiers: ['leftButtonDown'] }); await T.sleep(20); } await T.sleep(200); ev('mouseUp', 0, -20); await T.sleep(200); R.拖.用假鼠标按住图标往上拖 = T.drags.length - n; }
  R.拖.小板被用户挪开过 = G.byHand;
  R.拖.给出去的 = T.drags.map((x) => [x.file, x.icon.isEmpty(), x.icon.getSize()]); R.拖.是真的程序 = fs.existsSync(path.join(T.drags[0].file, 'Contents/Info.plist'));
  { const ex = fs.existsSync; fs.existsSync = (f) => (f === T.drags[0].file ? false : ex(f)); await T.sleep(900); await gjs("document.getElementById('icon').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))"); await T.sleep(1000); R.松错地方程序被挪走 = (await st()).text.slice(-1)[0]; fs.existsSync = ex; await T.sleep(2600); R.放回来以后 = (await st()).text.length; }
  { const { appBundle } = require('../src/guide'), X = '/Contents/MacOS/Electron'; R.程序在哪 = [['/a/out/哒哒猫.app' + X, '/a/out/哒哒猫.app'], ['/a b/x.app/y/哒哒猫.app' + X, '/a b/x.app/y/哒哒猫.app'], ['/n/electron/dist/Electron.app' + X, null], ['/usr/bin/electron', null], ['/private/var/folders/x/T/AppTranslocation/1/d/哒哒猫.app' + X, null]].map(([a, b]) => appBundle(a) === b); R.现在这个程序 = appBundle(); }
  await T.until(async () => (await st()).slow, 26000, '等了很久'); R.中间被挪开过 = G.byHand; R.等了很久 = { ...(await st()), ...rel() }; await shot('4-等了很久.png'); await click('restart'); await T.sleep(200); R.点重开 = T.relaunched;
  const t = Date.now(); fs.writeFileSync(PERM, ''); await T.until(() => api.hook.running, 4000, '开始听'); R.开了开关多久开始听 = Date.now() - t; await T.sleep(300); R.好了 = { ...(await st()), 样子: G.view, 还在看窗口: T.watching, 剩下的定时器: left() }; await shot('5-好了.png'); R.菜单_有权限 = await menu();
  R.几秒后自己关 = await T.until(() => !open(), 9000, '自己关'); R.关了以后剩下的 = left(); R.设置 = JSON.parse(JSON.stringify(api.settings.data));
  // 真的一条路走到底：小程序说按下 → 页面的猫敲
  await T.run(`(() => {
    const tc = CatShell.frame().contentWindow.__tc;
    const expected = ['+KeyG', '-KeyG', '+ShiftLeft', '-ShiftLeft'];
    const d = tc.keyDown, u = tc.keyUp;
    const seen = window.testKeyMatch = { matched: true, count: 0 };
    const check = x => { if (x !== expected[seen.count++]) seen.matched = false; };
    tc.keyDown = (c, k) => { check('+' + c); return d(c, k); };
    tc.keyUp = c => { check('-' + c); return u(c); };
  })()`);
  await T.until(async () => (await T.run('CatShell.frame().contentWindow.TC.state().mode')) === 'idle', 15000, '待机');
  const k = (ty, kc, fl) => api.hook.child.stdin.write(`k ${ty} ${kc} ${(fl || 0).toString(16)} 0\n`);
  const t1 = Date.now(); k(10, 5); R.敲一下 = { 多久: await T.until(async () => (await T.run('CatShell.frame().contentWindow.TC.state().mode')) !== 'idle', 2000, '猫敲'), 墙钟: Date.now() - t1 }; k(11, 5); k(12, 56, 0x20002); k(12, 56, 0); await T.sleep(300); R.页面收到 = await T.run('window.testKeyMatch');
  // 菜单还能叫出来：已经开好 → 直接"好了"；之后权限被收回 → 变回要开
  g.open(); await T.sleep(900); R.开好以后再叫出来 = (await st()).st; fs.unlinkSync(PERM); await T.until(() => !api.hook.running, 5000, '停听'); await T.sleep(200); R.收回权限 = { 小窗: (await st()).st, 菜单: await menu() };
  await click('later'); await T.sleep(300); R.点以后再说 = { 还开着: open(), 记住了: api.settings.get('guideLater') };
  g.changed(); api.rest(true); await T.sleep(400); R.锁屏小程序退了 = !api.hook.child; api.rest(false); await T.sleep(2500); R.以后再说以后没再弹 = !open();
  (await api.buildMenu()).items.find((i) => /权限/.test(i.label)).click(); await T.sleep(900); R.菜单叫出来 = (await st()).st; G.win.close(); await T.sleep(300); R.点红叉关掉 = { 关了: !open(), 记住了: api.settings.get('guideLater') };
  // 用户关了系统设置 / 点了小板的叉：当成"等你有空再弄"，菜单还能叫出来，什么都不剩
  const board = async () => { api.settings.set('guideLater', false); g.open(); await T.sleep(700); await click('go'); await T.sleep(1800); };
  await board(); T.settingsAt('none'); await T.sleep(GONE); R.系统设置还没开出来_不算关 = open(); T.settingsAt({ ...W }); await T.sleep(200); T.settingsAt('none'); await T.sleep(1000); T.settingsAt({ ...W }); await T.sleep(GONE); R.关了马上又开_不算 = open(); T.settingsAt('none'); await T.sleep(GONE);
  R.关了系统设置 = { 小板没了: !open(), 记住了: api.settings.get('guideLater'), 不再等: api.settings.get('guideWaiting') === false, 在看窗口: T.watching, 剩下的: left(), 菜单: await menu() };
  await board(); g.open(); await T.sleep(300); R.小板开着时从菜单再叫 = G.view; await click('x'); await T.sleep(300); R.点叉 = { 小板没了: !open(), 记住了: api.settings.get('guideLater'), 在看窗口: T.watching, 剩下的: left(), 窗口数: require('electron').BrowserWindow.getAllWindows().length };
  // 重开以后接着等，系统设置正好开在别的页：小板要给"打开系统设置"的按钮
  api.settings.set('guideLater', false); g.open('wait'); await T.sleep(700); T.settingsAt({ ...W }); await T.sleep(300); R.重开以后接着等 = { 状态: (await st()).text.slice(-2), ...rel() }; await shot('6-重开以后接着等.png'); await click('again'); await T.sleep(700); T.settingsAt({ ...W }); await T.sleep(300); R.重开以后接着等.点了以后 = (await st()).text.slice(-1)[0]; await click('x'); await T.sleep(300);
  // 等开关的时候程序被重开（系统要求重开）：重开后权限有了也说一声
  api.settings.set('guideWaiting', true); api.settings.set('guideLater', false); const { makeGuide } = require('../src/guide'); let g2hook = { perm: true, permitted: true, running: true, check() {}, ask() {} };
  require('electron').ipcMain.removeAllListeners('guide:act'); const g2 = makeGuide({ hook: g2hook, settings: api.settings, name: () => '哒哒猫', want: () => true, ensureOn() {}, openURL() {}, relaunch() {}, focus: false, watch: () => () => {} }); g2.changed(); await T.sleep(1000); R.重开以后 = { 弹了: !!g2.G.win, 状态: g2.G.st, 等着的记号清了: api.settings.get('guideWaiting') === false }; g2.close();
  // 引导小窗联网、乱跳
  g.open(); await T.sleep(800); R.小窗连外网 = await gjs("Promise.all(['https://example.com/','http://127.0.0.1:5183/'].map((u) => fetch(u, { mode: 'no-cors' }).then(() => '连上了', () => '拦住')))"); g.close();
  const pid = api.hook.child && api.hook.child.pid; api.settings.set('globalKeys', false); api.syncAwake(); await T.sleep(500); R.关掉跟着敲_小程序退了 = !api.hook.child && (() => { try { process.kill(pid, 0); return false; } catch (e) { return true; } })();
};
