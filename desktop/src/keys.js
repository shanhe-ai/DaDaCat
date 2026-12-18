'use strict';
// 全局按键：听到"哪个键按下 / 松开"，换成页面认的 code，交给 send(code, down)。
// 不记录、不写日志、不保存、不联网：这里只有一张"现在正按着哪些键"的表（去掉系统的自动重复用），松开就删。
const { toCode } = require('./keymap');

const STALE_MS = 2500; // 一个键"还按着"却又来一次按下：隔了这么久就当成上一次的松开丢了（Mac 最慢的自动重复第一下约 1.8 秒）

class KeyFeed {
  constructor(send, now) { this.send = send; this.now = now || (() => Date.now()); this.held = new Map(); this.enabled = true; }
  press(code) {
    if (!this.enabled || !code) return;
    const t = this.now();
    if (this.held.has(code)) {
      const stale = t - this.held.get(code) > STALE_MS;
      this.held.set(code, t);
      if (!stale) return;         // 自动重复：不传
      this.send(code, false);     // 松开丢了：补一个松开，再按下
    } else this.held.set(code, t);
    this.send(code, true);
  }
  release(code) {
    if (!code || !this.held.delete(code)) return; // 没见过按下的松开不传（刚开始听时正按着的键）
    this.send(code, false);
  }
  releaseAll() { for (const c of [...this.held.keys()]) this.release(c); }
}

// 监听库外面包一层（Windows 用；Mac 上用 mackeys.js，不装载 uiohook-napi）。load() 返回 { on, off, start, stop }（默认 uiohook-napi；测试时换成假的）
class KeyHook {
  constructor(feed, opts) {
    this.feed = feed; this.running = false; this.error = null; this.lib = null;
    this.load = (opts && opts.load) || (() => require('uiohook-napi').uIOhook);
    this.trusted = opts.trusted; // () => boolean：系统给没给权限（只看，不弹框）
    this.onChange = opts.onChange || (() => {});
    this.down = (e) => this.feed.press(toCode(e.keycode));
    this.up = (e) => this.feed.release(toCode(e.keycode));
    this.want = false; this.timer = null;
  }
  // 想不想听。想听但没权限：每 2 秒看一眼，给了就开始；听着的时候权限被收回：马上停
  set(want) {
    this.want = !!want;
    this.check();
    clearInterval(this.timer); this.timer = null;
    if (this.want && this.trusted) { this.timer = setInterval(() => this.check(), 2000); if (this.timer.unref) this.timer.unref(); }
  }
  get permitted() { return this.trusted ? !!this.trusted() : true; }
  check() {
    const ok = this.want && this.permitted;
    if (ok && !this.running) this.start(); else if (!ok && this.running) this.stop();
  }
  start() {
    try {
      this.lib = this.lib || this.load();
      this.lib.on('keydown', this.down); this.lib.on('keyup', this.up);
      this.lib.start();
      this.running = true; this.error = null;
    } catch (e) {
      this.error = this.lib ? '键盘监听启动失败' : '键盘监听组件未载入';
      if (this.lib) { this.lib.off('keydown', this.down); this.lib.off('keyup', this.up); }
    }
    this.onChange();
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    this.lib.off('keydown', this.down); this.lib.off('keyup', this.up);
    try { this.lib.stop(); } catch (e) { this.error = '键盘监听停止失败'; }
    this.feed.releaseAll();
    this.onChange();
  }
  dispose() { this.want = false; clearInterval(this.timer); this.stop(); }
}
module.exports = { KeyFeed, KeyHook };
