/* 哒哒猫 · 换猫过场
 * 外壳页（index.html）在 CatShell 之后读这个文件。换猫时，cats.json 的 transitions 里登记了这一对（from → to），就放一段拍好的片子（过场片子），
 * 没登记 / 开关关着 / 片子不对 / 前 12 帧 1.5 秒内没解码好，就走默认叠化（CatShell.defaultTransition），那时画面还什么都没动过。
 *
 * 时间线（点下去 = 0）：
 *   1. 读清单、按帧号顺序读文件、解码前 12 帧（phase loading）
 *   2. 过场层画第 0 帧，200 毫秒从透明淡到不透明；旧猫在下面一直不透明（fadein）
 *   3. 片子按 24 帧/秒走（playing）；旧页进"过场状态"（__tc.clipState：猫 120 毫秒淡掉、不接鼠标、不敲、键帽不弹）
 *   4. 新页好了只记下；片子放到最后一帧停住，新页还没好就等（waiting）
 *   5. 收尾（ending）：syncState → 新页待机拨到第 0 帧 → 新页不透明（在旧页下面）、旧页 150 毫秒淡掉 → 过场层 200 毫秒淡出 → 清空
 *      任何时刻键盘都有一层是完全不透明的（两层同时半透明会变淡）
 *   出事：某帧等了 500 毫秒没解出来 / 标签页转后台 → 直接收尾；新页载入失败 → 旧猫淡回来、过场层淡出、把错抛给外壳
 *   跳过：放着的时候再点一下目标那只猫的按钮（或 CatShell.clip.skip()）→ 新页好了就收尾
 * 开关：网址 ?clip=0 / ?clip=1 优先（不写回）；否则 localStorage typingcat.v6.clip（没有这个键 = 开）
 * 给脚本用：CatShell.clip（enabled、setEnabled、available、skip、layerRect、state、last、debug）；CatShell.history() 每条多一个 clip
 *
 * 走动过场
 *   “旧猫走掉接新猫走进来”。登记表 cats 里每只猫可以有 "walk": "<走动素材夹>"（夹里 manifest.json、out/0000.webp…、in/0000.webp…）。
 *   换猫 A → B 时：transitions 里有这一对（橘猫 ↔ 布偶猫）→ 照旧放那一段（run.kind = 'pair'）；没有、但 A、B 都有 walk → 读两份清单，检查通过就把 A 的 out 全部帧
 *   接 B 的 in 全部帧拼成一段放（run.kind = 'walk'，中间硬切：素材保证接缝两帧是同一张图，页面不叠化）；都没有 → 默认叠化。其余（解码窗口、淡入淡出、收尾、跳过、出错）和原来一样。
 *   这个文件靠自己的文件名认是不是试玩（*.next.js / *.wip.js）：试玩先读 cats.next.json、读不到再读 cats.json，并认网址 ?walkbase=<夹>（只给测试用，见 dbg.walkBase）；
 *   改名叫 transition.js 就是正式脚本：只读 cats.json、不认 ?walkbase=。
 */
(function () {
  'use strict';
  const SELF_NEXT = /\.(next|wip)\.js(\?|$)/.test((document.currentScript && document.currentScript.src) || ''); // 必须在最前面取（document.currentScript 只在脚本刚开始执行时有值）
  const SELF_SLIM = /\.slim\.js(\?|$)/.test((document.currentScript && document.currentScript.src) || ''); // 瘦身试玩副本：登记表读 cats.json；改回正式名后自动是 false
  const Shell = window.CatShell;
  if (!Shell || typeof Shell.setTransition !== 'function') { console.warn('transition.js：没有 CatShell，过场没开'); return; }

  const CLIP_KEY = 'typingcat.v6.clip';
  const FIRST_N = 12;          // 开放之前要解码好的帧数
  const FIRST_WAIT_MS = 1500;  // 点下去多久内前 12 帧要好，不然走默认叠化
  const FADEIN_MS = 200;       // 过场层淡入
  const OLD_OUT_MS = 120;      // 旧猫（过场状态）淡掉 / 失败时淡回来
  const END_OLD_MS = 150;      // 收尾：旧页淡掉
  const END_LAYER_MS = 200;    // 收尾：过场层淡出
  const STALL_MS = 500;        // 某一帧等这么久还没解出来：不再往下放，直接收尾
  const AHEAD = 16;            // 往后预解码多少帧
  const BEHIND = 1;            // 往前留几帧
  const FETCH_PAR = 4;         // 同时读几个文件（按帧号顺序排队）
  const DECODE_PAR = 3;        // 同时解码几帧
  const MB = 1048576;
  // ── 声音从两只猫对着哈气（marks.hiss）起，拍那一下（marks.slap）之前停。文件和音量在 assets-sound/sound-map.json
  const SND = () => window.TCSound || null;
  // 走掉接走进来（run.kind === 'walk'）不出声：三个函数开头直接返回（run.snd 不设，后面的也都不动）
  function soundStart(run) { if (run.kind === 'walk') return; const s = SND(); if (!s) return; run.snd = {}; s.prepare('hissBoth', 'any', false); }
  function soundStep(run) {
    if (run.kind === 'walk') return;
    const s = SND(), mk = run.M.marks || {}, g = run.snd; if (!s || !g) return;
    const at = (k, name, cat) => (Number.isFinite(mk[k]) ? mk[k] - s.lead(name, cat) : NaN);
    const hiss = at('hiss', 'hissBoth', 'any');
    if (!g.open && run.pos >= hiss - 12) { g.open = 1; s.prepare('hissBoth', 'any', true); }
    if (!g.hiss && run.pos >= Math.floor(hiss)) { g.hiss = run.pos + 1; if (run.pos <= hiss + 6) s.play('hissBoth', 'any'); }
    if (!g.slap && run.pos >= mk.slap - 1) { g.slap = run.pos; s.stop('hissBoth', 0.04); }
  }
  function soundEnd(run, kind) { if (run.kind === 'walk') return; const s = SND(); if (s && run.snd && kind !== 'complete') s.stop('hissBoth', 0.15); } // 跳过、出事：跟着收
  const dbg = { slow: 1, fetchDelayMs: 0, dir: null, firstWaitMs: null, timerClock: false, holdAt: null, walkBase: null }; // holdAt：放到这一帧就停住（截图用，null = 不停） // 只给测试用：淡入淡出放慢倍数、每个文件故意晚读多少毫秒、换片子目录、改 1.5 秒、用 setTimeout(16) 代替动画帧走片子（面板在后台时验逻辑用，不算实时）；walkBase：有值时每只猫的走动素材夹 = walkBase + '/' + 猫 id（盖过登记表的 walk；试玩脚本里网址 ?walkbase= 给初值）
  const nextTick = (fn) => (dbg.timerClock ? setTimeout(() => fn(performance.now()), 16) : requestAnimationFrame(fn));

  const params = new URLSearchParams(location.search);
  if (SELF_NEXT) dbg.walkBase = (params.get('walkbase') || '').replace(/\/+$/, '') || null; // 只在试玩脚本里认这个参数
  let urlClip = params.get('clip') === '0' ? false : params.get('clip') === '1' ? true : null;
  const safe = (fn, dflt) => { try { return fn(); } catch (e) { return dflt; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = () => performance.now();

  let REG = null;
  // 登记表：试玩脚本先读 cats.next.json、读不到（没有这个文件 / 不是 JSON）再读 cats.json；正式脚本只读 cats.json
  const regReady = (async () => {
    for (const f of SELF_NEXT ? ['cats.next.json', 'cats.json'] : SELF_SLIM ? ['cats.json'] : ['cats.json']) {
      try { const r = await fetch(f, { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); if (j) { REG = j; return j; } } } catch (e) { /* 读不到，试下一个 */ }
    }
    return null;
  })();
  function pairOf(from, to) {
    const t = REG && Array.isArray(REG.transitions) ? REG.transitions : [];
    return t.find((x) => x && x.from === from && x.to === to && typeof x.dir === 'string' && x.dir) || null;
  }
  // 这只猫的走动素材夹（相对页面）：登记表 cats 里这只猫的 walk；dbg.walkBase 有值时盖过登记表（= walkBase + '/' + id）。没有就是 null
  function walkOf(id) {
    if (dbg.walkBase) return String(dbg.walkBase).replace(/\/+$/, '') + '/' + id;
    const c = REG && Array.isArray(REG.cats) ? REG.cats.find((x) => x && x.id === id) : null;
    return c && typeof c.walk === 'string' && c.walk ? c.walk.replace(/\/+$/, '') : null;
  }
  function enabled() {
    if (urlClip !== null) return urlClip;
    try { return localStorage.getItem(CLIP_KEY) !== '0'; } catch (e) { return true; }
  }
  function dropUrlClip() {
    urlClip = null;
    safe(() => { const u = new URL(location.href); if (u.searchParams.has('clip')) { u.searchParams.delete('clip'); history.replaceState(history.state, '', u.href); } });
  }
  function setEnabled(v) {
    v = !!v;
    try { localStorage.setItem(CLIP_KEY, v ? '1' : '0'); } catch (e) { /* 无所谓 */ }
    dropUrlClip();
    const f = Shell.frame(); if (f) safe(() => f.contentWindow.postMessage({ type: 'tc-clip-state', on: v }, location.origin));
    return v;
  }

  // ───────────────────────── 过场层 ─────────────────────────
  let layer = null, lctx = null, grad = null;
  function ensureLayer() {
    if (layer) return layer;
    layer = document.createElement('canvas');
    layer.id = 'clip-layer'; layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, { position: 'fixed', left: '0px', top: '0px', width: '0px', height: '0px', pointerEvents: 'none', zIndex: '5', opacity: '0', display: 'none' });
    layer.width = layer.height = 0;
    document.body.appendChild(layer); // 在所有猫 iframe 上面（z-index 5，iframe 没有 z-index），#shell-note（z-index 10）下面
    lctx = layer.getContext('2d');
    return layer;
  }
  // 舞台在屏幕上的矩形：从当前那张猫页面报的"参考猫基础画面矩形"算
  function refRectOf(f) {
    const r = safe(() => f.contentWindow.TC.geom().refRect, null);
    return r && [r.left, r.top, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0 ? r : null;
  }
  function stageRect(M, rr) {
    const sr = rr.width / M.ref.frameW;
    return { left: rr.left + M.stage.x0 * sr, top: rr.top + M.stage.y0 * sr, width: M.stage.w * sr, height: M.stage.h * sr };
  }
  function placeLayer(run) {
    const rr = refRectOf(run.oldFrame) || (run.newFrame && refRectOf(run.newFrame)) || run.rr;
    if (!rr) return;
    run.rr = rr;
    const s = stageRect(run.M, rr), st = layer.style;
    const L = s.left + 'px', T = s.top + 'px', W = s.width + 'px', H = s.height + 'px';
    if (st.left !== L) st.left = L; if (st.top !== T) st.top = T; if (st.width !== W) st.width = W; if (st.height !== H) st.height = H;
  }
  function drawFrame(run, i) {
    const e = run.bms.get(i); if (!e || !e.bm) return false;
    const w = layer.width, h = layer.height;
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, w, h);
    lctx.imageSmoothingEnabled = true; lctx.imageSmoothingQuality = 'high';
    lctx.drawImage(e.bm, 0, 0, w, h);
    if (grad) { lctx.globalCompositeOperation = 'destination-in'; lctx.fillStyle = grad; lctx.fillRect(0, 0, w, h); lctx.globalCompositeOperation = 'source-over'; }
    run.drawn = i;
    return true;
  }
  // 淡入淡出：Web Animations，后台不走时 setTimeout 保底（最多多等 0.4 秒）；结束后把值写进 style，动画取消
  async function fadeEl(el, from, to, ms) {
    let a = null;
    try { a = el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'linear', fill: 'forwards' }); } catch (e) { a = null; }
    await Promise.race([a ? a.finished.catch(() => {}) : Promise.resolve(), sleep(ms + 400)]);
    el.style.opacity = String(to);
    if (a) safe(() => a.cancel());
  }

  // ───────────────────────── 一次过场 ─────────────────────────
  let cur = null;          // 正在放的这一次
  let lastRun = null;      // 上一次（放完的或没放的）
  const runs = [];         // 最近 30 次（给 history() 配 clip 用）

  function newRun(o) {
    const r = { from: o.from, to: o.to, oldFrame: o.oldFrame, newFrame: null, newErr: null, tCall: now(), phase: 'loading',
      clip: false, reason: null, endKind: null, skipReq: false, M: null, dir: null, rr: null, kind: null, walk: null, urlOf: null,
      blobs: null, blobBytes: 0, bms: new Map(), decoding: 0, nextFetch: 0, fetched: 0, aborted: false,
      dw: 0, dh: 0, liveBytes: 0, peakBytes: 0, pos: 0, t0: 0, f0: 0, waitSince: 0, looping: false, drawn: -1,
      shownAt: [], misses: 0, missesBeforeNew: 0, fadeInAt: null, playAt: null, newReadyAt: null, totalMs: null, notify: null };
    r.endP = new Promise((res) => { r.resolveEnd = res; });
    runs.push(r); if (runs.length > 30) runs.shift();
    lastRun = r;
    return r;
  }
  function endRun(run, kind) { if (!run.endKind) { run.endKind = kind; run.resolveEnd(kind); } }
  const layerBytes = () => (layer ? layer.width * layer.height * 4 : 0);
  function track(run) { const live = run.liveBytes + layerBytes(); if (live > run.peakBytes) run.peakBytes = live; }
  function wake(run) { const n = run.notify; run.notify = null; if (n) n(); }

  // 读文件：按帧号顺序排队，同时最多 FETCH_PAR 个
  function startFetch(run) {
    const M = run.M;
    run.blobs = new Array(M.count).fill(null);
    const worker = async () => {
      while (!run.aborted && run.nextFetch < M.count) {
        const i = run.nextFetch++;
        try {
          if (dbg.fetchDelayMs > 0) await sleep(dbg.fetchDelayMs);
          const url = run.urlOf(i); // 第 i 帧在哪个文件：pair 是 <片子夹>/帧名；walk 是旧猫 out 的前 n1 帧、后面接新猫 in 的帧
          const ref = window.TCPacks && window.TCPacks.lookup(url);
          let b;
          if (ref) b = await window.TCPacks.load(ref);
          else { const r = await fetch(url); if (!r.ok) throw new Error(r.status); b = await r.blob(); }
          if (run.aborted) return;
          run.blobs[i] = b; run.blobBytes += b.size || 0; run.fetched++;
        } catch (e) { if (!run.aborted) console.warn('过场片子读不到第 ' + i + ' 帧'); }
        pump(run);
      }
    };
    for (let k = 0; k < FETCH_PAR; k++) worker();
  }
  // 解码窗口：当前帧往前 BEHIND、往后 AHEAD；窗口外的 close()
  function pump(run) {
    if (run.aborted || !run.blobs) return;
    const lo = run.pos - BEHIND, hi = run.pos + AHEAD;
    if (window.TCPacks) { const e = run.bms.get(run.pos); if (!e || !e.bm) window.TCPacks.rush(run.blobs[run.pos]); }
    for (const [i, e] of run.bms) if (i < lo || i > hi) { if (e.bm) { run.liveBytes -= e.bytes; e.bm.close(); e.bm = null; } e.dead = true; run.bms.delete(i); }
    for (let i = Math.max(0, run.pos); i <= hi && i < run.M.count && run.decoding < DECODE_PAR; i++) {
      if (run.bms.has(i) || !run.blobs[i]) continue;
      const e = { bm: null, bytes: 0, dead: false };
      run.bms.set(i, e); run.decoding++;
      (window.TCPacks ? window.TCPacks.bitmap : window.createImageBitmap.bind(window))(run.blobs[i], { resizeWidth: run.dw, resizeHeight: run.dh, resizeQuality: 'high', premultiplyAlpha: 'premultiply' })
        .then((b) => {
          if (e.dead || run.aborted) { b.close(); return; }
          e.bm = b; e.bytes = b.width * b.height * 4; run.liveBytes += e.bytes; track(run);
        }, (err) => { if (!e.dead) { run.bms.delete(i); console.warn('过场片子第 ' + i + ' 帧解不开'); } })
        .finally(() => { run.decoding--; wake(run); pump(run); });
    }
  }
  const firstReady = (run) => { for (let i = 0; i < Math.min(FIRST_N, run.M.count); i++) { const e = run.bms.get(i); if (!e || !e.bm) return false; } return true; };
  function cleanup(run) {
    run.aborted = true; run.looping = false;
    for (const e of run.bms.values()) { e.dead = true; if (e.bm) { e.bm.close(); e.bm = null; } }
    run.bms.clear(); run.liveBytes = 0; run.blobs = null;
    if (window.TCPacks) for (const d of run.walk ? [run.walk.from + '/' + run.walk.outDir, run.walk.to + '/' + run.walk.inDir] : run.dir ? [run.dir] : []) window.TCPacks.drop(d + '/');
    if (layer) {
      safe(() => { for (const a of layer.getAnimations()) a.cancel(); });
      lctx.clearRect(0, 0, layer.width, layer.height);
      layer.width = layer.height = 0; layer.style.opacity = '0'; layer.style.display = 'none';
    }
    grad = null;
    if (cur === run) cur = null;
    run.phase = 'idle';
  }

  const num = (v) => (Number.isFinite(+v) ? +v : NaN);
  const close = (a, b) => Math.abs(num(a) - num(b)) < 0.01;
  const placeOf = (id) => { const c = REG && Array.isArray(REG.cats) ? REG.cats.find((x) => x && x.id === id) : null; return (c && c.place) || { k: 1, dx: 0, dy: 0 }; }; // 登记表里没写 place 的猫（参考猫）按 k 1、dx 0、dy 0
  const frameName = (M, i) => M.pattern.replace('%04d', String(i).padStart(4, '0'));
  // 读一份走动清单：{ M } 或 { why }
  async function readWalk(dir) {
    try { const r = await fetch(dir + '/manifest.json', { cache: 'no-cache' }); if (!r.ok) return { why: 'manifest-' + r.status }; const M = await r.json(); if (window.TCPacks && M) window.TCPacks.register(dir + '/manifest.json', M.packs); return { M }; } catch (e) { return { why: 'manifest-unreadable' }; }
  }
  // 走掉接走进来：读旧猫、新猫两份清单，检查，拼成一份 tick 用的清单（run.M）。返回 { M, walk }，或不放的原因（字符串，同时在控制台说清是哪一项）
  async function walkPrecheck(o, dirA, dirB) {
    const [ra, rb] = await Promise.all([readWalk(dirA), readWalk(dirB)]);
    if (ra.why || rb.why) { console.warn('走掉接走进来：清单读不到，走默认叠化：', { [o.from]: ra.why || 'ok', [o.to]: rb.why || 'ok' }); return ra.why || rb.why; }
    const A = ra.M, B = rb.M;
    const bad = (what) => { console.warn('走掉接走进来：清单不完整，不放，走默认叠化：' + what); return 'manifest-bad'; };
    const mismatch = (what, detail) => { console.warn('走掉接走进来：两份清单 / 登记表对不上，不放，走默认叠化：' + what, detail || ''); return 'manifest-mismatch'; };
    const shape = (M, who, seg) => { // 一份清单自己要齐：返回问题说明或 null
      if (!M || typeof M !== 'object') return who + ' 的清单不是对象';
      if (M.kind !== 'walk') return who + ' 的 kind 不是 walk';
      if (!(M.fps > 0) || !(M.width > 0) || !(M.height > 0)) return who + ' 缺 fps / width / height';
      if (typeof M.pattern !== 'string' || !M.pattern.includes('%04d')) return who + ' 的 pattern 不对';
      if (!M.stage || !Number.isFinite(+M.stage.x0) || !Number.isFinite(+M.stage.y0) || !(M.stage.w > 0) || !(M.stage.h > 0)) return who + ' 缺 stage';
      if (!M.ref || typeof M.ref.id !== 'string' || !(M.ref.frameW > 0) || !(M.ref.frameH > 0)) return who + ' 缺 ref';
      if (!M.place || !(M.place.k > 0) || !Number.isFinite(+M.place.dx) || !Number.isFinite(+M.place.dy)) return who + ' 缺 place（k / dx / dy）';
      if (!M[seg] || !(M[seg].count > 0) || !Number.isInteger(+M[seg].count)) return who + ' 的 ' + seg + '.count 不是正整数';
      return null;
    };
    const p = shape(A, o.from, 'out') || shape(B, o.to, 'in');
    if (p) return bad(p);
    if (A.cat !== o.from) return mismatch(o.from + ' 的夹里清单的 cat 是 ' + A.cat);
    if (B.cat !== o.to) return mismatch(o.to + ' 的夹里清单的 cat 是 ' + B.cat);
    for (const k of ['fps', 'width', 'height']) if (!close(A[k], B[k])) return mismatch('两份清单的 ' + k + ' 不一样：' + A[k] + ' / ' + B[k]);
    if (A.pattern !== B.pattern) return mismatch('两份清单的 pattern 不一样：' + A.pattern + ' / ' + B.pattern);
    for (const k of ['x0', 'y0', 'w', 'h']) if (!close(A.stage[k], B.stage[k])) return mismatch('两份清单的 stage.' + k + ' 不一样：' + A.stage[k] + ' / ' + B.stage[k]);
    if (A.ref.id !== B.ref.id || !close(A.ref.frameW, B.ref.frameW) || !close(A.ref.frameH, B.ref.frameH)) return mismatch('两份清单的 ref 不一样', { A: A.ref, B: B.ref });
    const ref = REG && REG.ref;
    if (!ref || A.ref.id !== ref.id || !close(A.ref.frameW, ref.frameW) || !close(A.ref.frameH, ref.frameH)) return mismatch('清单的 ref 和登记表的 ref 对不上', { manifest: A.ref, registry: ref });
    for (const [M, id] of [[A, o.from], [B, o.to]]) {
      const pl = placeOf(id);
      if (!close(M.place.k, pl.k) || !close(M.place.dx, pl.dx) || !close(M.place.dy, pl.dy)) return mismatch(id + ' 的 place 和登记表差 0.01 以上（片子是按别的摆位做的）', { manifest: M.place, registry: pl });
    }
    const n1 = +A.out.count, n2 = +B.in.count, ef = (k) => Math.max(num(A.edgeFade && A.edgeFade[k]) || 0, num(B.edgeFade && B.edgeFade[k]) || 0);
    return {
      M: { version: 1, kind: 'walk', count: n1 + n2, fps: +B.fps, width: +B.width, height: +B.height, pattern: B.pattern, stage: B.stage, ref: B.ref, place: { to: B.place }, edgeFade: { left: ef('left'), right: ef('right') }, marks: {} },
      walk: { n1, n2, from: dirA, to: dirB, outDir: String(A.out.dir || 'out').replace(/^\/+|\/+$/g, ''), inDir: String(B.in.dir || 'in').replace(/^\/+|\/+$/g, '') }
    };
  }

  async function precheck(run, o) {
    await regReady;
    const pair = pairOf(o.from, o.to);
    const dirA = pair ? null : walkOf(o.from), dirB = pair ? null : walkOf(o.to); // 没有整段的这一对：旧猫有“走掉”、新猫有“走进来”就接起来放
    if (!pair && !(dirA && dirB)) return 'not-registered';
    if (!enabled()) return 'off';
    if (document.visibilityState !== 'visible') return 'hidden';
    let M = null, walk = null;
    if (pair) {
      run.dir = (dbg.dir || pair.dir).replace(/\/+$/, '');
      try { const r = await fetch(run.dir + '/manifest.json', { cache: 'no-cache' }); if (!r.ok) return 'manifest-' + r.status; M = await r.json(); if (window.TCPacks && M) window.TCPacks.register(run.dir + '/manifest.json', M.packs); } catch (e) { return 'manifest-unreadable'; }
      if (!M || !(M.count > 0) || !(M.width > 0) || !(M.height > 0) || !(M.fps > 0) || typeof M.pattern !== 'string' || !M.stage || !M.ref || !M.place || !M.place.to) return 'manifest-bad';
      const ref = REG && REG.ref;
      const pl = placeOf(o.to);
      const okRef = ref && M.ref.id === ref.id && close(M.ref.frameW, ref.frameW) && close(M.ref.frameH, ref.frameH);
      const okPl = close(M.place.to.k, pl.k) && close(M.place.to.dx, pl.dx) && close(M.place.to.dy, pl.dy);
      if (!okRef || !okPl || (M.from && M.from !== o.from) || (M.to && M.to !== o.to)) {
        console.warn('过场片子是按别的摆位做的，不放：', { manifest: { ref: M.ref, place: M.place.to, from: M.from, to: M.to }, cats: { ref, place: pl } });
        return 'manifest-mismatch';
      }
    } else {
      const w = await walkPrecheck(o, dirA, dirB);
      if (typeof w === 'string') return w;
      M = w.M; walk = w.walk;
    }
    const rr = refRectOf(o.oldFrame);
    if (!rr) return 'no-refRect';
    run.M = M; run.rr = rr;
    run.kind = walk ? 'walk' : 'pair'; run.walk = walk;
    run.urlOf = walk ? (i) => (i < walk.n1 ? walk.from + '/' + walk.outDir + '/' + frameName(M, i) : walk.to + '/' + walk.inDir + '/' + frameName(M, i - walk.n1))
      : (i) => run.dir + '/' + frameName(M, i);
    // 解码 / 画布大小 = 舞台 CSS 尺寸 × devicePixelRatio，不超过片子原图
    const s = stageRect(M, rr), dpr = window.devicePixelRatio || 1;
    run.dw = Math.max(1, Math.min(M.width, Math.round(s.width * dpr)));
    run.dh = Math.max(1, Math.round(run.dw * M.height / M.width));
    return null;
  }

  async function fallback(run, o, why) {
    run.clip = false; run.reason = why; run.phase = 'idle';
    try { return await Shell.defaultTransition(o); } finally { run.totalMs = now() - run.tCall; }
  }

  // 放片子：按 24 帧/秒走，没解码好的帧停在当前帧等（不跳帧）
  function tick(run, t) {
    if (!run.looping) return;
    nextTick((tt) => tick(run, tt));
    const M = run.M, last = M.count - 1;
    if (dbg.holdAt !== null && run.pos >= dbg.holdAt) { run.t0 = t; run.f0 = run.pos; run.waitSince = 0; } // 只给测试用：停在这一帧
    else if (run.pos < last) {
      const target = run.f0 + Math.floor((t - run.t0) / 1000 * M.fps);
      if (target > run.pos) {
        const next = run.pos + 1, e = run.bms.get(next);
        if (e && e.bm) {
          run.pos = next; run.waitSince = 0;
          drawFrame(run, next); soundStep(run); run.shownAt[next] = now() - run.tCall;
          if (target > next) { const m = target - next; run.misses += m; if (!run.newFrame) run.missesBeforeNew += m; run.t0 = t; run.f0 = next; }
        } else {
          run.misses++; if (!run.newFrame) run.missesBeforeNew++;
          run.t0 = t; run.f0 = run.pos;
          if (!run.waitSince) run.waitSince = t;
        }
      }
      if (run.waitSince && t - run.waitSince > STALL_MS) { endRun(run, 'stall'); return; }
    }
    pump(run);
    placeLayer(run);
    if (run.pos >= last && !run.newFrame) run.phase = 'waiting';
    if (run.newFrame && (run.skipReq || run.pos >= last)) endRun(run, run.skipReq && run.pos < last ? 'skip' : 'complete');
  }

  async function rollback(run) { // 新页载入失败：旧猫淡回来 → 过场层淡出 → 清理
    run.phase = 'ending'; run.looping = false;
    safe(() => run.oldFrame.contentWindow.__tc.clipState(false, { fadeMs: OLD_OUT_MS * dbg.slow }));
    await sleep(OLD_OUT_MS * dbg.slow);
    if (layer && layer.style.display !== 'none') await fadeEl(layer, +layer.style.opacity || 0, 0, END_LAYER_MS * dbg.slow);
    cleanup(run);
  }
  function idle0(f) { return !!safe(() => f.contentWindow.__tc.idleAt(0), false); }
  async function ending(run, nf) {
    run.phase = 'ending'; run.looping = false;
    Shell.syncState(run.oldFrame, nf);
    run.idle0 = idle0(nf);
    nf.style.opacity = '1';                                     // 新页在旧页下面，先整张露出来
    await fadeEl(run.oldFrame, 1, 0, END_OLD_MS * dbg.slow);    // 旧页淡掉（过场层还不透明，盖着键盘）
    idle0(nf);                                                  // 再拨一次：上面 150 毫秒里新猫的待机走了几帧，这时还被过场层盖着
    placeLayer(run);
    await fadeEl(layer, 1, 0, END_LAYER_MS * dbg.slow);         // 过场层淡出，露出新猫
    cleanup(run);
  }

  async function clipTransition(o) {
    const run = newRun(o);
    const why = await precheck(run, o);
    if (why) return fallback(run, o, why);
    cur = run;
    o.whenNewReady.then((f) => { run.newFrame = f; run.newReadyAt = now() - run.tCall; wake(run); },
      (e) => { run.newErr = e; wake(run); if (run.phase !== 'loading') endRun(run, 'error'); });
    const onVis = () => { if (document.visibilityState !== 'visible') { wake(run); if (run.phase !== 'loading') endRun(run, 'hidden'); } };
    document.addEventListener('visibilitychange', onVis);
    try {
      // 1. 读、解码前 12 帧（点下去 1.5 秒内）
      ensureLayer();
      startFetch(run); pump(run);
      const deadline = run.tCall + (dbg.firstWaitMs || FIRST_WAIT_MS);
      let r = null;
      while (!r) {
        if (run.newErr) r = 'error';
        else if (document.visibilityState !== 'visible') r = 'hidden';
        else if (firstReady(run)) r = 'ok';
        else if (now() >= deadline) r = 'first-timeout';
        else await new Promise((res) => { run.notify = res; setTimeout(res, Math.max(1, Math.min(50, deadline - now()))); });
      }
      if (r === 'error') { cleanup(run); run.reason = 'new-failed'; throw run.newErr; }
      if (r !== 'ok') { cleanup(run); return fallback(run, o, r); }

      // 2. 过场层画第 0 帧，200 毫秒淡入；旧猫在下面保持不透明
      run.clip = true;
      safe(() => { const I = o.oldFrame.contentWindow.__interact; if (I && ((I.wand && I.wand.on) || (I.hang && I.hang.mode !== 'off'))) I.reset(); });
      layer.width = run.dw; layer.height = run.dh;
      const fl = Math.min(0.5, ((run.M.edgeFade && run.M.edgeFade.left) || 0) / run.M.stage.w), fr = Math.min(0.5, ((run.M.edgeFade && run.M.edgeFade.right) || 0) / run.M.stage.w);
      grad = null;
      if (fl > 0 || fr > 0) {
        grad = lctx.createLinearGradient(0, 0, layer.width, 0);
        grad.addColorStop(0, fl > 0 ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,1)'); grad.addColorStop(fl, 'rgba(0,0,0,1)');
        grad.addColorStop(1 - fr, 'rgba(0,0,0,1)'); grad.addColorStop(1, fr > 0 ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,1)');
      }
      track(run);
      placeLayer(run); drawFrame(run, 0);
      layer.style.opacity = '0'; layer.style.display = '';
      run.phase = 'fadein'; run.fadeInAt = now() - run.tCall;
      await fadeEl(layer, 0, 1, FADEIN_MS * dbg.slow);

      // 3. 片子开始走；旧页进过场状态
      if (!run.endKind) {
        run.phase = 'playing';
        safe(() => run.oldFrame.contentWindow.__tc.clipState(true, { target: o.to, fadeMs: OLD_OUT_MS * dbg.slow }));
        run.t0 = now(); run.f0 = 0; run.pos = 0; run.playAt = run.t0 - run.tCall; run.shownAt[0] = run.playAt;
        run.looping = true; soundStart(run);
        nextTick((t) => tick(run, t));
      }
      const kind = await run.endP;
      run.looping = false; soundEnd(run, kind);
      if (kind === 'error') { run.reason = 'new-failed'; await rollback(run); throw run.newErr; }
      if (kind !== 'complete') run.reason = kind; // skip / stall / hidden：提前结束
      // 4–6. 等新页 → 收尾
      if (!run.newFrame) run.phase = 'waiting';
      let nf;
      try { nf = await o.whenNewReady; } catch (e) { run.reason = 'new-failed'; await rollback(run); throw e; }
      await ending(run, nf);
      return undefined;
    } catch (e) {
      if (run.phase !== 'idle') { // 自己出错（不是新页失败）：旧猫回来，过场层收掉，错交给外壳
        console.warn('过场出错');
        safe(() => run.oldFrame.contentWindow.__tc.clipState(false, { fadeMs: 0 }));
        cleanup(run);
      }
      throw e;
    } finally {
      document.removeEventListener('visibilitychange', onVis);
      run.totalMs = now() - run.tCall;
      if (cur === run) cur = null;
    }
  }

  // 放着的时候再点一下目标那只猫的按钮 = 跳过（猫页面发 tc-switch；外壳那边会回 busy，不管它）
  function skip() {
    const run = cur;
    if (!run || !run.clip || run.phase === 'ending' || run.phase === 'idle') return false;
    run.skipReq = true; wake(run);
    return true;
  }
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    const d = e.data || {};
    if (d.type === 'tc-switch' && cur && e.source === safe(() => cur.oldFrame.contentWindow, null) && d.cat === cur.to) skip();
    else if (d.type === 'tc-clip') { const f = Shell.frame(); if (f && e.source === safe(() => f.contentWindow, null)) dropUrlClip(); } // 猫页面上点了开关（它自己已经写了 localStorage）
  });

  function summary(run) {
    if (!run) return null;
    let maxGap = 0, prev = null, shown = 0;
    for (const t of run.shownAt) { if (t === undefined) continue; shown++; if (prev !== null) maxGap = Math.max(maxGap, t - prev); prev = t; }
    return { from: run.from, to: run.to, clip: run.clip, reason: run.reason, endKind: run.endKind, phase: run.phase,
      kind: run.kind, n1: run.walk ? run.walk.n1 : null, walk: run.walk ? { n1: run.walk.n1, n2: run.walk.n2, from: run.walk.from, to: run.walk.to } : null, // kind：'pair'（整段）/ 'walk'（旧猫走掉 + 新猫走进来）/ null（没放）；n1：walk 时旧猫 out 的帧数（第 n1 帧起是新猫的 in）
      fadeInAtMs: run.fadeInAt === null ? null : +run.fadeInAt.toFixed(1), playAtMs: run.playAt === null ? null : +run.playAt.toFixed(1),
      newReadyMs: run.newReadyAt === null ? null : +run.newReadyAt.toFixed(1), totalMs: run.totalMs === null ? null : +run.totalMs.toFixed(1),
      shownAt: run.shownAt.map((t) => (t === undefined ? null : +t.toFixed(1))), shown, count: run.M ? run.M.count : 0, lastShown: run.pos,
      misses: run.misses, missesBeforeNew: run.missesBeforeNew, maxGapMs: +maxGap.toFixed(1),
      peakMB: +(run.peakBytes / MB).toFixed(1), blobMB: +(run.blobBytes / MB).toFixed(1), decodeSize: [run.dw, run.dh], idle0: run.idle0 };
  }
  Shell.setTransition(clipTransition);
  const origHistory = Shell.history;
  Shell.history = () => origHistory().map((h) => {
    const t = h.t0 + (h.transT0 || 0);
    const r = runs.find((x) => Math.abs(x.tCall - t) < 30);
    return Object.assign({}, h, { clip: !!(r && r.clip) });
  });
  Shell.clip = {
    get enabled() { return enabled(); },
    setEnabled,
    available: (from, to) => !!pairOf(from, to) || !!(walkOf(from) && walkOf(to)),
    skip,
    layerRect() { if (!layer || layer.style.display === 'none') return null; const r = layer.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
    state() {
      const run = cur;
      if (!run) return { phase: 'idle', frame: -1, count: 0, misses: 0, maxGapMs: 0, liveMB: 0, peakMB: lastRun ? +(lastRun.peakBytes / MB).toFixed(1) : 0 };
      const s = summary(run);
      return { phase: run.phase, frame: run.drawn, count: s.count, misses: run.misses, maxGapMs: s.maxGapMs, liveMB: +((run.liveBytes + layerBytes()) / MB).toFixed(1), peakMB: s.peakMB };
    },
    last: () => summary(lastRun),
    debug: dbg
  };
})();
