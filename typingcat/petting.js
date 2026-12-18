/* 哒哒猫 · 撸猫层
 *
 * 点"撸猫"按钮：猫从打字的样子趴下（片子 pet_enter）；鼠标在它身上划就是摸（不用按下），摸哪儿演哪段；再点一下（或连着打 6 个键）坐起来回去打字。
 * 只通过 window.TC / window.__tc（播放器）和 window.__interact（互动层）打交道。打字的猫在撸猫状态里借用播放器的"过场状态"藏起来
 *   （__tc.clipState(true, { owner: 'pet', keepSize: true })）。
 *
 * 内存和刷新策略
 *   - 撸猫状态没开：没有在转的循环、没有定时器（只有页面载好后 3 秒那一次预读）、没有解码好的帧。压缩的原文件只留 pet_enter 那一条。
 *   - 画在自己的画布上（#pet-layer，不接鼠标）；要画的和上一帧一样就不重画；只清上一帧和这一帧的外框。
 *   - 趴着 / 翻肚皮没人摸、只在转待机循环：不用每秒 60 次的动画帧，用 setTimeout 睡到片子换下一帧那一刻（每秒最多干活 = 片子帧率）。
 *     鼠标一动就叫醒。__pet.due() 和播放器的 __tc.idleDue() 一个意思（给以后桌面外壳用）。
 *   - 待机那一圈整圈记住（不然每秒要重解 24 张）；记不下时只记一部分（固定那几张，不是"刚播过的"）。
 * 时间用自己的钟：平时按真实时间走；__pet.manual(true) 以后只有 __pet.step(dt) 推进（自测用）。
 * 声音：方案第 10 节作废。正在摸、开心值 > 20 的每一帧叫一次 TCSound.loop('purr', 猫)；烦了、被抱住蹬那一刻 TCSound.stop('purr')。别的声音一个不加。
 * 动作衔接
 *   - 反应片子半路收不再从"姿势差得远"的帧直接淡（真片子上叠出两只猫）：先赶到安静帧再淡（leave / checkLeave、CONFIG.hurry / calm）。
 *   - 常驻的头几帧只在手在猫身上时留（CONFIG.hotMs），没人摸时池子里只有待机那一圈。进撸猫状态扔打字那边的帧（dropTypingCache: true）。
 *   - 摸着的时候基准帧的区域也算猫（CONFIG.holdPad）；抱住时抽走 1.5 个头宽才松；摸太快不涨开心值、烦得快一点。
 * 不同猫的姿势配置
 *   - CONFIG.calm 加布偶猫的安静帧表；清单的 config 字段盖 CONFIG 的同名项（applyConfig）；翻过来 / 翻回去后还在摸的那一下"背 ↔ 肚子"跟着换（rezone）。
 */
(function () {
  'use strict';

  // ───────────────────────── 可调的数（初值照方案第 5 节）─────────────────────────
  const CONFIG = {
    // 摸的判定（5.1）
    hitAlpha: 0.35,       // 这一点周围 7×7 像素最大不透明度 ≥ 它算猫
    hitBox: 7,
    zonePad: 12,          // 区域多边形往外放这么多舞台单位
    startWindowMs: 600, startHeads: 0.6, // 最近 600 毫秒在猫身上走过 ≥ 0.6 个头宽 → 开始摸
    stopStillMs: 700,     // 700 毫秒没动 → 停手
    stopOffMs: 250,       // 离开猫 250 毫秒以上 → 停手
    zoneSwitchMs: 400,    // 摸着的时候换到别的块里待够这么久才换
    holdPad: 24,          // P3b：摸着的时候，鼠标在基准帧的区域里（往外放这么多舞台单位）也算在猫身上（片子里身子会挪开，不算断）
    // 两个数（5.2）
    joyPerSec: { head: 14, back: 12, belly: 8 },
    joyDecayAfterMs: 3000, joyDecayPerSec: 4,
    joyAnnoy: -25, joyTrap: -20, joyAfterRollBack: 25,
    irkFastPerSec: 60, irkTouchyPerSec: 25, irkDecayPerSec: 15, irkAfterAnnoy: 30, // P3b：太快 40 → 60（40 时快摸约 4.5 秒才烦，看不出是因为快）
    fastWindowMs: 500, fastCssPerSec: 1100, fastHeadsPerSec: 8, fastHoldMs: 1000, // 太快：最近 500 毫秒平均速度 ≥ 1100 CSS 像素/秒、≥ 8 个头宽/秒，连着 1 秒
    rollJoy: 60, rollStrokeMs: 2500, rollAfterBackMs: 15000,
    rollZoneMs: 2500,     // 当前这一块的反应片子自己已经演了这么久才许翻（换块重新算；不然摸头摸高兴了挪到背上，摸背还没演出来就翻了）
    rubNeedMs: [3500, 6500], rubFastK: 2,
    trapKicksToRollBack: 2, bellyLonelyMs: 12000,
    grabLetGoHeads: 1.5,  // 抱住的时候，鼠标离开抱住那一刻的位置超过这么多个头宽 → 松手（P3b：0.5 → 1.5。人正在来回摸，手本来就在动，0.5 一抱就松）
    grabGraceMs: 400,     // P3b：抱住以后这么久里不算"抽走"（人反应不过来）
    purrJoy: 20,          // 开心值 > 它才呼噜
    // 播法
    fps: 24,
    xfFrames: 5,          // 从基准帧 / 别的反应淡进来
    loopXfFrames: 4,      // 循环段尾 → 头
    outFarFrames: 12,     // 停手时离 out 还有这么多帧以上：5 帧淡到 out（这只猫没有"安静帧表"时才这样；有表照下面）
    // P3b：反应片子半路要收（停手、头 ↔ 背换块、翻身 / 烦了 / 抱住 / 坐起来）时不从"姿势差得远"的帧直接淡（真片子上会出两只猫叠在一起的重影）：
    //   先按 hurry 倍速往前播到下一个"安静帧"（和收尾那一帧 out 长得像），再 5 帧淡到 out；要换别的片子的，out 那段再按 hurryOut 倍速播完，回到基准帧再接新的。
    hurry: 2, hurryOut: 2,
    // 安静帧表（按猫）：[a, b] 段里的帧和 out 那帧平均差 ≤ 约 13（深灰底上量，片子平常相邻两帧差 3–5），从这儿淡过去看不出重影。
    //   letGo：抱住时把手抽走，先播到 ok 段，再淡到 to 那一帧（抱着那段里最"居中"的一帧），接着自然播到松手。没有表的猫照旧做法。
    calm: {
      orange: {
        lie_head: { n: 140, ok: [[0, 139]] },
        lie_back: { n: 140, ok: [[8, 21], [47, 52], [77, 80], [106, 139]] },
        belly_rub: { n: 140, ok: [[0, 22], [102, 139]] },
        belly_trap: { n: 116, letGo: { to: 76, ok: [[42, 78]] } }
      },
      // 布偶猫（深灰底和 out 差 ≤ 13）
      //   抱住那段整段都和第 72 帧差 ≤ 21（橘猫从第 42 帧起才 ≤ 22），所以一抱住就能淡；第 72 帧到松手 80 差 12
      ragdoll: {
        lie_head: { n: 140, ok: [[0, 139]] },
        lie_back: { n: 140, ok: [[7, 22], [41, 54], [78, 82], [108, 130]] },
        belly_rub: { n: 118, ok: [[0, 23], [84, 117]] },
        belly_trap: { n: 116, letGo: { to: 72, ok: [[28, 78]] } }
      },
      // 银渐层
      silver: {
        lie_head: { n: 140, ok: [[0, 139]] },
        lie_back: { n: 140, ok: [[48, 52], [79, 83], [108, 111]] },
        belly_rub: { n: 140, ok: [[0, 18], [93, 139]] },
        belly_trap: { n: 116, letGo: { to: 59, ok: [[21, 81]] } }
      }
    },
    rate: { pet_enter: 1.2, pet_exit: 1.25, pet_exit_fast: 2, roll_back_exit: 1.6 },
    layerFadeMs: 200, skipFadeMs: 120, oldOutMs: 0,
    enterWaitMs: 1500,    // 点下去以后：打字 / 哈欠 / 哈气最多等这么久；pet_enter 前 12 帧最多等这么久
    firstN: 12,
    fallbackMs: 300,      // 没有 pet_enter / pet_exit（或 pet_enter 来不及）：叠化这么久
    keysToExit: 6, keysWindowMs: 2000, // 2 秒里 6 个非修饰键 → 自己坐起来
    keyExit: true,
    // 读文件、解码、内存（7.3、7.4）
    prefetchAfterMs: 3000,
    fetchPar: 4, decodePar: 3,
    ahead: 16, behind: 1, pinN: 4,
    hotMs: 1500,          // P3b：手在猫身上（这么久内在猫身上动过）或正在摸，才把这个姿势能马上开始的片子的头几帧解好留着；手不在猫身上只留待机那一圈
    poolMB: { big: 200, small: 120 }, // 分别适用于中 / 大档、桌宠 / 小档，确保待机循环的帧都能留在缓存。
    dropTypingCache: true, // 进入撸猫状态时释放打字帧缓存。回到打字状态后需要重新解码。
    maxDtMs: 100
  };

  const params = new URLSearchParams(location.search);
  const DEBUG = params.get('debug') === '1';
  if (params.get('petdrop') === '1') CONFIG.dropTypingCache = true;
  if (params.get('petdrop') === '0') CONFIG.dropTypingCache = false;
  const MB = 1048576;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };
  const $ = (id) => document.getElementById(id);

  // 样式表跟着脚本走（petting.next.js 旁边的 petting.next.css）
  (function addCss() {
    const src = (document.currentScript && document.currentScript.src) || '';
    const href = src ? src.replace(/\.js(\?.*)?$/, '.css') : 'petting.next.css';
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
  })();

  // ───────────────────────── 状态 ─────────────────────────
  let TC = null, PT = null;           // window.TC、window.__tc
  let M = null, BASE = '', CAT = 'orange';
  let available = false, disposed = false, manualMode = false;
  let now = 0;                        // 自己的钟（毫秒）
  const events = [];                  // 自测 / 调试看
  function note(kind, extra) { events.push(Object.assign({ t: Math.round(now), w: Math.round(performance.now()), kind }, extra || {})); if (events.length > 3000) events.splice(0, 1000); }
  const exitTimes = []; // 仅供连打退出判断使用，不放进调试状态
  const S = {
    phase: 'off',     // off | loading | entering | lie | rolling | belly | exiting
    pose: 'sit',      // sit | lie | belly
    cur: null,        // 正在播的：{ name, pos, rate, kind: 'trans' | 'idle' | 'react' | 'once', onEnd, stopping }
    xf: null,         // 淡化：{ from: items, t, ms }
    joy: 0, irk: 0,
    stroke: null,     // 正在摸：{ since, zone, cand, candSince, lastMoveAt, lastOnAt }
    lastStrokeAt: -1e9, lastRollBackAt: -1e9, fastSince: null,
    rub: 0, rubNeed: 5000, kicks: 0, bellySince: 0,
    grab: null,       // 抱住那段：{ ax, ay }
    pendingExit: null,// 半路上点了"回去"：{ fast }
    waiters: []
  };
  const ptr = { x: -1e4, y: -1e4, has: false, path: [], onCat: false, zone: null }; // path: [{ t, d, on }]

  // ───────────────────────── 画布 ─────────────────────────
  const layer = document.createElement('canvas');
  layer.id = 'pet-layer'; layer.setAttribute('aria-hidden', 'true');
  layer.width = layer.height = 0; layer.style.display = 'none'; layer.style.opacity = '0';
  const lctx = layer.getContext('2d');
  const G = { sr: 0, left: 0, top: 0, w: 0, h: 0, s: 0, cw: 0, ch: 0, key: '' }; // 舞台在屏幕上（CSS 像素）；s = 画布像素 / 片子像素
  let drawn = null, drawnRect = null;
  let dot = null;
  let dbgEl = null, zonesEl = null, showZones = false;

  // 撸猫层在屏幕上的位置：只在可能变了时重量（窗口大小、猫画布的大小 / 位置写法、像素比变了），外加每 2 秒核一次
  let geoKey = '', geoAt = -1e9;
  function geomMaybe() {
    const cv = $('cat'), cs = cv ? cv.style : null;
    const k = innerWidth + 'x' + innerHeight + '@' + (window.devicePixelRatio || 1) + '|' + (cs ? cs.width + ',' + cs.height + ',' + cs.right + ',' + cs.bottom : '') + '|' + document.documentElement.style.cssText;
    if (k === geoKey && now - geoAt < 2000 && G.cw) return true;
    geoKey = k; geoAt = now;
    return geomNow();
  }
  function geomNow() {
    const rr = safe(() => TC.geom().refRect, null);
    if (!rr || !(rr.width > 0) || !M) return false;
    const sr = rr.width / M.ref.frameW, st = M.stage;
    const left = rr.left + st.x0 * sr, top = rr.top + st.y0 * sr, w = st.w * sr, h = st.h * sr;
    const dpr = window.devicePixelRatio || 1;
    const s = Math.min(1, w * dpr / M.width);
    const cw = Math.max(1, Math.round(M.width * s)), ch = Math.max(1, Math.round(M.height * s));
    Object.assign(G, { sr, left, top, w, h });
    const L = left + 'px', T = top + 'px', W = w + 'px', H = h + 'px', ls = layer.style;
    if (ls.left !== L) ls.left = L; if (ls.top !== T) ls.top = T; if (ls.width !== W) ls.width = W; if (ls.height !== H) ls.height = H;
    if (cw !== G.cw || ch !== G.ch) { // 换了大小：画布、解好的帧都按新的大小重来
      G.s = s; G.cw = cw; G.ch = ch; layer.width = cw; layer.height = ch; drawn = null; drawnRect = null;
      dropAllDecoded();
      note('scale', { s: +s.toFixed(3), cw, ch });
    }
    if (zonesEl && showZones) drawZones();
    return true;
  }

  // ───────────────────────── 清单 ─────────────────────────
  const clipOf = (n) => (M && M.clips[n]) || null;
  const has = (n) => !!clipOf(n);
  const homeOf = (pose) => (M && M.poses[pose] && M.poses[pose].home) || { clip: pose === 'belly' ? 'belly_idle' : 'lie_idle', frame: 0 };
  const idleClipOf = (pose) => homeOf(pose).clip;
  const canRoll = () => has('roll_over') && has('belly_idle') && has('roll_back');
  function validManifest(m, catPlace) {
    if (!m || !m.clips || !m.stage || !m.ref || !(m.width > 0) || !(m.height > 0)) return 'bad';
    if (!m.clips.lie_idle) return 'no-lie_idle';
    const pl = m.place || { k: 1, dx: 0, dy: 0 }, cp = catPlace || { k: 1, dx: 0, dy: 0 };
    const close = (a, b) => Math.abs(+a - +b) < 0.01;
    if (!close(pl.k, cp.k) || !close(pl.dx, cp.dx) || !close(pl.dy, cp.dy)) return 'place-mismatch';
    for (const [n, c] of Object.entries(m.clips)) {
      if (!(c.count > 0) || !Array.isArray(c.box) || c.box.length !== 4) return 'clip-' + n;
      c.name = n; c.rate = c.rate > 0 ? +c.rate : 1;
      if (!Number.isFinite(c.in)) c.in = 0;
      if (c.at && !Array.isArray(c.loop) && /_idle$/.test(n)) c.loop = [0, c.count - 1];
    }
    if (!m.fps) m.fps = 24;
    if (!m.pattern) m.pattern = '%04d.webp';
    return null;
  }
  // 清单里的 config 字段可以覆盖 CONFIG 的同名项。
  //   只认 CONFIG 里本来就有的名字、类型对得上的；值是对象的（如 joyPerSec）只盖写到的那几项。以 _ 开头的是说明，跳过。没有 config 字段什么都不变
  const configFromManifest = [];
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return;
    const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
    for (const [k, v] of Object.entries(cfg)) {
      if (k[0] === '_' || !(k in CONFIG)) continue;
      const cur = CONFIG[k];
      if (plain(cur) && plain(v)) { for (const [kk, vv] of Object.entries(v)) if (kk in cur && typeof vv === typeof cur[kk]) { cur[kk] = vv; configFromManifest.push(k + '.' + kk); } }
      else if (Array.isArray(cur) ? Array.isArray(v) && v.length === cur.length : typeof v === typeof cur) { CONFIG[k] = v; configFromManifest.push(k); }
    }
    if (configFromManifest.length) note('config', { keys: configFromManifest.join(',') });
  }

  // ───────────────────────── 读文件（压缩的原文件）─────────────────────────
  const RAW = new Map();       // 片子名 → [Blob|null]
  const FQ = [];               // 排队要读的 { name, i }
  let fetching = 0, fetchGen = 0, rawBytes = 0;
  const ORDER = ['pet_enter', 'lie_idle', 'lie_head', 'lie_back', 'roll_over', 'lie_annoy', 'belly_idle', 'belly_rub', 'belly_trap', 'roll_back', 'pet_exit'];
  function fileUrl(c, i) { return BASE + c.dir + '/' + M.pattern.replace('%04d', String(i).padStart(4, '0')); }
  function queueClip(name) {
    const c = clipOf(name); if (!c) return;
    if (!RAW.has(name)) RAW.set(name, new Array(c.count).fill(null));
    const arr = RAW.get(name);
    for (let i = 0; i < c.count; i++) if (!arr[i] && !FQ.some((j) => j.name === name && j.i === i)) FQ.push({ name, i });
    pumpFetch();
  }
  function pumpFetch() {
    while (fetching < CONFIG.fetchPar && FQ.length) {
      const j = FQ.shift(), gen = fetchGen, c = clipOf(j.name);
      const arr = RAW.get(j.name); if (!c || !arr || arr[j.i]) continue;
      fetching++;
      const url = fileUrl(c, j.i), ref = window.TCPacks && window.TCPacks.lookup(url);
      (ref ? window.TCPacks.load(ref) : fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }))
        .then((b) => { if (gen !== fetchGen || disposed) return; const a = RAW.get(j.name); if (a && !a[j.i]) { a[j.i] = b; rawBytes += b.size || 0; } },
          (e) => { if (gen === fetchGen) console.warn('撸猫片子读不到', j.name, j.i); })
        .finally(() => { fetching--; if (gen === fetchGen) { pumpFetch(); if (S.phase !== 'off') { pumpDecode(); wake(); } } });
    }
  }
  function dropRaw(keep) { // 出撸猫状态：压缩的原文件只留 keep 那几条
    fetchGen++; FQ.length = 0;
    for (const [n, arr] of [...RAW]) { if (keep.includes(n)) continue; for (const b of arr) if (b) rawBytes -= b.size || 0; RAW.delete(n); const c = clipOf(n); if (c && window.TCPacks) window.TCPacks.drop(BASE + c.dir + '/'); }
  }

  // ───────────────────────── 解码（7.4）─────────────────────────
  const DEC = new Map();       // 'clip:i' → { bm, bytes, dead, name, i }
  let liveBytes = 0, peakBytes = 0, decoding = 0, decodes = 0, misses = 0, wantSet = null, wantKey = '', loopFull = false;
  const fk = (n, i) => n + ':' + i;
  function budget() { const big = safe(() => PT.size(), 'm'); return ((big === 'm' || big === 'l') ? CONFIG.poolMB.big : CONFIG.poolMB.small) * MB; }
  function frameBytes(c) { return Math.max(1, Math.round(c.box[2] * G.s)) * Math.max(1, Math.round(c.box[3] * G.s)) * 4; }
  function dropEntry(k) { const e = DEC.get(k); if (!e) return; e.dead = true; if (e.bm) { liveBytes -= e.bytes; e.bm.close(); e.bm = null; } DEC.delete(k); }
  function dropAllDecoded() { for (const k of [...DEC.keys()]) dropEntry(k); wantKey = ''; }
  const ready = (n, i) => { const e = DEC.get(fk(n, i)); return !!(e && e.bm); };
  // 要哪些帧（按先后）：当前片子往前 1 帧、往后 16 帧（循环段绕回来）→ 淡化的另一头 → 这个姿势能马上开始的每条片子的 in 起 4 帧、
  //   正在转的循环段头 4 帧、基准帧 → 待机那一圈（整圈，记不下就只记前面一部分）
  function wanted() {
    const must = [], opt = [], seen = new Set();
    let list = must;
    const add = (n, i) => { const c = clipOf(n); if (!c) return; i = Math.round(i); if (i < 0 || i >= c.count) return; const k = fk(n, i); if (!seen.has(k)) { seen.add(k); list.push([n, i]); } };
    const cur = S.cur;
    if (S.phase === 'loading') { for (let i = 0; i < CONFIG.firstN; i++) add('pet_enter', i); const h = homeOf('lie'); add(h.clip, h.frame); }
    if (cur) {
      const c = clipOf(cur.name), p = Math.floor(cur.pos);
      add(cur.name, p - CONFIG.behind);
      const span = Math.ceil(CONFIG.ahead * Math.max(1, cur.rate * (cur.hurry || 1)));
      const lp = c.loop && (cur.kind === 'idle' || (cur.kind === 'react' && !cur.stopping)) ? c.loop : null;
      for (let k = 0, i = p; k <= span; k++, i++) { if (lp && i > lp[1]) i = lp[0]; if (i >= c.count) break; add(cur.name, i); }
      if (cur.kind === 'react' && cur.stopping && c.out > p) for (let k = 0; k < CONFIG.pinN; k++) add(cur.name, c.out + k);
      if ((c.to === 'lie' || c.to === 'belly') && cur.kind === 'trans') { const h = homeOf(c.to); for (let k = 0; k < CONFIG.pinN; k++) add(h.clip, h.frame + k); } // P3b：趴下 / 翻身播着：落地那个姿势的待机头几帧先解好
    }
    if (S.xf) for (const [n, i] of S.xf.from) add(n, i);
    const pose = S.pose;
    if (pose === 'lie' || pose === 'belly') {
      const h = homeOf(pose); add(h.clip, h.frame);
      // P3b：常驻的头几帧只在"手在猫身上 / 正在摸"时留（真片子待机一圈 171–194 MB，再加常驻的装不进池子，每圈要重解）。
      //   手从别处挪到猫身上、到"开始摸"至少要走 0.6 个头宽，这段时间够把头几帧解出来。别的片子循环段的头不再留（播到那儿之前往后 16 帧早解好了）
      if (isHot()) for (const c of Object.values(M.clips)) {
        const from = c.at || c.from;
        if (from !== pose || c.name === idleClipOf(pose)) continue;
        for (let k = 0; k < CONFIG.pinN; k++) add(c.name, (c.at ? c.in : 0) + k);
      }
      if (S.pendingExit && has('pet_exit')) for (let k = 0; k < CONFIG.pinN; k++) add('pet_exit', k);
      list = opt;
      const ic = clipOf(idleClipOf(pose));
      if (ic) { const lp = ic.loop || [0, ic.count - 1]; for (let i = lp[0]; i <= lp[1]; i++) add(ic.name, i); }
    }
    // 按内存上限截：前面那些（当前片子、淡化、常驻）一定要；待机那一圈按帧号顺序装多少算多少（固定那几张，每圈只重解剩下的）
    const cap = budget(); let sum = 0;
    for (const [n] of must) sum += frameBytes(clipOf(n));
    const out = must.slice();
    let all = true;
    for (const it of opt) { const b = frameBytes(clipOf(it[0])); if (sum + b > cap) { all = false; break; } sum += b; out.push(it); }
    loopFull = all && opt.length > 0;
    return out;
  }
  function isHot() { return !!(S.stroke || S.grab || (ptr.onCat && now - (ptr.lastOnAt || -1e9) < CONFIG.hotMs)); }
  function pumpDecode() {
    if (!M || disposed || !G.s) return;
    const pk = S.cur ? (S.cur.kind === 'idle' && loopFull && !S.xf ? 'all' : Math.floor(S.cur.pos)) : '-'; // 待机整圈都记着：帧号变了要的帧也不变
    const key = S.phase + '|' + (S.cur ? S.cur.name + ':' + pk + ':' + (S.cur.stopping ? 1 : 0) + (S.cur.hurry > 1 ? 'h' : '') : '-') + '|' + (S.xf ? 'x' : '') + '|' + S.pose + '|' + (S.pendingExit ? 'e' : '') + '|' + (isHot() ? 'h' : '') + '|' + G.cw;
    if (key !== wantKey) {
      wantKey = key;
      const w = wanted(); wantSet = new Set(w.map(([n, i]) => fk(n, i))); wantSet.list = w;
      for (const k of [...DEC.keys()]) if (!wantSet.has(k)) dropEntry(k);
    }
    if (!wantSet) return;
    for (const [n, i] of wantSet.list) {
      if (decoding >= CONFIG.decodePar) break;
      const k = fk(n, i); if (DEC.has(k)) continue;
      const arr = RAW.get(n), blob = arr && arr[i]; if (!blob) continue;
      const c = clipOf(n), dw = Math.max(1, Math.round(c.box[2] * G.s)), dh = Math.max(1, Math.round(c.box[3] * G.s));
      const e = { bm: null, bytes: 0, dead: false, name: n, i };
      DEC.set(k, e); decoding++;
      const opt = dw === c.box[2] && dh === c.box[3] ? { premultiplyAlpha: 'premultiply' } : { resizeWidth: dw, resizeHeight: dh, resizeQuality: 'high', premultiplyAlpha: 'premultiply' };
      (window.TCPacks ? window.TCPacks.bitmap(blob, opt) : createImageBitmap(blob, opt)).then((b) => {
        if (e.dead || disposed) { b.close(); return; }
        e.bm = b; e.bytes = b.width * b.height * 4; liveBytes += e.bytes; decodes++;
        const tot = liveBytes + layer.width * layer.height * 4; if (tot > peakBytes) peakBytes = tot;
      }, (err) => { if (!e.dead) { DEC.delete(k); console.warn('撸猫片子解不开', n, i); } })
        .finally(() => { decoding--; if (!disposed && S.phase !== 'off') { pumpDecode(); if (S.cur && !S.cur.ready) wake(); } });
    }
  }
  // 读完、解完再说（自测、进门用）
  function framesReady(n, from, count) { const c = clipOf(n); if (!c) return false; for (let i = from; i < Math.min(c.count, from + count); i++) if (!ready(n, i)) return false; return true; }

  // ───────────────────────── 画 ─────────────────────────
  function itemsNow() {
    const cur = S.cur;
    const base = cur ? [[cur.name, clamp(Math.floor(cur.pos + 1e-6), 0, clipOf(cur.name).count - 1), 1]] : (S.pose === 'sit' ? [['pet_enter', 0, 1]] : [[homeOf(S.pose).clip, homeOf(S.pose).frame, 1]]);
    if (!S.xf) return base;
    const f = clamp(S.xf.t / S.xf.ms, 0, 1), m = new Map();
    const add = (list, k) => { for (const [n, i, w] of list) { const key = fk(n, i), e = m.get(key); if (e) e[2] += w * k; else m.set(key, [n, i, w * k]); } };
    add(S.xf.from, 1 - f); add(base, f);
    return [...m.values()].filter((e) => e[2] > 1e-4);
  }
  function resolve(items) { // 没解好的：同一条片子里最近的一张已解好的顶上（不画空）
    const out = [];
    for (const [n, i, w] of items) {
      let e = DEC.get(fk(n, i));
      if (!e || !e.bm) {
        if (window.TCPacks) { const arr = RAW.get(n); window.TCPacks.rush(arr && arr[i]); }
        let best = null, bd = 1e9;
        for (const x of DEC.values()) if (x.bm && x.name === n && Math.abs(x.i - i) < bd) { bd = Math.abs(x.i - i); best = x; }
        e = best;
      }
      if (e) { const o = out.find((z) => z.e === e); if (o) o.w += w; else out.push({ e, w }); }
    }
    const sum = out.reduce((a, z) => a + z.w, 0) || 1;
    for (const z of out) z.w /= sum;
    return out;
  }
  function render() {
    if (!M || !G.cw) return false;
    const list = resolve(itemsNow());
    if (!list.length) return false;
    const sig = list.map((z) => z.e.name + ':' + z.e.i + '@' + z.w.toFixed(3)).join(',');
    if (sig === drawn) return false;
    // 只清上一帧和这一帧的外框
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const z of list) { const b = clipOf(z.e.name).box; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[0] + b[2]); y1 = Math.max(y1, b[1] + b[3]); }
    const s = G.s, r = [Math.floor(x0 * s) - 1, Math.floor(y0 * s) - 1, Math.ceil(x1 * s) + 1, Math.ceil(y1 * s) + 1];
    const c = drawnRect ? [Math.min(r[0], drawnRect[0]), Math.min(r[1], drawnRect[1]), Math.max(r[2], drawnRect[2]), Math.max(r[3], drawnRect[3])] : [0, 0, G.cw, G.ch];
    lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.globalAlpha = 1; lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(c[0], c[1], c[2] - c[0], c[3] - c[1]);
    lctx.imageSmoothingEnabled = true; lctx.imageSmoothingQuality = 'high';
    list.forEach((z, k) => {
      const b = clipOf(z.e.name).box;
      lctx.globalAlpha = z.w; lctx.globalCompositeOperation = k ? 'lighter' : 'source-over';
      lctx.drawImage(z.e.bm, b[0] * s, b[1] * s, b[2] * s, b[3] * s);
    });
    lctx.globalAlpha = 1; lctx.globalCompositeOperation = 'source-over';
    drawn = sig; drawnRect = r; stats.draws++;
    if (stats.rec) { stats.drawLog.push([+performance.now().toFixed(1), list[0].e.name, list[0].e.i, list.map((z) => z.e.name + ':' + z.e.i + '@' + z.w.toFixed(2)).join(' ')]); if (stats.drawLog.length > 6000) stats.drawLog.splice(0, 2000); }
    stats.lastDrawn = list.map((z) => [z.e.name, z.e.i, +z.w.toFixed(3)]);
    return true;
  }
  const stats = { draws: 0, ticks: 0, work: 0, skipped: 0, lastDrawn: null, rec: DEBUG, shown: [], drawLog: [] }; // rec：记每帧的时刻（?debug=1 或测的时候开；平时不记）

  // ───────────────────────── 坐标、是不是猫、哪一块 ─────────────────────────
  const toStage = (x, y) => ({ X: (x - G.left) / G.sr + M.stage.x0, Y: (y - G.top) / G.sr + M.stage.y0 });
  function inPoly(P, X, Y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > Y) !== (b[1] > Y) && X < (b[0] - a[0]) * (Y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function distPoly(P, X, Y) { // 点到多边形边的最短距离
    let d = 1e9;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i], b = P[j], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1;
      const t = clamp(((X - a[0]) * vx + (Y - a[1]) * vy) / L, 0, 1);
      d = Math.min(d, Math.hypot(a[0] + t * vx - X, a[1] + t * vy - Y));
    }
    return d;
  }
  const inHull = (X, Y) => !!(M.hull && M.hull.length > 2 && inPoly(M.hull, X, Y));
  function alphaAt(x, y) { // 画布上这一点周围 7×7 的最大不透明度
    if (!G.cw || !drawn) return 0;
    const px = (x - G.left) / G.w * G.cw, py = (y - G.top) / G.h * G.ch, n = CONFIG.hitBox, h = n >> 1;
    const sx = Math.floor(px) - h, sy = Math.floor(py) - h;
    if (sx + n < 0 || sy + n < 0 || sx >= G.cw || sy >= G.ch) return 0;
    if (!dot) { const c = document.createElement('canvas'); c.width = c.height = n; dot = c.getContext('2d', { willReadFrequently: true }); dot.globalCompositeOperation = 'copy'; dot.imageSmoothingEnabled = false; }
    dot.clearRect(0, 0, n, n);
    dot.drawImage(layer, sx, sy, n, n, 0, 0, n, n);
    const d = dot.getImageData(0, 0, n, n).data; let a = 0;
    for (let k = 3; k < d.length; k += 4) if (d[k] > a) a = d[k];
    return a / 255;
  }
  function inDrawn(x, y) { if (!drawnRect) return false; const px = (x - G.left) / G.w * G.cw, py = (y - G.top) / G.h * G.ch, h = CONFIG.hitBox; return px >= drawnRect[0] - h && px <= drawnRect[2] + h && py >= drawnRect[1] - h && py <= drawnRect[3] + h; }
  function catAt(x, y) { if (!M || !G.cw || !inDrawn(x, y)) return false; const { X, Y } = toStage(x, y); if (inHull(X, Y)) return false; return alphaAt(x, y) >= CONFIG.hitAlpha; }
  // P3b：在基准帧的区域里（往外放 holdPad）。摸着的时候这里也算猫：反应片子里身子会挪开（摸背屁股一抬约 100 单位、尾巴甩开），不能因为这个就"停手"
  function inZones(x, y) {
    const pz = M && M.poses[S.pose]; if (!pz || !pz.zones || !G.cw) return false;
    const { X, Y } = toStage(x, y), z = pz.zones, pad = CONFIG.holdPad;
    if (inHull(X, Y)) return false;
    if (z.head && Number.isFinite(z.head.r) && Math.hypot(X - z.head.cx, Y - z.head.cy) <= z.head.r + pad) return true;
    for (const k of ['back', 'belly', 'tail', 'paws']) if (Array.isArray(z[k]) && z[k].length > 2 && (inPoly(z[k], X, Y) || distPoly(z[k], X, Y) <= pad)) return true;
    return false;
  }
  const onCatNow = (x, y) => catAt(x, y) || (!!S.stroke && inZones(x, y));
  function zoneAt(x, y) {
    const pz = M.poses[S.pose]; if (!pz || !pz.zones) return S.pose === 'belly' ? 'belly' : 'back';
    const { X, Y } = toStage(x, y), z = pz.zones, pad = CONFIG.zonePad;
    if (z.head && Number.isFinite(z.head.r) && Math.hypot(X - z.head.cx, Y - z.head.cy) <= z.head.r + pad) return 'head';
    for (const k of ['tail', 'paws']) if (Array.isArray(z[k]) && z[k].length > 2 && (inPoly(z[k], X, Y) || distPoly(z[k], X, Y) <= pad)) return k;
    return S.pose === 'belly' ? 'belly' : 'back';
  }
  function headCss() { const z = M && M.poses[S.pose === 'belly' ? 'belly' : 'lie']; const r = z && z.zones && z.zones.head && z.zones.head.r; return 2 * (Number.isFinite(r) && r > 0 ? r : 133) * G.sr; }

  // ───────────────────────── 鼠标 ─────────────────────────
  let ac = null; // 撸猫状态里才挂的监听（出来就全摘掉）
  function ptrTime() { return manualMode ? now : now + Math.min(CONFIG.maxDtMs, performance.now() - lastWall); }
  function onMove(x, y) {
    if (S.phase === 'off') return;
    const t = ptrTime(), d = ptr.has ? Math.hypot(x - ptr.x, y - ptr.y) : 0;
    if (ptr.has && d === 0) return;
    ptr.x = x; ptr.y = y; ptr.has = true;
    const on = G.cw ? onCatNow(x, y) : false;
    ptr.onCat = on; ptr.zone = on ? zoneAt(x, y) : null;
    ptr.path.push({ t, d, on, zone: ptr.zone });
    ptr.lastMoveAt = t; if (on) ptr.lastOnAt = t; else if (!ptr.offSince || ptr.wasOn) ptr.offSince = t;
    const was = ptr.wasOn; ptr.wasOn = on;
    syncCursor();
    if (on || was || S.stroke || S.grab) wake(); // 鼠标在猫外面动：不叫醒（下一帧到了照常看）
  }
  function syncCursor() {
    const de = document.documentElement, on = S.phase !== 'off' && S.phase !== 'loading' && ptr.onCat;
    de.classList.toggle('pet-hand', on && !S.grab);
    de.classList.toggle('pet-grab', !!S.grab);
  }
  function listen(on) {
    if (on && !ac) {
      ac = new AbortController();
      window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') onMove(e.clientX, e.clientY); }, { passive: true, signal: ac.signal });
      window.addEventListener('resize', () => wake(), { signal: ac.signal });
    } else if (!on && ac) { ac.abort(); ac = null; }
  }

  // ───────────────────────── 播放 ─────────────────────────
  const fr2ms = (n) => n * 1000 / (M ? M.fps : 24);
  function xfFrom(frames) { const it = itemsNow(); S.xf = frames > 0 ? { from: it.map(([n, i, w]) => [n, i, w]), t: 0, ms: fr2ms(frames) } : null; }
  function play(name, opts) {
    const c = clipOf(name); if (!c) return false;
    const o = opts || {};
    if (o.xf) xfFrom(o.xf);
    S.cur = { name, pos: Number.isFinite(o.from) ? o.from : 0, rate: (o.rate || 1) * c.rate, kind: o.kind || 'once', onEnd: o.onEnd || null, stopping: false, zone: o.zone || null, t0: now };
    note('play', { name, from: S.cur.pos, as: S.cur.kind, xf: o.xf || 0 });
    wantKey = ''; pumpDecode();
    return true;
  }
  function playIdle(pose, xf) { const h = homeOf(pose); return play(h.clip, { from: h.frame, kind: 'idle', xf }); }
  // 推进当前片子 d 毫秒：下一帧没解好就停在这一帧等（不跳帧）
  function advanceClip(d) {
    const cur = S.cur; if (!cur || cur.kind === 'hold') return;
    const c = clipOf(cur.name), lp = c.loop;
    let target = cur.pos + d * M.fps / 1000 * cur.rate * (cur.hurry || 1);
    while (Math.floor(target + 1e-6) > Math.floor(cur.pos + 1e-6)) {
      let next = Math.floor(cur.pos + 1e-6) + 1;
      const looping = lp && (cur.kind === 'idle' || (cur.kind === 'react' && !cur.stopping));
      if (looping && next > lp[1]) { // 循环段尾 → 头
        if (cur.kind === 'react') xfFrom(CONFIG.loopXfFrames);
        target -= (lp[1] + 1 - lp[0]); next = lp[0];
        cur.pos = next; note('loop', { name: cur.name }); continue;
      }
      if (next >= c.count) { cur.pos = c.count - 1; finishClip(); return; }
      if (!ready(cur.name, next)) { // 没解好：停在这一帧等（不跳帧）；等了 500 毫秒还没有就跳过这一帧
        if (cur.waitSince === undefined || cur.waitSince === null) { cur.waitSince = now; misses++; }
        if (now - cur.waitSince < 500) { cur.ready = false; cur.pos = Math.floor(cur.pos + 1e-6) + 0.999; return; }
        stats.skipped++; note('skipFrame', { name: cur.name, i: next });
      }
      cur.ready = true; cur.waitSince = null;
      cur.pos = next;
      if (cur.leaving && !cur.leaving.atOut) { checkLeave(); if (S.cur !== cur || cur.leaving === null || (cur.leaving && cur.leaving.atOut)) return; } // P3b：到了安静帧，下一帧再接着走
      if (cur.letGo && Math.floor(cur.pos) >= cur.letGo.from) { const lg = cur.letGo; cur.letGo = null; cur.hurry = 1; if (cur.pos < lg.to) { xfFrom(CONFIG.xfFrames); cur.pos = lg.to; } note('letGoAt', { pos: next }); return; }
      if (stats.rec) { stats.shown.push([cur.name, next, +now.toFixed(1), +performance.now().toFixed(1)]); if (stats.shown.length > 6000) stats.shown.splice(0, 2000); }
    }
    cur.pos = target;
  }
  function finishClip() {
    const cur = S.cur; if (!cur) return;
    note('end', { name: cur.name, as: cur.kind });
    if (cur.kind === 'idle') return;
    const L = cur.leaving;
    if (L && L.fn) { S.cur = null; note('leaveDone', { why: L.why }); L.fn(); return; } // P3b：半路收完了，接要换的
    const fn = cur.onEnd; S.cur = null;
    if (fn) fn(); else if (S.pose === 'lie' || S.pose === 'belly') playIdle(S.pose);
  }

  // ───────────────────────── 每一步 ─────────────────────────
  let lastWall = 0;
  function step(dt) {
    if (disposed || S.phase === 'off' || !M) return;
    dt = clamp(dt, 0, CONFIG.maxDtMs);
    now += dt; stats.ticks++;
    while (exitTimes.length && exitTimes[0] < now - CONFIG.keysWindowMs) exitTimes.shift();
    geomMaybe();
    if (S.xf) { S.xf.t += dt; if (S.xf.t >= S.xf.ms) S.xf = null; }
    if (S.phase === 'loading') { loadingStep(); render(); dbg(); return; }
    if ((S.phase === 'entering' && S.entering && S.entering.fading) || S.closing) { pumpDecode(); render(); dbg(); return; }
    advanceClip(dt);
    if (S.phase === 'lie' || S.phase === 'belly') { strokeStep(dt); moodStep(dt); grabStep(); }
    soundStep();
    pumpDecode();
    if (render() && ptr.has && (S.stroke || ptr.onCat)) { // 猫在动：鼠标底下还是不是猫，按这一帧的画面重看
      const on = onCatNow(ptr.x, ptr.y);
      if (on !== ptr.onCat) { ptr.onCat = on; ptr.zone = on ? zoneAt(ptr.x, ptr.y) : null; if (!on) ptr.offSince = now; else ptr.lastOnAt = now; syncCursor(); }
    }
    dbg();
    emitState();
  }
  // 摸
  function strokeStep(dt) {
    const t = now;
    while (ptr.path.length && ptr.path[0].t < t - Math.max(CONFIG.startWindowMs, CONFIG.fastWindowMs) - 50) ptr.path.shift();
    const blocking = S.cur && S.cur.kind !== 'idle' && S.cur.kind !== 'react';
    const sk = S.stroke;
    // 停手
    if (sk) {
      const still = t - (ptr.lastMoveAt || -1e9) > CONFIG.stopStillMs;
      const off = !ptr.onCat && t - (ptr.offSince || t) > CONFIG.stopOffMs;
      if (still || off) { endStroke(still ? 'still' : 'off'); }
      else {
        sk.lastMoveAt = ptr.lastMoveAt;
        // 换块：在别的块里连续待够 400 毫秒才换
        const z = ptr.onCat ? ptr.zone : sk.zone;
        if (z !== sk.zone) { if (sk.cand !== z) { sk.cand = z; sk.candSince = t; } else if (t - sk.candSince >= CONFIG.zoneSwitchMs) { sk.zone = z; sk.cand = null; note('zone', { zone: z }); if (!blocking) react(); } }
        else sk.cand = null;
      }
    }
    // 开始摸
    if (!S.stroke && ptr.onCat) {
      const sum = ptr.path.filter((p) => p.on && p.t >= t - CONFIG.startWindowMs).reduce((a, p) => a + p.d, 0);
      if (sum >= CONFIG.startHeads * headCss()) {
        S.stroke = { since: t, zone: ptr.zone, cand: null, candSince: 0, lastMoveAt: ptr.lastMoveAt };
        note('strokeStart', { zone: ptr.zone, path: Math.round(sum), head: Math.round(headCss()) });
      }
    }
    if (S.stroke && !blocking && !S.pendingExit) react();
    // 太快
    const win = ptr.path.filter((p) => p.t >= t - CONFIG.fastWindowMs).reduce((a, p) => a + p.d, 0) / (CONFIG.fastWindowMs / 1000);
    ptr.speed = win;
    const fastNow = !!S.stroke && win >= CONFIG.fastCssPerSec && win >= CONFIG.fastHeadsPerSec * headCss();
    if (fastNow) { if (S.fastSince === null) S.fastSince = t; } else S.fastSince = null;
    S.fast = fastNow && t - S.fastSince >= CONFIG.fastHoldMs;
  }
  function endStroke(why) {
    const sk = S.stroke; if (!sk) return;
    S.stroke = null; S.lastStrokeAt = now;
    note('strokeEnd', { why, ms: Math.round(now - sk.since) });
    const cur = S.cur;
    if (cur && cur.kind === 'react' && !cur.stopping) stopReact();
  }
  function reactClipFor(zone) {
    if (S.pose === 'lie') return zone === 'head' ? 'lie_head' : 'lie_back';
    return 'belly_rub';
  }
  // 让当前的反应片子跟着"摸哪儿"走
  function react() {
    const sk = S.stroke; if (!sk) return;
    const want = reactClipFor(sk.zone);
    if (!has(want)) return;
    const cur = S.cur;
    if (cur && cur.kind === 'react' && cur.name === want) {
      const L = cur.leaving; // 停手 / 换块收到一半又摸回同一块：接着转循环；为翻身、烦了、抱住、坐起来在收的不管
      if (cur.stopping && (!L || L.why === 'stop' || (L.why === 'switch' && !L.atOut))) { cur.stopping = false; cur.leaving = null; cur.hurry = 1; note('resume', { name: want }); }
      return;
    }
    if (cur && cur.kind !== 'idle' && cur.kind !== 'react') return;
    if (cur && cur.kind === 'react' && calmOf(cur.name)) { if (!cur.leaving || !cur.leaving.fn) leave(() => { playIdle(S.pose); if (S.stroke) react(); }, { why: 'switch' }); return; } // P3b：头 ↔ 背 不直接淡（重影），先收回基准帧
    const c = clipOf(want);
    play(want, { from: c.in, kind: 'react', xf: CONFIG.xfFrames, zone: sk.zone });
  }
  function stopReact() {
    const cur = S.cur, c = clipOf(cur.name);
    if (calmOf(cur.name)) { leave(null, { why: 'stop' }); note('reactStop', { name: cur.name, pos: Math.floor(cur.pos) }); return; }
    cur.stopping = true;
    if (Number.isFinite(c.out) && c.out - cur.pos > CONFIG.outFarFrames) { xfFrom(CONFIG.xfFrames); cur.pos = c.out; }
    note('reactStop', { name: cur.name, pos: Math.floor(cur.pos) });
  }
  // 两个数、翻身、烦了、抱住蹬
  function moodStep(dt) {
    const sec = dt / 1000, sk = S.stroke, cur = S.cur;
    const blocking = cur && cur.kind !== 'idle' && cur.kind !== 'react';
    const zone = sk ? sk.zone : null;
    if (sk && !blocking && !S.fast) { // P3b：摸得太快的时候开心值不涨（不然快摸头会先翻肚皮、不烦）
      const g = zone === 'head' ? CONFIG.joyPerSec.head : zone === 'back' ? CONFIG.joyPerSec.back : zone === 'belly' ? CONFIG.joyPerSec.belly : 0;
      S.joy = Math.min(100, S.joy + g * sec);
    } else if (now - S.lastStrokeAt > CONFIG.joyDecayAfterMs && !sk) S.joy = Math.max(0, S.joy - CONFIG.joyDecayPerSec * sec);
    const touchy = sk && (zone === 'tail' || zone === 'paws');
    if (S.fast) S.irk += CONFIG.irkFastPerSec * sec;
    if (touchy && !blocking) S.irk += CONFIG.irkTouchyPerSec * sec;
    if (!S.fast && !touchy) S.irk -= CONFIG.irkDecayPerSec * sec;
    S.irk = clamp(S.irk, 0, 100);
    if (blocking || S.pendingExit) return;
    if (cur && cur.leaving && cur.leaving.fn) return; // P3b：正在收、收完会接别的
    const viaLeave = (fn, o) => { if (cur && cur.kind === 'react' && calmOf(cur.name)) leave(fn, o); else fn(); };
    if (S.pose === 'lie') {
      if (S.irk >= 100) {
        if (has('lie_annoy')) { viaLeave(annoy, { why: 'annoy' }); return; }
        S.irk = 0; note('irkReset');
      }
      if (canRoll() && S.joy >= CONFIG.rollJoy && sk && now - sk.since >= CONFIG.rollStrokeMs && now - S.lastRollBackAt >= CONFIG.rollAfterBackMs &&
        cur && cur.kind === 'react' && !cur.stopping && !cur.leaving && now - cur.t0 >= CONFIG.rollZoneMs) { viaLeave(rollOver, { why: 'roll' }); return; }
    } else if (S.pose === 'belly') {
      if (sk && zone === 'belly' && cur && cur.kind === 'react') S.rub += dt * (S.fast ? CONFIG.rubFastK : 1);
      if (S.rub >= S.rubNeed || S.irk >= 100) { const why = S.irk >= 100 ? 'irk' : 'rub'; viaLeave(() => trap(why), { why: 'trap', viaOut: false }); return; }
      if (!sk && now - Math.max(S.lastStrokeAt, S.bellySince) >= CONFIG.bellyLonelyMs) { rollBack('lonely'); return; }
    }
  }
  function purrOff() { const s = window.TCSound; if (s && s.stop) safe(() => s.stop('purr')); }
  function soundStep() {
    const s = window.TCSound; if (!s || !s.loop) return;
    const cur = S.cur, blocking = cur && cur.kind !== 'idle' && cur.kind !== 'react';
    if (S.stroke && !blocking && S.joy > CONFIG.purrJoy && (S.phase === 'lie' || S.phase === 'belly')) safe(() => s.loop('purr', CAT));
  }
  function annoy() {
    const c = clipOf('lie_annoy');
    purrOff();
    S.joy = Math.max(0, S.joy + CONFIG.joyAnnoy); S.irk = CONFIG.irkAfterAnnoy;
    note('annoy');
    play('lie_annoy', { from: c.in, kind: 'once', xf: CONFIG.xfFrames, onEnd: () => afterBlocking('lie') });
  }
  function afterBlocking(pose) {
    S.grab = null; syncCursor();
    if (S.pendingExit) { doExit(); return; }
    playIdle(pose);
    if (S.stroke) react();
  }
  // P5a：翻过来 / 翻回去以后，还在摸的那一下重新算在哪块：手在新姿势的头上算"头"，别处一律算身子（趴着 = 背、翻肚皮 = 肚子）。
  //   以前一直记着翻之前那块（背 / 头），要在新的块里连续待够 400 毫秒才换（zoneSwitchMs）；布偶猫的肚子绕着举起的前爪（U 形），
  //   来回划总会经过爪子，一直换不过来 → 一直不算揉肚子，抱住蹬永远不来。尾巴、爪子照旧要待够 400 毫秒才算。橘猫最多少等这 400 毫秒
  function rezone() {
    const sk = S.stroke; if (!sk) return;
    const z = ptr.onCat && ptr.has ? zoneAt(ptr.x, ptr.y) : null;
    ptr.zone = z;
    const nz = z === 'head' ? 'head' : (S.pose === 'belly' ? 'belly' : 'back');
    sk.cand = null;
    if (sk.zone !== nz) { note('zone', { zone: nz, why: 'pose', was: sk.zone }); sk.zone = nz; }
  }
  function rollOver() {
    note('rollOver', { joy: +S.joy.toFixed(1) });
    S.phase = 'rolling';
    play('roll_over', { from: 0, kind: 'trans', xf: CONFIG.xfFrames, onEnd: () => {
      S.pose = 'belly'; S.phase = 'belly'; S.kicks = 0; S.rub = 0; S.rubNeed = rnd(CONFIG.rubNeedMs); S.bellySince = now; rezone();
      if (S.pendingExit) { doExit(); return; }
      playIdle('belly'); if (S.stroke) react();
    } });
  }
  function rollBack(why, rate, then) {
    note('rollBack', { why });
    S.phase = 'rolling'; S.grab = null; syncCursor();
    play('roll_back', { from: 0, kind: 'trans', rate: rate || 1, xf: CONFIG.xfFrames, onEnd: () => {
      S.pose = 'lie'; S.phase = 'lie'; S.joy = CONFIG.joyAfterRollBack; S.lastRollBackAt = now; S.irk = Math.min(S.irk, CONFIG.irkAfterAnnoy); rezone();
      if (then) { then(); return; }
      if (S.pendingExit) { doExit(); return; }
      playIdle('lie'); if (S.stroke) react();
    } });
  }
  function trap(why) {
    purrOff();
    S.kicks++; S.joy = Math.max(0, S.joy + CONFIG.joyTrap); S.rub = 0; S.rubNeed = rnd(CONFIG.rubNeedMs); S.irk = CONFIG.irkAfterAnnoy;
    note('trap', { why, kicks: S.kicks });
    if (!has('belly_trap')) { rollBack('no-trap'); return; }
    const c = clipOf('belly_trap');
    play('belly_trap', { from: c.in, kind: 'once', xf: CONFIG.xfFrames, onEnd: () => {
      S.grab = null; syncCursor();
      if (S.pendingExit) { doExit(); return; }
      if (S.kicks >= CONFIG.trapKicksToRollBack) { rollBack('kicks'); return; }
      playIdle('belly'); if (S.stroke) react();
    } });
    S.cur.trap = true;
  }
  // 抱住那段：光标换成握住的手；鼠标抽走 → 5 帧淡到 release
  function grabStep() {
    const cur = S.cur;
    if (!cur || cur.name !== 'belly_trap') { if (S.grab) { S.grab = null; syncCursor(); } return; }
    const c = clipOf('belly_trap'), g = c.grab, p = cur.pos;
    const inGrab = Array.isArray(g) && p >= g[0] && p < g[1] && !cur.released;
    if (inGrab && !S.grab) { S.grab = { ax: ptr.x, ay: ptr.y, at: now }; syncCursor(); note('grab'); }
    if (!inGrab && S.grab) { S.grab = null; syncCursor(); }
    if (S.grab && ptr.has && now - S.grab.at >= CONFIG.grabGraceMs && Math.hypot(ptr.x - S.grab.ax, ptr.y - S.grab.ay) > CONFIG.grabLetGoHeads * headCss() && Number.isFinite(c.release)) {
      cur.released = true; S.grab = null; syncCursor(); note('letGo', { pos: Math.floor(p) });
      const lg = calmOf('belly_trap') && calmOf('belly_trap').letGo;
      if (lg) { // P3b：不从抱着的帧直接淡到松手那帧（两只猫叠在一起）：赶到 ok 段，淡到 to，再自然播到松手
        const from = lg.ok[0][0];
        if (p < from) { cur.hurry = CONFIG.hurry; cur.letGo = { from, to: lg.to }; }
        else if (p < lg.to) { xfFrom(CONFIG.xfFrames); cur.pos = lg.to; }
      } else { xfFrom(CONFIG.xfFrames); cur.pos = c.release; }
    }
  }
  const rnd = (a) => a[0] + Math.random() * (a[1] - a[0]);
  // ── P3b：从反应片子半路收（见 CONFIG.hurry / calm）
  function calmOf(name) { // 只使用与当前猫和片段帧数匹配的数据。
    const t = (M && M.calm) || (CONFIG.calm && M && CONFIG.calm[M.cat || CAT]), e = t && t[name], c = clipOf(name); // 优先使用清单顶层的 calm，缺失时回退到按猫名索引的旧表。
    return e && c && (!e.n || e.n === c.count) ? e : null;
  }
  const inRanges = (R, i) => R.some(([a, b]) => i >= a && i <= b);
  function isCalm(name, i) { const c = calmOf(name); return !c || !c.ok || inRanges(c.ok, i); }
  // 收当前的反应片子：fn 为空 = 停手（out 那段照常速）；有 fn = 要换别的（out 那段也赶着播，片尾回到基准帧后调 fn，没有 fn 就回待机）
  //   viaOut false：到了安静帧直接调 fn（fn 自己从这一帧淡进新片子；只给"新片子开头和安静帧本来就像"的用：摸肚子 → 抱住蹬）
  function leave(fn, o) {
    const cur = S.cur, opt = o || {};
    if (!cur || cur.kind !== 'react') { if (fn) fn(); return; }
    if (cur.leaving) { if (fn) cur.leaving.fn = fn; return; }
    cur.stopping = true; cur.hurry = CONFIG.hurry;
    cur.leaving = { fn: fn || null, viaOut: opt.viaOut !== false, why: opt.why || 'stop', atOut: false };
    note('leave', { name: cur.name, pos: Math.floor(cur.pos), why: cur.leaving.why });
    checkLeave();
  }
  function checkLeave() {
    const cur = S.cur, L = cur && cur.leaving; if (!L || L.atOut) return;
    const c = clipOf(cur.name), p = Math.floor(cur.pos + 1e-6), hasOut = Number.isFinite(c.out);
    if (hasOut && p >= c.out) { L.atOut = true; cur.hurry = L.fn || L.why !== 'stop' ? CONFIG.hurryOut : 1; return; }
    if (!isCalm(cur.name, p)) return;
    if (!L.viaOut) { cur.leaving = null; cur.hurry = 1; note('leaveAt', { name: cur.name, pos: p }); L.fn(); return; }
    if (hasOut) {
      if (c.out - p > 1) { xfFrom(CONFIG.xfFrames); cur.pos = c.out; }
      L.atOut = true; cur.hurry = L.fn || L.why !== 'stop' ? CONFIG.hurryOut : 1;
      note('leaveAt', { name: cur.name, pos: p, why: L.why });
    }
  }

  // ───────────────────────── 进、出 ─────────────────────────
  function setPhase(p) { if (S.phase !== p) { S.phase = p; note('phase', { phase: p }); emitState(); syncBtn(); } }
  function enter() {
    if (!available || disposed) return Promise.resolve({ ok: false, reason: 'unavailable' });
    if (S.phase !== 'off') return Promise.resolve({ ok: S.phase !== 'exiting', reason: S.phase });
    const I = window.__interact;
    if (I && I.hang && I.hang.mode !== 'off') return Promise.resolve({ ok: false, reason: 'hang' });
    if (safe(() => PT.clipStateOn(), false)) return Promise.resolve({ ok: false, reason: 'clip' });
    if (I && I.wand && I.wand.on) safe(() => I.setWand(false));
    return new Promise((res) => {
      S.entering = { t0: now, wall0: performance.now(), res, fading: false };
      Object.assign(S, { pose: 'sit', cur: null, xf: null, joy: 0, irk: 0, stroke: null, lastStrokeAt: -1e9, lastRollBackAt: -1e9, fastSince: null, fast: false, grab: null, pendingExit: null, rub: 0, kicks: 0 });
      exitTimes.length = 0;
      ptr.path = []; ptr.has = false; ptr.onCat = false;
      setPhase('loading');
      lastWall = performance.now();
      listen(true);
      geomNow();
      for (const n of ORDER) queueClip(n);
      for (const n of Object.keys(M.clips)) if (!ORDER.includes(n)) queueClip(n);
      wantKey = ''; pumpDecode();
      wake();
    });
  }
  function loadingStep() {
    const E = S.entering; if (!E) return;
    const waited = now - E.t0;
    const typingBusy = safe(() => { const m = TC.state().mode; return m === 'type' || m === 'act'; }, false);
    const h = homeOf('lie'), homeOK = ready(h.clip, h.frame);
    const firstOK = has('pet_enter') ? framesReady('pet_enter', 0, CONFIG.firstN) : homeOK;
    // 头正跟着鼠标抬着：让它自己（快的那档）转回低头看键盘、近爪收回，再盖上来（以前一上来 toIdle()，头一帧里硬切）
    const headOK = typingBusy || safe(() => (PT.headHome ? PT.headHome() : true), true);
    if (headOK && E.headAt === undefined) { E.headAt = now - E.t0; if (E.headAt > 0) note('headHome', { ms: Math.round(E.headAt) }); }
    if ((typingBusy || !firstOK || !headOK) && waited < CONFIG.enterWaitMs) { pumpDecode(); return; }
    if (has('pet_enter') && firstOK) { startEnter(false); return; }
    if (homeOK) { startEnter(true); return; } // 没有 pet_enter，或 1.5 秒还没好：叠化直接到趴着
    note('enterFail', { why: 'not-loaded' }); // 趴着的基准帧也没好：不进，按钮弹回
    flash('stillLoading');
    leaveToOff(false); E.res({ ok: false, reason: 'loading' }); S.entering = null;
  }
  async function startEnter(dissolve) {
    const E = S.entering;
    S.pose = dissolve ? 'lie' : 'sit';
    if (dissolve) S.cur = { name: homeOf('lie').clip, pos: homeOf('lie').frame, rate: 1, kind: 'idle', stopping: false };
    else S.cur = { name: 'pet_enter', pos: 0, rate: CONFIG.rate.pet_enter * clipOf('pet_enter').rate, kind: 'trans', onEnd: enterDone, stopping: false };
    setPhase('entering');
    E.fading = true;
    geomNow(); drawn = null; render();
    E.firstAt = performance.now() - E.wall0; E.firstAtClock = now - E.t0;
    layer.style.display = '';
    note('enterShow', { ms: Math.round(E.firstAt), dissolve });
    await fadeEl(layer, 0, 1, dissolve ? CONFIG.fallbackMs : CONFIG.layerFadeMs);
    if (S.entering !== E || disposed) return;
    // 撸猫层完全盖上以后才把打字那边收回待机第 0 帧、停住（以前在淡入之前做，头会一帧里从抬着切到低着）
    safe(() => PT.toIdle());
    safe(() => PT.pause()); S.didPause = true;
    safe(() => PT.clipState(true, { owner: 'pet', keepSize: true, fadeMs: CONFIG.oldOutMs })); S.clipHeld = true;
    if (CONFIG.dropTypingCache) safe(() => PT.dropCache());
    E.fading = false; lastWall = performance.now();
    if (dissolve) enterDone();
    wake();
  }
  function enterDone() {
    const E = S.entering;
    S.pose = 'lie'; setPhase('lie');
    playIdle('lie');
    S.entering = null;
    note('entered');
    if (E) E.res({ ok: true, firstMs: E.firstAt });
    if (S.pendingExit) doExit();
    else if (S.stroke) react();
  }
  function exit(opts) {
    const o = opts || {};
    if (S.phase === 'off') return Promise.resolve({ ok: true, reason: 'off' });
    if (o.cut) { finishOff({ releaseClip: true, ms: 0, why: 'cut' }); return Promise.resolve({ ok: true }); }
    return new Promise((res) => {
      S.waiters.push(res);
      if (S.phase === 'loading') { const E = S.entering; leaveToOff(false); if (E) E.res({ ok: false, reason: 'cancelled' }); S.entering = null; return; }
      if (S.phase === 'exiting') { finishOff({ releaseClip: true, ms: CONFIG.skipFadeMs, why: 'skip' }); return; }
      S.pendingExit = { fast: !!o.fast };
      note('exitAsk', { fast: !!o.fast, phase: S.phase });
      syncBtn();
      const cur = S.cur;
      if (S.phase === 'entering' || S.phase === 'rolling' || (cur && cur.kind === 'once')) return; // 半路上：等这一条播完
      if (cur && cur.kind === 'react' && calmOf(cur.name)) { if (S.stroke) { S.stroke = null; S.lastStrokeAt = now; } purrOff(); leave(() => doExit(), { why: 'exit' }); return; } // P3b：反应片子半路，先收回基准帧
      doExit();
    });
  }
  function doExit() {
    const fast = S.pendingExit ? S.pendingExit.fast : false;
    if (S.stroke) { S.stroke = null; S.lastStrokeAt = now; }
    purrOff(); S.grab = null; syncCursor();
    if (S.pose === 'belly' && has('roll_back')) { rollBack('exit', fast ? CONFIG.rate.pet_exit_fast : CONFIG.rate.roll_back_exit, () => doExit()); return; }
    setPhase('exiting');
    if (!has('pet_exit')) { finishOff({ releaseClip: true, ms: CONFIG.fallbackMs, why: 'dissolve' }); return; }
    play('pet_exit', { from: 0, kind: 'trans', rate: fast ? CONFIG.rate.pet_exit_fast : CONFIG.rate.pet_exit, xf: S.cur && S.cur.kind !== 'idle' ? CONFIG.xfFrames : 0,
      onEnd: () => { S.cur = { name: 'pet_exit', pos: clipOf('pet_exit').count - 1, rate: 1, kind: 'hold', stopping: false }; finishOff({ releaseClip: true, ms: CONFIG.layerFadeMs, why: 'done' }); } });
  }
  // 回打字状态：打字的猫拨回待机第 0 帧 → 解开过场状态（马上不透明）→ 撸猫层淡出 → 清空
  async function finishOff(o) {
    if (S.closing) return;
    S.closing = true;
    const gen = ++offGen;
    purrOff();
    safe(() => PT.toIdle());
    if (o.releaseClip && S.clipHeld) { safe(() => PT.clipState(false, { fadeMs: 0 })); S.clipHeld = false; S.didPause = false; }
    note('off', { why: o.why });
    if (o.ms > 0 && layer.style.display !== 'none') { S.fadingOut = true; await fadeEl(layer, +getComputedStyle(layer).opacity || 1, 0, o.ms); }
    if (gen !== offGen) return;
    leaveToOff(true);
  }
  let offGen = 0;
  function leaveToOff(wasOn) {
    if (S.didPause && !S.clipHeld) safe(() => PT.resume()); // 停过播放器、还没借过场状态（淡入半路被收）：放开它
    safe(() => PT.headHome && PT.headHome(true)); // 进门半路不进了：头别一直被拴在键盘上
    stopLoop();
    Object.assign(S, { cur: null, xf: null, stroke: null, grab: null, pendingExit: null, entering: null, closing: false, fadingOut: false, pose: 'sit', didPause: false, clipHeld: false });
    layer.style.opacity = '0'; layer.style.display = 'none';
    for (const a of safe(() => layer.getAnimations(), [])) safe(() => a.cancel());
    dropAllDecoded();
    lctx.clearRect(0, 0, layer.width, layer.height); layer.width = layer.height = 0; G.cw = G.ch = 0; G.s = 0; drawn = null; drawnRect = null;
    dropRaw(['pet_enter']);
    listen(false);
    ptr.path = []; ptr.has = false; ptr.onCat = false;
    exitTimes.length = 0;
    document.documentElement.classList.remove('pet-hand', 'pet-grab');
    setPhase('off');
    const ws = S.waiters; S.waiters = [];
    for (const r of ws) r({ ok: true });
    dbg();
  }
  // 换猫时被播放器调（过场要接管过场状态）：撸猫层马上藏起来、状态清掉、打字的猫拨回待机第 0 帧。不动过场状态
  function cut() {
    if (S.phase === 'off') return false;
    note('cut');
    const E = S.entering;
    offGen++;
    purrOff();
    safe(() => PT.toIdle());
    leaveToOff(true);
    if (E) E.res({ ok: false, reason: 'cut' });
    return true;
  }
  function toggle() { return S.phase === 'off' ? enter() : exit(); }

  // 按键（播放器在撸猫状态里发 petKey）
  function onPetKey(ev) {
    if (S.phase === 'off' || S.phase === 'exiting' || S.phase === 'loading') return;
    if (DEBUG && ev && ev.pose) { debugPose(ev.pose); return; }
    if (!CONFIG.keyExit || S.pendingExit) return;
    exitTimes.push(now);
    if (exitTimes.length >= CONFIG.keysToExit) { exitTimes.length = 0; exit({ fast: true }); }
    wake();
  }
  function debugPose(p) {
    if (S.phase === 'lie' && p === 'belly' && canRoll()) { S.joy = Math.max(S.joy, CONFIG.rollJoy); rollOver(); }
    else if (S.phase === 'belly' && p === 'lie') rollBack('debug');
    wake();
  }

  // ───────────────────────── 钟 ─────────────────────────
  // 忙（播进出 / 翻身 / 反应、在淡、手在猫身上）：每个动画帧走一步。只在转待机循环、手不在猫身上：睡到片子换下一帧那一刻
  let rafId = 0, timer = 0;
  function busy() {
    if (S.phase === 'off') return false;
    if (S.phase !== 'lie' && S.phase !== 'belly') return true;
    if (S.xf || S.stroke || S.grab || S.pendingExit) return true;
    const cur = S.cur;
    if (!cur || cur.kind !== 'idle' || cur.ready === false) return true;
    if (ptr.onCat && now - (ptr.lastMoveAt || -1e9) < CONFIG.stopStillMs) return true;
    return false;
  }
  function due() { // 0 = 忙；> 0 = 离下一帧还有几毫秒
    if (S.phase === 'off' || busy()) return 0;
    const cur = S.cur; const per = 1000 / (M.fps * cur.rate);
    return Math.max(1, (1 - (cur.pos - Math.floor(cur.pos))) * per);
  }
  function tick() {
    rafId = 0; timer = 0;
    if (disposed || manualMode || S.phase === 'off') return;
    const t = performance.now(), dt = lastWall ? t - lastWall : 16.7; lastWall = t;
    step(dt);
    stats.work++;
    schedule();
  }
  function schedule() {
    if (disposed || manualMode || S.phase === 'off' || rafId || timer) return;
    const d = due();
    if (d > 0) timer = setTimeout(tick, d + 0.5); else rafId = requestAnimationFrame(tick);
  }
  function wake() {
    if (disposed || manualMode || S.phase === 'off') return;
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!rafId) rafId = requestAnimationFrame(tick);
  }
  function stopLoop() { if (timer) clearTimeout(timer); if (rafId) cancelAnimationFrame(rafId); timer = rafId = 0; }

  // ───────────────────────── 小工具 ─────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function fadeEl(el, from, to, ms) { // 照过场层：Web Animations，后台不走时 setTimeout 保底
    if (manualMode) { el.style.opacity = String(to); return; }
    let a = null;
    try { a = el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'linear', fill: 'forwards' }); } catch (e) { a = null; }
    await Promise.race([a ? a.finished.catch(() => {}) : Promise.resolve(), sleep(ms + 400)]);
    el.style.opacity = String(to);
    if (a) safe(() => a.cancel());
  }
  let flashT = 0;
  function flash(key) {
    const el = $('loading'); if (!el) return;
    window.TCI18n.bind(el, { i18n: key }); el.hidden = false; clearTimeout(flashT);
    flashT = setTimeout(() => {
      delete el.dataset.i18n;
      if (el.textContent === window.TCI18n.t(key)) { el.hidden = true; el.textContent = ''; }
    }, 1500);
  }

  // ───────────────────────── 状态、事件 ─────────────────────────
  const EV = new Map();
  let lastSig = '';
  function stateObj() {
    const cur = S.cur;
    return { on: S.phase !== 'off', phase: S.phase, pose: S.pose, clip: cur ? cur.name : null, frame: cur ? Math.floor(cur.pos + 1e-6) : null,
      zone: S.stroke ? S.stroke.zone : null, joy: +S.joy.toFixed(1), irk: +S.irk.toFixed(1), busy: busy() };
  }
  function emitState() {
    const st = stateObj(), sig = st.on + st.phase + st.pose;
    if (sig === lastSig) return;
    lastSig = sig;
    const fs = EV.get('state'); if (fs) for (const fn of [...fs]) safe(() => fn(st));
    if (window.parent !== window) safe(() => window.parent.postMessage({ type: 'tc-pet', on: st.on, phase: st.phase, pose: st.pose, cat: CAT }, location.origin));
  }
  function dbg() {
    if (!DEBUG || !dbgEl) return;
    const st = stateObj(), cn = { off: '没开', loading: '载入', entering: '趴下', lie: '趴着', rolling: '翻身', belly: '翻肚皮', exiting: '坐起来' };
    const txt = S.phase === 'off' ? '' : `撸猫 ${cn[st.phase]} · ${st.clip || '—'}#${st.frame ?? '—'} · 摸 ${st.zone || (ptr.onCat ? '(' + ptr.zone + ')' : '—')} · 速度 ${Math.round(ptr.speed || 0)}px/s${S.fast ? '（快）' : ''} · 开心 ${st.joy} · 烦 ${st.irk}` +
      `${S.pose === 'belly' ? ` · 揉 ${(S.rub / 1000).toFixed(1)}/${(S.rubNeed / 1000).toFixed(1)}s 蹬 ${S.kicks}` : ''} · 解码 ${(liveBytes / MB).toFixed(0)}MB ${DEC.size} 张 · ${st.busy ? '忙' : '闲'}`;
    if (dbgEl.textContent !== txt) dbgEl.textContent = txt;
    dbgEl.hidden = !txt;
  }
  function drawZones() {
    if (!zonesEl) return;
    const pz = M.poses[S.pose === 'belly' ? 'belly' : 'lie'];
    if (!showZones || S.phase === 'off' || !pz) { zonesEl.style.display = 'none'; return; }
    const st = M.stage, z = pz.zones || {};
    const pts = (P) => P.map((p) => p.join(',')).join(' ');
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${st.x0} ${st.y0} ${st.w} ${st.h}" width="100%" height="100%">`;
    if (z.head) s += `<circle cx="${z.head.cx}" cy="${z.head.cy}" r="${z.head.r}" fill="rgba(255,60,60,.25)" stroke="red" stroke-width="3"/>`;
    const col = { back: '60,120,255', belly: '60,120,255', tail: '40,200,80', paws: '255,200,0' };
    for (const k of Object.keys(col)) if (Array.isArray(z[k])) s += `<polygon points="${pts(z[k])}" fill="rgba(${col[k]},.25)" stroke="rgb(${col[k]})" stroke-width="3"/>`;
    if (M.hull) s += `<polygon points="${pts(M.hull)}" fill="none" stroke="black" stroke-width="3" stroke-dasharray="10 6"/>`;
    zonesEl.innerHTML = s + '</svg>';
    Object.assign(zonesEl.style, { display: '', left: G.left + 'px', top: G.top + 'px', width: G.w + 'px', height: G.h + 'px' });
  }

  // ───────────────────────── 按钮 ─────────────────────────
  let btn = null;
  function makeButton() {
    btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'pet-btn';
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => { toggle(); btn.blur(); const b = $('box'); if (b) b.focus(); });
    const wand = $('tci-wand-btn');
    const g = (wand && wand.parentElement) || document.querySelector('.toolbar .group[data-i18n-label="interaction"]');
    if (g) g.appendChild(btn);
    else {
      const bar = document.querySelector('.toolbar'), ng = document.createElement('div');
      ng.className = 'group'; ng.setAttribute('role', 'group');
      window.TCI18n.bind(ng, { i18nLabel: 'interaction' });
      ng.appendChild(btn); if (bar) bar.appendChild(ng); else document.body.appendChild(ng);
    }
    syncBtn();
  }
  // 放下猫：互动层先让猫显出来（还在落地），过一会儿才算放下。显出来以后跟着播放器的帧看，真放下了刷新按钮、马上不再看（不拎猫时不花一点）
  let unFrame = null;
  function onShown() {
    syncBtn();
    const I = window.__interact;
    if (unFrame || !(I && I.hang && I.hang.mode !== 'off')) return;
    unFrame = TC.on('frame', () => { if (!(I.hang && I.hang.mode !== 'off')) { const u = unFrame; unFrame = null; if (u) u(); syncBtn(); } });
  }
  function syncBtn() {
    if (!btn) return;
    const on = S.phase !== 'off';
    const I = window.__interact, hang = !!(I && I.hang && I.hang.mode !== 'off');
    window.TCI18n.bind(btn, { i18n: on ? 'backToTyping' : 'pet', i18nTitle: 'petTip' });
    btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on));
    btn.disabled = !on && hang;
  }

  // ───────────────────────── 启动 ─────────────────────────
  async function init() {
    for (let i = 0; i < 400 && !(window.TC && window.__tc); i++) await sleep(25);
    TC = window.TC; PT = window.__tc;
    if (!TC || !PT) throw new Error('没有播放器');
    await TC.ready;
    const I = window.__interact;
    if (I && I.ready) await I.ready.catch(() => {});
    const cat = safe(() => PT.cat(), {}) || {};
    CAT = cat.id || 'orange';
    let dir = params.get('pet');
    if (!dir) { // 登记表读播放器读的那一份（试玩页是 cats.next.json）；播放器没读到登记表就照老样子读 cats.json
      const regFile = typeof cat.src === 'string' && /\.json$/.test(cat.src) ? cat.src : 'cats.json';
      const reg = await fetch(regFile, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const c = reg && Array.isArray(reg.cats) ? reg.cats.find((x) => x && x.id === CAT) : null;
      dir = c && typeof c.petting === 'string' ? c.petting : null;
    }
    if (!dir) { note('noAssets'); return false; }
    BASE = new URL(dir.replace(/\/*$/, '/'), location.href).href;
    let miss = false; // 登记了 petting 但目录 / 清单还没有（素材在做）：安静地不出按钮，不当成"素材不对"。开发服务（vite）对没有的文件回 200 + 首页 HTML，也算没有
    const m = await fetch(BASE + 'manifest.json', { cache: 'no-cache' }).then((r) => {
      if (r.status === 404 || /text\/html/i.test(r.headers.get('content-type') || '')) { miss = true; return null; }
      return r.ok ? r.json() : null;
    }).catch(() => null);
    if (miss) { note('noAssets'); if (DEBUG) console.info('[petting] 撸猫素材还没有，不出撸猫按钮'); return false; }
    const why = validManifest(m, cat.place);
    if (why) { console.warn('撸猫素材不对，不出撸猫按钮：', why); note('badManifest', { why }); return false; }
    M = m; available = true;
    if (window.TCPacks) window.TCPacks.register(BASE + 'manifest.json', m.packs);
    applyConfig(m.config);
    document.body.appendChild(layer);
    if (DEBUG) {
      dbgEl = document.createElement('div'); dbgEl.id = 'pet-debug'; dbgEl.hidden = true; document.body.appendChild(dbgEl);
      zonesEl = document.createElement('div'); zonesEl.id = 'pet-zones'; zonesEl.style.display = 'none'; document.body.appendChild(zonesEl);
      showZones = params.get('zones') === '1';
    }
    makeButton();
    TC.on('petKey', onPetKey);
    TC.on('hidden', syncBtn); TC.on('shown', onShown); // 拎起来时按钮置灰
    // 页面空闲 3 秒后先读 pet_enter（一次性，读完就没有定时器了）
    setTimeout(() => { if (!disposed && S.phase === 'off' && has('pet_enter')) queueClip('pet_enter'); }, CONFIG.prefetchAfterMs);
    note('ready', { clips: Object.keys(M.clips).length });
    return true;
  }
  const READY = init().catch((e) => { console.warn('[petting] 撸猫层初始化失败'); return false; });

  function dispose() {
    if (disposed) return false;
    cut();
    disposed = true;
    dropRaw([]); RAW.clear(); rawBytes = 0;
    safe(() => { TC.off('petKey', onPetKey); TC.off('hidden', syncBtn); TC.off('shown', onShown); });
    if (unFrame) { unFrame(); unFrame = null; }
    layer.remove(); if (dbgEl) dbgEl.remove(); if (zonesEl) zonesEl.remove();
    EV.clear();
    return true;
  }

  // ───────────────────────── 接口（方案 9.1）─────────────────────────
  window.__pet = {
    get available() { return available; },
    ready: READY,
    state: stateObj,
    enter, exit, toggle, cut, dispose,
    hit(x, y) { // 窗口坐标（CSS 像素）这一点是不是猫（键盘鼠标也算）。撸猫状态没开：null
      if (S.phase === 'off' || !M || !G.cw) return null;
      const { X, Y } = toStage(x, y);
      return inHull(X, Y) || alphaAt(x, y) >= CONFIG.hitAlpha;
    },
    bounds() {
      if (S.phase === 'off' || !M || !G.cw) return null;
      const cur = S.cur, c = cur ? clipOf(cur.name) : clipOf(homeOf(S.pose === 'belly' ? 'belly' : 'lie').clip), k = G.w / M.width;
      return { stage: { left: G.left, top: G.top, width: G.w, height: G.h },
        now: c ? { left: G.left + c.box[0] * k, top: G.top + c.box[1] * k, width: c.box[2] * k, height: c.box[3] * k } : null };
    },
    on(name, fn) { if (typeof fn !== 'function') return () => {}; if (!EV.has(name)) EV.set(name, new Set()); EV.get(name).add(fn); return () => { const s = EV.get(name); if (s) s.delete(fn); }; },
    due: () => due(),
    // 自测、调试
    config: CONFIG, configFromManifest, events, stats,
    manual(on) { manualMode = !!on; if (manualMode) stopLoop(); else { lastWall = performance.now(); wake(); } },
    step(dt) { step(dt); },
    now: () => now,
    pointer: (x, y) => onMove(x, y),
    zones(on) { showZones = !!on; if (!zonesEl && on) { zonesEl = document.createElement('div'); zonesEl.id = 'pet-zones'; document.body.appendChild(zonesEl); } drawZones(); },
    manifest: () => M,
    mem: () => ({ liveMB: +(liveBytes / MB).toFixed(1), peakMB: +(peakBytes / MB).toFixed(1), canvasMB: +(layer.width * layer.height * 4 / MB).toFixed(1), rawMB: +(rawBytes / MB).toFixed(1), frames: DEC.size, decoding, decodes, misses, budgetMB: G.s ? +(budget() / MB).toFixed(0) : null, s: +G.s.toFixed(3), loopFull, hot: isHot() }),
    resetPeak() { peakBytes = liveBytes + layer.width * layer.height * 4; },
    framesReady,
    loop: () => ({ raf: !!rafId, timer: !!timer, listening: !!ac }),
    geom: () => ({ ...G }),
    debug: { S, ptr, calmOf: (n) => calmOf(n), catAt: (x, y) => catAt(x, y), zoneAt: (x, y) => zoneAt(x, y), headCss: () => headCss(), toStage: (x, y) => toStage(x, y), render: () => { drawn = null; return render(); },
      pose: (p) => debugPose(p), validate: (m, pl) => validManifest(JSON.parse(JSON.stringify(m)), pl), wantKeys: () => (wantSet ? wantSet.list.map(([n, i]) => fk(n, i)) : []),
      // 要的帧里还有几张没解好（而且读得到 / 还在读）：自测按虚拟时间走时等它跟上
      pending: () => { if (!wantSet) return fetching + FQ.length; let n = 0; for (const [nm, i] of wantSet.list) if (!ready(nm, i)) { const a = RAW.get(nm); if ((a && a[i]) || fetching > 0) n++; } return n; } }
  };
})();
