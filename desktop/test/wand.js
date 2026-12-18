'use strict';
// 逗猫棒：把羽毛垂到键盘上小幅慢晃，猫应当扑
module.exports = async (T) => {
  const R = T.results, { api, mouse } = T, win = api.S.win, wc = win.webContents;
  const I = (js) => T.run(`(() => { const w = CatShell.frame().contentWindow, I = w.__interact; return (${js}); })()`);
  for (const cat of ['orange', 'ragdoll']) {
    if (cat === 'ragdoll') { await T.run('__desk.clip(false)'); await api.switchCat('ragdoll'); await T.run('__desk.clip(true)'); }
    await T.sleep(1500); await T.run('__desk.wand(true)');
    const b = win.getBounds(); const g = await T.run('CatShell.frame().contentWindow.TC.geom().baseRect');
    let x = g.left + 0.7 * g.width, y = g.top + 0.65 * g.height, shot = false; const t0 = Date.now();
    while (Date.now() - t0 < 14000) {
      const s = (Date.now() - t0) / 1000; // 棒尖在手的左上 (−0.223, −0.356) 个画面宽，羽毛再往下垂 0.55：手放在目标右上一点，小幅慢晃
      x = g.left + 0.4 * g.width + 0.223 * g.width + 26 * Math.sin(s * 3.6); y = g.top + 0.86 * g.height - 0.194 * g.width + 6 * Math.sin(s * 2.1);
      mouse.x = Math.round(b.x + x); mouse.y = Math.round(b.y + y); wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
      await T.sleep(25);
      if (!shot && (await I('I.wand.job && I.wand.job.kind')) === 'tap') { await T.sleep(150); await T.shot('wand-' + cat + '.png'); shot = true; }
    }
    R[cat] = { taps: await I('I.stats.taps'), tapHits: await I('I.stats.tapHits'), swats: await I('I.stats.swats'), wiggles: await I('I.stats.wiggles'), holds: await I('I.stats.holds'), ignore: api.S.ignore };
    // 右键点猫 → 菜单；菜单里放下
    wc.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 }); await T.sleep(600);
    R[cat].menuPopped = !!api.S.lastMenu; api.S.lastMenu = null;
    await T.run('__desk.wand(false)'); await T.sleep(600);
  }
};
