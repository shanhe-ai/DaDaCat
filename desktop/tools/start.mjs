// npm start 等待本次启动的页面回执。终端退出后，桌宠独立运行。
import { t } from './cli-i18n.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { needsMacApp } from './shortcut-mac.mjs';

const filename = fileURLToPath(import.meta.url);
const statuses = new Set(['ready', 'off', 'permission', 'pending', 'hook-error', 'assets', 'existing', 'failed', 'timeout']);

export async function launch(root, { platform = process.platform, open = spawnSync, run = spawn,
  build = execFileSync, needsBuild = needsMacApp, timeout = 30000 } = {}) {
  const output = path.join(root, 'out');
  fs.mkdirSync(output, { recursive: true });
  const folder = fs.mkdtempSync(path.join(output, '.start-'));
  const flag = '--typingcat-start=' + folder.slice(-6);
  let exited = false;
  try {
    if (platform === 'darwin') {
      const app = path.join(output, '哒哒猫.app');
      if (needsBuild(root, app)) build(process.execPath, [path.join(root, 'tools/make-dev-app.mjs')], { stdio: 'ignore' });
      // 由系统打开 .app 保留应用自己的输入监控权限。-n 让已有实例也经过单实例锁检查。
      const result = open('/usr/bin/open', ['-n', app, '--args', flag], { stdio: 'ignore', timeout: 10000 });
      if (result.error || result.status !== 0) return 'failed';
    } else {
      const exe = path.join(root, 'node_modules/electron/dist', platform === 'win32' ? 'electron.exe' : 'electron');
      const child = run(exe, [root, flag], { detached: true, stdio: 'ignore' });
      child.once('error', () => { exited = true; });
      child.once('exit', () => { exited = true; });
      child.unref();
    }
    const file = path.join(folder, 'status');
    const deadline = Date.now() + timeout;
    for (;;) {
      const status = fs.existsSync(file) && fs.readFileSync(file, 'utf8');
      if (status === 'existing') return status;
      if (exited) return 'failed';
      if (status) return statuses.has(status) ? status : 'failed';
      if (Date.now() >= deadline) return 'timeout';
      await delay(100);
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === filename) {
  const status = await launch(path.resolve(path.dirname(filename), '..')).catch(() => 'failed');
  if (['ready', 'off', 'permission', 'pending'].includes(status)) console.log(t(status));
  else { console.error(t(status)); process.exitCode = 1; }
}
