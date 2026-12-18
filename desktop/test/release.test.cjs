// node --test desktop/test/release.test.cjs
// 只使用临时目录里的占位文件，不运行 Electron、安装器或任何打包工具。
'use strict';
process.env.DADACAT_LANG = 'zh-CN'; // 固定本文件的错误消息断言。其他语言见 cli-i18n.test.cjs。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Script } = require('node:vm');
const pkg = require('../package.json');
const lock = require('../package-lock.json');

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('哒哒猫的系统显示名、三语标题和图标一致，保留原有应用数据标识', () => {
  const { translations } = require('../src/i18n');
  assert.equal(pkg.name, 'typingcat-desktop');
  assert.equal(pkg.name, lock.packages[''].name);
  assert.equal(pkg.productName, '哒哒猫');
  assert.equal(translations['zh-CN'].title, pkg.productName);
  for (const language of ['en', 'ja']) assert.equal(translations[language].title, 'DaDaCat');
  for (const suffix of ['.icns', '.ico', '-1024.png']) {
    assert.ok(fs.statSync(path.join(__dirname, '../icon/成品', pkg.productName + suffix)).isFile());
  }
});

test('桌面版、依赖锁、打包器与 Windows 启动脚本使用同一版本', async () => {
  const { NAME, VERSION, ELECTRON, ZIP_NAME, SETUP_NAME } = await import('../pack/release.mjs');
  const { LAUNCHER } = await import('../pack/win.mjs');
  assert.equal(NAME, pkg.productName);
  for (const version of [VERSION, lock.version, lock.packages[''].version]) assert.equal(version, pkg.version);
  assert.equal(ELECTRON, lock.packages['node_modules/electron'].version);
  assert.equal(ZIP_NAME, NAME + '-' + VERSION + '-Windows.zip');
  assert.equal(SETUP_NAME, NAME + '-' + VERSION + '-Windows-安装程序.exe');
  assert.ok(LAUNCHER.includes('const VERSION = ' + JSON.stringify(VERSION)));
  new Script(LAUNCHER); // 只检查语法
});

test('Windows 启动诊断保留错误类别，日志和弹窗不泄露本机路径、输入或报错原文', async () => {
  const { LAUNCHER } = await import('../pack/win.mjs');
  const { EventEmitter } = require('node:events');
  const logs = [], dialogs = [];
  const app = Object.assign(new EventEmitter(), {
    getPath: () => 'private-folder', exit() {}, hasSingleInstanceLock: () => true, whenReady: () => Promise.resolve(),
  });
  const ipcMain = new EventEmitter(), wc = new EventEmitter();
  const proc = Object.assign(new EventEmitter(), {
    versions: { electron: '43' }, platform: 'win32', arch: 'x64', execPath: 'private-folder\\DaDaCat.exe',
  });
  const modules = {
    electron: { app, ipcMain, dialog: { showErrorBox: (...args) => dialogs.push(args.join(' ')) } },
    'node:fs': { mkdirSync() {}, statSync: () => ({ size: 0 }), appendFileSync: (_, line) => logs.push(line) },
    'node:path': path.win32, 'node:module': { _load() {} }, './desktop/src/boot.js': {},
  };
  new Script(LAUNCHER).runInNewContext({
    require: (k) => modules[k], process: proc, setTimeout: () => ({ unref() {} }),
  });
  const secret = 'private-value', error = Object.assign(new Error(secret), { code: 'ENOENT' });
  app.emit('browser-window-created', {}, Object.assign(new EventEmitter(), { webContents: wc }));
  wc.emit('preload-error', {}, secret, error);
  wc.emit('did-fail-load', {}, -105, secret, secret);
  wc.emit('console-message', { level: 'error', message: secret });
  proc.emit('unhandledRejection', { code: secret, message: secret });
  proc.emit('uncaughtException', error);
  ipcMain.emit('desk:ready', {}, { ok: true, cat: secret });
  await Promise.resolve();
  assert.match(logs.join(''), /ENOENT/);
  assert.match(logs.join(''), /-105/);
  assert.match(logs.join(''), /未知错误/);
  assert.match(dialogs.join(''), /ENOENT/);
  assert.doesNotMatch([...logs, ...dialogs].join(''), /private-value|private-folder/);
});

test('安装包附三份项目许可，保留第三方许可和内置音频署名', async (t) => {
  const { copyProjectLicenses } = await import('../pack/release.mjs');
  const dir = scratch(t);
  fs.writeFileSync(path.join(dir, 'Electron-LICENSE.txt'), 'third-party');
  copyProjectLicenses(dir);
  for (const file of ['LICENSE', '素材许可.md', '第三方许可.md']) {
    assert.deepEqual(fs.readFileSync(path.join(dir, file)), fs.readFileSync(path.resolve(__dirname, '../..', file)));
  }
  assert.equal(fs.readFileSync(path.join(dir, 'Electron-LICENSE.txt'), 'utf8'), 'third-party');
  const sounds = path.resolve(__dirname, '../../typingcat/assets-sound');
  const credits = fs.readFileSync(path.join(sounds, '许可清单.md'), 'utf8');
  for (const filename of fs.readdirSync(sounds).filter(f => /\.(m4a|wav|ogg|mp3)$/i.test(f))) {
    assert.ok(credits.includes(filename), filename + ' 缺少来源说明');
  }
  for (const credit of ['Zabuhailo', 'CC0', 'Mysid', 'Public domain', 'AI 生成', 'CC BY-NC 4.0']) {
    assert.ok(credits.includes(credit), credit);
  }
});

test('源码检查和安装包排除本机配置、环境变量及日志，保留公开示例', async () => {
  const { isPrivateFile } = await import('../pack/pick.mjs');
  for (const name of ['.env', 'desktop/src/.env.local', 'typingcat/assets-v6/本机设置.json', 'ledger.json',
    'logs/typingcat-log.txt', 'typingcat-log.old.txt', 'assets/IMG_0000.HEIC', 'files/credentials.json',
    'user/.npmrc', 'debug.log.1', 'crash.dmp', 'keys/test.pem', 'cert.pfx', 'user/id_ed25519']) {
    assert.equal(isPrivateFile(name), true, name);
  }
  for (const name of ['.env.example', 'typingcat/cats.json']) {
    assert.equal(isPrivateFile(name), false, name);
  }
});

test('源码检查拦截个人目录、凭据和历史用量，错误只报告位置和类别', async () => {
  const { checkPublicText } = await import('../../scripts/privacy.mjs');
  const fake = 'test-only';
  for (const content of [
    ['', 'Users', fake, 'x'].join('/'), ['C:', 'Users', fake, 'x'].join('\\'),
    JSON.stringify({ project_id: fake }), 'ghp_' + 'x'.repeat(36),
    'https://example.invalid/?' + 'access_token=' + fake,
    String(1) + ' 积分', String(1) + ' credit',
  ]) {
    assert.throws(() => checkPublicText('test.md', 'ok\n' + content),
      e => e.message.startsWith('test.md 第 2 行') && !e.message.includes(content) && !e.message.includes(fake));
  }
  checkPublicText('test.json', JSON.stringify({ project_id: '' }));
  checkPublicText('test.md', 'macOS 13 及以上，在 ~/Library 下查找设置');
});

test('在下载前检查本机操作系统、Node.js 和架构', async () => {
  const { checkPlatform } = await import('../tools/check-platform.mjs');
  for (const arch of ['x64', 'arm64']) {
    assert.throws(() => checkPlatform('darwin', arch, '21.6.0', '24.16.0'), /macOS 13/);
    checkPlatform('darwin', arch, '22.0.0', '22.12.0');
  }
  checkPlatform('win32', 'x64', '10.0.26200', '24.16.0');
  assert.throws(() => checkPlatform('win32', 'ia32', '10.0.26200', '24.16.0'), /x64/);
  assert.throws(() => checkPlatform('win32', 'x64', '10.0.26200', '22.11.0'), /Node.js/);
  assert.throws(() => checkPlatform('linux', 'x64', '6.8.0', '24.16.0'), /桌面快捷方式/);
});

test('Electron 缓存脚本核对指定平台，缺少校验值时不会尝试下载', t => {
  const { spawnSync } = require('node:child_process');
  const dir = scratch(t);
  function write(name, source) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source);
  }
  const name = 'electron-v' + pkg.devDependencies.electron + '-darwin-x64.zip';
  write('package.json', JSON.stringify(pkg));
  for (const f of ['fetch-electron.mjs', 'cli-i18n.mjs']) write('tools/' + f, fs.readFileSync(path.join(__dirname, '../tools', f)));
  write('node_modules/electron/checksums.json', JSON.stringify({ [name]: 'a'.repeat(64) }));
  write('node_modules/@electron/get/index.js', 'exports.downloadArtifact = async o => console.log(JSON.stringify(o))');
  const run = arch => spawnSync(process.execPath, ['tools/fetch-electron.mjs', '--platform', 'darwin', '--arch', arch],
    { cwd: dir, encoding: 'utf8' });
  const good = run('x64');
  assert.equal(good.status, 0);
  assert.deepEqual(JSON.parse(good.stdout.split('\n')[0]), {
    version: pkg.devDependencies.electron, platform: 'darwin', arch: 'x64',
    artifactName: 'electron', checksums: { [name]: 'a'.repeat(64) }
  });
  const bad = run('arm64');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /校验值/);
  assert.equal(bad.stdout, '');
  fs.unlinkSync(path.join(dir, 'node_modules/electron/checksums.json'));
  const missing = run('x64');
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /--include=dev/);
  assert.equal(missing.stdout, '');
});

test('自定义输出只允许新目录，默认目录重做失败时保留旧内容', async (t) => {
  const { buildDirectory } = await import('../tools/output.mjs');
  const dir = scratch(t), dist = path.join(dir, 'dist'), custom = path.join(dir, 'new');
  const build = (target) => fs.writeFileSync(path.join(target, 'app'), 'v1');
  fs.writeFileSync(path.join(dir, 'private.txt'), 'keep');
  assert.throws(() => buildDirectory(dist, dir, 'app', build), /输出位置已被占用/);
  assert.throws(() => buildDirectory(dir, undefined, 'app', build), /输出位置已被占用/);
  assert.equal(fs.readFileSync(path.join(dir, 'private.txt'), 'utf8'), 'keep');
  buildDirectory(dist, custom, 'app', build);
  assert.throws(() => buildDirectory(dist, custom, 'app', build), /输出位置已被占用/);
  buildDirectory(dist, undefined, 'app', build);
  assert.throws(() => buildDirectory(dist, dist, 'app', build), /输出位置已被占用/);
  assert.throws(() => buildDirectory(dist, undefined, 'app', () => {}), /缺少/);
  assert.equal(fs.readFileSync(path.join(dist, 'app'), 'utf8'), 'v1');
  buildDirectory(dist, undefined, 'app', (to) => fs.writeFileSync(path.join(to, 'app'), 'v2'));
  assert.equal(fs.readFileSync(path.join(dist, 'app'), 'utf8'), 'v2');
});

test('跨平台重打保留有效校验，单打 ZIP 不删 EXE，失败不覆盖原成品', async (t) => {
  const { publishArtifacts, NAME, VERSION, SETUP_NAME, ZIP_NAME } = await import('../pack/release.mjs');
  const out = scratch(t), dmg = NAME + '-' + VERSION + '-苹果芯片.dmg';
  const read = (name) => fs.readFileSync(path.join(out, name), 'utf8');
  const generate = (files) => publishArtifacts(out, (dir) => {
    for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes);
    return Object.keys(files);
  });
  generate({ [SETUP_NAME]: 'setup', [ZIP_NAME]: 'zip1' });
  generate({ [dmg]: 'mac' });
  for (const name of [SETUP_NAME, ZIP_NAME, dmg]) {
    assert.ok(read('校验.txt').includes(name + '\n'));
    assert.ok(read('校验.txt').includes(crypto.createHash('sha256').update(read(name)).digest('hex')));
  }
  generate({ [ZIP_NAME]: 'zip2' });
  assert.equal(read(SETUP_NAME), 'setup');
  assert.equal(read(ZIP_NAME), 'zip2');
  const valid = read('校验.txt');
  assert.ok(!valid.includes(SETUP_NAME));
  assert.ok(valid.includes(dmg));
  assert.throws(() => generate({ [ZIP_NAME]: 'zip3', [SETUP_NAME]: '' }), /缺少完整/);
  assert.equal(read('校验.txt'), valid);
  assert.equal(read(ZIP_NAME), 'zip2');
  assert.equal(read(SETUP_NAME), 'setup');
  fs.writeFileSync(path.join(out, dmg), 'changed');
  generate({ [ZIP_NAME]: 'zip4' });
  assert.ok(!read('校验.txt').includes(dmg));
});

test('Windows 升级和卸载不递归删除目录，卸载只列出包内文件', async (t) => {
  const { nsisScript } = await import('../pack/win.mjs');
  const dir = scratch(t);
  fs.mkdirSync(path.join(dir, 'resources', 'app'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'resources', 'app', '程序.js'), '');
  const nsi = nsisScript(dir, 'test.exe', 42);
  assert.ok(nsi.includes('VIProductVersion "' + pkg.version + '.0"'));
  assert.ok(nsi.includes('“显示按键”默认关闭'));
  assert.ok(nsi.includes('InstallDir "$LOCALAPPDATA\\Programs\\DaDaCat"'));
  assert.ok(nsi.includes('CreateShortCut "$DESKTOP\\哒哒猫.lnk" "$INSTDIR\\DaDaCat.exe"'));
  assert.ok(nsi.includes('StrCmp $0 "$INSTDIR" install_here'));
  assert.ok(nsi.indexOf('install_here:') < nsi.indexOf('SetOutPath "$INSTDIR"'));
  assert.ok(nsi.includes('StrCmp $0 "$INSTDIR" validated'));
  assert.doesNotMatch(nsi, /RMDir\s+\/r\b/i);
  const del = nsi.indexOf('Delete "$INSTDIR\\resources\\app\\程序.js"');
  const sub = nsi.indexOf('RMDir "$INSTDIR\\resources\\app"');
  const parent = nsi.indexOf('RMDir "$INSTDIR\\resources"');
  assert.ok(del >= 0 && sub > del && parent > sub);
});
