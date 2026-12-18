'use strict';
// 外壳自己的设置（窗口位置、大小档、开关）。猫自己的设置（哪只猫、显示按键……）由页面记在它的 localStorage 里。绝不存按键。
const fs = require('node:fs');
const path = require('node:path');
// sound 声音开着没；volume 音量 s 小 / m 中 / l 大。drag：拖猫的方式，carry 拎着走 / pan 平移。guideLater：权限引导点过"以后再说"；guideWaiting：点了"去打开"、正等开关（系统让重开程序时，重开以后接着说"好了"）
const { validChoice } = require('./i18n');
const DEFAULTS = { language: 'auto', size: 'p', anchor: null, globalKeys: true, locked: false, drag: 'carry', guideLater: false, guideWaiting: false, sound: true, volume: 'm' };
class Settings {
  constructor(dir) { this.file = path.join(dir, 'settings.json'); this.data = { ...DEFAULTS }; this.timer = null;
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); for (const k of Object.keys(DEFAULTS)) if (k in j) this.data[k] = j[k]; } catch (e) { /* 第一次 */ }
    const d = this.data;
    if (!validChoice(d.language)) d.language = 'auto';
    if (!['p', 's', 'm', 'l'].includes(d.size)) d.size = 'p';
    if (!d.anchor || !Number.isFinite(d.anchor.x) || !Number.isFinite(d.anchor.y)) d.anchor = null;
    d.globalKeys = d.globalKeys !== false; d.locked = d.locked === true;
    if (d.drag !== 'pan') d.drag = 'carry';
    d.sound = d.sound !== false; if (!['s', 'm', 'l'].includes(d.volume)) d.volume = 'm';
    d.guideLater = d.guideLater === true; d.guideWaiting = d.guideWaiting === true;
  }
  get(k) { return this.data[k]; }
  set(k, v) { this.data[k] = v; clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 400); }
  flush() { clearTimeout(this.timer); this.timer = null;
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data)); fs.renameSync(this.file + '.tmp', this.file); } catch (e) { console.warn('设置保存失败，请检查写入权限和剩余空间'); } }
}
module.exports = { Settings };
