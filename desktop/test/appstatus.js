'use strict';
const { execFileSync } = require('node:child_process'); const { systemPreferences, app } = require('electron');
module.exports = async (T) => {
  const R = T.results;
  R.execPath = process.execPath; R.name = app.getName(); R.trustedReal = systemPreferences.isTrustedAccessibilityClient(false);
  // 系统把权限算在哪个进程头上（responsible pid）
  R.responsible = execFileSync('/usr/bin/python3', ['-c', 'import ctypes,sys;l=ctypes.CDLL(None);f=l.responsibility_get_pid_responsible_for_pid;print(f(int(sys.argv[1])))', String(process.pid)], { encoding: 'utf8' }).trim();
  R.pid = process.pid; R.responsibleName = execFileSync('ps', ['-o', 'comm=', '-p', R.responsible], { encoding: 'utf8' }).trim();
  T.trusted = false; T.api.hook.check(); await T.sleep(200);
  R.noPermission = { running: T.api.hook.running, menu: (await T.api.buildMenu()).items.map((i) => i.label).filter((l) => /听|权限|系统设置|跟着敲/.test(l)) };
  // 这个程序和它的子进程有没有打开任何网络连接
  const pids = app.getAppMetrics().map((m) => m.pid).join(',');
  try { R.sockets = execFileSync('lsof', ['-a', '-nP', '-i', '-p', pids], { encoding: 'utf8' }); } catch (e) { R.sockets = '（没有）' + (e.stdout || ''); }
  // 页面里主动往外连：应当全被拦
  R.outbound = await T.run(`Promise.all(['https://example.com/', 'http://127.0.0.1:5183/typingcat/cats.json', 'ws://127.0.0.1:9/'].map((u) => u.startsWith('ws') ? new Promise((r) => { try { const w = new WebSocket(u); w.onopen = () => r(u + ' 连上了'); w.onerror = () => r(u + ' 拦住'); } catch (e) { r(u + ' 拦住'); } }) : fetch(u, { mode: 'no-cors' }).then(() => u + ' 连上了', () => u + ' 拦住')))`);
  R.traversal = await T.run(`Promise.all(['/typingcat/..%2fpackage.json', '/typingcat/%2e%2e%2f%2e%2e%2fetc/passwd', '/__desk/../main.js', '/package.json'].map((u) => fetch(u).then((r) => u + ' ' + r.status, (e) => u + ' ' + e.message)))`);
  // 内核层也确认一遍
  R.netModule = await new Promise((r) => { try { const q = require('electron').net.request('https://example.com/'); q.on('error', (e) => r('拦住 ' + e.message)); q.on('response', () => r('连上了')); q.end(); } catch (e) { r('拦住 ' + e.message); } });
};
