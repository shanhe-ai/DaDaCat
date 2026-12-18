// Windows 源码版。直接让 Electron 打开项目，无需终端和额外的脚本运行时。
import { t } from './cli-i18n.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// 只有助手明确报告结果才算成功。Electron 启动后直接退出（包括 0）不算完成。
const CREATED = 81, EXISTS = 82, CONFLICT = 83, FAILED = 84, NO_HOOK = 85;
const hookProblem = t('windowsHook');
const runtime = root => path.join(root, 'node_modules/electron/dist/electron.exe');
const icon = root => path.join(root, 'icon/成品/哒哒猫.ico');

function checkFiles(root) {
  const electron = path.join(root, 'node_modules/electron');
  const hook = path.join(root, 'node_modules/uiohook-napi');
  const files = [runtime(root), icon(root), path.join(root, 'src/boot.js'), path.join(root, '../typingcat/index.html')];
  let ready = false;
  try {
    const read = f => fs.readFileSync(f, 'utf8').trim();
    const pinned = JSON.parse(read(path.join(root, 'package.json'))).devDependencies.electron;
    ready = pinned && JSON.parse(read(path.join(electron, 'package.json'))).version === pinned &&
      read(path.join(electron, 'path.txt')) === 'electron.exe' && files.every(f => fs.lstatSync(f).isFile());
  } catch { /* 不回显用户目录 */ }
  if (!ready) throw new Error(t('windowsFilesMissing'));
  try {
    const binaries = fs.readdirSync(path.join(hook, 'prebuilds/win32-x64'), { withFileTypes: true });
    if (fs.lstatSync(path.join(hook, 'package.json')).isFile() &&
        binaries.some(f => f.isFile() && f.name.endsWith('.node'))) return;
  } catch { /* 缺失时只报告组件名 */ }
  throw new Error(hookProblem);
}

// shell.writeShortcutLink 的 create 操作会覆盖同名文件。先写到专用临时目录，
// 回读核对后独占复制。现有快捷方式只读属性，不执行，也不替换符号链接。
export function installWindowsLink(root, desktop, work, shell, load = createRequire(import.meta.url)) {
  if (!path.isAbsolute(desktop) || !fs.statSync(desktop).isDirectory()) return FAILED;
  // 让 Electron 自己加载原生组件，避免磁盘上有文件却无法使用。只检查接口，不启动监听。
  try {
    const { uIOhook } = load('uiohook-napi');
    if (!['on', 'off', 'start', 'stop'].every(key => typeof uIOhook?.[key] === 'function')) return NO_HOOK;
  } catch { return NO_HOOK; }
  const link = path.join(desktop, '哒哒猫.lnk');
  const details = { target: runtime(root), cwd: root, args: '"' + root + '"', icon: icon(root), iconIndex: 0, description: '哒哒猫' };
  function matches(file) {
    const data = shell.readShortcutLink(file);
    return ['target', 'cwd', 'icon'].every(k => path.isAbsolute(data[k]) && path.relative(data[k], details[k]) === '') &&
      data.args === details.args && data.iconIndex === details.iconIndex;
  }
  const previous = fs.lstatSync(link, { throwIfNoEntry: false });
  if (previous) {
    try { if (previous.isFile() && matches(link)) return EXISTS; } catch { /* 非快捷方式或内容无法识别 */ }
    return CONFLICT;
  }
  // 资源管理器会隐藏快捷方式及部分文件的扩展名，避免出现两个「哒哒猫」。
  if (['哒哒猫', '哒哒猫.exe', '哒哒猫.url'].some(name =>
    fs.lstatSync(path.join(desktop, name), { throwIfNoEntry: false }))) return CONFLICT;
  const draft = path.join(work, 'DaDaCat.lnk');
  if (!shell.writeShortcutLink(draft, 'create', details) || !matches(draft)) return FAILED;
  try {
    fs.copyFileSync(draft, link, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    return error.code === 'EEXIST' ? CONFLICT : FAILED;
  }
  return CREATED;
}

// 安装时显式选择用户桌面。CI 指定临时目录，缺失参数时直接失败，不回退到桌面。
// 不调用 src/boot.js，不创建窗口，不读取哒哒猫设置。
if (process.versions.electron && process.platform === 'win32' && process.env.TYPINGCAT_SHORTCUT_WORK) {
  const { app, shell } = createRequire(import.meta.url)('electron');
  app.whenReady().then(() => {
    const dest = process.env.TYPINGCAT_SHORTCUT_DEST;
    const desktop = dest === 'current' ? app.getPath('desktop') : dest;
    app.exit(installWindowsLink(process.cwd(), desktop, process.env.TYPINGCAT_SHORTCUT_WORK, shell));
  }).catch(() => app.exit(FAILED));
}

export function createWindowsShortcut(root, run = spawnSync, desktop = 'current') {
  root = path.resolve(root);
  checkFiles(root);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-link-'));
  try {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|TYPINGCAT_SHORTCUT_(WORK|DEST))$/i.test(k)) delete env[k];
    env.TYPINGCAT_SHORTCUT_WORK = work;
    env.TYPINGCAT_SHORTCUT_DEST = desktop;
    const result = run(runtime(root), [fileURLToPath(import.meta.url), '--user-data-dir=' + path.join(work, 'profile')], {
      cwd: root, env, windowsHide: true, stdio: 'ignore', timeout: 30000
    });
    if (result.error) throw new Error(t('windowsTimeout'));
    if (result.status === CREATED) return 'created';
    if (result.status === EXISTS) return 'exists';
    if (result.status === NO_HOOK) throw new Error(hookProblem);
    if (result.status === CONFLICT) throw new Error(t('windowsConflict'));
    if (result.status === FAILED) throw new Error(t('windowsLinkFailed'));
    throw new Error(t('windowsExit', { code: result.status }));
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
