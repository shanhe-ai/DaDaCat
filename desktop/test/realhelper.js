'use strict';
// 正式的听键盘小程序，像用户那样用 open 打开：权限算在谁头上、没权限时占不占处理器、会不会自己乱弹框、主进程没了跟不跟着退。只看，不要权限
const { execFileSync, spawnSync } = require('node:child_process'); const path = require('node:path');
module.exports = async (T) => {
  const R = T.results, h = T.api.hook, G = T.api.guide.G; h.ask = () => { R.有人点了去打开 = true; }; // 测试里绝不向系统要权限
  const log = R.引导小窗 = []; let was = null; const iv = setInterval(() => { const v = !!G.win; if (v !== was) { was = v; log.push([Math.round(process.uptime()), v ? '开着' : '没开', T.api.settings.get('guideLater')]); } }, 100);
  await T.until(() => h.perm !== null, 5000, '小程序报权限'); await T.sleep(3000);
  const pid = h.child.pid; R.有权限 = h.perm; R.在听 = h.running; R.小程序 = h.child.spawnfile;
  const resp = (p) => { const r = execFileSync('/usr/bin/python3', ['-c', 'import ctypes,sys;l=ctypes.CDLL(None);f=l.responsibility_get_pid_responsible_for_pid;print(f(int(sys.argv[1])))', String(p)], { encoding: 'utf8' }).trim(); return r + ' ' + execFileSync('ps', ['-o', 'comm=', '-p', r], { encoding: 'utf8' }).trim().replace(/^.*\/desktop\//, 'desktop/'); };
  R.主进程 = process.pid; R.权限算在谁头上 = { 主进程: resp(process.pid), 小程序: resp(pid) };
  const ru = () => JSON.parse(execFileSync('/usr/bin/python3', [path.join(__dirname, 'rusage.py'), String(pid)], { encoding: 'utf8' }))[pid];
  const a = ru(); await T.sleep(60000); const b = ru();
  R.没权限等一分钟 = { 用掉处理器毫秒: +((b.cpu - a.cpu) * 1000).toFixed(2), 醒了几次: b.wk - a.wk, 内存: /Footprint: ([\d.]+ \w+)/.exec(execFileSync('/usr/bin/footprint', ['-p', String(pid)], { encoding: 'utf8' }))[1] };
  h.check(); await T.sleep(400); R.再看一眼以后 = { 同一个进程: h.child && h.child.pid === pid, 有权限: h.perm, 算在谁头上: resp(pid) }; const c0 = ru(); for (let i = 0; i < 10; i++) { h.check(); await T.sleep(1000); } const c1 = ru(); R.引导小窗开着_每秒看一次占几 = +((c1.cpu - c0.cpu) / 10 * 100).toFixed(3) + '%';
  R.打开的网络 = spawnSync('lsof', ['-a', '-nP', '-i', '-p', String(pid)], { encoding: 'utf8' }).stdout || '（没有）'; R.打开的文件 = spawnSync('lsof', ['-a', '-nP', '-p', String(pid), '-d', '0-99'], { encoding: 'utf8' }).stdout.split('\n').slice(1).map((l) => l.trim().split(/\s+/).slice(3, 5).join(' ')).filter(Boolean);
  clearInterval(iv); R.小程序在不在主程序的占用表里 = T.app.getAppMetrics().some((m) => m.pid === pid);
  R.装没装uiohook = Object.keys(require.cache).some((k) => /uiohook/.test(k)) || spawnSync('lsof', ['-p', String(process.pid)], { encoding: 'utf8', maxBuffer: 1e8 }).stdout.includes('uiohook');
  T.save();
};
