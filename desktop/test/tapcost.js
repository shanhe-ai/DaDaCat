'use strict';
// 打字声的占用：真开喇叭设备、总音量 0（听不见）。要带 TC_SOUND=1 TC_REALDEV=1。
// 1. 读喇叭延迟；2. 待机 / 喇叭空开着 / 每 4 秒开关一次（定多久关喇叭用）；3. 打字每秒 5 下，开声音和关声音轮流量
const { execFileSync } = require('node:child_process'); const path = require('node:path');
module.exports = async (T) => {
  const R = T.results, { mouse, app } = T, SEC = +(process.env.TC_SEC || 32), N = +(process.env.TC_N || 3), WHAT = process.env.TC_WHAT || 'open,type';
  await T.run("CatShell.frame().style.pointerEvents='none'"); mouse.x = 300; mouse.y = 700;
  await T.run(`TCSound.debug.AC = class extends AudioContext { get destination() { if (!this.q) { this.q = super.createGain(); this.q.gain.value = 0; this.q.connect(super.destination); } return this.q; } }; 1`);
  const ru = (pids) => JSON.parse(execFileSync('/usr/bin/python3', [path.join(__dirname, 'rusage.py'), ...pids.map(String)], { encoding: 'utf8' }));
  await T.run("(() => { window.testKeyCount = 0; CatShell.frame().contentWindow.TC.on('key', () => window.testKeyCount++); })()");
  async function bucket(tag, sec) {
    const ms = app.getAppMetrics().map((m) => [m.serviceName ? m.type + ':' + m.serviceName.split('.')[0] : m.type, m.pid]), a = ru(ms.map((p) => p[1])), t0 = Date.now(), s0 = await T.run('TCSound.state().stats'), l0 = await T.run('window.testKeyCount');
    await T.sleep((sec || SEC) * 1000); const dt = (Date.now() - t0) / 1000, b = ru(ms.map((p) => p[1])); const by = {}; let cpu = 0, ins = 0;
    for (const [t, p] of ms) { if (!a[p] || !b[p]) continue; const c = (b[p].cpu - a[p].cpu) / dt * 100; by[t] = +((by[t] || 0) + c).toFixed(2); cpu += c; ins += b[p].ins - a[p].ins; }
    const s = await T.run('TCSound.state()'); R[tag] = { cpu: +cpu.toFixed(2), gips: +(ins / dt).toFixed(3), by, 喇叭: s.speaker, 延迟: s.latency, 响了: s.stats.taps - s0.taps, 丢: s.stats.tapDrops - s0.tapDrops, 开过: s.stats.opened - s0.opened, 键: (await T.run('window.testKeyCount')) - l0 };
    T.say(tag, JSON.stringify(R[tag])); T.save();
  }
  await T.sleep(+(process.env.TC_SETTLE || 20000));
  if (WHAT.includes('idle')) for (let k = 1; k <= N; k++) await bucket('待机' + k, 20);
  if (WHAT.includes('open')) for (let k = 1; k <= 2; k++) {
    await T.run('TCSound.set({ on: true })'); await T.sleep(4000); await bucket('待机' + k, 20);
    let on = true; const go = async (gap) => { while (on) { await T.run("TCSound.tapReady('orange')"); await T.sleep(gap); } };
    let p = go(1500); await T.sleep(1000); await bucket('喇叭空开着' + k, 20); on = false; await p; await T.sleep(5000);
    on = true; p = go(4000); await bucket('每4秒开关一次' + k, 20); on = false; await p; await T.sleep(5000);
  }
  if (WHAT.includes('type')) {
    const codes = [0x1e, 0x21, 0x24, 0x17, 0x32, 0x10]; let on = true, seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const p = (async () => { let next = Date.now(); while (on) { const c = codes[Math.floor(rnd() * 6)]; T.lib.emit('keydown', { keycode: c }); await T.sleep(70); T.lib.emit('keyup', { keycode: c }); next += 200; await T.sleep(Math.max(0, next - Date.now())); await T.run('(CatShell.frame().contentWindow.__interact.tired.work = 0, 1)').catch(() => 0); } })();
    for (let k = 1; k <= N; k++) for (const v of k % 2 ? [false, true] : [true, false]) { await T.run(`TCSound.set({ on: ${v} })`); await T.sleep(4000); await bucket('打字' + (v ? '开声音' : '关声音') + k); }
    on = false; await p; await T.sleep(12000); for (let k = 1; k <= 2; k++) await bucket('打完以后待机' + k, 20);
  }
  // 打字声的排程记录：每一下排的时候离落键还有几毫秒、喇叭延迟多少、实际延后多少
  R.排程 = (await T.run('window.testSoundNotes')).filter((x) => /tap/.test(x.what)).slice(-60); R.最后 = await T.run('TCSound.state()');
};
