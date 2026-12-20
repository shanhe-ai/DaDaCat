import { t } from './cli-i18n.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const inspect = file => fs.lstatSync(file, { throwIfNoEntry: false });

function userDesktop() {
  // 只查询当前用户的桌面位置，无需控制访达。
  const script = 'ObjC.import("Foundation"); ObjC.unwrap($.NSFileManager.defaultManager.URLsForDirectoryInDomains($.NSDesktopDirectory,$.NSUserDomainMask).firstObject.path)';
  const dir = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], { encoding: 'utf8' }).trimEnd();
  if (!path.isAbsolute(dir) || !fs.statSync(dir).isDirectory()) throw new Error(t('macDesktopMissing'));
  return dir;
}

export function needsMacApp(root, app, { desktop = false } = {}) {
  const existing = inspect(app);
  if (!existing) return true;
  const resources = path.join(app, 'Contents/Resources');
  const entry = path.join(resources, 'app/main.js');
  const manifest = path.join(resources, 'app/package.json');
  const local = existing.isDirectory() && inspect(entry)?.isFile() && inspect(manifest)?.isFile()
    && JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (local?.name !== 'typingcat-desktop' || local.main !== 'main.js' || local.productName !== '哒哒猫') {
    throw new Error(t('macOtherApp'));
  }
  // 依赖升级时替换旧外壳，正常补建快捷方式时保留已有签名。
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (desktop && (!local.electronArch || ['LICENSE', 'LICENSES.chromium.html', 'version']
    .some(file => !inspect(path.join(resources, 'electron-dist', file))?.isFile()))) return true;
  return local.electronVersion !== pkg.devDependencies.electron || local.version !== pkg.version ||
    (local.electronArch !== undefined && local.electronArch !== process.arch) ||
    !inspect(path.join(resources, 'typingcat.icns'))?.isFile() ||
    !inspect(path.join(app, 'Contents/MacOS/Electron'))?.isFile() ||
    !fs.readFileSync(entry, 'utf8').includes(JSON.stringify(path.join(root, 'src/boot.js')));
}

export function createMacShortcut(root, desktop = userDesktop()) {
  const app = path.join(root, 'out/哒哒猫.app');
  const link = path.join(desktop, '哒哒猫.app');
  const prior = inspect(link);
  // Finder 可能隐藏 .app 后缀。孤立链接、别名、普通文件和别的应用都不能覆盖。
  const same = prior?.isSymbolicLink() && path.resolve(desktop, fs.readlinkSync(link)) === app;
  if (!same && (prior || inspect(path.join(desktop, '哒哒猫')))) {
    throw new Error(t('macConflict'));
  }
  if (needsMacApp(root, app)) {
    execFileSync(process.execPath, [path.join(root, 'tools/make-dev-app.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  fs.accessSync(path.join(app, 'Contents/MacOS/Electron'), fs.constants.X_OK);
  if (prior) return 'exists';
  // 直接独占创建，遇到刚出现的同名文件也不覆盖。下次重建 .app 时链接仍可用。
  fs.symlinkSync(app, link);
  return 'created';
}
