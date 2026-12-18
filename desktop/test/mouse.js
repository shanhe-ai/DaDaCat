'use strict';
// 鼠标穿透：假的鼠标位置 → 看窗口当时是不是穿透；再问系统"这一点点下去会落到哪个窗口"（NSWindow.windowNumberAtPoint，不用权限）
const { execFileSync } = require('node:child_process');
module.exports = async (T) => {
  const R = T.results, { api, mouse } = T; const win = api.S.win;
  const num = +win.getMediaSourceId().split(':')[1];
  const primaryH = T.screen.getPrimaryDisplay().bounds.height;
  const os = (x, y) => { try { return +execFileSync('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); $.NSApplication.sharedApplication; String($.NSWindow.windowNumberAtPointBelowWindowWithWindowNumber($.NSMakePoint(${x}, ${primaryH - y}), 0))`], { encoding: 'utf8' }).trim(); } catch (e) { return String(e.message).slice(0, 80); } };
  R.windowNumber = num; R.points = {};
  const go = async (name, fx, fy) => { // fx、fy：基础画面的比例坐标
    const g = await T.run('CatShell.frame().contentWindow.TC.geom().baseRect'), b = win.getBounds();
    mouse.x = Math.round(b.x + g.left + fx * g.width); mouse.y = Math.round(b.y + g.top + fy * g.height);
    await T.sleep(350);
    const alpha = await T.run(`CatShell.frame().contentWindow.TC.alphaAt({ x: ${fx}, y: ${fy} })`);
    const o = os(mouse.x, mouse.y);
    const r = R.points[name] = { at: [mouse.x, mouse.y], alpha: alpha === null ? null : +alpha.toFixed(2), ignore: api.S.ignore, osHitsOurWindow: o === num, hit: (await T.st()).hit };
    return r;
  };
  await T.sleep(1500);
  await go('猫外-左边空白', -0.4, 0.5);
  await go('猫-身子', 0.5, 0.55);
  await go('猫外-头左上角', 0.12, 0.1);
  await go('键盘-空格', 0.35, 0.93);
  await go('猫外-窗口最上面', 0.5, -0.6);
  await go('鼠标（道具）', 0.9, 0.9);
  await go('猫外-右上', 0.95, 0.2);
  await go('窗口外面很远', -5, -2);
  await go('猫-头', 0.48, 0.25);
  // 锁定
  api.setLocked(true); await T.sleep(400); R.locked = { onHead: api.S.ignore, os: os(mouse.x, mouse.y) === num };
  api.setLocked(false); await T.sleep(400); R.unlocked = { onHead: api.S.ignore };
  // 判定误差：沿一行 1 像素 1 像素走，找穿透切换的位置，和"不透明度过 0.35"的位置差多少；再扫整张看判错的点
  R.edge = await T.run(`(() => { const w = CatShell.frame().contentWindow, c = w.document.getElementById('cat'), r = c.getBoundingClientRect(); const x2 = c.getContext('2d'); const id = x2.getImageData(0, 0, c.width, c.height).data; const sx = c.width / r.width;
    let maxOut = 0, nOut = 0, miss = 0, solid = 0;
    const a = (px, py) => px < 0 || py < 0 || px >= c.width || py >= c.height ? 0 : id[(py * c.width + px) * 4 + 3] / 255;
    for (let y = 1; y < r.height; y += 3) for (let x = 1; x < r.width; x += 3) { const px = Math.round(x * sx), py = Math.round(y * sx); let m = 0, d = 99;
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const v = a(px + i, py + j); if (v > m) m = v; if (v >= 0.35) d = Math.min(d, Math.hypot(i, j)); }
      const here = a(px, py) >= 0.35, hit = m >= 0.35; if (here) { solid++; if (!hit) miss++; } else if (hit) { nOut++; maxOut = Math.max(maxOut, d / sx); } }
    return { '猫上判成穿透的点': miss, '猫上的点': solid, '猫外判成猫的点': nOut, '最多多出几个屏幕点': +maxOut.toFixed(2) }; })()`);
  // 穿透切换要多久：从猫外跳到猫上
  const b = win.getBounds(), g = await T.run('CatShell.frame().contentWindow.TC.geom().baseRect');
  const on = { x: Math.round(b.x + g.left + 0.5 * g.width), y: Math.round(b.y + g.top + 0.55 * g.height) }, off = { x: on.x - 200, y: on.y };
  const lat = [];
  for (let i = 0; i < 12; i++) { mouse.x = off.x - i; mouse.y = off.y; await T.until(async () => api.S.ignore, 2000, '穿透'); await T.sleep(300); mouse.x = on.x + i; mouse.y = on.y; const t = Date.now(); while (api.S.ignore && Date.now() - t < 1000) await T.sleep(2); lat.push(Date.now() - t); }
  R.switchMs = lat;
  // 逗猫棒开着：整个窗口有效；放下：恢复
  mouse.x = b.x + 20; mouse.y = b.y + 20; await T.sleep(300); R.beforeWand = api.S.ignore;
  await T.run('__desk.wand(true)'); await T.sleep(400); R.wandCorner = { ignore: api.S.ignore, os: os(mouse.x, mouse.y) === num };
  await T.run('__desk.wand(false)'); await T.sleep(400); R.afterWand = { ignore: api.S.ignore };
  // 挪窗口：模拟按住 Option 拖
  const wc = win.webContents, p0 = { x: on.x - b.x, y: on.y - b.y };
  mouse.x = on.x; mouse.y = on.y; await T.sleep(400);
  wc.sendInputEvent({ type: 'mouseDown', x: p0.x, y: p0.y, button: 'left', clickCount: 1, modifiers: ['alt'] }); await T.sleep(100);
  R.dragging = !!api.S.drag;
  for (let i = 1; i <= 20; i++) { mouse.x = on.x - i * 15; mouse.y = on.y - i * 8; await T.sleep(16); }
  await T.sleep(80); const b2 = win.getBounds();
  wc.sendInputEvent({ type: 'mouseUp', x: p0.x, y: p0.y, button: 'left', clickCount: 1, modifiers: ['alt'] }); await T.sleep(700);
  R.drag = { from: [b.x, b.y], to: [b2.x, b2.y], moved: [b2.x - b.x, b2.y - b.y], size: [b2.width, b2.height], still: !!api.S.drag, anchor: api.settings.get('anchor'), hangMode: (await T.st()).hang };
  R.savedFile = JSON.parse(require('node:fs').readFileSync(api.settings.file, 'utf8'));
  // 四个角都夹得住
  R.clamps = [['左上', -9999, -9999], ['右下', 9999, 9999]].map(([n, x, y]) => [n, api.L.clamp('p', { x, y }, T.screen.getPrimaryDisplay().workArea)]);
  api.goHome(); await T.sleep(200); R.home = win.getBounds();
};
