// 在干净的源码环境运行。临时目录测试快捷方式和页面，只读查询自启，不启动真实桌宠。
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlatform } from '../tools/check-platform.mjs';
import { createMacShortcut } from '../tools/shortcut-mac.mjs';

checkPlatform(process.platform, process.arch, os.release(), process.versions.node);
const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-check-'));
const darwin = process.platform === 'darwin';
const fixture = darwin ? path.join(tmp, '测试 源码') : root;
try {
  if (darwin) {
    const desktop = path.join(tmp, '模拟桌面');
    fs.mkdirSync(fixture);
    fs.mkdirSync(desktop);
    for (const name of ['package.json', 'tools', 'icon', 'native', 'src']) {
      fs.cpSync(path.join(root, name), path.join(fixture, name), { recursive: true });
    }
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'));
    for (const helper of ['mac-keytap', 'mac-winpos']) {
      execFileSync('/bin/zsh', [path.join(fixture, 'native', helper, 'build.sh')]);
    }
    assert.equal(createMacShortcut(fixture, desktop), 'created');
    assert.equal(createMacShortcut(fixture, desktop), 'exists');
    const app = fs.realpathSync(path.join(desktop, '哒哒猫.app'));
    assert.equal(app, fs.realpathSync(path.join(fixture, 'out/哒哒猫.app')));
    execFileSync('codesign', ['--verify', '--deep', '--strict', app]);
    console.log('Mac 辅助程序、源码版签名及临时快捷方式通过。');
  } else {
    await import('./verify-windows.mjs');
  }

  // 以源码应用的身份验证 Electron 的真实回执，不登记或移除任何登录项。
  const login = execFileSync(process.execPath, [path.join(fixture, 'tools/autostart.mjs'), 'status'], {
    cwd: fixture, encoding: 'utf8', windowsHide: true, timeout: 45000
  });
  assert.match(login, /^\[(off|on)\]/);
  console.log('已验证系统登录项的只读查询。');

  const exe = path.join(root, 'node_modules/electron/dist', darwin ? 'Electron.app/Contents/MacOS/Electron' : 'electron.exe');
  const profile = path.join(tmp, 'profile');
  const env = { ...process.env, TYPINGCAT_RENDER_CHECK: profile };
  for (const key of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH)$/i.test(key)) delete env[key];
  const child = spawnSync(exe, [path.join(root, 'test/render-check.cjs'), '--user-data-dir=' + profile], {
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
