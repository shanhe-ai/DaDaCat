'use strict';
// 藏起来（锁屏）以后画面循环停没停：来回 8 次
module.exports = async (T) => {
  const { api } = T, f = 'CatShell.frame().contentWindow.__deskCat.fps().frames', out = [];
  await T.sleep(+(process.env.TC_SETTLE || 9000));
  for (let i = 0; i < 8; i++) {
    api.rest(true); await T.sleep(300); const a = await T.run(f), vis = await T.run('document.visibilityState'); await T.sleep(1500); const b = await T.run(f); await T.sleep(2000); const c = await T.run(f);
    out.push([vis, b - a, c - b]); api.rest(false); await T.sleep(i % 2 ? 500 : 3500);
  }
  T.results.out = out; T.say(JSON.stringify(out));
};
