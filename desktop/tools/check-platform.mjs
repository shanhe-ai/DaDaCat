// 仅使用 Node 内置模块，可在下载依赖之前运行。交叉下载用的 fetch:electron 不限宿主平台。
import { t } from './cli-i18n.mjs';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function checkPlatform(platform, arch, kernel, nodeVersion) {
  const [major, minor] = nodeVersion.split('.').map(Number);
  if (!(major > 22 || (major === 22 && minor >= 12))) throw new Error(t('nodeRequired'));
  const release = Number(kernel.split('.')[0]);
  if (platform === 'darwin') {
    // macOS 13 对应 Darwin 22。直接读内核版本，兼容后续 macOS 的版本号变化。
    if (!(release >= 22) || !['arm64', 'x64'].includes(arch)) throw new Error(t('macRequired'));
  } else if (platform === 'win32') {
    if (!(release >= 10) || arch !== 'x64') throw new Error(t('windowsRequired'));
  } else {
    throw new Error(t('desktopRequired'));
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    checkPlatform(process.platform, process.arch, os.release(), process.versions.node);
    console.log(t('platformReady'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
