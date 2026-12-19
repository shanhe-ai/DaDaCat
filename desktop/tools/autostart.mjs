// 只操作当前项目。Mac 必须用哒哒猫自己的应用身份，不能把 node 或通用 Electron 注册为登录项。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { needsMacApp } from './shortcut-mac.mjs';
import { cliLanguage } from './cli-i18n.mjs';
import { translations } from '../src/i18n.js';
import { resultCodes } from '../src/autostart.js';

const filename = fileURLToPath(import.meta.url);
const root = path.dirname(path.dirname(filename));

export function configure(action, { platform = process.platform, run = spawnSync, needsApp = needsMacApp } = {}) {
  if (!['on', 'off', 'status'].includes(action)) return 'usage';
  if (platform !== 'win32' && platform !== 'darwin') return 'error';
  const mac = platform === 'darwin';
  const bundle = path.join(root, 'out/哒哒猫.app');
  const exe = mac ? path.join(bundle, 'Contents/MacOS/Electron') : path.join(root, 'node_modules/electron/dist/electron.exe');
  if (mac && needsApp(root, bundle)) return 'missing';
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dadacat-login-'));
  try {
    const env = { ...process.env, DADACAT_LOGIN_ACTION: action };
    for (const key of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH)$/i.test(key)) delete env[key];
    const args = ['--dadacat-login-item', '--user-data-dir=' + profile, '--disable-background-networking'];
    if (!mac) args.unshift(root);
    const result = run(exe, args, { cwd: root, env, windowsHide: true, stdio: 'ignore', timeout: 30000 });
    if (result.error || result.signal) return 'error';
    const state = Object.keys(resultCodes).find(key => resultCodes[key] === result.status);
    if ((action === 'on' && state === 'off') || (action === 'off' && state !== 'off')) return 'error';
    return state || 'error';
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === filename) {
  const lang = cliLanguage();
  const messages = translations[lang === 'zh' ? 'zh-CN' : lang].login;
  const action = process.argv[2] ?? 'status';
  let state;
  try { state = process.argv.length > 3 ? 'usage' : configure(action); }
  catch { state = 'error'; }
  if (state === 'on' || state === 'off') {
    console.log('[' + state + '] ' + messages[state]);
  } else {
    const key = state === 'error' ? (process.platform === 'darwin' ? 'macError' : 'winError') : state;
    console.error('[' + state + '] ' + [messages[key], messages[key + 'Help']].filter(Boolean).join(' '));
    process.exitCode = 1;
  }
}
