// 不下载依赖，不访问用户桌面。临时源码目录刻意缺少启动文件和依赖。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('命令行语言接受地区、编码和脚本后缀，按终端优先级解析，未知语言回退英语', async () => {
  const { cliLanguage } = await import('../tools/cli-i18n.mjs');
  const env = { LANG: 'zh-Hans-CN', LC_MESSAGES: 'ja_JP.UTF-8', LC_ALL: 'en_US.UTF-8' };
  assert.equal(cliLanguage({ ...env, DADACAT_LANG: ' ZH-CN ' }), 'zh');
  assert.equal(cliLanguage({ ...env, DADACAT_LANG: 'auto' }), 'en');
  assert.equal(cliLanguage({ ...env, LC_ALL: '' }), 'ja');
  assert.equal(cliLanguage({ LANG: env.LANG }), 'zh');
  assert.equal(cliLanguage({}, 'ja-JP'), 'ja');
  for (const lang of ['de_DE', 'C.UTF-8', 'POSIX', 'japanese', '__proto__']) {
    assert.equal(cliLanguage({ DADACAT_LANG: lang, LANG: 'ja_JP' }), 'en');
  }
});

test('DADACAT_LANG 优先于桌面端语言变量，auto 跟随终端语言', async () => {
  const { cliLanguage } = await import('../tools/cli-i18n.mjs');
  const env = { LANG: 'en', TYPINGCAT_LANG: 'ja' };
  assert.equal(cliLanguage(env), 'ja');
  assert.equal(cliLanguage({ ...env, DADACAT_LANG: 'zh-CN' }), 'zh');
  assert.equal(cliLanguage({ ...env, DADACAT_LANG: 'auto' }), 'en');
});

test('终端文案的三种语言覆盖相同变量，启动回执和命令名保持一致', async () => {
  const { messages, t } = await import('../tools/cli-i18n.mjs');
  const placeholders = s => (s.match(/\{\w+\}/g) || []).sort();
  for (const [key, row] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(row).sort(), ['en', 'ja', 'zh'], key);
    for (const value of Object.values(row)) {
      assert.ok(value.trim(), key);
      assert.deepEqual(placeholders(value), placeholders(row.en), key);
    }
  }
  for (const key of ['ready', 'off', 'permission', 'pending', 'hook-error', 'assets', 'existing', 'failed', 'timeout']) {
    assert.ok(Object.hasOwn(messages, key), key);
  }
  for (const lang of ['zh', 'en', 'ja']) {
    assert.match(messages.electronMissing[lang], /npm ci --include=dev --ignore-scripts/);
    assert.match(messages.shortcutCreated[lang], /哒哒猫/);
    assert.match(messages.shortcutExists[lang], /哒哒猫/);
  }
  const file = 'test/{name} $& ねこ/哒哒猫.app';
  assert.ok(t('macBuilt', { path: file }).includes(file));
});

test('缺少源码、Electron 依赖时，各平台均用选定语言提供操作建议并返回失败', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.copyFileSync(path.join(__dirname, '../package.json'), path.join(root, 'package.json'));
  fs.cpSync(path.join(__dirname, '../tools'), path.join(root, 'tools'), { recursive: true });
  // 不回退到临时目录上层可能已有的 Electron 包。
  const electron = path.join(root, 'node_modules/electron');
  fs.mkdirSync(electron, { recursive: true });
  fs.writeFileSync(path.join(electron, 'package.json'), JSON.stringify({ exports: { './checksums.json': './missing.json' } }));
  for (const [lang, platform, missing, shortcut] of [
    ['zh-CN', /系统|桌面快捷方式/, /缺少 Electron/, /桌面入口未就绪/],
    ['en', /OS|Desktop shortcuts/, /Electron is missing/, /Desktop shortcut unavailable/],
    ['ja', /バージョン|ショートカット/, /Electron が見つかりません/, /デスクトップショートカットを準備できませんでした/],
  ]) {
    const run = name => spawnSync(process.execPath, [path.join(root, 'tools', name + '.mjs')], {
      cwd: root, timeout: 5000, encoding: 'utf8', env: { ...process.env, DADACAT_LANG: lang, NODE_PATH: '' }
    });
    const check = run('check-platform');
    assert.match(check.stdout + check.stderr, platform);
    const link = run('shortcut');
    assert.equal(link.status, 1);
    assert.match(link.stderr, shortcut);
    for (const command of ['fetch-electron', 'setup-electron']) {
      const result = run(command);
      assert.equal(result.status, 1);
      assert.match(result.stderr, missing);
      assert.match(result.stderr, /npm ci --include=dev --ignore-scripts/);
    }
  }
});
