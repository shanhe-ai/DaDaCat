// 仅操作临时目录。用 JSON 记录模拟的 .lnk 属性，不启动 Electron 或接触真实桌面。
'use strict';
process.env.DADACAT_LANG = 'zh-CN'; // 固定本文件的错误消息断言。其他语言见 cli-i18n.test.cjs。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function fixture(t) {
  const { createWindowsShortcut, installWindowsLink } = await import('../tools/shortcut-win.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-link-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const desktop = path.join(tmp, 'OneDrive - 测试', '桌面');
  const link = path.join(desktop, '哒哒猫.lnk');
  const root = path.join(tmp, '源码 & (预览)', 'desktop');
  const exe = path.join(root, 'node_modules/electron/dist/electron.exe');
  const icon = path.join(root, 'icon/成品/哒哒猫.ico');
  const addon = path.join(root, 'node_modules/uiohook-napi/prebuilds/win32-x64/uiohook-napi.node');
  const write = (file, text = 'test') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  fs.mkdirSync(desktop, { recursive: true });
  for (const file of [exe, icon, addon, path.join(root, 'src/boot.js'), path.join(root, '../typingcat/index.html'),
    path.join(root, 'node_modules/uiohook-napi/package.json')]) write(file);
  write(path.join(root, 'package.json'), JSON.stringify({ devDependencies: { electron: '1' } }));
  write(path.join(root, 'node_modules/electron/package.json'), JSON.stringify({ version: '1' }));
  write(path.join(root, 'node_modules/electron/path.txt'), 'electron.exe');
  const shell = {
    writeShortcutLink(file, mode, details) {
      assert.equal(mode, 'create');
      assert.notEqual(path.dirname(file), desktop);
      fs.writeFileSync(file, JSON.stringify(details), { flag: 'wx' });
      return true;
    },
    readShortcutLink: file => JSON.parse(fs.readFileSync(file, 'utf8')),
  };
  const listener = () => assert.fail('不应调用真实监听接口');
  const load = name => {
    assert.equal(name, 'uiohook-napi');
    return { uIOhook: { on: listener, off: listener, start: listener, stop: listener } };
  };
  function create(loadHook = load) {
    return createWindowsShortcut(root, (program, args, options) => {
      const work = options.env.TYPINGCAT_SHORTCUT_WORK;
      assert.equal(program, exe);
      assert.equal(options.cwd, root);
      assert.equal(options.windowsHide, true);
      assert.ok(!options.shell);
      assert.equal(options.env.ELECTRON_RUN_AS_NODE, undefined);
      assert.equal(options.env.TYPINGCAT_SHORTCUT_DEST, desktop);
      assert.deepEqual(args, [path.resolve(__dirname, '../tools/shortcut-win.mjs'), '--user-data-dir=' + path.join(work, 'profile')]);
      return { status: installWindowsLink(root, desktop, work, shell, loadHook) };
    }, desktop);
  }
  return { create, link, desktop, root, icon, exe, shell, addon };
}

test('Windows 入口使用独立的快捷方式、中文图标和带引号的源码路径，重复执行保留原文件', async t => {
  const { create, link, root, icon, exe, shell } = await fixture(t);
  assert.equal(create(), 'created');
  assert.deepEqual(shell.readShortcutLink(link), {
    target: exe, args: '"' + root + '"', cwd: root, icon, iconIndex: 0, description: '哒哒猫'
  });
  shell.writeShortcutLink = () => assert.fail('不应再次写入');
  assert.equal(create(), 'exists');
});

test('Windows 同名目录、普通文件或其他目标的快捷方式均保持原样', async t => {
  const { create, link, shell, desktop } = await fixture(t);
  const plain = path.join(desktop, '哒哒猫');
  fs.mkdirSync(plain);
  assert.throws(create, /已保留原文件/);
  assert.ok(!fs.existsSync(link));
  fs.rmdirSync(plain);
  assert.equal(create(), 'created');
  const other = { ...shell.readShortcutLink(link), args: '--other' };
  for (const text of [JSON.stringify(other), 'private']) {
    fs.writeFileSync(link, text);
    assert.throws(create, /已保留原文件/);
    assert.equal(fs.readFileSync(link, 'utf8'), text);
  }
  fs.unlinkSync(link);
  fs.mkdirSync(link);
  assert.throws(create, /已保留原文件/);
  assert.ok(fs.lstatSync(link).isDirectory());
});

test('Windows 遇到同名悬空链接不跟随、不覆盖', async t => {
  const { create, link, desktop } = await fixture(t);
  const missing = path.join(desktop, 'missing');
  try { fs.symlinkSync(missing, link, 'file'); }
  catch (error) {
    if (error.code === 'EPERM') return t.skip('当前账户不允许创建测试符号链接');
    throw error;
  }
  assert.throws(create, /已保留原文件/);
  assert.equal(fs.readlinkSync(link), missing);
  assert.ok(!fs.existsSync(missing));
});

test('Windows 临时快捷方式校验未通过或桌面发生并发冲突时不发布', async t => {
  const { create, link, shell } = await fixture(t);
  const read = shell.readShortcutLink;
  shell.readShortcutLink = file => ({ ...read(file), icon: '' });
  assert.throws(create, /无法创建或校验/);
  assert.ok(!fs.existsSync(link));
  shell.readShortcutLink = file => {
    fs.writeFileSync(link, 'concurrent', { flag: 'wx' });
    return read(file);
  };
  assert.throws(create, /已保留原文件/);
  assert.equal(fs.readFileSync(link, 'utf8'), 'concurrent');
});

test('Windows 缺少图标或依赖时阻止创建', async t => {
  const { create, icon, link } = await fixture(t);
  fs.unlinkSync(icon);
  assert.throws(create, /npm run setup/);
  assert.ok(!fs.existsSync(link));
});

test('Windows 有依赖清单却缺少原生组件时，启动助手前就能识别', async t => {
  const { createWindowsShortcut } = await import('../tools/shortcut-win.mjs');
  const { root, addon, link } = await fixture(t);
  fs.unlinkSync(addon);
  assert.throws(() => createWindowsShortcut(root, () => assert.fail('不应启动')), /uiohook-napi.*npm start/);
  assert.ok(!fs.existsSync(link));
});

test('Windows 组件加载失败或接口不全时不误报成功，也不删除已有入口', async t => {
  const { create, link } = await fixture(t);
  const broken = () => { throw new Error('private-path'); };
  assert.throws(() => create(broken), error => /uiohook-napi/.test(error.message) && !error.message.includes('private-path'));
  assert.ok(!fs.existsSync(link));
  assert.throws(() => create(() => ({ uIOhook: {} })), /uiohook-napi/);
  assert.equal(create(), 'created');
  const before = fs.readFileSync(link);
  assert.throws(() => create(broken), /uiohook-napi/);
  assert.deepEqual(fs.readFileSync(link), before);
});

test('Windows 助手意外退出或启动超时不报告成功', async t => {
  const { createWindowsShortcut } = await import('../tools/shortcut-win.mjs');
  const { root } = await fixture(t);
  assert.throws(() => createWindowsShortcut(root, () => ({ status: 0 })), /退出码 0/);
  assert.throws(() => createWindowsShortcut(root, () => ({ error: new Error('timeout') })), /超时/);
});
