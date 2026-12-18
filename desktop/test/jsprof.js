'use strict';
// 鼠标跟随时页面脚本的热点（V8 采样 6 秒）
module.exports = async (T) => {
  await T.run("CatShell.frame().style.pointerEvents='none'"); let n = 0; T.mouse.x = 300; T.mouse.y = 700; await T.sleep(9000);
  (async () => { for (;;) { n += 0.05; T.mouse.x = 700 + 500 * Math.cos(n); T.mouse.y = 500 + 300 * Math.sin(n * 0.7); await T.sleep(16); } })(); await T.sleep(12000);
  const d = T.api.S.win.webContents.debugger; d.attach('1.3'); await d.sendCommand('Profiler.enable'); await d.sendCommand('Profiler.setSamplingInterval', { interval: 200 }); await d.sendCommand('Profiler.start'); await T.sleep(6000);
  const { profile } = await d.sendCommand('Profiler.stop'); const self = {}, dt = profile.timeDeltas, byId = new Map(profile.nodes.map((x) => [x.id, x])); let tot = 0;
  profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame, k = (f.functionName || '(anon)') + ' ' + f.url.split('/').pop() + ':' + f.lineNumber; self[k] = (self[k] || 0) + dt[i]; tot += dt[i]; });
  for (const [k, v] of Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 22)) T.say((v / tot * 100).toFixed(2) + '%', k);
  T.say(JSON.stringify(await T.run(`(()=>{const c=CatShell.frame().contentWindow.__tc;return {c:c.cache(),head:c.head(),rect:c.maskRect('arm')}})()`)));
};
