/* framepack.js — 帧包读取器。挂 window.TCPacks。
 *
 * 一组帧打成一个文件；清单顶层的 "packs" 写明哪个目录是包。各处照旧按“单张网址”问：
 *   TCPacks.register(清单网址, 清单.packs)      记下哪些目录是包（没有 packs 什么都不做）
 *   TCPacks.lookup(单张网址)  → ref 或 null     null = 照旧读单张
 *   TCPacks.load(ref)         → Promise         把那个包文件读进来（同一个包只读一次）
 *   TCPacks.bitmap(src, ...createImageBitmap 的其余参数) → Promise<ImageBitmap>   src = Blob 或 ref
 *   TCPacks.drop(目录前缀) / dispose() / stats()
 *
 *   TCPacks.rush(ref)                             这一帧马上要画：排到预读前面
 *
 * 清单里的一项：{ "file": "idle.tcav", "type": "avifs" | "avif" | "webps", "count": 89, "w": 840, "h": 860,
 *                "order": [包里第 0 个位置放的帧号, ...]（不写 = 位置就是帧号）, "keys": [关键帧位置, ...] }
 *
 * 解码后端是可换的：后端[type](bytes, spec) → { sequential, frame(位置, 从哪个位置解起) → Promise<createImageBitmap 的来源>, close() }
 * 队列、缓存、对帧号、出错重试、解码器的寿命都在后端外面。
 *   "avifs" 小段包：一组一个文件，里面是一小段一小段各自独立的短动图 AVIF（段头是关键帧）。每段开一个新的 ImageDecoder，
 *           从第 0 帧一帧不落地顺着解（不许跳号），解完这一段就关。keys = 各段第一帧在包里的位置。
 *   "avif"  一组一个带透明的动图 AVIF（旧的，新包换上去以后删），ImageDecoder 按帧号取。
 *   "webps" 无损替身（原 WebP 文件一张张原样拼起来），测接线用。
 *
 * 小段包按“段”记解码器（一个包里可以同时开几段），maxDecoders 是全部加起来的个数；keepMs 内刚用过的先不因上限关。
 * 解码器的寿命：浏览器的 ImageDecoder 只在“一直按顺序解”时才丢掉旧帧；同一个解码器只要有过一次不按顺序的取帧（头一帧不是第 0 / 1 帧、
 * 跳号、往回走都算），之后解的每一帧都留在它里面直到 close()。所以小段包里的解码器从生到死只收到 0,1,2,…；一段解完就关；
 * idleMs 没用过就关掉；同时开着的尽量不超过 maxDecoders（超了先关最久没用又空着的）。
 */
(function () {
  'use strict';
  if (window.TCPacks) return;

  // 原文件缓存上限：和现在读单张一个道理——网页版本来就把原文件全拿着（不设上限），本机版（tcat: 或 ?disk=1）才限 40 MB。
  // ?packmb=数字 可以改。上限比“正在用的那些包”小的话会不停丢了重读，所以定稿时要按包的实际大小定。
  const Q = new URLSearchParams((window.location && window.location.search) || '');
  const LOCAL = !!window.location && (window.location.protocol === 'tcat:' || Q.get('disk') === '1');
  const CFG = Object.assign({ bytesMB: Q.get('packmb') > 0 ? +Q.get('packmb') : LOCAL ? 40 : Infinity, maxDecoders: 4, idleMs: 400, keepMs: 150, serial: false,
    bytesIdleMs: Q.get('packidle') > 0 ? +Q.get('packidle') : LOCAL ? 10000 : Infinity }, window.TCPacksConfig || {});  // 整个读取器安静这么久才把包字节放掉（?packidle=毫秒）
  const here = () => (window.location && window.location.href) || undefined;
  const abs = (u) => new URL(u, here()).href;

  const PACKS = new Map();  // 目录网址（带末尾 /）→ pk
  const STAT = { decodes: 0, seeks: 0, retries: 0, errors: 0, loads: 0, evictions: 0, closes: 0, idleCloses: 0, rushed: 0, peakDecoders: 0, opens: 0, walked: 0, badOrder: 0, capCloses: 0, midOpens: 0, midWhy: {}, idleFrees: 0 };
  let BYTES = 0, TICK = 0, GONE = 0, SWEEP = 0, TOLD = false, RUNNING = 0, TURN = 0, IDLE = 0, LAST = 0;  // RUNNING = 正在解的包数（视频式后端），LAST = 最近一次读包或解包
  const clock = () => performance.now();

  /* ---------- 后端：无损替身 ----------
   * 文件：'TCWP' + u32 版本(1) + u32 帧数 n + n × (u32 偏移, u32 长度) + 各帧的 WebP 原文件。整数都是小端；偏移从文件头算。 */
  const WHY = { cap: '被上限关的', idle: '闲着关的', done: '解完又回来' };
  const BACKENDS = {
    /* 小段包：'TCAV' + u32 版本(1) + u32 段数 n + n × (u32 偏移, u32 长度, u32 这段第一帧在包里的位置, u32 这段帧数) + 各段原文件。小端。
     * hooks.opening() 在开 ImageDecoder 之前调（让外面把别的包空着的解码器关掉），hooks.opened() 开完调。 */
    avifs(bytes, spec, hooks) {
      if (typeof window.ImageDecoder !== 'function') throw new Error('这个浏览器没有 ImageDecoder');
      const segs = segmentsOf(bytes, spec);
      // 按段记解码器：同一个包里几段可以同时开着（比如两段画面叠着过渡时两处交替要帧，各走各的，不用每次从段头重解）
      const units = new Map();     // 段号 → { dec, next（这一段下一个该解的帧号）, sent, ready, usedAt, busy, close(为什么) }
      const closedBy = new Map();  // 段号 → 上次为什么关的（统计“开在段中间”的原因用）
      const shut = (k, why) => { const u = units.get(k); if (!u) return; units.delete(k); closedBy.set(k, why); STAT.closes++; try { u.dec.close(); } catch (e) {} };
      function open(k) {
        const g = segs[k];
        hooks.opening();
        // 只有 1 帧的段是静止 AVIF：带 preferAnimation: true 打不开（Failed to retrieve track metadata）
        const dec = new window.ImageDecoder({ data: new Uint8Array(bytes, g.off, g.len), type: 'image/avif', preferAnimation: g.n > 1 });
        const u = { dec, next: 0, sent: 0, ready: null, usedAt: clock(), busy: false, close: (why) => shut(k, why) };
        u.ready = Promise.all([dec.tracks.ready, dec.completed]).then(() => {
          const n = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 0;
          if (n !== g.n) throw new Error('小段包第 ' + k + ' 段里有 ' + n + ' 帧，表里写的是 ' + g.n);
        });
        u.ready.catch(() => {});
        units.set(k, u);
        hooks.opened();
        return u;
      }
      return {
        sequential: true,
        segmented: true,
        units: () => [...units.values()],
        /* pos 是不是“它那一段的解码器开着、顺着解就能到” */
        straight(pos) { const k = segIndex(segs, pos), u = units.get(k); return !!u && pos - segs[k].first >= u.next; },
        async frame(pos) {
          const k = segIndex(segs, pos), g = segs[k], o = pos - g.first;
          let u = units.get(k), why = null;
          if (u && o < u.next) { shut(k, 'back'); u = null; why = '往回'; }  // 要往回走：这一段重开
          const reuse = !!u;
          if (!u) {
            why = why || WHY[closedBy.get(k)] || '本来就没开着';
            u = open(k);
            if (o > 0) { STAT.midOpens++; STAT.midWhy[why] = (STAT.midWhy[why] || 0) + 1; }
          }
          if (CFG.trace) CFG.trace.push({ t: Math.round(performance.now()), pack: spec.file, pos, seg: k, o, walk: o - u.next, reuse, why: reuse ? null : why });  // 只在调查时用：默认没有 trace
          u.busy = true;
          try {
            await u.ready;
            let img = null;
            while (u.next <= o) {
              const i = u.next;
              if (i !== u.sent) STAT.badOrder++;  // 断言：这个解码器收到的帧号永远是 0,1,2,…（整件事的命根子）
              u.sent = i + 1;
              const r = await u.dec.decode({ frameIndex: i, completeFramesOnly: true });
              u.next = i + 1;
              if (i < o) { r.image.close(); STAT.walked++; } else img = r.image;
            }
            if (units.get(k) === u && u.next >= g.n) shut(k, 'done');  // 这一段的最后一帧交出去了：马上关
            return img;
          } finally { u.busy = false; u.usedAt = clock(); }
        },
        close() { for (const k of [...units.keys()]) shut(k, 'drop'); },
      };
    },
    avif(bytes, spec) {
      if (typeof window.ImageDecoder !== 'function') throw new Error('这个浏览器没有 ImageDecoder');
      const dec = new window.ImageDecoder({ data: bytes, type: 'image/avif', preferAnimation: true });
      let checked = null;  // tracks.ready + completed 之后帧数才对
      const ready = () => checked || (checked = Promise.all([dec.tracks.ready, dec.completed]).then(() => {
        const n = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 0;
        if (n !== spec.count) throw new Error('包里有 ' + n + ' 帧，清单写的是 ' + spec.count);
      }));
      return {
        sequential: true,
        frame(pos) { return ready().then(() => dec.decode({ frameIndex: pos, completeFramesOnly: true })).then((r) => r.image); },
        close() { dec.close(); },
      };
    },
    webps(bytes) {
      const v = new DataView(bytes);
      if (bytes.byteLength < 12 || v.getUint32(0, false) !== 0x54435750) throw new Error('不是 webps 包（路径错了？）');
      if (v.getUint32(4, true) !== 1) throw new Error('webps 包版本不认识：' + v.getUint32(4, true));
      const n = v.getUint32(8, true), table = [];
      if (12 + n * 8 > bytes.byteLength) throw new Error('webps 包索引不全');
      for (let k = 0; k < n; k++) {
        const off = v.getUint32(12 + k * 8, true), len = v.getUint32(16 + k * 8, true);
        if (off < 12 + n * 8 || off + len > bytes.byteLength) throw new Error('webps 包第 ' + k + ' 帧超出文件');
        table.push([off, len]);
      }
      return {
        sequential: false,  // 每帧独立，可以并着解
        frame(pos) {
          const e = table[pos];
          if (!e) return Promise.reject(new Error('包里没有第 ' + pos + ' 个位置'));
          return Promise.resolve(new Blob([new Uint8Array(bytes, e[0], e[1])], { type: 'image/webp' }));
        },
        close() {},
      };
    },
  };

  function segmentsOf(bytes, spec) {
    const v = new DataView(bytes);
    if (bytes.byteLength < 12 || v.getUint32(0, false) !== 0x54434156) throw new Error('不是小段包（路径错了？）');
    if (v.getUint32(4, true) !== 1) throw new Error('小段包版本不认识：' + v.getUint32(4, true));
    const n = v.getUint32(8, true);
    if (12 + n * 16 > bytes.byteLength) throw new Error('小段包索引不全');
    const out = [];
    let next = 0;
    for (let k = 0; k < n; k++) {
      const at = 12 + k * 16, g = { off: v.getUint32(at, true), len: v.getUint32(at + 4, true), first: v.getUint32(at + 8, true), n: v.getUint32(at + 12, true) };
      if (g.off < 12 + n * 16 || g.off + g.len > bytes.byteLength) throw new Error('小段包第 ' + k + ' 段超出文件');
      if (g.first !== next || !(g.n > 0) || !spec.keys || spec.keys[k] !== g.first) throw new Error('小段包第 ' + k + ' 段和清单对不上（第一帧 ' + g.first + '）');
      next += g.n;
      out.push(g);
    }
    if (next !== spec.count || spec.keys.length !== n) throw new Error('小段包里有 ' + next + ' 帧 / ' + n + ' 段，清单写的是 ' + spec.count + ' 帧 / ' + (spec.keys || []).length + ' 段');
    return out;
  }
  function segIndex(segs, pos) {
    let lo = 0, hi = segs.length - 1, k = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (segs[m].first <= pos) { k = m; lo = m + 1; } else hi = m - 1; }
    return k;
  }

  const MAGIC_OK = {  // 读进来先验文件头：开发服务找不到文件时回 200 + 首页
    avif: (u8) => u8.length >= 8 && u8[4] === 0x66 && u8[5] === 0x74 && u8[6] === 0x79 && u8[7] === 0x70,  // 第 4–8 字节 'ftyp'
    avifs: (u8) => u8.length >= 4 && u8[0] === 0x54 && u8[1] === 0x43 && u8[2] === 0x41 && u8[3] === 0x56,  // 'TCAV'
    webps: (u8) => u8.length >= 4 && u8[0] === 0x54 && u8[1] === 0x43 && u8[2] === 0x57 && u8[3] === 0x50,
  };

  /* ---------- 浏览器打不开时：页面上给一句看得懂的话，不白屏 ---------- */
  function unsupported(why) {
    console.warn('[packs] ' + why);
    if (TOLD || !window.document) return;
    TOLD = true;
    const show = () => {
      const d = document.createElement('div');
      d.id = 'tcpacks-unsupported';
      window.TCI18n.bind(d, { i18n: 'unsupported' });
      d.setAttribute('role', 'alert');
      d.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:2147483647;padding:12px 16px;border-radius:10px;background:#7a1f1f;color:#fff;font:15px/1.5 system-ui,sans-serif;text-align:center';
      (document.body || document.documentElement).appendChild(d);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }
  let probed = false;
  function checkSupport() {
    if (probed) return;
    probed = true;
    if (typeof window.ImageDecoder !== 'function') return unsupported('没有 ImageDecoder');
    window.ImageDecoder.isTypeSupported('image/avif').then((ok) => { if (!ok) unsupported('ImageDecoder 不认 image/avif'); }, () => {});
  }

  /* ---------- 登记 ---------- */
  function register(manifestUrl, packs) {
    if (!packs) return;
    const base = new URL('.', abs(manifestUrl)).href;
    for (const key of Object.keys(packs)) {
      const spec = packs[key];
      if (spec.type === 'avif' || spec.type === 'avifs') checkSupport();
      const dir = key === '.' ? base : new URL(key.replace(/\/?$/, '/'), base).href;
      const url = new URL(spec.file, base).href;
      const old = PACKS.get(dir);
      if (old && old.url === url && old.spec.type === spec.type && old.spec.count === spec.count) continue;
      if (old) free(old);
      let posOf = null;
      if (spec.order) { posOf = new Map(); spec.order.forEach((f, p) => posOf.set(f, p)); }
      PACKS.set(dir, { dir, url, spec, posOf, keys: spec.keys ? spec.keys.slice().sort((a, b) => a - b) : null,
        bytes: null, loading: null, dec: null, cursor: -1, queue: [], active: 0, used: 0, decAt: 0, gen: 0, turn: 0 });
    }
  }

  function lookup(frameUrl) {
    if (!PACKS.size) return null;
    let u; try { u = abs(frameUrl); } catch (e) { return null; }
    const clean = u.split(/[?#]/)[0], cut = clean.lastIndexOf('/') + 1;
    const pk = PACKS.get(clean.slice(0, cut));
    if (!pk) return null;
    const m = /(\d+)\.webp$/i.exec(clean.slice(cut));
    if (!m) return null;
    const i = Number(m[1]);
    const pos = pk.posOf ? pk.posOf.get(i) : (i < pk.spec.count ? i : undefined);
    return pos === undefined ? null : { pk, i, pos };
  }

  /* ---------- 原文件缓存 ---------- */
  const isLive = (pk) => !!pk.dec && (!pk.dec.units || pk.dec.units().length > 0);  // 手上有没有开着的解码器
  function closeDec(pk) { if (pk.dec) { if (!pk.dec.units) STAT.closes++; try { pk.dec.close(); } catch (e) {} pk.dec = null; pk.cursor = -1; } }
  function free(pk) {
    closeDec(pk);
    if (pk.bytes) { BYTES -= pk.bytes.byteLength; pk.bytes = null; }
    pk.loading = null; pk.gen++;
  }
  function trim(keep) {  // 超过上限：从最久没用的丢起；正在解的和刚读进来的不丢
    const cap = CFG.bytesMB * 1048576;
    if (BYTES <= cap) return;
    const list = [...PACKS.values()].filter((p) => p !== keep && p.bytes && !p.active && !p.queue.length).sort((a, b) => a.used - b.used);
    for (const p of list) { if (BYTES <= cap) break; free(p); STAT.evictions++; }
  }
  // 整个读取器安静够久（没有任何一个包读过、解过）才放：有活的时候放掉的字节系统收不回来，重读只会越堆越多。下次要用 ensureBytes 会重读
  function freeIdle() {
    if (clock() - LAST <= CFG.bytesIdleMs) return;
    let held = false;
    for (const p of PACKS.values()) {
      if (!p.bytes) continue;
      if (p.active || p.queue.length || p.running || p.waiting || p.loading || isLive(p)) held = true;
      else { free(p); STAT.idleFrees++; }
    }
    if (!held) { clearInterval(IDLE); IDLE = 0; }  // 手里一个包都没有了就停表
  }
  function ensureBytes(pk) {
    pk.used = ++TICK; LAST = clock();
    if (pk.bytes) return Promise.resolve(pk.bytes);
    if (pk.loading) return pk.loading;
    const gen = pk.gen, gone = GONE;
    const p = fetch(pk.url).then((r) => {
      if (!r.ok) throw new Error('读包失败 ' + r.status + '：' + pk.url);
      return r.arrayBuffer();
    }).then((buf) => {
      if (gone !== GONE) throw new Error('已收尾（dispose）');
      const check = MAGIC_OK[pk.spec.type];
      if (check && !check(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)))) throw new Error('文件头不对（不是 ' + pk.spec.type + ' 包）：' + pk.url);
      STAT.loads++;
      if (gen === pk.gen) { pk.bytes = buf; BYTES += buf.byteLength; LAST = clock(); trim(pk); if (!IDLE && CFG.bytesIdleMs < Infinity) IDLE = setInterval(freeIdle, 1000); }
      return buf;
    });
    pk.loading = p;
    p.then(() => { if (pk.loading === p) pk.loading = null; }, () => { if (pk.loading === p) pk.loading = null; });
    return p;
  }

  /* ---------- 解码器 ---------- */
  function openUnits() {  // 全部开着的解码器（小段包一段一个，别的后端一个包一个）
    const out = [];
    for (const p of PACKS.values()) {
      if (!p.dec) continue;
      if (p.dec.units) out.push(...p.dec.units());
      else out.push({ usedAt: p.decAt, busy: p.active > 0 || p.queue.length > 0, close: () => closeDec(p) });
    }
    return out;
  }
  /* 开着的超过上限 - room：关掉最久没用又空着的。keepMs 内刚用过的留着（多半马上还要接着解），超到上限两倍才不管新旧地关 */
  function capDecoders(room) {
    const open = openUnits();
    let over = open.length - (CFG.maxDecoders - room);
    if (over <= 0) return;
    let must = open.length - (2 * CFG.maxDecoders - room);
    const t = clock();
    for (const u of open.filter((x) => !x.busy).sort((a, b) => a.usedAt - b.usedAt)) {
      if (over <= 0 || (t - u.usedAt < CFG.keepMs && must <= 0)) break;
      u.close('cap'); STAT.capCloses++; over--; must--;
    }
  }
  function sweep() {  // 闲着的解码器关掉
    const t = clock();
    for (const u of openUnits()) if (!u.busy && t - u.usedAt > CFG.idleMs) { u.close('idle'); STAT.idleCloses++; }
    if (!openUnits().length) { clearInterval(SWEEP); SWEEP = 0; }
  }
  function opened(pk) {
    STAT.opens++;
    pk.decAt = clock();
    STAT.peakDecoders = Math.max(STAT.peakDecoders, openUnits().length);
    if (!SWEEP && CFG.idleMs > 0) SWEEP = setInterval(sweep, Math.min(1000, CFG.idleMs));
  }
  function decoderFor(pk, buf) {
    if (pk.dec) return pk.dec;
    const make = BACKENDS[pk.spec.type];
    if (!make) throw new Error('不认识的包类型：' + pk.spec.type);
    const segmented = pk.spec.type === 'avifs';
    if (!segmented) capDecoders(1);
    pk.dec = make(buf, pk.spec, { opening: () => capDecoders(1), opened: () => opened(pk) });
    pk.cursor = -1;
    if (!segmented) opened(pk);
    return pk.dec;
  }

  /* 从哪个位置解起：接着上一帧往后解；中间隔着关键帧就直接跳到目标前面最近的那个；往回走也从关键帧重来 */
  function startOf(pk, pos) {
    const keys = pk.keys;
    if (!keys) return pos;  // 没写关键帧 = 每帧都能单独解
    let lo = 0, hi = keys.length - 1, k = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (keys[m] <= pos) { k = keys[m]; lo = m + 1; } else hi = m - 1; }
    return pk.cursor >= k && pk.cursor < pos ? pk.cursor + 1 : k;
  }

  /* 带缩放时不能直接对 VideoFrame 做：浏览器走的是另一套缩放，毛边上有些像素能差十几级。
   * 先整张转成位图（预乘）再缩放，和现在对单张 WebP 做的结果一个像素不差。 */
  async function toBitmap(src, args) {
    const scaled = args.some((a) => a && typeof a === 'object' && (a.resizeWidth || a.resizeHeight));
    if (!scaled || !window.VideoFrame || !(src instanceof window.VideoFrame)) return createImageBitmap(src, ...args);
    const full = await createImageBitmap(src, { premultiplyAlpha: 'premultiply' });
    try { return await createImageBitmap(full, ...args); } finally { full.close(); }
  }

  /* 一次解一帧。成功给回 createImageBitmap 的结果；坏了关掉解码器重开再试一次 */
  async function decodeOne(pk, pos, args) {
    for (let attempt = 0; ; attempt++) {
      const gone = GONE;
      pk.active++;
      let src = null, dec = null;
      try {
        const buf = await ensureBytes(pk);
        if (gone !== GONE) throw new Error('已收尾（dispose）');
        dec = decoderFor(pk, buf);
        const from = startOf(pk, pos);
        if (from !== pk.cursor + 1) STAT.seeks++;
        pk.cursor = pos;
        src = await dec.frame(pos, from);
        STAT.decodes++;
        return await toBitmap(src, args);
      } catch (e) {
        STAT.errors++;
        if (gone !== GONE) throw e;
        if (pk.dec === dec) closeDec(pk);
        if (attempt >= 1) { console.warn('[packs] 帧包解码失败，位置', pos); throw e; }
        STAT.retries++;
      } finally {
        pk.active--;
        LAST = clock();
        if (src && typeof src.close === 'function') src.close();
        if (dec && pk.dec === dec) pk.decAt = clock();
        capDecoders(0);
      }
    }
  }

  /* 顺序后端：每个包一条队，一次解一张，挑当前位置往后最近的，没有往后的回到最小的。
   * 有急的（马上要画的）：顺着解就能到它（中间没有关键帧）就照常往后走；隔着关键帧或要往回走就先解急的。 */
  function pumpQueue(pk, tried) {
    if (pk.running || !pk.queue.length) return;
    if (!pk.bytes && !tried) {  // 读文件不占解码的名额；读坏了照样往下走，由 decodeOne 再读一次、报错
      if (!pk.waiting) { pk.waiting = true; const go = () => { pk.waiting = false; pumpQueue(pk, true); }; ensureBytes(pk).then(go, go); }
      return;
    }
    if (RUNNING >= CFG.maxDecoders) return;  // 同时开着的解码器不超过上限：有空出来的再来
    let best = -1, low = -1, urg = -1;
    for (let k = 0; k < pk.queue.length; k++) {
      const p = pk.queue[k].pos;
      if (urg < 0 && pk.queue[k].urgent) urg = k;
      if (p > pk.cursor && (best < 0 || p < pk.queue[best].pos)) best = k;
      if (low < 0 || p < pk.queue[low].pos) low = k;
    }
    let pick = best >= 0 ? best : low;
    if (urg >= 0) {
      const p = pk.queue[urg].pos;
      const straight = pk.spec.type === 'avifs' ? !!(pk.dec && pk.dec.straight(p)) : p > pk.cursor && startOf(pk, p) === pk.cursor + 1;  // 小段包：同一段、还没走过
      if (!straight) { pick = urg; STAT.rushed++; }
    }
    const job = pk.queue.splice(pick, 1)[0];
    pk.running = true; pk.turn = ++TURN; RUNNING++;
    decodeOne(pk, job.pos, job.args).then(job.ok, job.no).finally(() => { pk.running = false; RUNNING--; pumpAll(); });
  }
  function pumpAll() {  // 空出名额：有急活的包先来，其余按多久没轮到
    const rushed = (p) => (p.queue.some((j) => j.urgent) ? 0 : 1);
    const waiting = [...PACKS.values()].filter((p) => !p.running && p.queue.length).sort((a, b) => rushed(a) - rushed(b) || a.turn - b.turn);
    for (const p of waiting) pumpQueue(p);
  }

  const sequential = (pk) => CFG.serial || !!(pk.dec && pk.dec.sequential) || SEQ_TYPES.has(pk.spec.type);
  const SEQ_TYPES = new Set(['avif', 'avifs']);  // 视频式的后端登记在这里（头一帧解码器还没开时也要排队）

  function bitmap(src, ...args) {
    if (src instanceof Blob || !src || !src.pk) return createImageBitmap(src, ...args);
    const pk = src.pk;
    if (PACKS.get(pk.dir) !== pk) return Promise.reject(new Error('这个包已经撤掉了：' + pk.url));
    if (!sequential(pk)) return decodeOne(pk, src.pos, args);
    const urgent = !!src.urgent;
    src.urgent = false;
    return new Promise((ok, no) => { pk.queue.push({ pos: src.pos, args, ok, no, urgent }); pumpQueue(pk); });
  }

  /* 马上要画的那一帧：已经在队里的标成急的；还没排进来的记在 ref 上，进队时带上。不是 ref（单张）什么都不做 */
  function rush(ref) {
    if (!ref || !ref.pk) return;
    let hit = false;
    for (const j of ref.pk.queue) if (j.pos === ref.pos) { j.urgent = true; hit = true; }
    if (!hit) ref.urgent = true;
  }

  const load = (ref) => ensureBytes(ref.pk).then(() => ref);

  function drop(prefix) {
    const p = abs(prefix);
    for (const pk of PACKS.values()) if (pk.dir.startsWith(p)) free(pk);
  }
  function dispose() {
    GONE++;
    clearInterval(IDLE); IDLE = 0;
    for (const pk of PACKS.values()) { for (const j of pk.queue.splice(0)) j.no(new Error('已收尾（dispose）')); free(pk); }
    PACKS.clear(); BYTES = 0;
  }
  function stats() {
    const all = [...PACKS.values()];
    return Object.assign({ bytes: BYTES, packs: all.filter((p) => p.bytes).length, registered: all.length,
      decoders: openUnits().length, queued: all.reduce((s, p) => s + p.queue.length, 0) }, STAT, { midWhy: Object.assign({}, STAT.midWhy) });
  }
  const list = () => [...PACKS.values()].map((p) => ({ dir: p.dir, url: p.url, type: p.spec.type, count: p.spec.count,
    loaded: !!p.bytes, mb: p.bytes ? +(p.bytes.byteLength / 1048576).toFixed(2) : 0 }));

  window.TCPacks = { register, lookup, load, bitmap, rush, drop, dispose, stats, list, config: CFG };
})();
