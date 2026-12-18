'use strict';
// 页面原有的玩法 + 两只猫 + 四档大小 + 换猫两个方向
const { execFileSync } = require('node:child_process');
module.exports = async (T) => {
  const R = T.results, { api, mouse } = T, win = api.S.win, wc = win.webContents;
  const geom = () => T.run('CatShell.frame().contentWindow.TC.geom().baseRect');
  const I = (js) => T.run(`(() => { const w = CatShell.frame().contentWindow, I = w.__interact; return (${js}); })()`);
  const at = async (fx, fy) => { const g = await geom(); return { x: Math.round(g.left + fx * g.width), y: Math.round(g.top + fy * g.height) }; };
  const mv = (p, mods) => { const b = win.getBounds(); mouse.x = b.x + p.x; mouse.y = b.y + p.y; wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y, modifiers: mods || [] }); };
  async function play(tag) {
    const r = R[tag] = {};
    await T.sleep(2500);
    // 头跟鼠标（鼠标在窗口外面）
    const b = win.getBounds(); mouse.x = b.x - 400; mouse.y = b.y - 300; for (let i = 0; i < 60; i++) { mouse.x += 6; mouse.y += 2; await T.sleep(25); }
    await T.sleep(400); r.follow = await T.run('(() => { const s = CatShell.frame().contentWindow.TC.state(); return { mode: s.mode, head: s.head, arm: s.arm }; })()'); await T.shot(tag + '-look.png');
    await T.sleep(4500);
    // 摸头：真的鼠标移动（窗口内）来回
    const h = await T.run('(() => { const g = CatShell.frame().contentWindow.TC.geom(); return g.head ? [g.head.cx, g.head.cy] : [0.48, 0.25]; })()');
    for (let i = 0; i < 70; i++) { mv(await at(h[0] + 0.1 * Math.sin(i * 0.6), h[1] + 0.02)); await T.sleep(22); }
    r.pet = { stat: await I('I.stats.pets'), mode: await T.run('CatShell.frame().contentWindow.TC.state().mode'), act: await T.run('CatShell.frame().contentWindow.TC.state().act'), ignore: api.S.ignore }; await T.shot(tag + '-pet.png');
    mv({ x: 10, y: 10 }); await T.sleep(3500);
    // 拎起来
    const p = await at(0.5, 0.5); mv(p); await T.sleep(600);
    await T.until(async () => await I('I.hangReady()'), 8000, '吊着的素材');
    wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 }); await T.sleep(80);
    for (let i = 1; i <= 30; i++) { mv({ x: p.x - i * 2, y: p.y - i * 4 }, ['leftButtonDown']); await T.sleep(20); }
    r.hang = { mode: await I('I.hang.mode'), lifts: await I('I.stats.lifts'), ignore: api.S.ignore }; await T.shot(tag + '-hang.png');
    // 拖出窗口：夹住，猫不出窗口
    for (let i = 0; i < 20; i++) { mv({ x: p.x - 60 - i * 40, y: p.y - 120 - i * 30 }, ['leftButtonDown']); await T.sleep(20); }
    await T.sleep(600); r.hangOut = { piv: await I('I.hang.piv && I.hang.piv.map((v) => Math.round(v))'), win: [win.getBounds().width, win.getBounds().height], ignore: api.S.ignore }; await T.shot(tag + '-hang-out.png');
    wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 }); await T.sleep(2500);
    r.drop = { mode: await I('I.hang.mode'), drops: await I('I.stats.drops') };
    mv({ x: 10, y: 10 }); await T.sleep(2500);
    // 逗猫棒
    await T.run('__desk.wand(true)'); const k = await at(0.35, 0.85);
    for (let i = 0; i < 160; i++) { mv({ x: Math.round(k.x + 60 * Math.sin(i * 0.22)), y: Math.round(k.y - 70 + 40 * Math.cos(i * 0.31)) }); await T.sleep(25); if (i === 90) await T.shot(tag + '-wand.png'); }
    r.wand = { on: await I('I.wand.on'), taps: await I('I.stats.taps'), swats: await I('I.stats.swats'), hits: await I('I.stats.tapHits + I.stats.hits') };
    // Esc 放下（全局按键那条路）
    T.lib.emit('keydown', { keycode: 1 }); T.lib.emit('keyup', { keycode: 1 }); await T.sleep(200); r.wandEsc = await I('I.wand.on');
    mv({ x: 10, y: 10 }); await T.sleep(1500);
  }
  async function swap(to, tag) {
    const before = win.getBounds(); const pr = api.switchCat(to);
    await T.sleep(900); R[tag + '-mid'] = await T.run('({ ...CatShell.clip.state(), layer: CatShell.clip.layerRect(), vw: innerWidth, vh: innerHeight })'); await T.shot(tag + '-a.png');
    await T.sleep(1400); await T.shot(tag + '-b.png');
    const r = await pr; const l = await T.run('CatShell.clip.last()'); delete l.shownAt;
    R[tag] = { result: r, clip: l, cur: await T.run('CatShell.current'), keys: (await T.st()).keys, bounds: [before, win.getBounds()].map((b) => [b.x, b.y, b.width, b.height].join(',')) };
    await T.sleep(600); await T.shot(tag + '-done.png');
  }
  await play('orange');
  await swap('ragdoll', 'o2r');
  await play('ragdoll');
  await swap('orange', 'r2o');
  // 四档
  R.sizes = {};
  for (const k of ['s', 'm', 'l', 'p']) { const t = Date.now(); await api.setSize(k); const ms = Date.now() - t; await T.sleep(700); const g = await geom(), o = api.L.of(k), b = win.getBounds(); R.sizes[k] = { ms, base: [g.left, g.top, g.width, g.height].map((v) => +v.toFixed(1)), expect: [o.left, o.top, o.catW, o.catH].map((v) => +v.toFixed(1)), win: [b.x, b.y, b.width, b.height], anchor: api.L.anchorOf(k, b), opacity: win.getOpacity(), page: (await T.st()).size }; await T.shot('size-' + k + '.png'); }
  // 各档的过场：片子那块在不在窗口里
  R.clipBySize = {};
  for (const k of ['m', 'l']) { await api.setSize(k); await T.sleep(500); await swap('ragdoll', 'o2r-' + k); R.clipBySize[k] = R['o2r-' + k].clip; await swap('orange', 'r2o-' + k); }
  // 关掉过场：走叠化
  await api.setSize('p'); await T.run('__desk.clip(false)'); R.noClip = await api.switchCat('ragdoll'); R.noClipLast = (await T.run('CatShell.clip.last()')).reason; await T.run('__desk.clip(true)');
  R.hiddenUi = await T.run('(() => { const d = CatShell.frame().contentDocument; const v = (s) => [...d.querySelectorAll(s)].filter((e) => getComputedStyle(e).display !== "none").length; return { toolbar: v(".toolbar"), main: v("main"), loading: v("#loading"), bodyBg: d.defaultView.getComputedStyle(d.body).backgroundColor, outerBg: getComputedStyle(document.body).backgroundColor }; })()');
  // 菜单
  const m = await api.buildMenu(); R.menu = m.items.map((i) => (i.type === 'separator' ? '——' : i.label + (i.submenu ? ' ▸ ' + i.submenu.items.map((x) => x.label).join(' / ') : '') + (i.checked ? ' ✓' : '') + (i.enabled ? '' : ' (灰)')));
};
