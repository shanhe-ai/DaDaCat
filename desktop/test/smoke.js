'use strict';
module.exports = async (T) => {
  const R = T.results, { api } = T; await T.sleep(1500);
  R.bounds = api.S.win.getBounds(); R.want = api.L.bounds('p', api.anchorNow()); R.state = await T.st();
  R.geom = await T.run('(() => { const w = CatShell.frame().contentWindow; const g = w.TC.geom(); return { base: g.baseRect, ref: g.refRect, canvas: g.canvasRect, vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, vis: document.visibilityState, focus: document.hasFocus() }; })()');
  R.layout = api.L.of('p');
  const img = await T.shot('smoke.png'); const b = img.toBitmap(), s = img.getSize(); let clear = 0; for (let i = 3; i < b.length; i += 4) if (b[i] === 0) clear++;
  R.clearFrac = clear / (b.length / 4); R.imgSize = s; R.corner = [...b.subarray(0, 4)];
};
