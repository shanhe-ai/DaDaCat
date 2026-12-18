'use strict';
// 正式的"量窗口"小工具：只看位置，不点任何东西。小板一关有没有剩下进程；主程序被强杀它退不退。系统设置开着没开着都能跑
const { execFileSync, spawn } = require('node:child_process'); const winpos = require('../src/winpos');
module.exports = async (T) => {
  const R = T.results, g = T.api.guide, G = g.G, sh = (c) => execFileSync('/bin/sh', ['-c', c], { encoding: 'utf8' }).trim();
  const mine = () => sh(`pgrep -P ${process.pid} -x mac-winpos || true`).split('\n').filter(Boolean), gone = async (p) => T.until(() => { try { process.kill(+p, 0); return false; } catch (e) { return true; } }, 2000, '退');
  R.小板没开时有几个 = mine().length; const got = [];
  g.open('wait'); await T.sleep(2500); const p = mine(); R.开着时有几个 = p.length; R.系统设置在 = G.at; R.小板在 = G.win.getBounds(); R.露面了 = G.win.isVisible();
  const ru = () => JSON.parse(execFileSync('/usr/bin/python3', [require('node:path').join(__dirname, 'rusage.py'), p[0]], { encoding: 'utf8' }))[p[0]], a = ru(); await T.sleep(10000); const b = ru(); R.开着时占 = +((b.cpu - a.cpu) * 10).toFixed(2) + '%'; R.内存 = sh(`/usr/bin/footprint -p ${p[0]} | grep -m1 -o 'Footprint: [0-9.]* [KM]B'`);
  g.close(); R.关了多久退 = await gone(p[0]); R.关了以后有几个 = mine().length;
  const stop = winpos.watch((v) => got.push(v)); await T.sleep(600); stop(); R.看到的 = got; await T.sleep(300); R.又关了有几个 = mine().length;
  const bad = []; winpos.watch((v) => bad.push(v), '/没有这个文件'); await T.sleep(300); R.小工具不见了 = bad;
  // 主程序被强杀
  const c = spawn(process.execPath, ['-e', `const w=require(${JSON.stringify(require.resolve('../src/winpos'))});w.watch(()=>{});setTimeout(()=>{},60000)`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' }); await T.sleep(900); const k = sh(`pgrep -P ${c.pid} -x mac-winpos || true`); process.kill(c.pid, 'SIGKILL'); R.主程序被强杀_多久退 = k ? await gone(k) : '没起来';
  const P = winpos.parse; R.读得对 = JSON.stringify(P('w -903 244 723 631 0')) === '{"x":-903,"y":244,"width":723,"height":631,"over":0}' && P('h') === 'hidden' && P('n') === 'none' && P('w 1 2 3') === null && P('乱') === null;
  // 摆哪：屏幕各处、左边的屏幕、半截在屏幕外、窗口很小（macOS 12 的样子）
  const S = { width: 404, height: 124 }, wa = { x: 0, y: 30, width: 2560, height: 1300 }, L = { x: -1920, y: 0, width: 1920, height: 1080 }, inWa = (q, w) => q.x >= w.x && q.y >= w.y && q.x + S.width <= w.x + w.width && q.y + S.height <= w.y + w.height;
  R.摆哪 = [['中间', { x: 900, y: 300, width: 723, height: 631, over: 0 }, wa], ['左屏', { x: -903, y: 244, width: 723, height: 631, over: 0 }, L], ['底下半截在外', { x: 900, y: 1000, width: 723, height: 631, over: 0 }, wa], ['右半截在外', { x: 2300, y: 300, width: 723, height: 631, over: 0 }, wa], ['老系统', { x: 900, y: 300, width: 668, height: 573, over: 0 }, wa], ['压着小窗', { x: 900, y: 300, width: 723, height: 631, over: 1 }, wa], ['压着小窗又贴着右边', { x: 1837, y: 300, width: 723, height: 631, over: 1 }, wa]].map(([n, w, a]) => { const q = winpos.spot(w, a, S); return [n, q.x - w.x, w.y + w.height - q.y - S.height, inWa(q, a)]; });
  T.save();
};
