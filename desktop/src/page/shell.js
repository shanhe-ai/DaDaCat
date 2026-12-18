/* 注入外层页（index.html）：在页面自己的脚本之前跑。把主进程来的按键、鼠标位置交给当前那只猫；量"鼠标下面是不是猫"。 */
(function () {
  'use strict';
  const D = window.deskBridge, L = window.TCDeskLayout;
  if (!D || !L) return;
  // 显示按键由 keypop.js 统一读取，默认关闭。升级时保留已有选择。
  const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };
  const frame = () => safe(() => window.CatShell.frame(), null);
  const cw = () => safe(() => frame().contentWindow, null);
  const size0 = new URLSearchParams(location.search).get('size') || 'p';
  const S = { size: size0, mode: { moving: false, locked: false, hook: false, visible: true, throttle: true, drag: 'carry', sound: false, volume: 'm' }, hit: null, cur: null, keys: 0 };
  window.__deskState = S; // 猫页（cat.js）从 parent 读

  // ── 按键 ──（只转，不存）
  D.onKey((code, down) => {
    const w = cw(); if (!w || !w.__tc) return;
    if (document.visibilityState !== 'visible' || S.mode.visible === false) { if (!down) safe(() => w.__tc.keyUp(code)); return; } // 被完全挡住：页面的钟停了，按下的不攒
    if (w.__deskCat) w.__deskCat.wake();
    if (down) {
      if (code === 'Escape') safe(() => { if (w.__interact && w.__interact.wand.on) w.__interact.setWand(false); });
      safe(() => w.__tc.keyDown(code, ''));
    } else safe(() => w.__tc.keyUp(code));
  });

  // ── 鼠标下面是不是猫 ──：直接看猫画布上这一点（7×7 像素的一小块）画出来的不透明度
  const probe = document.createElement('canvas'); probe.width = probe.height = 7;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  function alphaAt(w, x, y) {
    const c = w.document.getElementById('cat'); if (!c || !c.width) return 0;
    const r = c.getBoundingClientRect();
    if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) return 0;
    const px = (x - r.left) / r.width * c.width, py = (y - r.top) / r.height * c.height;
    pctx.clearRect(0, 0, 7, 7);
    pctx.drawImage(c, Math.round(px) - 3, Math.round(py) - 3, 7, 7, 0, 0, 7, 7);
    const d = pctx.getImageData(0, 0, 7, 7).data; let m = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i];
    return m / 255;
  }
  function calcHit(x, y) {
    const w = cw(); if (!w || !w.__tc) return false;
    const I = w.__interact;
    if (S.mode.moving && w.__deskCat && w.__deskCat.dragging) return true;
    if (safe(() => window.CatShell.busy, false)) return false;               // 换猫途中猫不接鼠标：穿透
    if (w.__deskCat && w.__deskCat.down) return true;                        // 按在猫上没松手：一直留着
    if (safe(() => I.hang.mode !== 'off' || I.wand.on, false)) return true;  // 拎着、逗猫棒开着：整个窗口都有效
    const ph = safe(() => window.CatShell.pet.hit(x, y), null);                // 撸猫状态：看撸猫层画出来的猫（#cat 上那只坐着的这时看不见）；不在撸猫状态是 null
    if (ph === true || ph === false) return ph;
    return alphaAt(w, x, y) >= 0.35;
  }
  function setHit(v) { if (v !== S.hit) { S.hit = v; D.hit(v); } }
  function evalHit(x, y, inside) {
    const w = cw();
    const keep = w && w.__deskCat && (w.__deskCat.down || w.__deskCat.dragging);
    setHit((inside || keep) && calcHit(x, y));
  }
  D.onCursor((x, y, inside, locked) => {
    S.cur = { x, y };
    const w = cw(); if (!w || !w.__deskCat) return;
    w.__deskCat.cursor(x, y, inside, locked);
    if (locked) setHit(false); else evalHit(x, y, inside);
  });
  D.onCarry((x, y, dx, dy) => { const w = cw(); if (w && w.__deskCat) w.__deskCat.carry(x, y, dx, dy); });
  window.__deskRecheck = () => { if (S.cur) evalHit(S.cur.x, S.cur.y, S.cur.x >= 0 && S.cur.y >= 0 && S.cur.x < innerWidth && S.cur.y < innerHeight); };
  D.onMode((m) => {
    Object.assign(S.mode, m); syncSound();
    if (m.language && window.TCI18n && window.TCI18n.language !== m.language) {
      window.TCI18n.setLanguage(m.language);
    }
    for (const f of safe(() => window.CatShell.frames(), [])) {
      if (!S.mode.visible || !S.mode.hook) safe(() => f.contentWindow.__tc.clearInput());
      safe(() => f.contentWindow.__deskCat.modeChanged());
    }
  });

  // 声音：主进程说开就开、说藏起来就停（sound.js 载好之前到的，它自己会来读 S.mode）
  function syncSound() { const s = window.TCSound; if (!s) return; safe(() => { s.visible(S.mode.visible !== false); s.set({ on: S.mode.sound === true, vol: S.mode.volume }); }); }

  // 没打开"拦住真按键"的必要时不拦：窗口拿不到键盘焦点，本来就收不到。万一收到了（系统怪事），全局在听的时候丢掉，免得敲两遍
  const swallow = (e) => { if (e.isTrusted && S.mode.hook) { e.stopImmediatePropagation(); e.preventDefault(); } };
  window.addEventListener('keydown', swallow, true); window.addEventListener('keyup', swallow, true);

  // 猫页报"好了"：告诉主进程
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== cw()) return; // 换猫时后台那张新页的不算
    const d = e.data || {};
    if (d.type === 'tc-ready') setTimeout(() => D.ready({ ok: true, cat: d.cat }), 0);
    else if (d.type === 'tc-error') D.ready({ ok: false, error: String(d.message || '') });
  });

  // ── 给主进程调的（executeJavaScript）──
  const save = (k, v) => safe(() => localStorage.setItem(k, v));
  const ls = (k) => safe(() => localStorage.getItem(k), null);
  window.__desk = {
    state() {
      const w = cw(), I = w && w.__interact, tc = w && w.__tc;
      return { ready: !!(tc && safe(() => tc.state().ready, false)), cat: safe(() => window.CatShell.current, null), cats: safe(() => window.CatShell.cats, []), busy: safe(() => window.CatShell.busy, false),
        size: safe(() => tc.size(), null), keys: safe(() => tc.keypop.isEnabled(), false), follow: safe(() => tc.follow(), false), clip: safe(() => window.CatShell.clip.enabled, true),
        wand: safe(() => I.wand.on, false), hang: safe(() => I.hang.mode, 'off'), hasWand: !!(w && w.document.getElementById('tci-wand-btn')), mode: safe(() => w.TC.state().mode, null), hit: S.hit, catName: null,
        petOk: safe(() => window.CatShell.pet.available === true, false), petOn: safe(() => window.CatShell.pet.state().on === true, false) };
    },
    size(k) { S.size = k; for (const f of window.CatShell.frames()) safe(() => f.contentWindow.__deskCat.layout()); return safe(() => cw().__tc.size(k), null); },
    switchTo(id) { safe(() => { const I = cw().__interact; if (I.wand.on) I.setWand(false); }); return window.CatShell.switchTo(id); },
    keys(on) { save('typingcat.keys', on ? '1' : '0'); for (const f of window.CatShell.frames()) safe(() => f.contentWindow.__tc.setKeys(!!on)); return !!on; },
    follow(on) { save('typingcat.v6.follow', on ? '1' : '0'); return safe(() => cw().__tc.follow(!!on), null); },
    clip(on) { return safe(() => window.CatShell.clip.setEnabled(!!on), null); },
    tick() { return safe(() => window.TCSound.sample(window.CatShell.current), false); }, // 菜单里开声音、换音量时“哒、哒”两下打字声
    wand(on) { const r = safe(() => { cw().__interact.setWand(!!on); return cw().__interact.wand.on; }, false); window.__deskRecheck(); return r; },
    // 撸猫：开 = 趴下，关 = 坐起来回去打字。马上返回，不等趴下 / 坐起来的片子播完（趴下要 4 秒多）
    pet(on) {
      const p = safe(() => window.CatShell.pet, null); if (!p || !p.available) return null;
      const now = safe(() => p.state().on === true, false);
      if (!!on === now) return now;
      if (on) safe(() => { const I = cw().__interact; if (I.wand.on) I.setWand(false); });
      safe(() => { const r = on ? p.enter() : p.exit(); if (r && r.catch) r.catch(() => {}); });
      setTimeout(() => window.__deskRecheck(), 0);
      return !!on;
    }
  };
})();
