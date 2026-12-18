'use strict';
// 待机时看时间花在哪：记 5 秒的内核跟踪，按线程、按事件加总
const fs = require('node:fs'), path = require('node:path'); const { contentTracing } = require('electron');
module.exports = async (T) => {
  await T.run("CatShell.frame().style.pointerEvents='none'"); T.mouse.x = 300; T.mouse.y = 700;
  if (process.env.TC_SIZES) await T.api.setSize(process.env.TC_SIZES);
  await T.sleep(11000);
  let moving = !!process.env.TC_MOUSE, n = 0; if (moving) { (async () => { for (;;) { n += 0.05; T.mouse.x = 700 + 500 * Math.cos(n); T.mouse.y = 500 + 300 * Math.sin(n * 0.7); await T.sleep(16); } })(); await T.sleep(12000); }
  await contentTracing.startRecording({ included_categories: ['*', 'disabled-by-default-cc.debug'].slice(0, 1) });
  await T.sleep(5000);
  const p = await contentTracing.stopRecording(path.join(T.out, 'trace.json'));
  const j = JSON.parse(fs.readFileSync(p, 'utf8')), ev = j.traceEvents, tn = {}, pn = {};
  for (const e of ev) if (e.ph === 'M') { if (e.name === 'thread_name') tn[e.pid + ':' + e.tid] = e.args.name; if (e.name === 'process_name') pn[e.pid] = e.args.name; }
  const th = {}, byName = {};
  const stacks = {};
  for (const e of ev.filter((x) => x.ph === 'X' && x.tdur !== undefined).sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
    const k = e.pid + ':' + e.tid, st = stacks[k] = stacks[k] || []; while (st.length && st[st.length - 1].ts + st[st.length - 1].dur <= e.ts) st.pop();
    if (!st.length) th[k] = (th[k] || 0) + e.tdur; else st[st.length - 1].kid += e.tdur;
    e.kid = 0; st.push(e);
  }
  for (const e of ev) if (e.ph === 'X' && e.tdur !== undefined) { const k = (pn[e.pid] || '') + '/' + (tn[e.pid + ':' + e.tid] || '') + ' ' + e.name; const o = byName[k] = byName[k] || { n: 0, t: 0 }; o.n++; o.t += Math.max(0, e.tdur - (e.kid || 0)); }
  T.say(Object.entries(th).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${pn[k.split(':')[0]]}/${tn[k]} ${(v / 50000).toFixed(2)}%`).join('\n[t]   '));
  for (const [k, o] of Object.entries(byName).sort((a, b) => b[1].t - a[1].t).slice(0, 40)) T.say(`${(o.t / 50000).toFixed(2)}%  n=${o.n}  ${k}`);
};
