// 把本机缓存里的 Electron 解到 node_modules/electron/dist（不联网；先对校验和）。
// 用法：npm ci --include=dev --ignore-scripts && npm run fetch:electron && npm run setup
//   另解一份别的架构（试跑用）：node tools/setup-electron.mjs --platform darwin --arch x64 --out <新目录>
import { t } from './cli-i18n.mjs';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildDirectory } from './output.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E = path.join(ROOT, 'node_modules/electron');
const { values: { platform = process.platform, arch = process.arch, out: customDir } } = parseArgs({
  options: { platform: { type: 'string' }, arch: { type: 'string' }, out: { type: 'string' } }
});
const pinned = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).devDependencies.electron;
if (!fs.existsSync(path.join(E, 'package.json')) || !fs.existsSync(path.join(E, 'checksums.json'))) {
  throw new Error(t('electronMissing'));
}
const version = JSON.parse(fs.readFileSync(path.join(E, 'package.json'), 'utf8')).version;
if (version !== pinned) throw new Error(t('wrongVersion', { expected: pinned, actual: version }));
const name = `electron-v${version}-${platform}-${arch}.zip`;
const caches = process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'electron/Cache')
  : process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Caches/electron') : path.join(os.homedir(), '.cache/electron');
if (!fs.existsSync(caches)) throw new Error(t('cacheMissing', { name }));
let zip = null;
for (const d of [caches, ...fs.readdirSync(caches).map((x) => path.join(caches, x))]) { const p = path.join(d, name); if (fs.existsSync(p)) zip = p; }
if (!zip) throw new Error(t('cacheMissing', { name }));
const want = JSON.parse(fs.readFileSync(path.join(E, 'checksums.json'), 'utf8'))[name];
const got = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
if (got !== want) throw new Error(t('checksumMismatch', { name }));
const exe = platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : platform === 'win32' ? 'electron.exe' : 'electron';
const out = buildDirectory(path.join(E, 'dist'), customDir, exe, (temp) => {
  if (process.platform === 'darwin') execFileSync('ditto', ['-x', '-k', zip, temp]); // 保住符号链接
  else execFileSync('tar', ['-xf', zip, '-C', temp]);
});
if (customDir === undefined) fs.writeFileSync(path.join(E, 'path.txt'), exe);
console.log(t('cacheExtracted', { name, path: out }));
