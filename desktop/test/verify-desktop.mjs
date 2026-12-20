// 在干净的源码环境运行。临时目录测试快捷方式和页面，只读查询自启，不启动真实桌宠。
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkPlatform } from '../tools/check-platform.mjs';
import { createMacShortcut } from '../tools/shortcut-mac.mjs';

checkPlatform(process.platform, process.arch, os.release(), process.versions.node);
const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-check-'));
const darwin = process.platform === 'darwin';
const fixture = path.join(fs.realpathSync.native(tmp), '测试 源码', 'desktop');
const dist = path.join(fixture, 'node_modules/electron/dist');
const app = path.join(fixture, 'out/哒哒猫.app');
const exe = darwin ? path.join(app, 'Contents/MacOS/Electron') : path.join(dist, 'electron.exe');
const render = path.join(root, 'test/render-check.cjs');
const setup = () => execFileSync(process.execPath, ['tools/setup-electron.mjs', '--desktop'], {
  cwd: fixture, stdio: 'inherit', windowsHide: true
});
try {
  // 不链接原项目的 node_modules，确保既不改动开发环境，也无法借用完整的 dist。
  const files = ['package.json', 'tools', 'icon', 'native', 'src',
    'node_modules/electron/package.json', 'node_modules/electron/checksums.json'];
  if (!darwin) files.push('node_modules/uiohook-napi', 'node_modules/node-gyp-build',
    'test/verify-windows.mjs', '../typingcat/index.html');
  for (const name of files) {
    fs.cpSync(path.join(root, name), path.join(fixture, name), { recursive: true });
  }
  setup();
  const notices = darwin ? path.join(app, 'Contents/Resources/electron-dist') : dist;
  for (const name of ['LICENSE', 'LICENSES.chromium.html', 'version']) {
    assert.ok(fs.statSync(path.join(notices, name)).size > 0);
  }
  if (darwin) {
    const desktop = path.join(tmp, '模拟桌面');
    fs.mkdirSync(desktop);
    const inode = fs.statSync(exe).ino;
    setup();
    assert.equal(fs.statSync(exe).ino, inode, '重复安装应保留有效应用');
    // 模拟文件损坏。签名无效时必须从校验过的归档重建。
    const icon = path.join(app, 'Contents/Resources/typingcat.icns');
    fs.writeFileSync(icon, 'broken');
    setup();
    assert.deepEqual(fs.readFileSync(icon), fs.readFileSync(path.join(fixture, 'icon/成品/哒哒猫.icns')));
    execFileSync(process.execPath, ['tools/make-dev-app.mjs'], { cwd: fixture });
    assert.ok(!fs.existsSync(dist), '安装和离线重建后应只有一份运行时');
    const arch = execFileSync('/usr/bin/lipo', ['-archs', exe], { encoding: 'utf8' }).trim();
    assert.equal(arch, process.arch === 'arm64' ? 'arm64' : 'x86_64');
    for (const helper of ['mac-keytap', 'mac-winpos']) {
      execFileSync('/bin/zsh', [path.join(fixture, 'native', helper, 'build.sh')]);
    }
    assert.equal(createMacShortcut(fixture, desktop), 'created');
    assert.equal(createMacShortcut(fixture, desktop), 'exists');
    assert.equal(fs.realpathSync(path.join(desktop, '哒哒猫.app')), app);
    execFileSync('codesign', ['--verify', '--deep', '--strict', app]);
    fs.mkdirSync(path.join(fixture, 'test'));
    fs.writeFileSync(path.join(fixture, 'test/entry.js'), 'require(' + JSON.stringify(render) + ');');
    console.log('Mac 单份运行时、离线重建、辅助程序、签名及临时快捷方式通过。');
  } else {
    const locales = fs.readdirSync(path.join(dist, 'locales'));
    for (const lang of ['en-US', 'en-GB', 'zh-CN', 'zh-TW', 'ja']) assert.ok(locales.includes(lang + '.pak'));
    assert.ok(!locales.includes('de.pak'));
    await import(pathToFileURL(path.join(fixture, 'test/verify-windows.mjs')).href);
  }

  // 以源码应用的身份验证 Electron 的真实回执，不登记或移除任何登录项。
  const login = execFileSync(process.execPath, [path.join(fixture, 'tools/autostart.mjs'), 'status'], {
    cwd: fixture, encoding: 'utf8', windowsHide: true, timeout: 45000
  });
  assert.match(login, /^\[(off|on)\]/);
  console.log('已验证系统登录项的只读查询。');

  const profile = path.join(tmp, 'profile');
  const env = { ...process.env, TYPINGCAT_RENDER_CHECK: profile };
  for (const key of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH)$/i.test(key)) delete env[key];
  const child = spawnSync(exe, [darwin ? '--desk-test' : render, '--user-data-dir=' + profile], {
    // 单步超时由页面检查控制。另设总时限，避免主进程完全卡死。
    cwd: root, windowsHide: true, stdio: 'inherit', timeout: 480000, env
  });
  const progress = path.join(tmp, 'render.log');
  if (fs.existsSync(progress)) console.log(fs.readFileSync(progress, 'utf8').trimEnd());
  if (child.error) throw child.error;
  assert.equal(child.status, 0, 'Electron 页面检查进程失败');
  assert.ok(fs.existsSync(path.join(tmp, 'verified')), '未收到页面检查的成功回执');
  console.log('三只猫载入、模拟按键、默认隐藏键帽和六个换猫方向均通过。');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 });
}
