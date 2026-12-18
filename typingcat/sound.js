/* 哒哒猫 · 声音
 * 外壳页（index.html）里有一份真的；猫页（cat.html）在 iframe 里用外壳那一份。外壳没有声音（旧外壳）时，猫页也没有声音。
 * 用哪个文件、多大声：assets-sound/sound-map.json（换声音只改它）。
 * 省电：要出声才开喇叭，停了 IDLE_MS 就关掉；解好的声音总共最多留 CACHE_MB；关着时（set({ on: false })）什么都不建、不读、不解。
 * 对外：
 *   prepare(名, 猫, 开不开喇叭)  先读、先解好；第三个给真就连喇叭一起开好（马上要出声时用）
 *   play(名, 猫)                放一下。同一个名还没放完就不叠；等了 LATE_MS 还放不出来就算了（过了时候再响更怪）
 *   loop(名, 猫)                循环放。要一直放就每帧都叫它（没人叫 BEAT_MS 就自己停）；停了再来是接着放
 *   stop(名, 淡出秒) / stopAll(淡出秒)
 *   set({ on, vol })            开关、音量（'s' 'm' 'l'）；visible(真假) 藏起来时停
 *   tap(猫, 还有几毫秒落键, 认得出这一下的号)  打字声：爪子落键那一刻响。每帧都可以叫，到时候才排；返回 'wait'（还早 / 还没开好，下一帧再叫）'ok' 'drop'
 *   tapReady(猫)                先读、先解、开喇叭；tapCancel() 排好了还没响的撤掉；sample(猫) 放两下给人听听有多响（菜单用）
 *   startFrame(名, 猫, 键)      片子放到哪一帧该 play（已经扣掉文件开头的空白）；表还没读到是 null
 */
(function () {
  'use strict';
  const EMBED = window.parent !== window;
  const DESK = !!(window.deskBridge || (EMBED && (() => { try { return window.parent.deskBridge; } catch (e) { return null; } })()));
  // 网页版：Option / Alt + M 开关声音（桌面版在菜单里）。在别的脚本之前拦下，猫不会跟着敲
  function hotkey() {
    if (DESK) return;
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyM' || !e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) window.TCSound.toggle();
    }, true);
  }
  if (EMBED && new URLSearchParams(location.search).get('embedded') === '1') {
    let up = null; try { up = window.parent.TCSound || null; } catch (e) { up = null; }
    if (up) { window.TCSound = up; hotkey(); }
    return;
  }

  const DIR = 'assets-sound/', KEY = 'typingcat.v6.sound', VKEY = 'typingcat.v6.volume';
  const SHOW_MS = 16; // 这一帧画好到屏幕上看得见，约一帧
  const IDLE_MS = 2500, LATE_MS = 250, BEAT_MS = 1500, CACHE_MB = 4;
  const VOL = { s: 0.45, m: 0.75, l: 1 };
  const dbg = { AC: null, get map() { return MAP; } }; // 只给测试用：换成记账的假喇叭、看声音表
  const stats = { opened: 0, closed: 0, fetched: 0, decoded: 0, played: 0, dropped: 0, loops: 0, taps: 0, tapDrops: 0 };
  // 仅假键测试用观察器核对音画同步。正常运行不维护音效时间线。
  function note(what, o) { if (dbg.onNote) dbg.onNote(what, o); }
  const params = new URLSearchParams(location.search);
  const ls = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 无所谓 */ } };

  const S = { on: false, vol: 'm', visible: true };
  if (DESK) { const m = window.__deskState && window.__deskState.mode; if (m) { S.on = m.sound === true; if (m.volume in VOL) S.vol = m.volume; S.visible = m.visible !== false; } } // 桌面版：主进程说了算，没说之前是关的
  else {
    const q = params.get('sound'); S.on = q === '0' ? false : q === '1' ? true : ls(KEY) !== '0';
    const v = params.get('volume') || ls(VKEY); if (v in VOL) S.vol = v;
  }
  const alive = () => S.on && S.visible && document.visibilityState === 'visible';

  // ── 声音表、解码（不用喇叭）──
  let MAP = null, mapP = null;
  function loadMap() {
    if (!mapP) { stats.fetched++; mapP = fetch(DIR + 'sound-map.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((j) => { MAP = j; if (j.volumes) for (const k of Object.keys(VOL)) if (j.volumes[k] >= 0) VOL[k] = +j.volumes[k]; return j; }).catch((e) => { console.warn('声音表读取失败'); mapP = null; throw e; }); }
    return mapP;
  }
  // 这只猫在声音表里没有自己的条目（也没有 any）时，借一只现成猫的。银渐层还没录自己的哈气、呼噜，先都借布偶猫的。
  //   注意：借来的 hiss 带的是布偶猫张嘴那一帧（frame），别的猫的哈气片子张嘴的帧不一样：互动层问 borrowed()，借来的就用这只猫自己片子的帧
  const BORROW = { hiss: 'ragdoll', purr: 'ragdoll' };
  const borrowed = (name, cat) => { const c = MAP && MAP.cues && MAP.cues[name]; return !!(c && c.cats && !c.cats[cat] && !c.cats.any && BORROW[name] && c.cats[BORROW[name]]); };
  function entry(name, cat) { const c = MAP && MAP.cues && MAP.cues[name]; const e = c && c.cats && (c.cats[cat] || c.cats.any || (BORROW[name] && c.cats[BORROW[name]])); return e ? { c, e } : null; }
  const bufs = new Map(); // 文件 → { p, buf, used }
  function buffer(file) {
    let b = bufs.get(file);
    if (!b) {
      b = { buf: null, used: 0, p: null }; bufs.set(file, b); stats.fetched++;
      b.p = fetch(DIR + file).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((a) => { stats.decoded++; return new OfflineAudioContext(1, 1, 44100).decodeAudioData(a); })
        .then((x) => { b.buf = x; trim(file); return x; })
        .catch((e) => { bufs.delete(file); console.warn('音频载入失败'); throw e; });
    }
    b.used = performance.now();
    return b.p;
  }
  const bytes = () => { let n = 0; for (const b of bufs.values()) if (b.buf) n += b.buf.length * b.buf.numberOfChannels * 4; return n; };
  function trim(keep) {
    while (bytes() > CACHE_MB * 1048576) {
      let old = null; for (const [f, b] of bufs) if (b.buf && f !== keep && (!old || b.used < bufs.get(old).used)) old = f;
      if (!old) return; bufs.delete(old);
    }
  }

  // ── 喇叭 ──：要出声才开，停了 IDLE_MS 就关
  let ctx = null, master = null, idleT = 0, lastTry = -1e9;
  const live = new Map(); // 名 → { src, g, loop, ... }
  const tapsOn = new Set(); // 正在响、排好了要响的打字声
  function open() {
    if (!ctx) { const AC = dbg.AC || window.AudioContext; ctx = new AC({ latencyHint: 'interactive' }); stats.opened++; master = ctx.createGain(); master.gain.value = VOL[S.vol]; master.connect(ctx.destination); note('open'); }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    rest();
    return ctx;
  }
  function rest() { clearTimeout(idleT); idleT = 0; if (ctx) idleT = setTimeout(() => { idleT = 0; if (!live.size && !tapsOn.size) shut('idle'); }, IDLE_MS); }
  function shut(why) {
    const c = ctx; ctx = null; master = null; // 先摘下来：下面停声音时就不会再排"关喇叭"的钟
    clearTimeout(idleT); idleT = 0;
    for (const n of [...live.keys()]) kill(n, 0);
    for (const a of [...tapsOn]) tapOff(a);
    if (!c) return;
    stats.closed++; note('close', { why });
    try { c.close().catch(() => {}); } catch (e) { /* 无所谓 */ }
  }
  // 网页上没点过页面之前浏览器不让出声：等一小会儿，开不了就算了
  async function running() {
    const c = open(); if (c.state === 'running') return c;
    await Promise.race([c.resume().catch(() => {}), new Promise((r) => setTimeout(r, LATE_MS))]);
    return c === ctx && c.state === 'running' ? c : null;
  }
  function kill(name, fade) {
    const a = live.get(name); if (!a) return false;
    live.delete(name); a.gone = true;
    if (a.loop && a.src) pos.set(a.file, where(a) + (fade || 0));
    try {
      const t = a.ctx.currentTime;
      if (fade > 0) { a.g.gain.cancelScheduledValues(t); a.g.gain.setValueAtTime(a.g.gain.value, t); a.g.gain.linearRampToValueAtTime(0, t + fade); a.src.stop(t + fade + 0.02); } else a.src.stop();
    } catch (e) { /* 无所谓 */ }
    note('stop', { name, fade: fade || 0 });
    beatTimer(); rest();
    return true;
  }
  function start(name, cat, x, buf) {
    const loop = !!x.c.loop, t = ctx.currentTime, src = ctx.createBufferSource(), g = ctx.createGain();
    const gain = Number.isFinite(x.e.gain) ? x.e.gain : x.c.gain;
    const a = { name, cat, file: x.e.file, src, g, loop, ctx, t0: t, off: 0, dur: buf.duration, beat: performance.now(), gone: false };
    src.buffer = buf; src.connect(g); g.connect(master);
    if (loop) {
      src.loop = true; a.off = (pos.get(a.file) || 0) % buf.duration;
      const f = x.c.fadeIn > 0 ? x.c.fadeIn : 0.02; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + f);
      src.start(t, a.off); stats.loops++;
    } else { g.gain.value = gain; src.start(t); stats.played++; }
    src.onended = () => { if (live.get(name) === a) { live.delete(name); note('end', { name }); rest(); } };
    live.set(name, a); clearTimeout(idleT); idleT = 0;
    note(loop ? 'loop' : 'play', { name, cat, file: a.file, gain, master: VOL[S.vol], off: +a.off.toFixed(3) });
    beatTimer();
    return a;
  }

  // ── 循环的 ──
  const pos = new Map(); // 文件 → 上次放到第几秒（接着放）
  const where = (a) => (a.off + (a.ctx.currentTime - a.t0)) % a.dur;
  let beatT = 0;
  function beatTimer() { // 只有循环着的时候才有这个钟：没人要了（猫页不画了、被挡住了）就自己停
    const any = [...live.values()].some((a) => a.loop);
    if (any && !beatT) beatT = setInterval(() => { const t = performance.now(); for (const a of [...live.values()]) if (a.loop && t - a.beat > BEAT_MS) kill(a.name, 0.3); }, 500);
    else if (!any && beatT) { clearInterval(beatT); beatT = 0; }
  }
  const pending = new Set();
  const swapping = () => !!(window.CatShell && window.CatShell.busy); // 换猫途中：旧猫不许再呼噜

  async function go(name, cat) {
    const k = name; if (pending.has(k)) return false;
    pending.add(k);
    const t0 = performance.now();
    try {
      await loadMap();
      const x = entry(name, cat); if (!x) return false;
      const buf = await buffer(x.e.file);
      if (!alive()) return false;
      const c = await running();
      const late = performance.now() - t0;
      if (!c || !alive() || live.has(name) || (x.c.loop ? swapping() || !wanted.has(name) : late > LATE_MS)) { if (!x.c.loop) { stats.dropped++; note('drop', { name, why: !c ? '喇叭没开' : !alive() ? '关着' : live.has(name) ? '上一下还没完' : '晚了', late: Math.round(late) }); } return false; }
      start(name, cat, x, buf);
      return true;
    } catch (e) { return false; } finally { pending.delete(k); }
  }
  const wanted = new Set();

  // ── 打字声 ──：爪子落键的时候响（落键的时刻由猫页每帧从播放器问来）。蓝牙耳机会晚 0.1–0.2 秒：按浏览器报的输出延迟提前排，最多提前到"刚知道要落"的时候（= 按键那一刻）
  const TAP = { last: -1, lastAt: -1e9, lat: 0 };
  function tapOff(a) { tapsOn.delete(a); try { a.src.onended = null; a.src.stop(); } catch (e) { /* 无所谓 */ } }
  const range = (r) => (Array.isArray(r) && r[0] > 0 && r[1] >= r[0] ? r[0] + Math.random() * (r[1] - r[0]) : 1);
  function tapFiles(cat) { const x = entry('tap', cat), L = x && (Array.isArray(x.e.files) ? x.e.files : x.e.file ? [x.e] : []); return L && L.length ? { c: x.c, L } : null; }
  function latency() { // 喇叭的延迟（秒）：刚开的头几十毫秒报 0，先用上次的
    const v = ctx && ctx.outputLatency; if (v > 0 && v < 0.6) TAP.lat = v;
    return TAP.lat;
  }
  function tapPick(L) { // 随机，不连着用同一个；还没解好的不选
    const ok = []; for (let i = 0; i < L.length; i++) { const b = bufs.get(L[i].file); if (b && b.buf && (i !== TAP.last || L.length === 1)) ok.push(i); }
    if (!ok.length) { const b = TAP.last >= 0 && L[TAP.last] && bufs.get(L[TAP.last].file); return b && b.buf ? TAP.last : -1; }
    return ok[Math.floor(Math.random() * ok.length)];
  }
  function tapStart(T, i, at, extra) { // at：声音主响要在的时刻（performance.now 的钟，已经扣掉喇叭延迟）
    const f = T.L[i], rate = range(T.c.rate), db = (Math.random() * 2 - 1) * (T.c.db > 0 ? T.c.db : 0), b = bufs.get(f.file); b.used = performance.now();
    const gain = (Number.isFinite(f.gain) ? f.gain : Number.isFinite(T.c.gain) ? T.c.gain : 1) * Math.pow(10, db / 20);
    const t = performance.now(), delay = Math.max(0, at - (f.onset > 0 ? f.onset * 1000 / rate : 0) - t), src = ctx.createBufferSource(), g = ctx.createGain();
    while (tapsOn.size >= (T.c.voices > 0 ? T.c.voices : 4)) tapOff(tapsOn.values().next().value); // 太多：最早那下让位
    src.buffer = b.buf; if (src.playbackRate) src.playbackRate.value = rate; g.gain.value = gain; src.connect(g); g.connect(master);
    const a = { src, startAt: t + delay }; tapsOn.add(a);
    src.onended = () => { if (tapsOn.delete(a)) rest(); };
    src.start(ctx.currentTime + delay / 1000);
    TAP.last = i; stats.taps++; note('tap', Object.assign({ file: f.file, rate: +rate.toFixed(3), db: +db.toFixed(2), delay: Math.round(delay) }, extra)); rest();
    return a;
  }

  const API = {
    idleMs: IDLE_MS, get on() { return S.on; }, get vol() { return S.vol; },
    prepare(name, cat, speaker) {
      if (!alive()) return;
      loadMap().then(() => { const x = entry(name, cat); if (!x) return 0; if (speaker && alive()) open(); return buffer(x.e.file); }).catch(() => {}); // 表里没有这一项：什么都不开
    },
    play(name, cat) {
      if (!alive()) return false;
      if (live.has(name) || pending.has(name)) { stats.dropped++; note('drop', { name, why: '上一下还没完' }); return false; }
      go(name, cat); return true;
    },
    loop(name, cat) {
      if (!alive() || swapping()) return false;
      const a = live.get(name);
      if (a) { a.beat = performance.now(); if (a.cat === cat) return true; kill(name, 0.3); }
      wanted.add(name);
      const t = performance.now(); if (pending.has(name) || t - lastTry < 300) return false; // 开不了喇叭时（网页还没点过）别每帧都试
      lastTry = t; go(name, cat); return false;
    },
    stop(name, fade) { wanted.delete(name); return kill(name, Number.isFinite(fade) ? fade : MAP && MAP.cues[name] && MAP.cues[name].fadeOut >= 0 ? MAP.cues[name].fadeOut : 0.1); },
    tapReady(cat) {
      if (!alive()) return;
      loadMap().then(() => { const T = tapFiles(cat); if (!T || !alive()) return 0; open(); return Promise.all(T.L.map((f) => buffer(f.file))); }).catch(() => {});
    },
    tap(cat, inMs, id) {
      if (!alive() || swapping()) return 'drop';
      if (!MAP) { if (inMs < -80) return 'drop'; return 'wait'; }
      const T = tapFiles(cat); if (!T) return 'drop';
      const now = performance.now(), due = inMs + SHOW_MS, late = T.c.lateMs >= 0 ? T.c.lateMs : 80; // due：还有几毫秒看见爪子落下
      const bad = (why) => { stats.tapDrops++; note('tapDrop', { id, why, late: Math.round(-due) }); return 'drop'; };
      if (-due > late) return bad('晚了');
      const i = ctx && ctx.state === 'running' ? tapPick(T.L) : -1; if (i < 0) return 'wait'; // 喇叭、文件还没好
      const lat = latency() * 1000;
      if (due - lat > 40) return 'wait';
      const at = now + due - lat; // 主响该在的时刻
      if (at - TAP.lastAt < (T.c.minGapMs >= 0 ? T.c.minGapMs : 25)) return bad('太密');
      TAP.lastAt = Math.max(at, now);
      tapStart(T, i, at, { id, due: Math.round(due), lat: Math.round(lat) });
      return 'ok';
    },
    tapCancel() { const t = performance.now(); let n = 0; for (const a of [...tapsOn]) if (a.startAt > t) { tapOff(a); n++; } if (n) rest(); return n; },
    async sample(cat) { // 菜单里开声音、换音量：哒、哒
      if (!alive() || swapping()) return false;
      try {
        await loadMap(); const T = tapFiles(cat); if (!T) return false;
        await Promise.all(T.L.map((f) => buffer(f.file)));
        if (!alive() || !(await running()) || !alive()) return false;
        const t = performance.now() + 60; tapStart(T, tapPick(T.L), t, { id: 'sample' }); tapStart(T, tapPick(T.L), t + 170, { id: 'sample' });
        return true;
      } catch (e) { return false; }
    },
    stopAll(fade) { wanted.clear(); API.tapCancel(); for (const n of [...live.keys()]) kill(n, fade || 0); },
    startFrame(name, cat, key) { const x = entry(name, cat), f = x && x.e[key || 'frame']; return Number.isFinite(f) ? f - API.lead(name, cat) : null; },
    lead(name, cat) { const x = entry(name, cat); return x && x.e.onset > 0 ? x.e.onset * ((MAP && MAP.fps) || 24) : 0; }, // 要提前几帧开始放
    borrowed, // 这只猫这个声音是不是借别的猫的（声音表里没有它自己的、也没有 any）
    param(name, key, d) { const c = MAP && MAP.cues && MAP.cues[name]; return c && Number.isFinite(c[key]) ? c[key] : d; },
    set(o) {
      o = o || {};
      if (o.vol in VOL && o.vol !== S.vol) { S.vol = o.vol; if (master) master.gain.value = VOL[S.vol]; if (!DESK) save(VKEY, S.vol); }
      if (typeof o.on === 'boolean' && o.on !== S.on) { S.on = o.on; note(o.on ? 'on' : 'off'); if (!o.on) { wanted.clear(); shut('off'); bufs.clear(); } if (!DESK) save(KEY, o.on ? '1' : '0'); }
      return { on: S.on, vol: S.vol };
    },
    toggle() { const r = API.set({ on: !S.on }); window.dispatchEvent(new CustomEvent('tc-sound', { detail: r })); return r.on; },
    visible(v) { S.visible = !!v; if (!S.visible) { wanted.clear(); shut('hidden'); } },
    state: () => ({ on: S.on, vol: S.vol, visible: S.visible, speaker: ctx ? ctx.state : null, live: [...live.keys()], taps: tapsOn.size, latency: +latency().toFixed(3), cacheMB: +(bytes() / 1048576).toFixed(2), files: [...bufs.keys()], timer: !!(idleT || beatT), map: !!MAP, stats: Object.assign({}, stats) }),
    debug: dbg
  };
  window.TCSound = API;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') { wanted.clear(); shut('hidden'); } });
  window.addEventListener('pagehide', () => shut('pagehide'));
  hotkey();
})();
