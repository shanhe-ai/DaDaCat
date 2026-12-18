'use strict';
// 系统设置的窗口在哪（Mac）：起一个自己写的小工具（native/mac-winpos），它只读窗口的位置和大小。只在"拖进名单"的小板开着时跑。
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function toolPath() { // 打成包以后放在 resources/mac-winpos（不能压进 asar）；开发时用 native/ 里编好的
  const packed = path.join(process.resourcesPath || '', 'mac-winpos');
  return fs.existsSync(packed) ? packed : path.resolve(__dirname, '../native/mac-winpos/mac-winpos');
}
// 开始看。有变化就叫 fn：{ x, y, width, height, over } 窗口在哪（over：上面压着几个它自己的小窗）/ 'hidden' 开着但看不见 / 'none' 没开 / 'lost' 小工具坏了。返回"停"
function watch(fn, tool) {
  let c, on = true, rest = '';
  const lost = () => { if (on) { on = false; fn('lost'); } };
  try { c = spawn(tool || toolPath(), [], { stdio: ['pipe', 'pipe', 'ignore'], cwd: '/', env: {} }); } catch (e) { setTimeout(lost, 0); return () => { on = false; }; }
  c.stdout.setEncoding('latin1');
  c.stdout.on('data', (s) => { const l = (rest + s).split('\n'); rest = l.pop().slice(0, 80); for (const x of l) if (on) { const v = parse(x); if (v) fn(v); } });
  c.stdin.on('error', () => {}); c.stdout.on('error', () => {}); c.on('error', lost); c.on('exit', lost);
  return () => { on = false; try { c.stdin.end(); c.kill(); } catch (e) { /* 已经没了 */ } };
}
function parse(s) {
  const m = /^w (-?\d{1,6}) (-?\d{1,6}) (\d{1,6}) (\d{1,6}) (\d{1,2})$/.exec(s);
  return m ? { x: +m[1], y: +m[2], width: +m[3], height: +m[4], over: +m[5] } : s === 'h' ? 'hidden' : s === 'n' ? 'none' : null;
}
// 小板摆哪。w：系统设置的窗口；wa：它所在屏幕能用的地方；b：小板大小
// 平时：窗口里面、右半边内容区的底部（名单下面的空白）。窗口上面压着它自己的小窗（选文件、问要不要重开）时：让到窗口外面，别挡着
const GAP = 16, SIDE = 225; // SIDE：系统设置左边那一栏的宽
function spot(w, wa, b) {
  const cl = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)));
  const side = Math.min(SIDE, w.width / 3), y = w.y + w.height - b.height - GAP;
  let p = { x: w.x + side + (w.width - side - b.width) / 2, y };
  if (w.over) {
    const fits = [{ x: w.x + w.width + GAP, y }, { x: w.x - b.width - GAP, y }, { x: p.x, y: w.y + w.height + GAP }, { x: p.x, y: w.y - b.height - GAP }]
      .find((q) => q.x >= wa.x && q.y >= wa.y && q.x + b.width <= wa.x + wa.width && q.y + b.height <= wa.y + wa.height);
    if (fits) p = fits;
  }
  return { x: cl(p.x, wa.x, wa.x + wa.width - b.width), y: cl(p.y, wa.y, wa.y + wa.height - b.height) };
}
const fallback = (wa, b) => ({ x: Math.round(wa.x + (wa.width - b.width) / 2), y: Math.round(wa.y + wa.height - b.height - wa.height * 0.12) }); // 拿不到位置：屏幕中下方
module.exports = { watch, parse, spot, fallback, toolPath };
