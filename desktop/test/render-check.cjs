// 真实 Electron + 正式的本机协议和预加载脚本。没有托盘、麦克风或系统按键监听。
'use strict';
const { app, session, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const scheme = require('../src/scheme');
const { checkLanguage, checkGuide } = require('./check-languages.cjs');
const profile = process.env.TYPINGCAT_RENDER_CHECK;
if (!profile || !path.isAbsolute(profile) || !process.argv.includes('--user-data-dir=' + profile)) {
  throw new Error('请使用 npm run verify:desktop');
}
// Windows 图形进程的标准输出可能不可见。只记录固定的检查阶段和时间，便于定位超时。
const started = Date.now();
const progress = path.join(profile, '../render.log');
let watchdog;
function stage(name) {
  clearTimeout(watchdog);
  fs.appendFileSync(progress, Math.round((Date.now() - started) / 1000) + 's  ' + name + '\n');
  watchdog = setTimeout(() => {
    fs.appendFileSync(progress, '当前步骤超过 90 秒\n');
    app.exit(1);
  }, 90000);
}
stage('启动 Electron');
app.setPath('userData', profile);
app.commandLine.appendSwitch('mute-audio');
// 无显示器的测试机也要持续产生动画帧。用离屏画布，不依赖被隐藏窗口的刷新率。
app.disableHardwareAcceleration();
if (process.platform === 'darwin') app.setActivationPolicy('accessory');
scheme.register();
scheme.hardenSwitches(app);
scheme.softwareCanvas(app);

app.whenReady().then(async () => {
  stage('加载橘猫');
  const net = scheme.handle(session.defaultSession, path.resolve(__dirname, '../../typingcat'));
  const win = new BrowserWindow({
    width: 420, height: 430, show: false, webPreferences: {
      preload: path.resolve(__dirname, '../src/preload.js'), sandbox: true,
      contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false
    }
  });
  const wc = win.webContents;
  wc.setFrameRate(60);
  let paints = 0;
  wc.on('paint', () => { paints++; });
  const ready = new Promise(resolve => ipcMain.once('desk:ready', (event, info) => resolve(event.sender === wc && info?.ok)));
  await win.loadURL(scheme.URL0 + '?size=p&lang=zh-CN');
  assert.equal(await ready, true);
  const state = () => wc.executeJavaScript('window.__desk.state()');
  const initial = await state();
  assert.equal(initial.ready, true);
  assert.equal(initial.cat, 'orange');
  assert.equal(initial.keys, false);
  stage('中英日界面与输入监控引导');
  await checkGuide();
  for (const language of ['en', 'ja', 'zh-CN']) await checkLanguage(wc, language);
  stage('模拟按键');
  wc.send('desk:mode', { hook: true, visible: true, sound: false });
  wc.send('desk:key', 'KeyA', true);
  try {
    let tapped = false;
    for (let i = 0; i < 60; i++) {
      if ((await state()).mode === 'type') { tapped = true; break; }
      await delay(25);
    }
    assert.ok(tapped, '模拟按键未驱动动画');
  } finally { wc.send('desk:key', 'KeyA', false); }
  for (const id of ['ragdoll', 'silver', 'orange', 'silver', 'ragdoll', 'orange']) {
    stage('切换到 ' + id);
    const language = { ragdoll: 'ja', silver: 'en', orange: 'zh-CN' }[id];
    await checkLanguage(wc, language);
    const before = paints;
    const monitor = setInterval(async () => {
      const s = await wc.executeJavaScript('window.CatShell.clip.state()').catch(() => null);
      if (s) fs.appendFileSync(progress, '  ' + s.phase + ' ' + s.frame + '/' + s.count + ', paints=' + (paints - before) + '\n');
    }, 15000);
    const result = await wc.executeJavaScript('window.__desk.switchTo(' + JSON.stringify(id) + ')')
      .finally(() => clearInterval(monitor));
    assert.equal(result.ok, true, '换猫失败 ' + id);
    const clip = await wc.executeJavaScript('window.CatShell.clip.last()');
    fs.appendFileSync(progress, '  ' + (clip.reason || clip.endKind) + ' ' + clip.shown + '/' + clip.count + '\n');
    assert.equal(clip.to, id);
    assert.equal(clip.endKind, 'complete', '过场没有播完 ' + id);
    assert.equal(clip.shown, clip.count);
    assert.ok(paints > before, '离屏画布未绘制新帧');
    const page = await state();
    assert.equal(page.cat, id);
    assert.equal(await wc.executeJavaScript('CatShell.frame().contentDocument.documentElement.lang'), language);
    assert.equal(page.ready, true);
    assert.equal(page.keys, false);
    assert.equal(page.busy, false);
  }
  assert.equal(net.blockedCount, 0);
  stage('结束');
  clearTimeout(watchdog);
  fs.writeFileSync(path.join(profile, '../verified'), 'ok', { flag: 'wx' });
  app.exit(0);
}).catch(error => {
  console.error('页面检查未通过', error.message);
  app.exit(1);
});
