'use strict';
// 按键整条路：假的监听库发键码 → KeyHook → KeyFeed → 主进程 → 页面的 __tc.keyDown / keyUp → 猫敲
const { table } = require('../src/keymap');
module.exports = async (T) => {
  const R = T.results, { api, lib } = T;
  await T.run(`(() => { const w = CatShell.frame().contentWindow, tc = w.__tc; const c = w.__cnt = { down: 0, up: 0, bad: 0, held: new Set(), modes: {}, typed: 0, events: 0 };
    const d = tc.keyDown, u = tc.keyUp;
    tc.keyDown = (code, k) => { c.down++; if (c.held.has(code)) c.bad++; c.held.add(code); return d(code, k); };
    tc.keyUp = (code) => { c.up++; if (!c.held.delete(code)) c.bad++; return u(code); };
    w.TC.on('key', (e) => { c.events++; if (e.typed) c.typed++; c.modes[e.mode] = (c.modes[e.mode] || 0) + 1; }); })()`);
  R.hookRunning = api.hook.running; R.libStarted = lib.started;
  const kd = (n) => lib.emit('keydown', { type: 4, keycode: n }), ku = (n) => lib.emit('keyup', { type: 5, keycode: n });
  // 1. 敲一下：猫动没动，多久动
  await T.until(async () => (await T.run('CatShell.frame().contentWindow.TC.state().mode')) === 'idle', 12000, '待机'); // 等"鼠标刚动过"过去
  await T.shot('key-before.png');
  const t0 = Date.now(); kd(0x21);
  R.firstPress = { ms: await T.until(async () => (await T.run('CatShell.frame().contentWindow.TC.state().mode')) !== 'idle', 2000, '猫开始敲'), mode: await T.run('CatShell.frame().contentWindow.__tc.state().mode'), unit: await T.run('CatShell.frame().contentWindow.__tc.state().unit || null') };
  R.firstPressWall = Date.now() - t0;
  await T.sleep(130);
  // "显示按键"默认状态：按下后 0.13 秒数键帽（键帽 0.95 秒就淡完了，再晚数开着关着都是 0）。新用户默认关闭，Mac、Windows 都应该是 0
  R.keycapsDefault = await T.run('document.querySelectorAll ? CatShell.frame().contentDocument.querySelectorAll(".keycap").length : -1');
  R.keycapsDefaultOk = R.keycapsDefault === 0;
  if (!R.keycapsDefaultOk) throw new Error('默认不应该显示按键');
  await T.shot('key-press.png'); ku(0x21);
  R.lat = await T.run('CatShell.frame().contentWindow.__tc.state().unit || null');
  await T.sleep(1200);
  // 2. 连喂 1000 下，带系统的自动重复、两键交叠、偶尔的修饰键
  const letters = Object.keys(table).map(Number).filter((n) => /^(Key|Digit|Space|Comma|Period|Enter|Backspace)/.test(table[n]));
  await T.run('Object.assign(CatShell.frame().contentWindow.__cnt, { down: 0, up: 0, bad: 0, events: 0, typed: 0 })');
  let fed = 0, fedUp = 0, rep = 0, prev = null; const t1 = Date.now();
  while (fed < 1000) {
    const n = letters[Math.floor(Math.random() * letters.length)]; if (n === prev) continue;
    kd(n); fed++;
    if (Math.random() < 0.15) { for (let i = 0; i < 5; i++) { kd(n); rep++; } }  // 自动重复：应当被去掉
    if (prev !== null) { ku(prev); fedUp++; }
    prev = n;
    await T.sleep(fed % 100 < 20 ? 1 : 10 + Math.random() * 20);
  }
  ku(prev); fedUp++;
  await T.sleep(800);
  R.thousand = { fedDown: fed, fedUp, repeats: rep, sec: (Date.now() - t1) / 1000, page: await T.run('(() => { const c = CatShell.frame().contentWindow.__cnt; return { down: c.down, up: c.up, bad: c.bad, stillHeld: c.held.size, events: c.events, typed: c.typed }; })()'), feedHeld: api.feed.held.size };
  R.why = await T.run('CatShell.frame().contentWindow.__cnt.modes');
  // 3. 松开丢了：同一个键隔 2.6 秒再按，应当补一个松开再按下
  await T.run('Object.assign(CatShell.frame().contentWindow.__cnt, { down: 0, up: 0, bad: 0 })');
  kd(0x1e); await T.sleep(2700); kd(0x1e); await T.sleep(50); ku(0x1e); await T.sleep(100);
  R.lostUp = await T.run('(() => { const c = CatShell.frame().contentWindow.__cnt; return { down: c.down, up: c.up, bad: c.bad }; })()');
  // 4. 没见过按下的松开、不认识的键码：不传
  await T.run('Object.assign(CatShell.frame().contentWindow.__cnt, { down: 0, up: 0 })');
  ku(0x30); kd(0xffff); ku(0xffff); kd(0); await T.sleep(100);
  R.junk = await T.run('(() => { const c = CatShell.frame().contentWindow.__cnt; return { down: c.down, up: c.up }; })()');
  // 5. 权限被收回 → 停听；给回来 → 又开始；停的时候按着的键补松开
  kd(0x1f); await T.sleep(50); T.trusted = false; await T.sleep(2300);
  R.revoked = { running: api.hook.running, stopped: lib.stopped, held: api.feed.held.size, listeners: lib.listenerCount('keydown') };
  T.trusted = true; await T.sleep(2300); R.regranted = { running: api.hook.running, started: lib.started, listeners: lib.listenerCount('keydown') };
  // 6. 歇着（锁屏）：停听、窗口藏掉；回来：恢复
  api.rest(true); await T.sleep(300); R.locked = { running: api.hook.running, visible: api.S.win.isVisible(), ignore: api.S.ignore };
  const f0 = await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames'); await T.sleep(1500); R.locked.framesIn1500ms = (await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames')) - f0;
  api.rest(false); await T.sleep(500); R.unlocked = { running: api.hook.running, visible: api.S.win.isVisible() };
  // 7. 正式页面不提供历史记录。
  R.noInputHistory = await T.run('["log","events","runEnters","stops"].every(k => !(k in CatShell.frame().contentWindow.__tc))');
  if (!R.noInputHistory) throw new Error('页面仍提供按键历史');
  R.storage = await T.run('Object.keys(localStorage).concat(Object.keys(sessionStorage).map((k) => "session:" + k))');
  // 8. 显示按键开关
  await T.run('__desk.keys(true)'); kd(0x24); await T.sleep(200); R.keycapsOn = await T.run('CatShell.frame().contentDocument.querySelectorAll(".keycap").length'); await T.shot('keycap-on.png'); ku(0x24);
  await T.run('__desk.keys(false)'); await T.sleep(100); kd(0x24); await T.sleep(200); R.keycapsOff = await T.run('CatShell.frame().contentDocument.querySelectorAll(".keycap").length'); ku(0x24);
};
