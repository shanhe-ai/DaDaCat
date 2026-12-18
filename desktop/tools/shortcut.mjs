// 源码版桌面入口。仅在明确执行安装或补建命令时运行，日常启动不修改桌面。
import { t } from './cli-i18n.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createMacShortcut } from './shortcut-mac.mjs';
import { createWindowsShortcut } from './shortcut-win.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
function installShortcut() {
  const { values } = parseArgs({ options: { 'build-helpers': { type: 'boolean' } } });
  if (!fs.existsSync(path.join(root, 'src/boot.js')) || !fs.existsSync(path.join(root, '../typingcat/cats.json'))) {
    throw new Error(t('sourceMissing'));
  }
  if (process.platform === 'win32') return createWindowsShortcut(root);
  if (process.platform !== 'darwin') throw new Error(t('desktopRequired'));
  for (const helper of ['mac-keytap', 'mac-winpos']) {
    const folder = path.join(root, 'native', helper);
    if (values['build-helpers']) execFileSync('/bin/zsh', [path.join(folder, 'build.sh')], { stdio: 'inherit' });
    try { fs.accessSync(path.join(folder, helper), fs.constants.X_OK); }
    catch { throw new Error(t('macHelpersMissing')); }
  }
  return createMacShortcut(root);
}

try {
  const result = installShortcut();
  console.log(result === 'created' ? t('shortcutCreated') : t('shortcutExists'));
} catch (error) {
  const reason = ['EACCES', 'EPERM'].includes(error.code) ? t('desktopAccess') : error.message;
  console.error(t('shortcutFailed', { reason }));
  process.exitCode = 1;
}
