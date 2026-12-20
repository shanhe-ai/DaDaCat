// 源码版保留本机应用身份、临时签名和源码入口。仅修改 JS 或猫咪素材无需重签。
// 桌面安装直接从校验过的 ZIP 建应用。开发者也可以传入指定的 Electron.app。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { t } from './cli-i18n.mjs';
import { buildDirectory } from './output.mjs';
import { verifiedArchive, extractArchive } from './electron-archive.mjs';
import { needsMacApp } from './shortcut-mac.mjs';

const filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(filename), '..');
const app = path.join(ROOT, 'out/哒哒猫.app');

export function buildMacApp({ zip, src, customDir } = {}) {
  if (process.platform !== 'darwin') throw new Error(t('macOnly'));
  if (customDir === undefined) needsMacApp(ROOT, app); // 已有同名的其他应用时停止。
  const { name, productName, version, devDependencies } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!zip && !src) {
    const dev = path.join(ROOT, 'node_modules/electron/dist/Electron.app');
    if (fs.existsSync(dev)) src = dev;
    else zip = verifiedArchive(ROOT, 'darwin', process.arch).zip;
  }
  return buildDirectory(app, customDir, 'Contents/Resources/app/main.js', out => {
    if (zip) {
      // staging 与新应用同在 buildDirectory 的私有临时目录中。移动 Contents，
      // 不复制 Electron.app。校验或重签失败时丢弃临时目录，保留旧应用。
      const staging = path.join(path.dirname(out), 'runtime');
      fs.mkdirSync(staging);
      extractArchive(zip, staging);
      fs.renameSync(path.join(staging, 'Electron.app/Contents'), path.join(out, 'Contents'));
      const notices = path.join(out, 'Contents/Resources/electron-dist');
      fs.mkdirSync(notices);
      for (const file of ['LICENSE', 'LICENSES.chromium.html', 'version']) {
        fs.renameSync(path.join(staging, file), path.join(notices, file));
      }
    } else {
      execFileSync('/usr/bin/ditto', [src, out]);
    }
    const runtime = execFileSync('plutil', ['-extract', 'CFBundleVersion', 'raw', '-o', '-', path.join(out, 'Contents/Info.plist')], { encoding: 'utf8' }).trim();
    if (runtime !== devDependencies.electron) throw new Error(t('macRuntime'));
    const arch = execFileSync('/usr/bin/lipo', ['-archs', path.join(out, 'Contents/MacOS/Electron')], { encoding: 'utf8' }).trim();
    const electronArch = arch === 'x86_64' ? 'x64' : arch;
    if (!customDir && electronArch !== process.arch) throw new Error(t('localRuntimeOnly'));
    const pl = path.join(out, 'Contents/Info.plist');
    const put = (k, t, v) => { try { execFileSync('plutil', ['-replace', k, t, v, pl]); } catch (e) { execFileSync('plutil', ['-insert', k, t, v, pl]); } };
    put('CFBundleName', '-string', productName); put('CFBundleDisplayName', '-string', productName); put('CFBundleIdentifier', '-string', 'local.typingcat.desktop.dev'); put('CFBundleVersion', '-string', version); put('CFBundleShortVersionString', '-string', version);
    put('LSUIElement', '-bool', 'YES');
    const res = path.join(out, 'Contents/Resources');
    // 在签名前设置图标。某些 Electron 版本的资源目录图标优先于 icns。
    fs.copyFileSync(path.join(ROOT, 'icon/成品/哒哒猫.icns'), path.join(res, 'typingcat.icns'));
    put('CFBundleIconFile', '-string', 'typingcat.icns');
    const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', pl], { encoding: 'utf8' }));
    // 这里直接加载 app/main.js，移除原 default_app.asar 对应的旧条目。
    if (Object.hasOwn(info, 'ElectronAsarIntegrity')) execFileSync('plutil', ['-remove', 'ElectronAsarIntegrity', pl]);
    if (Object.hasOwn(info, 'CFBundleIconName')) execFileSync('plutil', ['-remove', 'CFBundleIconName', pl]);
    fs.rmSync(path.join(res, 'default_app.asar'), { force: true });
    fs.mkdirSync(path.join(res, 'app'));
    fs.writeFileSync(path.join(res, 'app/package.json'), JSON.stringify({ name, productName, version, electronVersion: devDependencies.electron, electronArch, main: 'main.js' }));
    fs.writeFileSync(path.join(res, 'app/main.js'), `// 试用版：读项目里的外壳。带 --desk-test 时改跑 desktop/test（验证用）\nrequire(process.argv.includes('--desk-test') ? ${JSON.stringify(path.join(ROOT, 'test/entry.js'))} : ${JSON.stringify(path.join(ROOT, 'src/boot.js'))});\n`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', out], { stdio: ['ignore', 'inherit', 'pipe'] });
    execFileSync('codesign', ['--verify', '--deep', '--strict', out]);
  });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === filename) {
  const dest = buildMacApp({ src: process.argv[2], customDir: process.argv[3] });
  console.log(t('macBuilt', { path: dest }));
}
