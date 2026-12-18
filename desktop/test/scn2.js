'use strict';
// 第二轮：待机 / 鼠标远远地动（头跟着转）/ 歇 30 秒再动 / 打字。每段报：处理器 %、快核占比、每秒指令数（十亿）、耗电（瓦）、内存、每秒画几次解几张
const { execFileSync } = require('node:child_process'); const path = require('node:path');
module.exports = async (T) => {
  const R = T.results, { mouse, app } = T, E = process.env, CW = 'CatShell.frame().contentWindow', WHAT = (E.TC_WHAT || 'idle,mouse,again,type').split(',');
  await T.run("CatShell.frame().style.pointerEvents='none'");
  const ru = (pids) => JSON.parse(execFileSync('/usr/bin/python3', [path.join(__dirname, 'rusage.py'), ...pids.map(String)], { encoding: 'utf8' }));
  const fp = (pid) => { try { const m = /Footprint: ([\d.]+) (\w+)/.exec(execFileSync('/usr/bin/footprint', ['-p', String(pid)], { encoding: 'utf8' })); return m ? +m[1] / (m[2] === 'KB' ? 1024 : m[2] === 'GB' ? 1 / 1024 : 1) : 0; } catch (e) { return 0; } };
  const probe = () => T.run(`(()=>{const w=${CW},o={};try{o.mode=w.TC.state().mode;o.arm=w.TC.state().arm}catch(e){};try{o.frames=w.__deskCat.fps().frames}catch(e){};try{const c=w.__tc.cache();o.dec=c.decodes;o.MB=c.MB;o.raw=c.rawMB;o.warm=c.warmDone;o.by=c.byGroup}catch(e){};try{o.draws=w.__tc.perf().n;o.miss=w.__tc.misses()}catch(e){};return o})()`);
  async function bucket(tag, sec) {
    await T.run(`${CW}.__tc.resetStats()`);
    const pids = app.getAppMetrics().map((m) => [m.type, m.pid]), a = ru(pids.map((p) => p[1])), p0 = await probe(), t0 = Date.now();
    await T.sleep(sec * 1000);
    const dt = (Date.now() - t0) / 1000, b = ru(pids.map((p) => p[1])), p1 = await probe(); const by = {}; let cpu = 0, pc = 0, ins = 0, cyc = 0, J = 0, wk = 0, mem = 0;
    for (const [t, p] of pids) { if (!a[p] || !b[p]) continue; const c = (b[p].cpu - a[p].cpu) / dt * 100; by[t] = +((by[t] || 0) + c).toFixed(1); cpu += c; pc += (b[p].pcpu - a[p].pcpu) / dt * 100; ins += b[p].ins - a[p].ins; cyc += b[p].cyc - a[p].cyc; J += b[p].J - a[p].J; wk += b[p].wk - a[p].wk; mem += fp(p); }
    R[tag] = { cpu: +cpu.toFixed(1), by, pShare: +(pc / cpu).toFixed(2), gips: +(ins / dt).toFixed(3), ghz: +(cyc / (cpu / 100 * dt)).toFixed(2), W: +(J / dt).toFixed(3), wakeups: Math.round(wk / dt), mem: Math.round(mem), mode: p1.mode, arm: p1.arm, fps: +((p1.frames - p0.frames) / dt).toFixed(1), draws: +((p1.draws - p0.draws) / dt).toFixed(1), dec: +((p1.dec - p0.dec) / dt).toFixed(1), miss: p1.miss, cacheMB: p1.MB, raw: p1.raw, warm: p1.warm, by2: p1.by };
    const { by2, ...s } = R[tag]; T.say(tag, JSON.stringify(s)); T.save();
  }
  let moving = false, n = 0;
  (async () => { for (;;) { if (moving) { n += 0.05; mouse.x = 700 + 500 * Math.cos(n); mouse.y = 500 + 300 * Math.sin(n * 0.7); } await T.sleep(16); } })();
  if (E.TC_FAR) await T.run(`${CW}.__deskCat.farFps=${+E.TC_FAR}`);
  mouse.x = 300; mouse.y = 700; if (E.TC_SIZES) await T.api.setSize(E.TC_SIZES);
  await T.sleep(+(E.TC_SETTLE || 25000));
  if (WHAT.includes('start')) for (let i = 1; i <= 5; i++) await bucket('刚起来第' + i + '个8秒', 8);
  if (WHAT.includes('idle')) for (let i = 1; i <= 2; i++) await bucket('待机' + i, 8);
  if (WHAT.includes('mouse')) { moving = true; for (let i = 1; i <= 5; i++) await bucket('动' + i, 5); moving = false; }
  if (WHAT.includes('again')) { await T.sleep(20000); await bucket('停20秒后待机', 10); moving = true; for (let i = 1; i <= 3; i++) await bucket('再动' + i, 5); moving = false; await T.sleep(12000); }
  if (WHAT.includes('type')) { const codes = [0x1e, 0x21, 0x24, 0x17, 0x32, 0x10]; let on = true, seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; (async () => { while (on) { const c = codes[Math.floor(rnd() * 6)]; T.lib.emit('keydown', { keycode: c }); await T.sleep(70); T.lib.emit('keyup', { keycode: c }); await T.sleep(90); } })(); for (let i = 1; i <= 3; i++) await bucket('打字' + i, 8); on = false; }
};
