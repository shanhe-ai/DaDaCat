// npm run setup 保留完整的开发运行时。普通用户通过 setup:desktop 使用精简路径。
// 交叉解压仍支持 --platform darwin --arch x64 --out <新目录>。
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { t } from './cli-i18n.mjs';
import { checkPlatform } from './check-platform.mjs';
import { buildDirectory } from './output.mjs';
import { verifiedArchive, extractArchive } from './electron-archive.mjs';
import { trimWindowsLocales } from './runtime-locales.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electron = path.join(root, 'node_modules/electron');
const { values: { platform = process.platform, arch = process.arch, out, desktop } } = parseArgs({
  options: { platform: { type: 'string' }, arch: { type: 'string' }, out: { type: 'string' }, desktop: { type: 'boolean' } }
});
if (desktop) {
  if (out !== undefined || platform !== process.platform || arch !== process.arch) throw new Error(t('localRuntimeOnly'));
  checkPlatform(platform, arch, os.release(), process.versions.node);
}
const { name, zip } = verifiedArchive(root, platform, arch);
if (desktop && platform === 'darwin') {
  const { needsMacApp } = await import('./shortcut-mac.mjs');
  const { buildMacApp } = await import('./make-dev-app.mjs');
  const app = path.join(root, 'out/哒哒猫.app');
  const rebuild = needsMacApp(root, app, { desktop: true }) ||
    spawnSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'ignore' }).status !== 0;
  if (rebuild) buildMacApp({ zip });
  console.log(t('macRuntimeReady', { name, path: app }));
} else {
  const exe = platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : platform === 'win32' ? 'electron.exe' : 'electron';
  const dest = buildDirectory(path.join(electron, 'dist'), out, exe, temp => {
    extractArchive(zip, temp);
    if (desktop && platform === 'win32') trimWindowsLocales(temp);
  });
  if (out === undefined) fs.writeFileSync(path.join(electron, 'path.txt'), exe);
  console.log(t('cacheExtracted', { name, path: dest }));
}
