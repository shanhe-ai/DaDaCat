'use strict';
// 所有写入都由替身接收。原生验证仅在 verify-desktop.mjs 里读一次状态。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeAutostart, resultCodes } = require('../src/autostart');

const mac = { platform: 'darwin', execPath: '/Applications/哒哒猫.app/Contents/MacOS/Electron' };
const root = 'C:\\桌面程序\\我的 猫\\desktop';
const win = { platform: 'win32', root, execPath: root + '\\node_modules\\electron\\dist\\electron.exe' };

test('Mac 首次查询或取消登记不产生额外写入，设置后重新核实系统状态', () => {
  let status = 'not-found';
  const writes = [];
  const login = makeAutostart({
    getLoginItemSettings: () => ({ status, openAtLogin: status === 'enabled' }),
    setLoginItemSettings(o) {
      writes.push(o);
      status = o.openAtLogin ? 'requires-approval' : 'not-registered';
    }
  }, mac);
  assert.equal(login.read(), 'off');
  assert.equal(login.set(false), 'off');
  assert.deepEqual(writes, []);
  assert.equal(login.set(true), 'approval');
  assert.equal(login.set(true), 'approval');
  status = 'enabled';
  assert.equal(login.read(), 'on');
  assert.equal(login.set(true), 'on');
  assert.equal(login.set(false), 'off');
  assert.deepEqual(writes, [{ openAtLogin: true }, { openAtLogin: false }]);
});

test('Mac 拒绝登记、API 报错、通用 Electron 和未知平台均不会报告成功', () => {
  let writes = 0;
  const app = {
    getLoginItemSettings: () => ({ status: 'not-found', openAtLogin: false }),
    setLoginItemSettings() { writes++; }
  };
  const login = makeAutostart(app, mac);
  assert.equal(login.set('on'), 'error');
  assert.equal(login.set(true), 'error');
  assert.equal(makeAutostart(app, { ...mac, execPath: '/tmp/Electron.app/Contents/MacOS/Electron' }).set(true), 'error');
  assert.equal(makeAutostart(app, { platform: 'linux' }).set(true), 'error');
  app.getLoginItemSettings = () => ({ status: 'unknown' });
  assert.equal(login.set(true), 'error');
  app.getLoginItemSettings = () => { throw Error('denied'); };
  assert.equal(login.set(true), 'error');
  assert.equal(writes, 1);
  app.getLoginItemSettings = () => ({ status: 'enabled' });
  assert.equal(login.set(false), 'error');
  app.setLoginItemSettings = () => { throw Error('denied'); };
  assert.equal(login.set(false), 'error');
});

function windows(isPackaged = false) {
  const writes = [], items = [];
  const app = {
    isPackaged,
    getLoginItemSettings(options) {
      return {
        openAtLogin: false, executableWillLaunchAtLogin: true,
        launchItems: items.filter(i => i.path.toLowerCase() === options.path.toLowerCase())
      };
    },
    setLoginItemSettings(o) {
      writes.push(o);
      const index = items.findIndex(i => i.scope === 'user' && i.name.toLowerCase() === o.name.toLowerCase());
      if (index >= 0) items.splice(index, 1);
      if (o.openAtLogin) items.push({ ...o, scope: 'user' });
    }
  };
  return { app, writes, items };
}

test('Windows 源码保留含空格和汉字的目录参数，系统禁用后不擅自重启', () => {
  const { app, writes, items } = windows();
  const login = makeAutostart(app, win);
  assert.equal(login.read(), 'off');
  assert.equal(writes.length, 0);
  assert.equal(login.set(true), 'on');
  assert.equal(writes[0].path, win.execPath);
  assert.deepEqual(writes[0].args, [root]);
  assert.match(writes[0].name, /^DaDaCat\.Source\./);
  items[0].path = win.execPath.toUpperCase();
  items[0].args = [root.toUpperCase()];
  items[0].enabled = false;
  assert.equal(login.read(), 'disabled');
  assert.equal(login.set(true), 'disabled');
  assert.equal(writes.length, 1);
  assert.equal(login.set(false), 'off');
  assert.equal(login.set(false), 'off');
  assert.equal(writes.length, 2);
  assert.equal(writes[1].name, writes[0].name);
  assert.equal(writes[1].openAtLogin, false);
  assert.equal(items.length, 0);
});

test('Windows 只管理自己的用户项，不改其他项目、系统项或参数不匹配的登记', () => {
  const { app, items, writes } = windows();
  const login = makeAutostart(app, win);
  assert.equal(makeAutostart(app, { ...win, root: root + '-copy' }).set(true), 'on');
  assert.equal(login.read(), 'off');
  assert.equal(login.set(true), 'on');
  assert.notEqual(items[0].name, items[1].name);
  items[1].scope = 'machine';
  assert.equal(login.set(false), 'off');
  items[1].scope = 'user';
  items[1].args = [root, '--other'];
  assert.equal(login.set(false), 'error');
  assert.equal(login.set(true), 'error');
  assert.equal(writes.length, 2);
});

test('Windows 各个独立程序按路径区分，不带源码参数，过长命令不写入', () => {
  const { app, items, writes } = windows(true);
  for (const dir of ['Installed', 'Portable']) {
    const login = makeAutostart(app, { ...win, execPath: 'C:\\' + dir + '\\DaDaCat.exe' });
    assert.equal(login.read(), 'off');
    assert.equal(login.set(true), 'on');
  }
  assert.equal(items.length, 2);
  assert.deepEqual(writes[0].args, []);
  const long = makeAutostart(app, { ...win, execPath: root + '\\猫'.repeat(140) + '\\DaDaCat.exe' });
  assert.equal(long.set(true), 'tooLong');
  assert.equal(writes.length, 2);
});

test('命令只在明确操作时传入动作，使用独立临时配置并校验回执', async () => {
  const { configure } = await import('../tools/autostart.mjs');
  for (const platform of ['darwin', 'win32']) {
    for (const action of ['status', 'on', 'off']) {
      let profile;
      const state = configure(action, {
        platform, needsApp: () => false,
        run(exe, args, { cwd, env }) {
          assert.equal(env.DADACAT_LOGIN_ACTION, action);
          assert.ok(args.includes('--dadacat-login-item'));
          if (platform === 'darwin') assert.ok(exe.endsWith(path.join('哒哒猫.app', 'Contents/MacOS/Electron')));
          else {
            assert.equal(path.basename(exe), 'electron.exe');
            assert.equal(args[0], cwd);
          }
          profile = args.find(a => a.startsWith('--user-data-dir=')).split('=').slice(1).join('=');
          assert.ok(fs.statSync(profile).isDirectory());
          return { status: action === 'on' ? resultCodes.on : resultCodes.off };
        }
      });
      assert.equal(state, action === 'on' ? 'on' : 'off');
      assert.equal(fs.existsSync(profile), false);
    }
  }
  assert.equal(configure('enable', { run: assert.fail }), 'usage');
  assert.equal(configure('on', { platform: 'darwin', needsApp: () => true, run: assert.fail }), 'missing');
  for (const res of [{ status: 0 }, { status: resultCodes.off }, { signal: 'SIGTERM' }, { error: Error() }]) {
    assert.equal(configure('on', { platform: 'win32', run: () => res }), 'error');
  }
  assert.equal(configure('off', { platform: 'win32', run: () => ({ status: resultCodes.on }) }), 'error');
});

test('独立命令不加载桌宠或键盘监听，查询和无效请求都不会修改设置', async () => {
  const dir = path.resolve(__dirname, '../src');
  const boot = fs.readFileSync(path.join(dir, 'boot.js'), 'utf8');
  for (const [action, expected, calls] of [
    ['status', 'off', ['read']], ['on', 'on', [true]], ['off', 'off', [false]], [undefined, 'error', []]
  ]) {
    const actual = [];
    const login = {
      read() { actual.push('read'); return 'off'; },
      set(on) { actual.push(on); return on ? 'on' : 'off'; }
    };
    const code = await new Promise(resolve => {
      const app = { whenReady: () => Promise.resolve(), exit: resolve };
      const modules = { 'node:path': path, 'node:fs': fs, electron: { app }, './autostart': { makeAutostart: () => login, resultCodes } };
      vm.runInNewContext(boot, {
        __dirname: dir, process: { argv: ['--dadacat-login-item'], env: { DADACAT_LOGIN_ACTION: action } },
        require(id) { assert.ok(Object.hasOwn(modules, id), id); return modules[id]; }
      });
    });
    assert.equal(code, resultCodes[expected]);
    assert.deepEqual(actual, calls);
  }
});
