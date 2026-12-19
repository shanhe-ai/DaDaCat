'use strict';
// 哒哒猫桌面外壳：主进程。一个透明小窗口 + 菜单栏图标。
const { app, BrowserWindow, Tray, Menu, nativeImage, screen, ipcMain, powerMonitor, session, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./layout');
const scheme = require('./scheme');
const { KeyFeed, KeyHook } = require('./keys');
const { MacKeyHook } = require('./mackeys');
const { makeGuide } = require('./guide');
const { makeSupport } = require('./support');
const { makeAutostart } = require('./autostart');
const { Settings } = require('./settings');

const MAC = process.platform === 'darwin';
const { languages, translations, validChoice, resolveLanguage, systemLanguages, catLabel } = require('./i18n');
const APP_NAME = '哒哒猫';

function typingcatDir() { // 打成包以后素材在 resources/typingcat；开发时直接读 ../typingcat
  const packed = path.join(process.resourcesPath || '', 'typingcat');
  return fs.existsSync(path.join(packed, 'index.html')) ? packed : path.resolve(__dirname, '../../typingcat');
}

// opts 只给测试用：cursor（假的鼠标位置）、keyLib（假的监听库）、trusted、helper + helperEnv（测试用的听键盘小程序）、openURL、relaunch、guideFocus、bundle、startDrag、watchSettings、userData、root（换素材目录）、query
function start(opts = {}) {
  const S = { win: null, tray: null, ignore: true, ready: false, error: null, hidden: false, resting: false, locked: false, moving: false, drag: null, carry: null, page: null, net: null, quitting: false };
  app.setName(APP_NAME);
  app.setPath('userData', opts.userData || path.join(app.getPath('appData'), 'typingcat-desktop'));
  if (!app.requestSingleInstanceLock()) { opts.onLaunch?.('existing'); app.quit(); return null; }
  scheme.register();
  scheme.hardenSwitches(app);
  if (opts.gpuCanvas !== true) scheme.softwareCanvas(app);
  if (MAC) { app.setActivationPolicy('accessory'); }
  const settings = new Settings(app.getPath('userData'));
  S.locked = settings.get('locked');
  const chooseLanguage = () => resolveLanguage(settings.get('language'), opts.systemLanguages || systemLanguages(app));
  let language = resolveLanguage(settings.get('language'), opts.systemLanguages);
  function setLanguage(value) {
    if (!validChoice(value)) return;
    settings.set('language', value);
    language = chooseLanguage();
    S.tray?.setToolTip(translations[language].title);
    if (S.win && !S.win.isDestroyed()) S.win.setTitle(translations[language].title);
    guide?.refresh();
    sendMode();
  }
  const cursorPoint = opts.cursor || (() => screen.getCursorScreenPoint());

  // ───────── 窗口 ─────────
  const size = () => settings.get('size');
  function anchorNow() {
    const a = settings.get('anchor');
    const wa = a ? screen.getDisplayNearestPoint({ x: Math.round(a.x - 40), y: Math.round(a.y - 40) }).workArea : screen.getPrimaryDisplay().workArea;
    return L.clamp(size(), a || L.home(wa), wa);
  }
  function place() { if (S.win && !S.win.isDestroyed()) S.win.setBounds(L.bounds(size(), anchorNow())); }
  function setIgnore(v) {
    S.ignore = v;
    if (S.win && !S.win.isDestroyed()) S.win.setIgnoreMouseEvents(v); // 不用 forward：窗口外、穿透时的鼠标位置由下面的"看鼠标"给
  }
  const send = (ch, ...a) => { if (S.win && !S.win.isDestroyed() && !S.win.webContents.isCrashed()) S.win.webContents.send(ch, ...a); };
  const run = (js) => S.win.webContents.executeJavaScript(js, true);

  function createWindow() {
    const w = S.win = new BrowserWindow({
      ...L.bounds(size(), anchorNow()), show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, roundedCorners: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, acceptFirstMouse: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      enableLargerThanScreen: true, title: translations[language].title, type: MAC ? 'panel' : undefined,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webviewTag: false, backgroundThrottling: true, devTools: !!opts.devTools }
    });
    w.setAlwaysOnTop(true, 'floating');
    if (MAC) w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true });
    setIgnore(true);
    const wc = w.webContents;
    if (opts.onLaunch) wc.on('did-fail-load', (_e, _code, _message, _url, mainFrame) => {
      if (mainFrame) opts.onLaunch('failed');
    });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('will-frame-navigate', (e) => { if (!e.url.startsWith(scheme.ORIGIN + '/')) e.preventDefault(); });
    wc.on('render-process-gone', (_e, d) => { if (!S.quitting && d.reason !== 'clean-exit') { S.ready = false; setIgnore(true); setTimeout(() => { if (S.win && !S.win.isDestroyed()) load(); }, 1000); } });
    wc.on('did-finish-load', () => sendMode());
    w.on('closed', () => { S.win = null; });
    w.once('ready-to-show', () => { if (!S.hidden && !S.resting) w.showInactive(); });
    load();
  }
  function load() { S.win.loadURL(scheme.URL0 + '?size=' + size() + '&lang=' + language + (opts.query || '')); }
  function sendMode() { send('desk:mode', { language, moving: S.moving, locked: S.locked, hook: hook.running, throttle: opts.throttle !== false, visible: !(S.resting || S.hidden), drag: settings.get('drag'), sound: settings.get('sound'), volume: settings.get('volume') }); }

  // ───────── 看鼠标 ─────────：只读系统的鼠标位置（不用权限）。在窗口里每秒 60 次，动着每秒 30 次，没动每秒 8 次
  const cur = { x: null, y: null, movedAt: 0, sentAt: 0, timer: null };
  function tick() {
    let next = 125;
    try {
      if (S.win && !S.win.isDestroyed() && S.win.isVisible()) {
        const p = cursorPoint(), b = S.win.getBounds(), now = Date.now();
        const inside = p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
        if (S.drag) { dragTo(p); next = 16; }
        else if (S.carry) { carryTo(p); next = 16; }
        else {
          const moved = p.x !== cur.x || p.y !== cur.y;
          if (moved) { cur.x = p.x; cur.y = p.y; cur.movedAt = now; }
          if (moved || (inside && now - cur.sentAt > 200) || (!inside && !S.ignore)) { cur.sentAt = now; send('desk:cursor', p.x - b.x, p.y - b.y, inside, S.locked); }
          if (now - cur.movedAt < 1500) next = inside ? 16 : 33;
        }
      }
    } catch (e) { console.warn('读取鼠标位置失败'); }
    cur.timer = setTimeout(tick, next);
  }

  // ───────── 挪窗口 ─────────
  function dragTo(p) {
    const a = { x: S.drag.a.x + p.x - S.drag.p.x, y: S.drag.a.y + p.y - S.drag.p.y };
    const wa = screen.getDisplayNearestPoint(p).workArea, c = L.clamp(size(), a, wa), b = L.bounds(size(), c);
    S.drag.now = c; S.win.setBounds(b);
  }
  function endDrag() {
    if (!S.drag) return;
    if (S.drag.now) settings.set('anchor', S.drag.now);
    S.drag = null; S.moving = false; sendMode();
  }
  // 拎着走：鼠标把猫带到框边，窗口跟着走。
  // 按在哪个高度就一直隔着那个高度（按肚子拎，横着拖松手后猫还是原来的高度，不会往下沉）；左右的差慢慢收掉（拖出 HAND 这么远收完），不会跳
  const HAND = 160;
  function carryTo(p) {
    const c = S.carry, b = c.b;
    c.far = Math.max(c.far, Math.hypot(p.x - c.p.x, p.y - c.p.y));
    const t = Math.min(1, c.far / HAND), f = 1 - t * t * (3 - 2 * t), q = { x: p.x + c.off.x * f, y: p.y + c.off.y }; // 后颈想在的地方（屏幕坐标）
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), box = c.box;
    const ex = q.x - b.x, ey = q.y - b.y, wx = ex - cl(ex, box.x0, box.x1), wy = ey - cl(ey, box.y0, box.y1);
    let dx = 0, dy = 0;
    if (wx || wy) {
      const a = L.anchorOf(size(), b), n = L.bounds(size(), L.clamp(size(), { x: a.x + wx, y: a.y + wy }, screen.getDisplayNearestPoint(p).workArea));
      dx = n.x - b.x; dy = n.y - b.y;
      if (dx || dy) { c.b = n; c.moved = true; S.win.setBounds(n); }
    }
    send('desk:carry', cl(q.x - c.b.x, box.x0, box.x1), cl(q.y - c.b.y, box.y0, box.y1), dx, dy);
  }
  function endCarry() {
    const c = S.carry; if (!c) return;
    S.carry = null;
    if (c.moved) settings.set('anchor', L.anchorOf(size(), c.b));
    cur.x = null; // 窗口挪过了：下一次看鼠标一定告诉页面
  }
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const soon = () => { clearTimeout(cur.timer); if (cur.timer) cur.timer = setTimeout(tick, 0); }; // 刚抓住：马上看一次鼠标，不等下一拍
  const fromOurs = (e) => !!(S.win && !S.win.isDestroyed() && e.sender === S.win.webContents && e.senderFrame && e.senderFrame.url.startsWith(scheme.ORIGIN + '/'));
  ipcMain.on('desk:hit', (e, v) => { if (fromOurs(e) && !S.drag && !S.carry) setIgnore(S.locked ? true : !v); });
  ipcMain.on('desk:drag', (e, on, x, y) => { if (!fromOurs(e) || S.locked) return; if (on) { const b = S.win.getBounds(); S.drag = { p: num(x) && num(y) ? { x: b.x + x, y: b.y + y } : cursorPoint(), a: L.anchorOf(size(), b), now: null }; soon(); } else endDrag(); });
  ipcMain.on('desk:carry', (e, on, o) => {
    if (!fromOurs(e) || S.locked) return;
    if (!on) { endCarry(); return; }
    if (!o || ![o.x, o.y, o.seatX, o.seatY].every(num)) return;
    const b = S.win.getBounds();
    S.carry = { p: { x: b.x + o.x, y: b.y + o.y }, off: { x: o.seatX - o.x, y: o.seatY - o.y }, box: L.carryBox(size(), o.seatY), b: { x: b.x, y: b.y, width: b.width, height: b.height }, far: 0, moved: false };
    soon();
  });
  ipcMain.on('desk:menu', (e) => { if (fromOurs(e)) popMenu(true); });
  ipcMain.on('desk:ready', (e, info) => {
    if (!fromOurs(e)) return;
    S.ready = info?.ok === true;
    S.error = S.ready ? null : 'assets';
    sendMode();
    if (guide) setTimeout(() => guide.changed(), 1500); // 猫先出来，权限引导后弹
    opts.onLaunch?.(!S.ready ? 'assets' : !listening() ? 'off' : hook.running ? 'ready'
      : hook.perm === false ? 'permission' : hook.error ? 'hook-error' : 'pending');
  });

  // ───────── 全局按键 ─────────
  const feed = new KeyFeed((code, down) => { if (!S.resting && !S.hidden) send('desk:key', code, down); });
  // Mac：自己写的只听不拦的小程序，只要"输入监控"权限。别的系统（和测试里的假监听库）：uiohook-napi
  const hook = MAC && !opts.keyLib ? new MacKeyHook(feed, { helper: opts.helper, env: opts.helperEnv, onChange: () => { sendMode(); if (guide) guide.changed(); } })
    : new KeyHook(feed, { load: opts.keyLib, trusted: opts.trusted || null, onChange: () => sendMode() });
  const permName = () => { const m = /([^/]+)\.app\//.exec(process.execPath); return m ? m[1] : APP_NAME; };
  const listening = () => !S.resting && !S.hidden && settings.get('globalKeys') && opts.noHook !== true;
  const guide = hook instanceof MacKeyHook ? makeGuide({ hook, settings, language: () => language, name: permName, want: () => S.ready && listening(), ensureOn: () => { settings.set('globalKeys', true); syncAwake(); }, openURL: opts.openURL, relaunch: opts.relaunch, focus: opts.guideFocus, bundle: opts.bundle, startDrag: opts.startDrag, watch: opts.watchSettings }) : null;

  // ───────── 歇着 ─────────：锁屏、睡眠、用户点"藏起来"：窗口真的藏掉（页面的画面循环跟着停）、不听键、不看鼠标
  function syncAwake() {
    const off = S.resting || S.hidden;
    hook.set(listening());
    sendMode(); // 藏起来 / 锁屏 / 睡眠：明确告诉页面停，别让它自己猜
    if (!S.win || S.win.isDestroyed()) return;
    if (off) { setIgnore(true); if (S.drag) endDrag(); endCarry(); S.win.hide(); clearTimeout(cur.timer); cur.timer = null; }
    else { if (!S.win.isVisible()) { place(); S.win.showInactive(); S.win.setAlwaysOnTop(true, 'floating'); } if (!cur.timer) tick(); }
  }
  const rest = (on) => { S.resting = on; syncAwake(); };

  // ───────── 换大小 ─────────：先把窗口变透明，挪好、猫换好大小、画了两帧再显示，免得中间闪一下
  async function setSize(k) {
    if (!L.SIZES.includes(k) || k === size() || !S.win) return;
    if ((await run('__desk.state()')).busy) return;
    const a = anchorNow();
    settings.set('anchor', a); settings.set('size', k);
    S.win.setOpacity(0);
    try { S.win.setBounds(L.bounds(k, L.clamp(k, a, screen.getDisplayNearestPoint(a).workArea)));
      await run(`__desk.size(${JSON.stringify(k)}), Promise.race([new Promise((r) => setTimeout(r, 120)), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))]).then(() => 1)`);
    } finally { if (S.win && !S.win.isDestroyed()) S.win.setOpacity(1); }
  }
  async function switchCat(id) { return run(`__desk.switchTo(${JSON.stringify(id)})`); }
  function setLocked(v) { S.locked = !!v; settings.set('locked', S.locked); if (S.locked) setIgnore(true); cur.x = null; sendMode(); }
  function setDrag(v) { settings.set('drag', v === 'pan' ? 'pan' : 'carry'); sendMode(); }
  // 声音：开关和音量记在设置里，页面照着放。打开、换音量时“哒、哒”两下打字声，让人当场听到有多响
  const tryTick = () => setTimeout(() => { if (S.win && !S.win.isDestroyed() && !S.quitting) run('__desk.tick()').catch(() => null); }, 150); // 等页面先收到开关
  function setSound(v) { settings.set('sound', !!v); sendMode(); if (v) tryTick(); }
  function setVolume(k) { if (!['s', 'm', 'l'].includes(k)) return; settings.set('volume', k); sendMode(); if (settings.get('sound')) tryTick(); }
  function setMoving(v) { S.moving = !!v; sendMode(); }
  function goHome() { const wa = screen.getPrimaryDisplay().workArea; settings.set('anchor', L.clamp(size(), L.home(wa), wa)); place(); }

  // ───────── 菜单 ─────────
  const openSupport = makeSupport({
    openURL: opts.openURL || (url => shell.openExternal(url)),
    onFailure: url => {
      if (!S.quitting) dialog.showErrorBox(translations[language].support.openFailed, url);
    }
  });
  const autostart = opts.autostart || makeAutostart(app);
  function loginItem(m) {
    const state = autostart.read();
    const pending = state === 'approval' || state === 'disabled';
    const checked = state === 'on' || pending;
    const info = translations[language].login;
    const label = pending || state === 'error' ? m.autostart + ' · ' + info[state] : m.autostart;
    return {
      id: 'autostart', type: 'checkbox', label, checked,
      click: () => {
        if (S.quitting) return;
        const result = state === 'error' ? 'error' : autostart.set(!checked);
        if (result === 'on' || result === 'off') return;
        if (result === 'approval' || result === 'disabled') {
          return dialog.showMessageBox({ type: 'info', title: m.autostart, message: info[result], detail: info[result + 'Help'] });
        }
        dialog.showErrorBox(m.autostart, result === 'tooLong' ? info.tooLong : MAC ? info.macError : info.winError);
      }
    };
  }
  function keyItems(m) {
    const on = settings.get('globalKeys'), items = [{ label: m.globalKeys, type: 'checkbox', checked: on, click: () => { settings.set('globalKeys', !on); syncAwake(); } }];
    if (on && !hook.running) {
      if (guide && hook.perm === false) items.push({ label: m.permission, click: () => guide.open() });
      else items.push({ label: m.retry, click: () => hook.check() });
    }
    if (guide && !(on && hook.perm === false)) items.push({ label: m.guide, click: () => guide.open() });
    return items;
  }
  function template(st) {
    const m = translations[language].menu;
    const ok = st && st.ready;
    const cats = (st && st.cats) || [];
    const petOn = !!(st && st.petOn); // 撸猫状态（锁定、藏起来时由页面自己收掉）
    return [
      ...(S.error ? [{ label: m.assets, enabled: false }, { label: m.reload, click: () => load() }, { type: 'separator' }] : []),
      ...(cats.length ? cats.map((c) => ({ label: catLabel(language, c), type: 'radio', checked: c.id === st.cat, enabled: !st.busy, click: () => { if (c.id !== st.cat) switchCat(c.id).catch(() => console.warn('换猫失败')); } })) : [{ label: m.loading, enabled: false }]),
      { label: m.clip, type: 'checkbox', checked: !!(st && st.clip), enabled: !!ok, click: () => run(`__desk.clip(${!st.clip})`) },
      { type: 'separator' },
      { label: m.size, submenu: L.SIZES.map((k) => ({ label: m.sizes[k], type: 'radio', checked: k === size(), enabled: !!ok && !st.busy, click: () => { setSize(k).catch(() => console.warn('换大小失败')); } })) },
      { label: m.drag, submenu: [
        { label: m.carry, type: 'radio', checked: settings.get('drag') === 'carry', click: () => setDrag('carry') },
        { label: m.pan, type: 'radio', checked: settings.get('drag') === 'pan', click: () => setDrag('pan') } ] },
      { label: m.move, enabled: !petOn, submenu: [
        { label: m.moveNext, type: 'checkbox', checked: S.moving, enabled: !S.locked && !petOn, click: () => setMoving(!S.moving) },
        { label: m.moveHint.replace('{key}', MAC ? 'Option' : 'Alt'), enabled: false },
        { label: m.home, click: goHome } ] },
      { type: 'separator' },
      { label: m.wand, type: 'checkbox', checked: !!(st && st.wand), enabled: !!(ok && st.hasWand && !st.busy && !S.locked && !petOn), click: () => run(`__desk.wand(${!st.wand})`) },
      // 撸猫（D1）：这只猫有撸猫层才出；逗猫棒开着、拎着、换猫途中、锁定时变灰。页面马上返回，不等趴下的片子
      ...(st && st.petOk ? [{ label: m.pet, type: 'checkbox', checked: petOn, enabled: !!(ok && !st.busy && !st.wand && st.hang === 'off' && !S.locked), click: () => { run(`__desk.pet(${!petOn})`).catch(() => console.warn('撸猫失败')); } }] : []),
      { label: m.follow, type: 'checkbox', checked: !!(st && st.follow), enabled: !!ok, click: () => run(`__desk.follow(${!st.follow})`) },
      { label: m.keys, type: 'checkbox', checked: !!(st && st.keys), enabled: !!ok, click: () => run(`__desk.keys(${!st.keys})`) },
      { label: m.lock, type: 'checkbox', checked: S.locked, click: () => setLocked(!S.locked) },
      { label: m.sound, type: 'checkbox', checked: settings.get('sound'), click: () => setSound(!settings.get('sound')) },
      { label: m.volume, submenu: Object.keys(m.volumes).map((k) => ({ label: m.volumes[k], type: 'radio', checked: settings.get('volume') === k, enabled: settings.get('sound'), click: () => setVolume(k) })) },
      { type: 'separator' },
      ...keyItems(m),
      loginItem(m),
      { label: m.language, id: 'language', submenu: Object.entries({ auto: m.auto, ...languages }).map(([value, label]) => ({
        label, id: 'language-' + value, type: 'radio', checked: settings.get('language') === value, click: () => setLanguage(value)
      })) },
      { type: 'separator' },
      { id: 'support-star', label: m.star, click: () => openSupport('star') },
      { id: 'support-about', label: m.about, submenu: [
        { id: 'support-library', label: m.library, click: () => openSupport('library') },
        { id: 'support-feedback', label: m.feedback, click: () => openSupport('feedback') }
      ] },
      { type: 'separator' },
      { label: S.hidden ? m.show : m.hide, click: () => { S.hidden = !S.hidden; syncAwake(); } },
      { label: m.quit, click: () => app.quit() }
    ];
  }
  async function buildMenu() {
    let st = null;
    if (S.win && !S.win.isDestroyed()) st = await Promise.race([run('window.__desk ? __desk.state() : null').catch(() => null), new Promise((r) => setTimeout(() => r(null), 400))]);
    return Menu.buildFromTemplate(template(st));
  }
  async function popMenu(atCursor) { const m = await buildMenu(); S.lastMenu = m; if (opts.noPopup) return m; if (atCursor && S.win) m.popup({ window: S.win }); else if (S.tray) S.tray.popUpContextMenu(m); return m; }
  function createTray() {
    const dir = path.join(__dirname, '../assets');
    const img = nativeImage.createFromPath(path.join(dir, MAC ? 'trayTemplate.png' : 'tray.png'));
    if (MAC) img.setTemplateImage(true);
    S.tray = new Tray(img); S.tray.setToolTip(translations[language].title);
    S.tray.on('click', () => popMenu(false)); S.tray.on('right-click', () => popMenu(false));
  }

  app.on('second-instance', () => { if (S.hidden) { S.hidden = false; syncAwake(); } goHome(); }); // 再点一次图标：猫回到右下角（找不着猫时用）
  app.on('window-all-closed', (e) => { /* 不退：菜单栏还在 */ });
  app.on('before-quit', () => { S.quitting = true; if (guide) guide.close(); settings.flush(); hook.dispose(); clearTimeout(cur.timer); });
  app.on('web-contents-created', (_e, wc) => wc.on('will-attach-webview', (e) => e.preventDefault()));

  const whenReady = app.whenReady().then(() => {
    language = chooseLanguage();
    S.net = scheme.handle(session.defaultSession, opts.root || typingcatDir());
    Menu.setApplicationMenu(null);
    createTray(); createWindow(); tick(); syncAwake();
    powerMonitor.on('lock-screen', () => rest(true)); powerMonitor.on('unlock-screen', () => rest(false));
    powerMonitor.on('suspend', () => rest(true)); powerMonitor.on('resume', () => rest(false));
    screen.on('display-removed', place); screen.on('display-metrics-changed', place); screen.on('display-added', place);
  });
  return { S, settings, feed, hook, run, setLanguage, setSize, switchCat, setLocked, setMoving, setDrag, setSound, setVolume, guide, goHome, rest, syncAwake, popMenu, buildMenu, place, anchorNow, whenReady, L };
}
module.exports = { start, typingcatDir };
