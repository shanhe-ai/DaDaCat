// Windows x64 CI 在 npm run setup 后单独运行。只在临时目录创建和检查快捷方式。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWindowsShortcut } from '../tools/shortcut-win.mjs';

assert.ok(process.platform === 'win32' && process.arch === 'x64', '请在 Windows x64 运行此验证。');
const root = fileURLToPath(new URL('../', import.meta.url));
const desktop = fs.mkdtempSync(path.join(os.tmpdir(), '哒哒猫 测试桌面-'));
const link = path.join(desktop, '哒哒猫.lnk');
function verify() {
  return createWindowsShortcut(root, (exe, args, options) => {
    // 在启动 Electron 前确认目标目录已隔离。
    assert.equal(options.env.TYPINGCAT_SHORTCUT_DEST, desktop);
    return spawnSync(exe, args, options);
  }, desktop);
}
try {
  assert.equal(verify(), 'created');
  const before = fs.readFileSync(link);
  assert.ok(before.length > 0);
  // 只有 Electron 回读文件，核对目标、工作目录、启动参数和图标都一致时才返回 exists。
  assert.equal(verify(), 'exists');
  assert.deepEqual(fs.readFileSync(link), before);
  console.log('Windows 快捷方式创建和回读通过，Electron 已载入键盘组件，未启用监听。');
} finally {
  fs.rmSync(desktop, { recursive: true, force: true, maxRetries: 3 });
}
