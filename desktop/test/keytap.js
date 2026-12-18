// 听键盘小程序和 Mac 键码：node test/keytap.js <测试用的小程序>（build.sh test 编的：权限是一个文件在不在，键是喂的；不碰系统权限，不听真的键）
'use strict';
const { spawn, execFileSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { KeyFeed } = require('../src/keys'), { MacKeyHook } = require('../src/mackeys'), { table } = require('../src/mackeymap');
const exe = path.resolve(process.argv[2]), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keytap-')), PERM = path.join(dir, 'perm'), ASKED = path.join(dir, 'asked');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0; const ok = (n, v, x) => { if (!v) bad++; console.log((v ? '过  ' : '不过 ') + n, x === undefined ? '' : JSON.stringify(x)); };
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return Date.now() - t; await sleep(10); } return -1; };
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return true; } };
const cpu = (pid) => { const m = /(\d+):([\d.]+)/.exec(execFileSync('ps', ['-o', 'time=', '-p', String(pid)], { encoding: 'utf8' })); return +m[1] * 60 + +m[2]; };
(async () => {
  const got = []; const feed = new KeyFeed((c, d) => got.push((d ? '+' : '-') + c)); let changes = 0;
  const h = new MacKeyHook(feed, { helper: exe, env: { KEYTAP_PERM: PERM, KEYTAP_ASKED: ASKED }, onChange: () => changes++ });
  h.set(true); ok('没权限：报 P0，不在听', (await until(() => h.perm === false, 3000)) >= 0 && !h.running);
  const pid = h.child.pid, c0 = cpu(pid); await sleep(12000); ok('没权限等 12 秒用掉的处理器（秒）', cpu(pid) - c0 < 0.05, +(cpu(pid) - c0).toFixed(2));
  ok('没点"去打开"之前没问过系统', !fs.existsSync(ASKED));
  h.ask(); ok('点了：只问一次', (await until(() => fs.existsSync(ASKED), 2000)) >= 0 && fs.readFileSync(ASKED, 'utf8') === 'r');
  await sleep(200); ok('问完不留僵尸、不留短命的那个', execFileSync('ps', ['-axo', 'ppid=,stat=,command='], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(exe + ' ask')).length === 0);
  const t = setInterval(() => h.check(), 1000); await sleep(2500); ok('每秒看一次：还是同一个进程号', h.child.pid === pid && h.perm === false);
  fs.writeFileSync(PERM, ''); ok('开了开关：多久开始听（毫秒）', (await until(() => h.running, 3000)) >= 0 && h.child.pid === pid, changes); clearInterval(t);
  const feedKey = (ty, kc, fl, rep) => h.child.stdin.write(`k ${ty} ${kc} ${(fl || 0).toString(16)} ${rep || 0}\n`);
  const take = async (n) => { await until(() => got.length >= n, 500); await sleep(60); return got.splice(0).join(' '); };
  const eq = async (name, want) => { const g = await take(want.split(' ').filter(Boolean).length); ok(name, g === want, g); };
  const D = 10, U = 11, F = 12;
  feedKey(D, 5); feedKey(U, 5); await eq('敲一下 G', '+KeyG -KeyG');
  feedKey(D, 0); for (let i = 0; i < 20; i++) feedKey(D, 0, 0, 1); feedKey(U, 0); await eq('按住不放：自动重复不传', '+KeyA -KeyA');
  feedKey(U, 9); await eq('没见过按下的松开：不传', '');
  feedKey(D, 9); feedKey(D, 9); feedKey(U, 9); await eq('松开丢了：补一个', '+KeyV -KeyV +KeyV -KeyV');
  for (const [n, kc, bit, any] of [['左 Shift', 56, 0x2, 0x20000], ['右 Shift', 60, 0x4, 0x20000], ['左 Control', 59, 0x1, 0x40000], ['右 Control', 62, 0x2000, 0x40000], ['左 Option', 58, 0x20, 0x80000], ['右 Option', 61, 0x40, 0x80000], ['左 Command', 55, 0x8, 0x100000], ['右 Command', 54, 0x10, 0x100000]]) {
    feedKey(F, kc, bit | any); feedKey(F, kc, 0); await eq(n, `+${table[kc]} -${table[kc]}`); }
  feedKey(F, 56, 0x20002); feedKey(F, 60, 0x20006); feedKey(F, 56, 0x20004); feedKey(F, 60, 0); await eq('两个 Shift 一起', '+ShiftLeft +ShiftRight -ShiftLeft -ShiftRight');
  feedKey(F, 56, 0x20000); feedKey(F, 56, 0); await eq('没有左右位的键盘', '+ShiftLeft -ShiftLeft');
  feedKey(F, 57, 0x10000); feedKey(F, 57, 0); await eq('大写锁定按两次', '+CapsLock -CapsLock +CapsLock -CapsLock');
  feedKey(F, 63, 0x800000); feedKey(D, 127); feedKey(D, 300); feedKey(D, -1); await eq('Fn、不认识的、出格的键码：不传', '');
  for (const kc of Object.keys(table)) if (!/Shift|Control|Alt|Meta|Caps/.test(table[kc])) { feedKey(D, +kc); feedKey(U, +kc); await sleep(4); } // 喂慢点：测试用的那段读命令一次只读 255 个字
  const all = (await take(204)).split(' '); ok('表里每个普通键都走一遍', all.length === 204 && new Set(all).size === 204, all.length);
  feedKey(D, 2); await sleep(80); fs.unlinkSync(PERM); ok('听着时权限被收回：停下、补松开', (await until(() => !h.running, 4000)) >= 0 && h.perm === false && feed.held.size === 0 && got.join(' ') === '+KeyD -KeyD', got.splice(0).join(' '));
  fs.writeFileSync(PERM, ''); h.check(); ok('又给回来', (await until(() => h.running, 3000)) >= 0);
  // 大量
  let n = 0; const ks = [0, 1, 2, 3, 4, 5]; let down = 0; for (; n < 1000; n++) { const k = ks[n % 6]; feedKey(D, k); feedKey(U, k); if (n % 4 === 3) await sleep(2); } await until(() => got.length >= 2000, 4000); down = got.filter((x) => x[0] === '+').length; ok('连喂 1000 下', down === 1000 && got.length === 2000, got.length); got.length = 0;
  // 意外退出 → 自己再起
  const p1 = h.child.pid; process.kill(p1, 'SIGKILL'); ok('小程序被杀：报停、自己再起', (await until(() => !h.running, 1000)) >= 0 && (await until(() => h.running && h.child.pid !== p1, 4000)) >= 0);
  const p2 = h.child.pid; h.set(false); ok('不想听了（藏起来、锁屏）：小程序退', (await until(() => gone(p2), 1500)) >= 0 && !h.running);
  h.set(true); await until(() => h.running, 2000); h.dispose(); await sleep(200);
  const bad1 = new MacKeyHook(feed, { helper: '/不存在' }); bad1.set(true); await sleep(200); ok('小程序不在：只报错，不崩', !!bad1.error, bad1.error); bad1.dispose();
  // 主进程被强杀：小程序跟着退
  for (const sig of ['SIGKILL', 'SIGTERM']) {
    const par = spawn(process.execPath, ['-e', `const c=require('child_process').spawn(${JSON.stringify(exe)},[],{stdio:['pipe','pipe','ignore']});console.log(c.pid);setInterval(()=>{},1000)`], { stdio: ['ignore', 'pipe', 'ignore'] });
    const kid = +(await new Promise((r) => par.stdout.once('data', r))).toString(); await sleep(300); const alive = !gone(kid); par.kill(sig); ok('主进程 ' + sig + '：小程序跟着退', alive && (await until(() => gone(kid), 1500)) >= 0);
  }
  fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? `有 ${bad} 条不过` : '全过'); process.exit(bad ? 1 : 0);
})();
