'use strict';
// 只校验临时目录内的模拟归档，不联网、不解压、不访问本机桌面。
process.env.DADACAT_LANG = 'zh-CN';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pkg = require('../package.json');
const version = pkg.devDependencies.electron;

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
}

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dadacat-runtime-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, '测试 源码', 'desktop');
  const electron = path.join(root, 'node_modules/electron');
  write(path.join(root, 'package.json'), pkg);
  write(path.join(electron, 'package.json'), { version });
  return { root, electron, cache: path.join(tmp, '缓存') };
}

test('同一缓存中的两种 Mac 芯片和 Windows x64 分别按目标取包并校验', async t => {
  const { verifiedArchive } = await import('../tools/electron-archive.mjs');
  const { root, electron, cache } = fixture(t);
  const hashes = {};
  const targets = [['darwin', 'arm64', ''], ['darwin', 'x64', 'mac'], ['win32', 'x64', 'win']];
  const archives = targets.map(([platform, arch, dir]) => {
    const name = `electron-v${version}-${platform}-${arch}.zip`;
    const zip = path.join(cache, dir, name);
    write(zip, name);
    hashes[name] = createHash('sha256').update(name).digest('hex').toUpperCase();
    return { name, zip };
  });
  write(path.join(electron, 'checksums.json'), hashes);
  targets.forEach(([platform, arch], i) => {
    assert.deepEqual(verifiedArchive(root, platform, arch, cache), archives[i]);
  });
  fs.copyFileSync(archives[0].zip, archives[1].zip);
  assert.throws(() => verifiedArchive(root, 'darwin', 'x64', cache), /SHA-256/);
  fs.unlinkSync(archives[1].zip);
  assert.throws(() => verifiedArchive(root, 'darwin', 'x64', cache), /fetch:electron/);
});

test('缓存目录不存在、缺少有效校验值、依赖版本不符时停止', async t => {
  const { verifiedArchive } = await import('../tools/electron-archive.mjs');
  const { root, electron, cache } = fixture(t);
  const verify = () => verifiedArchive(root, 'win32', 'x64', cache);
  const file = path.join(electron, 'checksums.json');
  const name = `electron-v${version}-win32-x64.zip`;
  write(file, { [name]: 'a'.repeat(64) });
  assert.throws(verify, /fetch:electron/);
  assert.equal(fs.existsSync(cache), false);
  for (const hashes of [{}, { [name]: '0'.repeat(63) }]) {
    write(file, hashes);
    assert.throws(verify, /校验值/);
  }
  write(path.join(electron, 'package.json'), { version: '0.0.0' });
  assert.throws(verify, /0\.0\.0/);
});

test('桌面精简模式拒绝自定义输出和跨平台、跨架构参数', t => {
  const { root, cache } = fixture(t);
  fs.cpSync(path.join(__dirname, '../tools'), path.join(root, 'tools'), { recursive: true });
  const out = path.join(root, '其他目录');
  for (const args of [
    ['--out', out], ['--platform', process.platform === 'darwin' ? 'win32' : 'darwin'],
    ['--arch', process.arch === 'arm64' ? 'x64' : 'arm64']
  ]) {
    const result = spawnSync(process.execPath, ['tools/setup-electron.mjs', '--desktop', ...args], {
      cwd: root, encoding: 'utf8', timeout: 5000, env: { ...process.env, HOME: cache, LOCALAPPDATA: cache }
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /桌面安装只使用本机/);
  }
  assert.equal(fs.existsSync(out), false);
});

test('Mac 精简安装检查许可、芯片和源码位置，保护同名其他应用', async t => {
  const { needsMacApp } = await import('../tools/shortcut-mac.mjs');
  const { root } = fixture(t);
  const app = path.join(root, 'out/哒哒猫.app');
  const res = path.join(app, 'Contents/Resources');
  const meta = path.join(res, 'app/package.json');
  const local = { name: pkg.name, productName: pkg.productName, version: pkg.version,
    main: 'main.js', electronArch: process.arch, electronVersion: version };
  const needs = () => needsMacApp(root, app, { desktop: true });
  write(meta, local);
  write(path.join(res, 'app/main.js'), JSON.stringify(path.join(root, 'src/boot.js')));
  write(path.join(res, 'typingcat.icns'), 'icon');
  write(path.join(app, 'Contents/MacOS/Electron'), 'exe');
  for (const file of ['LICENSE', 'LICENSES.chromium.html', 'version']) {
    write(path.join(res, 'electron-dist', file), version);
  }
  assert.equal(needs(), false);
  const license = path.join(res, 'electron-dist/LICENSES.chromium.html');
  fs.unlinkSync(license);
  assert.equal(needs(), true);
  write(license, 'license');
  write(meta, { ...local, electronArch: process.arch === 'arm64' ? 'x64' : 'arm64' });
  assert.equal(needs(), true);
  assert.equal(needsMacApp(root, app), true);
  write(meta, local);
  write(path.join(res, 'app/main.js'), JSON.stringify(path.join(root, '旧目录/src/boot.js')));
  assert.equal(needs(), true);
  write(meta, { ...local, name: 'other' });
  assert.throws(needs, /其他应用/);
  assert.equal(JSON.parse(fs.readFileSync(meta, 'utf8')).name, 'other');
});
