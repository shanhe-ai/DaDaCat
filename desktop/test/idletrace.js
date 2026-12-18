'use strict';
// 看待机时每次循环的间隔、画了哪一帧
module.exports = async (T) => {
  await T.run("CatShell.frame().style.pointerEvents='none'"); T.mouse.x = 300; T.mouse.y = 700; await T.sleep(9000);
  T.results.trace = await T.run(`(async()=>{const w=CatShell.frame().contentWindow,o=[];const off=w.TC.on('frame',(e)=>{o.push([+performance.now().toFixed(1),+e.dt.toFixed(1),w.__tc.state().items[0][1]])});await new Promise(r=>setTimeout(r,3000));off();return o})()`);
  T.say(JSON.stringify(T.results.trace.slice(0, 60)));
  const t = T.results.trace; T.say('次/秒', t.length / 3, '不同的帧/秒', t.filter((x, i) => i && x[2] !== t[i - 1][2]).length / 3);
};
