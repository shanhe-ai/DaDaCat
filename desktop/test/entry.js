'use strict';
// 测试用的入口（产品不带这个文件夹）：electron test/entry.js <场景> <输出目录>
// 用假的鼠标位置、假的监听库，不碰系统权限；设置写在输出目录里的临时文件夹，不碰正式的。
const path = require('node:path'), fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { app, screen } = require('electron');
const k0 = process.argv.findIndex((a) => a === '--desk-test' || path.resolve(a) === __filename);
const [scenario, out0] = process.argv.slice(k0 + 1).filter((a) => !a.startsWith('--'));
const observeAudio = ['sound', 'soundcost', 'tapcost'].includes(scenario);
if (observeAudio && process.env.TC_HELPER) throw new Error('音效测试只能用内置的模拟按键');
const out = path.resolve(out0); fs.mkdirSync(out, { recursive: true });
const ud = path.join(out, 'userdata-' + process.pid);
const lib = new EventEmitter(); lib.started = 0; lib.stopped = 0; lib.start = () => { lib.started++; }; lib.stop = () => { lib.stopped++; };
const mouse = { x: 0, y: 0, real: false };
const api0 = require(process.env.TC_SRC ? path.join(process.env.TC_SRC, 'main') : '../src/main').start({ systemLanguages: ['zh-CN'], userData: ud, cursor: () => (mouse.real ? screen.getCursorScreenPoint() : { x: mouse.x, y: mouse.y }), noPopup: true,
  // TC_HELPER=测试用的听键盘小程序（build.sh test 编的，权限是个文件）或 real（正式的，只会看权限、没权限就等着；测试里绝不点"去打开"）；不给就用假的监听库
  ...(process.env.TC_HELPER ? { helper: process.env.TC_HELPER === 'real' ? undefined : process.env.TC_HELPER, helperEnv: { KEYTAP_PERM: path.join(out, 'perm'), KEYTAP_ASKED: path.join(out, 'asked') } } : { keyLib: () => lib, trusted: () => T.trusted }),
  openURL: (u) => T.opened.push(u), relaunch: () => { T.relaunched++; }, guideFocus: false,
  // 引导小板：拖的是哪个程序、拖出去（测试里不真拖）、系统设置的窗口在哪（TC_WATCH=real 才真的去看；平时由测试说了算）
  bundle: path.resolve(__dirname, '../out/哒哒猫.app'), startDrag: (x) => T.drags.push(x), watchSettings: process.env.TC_WATCH === 'real' ? undefined : (fn) => { T.watching++; T.settingsAt = fn; return () => { T.watching--; T.settingsAt = null; }; },
  query: process.env.TC_QUERY || '', throttle: process.env.TC_THROTTLE !== '0', root: process.env.TC_ROOT || undefined, gpuCanvas: process.env.TC_GPU === '1' });
// 测试默认关着声音，免得真出声；TC_SOUND=1 才开（scn 自己换成假喇叭）
if (api0) { api0.settings.data.sound = process.env.TC_SOUND === '1'; if (process.env.TC_VOL) api0.settings.data.volume = process.env.TC_VOL; }
// 测试一律不出声：整个程序静音（连假喇叭都漏了也不会响）。TC_REALDEV=1 只给量占用、量延迟用：真开喇叭设备，场景自己把总音量设成 0
if (process.env.TC_REALDEV !== '1') app.commandLine.appendSwitch('mute-audio');
for (const sw of (process.env.TC_SWITCHES || '').split(' ').filter(Boolean)) { if (sw === 'nohw') app.disableHardwareAcceleration(); else { const [k, v] = sw.split('='); app.commandLine.appendSwitch(k, v || ''); } }
const T = { trusted: true, opened: [], relaunched: 0, drags: [], watching: 0, settingsAt: null, out, lib, mouse, api: api0, app, logs: [], results: {}, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), screen,
  say: (...a) => console.log('[t]', ...a),
  run: (js) => api0.run(js), st: () => api0.run('__desk.state()'),
  async shot(name) { const i = await api0.S.win.webContents.capturePage(); fs.writeFileSync(path.join(out, name), i.toPNG()); return i; },
  async until(fn, ms, what) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return Date.now() - t; await T.sleep(50); } throw new Error('等不到：' + what); },
  save() { fs.writeFileSync(path.join(out, scenario + '.json'), JSON.stringify(T.results, null, 1)); } };
(async () => {
  let code = 0;
  try {
    await api0.whenReady;
    const wc = api0.S.win.webContents;
    wc.on('console-message', (e) => { if (e.level === 'warning' || e.level === 'error') T.logs.push(e.level + ': ' + e.message.slice(0, 300)); });
    T.results.env = { electron: process.versions.electron, chrome: process.versions.chrome, arch: process.arch, platform: process.platform, scale: screen.getPrimaryDisplay().scaleFactor, work: screen.getPrimaryDisplay().workArea, hz: screen.getPrimaryDisplay().displayFrequency };
    T.results.readyMs = await T.until(() => api0.S.ready, 30000, '猫载好');
    // 只有这些用假按键的测试才在测试页中收集音效时序，产品本身没有声音历史。
    if (observeAudio) {
      await T.run(`(() => {
        const log = window.testSoundNotes = [];
        if (window.TCSound) TCSound.debug.onNote = (what, o) => {
          log.push({ t: Math.round(performance.now()), what, ...o });
          if (log.length > 300) log.splice(0, 100);
        };
      })()`);
    }
    await require('./' + scenario)(T);
  } catch (e) { code = 1; T.results.fail = String(e && e.stack || e); }
  T.results.console = T.logs; T.results.net = api0.S.net; T.save();
  T.say(code ? 'FAIL ' + T.results.fail : 'OK');
  app.quit(); setTimeout(() => app.exit(code), 3000);
})();
process.on('exit', () => { try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) { /* 无所谓 */ } });
