'use strict';
// 声音的占用（真喇叭，音量压到几乎听不见）：待机 / 摸头不出声 / 摸头呼噜 / 停了以后待机。TC_SOUND=1 才有声音；老代码也能跑（没有声音那几段照样量）
const { execFileSync } = require('node:child_process'); const path = require('node:path');
module.exports = async (T) => {
  const R = T.results, { mouse, app, api } = T, win = api.S.win, wc = win.webContents, N = +(process.env.TC_N || 2), SEC = 8;
  const has = await T.run('!!window.TCSound && TCSound.on');
  await T.run("CatShell.frame().style.pointerEvents='none'"); mouse.x = 300; mouse.y = 700;
  const ru = (pids) => JSON.parse(execFileSync('/usr/bin/python3', [path.join(__dirname, 'rusage.py'), ...pids.map(String)], { encoding: 'utf8' }));
  const fp = (pid) => { try { const m = /Footprint: ([\d.]+) (\w+)/.exec(execFileSync('/usr/bin/footprint', ['-p', String(pid)], { encoding: 'utf8' })); return m ? +m[1] / (m[2] === 'KB' ? 1024 : m[2] === 'GB' ? 1 / 1024 : 1) : 0; } catch (e) { return 0; } };
  async function bucket(tag) {
    const ms = app.getAppMetrics().map((m) => [m.serviceName ? m.type + ':' + m.serviceName.split('.')[0] : m.type, m.pid]), a = ru(ms.map((p) => p[1])), t0 = Date.now(); await T.sleep(SEC * 1000); const dt = (Date.now() - t0) / 1000, b = ru(ms.map((p) => p[1])); const by = {}; let cpu = 0, ins = 0, mem = 0, wk = 0;
    for (const [t, p] of ms) { if (!a[p] || !b[p]) continue; const c = (b[p].cpu - a[p].cpu) / dt * 100, m = fp(p); by[t] = [+c.toFixed(2), Math.round(m)]; cpu += c; ins += b[p].ins - a[p].ins; wk += b[p].wk - a[p].wk; mem += m; }
    const s = has ? await T.run('TCSound.state()') : null;
    R[tag] = { cpu: +cpu.toFixed(2), gips: +(ins / dt).toFixed(3), 每秒醒: Math.round(wk / dt), mem: Math.round(mem), by, 喇叭: s && s.speaker, 在响: s && s.live }; T.say(tag, JSON.stringify(R[tag])); T.save();
  }
  if (has) await T.run(`TCSound.debug.AC = class extends AudioContext { get destination() { if (!this.q) { this.q = super.createGain(); this.q.gain.value = 0.001; this.q.connect(super.destination); } return this.q; } }; 1`);
  await T.sleep(+(process.env.TC_SETTLE || 30000));
  for (let i = 1; i <= N; i++) await bucket('待机' + i);
  if (has && process.env.TC_PET === '1') {
    // 从叫它响到真的开始响：冷的（什么都没读）、喇叭关过的、喇叭开着的
    R.快慢 = await T.run(`(async () => { const out = [], z = (ms) => new Promise((r) => setTimeout(r, ms)); for (const [k, wait] of [['第一次', 0], ['喇叭关了以后', 4500], ['喇叭还开着', 1500], ['喇叭关了以后2', 4500]]) { await z(wait); const t = performance.now(); TCSound.play('meow', 'orange'); await z(700); const l = window.testSoundNotes.filter((x) => x.t >= Math.round(t)); out.push([k, l.map((x) => x.what + '+' + (x.t - Math.round(t)) + (x.why ? x.why : '')).join(' ')]); } const c = new AudioContext(); await c.resume(); await z(400); out.push(['声卡延迟秒', +c.baseLatency.toFixed(3), +c.outputLatency.toFixed(3), c.sampleRate]); await c.close();
      const on = {}; for (const f of ['hiss-orange.m4a', 'hiss-ragdoll.m4a', 'hiss-both.m4a', 'meow-orange.m4a', 'meow-ragdoll.m4a', 'purr-orange.wav', 'purr-ragdoll.wav']) { const b = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch('assets-sound/' + f)).arrayBuffer()), x = b.getChannelData(0), h = Math.round(b.sampleRate * 0.005), r = []; for (let i = 0; i + h <= x.length; i += h) { let s = 0; for (let j = 0; j < h; j++) s += x[i + j] ** 2; r.push(Math.sqrt(s / h)); } const p = Math.max(...r), q = (d) => r.findIndex((v) => v > p * 10 ** (d / 20)) * 5; on[f] = [Math.round(b.duration * 1000), q(-30), q(-20), q(-10), b.numberOfChannels]; } out.push(on); return out; })()`); T.say('快慢', JSON.stringify(R.快慢)); T.save();
    await T.run("CatShell.frame().style.pointerEvents=''; CatShell.frame().contentWindow.__deskCat.fixLost = false");
    const h = await T.run('(() => { const g = CatShell.frame().contentWindow.TC.geom(); return [g.head.cx, g.head.cy, g.baseRect.left, g.baseRect.top, g.baseRect.width, g.baseRect.height]; })()');
    let on = true, i = 0; (async () => { while (on) { const b = win.getBounds(), x = Math.round(h[2] + (h[0] + 0.1 * Math.sin(i++ * 0.6)) * h[4]), y = Math.round(h[3] + (h[1] + 0.02) * h[5]); mouse.x = b.x + x; mouse.y = b.y + y; wc.sendInputEvent({ type: 'mouseMove', x, y }); await T.sleep(22); } })();
    for (let k = 1; k <= 2; k++) { await T.run('TCSound.set({ on: false })'); await T.sleep(6000); await bucket('摸头不出声' + k); await T.run('TCSound.set({ on: true })'); await T.sleep(6000); await bucket('摸头呼噜' + k); }
    on = false; mouse.x = 300; mouse.y = 700; wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); await T.run("CatShell.frame().style.pointerEvents='none'"); await T.sleep(30000);
    for (let k = 1; k <= 2; k++) await bucket('停了半分钟后待机' + k);
  }
};
