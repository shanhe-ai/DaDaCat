'use strict';
// 待机占用：桌宠档、中档，各量"外壳不限帧"（= 页面现状）和"外壳限帧"；再量打字中、鼠标在屏幕上动的时候
const { execFileSync } = require('node:child_process');
module.exports = async (T) => {
  const R = T.results, { api, mouse, app } = T;
  const fp = (pid) => { try { const m = /Footprint: ([\d.]+) (\w+)/.exec(execFileSync('/usr/bin/footprint', ['-p', String(pid)], { encoding: 'utf8' })); return m ? +(+m[1] / (m[2] === 'KB' ? 1024 : m[2] === 'GB' ? 1 / 1024 : 1)).toFixed(0) : null; } catch (e) { return null; } };
  const cpuSec = (pid) => { try { const s = execFileSync('ps', ['-o', 'time=', '-p', String(pid)], { encoding: 'utf8' }).trim(); const p = s.split(':').map(Number); return p.reduce((a, v) => a * 60 + v, 0); } catch (e) { return null; } };
  const ws = +execFileSync('pgrep', ['-x', 'WindowServer'], { encoding: 'utf8' }).trim().split('\n')[0];
  async function measure(tag, sec, during) {
    const pids = app.getAppMetrics().map((m) => [m.type, m.pid]); const a = {}; for (const [t, p] of pids) a[p] = cpuSec(p); const w0 = cpuSec(ws);
    const f0 = await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames'); const t0 = Date.now();
    if (during) await during(t0 + sec * 1000); else await T.sleep(sec * 1000);
    const dt = (Date.now() - t0) / 1000, f1 = await T.run('CatShell.frame().contentWindow.__deskCat.fps().frames');
    const r = { sec: +dt.toFixed(1), cpu: {}, mem: {}, fps: +((f1 - f0) / dt).toFixed(1), mode: await T.run('CatShell.frame().contentWindow.TC.state().mode') }; let tot = 0, mem = 0;
    for (const [t, p] of pids) { const c = (cpuSec(p) - a[p]) / dt * 100; const m = fp(p); r.cpu[t] = +((r.cpu[t] || 0) + c).toFixed(1); r.mem[t] = (r.mem[t] || 0) + (m || 0); tot += c; mem += m || 0; }
    r.cpuTotal = +tot.toFixed(1); r.memTotalMB = mem; r.windowServer = +((cpuSec(ws) - w0) / dt * 100).toFixed(1);
    R[tag] = r; T.say(tag, JSON.stringify(r));
  }
  mouse.x = 300; mouse.y = 700;
  const win = api.S.win, hidden0 = async () => { const w0 = cpuSec(ws); win.hide(); await T.sleep(10000); const w = (cpuSec(ws) - w0) / 10 * 100; win.showInactive(); return +w.toFixed(1); };
  let real = 0, lp = null; setInterval(() => { const p = T.screen.getCursorScreenPoint(); if (lp && (lp.x !== p.x || lp.y !== p.y)) real++; lp = p; }, 50).unref();
  const codes = [0x1e, 0x21, 0x24, 0x17, 0x32, 0x10];
  for (const k of (process.env.TC_SIZES || 'p,m,l').split(',')) {
    await api.setSize(k); await T.sleep(9000); const r0 = real; await measure(k + '-待机', 12);
    await T.run('CatShell.frame().contentWindow.__tc.resetStats()');
    await measure(k + '-打字', 10, async (end) => { while (Date.now() < end) { const n = codes[Math.floor(Math.random() * 6)]; T.lib.emit('keydown', { keycode: n }); await T.sleep(70); T.lib.emit('keyup', { keycode: n }); await T.sleep(90); } });
    R[k + '-step毫秒'] = await T.run('CatShell.frame().contentWindow.__tc.perf()'); R[k + '-缺帧'] = await T.run('CatShell.frame().contentWindow.__tc.misses()'); R[k + '-真鼠标动了'] = real - r0;
    T.say(k, JSON.stringify(R[k + '-step毫秒']), R[k + '-缺帧'], R[k + '-真鼠标动了']);
  }
};
