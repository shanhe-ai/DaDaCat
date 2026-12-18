'use strict';
// 拖猫：两种方式、两只猫、桌宠和中档；往右 / 往下 / 往上 / 拖到屏幕边；松手以后的状态和位置。假鼠标。TC_DCATS、TC_DSIZES 可以只跑一部分
module.exports = async (T) => {
  const R = T.results, { api, mouse } = T, win = api.S.win, wc = win.webContents;
  const I = (js) => T.run(`(() => { const w = CatShell.frame().contentWindow, I = w.__interact; return (${js}); })()`);
  const geom = () => T.run('CatShell.frame().contentWindow.TC.geom().baseRect');
  const wa = T.screen.getPrimaryDisplay().workArea;
  const sb = T.screen.getPrimaryDisplay().bounds, put = (x, y) => { mouse.x = Math.max(sb.x, Math.min(sb.x + sb.width - 1, Math.round(x))); mouse.y = Math.max(sb.y, Math.min(sb.y + sb.height - 1, Math.round(y))); }; // 真鼠标出不了屏幕
  const fix = (v) => T.run(`CatShell.frames().forEach((f) => { f.contentWindow.__deskCat.fixLost = ${v}; })`); // 窗口从真鼠标底下走过时，系统会发真的移动事件（没按着键）：测试时别让它当成松手
  const real = (type, btn) => { const b = win.getBounds(); wc.sendInputEvent({ type, x: mouse.x - b.x, y: mouse.y - b.y, button: 'left', clickCount: 1, modifiers: btn ? ['leftButtonDown'] : [] }); };
  const snap = async () => ({ hang: await I('I.hang.mode'), lifts: await I('I.stats.lifts'), drops: await I('I.stats.drops'), pets: await I('I.stats.pets'), state: await I('I.hang.state'), cat: await T.run('(() => { const c = CatShell.frame().contentWindow.__deskCat; return [c.down, c.dragging, c.carrying]; })()'), main: [!!api.S.drag, !!api.S.carry] });
  const anchor = () => api.L.anchorOf(api.settings.get('size'), win.getBounds());
  // 拖一次：从猫的 (fx, fy) 按下，走到 +dx、+dy，松手
  async function drag(name, fx, fy, dx, dy, o = {}) {
    await T.until(async () => (await I('I.hang.mode')) === 'off', 6000, '上一次落稳');
    const g = await geom(), b = win.getBounds(); put(b.x + g.left + fx * g.width, b.y + g.top + fy * g.height);
    await T.sleep(350); real('mouseMove'); await T.sleep(60);
    if (!o.noLoad) await T.until(() => I('I.hangReady()'), 10000, '吊着的素材').catch(() => {});
    await fix(false);
    const a0 = anchor(), s0 = await snap(), x0 = mouse.x, y0 = mouse.y, n = o.steps || 30;
    real('mouseDown'); await T.sleep(60);
    const rp = () => JSON.stringify(T.screen.getCursorScreenPoint()), rp0 = rp(); let maxJump = 0, lastPiv = null, shiftSeen = 0, out = 0, maxTh = 0, worst = 0;
    for (let i = 1; i <= n; i++) {
      const t = i / n; put(x0 + dx * t, y0 + dy * t); real('mouseMove', true); await T.sleep(16);
      if (i % 3 === 0) { const h = await I('({ m: I.hang.mode, p: I.hang.piv, th: I.hang.th })'), w = win.getBounds();
        if (h.p) { const sx = w.x + h.p[0], sy = w.y + h.p[1]; if (lastPiv) maxJump = Math.max(maxJump, Math.hypot(sx - lastPiv[0], sy - lastPiv[1])); lastPiv = [sx, sy]; maxTh = Math.max(maxTh, Math.abs(h.th)); } }
    }
    await T.sleep(500);
    const mid = await snap(), a1 = anchor(), piv = await I('I.hang.piv'), w1 = win.getBounds(), box = api.L.carryBox(api.settings.get('size'), await I('I.seatScruff()[1]'));
    if (o.shot) await T.shot(o.shot);
    real('mouseUp'); await T.sleep(60); const rel = await snap(); await T.sleep(o.rest || 1200);
    const end = await snap(), a2 = anchor(); await T.sleep(500);
    R[name] = { 鼠标走了: [dx, dy], 窗口走了: [a1.x - a0.x, a1.y - a0.y], 拖着时: mid.hang, 主进程: mid.main, 猫页: mid.cat, 拎了几次: mid.lifts - s0.lifts, 摸头几次: end.pets - s0.pets,
      后颈离鼠标: piv && [Math.round(w1.x + piv[0] - mouse.x), Math.round(w1.y + piv[1] - mouse.y)], 后颈在窗口: piv && piv.map(Math.round), 框: [box.x0, box.x1, box.y0, box.y1].map(Math.round), 后颈一步最多走: Math.round(maxJump), 最大摆角: +(maxTh * 57.3).toFixed(1),
      松手后: end.hang, 落地几次: end.drops - s0.drops, 松手后窗口又动: [a2.x - a1.x, a2.y - a1.y], 记住的位置对: JSON.stringify(api.settings.get('anchor')) === JSON.stringify(a2), 收尾: [end.cat, end.main], ...(rp() !== rp0 ? { 真鼠标动过: true } : {}) };
    if (!R[name].记住的位置对 && a2.x === a0.x && a2.y === a0.y) R[name].记住的位置对 = '窗口没动，不用记';
    T.say(name, JSON.stringify(R[name]));
  }
  const center = async () => { api.settings.set('anchor', { x: wa.x + wa.width / 2 + 100, y: wa.y + wa.height / 2 + 150 }); api.place(); await T.sleep(300); };
  for (const cat of (process.env.TC_DCATS || 'orange,ragdoll').split(',')) {
    if ((await T.run('CatShell.current')) !== cat) { await T.run('__desk.clip(false)'); await api.switchCat(cat); await T.run('__desk.clip(true)'); await T.sleep(1500); }
    for (const size of (process.env.TC_DSIZES || 'p,m').split(',')) {
      await api.setSize(size); await T.sleep(800);
      for (const mode of ['carry', 'pan']) {
        api.setDrag(mode); await T.sleep(100); const t = `${cat}-${size}-${mode}-`;
        await center(); await drag(t + '右300', 0.45, 0.5, 300, 0, { shot: t + 'right.png' });
        await center(); await drag(t + '下250', 0.45, 0.5, 0, 250, { shot: t + 'down.png' });
        await center(); await drag(t + '上300', 0.45, 0.5, 0, -300, { shot: t + 'up.png' });
        await center(); await drag(t + '左上一下子', 0.45, 0.5, -200, -150, { steps: 2 });
        await center(); await drag(t + '拖到左上角外', 0.45, 0.5, -3000, -3000, { steps: 60, shot: t + 'corner.png' });
        await center(); await drag(t + '拖到右下角外', 0.45, 0.5, 3000, 3000, { steps: 60 });
        await center(); await drag(t + '按头拖右300', 0.48, 0.25, 300, 0);
        await center(); await drag(t + '按键盘拖右300', 0.35, 0.93, 300, 0);
        await center(); await drag(t + '没拖动（4 像素）', 0.45, 0.5, 4, 0, { steps: 4 });
      }
    }
  }
  // 不能拖的时候
  await api.setSize('p'); await center();
  for (const mode of ['carry', 'pan']) { api.setDrag(mode);
    await T.run('__desk.wand(true)'); await T.sleep(300); await drag('逗猫棒开着-' + mode, 0.45, 0.5, 200, 0, { noLoad: true, steps: 15 }); await T.run('__desk.wand(false)'); await T.sleep(1500);
    api.setLocked(true); await T.sleep(300); await drag('锁定-' + mode, 0.45, 0.5, 200, 0, { noLoad: true, steps: 15 }); api.setLocked(false); await T.sleep(300);
    const to = (await T.run('CatShell.current')) === 'orange' ? 'ragdoll' : 'orange', pr = api.switchCat(to); await T.sleep(1500);
    const a0 = anchor(), b = win.getBounds(), g = await geom(); put(b.x + g.left + g.width * 0.45, b.y + g.top + g.height * 0.5); real('mouseDown'); for (let i = 0; i < 15; i++) { put(mouse.x + 12, mouse.y); real('mouseMove', true); await T.sleep(16); } const m = await snap(); real('mouseUp'); await T.sleep(200);
    const a1 = anchor(); R['换猫途中-' + mode] = { 窗口走了: [a1.x - a0.x, a1.y - a0.y], 主进程: m.main, 猫页: m.cat }; await pr; await T.sleep(1500);
  }
  // 拖着的时候锁屏：收干净
  for (const mode of ['carry', 'pan']) { api.setDrag(mode); await center(); const g = await geom(), b = win.getBounds(); put(b.x + g.left + 0.45 * g.width, b.y + g.top + 0.5 * g.height); await T.sleep(300); real('mouseMove'); await T.sleep(800); real('mouseDown'); await T.sleep(60);
    for (let i = 0; i < 20; i++) { put(mouse.x + 10, mouse.y); real('mouseMove', true); await T.sleep(16); }
    const m = await snap(); api.rest(true); await T.sleep(400); const f0 = await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames'); await T.sleep(1000); const fr = (await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames')) - f0; const r1 = await snap(); api.rest(false); await T.sleep(2500); R['拖着锁屏-' + mode] = { 拖着: [m.hang, m.cat, m.main], 锁着: [r1.hang, r1.cat, r1.main, '一秒画 ' + fr], 回来: (({ hang, cat, main }) => [hang, cat, main])(await snap()) }; }
  // 松手那一下没收到：下一次移动时补上
  api.setDrag('pan'); await center(); await fix(true); { const g = await geom(), b = win.getBounds(); put(b.x + g.left + 0.45 * g.width, b.y + g.top + 0.5 * g.height); await T.sleep(300); real('mouseMove'); real('mouseDown'); await T.sleep(60); for (let i = 0; i < 10; i++) { put(mouse.x + 10, mouse.y); real('mouseMove', true); await T.sleep(16); } const m = await snap(); put(mouse.x + 5, mouse.y); real('mouseMove', false); await T.sleep(200); R.松手没收到 = { 拖着: m.main, 补上以后: (await snap()).main, 猫页: (await snap()).cat }; real('mouseUp'); }
};
