// 打 Mac 安装包（苹果芯片 + 英特尔芯片两个 dmg）。不联网、不装东西，只用系统自带的工具。
//   在项目根目录运行 node desktop/pack/mac.mjs            两个都打
//                         node desktop/pack/mac.mjs arm64      只打苹果芯片
//                         node desktop/pack/mac.mjs x64        只打英特尔芯片
//   成品：安装包/哒哒猫-<版本>-苹果芯片.dmg、…-英特尔芯片.dmg、校验.txt
//   图标：读 desktop/icon/成品/哒哒猫.icns；还没有就先用 Electron 自带的图标顶着，成品名字后面加“-图标未定”。
//
// 做法（和 desktop/tools/make-dev-app.mjs 同一个路子）：
//   1. 本机缓存里的 Electron zip（先对校验和）解到临时目录
//   2. Electron.app 改名 哒哒猫.app；Info.plist 只换名字、标识、版本、图标，加“不进程序坞”；删 default_app.asar
//   3. Contents/Resources/app/ 里照开发时的相对位置放 desktop/ 和 typingcat/（pick.mjs 挑的），再加一个很小的 package.json 指向 desktop/src/boot.js
//   4. 两个小程序（听键盘 mac-keytap、量窗口 mac-winpos）按这个芯片现编，放进 app/desktop/native/（不碰 desktop/native/ 里现有的）
//   5. 临时签名（没有开发者身份）：先签两个小程序，再签整个程序；--verify --deep --strict 要过
//   6. hdiutil 做 dmg：哒哒猫.app + “应用程序”替身 + 先看这个.txt
//   临时目录打完就删。
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { pick, PROJECT_ROOT } from './pick.mjs';
import { NAME, VERSION, ELECTRON, copyProjectLicenses, sha256, publishArtifacts } from './release.mjs';

if (process.platform !== 'darwin') throw new Error('只在 Mac 上打');
const ID = 'com.typingcat.desktop';
const ARCHES = { arm64: { label: '苹果芯片', clang: 'arm64' }, x64: { label: '英特尔芯片', clang: 'x86_64' } };
const DESKTOP = path.join(PROJECT_ROOT, 'desktop');
const OUT = path.join(PROJECT_ROOT, '安装包');
const ICON = path.join(DESKTOP, 'icon/成品/哒哒猫.icns');
const CACHE = path.join(os.homedir(), 'Library/Caches/electron');

const sh = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20, ...o }).toString();
const say = (...a) => console.log('[打包]', ...a);

for (const t of ['ditto', 'plutil', 'codesign', 'hdiutil', 'clang', 'strip', 'lipo', 'xattr']) {
  try { sh('/usr/bin/which', [t]); } catch (e) { throw new Error('缺工具 ' + t + '（命令行开发工具 / 系统自带），先停下来，不自动下载'); }
}

function electronZip(arch) {
  const name = `electron-v${ELECTRON}-darwin-${arch}.zip`;
  const want = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'node_modules/electron/checksums.json'), 'utf8'))[name];
  if (!want) throw new Error('校验和清单里没有 ' + name);
  for (const d of [CACHE, ...fs.readdirSync(CACHE).map((x) => path.join(CACHE, x))]) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) { if (sha256(p) !== want) throw new Error('校验和对不上：' + p); return p; }
  }
  throw new Error('本机缓存里没有 ' + name + '（不自动下载）');
}

const README = `哒哒猫 ${VERSION}

1. 如果从发布页下载，请先确认来源并对照发布页核对安装包的 SHA-256。
   把“哒哒猫”拖到旁边的“应用程序”里，再从“应用程序”里打开它。

2. 如果系统提示“无法验证开发者”，点“完成”。确认来源和校验值后，
   可在 系统设置 → 隐私与安全性 里选择“哒哒猫”旁边的“仍要打开”。
   如果校验不符或系统提示恶意软件，请停止安装。

3. “输入监控”允许哒哒猫接收你在其他软件里按下和松开的键位，用来驱动动作。
   如果希望它跟着打字，请自己在 系统设置 → 隐私与安全性 → 输入监控 里授权。
   不开也能撸猫、拎猫、逗猫。

首次使用时“显示按键”默认关闭，升级会沿用已有设置。录屏、共享屏幕或在终端输密码前请检查这个开关。
退出时，点屏幕右上角菜单栏里的猫头图标 → 退出。

内置猫咪画面和打字声由 AI 生成，经项目作者后期处理。代码、素材和第三方许可见 哒哒猫.app/Contents/Resources/许可/。
`;

function build(arch, outputDir) {
  const A = ARCHES[arch]; if (!A) throw new Error('不认得的芯片：' + arch);
  const t0 = Date.now();
  const tmp = fs.mkdtempSync(path.join(process.env.TC_PACK_TMP || os.tmpdir(), 'typingcat-pack-' + arch + '-')); // 临时目录（TC_PACK_TMP 可以换地方）
  try {
    // 1. 解 Electron
    const zip = electronZip(arch);
    sh('ditto', ['-x', '-k', zip, path.join(tmp, 'electron')]);
    const app = path.join(tmp, 'stage', NAME + '.app');
    fs.mkdirSync(path.dirname(app), { recursive: true });
    fs.renameSync(path.join(tmp, 'electron/Electron.app'), app);
    const C = path.join(app, 'Contents'), RES = path.join(C, 'Resources');

    // 2. Info.plist：只换名字、标识、版本、图标（照试用版的做法），加“不进程序坞”；default_app.asar 删了，它的完整性记录也删掉
    const pl = path.join(C, 'Info.plist');
    const put = (k, t, v) => { try { sh('plutil', ['-replace', k, t, v, pl]); } catch (e) { sh('plutil', ['-insert', k, t, v, pl]); } };
    put('CFBundleName', '-string', NAME); put('CFBundleDisplayName', '-string', NAME); put('CFBundleIdentifier', '-string', ID);
    put('CFBundleShortVersionString', '-string', VERSION); put('CFBundleVersion', '-string', VERSION); put('LSUIElement', '-bool', 'YES');
    try { sh('plutil', ['-remove', 'ElectronAsarIntegrity', pl]); } catch (e) { /* 没有就算了 */ }
    fs.rmSync(path.join(RES, 'default_app.asar'));
    const hasIcon = fs.existsSync(ICON);
    if (hasIcon) { fs.copyFileSync(ICON, path.join(RES, 'typingcat.icns')); fs.rmSync(path.join(RES, 'electron.icns')); put('CFBundleIconFile', '-string', 'typingcat.icns'); }
    sh('plutil', ['-lint', pl]);
    const minOS = sh('plutil', ['-extract', 'LSMinimumSystemVersion', 'raw', pl]).trim();

    // 3. 程序内容
    const APP = path.join(RES, 'app');
    const list = pick({ platform: 'darwin' });
    for (const f of list) { const d = path.join(APP, f.rel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(f.abs, d); }
    fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name: 'typingcat-desktop', productName: NAME, version: VERSION, main: 'desktop/src/boot.js' }, null, 1) + '\n');
    // 许可：Electron / Chromium 的（zip 里自带）。声音的许可清单在 typingcat/assets-sound/许可清单.md 里，跟着素材走
    const LIC = path.join(RES, '许可');
    fs.mkdirSync(LIC);
    copyProjectLicenses(LIC);
    for (const f of ['LICENSE', 'LICENSES.chromium.html']) fs.copyFileSync(path.join(tmp, 'electron', f), path.join(LIC, f === 'LICENSE' ? 'Electron-LICENSE.txt' : f));
    fs.writeFileSync(path.join(LIC, '说明.txt'), `哒哒猫 ${VERSION} 许可\n- 代码见 LICENSE，自带 AI 素材见 素材许可.md，第三方软件见 第三方许可.md\n- Electron ${ELECTRON}（MIT，见 Electron-LICENSE.txt）和它带的 Chromium 等（见 LICENSES.chromium.html）\n- 声音：真猫录音和打字声，来源和许可见 ../app/typingcat/assets-sound/许可清单.md\nMac 版不带 uiohook-napi / libuiohook。\n`);

    // 4. 两个小程序按芯片现编（最低系统版本跟 Electron 一样）
    const NAT = path.join(APP, 'desktop/native');
    const tools = [['mac-keytap', ['-fblocks']], ['mac-winpos', []]];
    for (const [n, extra] of tools) {
      const o = path.join(NAT, n, n); fs.mkdirSync(path.dirname(o), { recursive: true });
      sh('clang', ['-O2', '-Wall', '-Wextra', ...extra, '-arch', A.clang, '-mmacosx-version-min=' + minOS, '-framework', 'ApplicationServices', path.join(DESKTOP, 'native', n, n + '.c'), '-o', o]);
      sh('strip', ['-x', o]);
      const got = sh('lipo', ['-archs', o]).trim(); if (got !== A.clang) throw new Error(n + ' 芯片不对：' + got);
    }

    // 5. 临时签名
    sh('xattr', ['-cr', app]);
    for (const [n] of tools) sh('codesign', ['--force', '--sign', '-', '--identifier', ID + '.' + n.replace('mac-', ''), path.join(NAT, n, n)]);
    sh('codesign', ['--force', '--deep', '--sign', '-', app]);
    sh('codesign', ['--verify', '--deep', '--strict', app]);
    for (const [n] of tools) sh('codesign', ['--verify', '--strict', path.join(NAT, n, n)]);

    // 6. dmg
    const stage = path.dirname(app);
    fs.symlinkSync('/Applications', path.join(stage, '应用程序'));
    fs.writeFileSync(path.join(stage, '先看这个.txt'), README);
    const base = `${NAME}-${VERSION}-${A.label}`;
    const file = base + (hasIcon ? '' : '-图标未定') + '.dmg';
    const dmg = path.join(outputDir, file);
    sh('hdiutil', ['create', '-quiet', '-volname', `${NAME} ${VERSION}`, '-srcfolder', stage, '-fs', 'HFS+', '-format', 'ULMO', dmg]);
    sh('hdiutil', ['verify', '-quiet', dmg]);
    const appMB = Number(sh('du', ['-sk', app]).split('\t')[0]) / 1024;
    say(`${A.label}：安装包/${file}  ${(fs.statSync(dmg).size / 1e6).toFixed(1)} MB（app 解开 ${appMB.toFixed(0)} MB，${list.length} 个程序内容文件）${hasIcon ? '' : '，图标未定'}，${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
    return file;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const want = process.argv[2] ? [process.argv[2]] : ['arm64', 'x64'];
if (process.argv.length > 3 || want.some((a) => !Object.hasOwn(ARCHES, a))) throw new Error('用法：node desktop/pack/mac.mjs [arm64|x64]');
if (!fs.existsSync(ICON)) say('还没有 desktop/icon/成品/哒哒猫.icns，先用 Electron 的图标顶着（成品名字带“-图标未定”）');
publishArtifacts(OUT, (dir) => want.map((a) => build(a, dir)));
say('好了，校验写在 安装包/校验.txt');
