/* 注入猫页（cat.html，在外层页的 iframe 里）：在 player.js 之前跑。
 *   1. 把猫摆到窗口里该在的位置；2. 待机时少画几帧省电；3. 挪窗口、右键菜单、拎猫不出窗口；4. 把窗口外的鼠标位置转给页面
 *   撸猫时，撸猫状态里只在撸猫层正忙或者鼠标按着时每秒 60 次，别的时候撸猫层自己按片子帧率醒，这里每秒只醒一次；撸猫层落点对齐（2b）；按住不拎、不平移、不挪位置；
 *     锁定穿透 → 坐起来回去，藏起来 / 歇着 → 马上收掉。只用页面自己的 window.__pet（没有就当没有撸猫），不靠主进程新加的东西 */
(function () {
  'use strict';
  const P = window.parent === window ? null : window.parent;
  const D = P && P.deskBridge, S = P && P.__deskState, L = window.TCDeskLayout;
  if (!D || !S || !L) return;
  const root = document.documentElement;
  // down 按着；press 按下还没拖开；dragging 整个窗口在跟着挪（平移、Option、菜单）；carrying 拎着走
  const C = window.__deskCat = { fixLost: true, down: false, press: null, dragging: false, carrying: false, wake, layout, cursor, carry, modeChanged, fps: () => stat };

  // ── 1. 位置 ──
  function layout() { const o = L.of(S.size); root.style.setProperty('--tc-r', o.right + 'px'); root.style.setProperty('--tc-b', o.bottom + 'px'); }
  layout();

  // ── 2. 少画 ──：有动静时最多每秒 60 帧；没人碰、猫在待机时，片子换下一帧（每秒 24 张）才醒一次
  const realRaf = window.requestAnimationFrame.bind(window), realCancel = window.cancelAnimationFrame.bind(window);
  const stat = { frames: 0, mode: 'busy' };
  let busyUntil = performance.now() + 4000, lastMs = 0, seq = 0;
  let q = new Map(), armed = false;
  let far = false; // 鼠标在窗口外面（离猫远）：头照跟，每秒画 24 次（在窗口里 60 次）
  C.farFps = 24;   // 窗口外使用更低的刷新率以节能
  function slowLook() { // 正在看鼠标、没在演片段、鼠标离得远
    if (!far || C.down || C.dragging) return false;
    try { const st = window.TC.state(), I = window.__interact; return st.mode === 'look' && !P.CatShell.busy && !(I && (I.wand.on || I.hang.mode !== 'off' || I.pet.job)); } catch (e) { return false; }
  }
  // 撸猫状态：-1 = 不在撸猫状态（或者这只猫没有撸猫层）；0 = 撸猫层正忙；> 0 = 离它下一帧还有几毫秒。
  //   开没开靠听撸猫层的状态变化记下来（打字状态里每帧只看一个开关，不去问撸猫层）
  let petSub = null, petOn = false;
  function watchPet() { try { const p = window.__pet; if (p && p.available && typeof p.on === 'function' && typeof p.due === 'function') { petSub = p.on('state', (st) => { petOn = !!(st && st.on); if (pendingTimer) kick(); }); petOn = !!p.state().on; } } catch (e) { petSub = null; } }
  function petDue() { if (!petSub) watchPet(); if (!petOn) return -1; try { return window.__pet.due(); } catch (e) { return -1; } }
  function kick() { clearTimeout(pendingTimer); pendingTimer = 0; realRaf(onRaf); }
  let parked = false; // 主进程说藏起来了：循环停在这里，等它说出来了再接着（不靠 visibilityState 猜）
  function wake(ms) { busyUntil = Math.max(busyUntil, performance.now() + (ms || 1500)); if (pendingTimer && !(stat.mode === 'far' && slowLook()) && (petDue() < 0 || active(performance.now()))) { clearTimeout(pendingTimer); pendingTimer = 0; realRaf(onRaf); } } // 撸猫状态里鼠标动不算忙（撸猫层要画会自己来要）
  function active(t) {
    const pd = petDue();
    if (pd >= 0) { if (!S.mode.throttle || C.down || C.dragging || pd === 0) return true; try { return !!P.CatShell.busy; } catch (e) { return true; } } // 撸猫状态：只看撸猫层忙不忙、鼠标按没按着
    if (!S.mode.throttle || t < busyUntil || C.down || C.dragging) return true;
    try {
      if (P.CatShell.busy) return true;
      const I = window.__interact; if (I && (I.wand.on || I.hang.mode !== 'off' || I.pet.job)) return true;
      const st = window.TC && window.TC.state(); if (!st) return true;
      return st.mode !== 'idle';
    } catch (e) { return true; }
  }
  let pendingTimer = 0;
  function arm() {
    if (armed) return; armed = true;
    const t = performance.now(), a = active(t); stat.mode = a ? 'busy' : 'idle';
    // 待机：睡到片子换下一帧那一刻，醒来直接画，不要动画帧（要了内核就得多跑一趟）。
    // 但每秒要有一次走动画帧：窗口藏起来、锁屏、被挡住时动画帧不来，这里就跟着停住（页面自己的 visibilityState 有时不变，靠不住）。忙的时候直接要（快屏 120 赫兹在 run 里限到 60）
    if (!a && petDue() > 0) { // 撸猫状态、没人摸：撸猫层自己按片子帧率醒（setTimeout，不走这里）；这里打字的猫停着，每秒走一次动画帧（看窗口还在不在），撸猫层要画了会来要
      stat.mode = 'pet';
      const wait = lastMs + 1000 - t - 6;
      if (wait > 1) { pendingTimer = setTimeout(() => { pendingTimer = 0; realRaf(onRaf); }, wait); return; }
      realRaf(onRaf); return;
    }
    if (!a) {
      let due = 0; try { due = window.__tc.idleDue(); } catch (e) { due = 0; }
      const at = due > 0 ? Math.max(lastMs + due + 0.5, t) : lastMs + 1000 / 30; // 没有 idleDue（或者正在演别的）：每秒 30 次、走动画帧
      const direct = due > 0 && t - rafAt < 1000 && document.visibilityState === 'visible';
      const wait = direct ? at - t : at - t - 6;
      if (wait > 1) { pendingTimer = setTimeout(() => { pendingTimer = 0; if (direct) run(performance.now()); else realRaf(onRaf); }, wait); return; }
    }
    // 远远地跟鼠标：每秒 farFps 次（默认 24，和片子、待机一样快），醒来直接画；每秒一次走动画帧核对（同上）
    if (a && C.farFps < 60 && slowLook()) {
      stat.mode = 'far';
      const direct = t - rafAt < 1000 && document.visibilityState === 'visible', w = lastMs + 1000 / C.farFps - t - (direct ? 0 : 9);
      if (w > 1) { pendingTimer = setTimeout(() => { pendingTimer = 0; if (direct) run(performance.now()); else realRaf(onRaf); }, w); return; }
    }
    realRaf(onRaf);
  }
  let rafAt = 0;
  function onRaf(ts) { rafAt = performance.now(); run(ts); }
  function run(ts) {
    if (S.mode.visible === false) { parked = true; stat.mode = 'off'; return; }
    const t = performance.now();
    if (active(t) && t - lastMs < 1000 / 60 - 5) { realRaf(onRaf); return; }
    lastMs = t; stat.frames++;
    const old = q; q = new Map();
    inRun = true;
    for (const fn of old.values()) { try { fn(ts); } catch (e) { console.error('动画帧回调失败'); } }
    inRun = false;
    if (C.down && !C.dragging) checkCarry();
    armed = false; if (q.size) arm(); // 都跑完了再排下一次（播放器走完这一步，才知道片子下一帧在什么时候）
  }
  let inRun = false;
  // 不是在循环里续要的（鼠标事件、撸猫层自己的钟里来要的）：撸猫状态里睡着的循环马上醒（打字状态照旧）
  window.requestAnimationFrame = (fn) => { const id = ++seq; q.set(id, fn); if (!inRun && pendingTimer && petDue() >= 0) kick(); arm(); return id; };
  window.cancelAnimationFrame = (id) => { if (!q.delete(id)) realCancel(id); };

  // ── 2b. 撸猫层落点对齐 ──：撸猫层（#pet-layer）每帧把解好的图画在半个像素上、还开着高质量缩放；桌面是软件画布，这样每帧都要把整张图重采样一遍，
  //   趴着没人碰时处理器约多 6%（D1 量的）。图本来就是按要画的大小解好的：大小差不到 1 像素时，落点取整、按原尺寸直接贴（最多挪半个屏幕像素）。别的画布不管
  const C2D = window.CanvasRenderingContext2D, drawImage0 = C2D && C2D.prototype.drawImage;
  if (drawImage0) C2D.prototype.drawImage = function (img, x, y, w, h) {
    if (arguments.length === 5 && img && this.canvas && this.canvas.id === 'pet-layer' && Math.abs(w - img.width) < 1 && Math.abs(h - img.height) < 1) return drawImage0.call(this, img, Math.round(x), Math.round(y));
    return drawImage0.apply(this, arguments);
  };

  // ── 3. 鼠标 ──
  const last = { x: -1e9, y: -1e9, t: 0 };
  const SYN = Symbol('desk');
  function fire(type, x, y, buttons) {
    const e = new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1, isPrimary: true, buttons: buttons || 0 });
    e[SYN] = true; window.dispatchEvent(e);
  }
  // 拎着猫的时候（不是"拎着走"）：鼠标出了窗口，猫会被窗口边切掉 → 夹在窗口里，让猫整只看得见
  function clampHang(x, y) {
    const o = L.of(S.size), cl = (v, a, b) => (a > b ? (a + b) / 2 : Math.max(a, Math.min(b, v)));
    return { x: cl(x, o.catW * 0.5, o.width - o.catW * 0.5), y: cl(y, o.catH * 0.18, o.height - o.catH * 0.6) };
  }
  const DRAG_PX = 6;       // 按住拖过这么多（CSS 像素）才算拖
  const MAC = /Mac/.test(navigator.platform);
  const inter = () => { try { return window.__interact || null; } catch (e) { return null; } };
  function canDrag() { // 锁定、逗猫棒开着、换猫途中不能拖
    if (S.mode.locked) return false;
    try { if (P.CatShell.busy) return false; const I = inter(); return !(I && (I.wand.on || (I.blocked && I.blocked()))); } catch (e) { return false; }
  }
  // 平移：猫照平时的样子，整个窗口跟着鼠标走
  function startPan(x, y) {
    C.press = null; C.dragging = true;
    fire('pointercancel', x, y, 0); // 让页面当成"松手了"：不摸、不拎
    D.dragStart(x, y);
  }
  // 按着拖开了：该平移就开始平移。拎着走时按在键盘、爪子那么低的地方拖，也是平移
  function tryPan(x, y) {
    const p = C.press;
    if (!p || Math.hypot(x - p.x, y - p.y) <= DRAG_PX || !(S.mode.drag === 'pan' || !p.body) || hanging() || !canDrag()) return false;
    startPan(p.x, p.y);
    return true;
  }
  // 拎着走：页面真的拎起来了 → 告诉主进程开始带窗口；后面猫放哪儿由主进程说
  function checkCarry() {
    if (S.mode.drag !== 'carry' || C.carrying || !C.press || !hanging()) { if (C.carrying && !hanging()) endCarry(); return; }
    const I = inter(), s = I.seatScruff(), p = C.press;
    C.press = null; C.carrying = true;
    D.carryStart({ x: p.x, y: p.y, seatX: s[0], seatY: s[1] });
  }
  function endCarry() { if (!C.carrying) return; C.carrying = false; D.carryEnd(); }
  function carry(x, y, dx, dy) { // 由外层页转进来（不在这里直接挂主进程的消息：换猫以后旧页会放不掉）
    if (!C.carrying || !hanging()) return;
    const I = inter(); I.hang.shift[0] += dx; I.hang.shift[1] += dy;
    last.x = x; last.y = y; wake();
    fire('pointermove', x, y, 1);
  }
  const hanging = () => { try { return window.__interact.hang.mode === 'hang'; } catch (e) { return false; } };
  window.addEventListener('pointermove', (e) => {
    if (e[SYN]) return;
    if (C.fixLost && C.down && e.isTrusted && e.buttons === 0) { finish(); fire('pointercancel', e.clientX, e.clientY, 0); } // 松手那一下没收到（比如中途弹了菜单）：补上
    last.x = e.clientX; last.y = e.clientY; last.t = performance.now(); far = false; wake();
    if (C.dragging || C.carrying) { e.stopImmediatePropagation(); return; }
    if (tryPan(e.clientX, e.clientY)) { e.stopImmediatePropagation(); return; }
    if (S.mode.locked) { e.stopImmediatePropagation(); try { window.__tc.pointerClient(e.clientX, e.clientY); } catch (_) { /* 还没好 */ } return; } // Mac 上穿透着也可能收到移动事件
    if (hanging()) { const p = clampHang(e.clientX, e.clientY); if (p.x !== e.clientX || p.y !== e.clientY) { e.stopImmediatePropagation(); fire('pointermove', p.x, p.y, e.buttons); } }
  }, true);
  window.addEventListener('pointerdown', (e) => {
    if (e[SYN]) return;
    wake(3000);
    if (e.button !== 0 || (MAC && e.ctrlKey)) return; // Control + 点 = 右键
    C.down = true; C.press = null;
    try { document.documentElement.setPointerCapture(e.pointerId); } catch (_) { /* 无所谓 */ } // 按住拖出窗口也收得到松手
    if (petDue() >= 0) { if (pendingTimer) kick(); return; } // 撸猫状态：不拎、不平移、不挪位置（按着划照样算摸，撸猫层自己听移动）
    const ok = canDrag();
    if (ok && (e.altKey || S.mode.moving)) { // 挪窗口：按住 Option（Windows 是 Alt）拖，或者菜单里先点"挪位置"
      e.stopImmediatePropagation(); e.preventDefault();
      C.dragging = true; D.dragStart(e.clientX, e.clientY);
      return;
    }
    const I = inter();
    if (I) I.CONFIG.liftAny = S.mode.drag === 'carry'; // 桌面上：往任何方向拖都算拎（网页版不经过这里，还是往上 30）
    if (ok) { let body = false; try { body = I.hang.mode === 'off' && I.onCatBody(e.clientX, e.clientY) && e.clientY - I.seatScruff()[1] < L.of(S.size).catH * 0.6; } catch (_) { /* 互动层没开 */ } C.press = { x: e.clientX, y: e.clientY, body }; }
  }, true);
  function finish() { // 松手：哪种拖法都收尾
    C.down = false; C.press = null;
    if (C.dragging) { C.dragging = false; D.dragEnd(); }
    endCarry();
  }
  const up = (e) => {
    if (e[SYN]) return;
    if (!C.down && !C.dragging) return;
    if (C.dragging) e.stopImmediatePropagation();
    finish();
    setTimeout(() => P.__deskRecheck && P.__deskRecheck(), 0);
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopImmediatePropagation(); D.menu(); }, true);
  window.addEventListener('dragstart', (e) => e.preventDefault(), true);
  const swallow = (e) => { if (e.isTrusted && S.mode.hook) { e.stopImmediatePropagation(); e.preventDefault(); } };
  window.addEventListener('keydown', swallow, true); window.addEventListener('keyup', swallow, true);

  // ── 4. 主进程看到的鼠标位置 ──：系统自己没发移动事件的时候（穿透着、或者在窗口外），替它发一个
  function cursor(x, y, inside, locked) {
    const t = performance.now();
    if (Math.abs(x - last.x) < 1 && Math.abs(y - last.y) < 1) return;
    if (inside && t - last.t < 100) return; // 系统的移动事件正在来，用它的
    const petOut = !inside && !C.down && petDue() >= 0, wasOut = far; // 撸猫状态里鼠标在窗口外面：只告诉页面"出去了"那一下（网页上出了页面也收不到），别的不转、不叫醒
    last.x = x; last.y = y; far = !inside;
    if (petOut) { if (!wasOut) fire('pointermove', x, y, 0); return; }
    wake();
    if (C.dragging || C.carrying) return;
    if (locked) { try { window.__tc.pointerClient(x, y); } catch (e) { /* 还没好 */ } return; } // 锁定穿透：只让头跟着转，不摸
    if (hanging()) { const p = clampHang(x, y); fire('pointermove', p.x, p.y, 1); return; }
    if (tryPan(x, y)) return;
    fire('pointermove', x, y, C.down ? 1 : 0);
  }
  // 撸猫状态里：藏起来 / 歇着（锁屏、睡眠）马上收掉；刚打开"鼠标穿透锁定"照常坐起来回去
  function petOff(cut) { if (petDue() < 0) return; try { const r = window.__pet.exit(cut ? { cut: true } : undefined); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 无所谓 */ } }
  let wasLocked = !!S.mode.locked;
  function modeChanged() {
    const lockedNow = !!S.mode.locked, justLocked = lockedNow && !wasLocked; wasLocked = lockedNow;
    if (S.mode.visible === false) { petOff(true); if (C.down) { finish(); fire('pointercancel', last.x, last.y, 0); } return; }
    if (justLocked) petOff(false);
    wake(500);
    if (parked) { parked = false; realRaf(onRaf); }
  }
})();
