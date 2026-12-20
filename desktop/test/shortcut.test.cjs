// 全部写入临时目录。不给测试进程真实桌面路径，不打开程序。
'use strict';
process.env.DADACAT_LANG = 'zh-CN'; // 固定本文件的错误消息断言。其他语言见 cli-i18n.test.cjs。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const pkg = require('../package.json');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-link-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, '猫咪 & 桌宠', 'desktop');
  const desktop = path.join(tmp, '模拟桌面');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
  fs.mkdirSync(desktop);
  const app = path.join(root, 'out/哒哒猫.app');
  const link = path.join(desktop, '哒哒猫.app');
  return { root, desktop, app, link };
}

test('普通启动不建快捷方式，安装和补建有各自的入口', () => {
  assert.equal(pkg.scripts.start, 'node tools/start.mjs');
  assert.equal(pkg.scripts.shortcut, 'node tools/shortcut.mjs');
  assert.match(pkg.scripts['setup:desktop'], /fetch:electron && node tools\/setup-electron\.mjs --desktop && node tools\/shortcut\.mjs --build-helpers$/);
});

test('桌面重名或旧链接已断开时保留原物，绝不覆盖', { skip: process.platform === 'win32' }, async t => {
  const { createMacShortcut } = await import('../tools/shortcut-mac.mjs');
  const { root, desktop, link } = fixture(t);
  const plain = path.join(desktop, '哒哒猫');
  fs.writeFileSync(plain, 'keep');
  assert.throws(() => createMacShortcut(root, desktop), /同名/);
  assert.equal(fs.readFileSync(plain, 'utf8'), 'keep');
  fs.unlinkSync(plain);
  fs.mkdirSync(link);
  assert.throws(() => createMacShortcut(root, desktop), /同名/);
  fs.rmdirSync(link);
  fs.symlinkSync('other-missing.app', link);
  assert.throws(() => createMacShortcut(root, desktop), /同名/);
  assert.equal(fs.readlinkSync(link), 'other-missing.app');
});

test('Mac 入口保留其他应用，重复运行复用本项目入口，删除入口不删程序', { skip: process.platform === 'win32' }, async t => {
  const { createMacShortcut } = await import('../tools/shortcut-mac.mjs');
  const { root, desktop, app, link } = fixture(t);
  const res = path.join(app, 'Contents/Resources');
  fs.mkdirSync(path.join(res, 'app'), { recursive: true });
  assert.throws(() => createMacShortcut(root, desktop), /其他应用/);
  assert.equal(fs.existsSync(link), false);
  fs.writeFileSync(path.join(res, 'app/package.json'), JSON.stringify({ ...pkg, electronVersion: pkg.devDependencies.electron, main: 'main.js' }));
  fs.writeFileSync(path.join(res, 'app/main.js'), JSON.stringify(path.join(root, 'src/boot.js')));
  fs.writeFileSync(path.join(res, 'typingcat.icns'), 'test icon');
  fs.mkdirSync(path.join(app, 'Contents/MacOS'));
  fs.writeFileSync(path.join(app, 'Contents/MacOS/Electron'), '', { mode: 0o755 });
  assert.equal(createMacShortcut(root, desktop), 'created');
  assert.equal(fs.realpathSync(link), fs.realpathSync(app));
  const original = fs.lstatSync(link).ino;
  assert.equal(createMacShortcut(root, desktop), 'exists');
  assert.equal(fs.lstatSync(link).ino, original);
  fs.unlinkSync(link);
  assert.ok(fs.statSync(app).isDirectory());
  assert.equal(createMacShortcut(root, desktop), 'created');
});

test('Mac 本机入口使用猫头图标，更新旧图标后签名仍有效', { skip: process.platform !== 'darwin' }, async t => {
  if (spawnSync('/usr/bin/xcode-select', ['-p']).status !== 0) return t.skip('无本机编译工具');
  const { createMacShortcut } = await import('../tools/shortcut-mac.mjs');
  const { root, desktop, app, link } = fixture(t);
  const src = path.join(root, 'node_modules/electron/dist/Electron.app/Contents');
  for (const name of ['MacOS', 'Resources']) fs.mkdirSync(path.join(src, name), { recursive: true });
  for (const f of ['package.json', 'tools/make-dev-app.mjs', 'tools/output.mjs', 'tools/cli-i18n.mjs',
    'tools/shortcut-mac.mjs', 'tools/electron-archive.mjs', 'icon/成品/哒哒猫.icns']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.copyFileSync(path.join(__dirname, '..', f), path.join(root, f));
  }
  // 用空的临时可执行文件模拟 Electron 的目录结构，不需要下载 Electron。
  execFileSync('/usr/bin/clang', ['-x', 'c', '-', '-o', path.join(src, 'MacOS/Electron')], {
    input: 'int main(void) { return 0; }'
  });
  fs.writeFileSync(path.join(src, 'Info.plist'), JSON.stringify({
    CFBundleIdentifier: 'local.test.fixture', CFBundleExecutable: 'Electron', CFBundlePackageType: 'APPL',
    CFBundleIconName: 'old', CFBundleIconFile: 'electron.icns', CFBundleVersion: pkg.devDependencies.electron
  }));
  execFileSync('plutil', ['-convert', 'xml1', path.join(src, 'Info.plist')]);
  assert.equal(createMacShortcut(root, desktop), 'created');
  const metadata = path.join(app, 'Contents/Resources/app/package.json');
  const old = JSON.parse(fs.readFileSync(metadata, 'utf8'));
  delete old.electronVersion;
  fs.writeFileSync(metadata, JSON.stringify(old));
  assert.equal(createMacShortcut(root, desktop), 'exists');
  assert.equal(JSON.parse(fs.readFileSync(metadata, 'utf8')).electronVersion, pkg.devDependencies.electron);
  const icon = path.join(app, 'Contents/Resources/typingcat.icns');
  fs.unlinkSync(icon);
  assert.equal(createMacShortcut(root, desktop), 'exists');
  const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path.join(link, 'Contents/Info.plist')]));
  assert.equal(info.CFBundleDisplayName, '哒哒猫');
  assert.equal(info.CFBundleIconFile, 'typingcat.icns');
  assert.equal(info.CFBundleIconName, undefined);
  assert.deepEqual(fs.readFileSync(icon), fs.readFileSync(path.join(root, 'icon/成品/哒哒猫.icns')));
  execFileSync('codesign', ['--verify', '--deep', app]);
});
