/* 窗口和猫的尺寸算法：主进程和页面里共用这一份（纯计算）。
 * "锚点" = 橘猫（参考猫）840×800 基础画面的右下角。换大小、换猫、挪窗口，锚点在屏幕上都不动。
 * 窗口比猫大一圈：过场片子、拎起来、逗猫棒、头顶加高、键帽都画在这一圈里；这一圈鼠标是穿透的，不挡后面的窗口。 */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.TCDeskLayout = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const REF = { w: 840, h: 800 };
  const H = { p: 260 * 800 / 840, s: 240, m: 360, l: 520 }; // 各档基础画面的高（和 player.js 的 SIZES / petWidth 一致；tests 里会拿页面实际量到的核对）
  // 每边留多少（按基础画面的宽 / 高的倍数）。过场片子要左 0.786、右 0.119、上 0.119、下 0.006，都盖得住
  const PAD = { left: 0.85, right: 0.60, top: 0.80, bottom: 0.60 };
  const SIZES = ['p', 's', 'm', 'l'];
  function of(size) {
    const k = H[size] ? size : 'p', h = H[k], w = h * REF.w / REF.h;
    const l = Math.ceil(w * PAD.left), r = Math.ceil(w * PAD.right), t = Math.ceil(h * PAD.top), b = Math.ceil(h * PAD.bottom);
    const W = l + Math.ceil(w) + r, HH = t + Math.ceil(h) + b;
    return { size: k, catW: w, catH: h, width: W, height: HH, right: r, bottom: b, left: W - r - w, top: HH - b - h };
  }
  // 锚点（屏幕坐标）→ 窗口矩形
  function bounds(size, anchor) { const o = of(size); return { x: Math.round(anchor.x - (o.width - o.right)), y: Math.round(anchor.y - (o.height - o.bottom)), width: o.width, height: o.height }; }
  function anchorOf(size, b) { const o = of(size); return { x: b.x + o.width - o.right, y: b.y + o.height - o.bottom }; }
  // 把锚点夹回某块屏幕的可用区：猫的基础画面至少留 60% 在屏幕里
  function clamp(size, a, wa) {
    const o = of(size), kx = o.catW * 0.4, ky = o.catH * 0.4;
    const lim = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    return { x: Math.round(lim(a.x, wa.x + o.catW - kx, wa.x + wa.width + kx)), y: Math.round(lim(a.y, wa.y + o.catH - ky, wa.y + wa.height + ky)) };
  }
  // 拎着走：猫的后颈能在窗口里待的框（窗口坐标）。到了框边，窗口跟着走。下边 = 坐着时后颈的高度：往下拖是窗口往下走，猫不会吊到键盘下面去
  function carryBox(size, seatY) { const o = of(size), y0 = o.catH * 0.18; return { x0: o.catW * 0.5, x1: o.width - o.catW * 0.5, y0, y1: Math.max(y0 + 1, Math.min(seatY, o.height - o.catH * 0.6)) }; }
  function home(wa) { return { x: wa.x + wa.width - 24, y: wa.y + wa.height - 12 }; }
  return { of, bounds, anchorOf, clamp, carryBox, home, SIZES, PAD };
});
