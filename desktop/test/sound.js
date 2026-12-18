'use strict';
// 声音：把出声的地方换成记账的假喇叭（不真出声），看每个时机放了几次、哪个文件、多大声、在片子第几帧；关着时一次都不出；藏起来、锁屏就停。要带 TC_SOUND=1
const fs = require('node:fs');
module.exports = async (T) => {
  const R = T.results, { api, mouse } = T, win = api.S.win, wc = win.webContents, bad = [];
  const ok = (name, v, info) => { (R.检查 = R.检查 || {})[name] = v ? '对' : '不对'; if (info !== undefined) R.检查[name] += ' ' + JSON.stringify(info); if (!v) bad.push(name); T.say((v ? '对  ' : '不对 ') + name, info === undefined ? '' : JSON.stringify(info)); T.save(); };
  const I = (js) => T.run(`(() => { const w = CatShell.frame().contentWindow, I = w.__interact; return (${js}); })()`);
  const geom = () => T.run('CatShell.frame().contentWindow.TC.geom().baseRect');
  const at = async (fx, fy) => { const g = await geom(); return { x: Math.round(g.left + fx * g.width), y: Math.round(g.top + fy * g.height) }; };
  const mv = (p, mods) => { const b = win.getBounds(); mouse.x = b.x + p.x; mouse.y = b.y + p.y; wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y, modifiers: mods || [] }); };
  const away = () => { const b = win.getBounds(); mouse.x = b.x - 500; mouse.y = b.y - 300; wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); };
  await T.run("CatShell.frames().forEach((f) => { f.contentWindow.__deskCat.fixLost = false; })");
  // 假喇叭
  await T.run(`(() => { const F = window.FAKE = { open: 0, closed: 0, starts: [], stops: [], taps: [], lat: 0 };
    const where = () => { let w = null; try { const c = CatShell.clip.state(); if (c.phase !== 'idle') return { clip: c.frame }; w = CatShell.frame().contentWindow; const a = w.TC.state().act, I = w.__interact; return { act: a && a.name, frame: a && a.frame, hang: I.hang.cur && I.hang.mode === 'hang' ? [I.hang.cur.name, +I.hang.cur.pos.toFixed(1)] : null }; } catch (e) { return { err: e.message }; } };
    TCSound.debug.AC = class { constructor() { F.open++; this.state = 'running'; this.b = performance.now(); this.destination = {}; } get currentTime() { return (performance.now() - this.b) / 1000; }
      createGain() { const g = { gain: { value: 1, cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; } }, connect(to) { g.to = to; } }; return g; }
      get outputLatency() { return F.lat || 0; }
      createBufferSource() { const c = this, s = { loop: false, playbackRate: { value: 1 }, connect(to) { s.g = to; }, start(t, off) { if (s.buffer.duration < 0.2) { const w = CatShell.frame().contentWindow, st = w.__tc.state(); s.tap = { t: performance.now(), in: Math.max(0, (t || 0) - c.currentTime) * 1000, rate: s.playbackRate.value, gain: s.g.gain.value, master: s.g.to.gain.value, dur: +s.buffer.duration.toFixed(3), mode: st.mode, vis: st.visible }; F.taps.push(s.tap); setTimeout(() => s.onended && s.onended(), s.tap.in + s.buffer.duration * 1000); return; } s.rec = { t: Math.round(performance.now()), dur: +s.buffer.duration.toFixed(2), loop: s.loop, off: +(off || 0).toFixed(2), gain: s.g.gain.value, master: s.g.to.gain.value, at: where(), end: null }; s.g.rec = s.rec; F.starts.push(s.rec); if (!s.loop) s.tm = setTimeout(() => s.fin(), s.buffer.duration * 1000); },
        fin() { if (s.rec.end) return; s.rec.end = Math.round(performance.now()); s.rec.endAt = where(); s.onended && s.onended(); }, stop(t) { if (s.tap) { s.tap.stopped = performance.now() - s.tap.t; return; } clearTimeout(s.tm); setTimeout(() => s.fin(), Math.max(0, ((t || c.currentTime) - c.currentTime) * 1000)); F.stops.push({ t: Math.round(performance.now()), in: +((t || c.currentTime) - c.currentTime).toFixed(2) }); } }; return s; }
      resume() { return Promise.resolve(); } close() { this.state = 'closed'; F.closed++; return Promise.resolve(); } }; return 1; })()`);
  const fake = () => T.run('FAKE'), reset = () => T.run('(FAKE.starts.length = 0, FAKE.stops.length = 0, FAKE.taps.length = 0, 1)');
  const st = () => T.run('TCSound.state()'), slog = async () => (await T.run('window.testSoundNotes')).slice(-30);
  const starts = async (f) => { const l = await T.run("window.testSoundNotes.filter((x) => x.what === 'play' || x.what === 'loop')"), s = (await fake()).starts; return s.map((x, i) => Object.assign({ file: (l[l.length - s.length + i] || {}).file }, x)); };
  const hiss = async () => { await T.until(async () => (await I('w.TC.state().mode')) === 'idle', 15000, '待机'); await I('(I.reset(), I.tired.work = 640, 1)'); };
  const gone = async () => { await T.until(async () => !(await I('w.TC.state().act')), 12000, '片段放完'); };
  async function petFor(ms) { const h = await T.run('(() => { const g = CatShell.frame().contentWindow.TC.geom(); return g.head ? [g.head.cx, g.head.cy] : [0.48, 0.25]; })()'); const t = Date.now(); let i = 0; while (Date.now() - t < ms) { mv(await at(h[0] + 0.1 * Math.sin(i++ * 0.6), h[1] + 0.02)); await T.sleep(22); } }
  async function lift() { const p = await at(0.5, 0.5); mv(p); await T.sleep(500); await T.until(() => I('I.hangReady()'), 10000, '吊着的素材'); wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 }); await T.sleep(80); for (let i = 1; i <= 12; i++) { mv({ x: p.x, y: p.y - i * 4 }, ['leftButtonDown']); await T.sleep(16); } return p; }
  const drop = async (p) => { wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 }); await T.sleep(1500); away(); await gone(); };

  const s0 = await st(); ok('刚起来：什么都没建、没读', !s0.speaker && !s0.map && !s0.files.length && !s0.timer && s0.stats.fetched === 0 && s0.on, s0.stats);
  const want = { orange: { hiss: 'hiss-orange.m4a', f: 28, purr: 'purr-orange.wav', loopIn: 29 }, ragdoll: { hiss: 'hiss-ragdoll.m4a', f: 15.3, purr: 'purr-ragdoll.wav', loopIn: 18 } };
  // 打字：每一下声音和爪子落键对得上吗。测试监听实时落爪事件并换算到页面时钟
  const KC = { KeyF: 33, KeyJ: 36, KeyA: 30, KeyL: 38, KeyD: 32, KeyK: 37 };
  const key = (code) => { T.lib.emit('keydown', { keycode: KC[code] }); setTimeout(() => T.lib.emit('keyup', { keycode: KC[code] }), 60); };
  // 每一帧记下播放器走到哪：STEPS = [时刻, 'u', 号, 片子里的位置, 碰键那帧] 或 [时刻, 'r', 第几次连打, x]
  await T.run(`(() => {
    window.STEPS = []; window.LANDS = [];
    window.TWHOOK = () => {
      const w = CatShell.frame().contentWindow;
      if (w.__tw) return;
      w.__tw = 1;
      w.TC.on('unitLand', ({id, t}) => LANDS.push(['u' + id, t]));
      w.TC.on('frame', () => {
        const st = w.__tc.state(), now = performance.now();
        if (st.mode === 'run' && st.run && st.run.phase !== 'settle') STEPS.push([now, 'r', st.run.id, st.run.x, st.run.dir]);
        else if (st.unit) {
          const U = st.unit, C = w.__tc.units()[U.clip].taps[U.tap];
          let c = C.f;
          if (C.ph) while (c > C.a && C.ph[c - 1 - C.a] !== null && C.ph[c - 1 - C.a] <= 6) c--;
          STEPS.push([now, 'u', U.id, U.pos, c]);
        }
      });
    };
    return 1;
  })()`);
  async function typing(cat) {
    const r = R[cat].typing = {};
    await T.until(async () => (await I('w.TC.state().mode')) === 'idle', 15000, '待机'); await T.sleep(3500); await T.run('TWHOOK()');
    for (const lat of [0.02, 0.171]) {
      await T.run(`(FAKE.lat = ${lat}, 1)`);
      for (const [name, gap, n] of [['慢', 700, 10], ['快', 130, 60]]) {
        await T.run('(STEPS.length = LANDS.length = 0, 1)'); await reset(); await T.sleep(400); const t0 = await T.run('performance.now()'); const codes = ['KeyF', 'KeyJ', 'KeyD', 'KeyK', 'KeyA', 'KeyL'];
        for (let i = 0; i < n; i++) { key(codes[i % 6]); await T.sleep(gap); }
        await T.sleep(1200);
        const taps = (await fake()).taps, steps = await T.run('STEPS'), all = (await T.run('window.testSoundNotes')).filter((x) => x.t >= t0 && /tap/.test(x.what)), log = all.filter((x) => x.what === 'tap');
        // 看得见的落键：每一下的号和那一帧画出来的时刻
        const runs = {}; for (const C of await T.run("CatShell.frame().contentWindow.__tc.manifest().typing.runs")) runs[C.dir] = C;
        const lands = new Map();
        for (let k = 0; k < steps.length; k++) { const a = steps[k - 1], b = steps[k];
          if (b[1] === 'u') { if (b[3] >= b[4] - 1e-6 && !lands.has('u' + b[2])) lands.set('u' + b[2], b[0]); }
          else if (a && a[1] === 'r' && a[2] === b[2] && b[3] > a[3]) { const C = runs[b[4].replace(/\/+$/, '').replace(/^.*\//, '')], len = C.loopOut - C.loopIn; for (let lap = 0; lap < 20; lap++) for (const t of C.taps) { if (lap && !(t.f >= C.loopIn && t.f < C.loopOut)) continue; if (!lap && t.f >= C.loopOut) continue; const X = t.f + lap * len; if (X > a[3] + 1e-6 && X <= b[3] + 1e-6 && (b[3] - a[3] < 2.2)) lands.set('r' + b[2] + ':' + X, b[0]); } } }
        for (const [id, at] of await T.run(`(() => { const st = CatShell.frame().contentWindow.__tc, off = performance.now() - st.state().now; return LANDS.map(([id,t]) => [id, t + off]); })()`)) if (!lands.has(id)) lands.set(id, at + 8); // 落到底那一帧紧接着就换下一下的：上面看不到，用本测试收到的实时落爪事件
        // 听到 = 排的开始 + 文件里主响的位置 + 喇叭延迟；看到 = 画那一帧再过约 8 毫秒上屏
        const ON = { 0.096: 11, 0.134: 8, 0.158: 9 }, diff = {}, extra = [];
        taps.forEach((x, k) => { if (x.stopped !== undefined && x.stopped < x.in) return; const o = Object.entries(ON).sort((a, b) => Math.abs(a[0] - x.dur) - Math.abs(b[0] - x.dur))[0][1], id = log[k] && log[k].id, l = lands.get(id); if (l === undefined) extra.push(id); else diff[id] = Math.round(x.t + x.in + o / x.rate + lat * 1000 - (l + 8)); });
        const d = Object.values(diff).sort((a, b) => a - b), q = (f) => d[Math.min(d.length - 1, Math.floor(d.length * f))], mute = [...lands.keys()].filter((id) => diff[id] === undefined);
        const o = r[name + ' 延迟' + lat * 1000] = { 落: lands.size, 响: taps.length, 只落不响: mute, 只响没看到落: extra, '差（最早 一成 中间 九成 最晚）': [d[0], q(0.1), q(0.5), q(0.9), d[d.length - 1]], 超过40: d.filter((v) => Math.abs(v) > 40).length, 全部差: Object.values(diff), 丢: all.filter((x) => x.what === 'tapDrop').map((x) => x.why), 快慢: [Math.min(...taps.map((x) => x.rate)).toFixed(3), Math.max(...taps.map((x) => x.rate)).toFixed(3)], 响度: [Math.min(...taps.map((x) => x.gain)).toFixed(2), Math.max(...taps.map((x) => x.gain)).toFixed(2)], 连着同一个: taps.filter((x, i) => i && x.dur === taps[i - 1].dur).length };
        ok(cat + ' 打字 ' + name + ' 延迟' + lat * 1000 + '：' + (lat < 0.1 ? '响和落对得上（差一帧以内）' : '响得出、不乱'), lands.size >= n * 0.5 && mute.length <= 3 && extra.length <= Math.max(2, taps.length * 0.06) && (lat > 0.1 || o.超过40 <= 1) && taps.every((x) => x.rate >= 0.939 && x.rate <= 1.061 && x.gain > 0.84 && x.gain < 1.19 && x.vis) && !o.连着同一个, o);
        if (gap === 130) { const a = await st(); await T.sleep(IDLE + 600); const b = await st(); ok(cat + ' 打字停下：喇叭按时关、没有钟', a.speaker === 'running' && !b.speaker && !b.timer && !b.taps, [a.speaker, b.speaker, IDLE]); }
      }
    }
    await T.run('(FAKE.lat = 0, 1)');
  }
  async function oneCat(cat) {
    const w = want[cat], r = R[cat] = {}; away(); await T.sleep(1500);
    // 哈气
    await reset(); await hiss(); await T.sleep(500); await gone(); r.hiss = await starts();
    ok(cat + ' 哈气：一次、文件对、在张嘴那帧', r.hiss.length === 1 && r.hiss[0].file === w.hiss && Math.abs(r.hiss[0].at.frame - w.f) <= 1.6 && r.hiss[0].gain === 0.7 && r.hiss[0].master === 0.75, r.hiss.map((x) => [x.file, x.at, x.gain, x.master]));
    await T.sleep(3200); const a = await st(); ok(cat + ' 停了 3 秒：喇叭关了、没有钟', !a.speaker && !a.timer, [a.speaker, a.timer]);
    // 呼噜
    await reset(); await petFor(5500); r.purr1 = await starts(); const s1 = await st(); away(); await T.sleep(700); const s2 = await st(); r.stops = (await fake()).stops;
    ok(cat + ' 呼噜：一次、循环、到循环那段才响', r.purr1.length === 1 && r.purr1[0].loop && r.purr1[0].file === w.purr && r.purr1[0].at.act === 'pet' && r.purr1[0].at.frame >= w.loopIn && r.purr1[0].off === 0 && s1.live.includes('purr'), r.purr1.map((x) => [x.file, x.at, x.off]));
    ok(cat + ' 手离开：0.3 秒淡出', r.stops.length === 1 && Math.abs(r.stops[0].in - 0.32) < 0.03 && !s2.live.length, r.stops);
    await gone(); await T.sleep(400); await reset(); await petFor(5500); r.purr2 = await starts(); away(); await gone();
    ok(cat + ' 再摸：接着放', r.purr2.length === 1 && r.purr2[0].off > 0.3, r.purr2.map((x) => x.off));
    // 拎起来、晃到挣扎：都不叫
    await T.sleep(3200); await reset(); const o0 = (await fake()).open, p = await lift(); await T.sleep(3500); r.lift = await starts();
    const t = Date.now(); let i = 0; const loops = []; while (Date.now() - t < 9000) { mv({ x: p.x, y: p.y - 70 + Math.round(34 * Math.cos(i * 0.22)) }, ['leftButtonDown']); i++; await T.sleep(16); if (i % 10 === 0) loops.push(await I('I.hang.cur && I.hang.cur.name')); if (i === 120) { key('KeyF'); } }
    r.hangStates = [...new Set(loops)];
    ok(cat + ' 拎起来、挣扎、拎着按键：一声不响，喇叭都不开', loops.includes('struggle') && !(await starts()).length && !(await fake()).taps.length && (await fake()).open === o0, r.hangStates);
    await drop(p);
    await typing(cat);
  }
  const IDLE = await T.run('TCSound.idleMs || 2500');
  await T.sleep(4000); ok('启动以后什么都没响过', !(await T.run('window.testSoundNotes')).some((x) => /play|loop|tap/.test(x.what)) && !(await fake()).open);
  if (process.env.TC_ONLY === 'tap') { R.orange = {}; await typing('orange'); await T.run('__desk.clip(false)'); await api.switchCat('ragdoll'); R.ragdoll = {}; await T.sleep(1500); await typing('ragdoll'); R.不对 = bad; if (bad.length) throw new Error(bad.join('；')); return; }
  await oneCat('orange');
  async function swap(from, to, marks) {
    await T.sleep(800); await reset(); await T.until(async () => (await I('w.TC.state().mode')) === 'idle', 15000, '待机');
    const pk = api.switchCat(to); const tk = setInterval(() => key('KeyJ'), 150); await T.sleep(4000); clearInterval(tk); const res = await pk; await T.sleep(1500); const s = await starts(); R[from + '→' + to] = s;
    ok(from + '→' + to + ' 两只哈气', s[0] && s[0].file === 'hiss-both.m4a' && Math.abs(s[0].at.clip - (marks.hiss - 2)) <= 2 && s[0].endAt.clip < marks.slap, s[0] && [s[0].at, s[0].endAt]);
    ok(from + '→' + to + ' 只有哈气那一声，过场里按键也不响', s.length === 1 && !(await fake()).taps.length, [s.length, (await fake()).taps.length]);
    ok(from + '→' + to + ' 换成了', res.ok);
    await T.run("CatShell.frames().forEach((f) => { f.contentWindow.__deskCat.fixLost = false; })");
  }
  await swap('orange', 'ragdoll', { hiss: 79, slap: 109, seated: 198 });
  await oneCat('ragdoll');
  await swap('ragdoll', 'orange', { hiss: 78, slap: 103, seated: 199 });
  // 正呼噜着换猫：停
  await T.sleep(2500); await reset(); await petFor(4500); const a1 = await st(); const pr = api.switchCat('ragdoll'); await T.sleep(700); const a2 = await st();
  ok('正呼噜着换猫：马上停', a1.live.includes('purr') && !a2.live.includes('purr'), [a1.live, a2.live]);
  // 跳过过场：哈气跟着收
  await T.until(async () => (await T.run('CatShell.clip.state().frame')) >= 82, 12000, '过场放到哈气'); const b1 = (await st()).live; await T.run('CatShell.clip.skip()'); await T.sleep(500); const b2 = (await st()).live; await pr; await T.sleep(1500);
  ok('跳过过场：哈气收掉、不叫', b1.includes('hissBoth') && !b2.length && (await starts()).length <= 2, [b1, b2]);
  await T.run('__desk.clip(false)'); await api.switchCat('orange'); await T.run('__desk.clip(true)'); away(); await T.sleep(1500); await T.run("CatShell.frames().forEach((f) => { f.contentWindow.__deskCat.fixLost = false; })");
  // 叠放
  await reset(); await T.run("TCSound.play('hiss', 'orange')"); await T.sleep(300); await T.run("TCSound.play('hiss', 'orange')"); await T.sleep(300);
  ok('哈气没放完又来：不叠', (await starts()).length === 1);
  await T.sleep(1200);
  // 音量、菜单、存设置
  const item = async (label, sub) => { let x = (await api.buildMenu()).items.find((i) => i.label === label); if (sub) x = x.submenu.items.find((i) => i.label === sub); return x; };
  R.volume = {};
  for (const [k, name, g] of [['s', '小', 0.45], ['l', '大', 1], ['m', '中', 0.75]]) { await T.sleep(1300); await reset(); (await item('音量', name)).click(); await T.sleep(700); const s = (await fake()).taps, n = (await starts()).length; R.volume[name] = s.map((x) => [x.dur, x.master]); ok('音量' + name + '：菜单点一下哒哒两下，大小对', s.length === 2 && !n && s[0].master === g && s[0].dur !== s[1].dur && (await item('音量', name)).checked, R.volume[name]); api.settings.flush(); ok('音量' + name + ' 存下来了', JSON.parse(fs.readFileSync(api.settings.file)).volume === k); }
  ok('菜单：声音打着勾', (await item('声音')).checked === true);
  // 被藏起来、锁屏
  for (const [name, on, off] of [['藏起来', () => { api.S.hidden = true; api.syncAwake(); }, () => { api.S.hidden = false; api.syncAwake(); }], ['锁屏', () => api.rest(true), () => api.rest(false)]]) {
    await T.sleep(1500); await reset(); await petFor(4500); const a = await st(); on(); await T.sleep(300); const b = await st(); await T.run("TCSound.play('hiss', 'orange')"); await T.sleep(400); const c = await st(), n = (await starts()).length; away(); off(); await T.sleep(900);
    ok(name + '：呼噜马上停、喇叭关、期间不出声', a.live.includes('purr') && !b.live.length && !b.speaker && !b.timer && !c.live.length && n === 1, [a.live, b.live, b.speaker, b.timer, n]); await gone();
  }
  // 窗口被别的窗口整个盖住（系统可能不说）：猫页不画了，呼噜也得停
  { await T.sleep(1500); await reset(); await petFor(4500); const a = await st(); const { BrowserWindow } = require('electron'); const b = win.getBounds(), cov = new BrowserWindow({ x: b.x - 40, y: b.y - 40, width: b.width + 80, height: b.height + 80, frame: false, show: false, focusable: false, skipTaskbar: true, backgroundColor: '#888888', enableLargerThanScreen: true, hasShadow: false }); cov.setAlwaysOnTop(true, 'screen-saver'); cov.showInactive(); away(); await T.sleep(3000); const c = await st(); cov.destroy(); await T.sleep(1500); ok('被整个盖住：呼噜停', a.live.includes('purr') && !c.live.length && !c.speaker, [a.live, c.live, c.speaker]); await gone(); }
  // 循环的没人管了：自己停
  { await T.sleep(1000); await T.run("(() => { let n = 0; const k = setInterval(() => { TCSound.loop('purr', 'orange'); if (++n > 10) clearInterval(k); }, 50); })()"); await T.sleep(700); const a = await st(); await T.sleep(3200); const b = await st(); await T.sleep(3000); const c = await st(); ok('没人接着要呼噜：自己停、喇叭关', a.live.includes('purr') && !b.live.length && !c.speaker && !c.timer, [a.live, b.live, c.speaker]); }
  // 藏着、被盖住不响；表里删掉一项：不报错、只是不出声
  { await T.sleep(1200); await reset(); api.S.hidden = true; api.syncAwake(); for (let i = 0; i < 8; i++) { key(i % 2 ? 'KeyF' : 'KeyJ'); await T.sleep(120); } const a = await st(), n = (await fake()).taps.length; api.S.hidden = false; api.syncAwake(); await T.sleep(800); ok('藏起来时打字不响', !n && !(await fake()).taps.length && !a.speaker, [n, a.speaker]); }
  { const e0 = T.logs.length; await T.run('window.__cues = TCSound.debug.map.cues, TCSound.debug.map.cues = {}, 1'); await T.sleep(2800); await reset(); const o0 = (await fake()).open;
    for (let i = 0; i < 8; i++) { key(i % 2 ? 'KeyF' : 'KeyJ'); await T.sleep(150); } await T.sleep(1500); await hiss(); await T.sleep(500); await gone(); await petFor(4000); away(); await gone(); (await item('音量', '中')).click(); await T.sleep(600); await api.switchCat('ragdoll'); await T.sleep(800); await api.switchCat('orange'); await T.sleep(800);
    const f = await fake(), errs = T.logs.slice(e0); ok('表里全删光：一声不响、不报错、喇叭都不开', !f.starts.length && !f.taps.length && f.open === o0 && !errs.length, [f.starts.length, f.taps.length, f.open - o0, errs]);
    await T.run('TCSound.debug.map.cues = window.__cues, 1'); await T.run("CatShell.frames().forEach((f) => { f.contentWindow.__deskCat.fixLost = false; })");
    for (const del of ['purr', 'tap']) { await T.run(`TCSound.debug.map.cues = Object.fromEntries(Object.entries(__cues).filter(([k]) => k !== '${del}')), 1`); await T.sleep(800); await reset(); for (let i = 0; i < 6; i++) { key(i % 2 ? 'KeyF' : 'KeyJ'); await T.sleep(200); } await T.sleep(1500); const nt = (await fake()).taps.length; await petFor(4000); const np = (await starts()).length; away(); await gone(); ok('只删 ' + del + '：只少这一样', del === 'purr' ? nt > 0 && !np : !nt && np === 1, [nt, np]); }
    await T.run('TCSound.debug.map.cues = window.__cues, 1'); }
  // 关：一样都不建
  (await item('声音')).click(); await T.sleep(400); ok('菜单关掉', api.settings.get('sound') === false && (await st()).on === false && (await item('声音')).checked === false && (await item('音量')).submenu.items.every((x) => !x.enabled));
  const f0 = await fake(), t0 = (await st()).stats; await reset();
  await hiss(); await T.sleep(500); await gone(); await petFor(4500); away(); await gone(); await T.sleep(500); for (let i = 0; i < 12; i++) { key(i % 2 ? 'KeyF' : 'KeyJ'); await T.sleep(150); } await T.sleep(1500); const pp = await lift(); await T.sleep(1200); await drop(pp); await api.switchCat('ragdoll'); await T.sleep(500);
  const f1 = await fake(), s1 = await st(); ok('关着：哈气、摸头、打字、拎、换猫都不出声，什么都没建没读', f1.open === f0.open && !f1.starts.length && !f1.taps.length && JSON.stringify(s1.stats) === JSON.stringify(t0) && !s1.files.length && !s1.speaker && !s1.timer, [f1.open - f0.open, f1.starts.length, s1.files]);
  ok('关着也真的演了', (await T.run('CatShell.current')) === 'ragdoll');
  api.settings.flush(); ok('关 存下来了', JSON.parse(fs.readFileSync(api.settings.file)).sound === false); { const { Settings } = require(require('node:path').join(process.env.TC_SRC || require('node:path').join(__dirname, '../src'), 'settings')); const s = new Settings(require('node:path').dirname(api.settings.file)); ok('重开还在', s.get('sound') === false && s.get('volume') === 'm'); }
  // 重新载页面也还是关的
  win.webContents.reload(); await T.sleep(400); await T.until(async () => (await T.st().catch(() => ({}))).ready, 20000, '重新载好'); await T.sleep(500); ok('关着重新载页面：还是关的', (await T.run('TCSound.on')) === false);
  await T.run('CatShell.frame().contentWindow.__tc.keyDown("KeyF")'); (await item('声音')).click(); await T.sleep(400); ok('再打开', (await T.run('TCSound.on')) === true);
  R.最后 = await st(); R.日志 = await slog(); R.不对 = bad;
  if (bad.length) throw new Error('不对的：' + bad.join('；'));
};
