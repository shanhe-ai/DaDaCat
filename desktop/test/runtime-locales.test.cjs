'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dadacat-locales-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dist = path.join(tmp, '临时 Electron');
  const dir = path.join(dist, 'locales');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['en-US.pak', 'zh-CN.pak', 'ja.pak', 'de.pak']) fs.writeFileSync(path.join(dir, name), name);
  return { tmp, dist, dir };
}

test('仅移除已知的其他 Chromium 语言包，保留三语、未知资源和许可，按文件长度计数', async t => {
  const { trimWindowsLocales } = await import('../tools/runtime-locales.mjs');
  const { dist, dir } = fixture(t);
  const keep = ['en-GB.pak', 'zh-TW.pak', 'custom.pak', 'xx.pak', 'fr.pak.bak', 'LICENSE'];
  for (const name of keep) fs.writeFileSync(path.join(dir, name), name);
  fs.writeFileSync(path.join(dir, 'es-419.pak'), '猫');
  fs.writeFileSync(path.join(dist, 'fr.pak'), 'outside');
  fs.mkdirSync(path.join(dir, 'it.pak'));
  fs.writeFileSync(path.join(dir, 'it.pak', 'fr.pak'), 'nested');
  assert.deepEqual(trimWindowsLocales(dist), { files: 2, bytes: Buffer.byteLength('de.pak猫') });
  assert.deepEqual(fs.readdirSync(dir).sort(), [...keep, 'en-US.pak', 'zh-CN.pak', 'ja.pak', 'it.pak'].sort());
  assert.equal(fs.readFileSync(path.join(dist, 'fr.pak'), 'utf8'), 'outside');
  assert.equal(fs.readFileSync(path.join(dir, 'it.pak', 'fr.pak'), 'utf8'), 'nested');
  assert.deepEqual(trimWindowsLocales(dist), { files: 0, bytes: 0 });
});

test('必需语言包缺失、为空或目录冒充文件时，在精简之前就停止', async t => {
  const { trimWindowsLocales } = await import('../tools/runtime-locales.mjs');
  for (const name of ['en-US.pak', 'zh-CN.pak', 'ja.pak']) {
    const { dist, dir } = fixture(t);
    const file = path.join(dir, name);
    fs.unlinkSync(file);
    assert.throws(() => trimWindowsLocales(dist), /locales\//);
    fs.writeFileSync(file, '');
    assert.throws(() => trimWindowsLocales(dist), /locales\//);
    fs.unlinkSync(file);
    fs.mkdirSync(file);
    assert.throws(() => trimWindowsLocales(dist), /locales\//);
    assert.ok(fs.existsSync(path.join(dir, 'de.pak')));
  }
});

test('不进入链接目录，不移除链接文件', async t => {
  const { trimWindowsLocales } = await import('../tools/runtime-locales.mjs');
  const { tmp, dist, dir } = fixture(t);
  const linkDir = (to, link) => fs.symlinkSync(to, link, process.platform === 'win32' ? 'junction' : 'dir');
  const other = path.join(tmp, 'other');
  fs.mkdirSync(other);
  linkDir(dir, path.join(other, 'locales'));
  linkDir(dist, path.join(tmp, 'alias'));
  assert.throws(() => trimWindowsLocales(other), /locales/);
  assert.throws(() => trimWindowsLocales(path.join(tmp, 'alias')), /locales/);
  fs.linkSync(path.join(dir, 'de.pak'), path.join(tmp, 'shared'));
  const link = path.join(dir, 'fr.pak');
  if (process.platform === 'win32') {
    // 普通用户也能创建目录联接，不要求开发者模式或管理员权限。
    const target = path.join(tmp, 'target');
    fs.mkdirSync(target);
    linkDir(target, link);
  } else {
    fs.symlinkSync(path.join(tmp, 'shared'), link);
  }
  assert.deepEqual(trimWindowsLocales(dist), { files: 0, bytes: 0 });
  assert.equal(fs.lstatSync(path.join(dir, 'de.pak')).nlink, 2);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
});
