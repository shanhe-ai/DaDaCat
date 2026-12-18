'use strict';
// 资源占用测试。每项量三遍取中间值，按进程拆。环境变量：
//   TC_SIZES=p,m,l（默认 p,m）  TC_REPS=3  TC_SEC=8  TC_WHAT=idle,type,floor（默认 idle,type）
//   floor = 把页面的猫收掉（dispose，什么都不画）再量，就是"外壳空开着"的底
const { execFileSync } = require('node:child_process');
module.exports = async (T) => {
  const R = T.results, { api, mouse, app } = T, E = process.env;
  const REPS = +(E.TC_REPS || 3), SEC = +(E.TC_SEC || 8), WHAT = (E.TC_WHAT || 'idle,type').split(',');
  const CW = 'CatShell.frame().contentWindow';
  const fp = (pid) => { try { const m = /Footprint: ([\d.]+) (\w+)/.exec(execFileSync('/usr/bin/footprint', ['-p', String(pid)], { encoding: 'utf8' })); return m ? +m[1] / (m[2] === 'KB' ? 1024 : m[2] === 'GB' ? 1 / 1024 : 1) : 0; } catch (e) { return 0; } };
  const cpuSec = (pid) => { try { return execFileSync('ps', ['-o', 'time=', '-p', String(pid)], { encoding: 'utf8' }).trim().split(':').map(Number).reduce((a, v) => a * 60 + v, 0); } catch (e) { return 0; } };
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
  const page = () => T.run(`(()=>{const w=${CW};let c=null,f=0,p=null,m=0;try{c=w.__tc.cache();p=w.__tc.perf();m=w.__tc.misses()}catch(e){};try{f=w.__deskCat.fps().frames}catch(e){};return {dec:c?c.decodes:0,raf:f,draws:p?p.n:0,renderAvg:p?p.avg:0,c,m,st:(()=>{try{return w.TC.state().mode}catch(e){return null}})()}})()`);
  async function once(during) {
    const pids = app.getAppMetrics().map((m) => [m.type, m.pid]), a = {}; for (const [, p] of pids) a[p] = cpuSec(p);
    const p0 = await page(), t0 = Date.now();
    if (during) await during(t0 + SEC * 1000); else await T.sleep(SEC * 1000);
    const cpu = {}; let tot = 0; const dt = (Date.now() - t0) / 1000;
    for (const [t, p] of pids) { const c = (cpuSec(p) - a[p]) / dt * 100; cpu[t] = +((cpu[t] || 0) + c).toFixed(1); tot += c; }
    const p1 = await page();
    const mem = {}; let mt = 0; for (const [t, p] of pids) { const m = fp(p); mem[t] = Math.round((mem[t] || 0) + m); mt += m; }
    return { cpuTotal: +tot.toFixed(1), cpu, mem, memTotal: Math.round(mt), decPerS: +((p1.dec - p0.dec) / dt).toFixed(1), rafPerS: +((p1.raf - p0.raf) / dt).toFixed(1), drawsPerS: +((p1.draws - p0.draws) / dt).toFixed(1),
      renderMs: +p1.renderAvg.toFixed(3), misses: p1.m - p0.m, mode: p1.st, cacheMB: p1.c && p1.c.MB, pinnedMB: p1.c && p1.c.pinnedMB, rawMB: p1.c && p1.c.rawMB, readsPerS: p1.c && p1.c.reads !== undefined ? +((p1.c.reads - p0.c.reads) / dt).toFixed(1) : null, decodeMs: p1.c && p1.c.decodeMs, render: p1.c && p1.c.render, byGroup: p1.c && p1.c.byGroup };
  }
  async function measure(tag, during) {
    const runs = [];
    for (let i = 0; i < REPS; i++) { await T.run(`try{${CW}.__tc.resetStats()}catch(e){}`); runs.push(await once(during)); }
    const tots = runs.map((r) => r.cpuTotal), mid = runs.find((r) => r.cpuTotal === med(tots));
    R[tag] = { cpuTotal: med(tots), cpuRange: [Math.min(...tots), Math.max(...tots)], memTotal: med(runs.map((r) => r.memTotal)), misses: runs.map((r) => r.misses), mid, runs };
    T.say(tag, JSON.stringify({ cpu: R[tag].cpuTotal, range: R[tag].cpuRange, by: mid.cpu, mem: R[tag].memTotal, memBy: mid.mem, dec: mid.decPerS, raf: mid.rafPerS, draws: mid.drawsPerS, renderMs: mid.renderMs, miss: R[tag].misses, cacheMB: mid.cacheMB, dms: mid.decodeMs, raw: mid.rawMB, reads: mid.readsPerS, mode: mid.mode }));
    T.save();
  }
  mouse.x = 300; mouse.y = 700;
  await T.run("CatShell.frame().style.pointerEvents='none'"); // 挡掉用户的真鼠标（程序合成的鼠标照样收得到）
  // TC_DPR=1：macOS 不认 force-device-scale-factor，改成让猫页以为自己在 1 倍屏上（画布、解码都按 1 倍；窗口本身还是 2 倍合成，所以显卡进程那份偏高）
  if (E.TC_DPR) { const set = `(()=>{const w=${CW};Object.defineProperty(w,'devicePixelRatio',{get:()=>${+E.TC_DPR},configurable:true});w.dispatchEvent(new w.Event('resize'))})()`; await T.run(set); }
  const codes = [0x1e, 0x21, 0x24, 0x17, 0x32, 0x10];
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const typing = (gap) => async (end) => { while (Date.now() < end) { const n = codes[Math.floor(rnd() * 6)]; T.lib.emit('keydown', { keycode: n }); await T.sleep(70); T.lib.emit('keyup', { keycode: n }); await T.sleep(gap - 70); } };
  R.cat = await T.run('CatShell.current');
  for (const k of (E.TC_SIZES || 'p,m').split(',')) {
    await api.setSize(k); await T.sleep(+(E.TC_SETTLE || 9000));
    if (WHAT.includes('idle')) await measure(k + '-待机');
    if (WHAT.includes('type')) { seed = 12345; await measure(k + '-打字', typing(160)); await T.sleep(6000); }
    if (WHAT.includes('slow')) { seed = 12345; await measure(k + '-慢打', typing(700)); await T.sleep(6000); }
    if (WHAT.includes('mouse')) { let n = 0; await measure(k + '-满屏动鼠标', async (end) => { while (Date.now() < end) { n += 0.12; mouse.x = 900 + 700 * Math.cos(n); mouse.y = 600 + 400 * Math.sin(n * 0.7); await T.sleep(33); } }); mouse.x = 300; mouse.y = 700; await T.sleep(9000); }
    if (WHAT.includes('hover')) { const b = api.S.win.getBounds(), o = api.L.of(k); await measure(k + '-鼠标划过猫', async (end) => { while (Date.now() < end) { for (const f of [0.3, 0.4, 0.5, 0.6, 0.7]) { mouse.x = Math.round(b.x + o.left + o.catW * f); mouse.y = Math.round(b.y + o.top + o.catH * 0.45); await T.sleep(60); } mouse.x = 300; mouse.y = 700; await T.sleep(700); } }); await T.sleep(9000); await measure(k + '-划过以后待机'); }
    if (WHAT.includes('after')) { await T.sleep(4000); await measure(k + '-打完回待机'); }
  }
  if (WHAT.includes('floor')) {
    await T.run(`${CW}.__tc.pause()`); await T.sleep(3000); await measure('空转-循环在但不画');
    await T.run(`${CW}.__tc.dispose()`); await T.sleep(3000); await measure('空壳-猫收掉');
  }
  if (E.TC_VMMAP) { for (const m of app.getAppMetrics()) { try { require('node:fs').writeFileSync(require('node:path').join(T.out, 'footprint-' + m.type + '.txt'), execFileSync('/usr/bin/footprint', ['-p', String(m.pid)], { encoding: 'utf8' })); } catch (e) { /* 无所谓 */ } } }
};
