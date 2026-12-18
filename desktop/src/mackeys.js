'use strict';
// Mac 上听全局按键：起一个自己写的小程序（native/mac-keytap），它只听不拦、只要"输入监控"权限。
// 这里只把它说的"几号键按下 / 松开"换成页面认的 code 交给 feed，不存、不写日志。
// 对外和 keys.js 的 KeyHook 一样：set / check / permitted / running / error / dispose。
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { toCode } = require('./mackeymap');

function helperPath() { // 打成包以后放在 resources/mac-keytap（不能压进 asar）；开发时用 native/ 里编好的
  const packed = path.join(process.resourcesPath || '', 'mac-keytap');
  return fs.existsSync(packed) ? packed : path.resolve(__dirname, '../native/mac-keytap/mac-keytap');
}

class MacKeyHook {
  constructor(feed, opts) {
    this.feed = feed; this.opts = opts || {}; this.onChange = this.opts.onChange || (() => {});
    this.want = false; this.child = null; this.perm = null; this.running = false; this.error = null; this.fails = 0; this.retry = null;
  }
  get permitted() { return this.perm === true; }
  set(want) { // 想听就起小程序（权限由它看、由它等），不想听就让它退
    this.want = !!want;
    clearTimeout(this.retry); this.retry = null;
    if (this.want) this.up(); else this.down();
  }
  check() { if (!this.want) return; if (!this.child) this.up(); else if (!this.running) this.tell('c'); } // 再看一眼权限
  ask() { if (!this.child) this.up(); this.tell('r'); } // 请系统把"哒哒猫"列进名单。只在用户点了"去打开"以后调
  tell(c) { try { if (this.child) this.child.stdin.write(c); } catch (e) { /* 正好退了 */ } }
  up() {
    if (this.child) return;
    const p = this.opts.helper || helperPath();
    let c;
    try { c = spawn(p, [], { stdio: ['pipe', 'pipe', 'ignore'], cwd: '/', env: this.opts.env || {} }); } catch (e) { this.lost('键盘监听组件未能启动'); return; }
    this.child = c;
    let rest = '';
    c.stdout.setEncoding('latin1');
    c.stdout.on('data', (s) => { if (this.child !== c) return; const l = (rest + s).split('\n'); rest = l.pop().slice(0, 64); for (const x of l) this.line(x); });
    c.stdin.on('error', () => {}); c.stdout.on('error', () => {});
    c.on('error', (e) => { if (this.child === c) { this.child = null; this.lost('键盘监听组件未能启动'); } });
    c.on('exit', (code, sig) => { if (this.child === c) { this.child = null; this.lost('听键盘的小程序停了（' + (sig || code) + '）'); } });
  }
  down() {
    const c = this.child; this.child = null;
    if (c) { try { c.stdin.end(); } catch (e) { /* 无所谓 */ } } // 管子一关它自己退
    this.setRunning(false);
  }
  lost(msg) { // 没想让它停它停了：隔一会儿再起（1、2、4……最多 30 秒）
    this.error = msg; this.perm = null; this.setRunning(false); this.onChange();
    if (!this.want) return;
    clearTimeout(this.retry); this.retry = setTimeout(() => { this.retry = null; if (this.want) this.up(); }, Math.min(30, 2 ** this.fails++) * 1000);
    if (this.retry.unref) this.retry.unref();
  }
  setRunning(v) { if (this.running === v) return; this.running = v; if (!v) this.feed.releaseAll(); this.onChange(); }
  line(s) {
    const m = /^([du]) (\d{1,3})$/.exec(s);
    if (m) { if (!this.running) return; const code = toCode(+m[2]); if (m[1] === 'd') this.feed.press(code); else this.feed.release(code); return; }
    if (s === 'P0' || s === 'P1') { const v = s === 'P1'; if (this.perm !== v) { this.perm = v; if (!v) this.setRunning(false); this.onChange(); } }
    else if (s === 'T1') { this.error = null; this.fails = 0; this.setRunning(true); }
    else if (s === 'T0') { this.setRunning(false); }
  }
  dispose() { this.set(false); }
}
module.exports = { MacKeyHook, helperPath };
