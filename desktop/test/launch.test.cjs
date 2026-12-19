// 只在临时目录模拟启动器和 Electron 回执，不访问真实桌面、设置、键盘或窗口。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const boot = new vm.Script(fs.readFileSync(path.join(__dirname, '../src/boot.js'), 'utf8'));

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-launch-'));
  fs.mkdirSync(path.join(root, 'tools'));
  fs.mkdirSync(path.join(root, 'out/哒哒猫.app'), { recursive: true });
  for (const f of ['start.mjs', 'shortcut-mac.mjs', 'cli-i18n.mjs']) {
    fs.copyFileSync(path.join(__dirname, '../tools', f), path.join(root, 'tools', f));
  }
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function runBoot(root, flag, start) {
  boot.runInNewContext({
    __dirname: path.join(root, 'src'), process: { argv: ['app', flag] },
    require: id => id === './main' ? { start } : id === 'electron' ? { app: { exit: () => {} } } : require(id)
  });
}

test('Mac 仅凭 open 返回零不报成功，异常、空状态、超时和已有实例可区分', async t => {
  const { launch } = await import('../tools/start.mjs');
  const root = fixture(t);
  const mac = open => launch(root, { platform: 'darwin', open, needsBuild: () => false, timeout: 0 });
  for (const result of [{ status: null }, { status: 1 }, { error: new Error('private'), status: 0 }]) {
    assert.equal(await mac(() => result), 'failed');
  }
  assert.equal(await mac(() => ({ status: 0 })), 'timeout');
  for (const expected of ['ready', 'existing', 'assets', 'permission', 'off', 'hook-error', 'pending']) {
    assert.equal(await mac((exe, args) => {
      assert.equal(exe, '/usr/bin/open');
      assert.deepEqual(args.slice(0, 3), ['-n', path.join(root, 'out/哒哒猫.app'), '--args']);
      runBoot(root, args[3], ({ onLaunch }) => {
        onLaunch(expected);
        onLaunch('failed'); // 后来的换猫不能改写第一次启动状态
        return { whenReady: Promise.resolve() };
      });
      return { status: 0 };
    }), expected);
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'out')), ['哒哒猫.app']);
});

test('Windows 等待独立进程的回执，异步错误、提前退出和初始化失败均返回失败', async t => {
  const { launch } = await import('../tools/start.mjs');
  await Promise.all(['error', 'exit', 'rejected', 'loaded'].map(async kind => {
    const root = fixture(t);
    const status = await launch(root, { platform: 'win32', timeout: 1000, run(exe, args, options) {
      assert.equal(exe, path.join(root, 'node_modules/electron/dist/electron.exe'));
      assert.equal(args[0], root);
      assert.deepEqual(options, { detached: true, stdio: 'ignore' });
      const child = new EventEmitter();
      child.unref = () => queueMicrotask(() => {
        if (kind === 'error' || kind === 'exit') child.emit(kind, new Error('private'));
        else runBoot(root, args[1], ({ onLaunch }) => ({
          whenReady: kind === 'rejected' ? Promise.reject(new Error('private')) : Promise.resolve().then(() => onLaunch('ready'))
        }));
      });
      return child;
    } });
    assert.equal(status, kind === 'loaded' ? 'ready' : 'failed');
    assert.deepEqual(fs.readdirSync(path.join(root, 'out')), ['哒哒猫.app']);
  }));
});

test('普通快捷方式不需要回执，路径参数和迟到的回执不会写文件', t => {
  const root = fixture(t);
  for (const flag of ['', '--typingcat-start=../other']) {
    runBoot(root, flag, options => assert.equal(options, undefined));
  }
  runBoot(root, '--typingcat-start=abcdef', ({ onLaunch }) => onLaunch('ready'));
  assert.deepEqual(fs.readdirSync(path.join(root, 'out')), ['哒哒猫.app']);
});

test('主进程只认可自己的猫咪页面，按键状态与画面加载分开反馈', () => {
  const ipcMain = new EventEmitter(), statuses = [];
  const app = Object.assign(new EventEmitter(), {
    setName() {}, setPath() {}, getPath: () => 'mock', requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}) // 不创建系统窗口，下面注入假的 webContents
  });
  let enabled = true;
  const modules = {
    electron: { app, ipcMain }, './i18n': require('../src/i18n'), './layout': {}, './guide': {},
    './autostart': { makeAutostart: () => ({ read: () => 'off', set: assert.fail }) },
    './support': require('../src/support'),
    './scheme': { ORIGIN: 'tcat://app', register() {}, hardenSwitches() {}, softwareCanvas() {} },
    './settings': { Settings: class { get(key) { return key === 'globalKeys' && enabled; } } },
    './keys': { KeyHook: class {}, KeyFeed: class {} }, './mackeys': { MacKeyHook: class {} }
  };
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), {
    module: mod, process: { platform: 'win32' }, require: id => modules[id] || require(id)
  });
  const { S, hook } = mod.exports.start({ onLaunch: s => statuses.push(s) });
  const sender = { isCrashed: () => false, send() {} };
  S.win = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: { url: 'tcat://app/typingcat/index.html' } };
  const ready = () => ipcMain.emit('desk:ready', event, { ok: true });
  ipcMain.emit('desk:ready', { ...event, sender: {} }, { ok: true });
  ipcMain.emit('desk:ready', { ...event, senderFrame: { url: 'other://app/' } }, { ok: true });
  assert.deepEqual(statuses, []);
  ipcMain.emit('desk:ready', event, { ok: false, error: 'private' });
  ready();
  hook.perm = false; ready();
  hook.perm = true; hook.error = 'private'; ready();
  hook.running = true; ready();
  enabled = false; ready();
  assert.deepEqual(statuses, ['assets', 'pending', 'permission', 'hook-error', 'ready', 'off']);
});

test('项目不完整时 npm 启动器返回非零，输出不含私有路径', t => {
  const root = fixture(t);
  fs.rmdirSync(path.join(root, 'out/哒哒猫.app'));
  for (const [lang, pattern] of [['zh-CN', /未能正常启动/], ['en', /Could not start DaDaCat/], ['ja', /起動できませんでした/]]) {
    const result = require('node:child_process').spawnSync(process.execPath, [path.join(root, 'tools/start.mjs')], {
      cwd: root, timeout: 5000, encoding: 'utf8', env: { ...process.env, DADACAT_LANG: lang }
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, pattern);
    assert.ok(!result.stderr.includes(root));
  }
});
