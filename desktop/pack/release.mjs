// Mac、Windows 共用版本、许可和校验表。不依赖 Electron 或打包工具。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PROJECT_ROOT } from './pick.mjs';

const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'desktop/package.json'), 'utf8'));
export const NAME = pkg.productName, VERSION = pkg.version, ELECTRON = pkg.devDependencies.electron;
if (!/^\d+\.\d+\.\d+$/.test(VERSION) || VERSION.split('.').some((n) => Number(n) > 65535)) {
  throw new Error('安装包需要三段数字的版本号，每段不超过 65535。请检查 desktop/package.json');
}

export function copyProjectLicenses(dir) {
  for (const name of ['LICENSE', '素材许可.md', '第三方许可.md']) {
    fs.copyFileSync(path.join(PROJECT_ROOT, name), path.join(dir, name), fs.constants.COPYFILE_EXCL);
  }
}

export function sha256(file) {
  const hash = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), buf = Buffer.alloc(8 << 20);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length)) > 0) hash.update(buf.subarray(0, n));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

const prefix = NAME + '-' + VERSION + '-';
export const ZIP_NAME = prefix + 'Windows.zip', SETUP_NAME = prefix + 'Windows-安装程序.exe';
const types = new Map([['苹果芯片', 'arm64'], ['英特尔芯片', 'x64']].flatMap(([label, arch]) =>
  ['', '-图标未定'].map((suffix) => [prefix + label + suffix + '.dmg', arch])));
types.set(ZIP_NAME, 'win32');
types.set(SETUP_NAME, 'win32');

// 先在目标盘的临时目录生成并验证全部成品，成功后再替换同名文件。
// 未重打的平台沿用上一次的校验，文件缺失、版本变化或内容变化的条目不沿用。
// --zip-only 保留原有 EXE 文件，但不把它列为这次生成的 Windows 安装程序。
export function publishArtifacts(out, build) {
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(out, '.typingcat-'));
  try {
    const made = build(tmp);
    if (!made.length || new Set(made).size !== made.length || made.some((f) => !types.has(f) || path.basename(f) !== f)) {
      throw new Error('请检查打包产物的文件名');
    }
    const pending = [...made, '校验.txt'];
    for (const name of pending) {
      const existing = fs.lstatSync(path.join(out, name), { throwIfNoEntry: false });
      if (existing && !existing.isFile()) throw new Error('同名位置已有目录或链接，请检查：' + name);
    }
    const updated = new Set(made.map((f) => types.get(f)));
    const sums = path.join(out, '校验.txt');
    const old = fs.existsSync(sums) ? fs.readFileSync(sums, 'utf8').replaceAll('\r\n', '\n') : '';
    const rows = [];
    for (const [name, platform] of types) {
      const fresh = made.includes(name);
      if (!fresh && (updated.has(platform) || !old.includes('\n' + name + '\n'))) continue;
      const file = path.join(fresh ? tmp : out, name);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile() || !stat.size) {
        if (fresh) throw new Error('缺少完整的安装包 ' + name);
        continue;
      }
      const row = name + '\n  大小：' + stat.size + ' 字节（' + (stat.size / 1e6).toFixed(1) + ' MB）\n  sha256：' + sha256(file) + '\n';
      if (fresh || old.includes('\n' + row)) rows.push(row);
    }
    const header = NAME + ' ' + VERSION + ' 安装包校验\nMac 用 shasum -a 256 文件名，Windows PowerShell 用 Get-FileHash 文件名 -Algorithm SHA256\n\n';
    fs.writeFileSync(path.join(tmp, '校验.txt'), header + rows.join('\n'));
    for (const f of pending) fs.renameSync(path.join(tmp, f), path.join(out, f));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
