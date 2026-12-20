// 桌面安装、开发环境、重建 Mac 外壳都离线校验同一个版本和目标架构。
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { t } from './cli-i18n.mjs';

const cacheDir = () => process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA, 'electron/Cache')
  : process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Caches/electron') : path.join(os.homedir(), '.cache/electron');

export function verifiedArchive(root, platform, arch, cache = cacheDir()) {
  const electron = path.join(root, 'node_modules/electron');
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const pinned = read(path.join(root, 'package.json')).devDependencies.electron;
  const pkg = path.join(electron, 'package.json'), hashes = path.join(electron, 'checksums.json');
  if (!fs.existsSync(pkg) || !fs.existsSync(hashes)) throw new Error(t('electronMissing'));
  const version = read(pkg).version;
  if (version !== pinned) throw new Error(t('wrongVersion', { expected: pinned, actual: version }));
  const name = `electron-v${version}-${platform}-${arch}.zip`;
  const want = read(hashes)[name];
  if (!/^[a-f0-9]{64}$/i.test(want)) throw new Error(t('checksumMissing'));
  const dirs = fs.existsSync(cache) ? ['', ...fs.readdirSync(cache)] : [];
  const zip = dirs.map(dir => path.join(cache, dir, name)).find(file => fs.existsSync(file));
  if (!zip) throw new Error(t('cacheMissing', { name }));
  const got = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  if (got !== want.toLowerCase()) throw new Error(t('checksumMismatch', { name }));
  return { name, zip };
}

export function extractArchive(zip, temp) {
  if (process.platform === 'darwin') execFileSync('/usr/bin/ditto', ['-x', '-k', zip, temp]);
  else if (process.platform === 'win32') {
    // 部分 Windows tar 会把命令行里的中文转成问号。由 Node 打开归档并设置
    // 工作目录，tar 只看到标准输入，同时兼容中文用户名和中文项目路径。
    const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
    const fd = fs.openSync(zip, 'r');
    try { execFileSync(tar, ['-xf', '-'], { cwd: temp, stdio: [fd, 'pipe', 'pipe'], windowsHide: true }); }
    finally { fs.closeSync(fd); }
  }
  else execFileSync('tar', ['-xf', zip, '-C', temp]);
}
