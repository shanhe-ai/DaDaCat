// 做一个这台 Mac 上试用的 out/哒哒猫.app（不是安装包，不能发给别人）：
//   把 node_modules/electron/dist/Electron.app 拷一份，改名字、改 bundle id，里面只放一行"去读 desktop/ 文件夹"。
//   所以改了 desktop/src 或 typingcat/，重开就是新的，不用重做这个 .app。
//   改过 Info.plist 以后原来的签名对不上了，Apple 芯片会拒绝启动，所以做一次"临时签名"（ad-hoc，没有任何开发者身份）。
//   注意：重做这个 .app，系统会当成另一个程序，之前开的权限要重新开。
import { t } from './cli-i18n.mjs';
import path from 'node:path'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { buildDirectory } from './output.mjs';
if (process.platform !== 'darwin') throw new Error(t('macOnly'));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { name, productName, version, devDependencies } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const src = process.argv[2] || path.join(ROOT, 'node_modules/electron/dist/Electron.app');
const runtime = execFileSync('plutil', ['-extract', 'CFBundleVersion', 'raw', '-o', '-', path.join(src, 'Contents/Info.plist')], { encoding: 'utf8' }).trim();
if (runtime !== devDependencies.electron) throw new Error(t('macRuntime'));
const dest = buildDirectory(path.join(ROOT, 'out/哒哒猫.app'), process.argv[3], 'Contents/Resources/app/main.js', (out) => {
  execFileSync('ditto', [src, out]);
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
  fs.writeFileSync(path.join(res, 'app/package.json'), JSON.stringify({ name, productName, version, electronVersion: devDependencies.electron, main: 'main.js' }));
  fs.writeFileSync(path.join(res, 'app/main.js'), `// 试用版：读项目里的外壳。带 --desk-test 时改跑 desktop/test（验证用）\nrequire(process.argv.includes('--desk-test') ? ${JSON.stringify(path.join(ROOT, 'test/entry.js'))} : ${JSON.stringify(path.join(ROOT, 'src/boot.js'))});\n`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', out], { stdio: ['ignore', 'inherit', 'pipe'] });
  execFileSync('codesign', ['--verify', '--deep', out]);
});
console.log(t('macBuilt', { path: dest }));
