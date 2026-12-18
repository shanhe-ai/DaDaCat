/* 哒哒猫 · 弹键帽 v7（正式页用这一份；试玩页的 keypop.next.js 停在 v6，已经没有页面载它；更早的见 keypop.v5.js）
 * v7：样子和动法整个重做——白色真键帽，冒在按下的那个键上方；按得快时旧的退到后面、越旧越淡越小，像残影。
 *   v4 那套"飞到猫头两侧排队"（原先只在网址加 ?popat=0 时才走）去掉了。其余照旧：TCKeyMap（键 → 键盘面位置、归哪只爪）、
 *   清单 keyboard.keys / quad 的换算、开关（?keys=、右上角"显示按键"、localStorage 的 typingcat.keys）。
 * 按哪个键，就从猫键盘上那个键的位置冒出对应的键帽，浮到键盘上沿上面。DOM 元素，放在和猫的 canvas 同位置同大小的叠层 #keypop 里。
 * 生命周期完全由 step(dt 毫秒) 驱动（player.js 的 step 会调它），不靠真实时间 / CSS 动画，所以自测可以把时间推到任意处。
 * 省：最多 6 个键帽元素、用完回收着再用；step 里只改 transform 和 opacity、不读尺寸；没有键帽时 step 什么都不做。
 * 位置都用"帧的比例坐标"（0–1），渲染时换算到 canvas 的 CSS 尺寸。
 * 隐私：按下的键只在屏幕上闪一下就没了——不存、不记日志、不发出去（这个文件不联网）。但屏幕上看得见按了什么键，
 *   所以默认关闭，右上角或桌面版菜单可手动开启。共享屏幕、录屏、输入密码前请关闭。
 */
(function () {
  'use strict';

  // ───────────────────────── 可调的数 ─────────────────────────
  const CONFIG = {
    // 大小：键帽高 = 猫显示高度 × 比例，夹在两头之间。"猫显示高度"按键盘上沿的宽度反推（= 宽 ÷ kbPerHeight，橘猫的比例）：
    //   各只猫画面留白不同，键盘摆得一样大，保证同一档的键帽大小一致（桌宠 26、小 25、中 38、大 55 像素）
    capHeightRatio: 0.105,
    kbPerHeight: 0.599,
    minCapHeight: 22,
    maxCapHeight: 58,
    // 一个键帽的一生（毫秒，从按下算起）
    flyMs: 110,        // 从键上飞到"浮起来的那条线"，同时从小变大、淡入
    popMs: 70,         // 飞到后轻轻弹回原大小
    holdUntilMs: 450,  // 停到这时开始淡出（停着时慢慢往上飘一点）
    lifeMs: 950,       // 淡完
    startScale: 0.55,
    overshoot: 1.06,
    outScale: 0.94,
    // 位置（都是键帽高的倍数）
    lift: 0.75,        // 浮起来的那条线：键盘上沿往上这么多（量键帽中心）
    holdDrift: 0.10,   // 停着时往上飘
    outDrift: 0.35,    // 淡出时再往上飘
    jitterX: 0.10,     // 每次按下的固定小错位（按序号定，不用随机数）：连按同一个键能露出后面那个的边
    jitterY: 0.06,
    // 残影
    ghostDim: 0.66,    // 每新来一个，旧的再淡到原来的这么多倍
    ghostShrink: 0.97, // 同时再小一点
    ghostRise1: 0.55,  // 同时往后退（往上挪）：第一层（刚被顶下去那个）这么多个键帽高——主键区相邻的键只隔十几个像素，
    ghostRise: 0.25,   //   不退就把字整个盖住了；第二层起每层再退这么多
    ghostRiseCap: 4,   // 退到第几层为止（再往上就爬到猫嘴上了；最旧那层本来就快淡没了）
    ghostMs: 90,       // 这一下变淡用多久
    maxCaps: 6,        // 键帽元素最多几个（含正在淡走的那个）
    evictMs: 140,      // 到了上限，最旧的在这么多毫秒里淡掉
    // 减少动态效果时：不飞、不弹、不飘，只淡入淡出
    rmInMs: 120,
    rmOutMs: 300,
    reduceMotion: null,     // null = 跟系统 prefers-reduced-motion；true / false = 强制（自测用）
    keyboard: { x0: 0.13, x1: 0.88, yTop: 0.71, yBottom: 0.87 }, // manifest 没写 keyboard 时用
    // 宽键按比例加宽（键帽宽 = 高 × 数）；没写的是 1
    units: {
      Space: 2.2, Enter: 1.8, NumpadEnter: 1.8, Backspace: 1.8, Tab: 1.5, ShiftLeft: 2, ShiftRight: 2,
      CapsLock: 1.6, Delete: 1.4, Escape: 1.3
    },
    unitsMulti: 1.3         // 多字符的标签（esc、F10）
  };

  // 固定的小错位表（相邻两下一左一右），[横, 竖] 是 jitterX / jitterY 的倍数
  const JITTER = [[-1, 0.5], [0.8, -1], [-0.5, 1], [1, -0.2], [-0.8, -0.7], [0.6, 0.9]];

  // ───────────────────────── 键盘配列（ANSI 60%）─────────────────────────
  // 每行：[code, 键宽(u)]；每行合计 15u。第 5 行没有的键（方向键、F 键、Delete…）从键盘右上角出。
  const ROWS = [
    [['Backquote', 1], ['Digit1', 1], ['Digit2', 1], ['Digit3', 1], ['Digit4', 1], ['Digit5', 1], ['Digit6', 1], ['Digit7', 1], ['Digit8', 1], ['Digit9', 1], ['Digit0', 1], ['Minus', 1], ['Equal', 1], ['Backspace', 2]],
    [['Tab', 1.5], ['KeyQ', 1], ['KeyW', 1], ['KeyE', 1], ['KeyR', 1], ['KeyT', 1], ['KeyY', 1], ['KeyU', 1], ['KeyI', 1], ['KeyO', 1], ['KeyP', 1], ['BracketLeft', 1], ['BracketRight', 1], ['Backslash', 1.5]],
    [['CapsLock', 1.75], ['KeyA', 1], ['KeyS', 1], ['KeyD', 1], ['KeyF', 1], ['KeyG', 1], ['KeyH', 1], ['KeyJ', 1], ['KeyK', 1], ['KeyL', 1], ['Semicolon', 1], ['Quote', 1], ['Enter', 2.25]],
    [['ShiftLeft', 2.25], ['KeyZ', 1], ['KeyX', 1], ['KeyC', 1], ['KeyV', 1], ['KeyB', 1], ['KeyN', 1], ['KeyM', 1], ['Comma', 1], ['Period', 1], ['Slash', 1], ['ShiftRight', 2.75]],
    [['ControlLeft', 1.25], ['MetaLeft', 1.25], ['AltLeft', 1.25], ['Space', 6.25], ['AltRight', 1.25], ['MetaRight', 1.25], ['ContextMenu', 1.25], ['ControlRight', 1.25]]
  ];
  const POS = {}; // code → { row, xc(0–1 横向中心比例) }
  ROWS.forEach((row, r) => {
    let x = 0;
    for (const [code, w] of row) { POS[code] = { row: r, xc: (x + w / 2) / 15 }; x += w; }
  });
  POS.Escape = POS.Backquote;            // 60% 上 Esc 就在反引号的位置
  POS.IntlBackslash = POS.ShiftLeft;
  POS.OSLeft = POS.MetaLeft; POS.OSRight = POS.MetaRight;
  POS.NumpadEnter = POS.Enter;

  // ───────────────────────── v5：键 → 键盘面位置和归哪只爪（一张表，player.next.js 也用）─────────────────────────
  // u：标准键盘上从左到右 0→1（就是上面 ANSI 60% 配列里键的横向中心）；v：数字那排 0 → 空格那排 1。
  // 归哪只爪：v4 的规则原样（下面这些归远爪 L，其余归近爪 R；Space 由 player 跟上一个键交替）。
  // 左爪的键 u 最大是 B 的 0.45，不会 > 0.5；右爪有几个键 u < 0.5（6、Y、H），它们落在近爪最里面那列。
  const LEFT_CODES = new Set([
    'Escape', 'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Tab',
    'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT',
    'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG',
    'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB'
  ]);
  const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  let MK = null; // v6：清单 keyboard.keys
  function keyUV(code) {
    const mk = MK && MK[code];
    if (Array.isArray(mk) && Number.isFinite(mk[0]) && Number.isFinite(mk[1])) return { u: mk[0], v: mk[1], known: true, fromManifest: true };
    const p = POS[code];
    if (p) return { u: p.xc, v: p.row / (ROWS.length - 1), known: true };
    if (ARROWS.has(code)) return { u: 0.92, v: 1, known: false };   // 配列外：方向键在右下角
    return { u: 0.95, v: 0, known: false };                           // 其余配列外的键（F 键、Delete、小键盘……）在右上角，同 v4 键帽的出处
  }
  window.TCKeyMap = {
    uv: keyUV,
    isLeft: (code) => LEFT_CODES.has(code),
    codes: () => Object.keys(POS),       // 表里有的键（自测用）
    manifestKeys: () => (MK ? Object.assign({}, MK) : null),
    leftCodes: () => [...LEFT_CODES]
  };

  // ───────────────────────── 键帽上的字 ─────────────────────────
  const SYMBOLS = {
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '\\',
    Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/',
    NumpadAdd: '+', NumpadSubtract: '-', NumpadMultiply: '*', NumpadDivide: '/', NumpadDecimal: '.', NumpadEqual: '='
  };
  const SPECIAL = {
    Space: '', Enter: '⏎', NumpadEnter: '⏎', Backspace: '⌫', Delete: '⌦', Tab: '⇥', Escape: 'esc', CapsLock: '⇪',
    ShiftLeft: '⇧', ShiftRight: '⇧', ControlLeft: '⌃', ControlRight: '⌃', AltLeft: '⌥', AltRight: '⌥',
    MetaLeft: '⌘', MetaRight: '⌘', OSLeft: '⌘', OSRight: '⌘',
    ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', ArrowRight: '→'
  };

  // 返回键帽上的字（空串 = 空白键帽，如 Space）；认不出来返回 null（不弹）。字母一律大写
  function labelFor(code, key) {
    if (typeof code === 'string' && code) {
      if (/^Key[A-Z]$/.test(code)) return code[3];
      if (/^Digit[0-9]$/.test(code)) return code[5];
      if (/^Numpad[0-9]$/.test(code)) return code[6];
      if (Object.prototype.hasOwnProperty.call(SYMBOLS, code)) return SYMBOLS[code];
      if (Object.prototype.hasOwnProperty.call(SPECIAL, code)) return SPECIAL[code];
      if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    }
    if (typeof key === 'string' && key !== ' ' && Array.from(key).length === 1) {
      const up = key.toUpperCase();
      return Array.from(up).length === 1 ? up : key; // ß 之类大写会变两个字的保持原样
    }
    return null;
  }

  // ───────────────────────── 状态 ─────────────────────────
  const root = document.getElementById('keypop');
  let kb = Object.assign({}, CONFIG.keyboard);
  let W = 0, H = 0;       // 猫的 canvas 的 CSS 尺寸
  let enabled = false;
  let caps = [];          // 现有键帽，旧 → 新
  const spare = [];       // 用完摘下来的元素，下次接着用
  let seq = 0;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut2 = (t) => 1 - (1 - t) * (1 - t);
  const easeOut3 = (t) => 1 - Math.pow(1 - t, 3);
  const smooth = (t) => t * t * (3 - 2 * t);

  function reduced() {
    if (CONFIG.reduceMotion !== null) return !!CONFIG.reduceMotion;
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function capH() {
    const q = kb.quad, catH = q ? (q[1][0] - q[0][0]) * W / CONFIG.kbPerHeight : H;
    return Math.round(clamp(CONFIG.capHeightRatio * catH, CONFIG.minCapHeight, CONFIG.maxCapHeight));
  }

  function setKeyboard(k) {
    const d = CONFIG.keyboard;
    const ok = k && [k.x0, k.x1, k.yTop, k.yBottom].every((v) => typeof v === 'number' && v >= 0 && v <= 1) &&
      k.x0 < k.x1 && k.yTop < k.yBottom;
    kb = ok ? { x0: k.x0, x1: k.x1, yTop: k.yTop, yBottom: k.yBottom } : Object.assign({}, d);
    const q = k && k.quad;
    const qok = Array.isArray(q) && q.length === 4 && q.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v)));
    kb.quad = qok ? q.map((p) => [p[0], p[1]]) : null;
    HQ = kb.quad ? squareToQuad(kb.quad) : null;
    MK = k && k.keys && typeof k.keys === 'object' ? k.keys : null;
    relayout();
  }
  // 单位正方形 → 四边形的透视变换（Heckbert）；四个角：左上、右上、右下、左下（"上" = 靠猫那条边）
  let HQ = null;
  function squareToQuad(q) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let g = 0, h = 0;
    if (Math.abs(dx3) > 1e-12 || Math.abs(dy3) > 1e-12) {
      const den = dx1 * dy2 - dx2 * dy1;
      g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
    }
    return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
  }
  // 键盘面 (u, v) → 帧比例坐标
  function kbPoint(u, v) {
    if (HQ) { const [a, b, c, d, e, f, g, h] = HQ, w = g * u + h * v + 1; return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w }; }
    return { x: kb.x0 + u * (kb.x1 - kb.x0), y: kb.yTop + v * (kb.yBottom - kb.yTop) };
  }
  // 这个键在猫键盘上冒出来的位置（帧比例）
  function keyPoint(code) { const t = keyUV(code); return kbPoint(t.u, t.v); }
  // 键盘靠猫那条边：左右两端，和横坐标 x 处的高度（都是帧比例）
  function farEdge(x) {
    const q = kb.quad;
    if (!q) return { x0: kb.x0, x1: kb.x1, y: kb.yTop };
    const a = q[0], b = q[1];
    const t = b[0] === a[0] ? 0.5 : clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
    return { x0: a[0], x1: b[0], y: lerp(a[1], b[1], t) };
  }

  function layout(w, h) {
    W = w; H = h;
    if (root) { root.style.width = w + 'px'; root.style.height = h + 'px'; }
    relayout();
  }
  // 画布改了大小、换了键盘：还在屏幕上的键帽按新尺寸重摆
  function relayout() {
    for (const c of caps) { place(c); dress(c); }
    render();
  }

  // 这个键在猫键盘上的位置（帧比例；按标准 60% 配列、只看矩形的老算法，外面没人用了，口子留着）
  function startOf(code) {
    const p = POS[code];
    if (!p) return { x: kb.x1, y: kb.yTop };
    return { x: kb.x0 + p.xc * (kb.x1 - kb.x0), y: kb.yTop + (p.row + 0.5) / ROWS.length * (kb.yBottom - kb.yTop) };
  }

  // ───────────────────────── 一个键帽 ─────────────────────────
  // 算出它的大小、从哪冒出来、浮到哪（CSS 像素）。按下时和画布改大小时各算一次。
  // 键帽（连冲过头的那一下）不出键盘的左右两端
  function place(c) {
    const h = capH(), w = Math.round(h * c.units);
    const s = keyPoint(c.code), edge = farEdge(s.x);
    const within = (x, half) => { const lo = edge.x0 * W + half, hi = edge.x1 * W - half; return lo <= hi ? clamp(x, lo, hi) : (lo + hi) / 2; };
    const jit = JITTER[c.id % JITTER.length];
    c.h = h; c.w = w; c.px = s.x; c.py = s.y;
    c.sx = within(s.x * W, w * CONFIG.startScale / 2); c.sy = s.y * H;
    c.ex = within(s.x * W + jit[0] * CONFIG.jitterX * h, w * CONFIG.overshoot / 2);
    c.ey = Math.max(h, edge.y * H - CONFIG.lift * h + jit[1] * CONFIG.jitterY * h); // 键盘贴着画面顶的话也不冲出去
  }
  // 大小和字号写到元素上（一个键帽只写一次；位置和透明度在 render 里每帧写）。
  // 外层 = 露出的边和影子，里面的 .face = 上面那块白和字。尺寸一律写成算好的数、不用样式变量：
  // 每帧改外层的 transform 时浏览器只重算外层这几条，比用 var()/calc() 省很多。
  function dress(c) {
    const h = c.h, half = (v) => Math.round(v * 2) / 2; // 半个像素 = 视网膜屏上的 1 个点
    const px = (v) => +v.toFixed(2) + 'px';
    const lip = half(h * 0.13), side = Math.max(1, half(h * 0.045)), top = Math.max(0.5, half(h * 0.025));
    const fs = Math.round(h * (c.label.length > 1 ? 0.38 : 0.52));
    const space = c.code === 'Space'; // 空格没有字，样式表里给它画个空格记号（那几条要用到 --h）
    c.el.className = space ? 'keycap space' : 'keycap';
    c.el.style.cssText = `width:${c.w}px;height:${h}px;border-radius:${px(h * 0.22)};box-shadow:0 0 0 1px rgba(40,35,30,.35),0 ${px(h * 0.06)} ${px(h * 0.14)} rgba(0,0,0,.28)`;
    const face = c.el.firstChild;
    face.style.cssText = `top:${top}px;left:${side}px;right:${side}px;bottom:${lip}px;border-radius:${px(h * 0.18)};font-size:${fs}px` + (space ? `;--h:${h}px` : '');
    face.textContent = c.label;
  }

  // 残影：越旧的越淡、越小（正在淡走的最旧那个也算）
  function retarget() {
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i], n = caps.length - 1 - i;
      if (c.depth === n) continue;
      c.depth = n; c.ghostT = 0;
      c.dimFrom = c.dim; c.shrFrom = c.shr; c.upFrom = c.up;
      c.dimTo = Math.pow(CONFIG.ghostDim, n); c.shrTo = Math.pow(CONFIG.ghostShrink, n); c.upTo = n > 0 ? (CONFIG.ghostRise1 + (Math.min(n, CONFIG.ghostRiseCap) - 1) * CONFIG.ghostRise) * c.h : 0;
    }
  }
  function drop(c) {
    c.el.remove();
    // 复用空节点，旧键帽的字、位置和样式都不保留。
    c.el.firstChild.textContent = '';
    c.el.firstChild.style.cssText = '';
    c.el.style.cssText = '';
    c.el.className = '';
    spare.push(c.el);
  }

  // 按下一个键。返回新键帽的信息，不弹返回 null
  function press(code, key) {
    if (!enabled || !root || !(W > 0)) return null;
    const label = labelFor(code, key);
    if (label === null) return null;
    while (caps.length >= CONFIG.maxCaps) drop(caps.shift()); // 满了：最旧的早就很淡了，元素直接拿来用
    let el = spare.pop();
    if (!el) { el = document.createElement('div'); el.appendChild(document.createElement('div')).className = 'face'; }
    const c = {
      id: ++seq, code, label, el, age: 0, leaving: false, leaveMs: 0,
      units: CONFIG.units[code] || (label.length > 1 ? CONFIG.unitsMulti : 1),
      depth: 0, ghostT: CONFIG.ghostMs, dim: 1, dimFrom: 1, dimTo: 1, shr: 1, shrFrom: 1, shrTo: 1, up: 0, upFrom: 0, upTo: 0,
      x: 0, y: 0, scale: 1, opacity: 0
    };
    place(c); dress(c);
    root.appendChild(el);                                    // 新的盖在旧的上面
    caps.push(c);
    if (caps.length >= CONFIG.maxCaps) caps[0].leaving = true; // 到上限了：最旧的开始淡走，下一个来时位子就腾出来了
    retarget();
    render();
    return info(c);
  }

  function phaseOf(c) {
    if (c.age < CONFIG.flyMs) return 'fly';
    if (c.age < CONFIG.holdUntilMs) return 'stay';
    return 'out';
  }

  function step(dt) {
    if (!caps.length || !(dt > 0)) return;
    for (const c of caps) {
      c.age += dt;
      if (c.leaving) c.leaveMs += dt;
      if (c.ghostT < CONFIG.ghostMs) {
        c.ghostT += dt;
        const k = easeOut2(clamp(c.ghostT / CONFIG.ghostMs, 0, 1));
        c.dim = lerp(c.dimFrom, c.dimTo, k); c.shr = lerp(c.shrFrom, c.shrTo, k); c.up = lerp(c.upFrom, c.upTo, k);
      }
    }
    for (let i = caps.length - 1; i >= 0; i--) {
      const c = caps[i];
      if (c.age >= CONFIG.lifeMs || (c.leaving && c.leaveMs >= CONFIG.evictMs)) { caps.splice(i, 1); drop(c); }
    }
    render();
  }

  function render() {
    if (!caps.length) return;
    const calm = reduced();
    for (const c of caps) draw(c, calm);
  }
  // 按年龄算出位置、大小、透明度，写到元素上（只动 transform 和 opacity）
  function draw(c, calm) {
    const a = c.age, h = c.h;
    let x = c.ex, y = c.ey, sc = 1, op = 1;
    if (calm) {
      if (a < CONFIG.rmInMs) op = a / CONFIG.rmInMs;
      else if (a > CONFIG.lifeMs - CONFIG.rmOutMs) op = clamp((CONFIG.lifeMs - a) / CONFIG.rmOutMs, 0, 1);
    } else {
      if (a < CONFIG.flyMs) {                     // 从键上飞出来：位置先快后慢，边飞边变大、淡入
        const t = a / CONFIG.flyMs;
        x = lerp(c.sx, c.ex, easeOut3(t)); y = lerp(c.sy, c.ey, easeOut3(t));
        sc = lerp(CONFIG.startScale, CONFIG.overshoot, easeOut2(t));
        op = easeOut2(t);
      } else if (a < CONFIG.flyMs + CONFIG.popMs) { // 轻轻弹回
        sc = lerp(CONFIG.overshoot, 1, smooth((a - CONFIG.flyMs) / CONFIG.popMs));
      }
      const from = CONFIG.flyMs + CONFIG.popMs;
      y -= CONFIG.holdDrift * h * clamp((a - from) / (CONFIG.holdUntilMs - from), 0, 1);
      if (a >= CONFIG.holdUntilMs) {              // 淡出：先慢后快，一边往上飘、略缩小
        const t = clamp((a - CONFIG.holdUntilMs) / (CONFIG.lifeMs - CONFIG.holdUntilMs), 0, 1);
        y -= CONFIG.outDrift * h * t;
        sc = lerp(1, CONFIG.outScale, t);
        op = 1 - t * t;
      }
      sc *= c.shr;
    }
    if (!calm) y -= c.up;
    op *= c.dim;
    if (c.leaving) op *= 1 - clamp(c.leaveMs / CONFIG.evictMs, 0, 1);
    c.x = x; c.y = y; c.scale = sc; c.opacity = op;
    c.el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) translate(-50%,-50%) scale(${sc.toFixed(3)})`;
    c.el.style.opacity = op.toFixed(3);
  }

  function info(c) {
    return {
      label: c.label, code: c.code, side: 'K', at: true, sx: +c.px.toFixed(4), sy: +c.py.toFixed(4),
      slot: c.leaving ? -1 : 0, phase: c.leaving ? 'evict' : phaseOf(c), depth: c.depth,
      age: Math.round(c.age), xf: +(c.x / (W || 1)).toFixed(4), yf: +(c.y / (H || 1)).toFixed(4),
      scale: +c.scale.toFixed(3), opacity: +c.opacity.toFixed(3), w: c.w, h: c.h
    };
  }

  function clear() { for (const c of caps) drop(c); caps = []; }

  // ───────────────────────── 开关 ─────────────────────────
  function store(v) { try { localStorage.setItem('typingcat.keys', v ? '1' : '0'); } catch (e) { /* 无所谓 */ } }
  function stored() { try { return localStorage.getItem('typingcat.keys'); } catch (e) { return null; } }
  const btn = document.getElementById('keys-toggle');
  function setEnabled(v, save) {
    enabled = !!v;
    if (!enabled) clear();
    if (btn) { btn.classList.toggle('on', enabled); btn.setAttribute('aria-pressed', String(enabled)); }
    if (save !== false) store(enabled);
  }
  if (btn) btn.addEventListener('click', () => { setEnabled(!enabled); const b = document.getElementById('box'); if (b) b.focus(); });
  const qs = location.protocol === 'tcat:' ? null : new URLSearchParams(location.search).get('keys');
  // 没有偏好或读不到设置时一律关。试玩页的临时开关也不写回用户设置。
  setEnabled((qs ?? stored()) === '1', false);

  window.TCKeyPop = {
    config: CONFIG, press, step, layout, setKeyboard, setEnabled, clear, labelFor, startOf, keyPoint, kbPoint,
    isEnabled: () => enabled,
    caps: () => caps.map(info),
    keyboard: () => Object.assign({}, kb)
  };
})();
