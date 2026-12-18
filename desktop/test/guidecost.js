'use strict';
// 引导小窗开着多占多少：开之前 / 开着 / 关了以后。测试用的小程序，不碰系统权限
const { execFileSync } = require('node:child_process'); const path = require('node:path');
module.exports = async (T) => {
  const R = T.results, g = T.api.guide, fp = (p) => { const m = /Footprint: ([\d.]+) (\w+)/.exec(execFileSync('/usr/bin/footprint', ['-p', String(p)], { encoding: 'utf8' })); return +m[1] / (m[2] === 'KB' ? 1024 : 1); };
  const ru = (pids) => JSON.parse(execFileSync('/usr/bin/python3', [path.join(__dirname, 'rusage.py'), ...pids.map(String)], { encoding: 'utf8' }));
  const m = async () => { const pids = T.app.getAppMetrics().map((x) => x.pid), a = ru(pids); await T.sleep(8000); const b = ru(pids); return { 处理器: +(pids.reduce((s, p) => s + (b[p] && a[p] ? b[p].cpu - a[p].cpu : 0), 0) / 8 * 100).toFixed(1), 内存: Math.round(pids.reduce((s, p) => s + fp(p), 0)) }; };
  T.mouse.x = 300; T.mouse.y = 700; await T.sleep(30000); g.close(); await T.sleep(5000);
  R.开之前 = await m(); g.open(); await T.sleep(3000); R.开着 = await m(); g.close(); await T.sleep(6000); R.关了 = await m(); T.say(JSON.stringify([R.开之前, R.开着, R.关了]));
};
