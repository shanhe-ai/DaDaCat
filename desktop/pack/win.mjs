// 打 Windows（64 位）安装包：免安装的 zip + 安装程序 exe。在这台 Mac 上打，不联网、不装东西。
//   在项目根目录运行 node desktop/pack/win.mjs                 两个都打
//                         node desktop/pack/win.mjs --zip-only      只打免安装 zip（做安装程序的工具没有时用）
//                         node desktop/pack/win.mjs --stage <目录>  只把 DaDaCat 文件夹摆到 <目录> 里（验收用；exe 不改图标、不出成品）
//   成品：安装包/哒哒猫-<版本>-Windows.zip、哒哒猫-<版本>-Windows-安装程序.exe，校验.txt 里列出这次生成的 Windows 文件
//
// 要的工具（都放在 desktop/pack/工具/，仅用于构建，不进包）：
//   工具/npm/node_modules/resedit、pe-library   给 DaDaCat.exe 换图标、写名字和版本
//   工具/makensis/                               做安装程序（Homebrew 官方瓶子解出来的 NSIS）
//   工具/许可原文/LGPL-3.0.txt、GPL-3.0.txt      gnu.org 的原文，放进包里
//
// 包里的摆法（和 Mac 包 Resources/app 下一样的相对位置，不用 asar）：
//   DaDaCat/DaDaCat.exe              Electron 的 electron.exe 改名，换图标和版本信息（版本见 desktop/package.json）
//   DaDaCat/*.dll *.pak locales/ …     与桌面安装保留相同的中英日语言包
//   DaDaCat/resources/app/package.json 入口 → launcher.js
//   DaDaCat/resources/app/launcher.js  入口小壳：把启动过程和没接住的错写进日志（%APPDATA%\typingcat-desktop\typingcat-log.txt），再进 desktop/src/boot.js
//   DaDaCat/resources/app/desktop/…    src/、assets/、node_modules/uiohook-napi（只留 win32-x64）+ node-gyp-build
//   DaDaCat/resources/app/typingcat/…  素材和页面（pick.mjs 挑的，和 Mac 包一样）
//   DaDaCat/licenses/                  本项目代码和素材、Electron、Chromium、uiohook-napi / libuiohook（LGPL-3.0、GPL-3.0 全文）、node-gyp-build 的许可，README.txt
//   DaDaCat/README.txt                 给人看的几句话
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { pick, PROJECT_ROOT } from './pick.mjs';
import { trimWindowsLocales } from '../tools/runtime-locales.mjs';
import { NAME, VERSION, ELECTRON, ZIP_NAME, SETUP_NAME, copyProjectLicenses, sha256, publishArtifacts } from './release.mjs';

const DIRNAME = 'DaDaCat', EXE = DIRNAME + '.exe', PUBLISHER = '哒哒猫的作者';
const DESKTOP = path.join(PROJECT_ROOT, 'desktop');
const OUT = path.join(PROJECT_ROOT, '安装包');
const ICON = path.join(DESKTOP, 'icon/成品/哒哒猫.ico');
const TOOLS = path.join(DESKTOP, 'pack/工具');
const CACHE = path.join(os.homedir(), 'Library/Caches/electron');

const sh = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 << 20, ...o }).toString();
const say = (...a) => console.log('[打包 Windows]', ...a);
const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
const bomText = (s) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(crlf(s), 'utf8')]); // 给 Windows 记事本看的：带 BOM、CRLF

function electronZip() {
  const name = `electron-v${ELECTRON}-win32-x64.zip`;
  const want = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'node_modules/electron/checksums.json'), 'utf8'))[name];
  if (!want) throw new Error('校验和清单里没有 ' + name);
  for (const d of [CACHE, ...fs.readdirSync(CACHE).map((x) => path.join(CACHE, x))]) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) { if (sha256(p) !== want) throw new Error('校验和对不上：' + p); return p; }
  }
  throw new Error('本机缓存里没有 ' + name + '（不自动下载）');
}

// ───────── 入口小壳 ─────────（生成到包里的 resources/app/launcher.js；desktop/src 一个字不改）
// 记录必要的启动状态和错误类别。不要把输入、路径、设备配置、窗口位置、错误原文或调用栈写进日志。
export const LAUNCHER = `'use strict';
// 哒哒猫 Windows 版的入口小壳（打包脚本 desktop/pack/win.mjs 生成，不在 desktop/src 里）。
// 把启动过程和没接住的错写进日志：%APPDATA%\\typingcat-desktop\\typingcat-log.txt（和设置在一个文件夹），再进 desktop/src/boot.js。
const { app, dialog, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const VERSION = ${JSON.stringify(VERSION)}, T0 = Date.now();
let file = null, lines = 0, started = false, shown = false, failed = false; // started：猫载好了（或窗口露面了），从这以后出错只记不弹
try {
  const dir = path.join(app.getPath('appData'), 'typingcat-desktop'); // 和 desktop/src/main.js 里的设置目录同一个
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, 'typingcat-log.txt');
  try { if (fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, path.join(dir, 'typingcat-log.old.txt')); } catch (e) { /* 还没有 */ }
} catch (e) { file = null; }
// 仅记录固定标签、已知错误码和程序版本等公开信息。错误本身可能含用户名、路径或输入内容。
const errors = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'ENOTDIR', 'ERR_DLOPEN_FAILED', 'MODULE_NOT_FOUND',
  'ERR_MODULE_NOT_FOUND', 'ERR_INVALID_ARG_TYPE', 'ERR_REQUIRE_ESM', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError']);
function category(err) {
  try {
    const code = err && err.code, name = err && err.name;
    if (errors.has(code)) return code;
    if (errors.has(name)) return name;
  } catch {}
  return '未知错误';
}
function log(status, code) {
  if (!file || lines >= 3000) return;
  lines++;
  const suffix = Number.isInteger(code) || errors.has(code) || code === '未知错误' ? ' ' + code : '';
  try { fs.appendFileSync(file, '+' + ((Date.now() - T0) / 1000).toFixed(1) + 's ' + status + suffix + '\\r\\n'); } catch (e) { /* 写不进就算了 */ }
}
log('===== 哒哒猫 ' + VERSION + ' 启动 Electron ' + process.versions.electron + ' ' + process.platform + ' ' + process.arch);

function fatal(where, e) {
  const reason = category(e);
  log('!!! ' + where, reason);
  if (started || failed) return;
  failed = true;
  try { dialog.showErrorBox('哒哒猫打不开', where + '（' + reason + '）' + (file ? '\\n\\n可在 %APPDATA%\\\\typingcat-desktop 里查看 typingcat-log.txt。反馈时只摘录相关报错。' : '')); } catch (x) { /* 弹不出来 */ }
  app.exit(1);
}
process.on('uncaughtException', (e) => fatal('没接住的错', e));
process.on('unhandledRejection', (e) => log('没接住的 Promise 错', category(e)));

// 听键盘的库（uiohook-napi）：只记载没载上、开了没有、停了没有
let hookWrapped = false;
const load0 = Module._load;
Module._load = function (req, parent, isMain) {
  if (req !== 'uiohook-napi') return load0.apply(this, arguments);
  let m;
  try { m = load0.apply(this, arguments); } catch (e) { log('听键盘的库载不上', category(e)); throw e; }
  if (!hookWrapped && m && m.uIOhook) {
    hookWrapped = true; log('听键盘的库载上了');
    const h = m.uIOhook, start0 = h.start, stop0 = h.stop;
    h.start = function () { try { const r = start0.apply(this, arguments); log('开始听键盘'); return r; } catch (e) { log('开始听键盘失败', category(e)); throw e; } };
    h.stop = function () { try { const r = stop0.apply(this, arguments); log('停止听键盘'); return r; } catch (e) { log('停止听键盘失败', category(e)); throw e; } };
  }
  return m;
};

app.on('browser-window-created', (_e, w) => {
  log('开窗口');
  const seen = (how) => { if (!shown && !w.isDestroyed() && w.isVisible()) { shown = started = true; log('猫的窗口出来了（' + how + '）'); } };
  w.on('show', () => seen('show'));
  w.once('ready-to-show', () => { log('窗口可以显示了'); setTimeout(() => seen('ready-to-show 之后'), 1000); });
  const wc = w.webContents;
  wc.on('did-finish-load', () => log('页面载好'));
  wc.on('did-fail-load', (_x, code) => log('页面载不出来', code));
  wc.on('preload-error', (_x, _p, e) => log('preload 出错', category(e)));
  wc.on('render-process-gone', (_x, d) => log('页面进程退出', d && d.exitCode));
  wc.on('unresponsive', () => log('页面卡住了')); wc.on('responsive', () => log('页面缓过来了'));
  wc.on('console-message', (e, lv) => {
    const level = e && e.level !== undefined ? e.level : lv;
    if (level === 'error' || level === 3) log('页面报错');
  });
});
ipcMain.on('desk:ready', (_e, info) => { log(info && info.ok ? '猫已载入' : '猫载入失败'); started = true; });
app.on('child-process-gone', (_e, d) => log('子进程退出', d && d.exitCode));
app.on('second-instance', () => log('又点了一次图标（已经开着）'));
app.on('before-quit', () => log('要退出了'));
app.on('will-quit', () => log('正在退出'));
app.on('quit', (_e, code) => log('已退出', code));
app.whenReady().then(() => log('应用就绪'), (e) => log('应用初始化失败', category(e)));
setTimeout(() => { if (!started && !failed) log('!!! 等待猫载入超过 45 秒'); }, 45000).unref();

try { require('./desktop/src/boot.js'); } catch (e) { fatal('启动出错', e); }
if (!failed && !app.hasSingleInstanceLock()) log('已经有一个哒哒猫开着，这一个退出（那一只会回到右下角）');
`;

const README = `哒哒猫 ${VERSION}（Windows 64 位）

免安装版：把整个 ${DIRNAME} 文件夹放到一个固定的地方（比如“文档”里），双击里面的 ${EXE} 就能打开。
别直接在压缩包里双击，要先“全部解压缩”。

如果从发布页下载，请先确认来源并对照发布页核对安装包的 SHA-256。
如果校验不符或系统提示恶意软件，请停止运行。

猫会出现在屏幕右下角。屏幕最右下角（时间旁边）有个橘色猫头图标，点它能换猫、改大小、开关声音、退出。
如果看不到猫头图标，点时间旁边的小箭头“^”，它可能藏在里面。

哒哒猫会接收你在其他软件里按下和松开的键位，用来驱动动作。
首次使用时“显示按键”默认关闭，升级会沿用已有设置。开启后，别人可能看到你按的键，包括密码。

出问题时，在资源管理器的地址栏里粘贴下一行，回车就能打开日志目录。
  %APPDATA%\\typingcat-desktop
当前版本的 typingcat-log.txt 记录程序版本、系统类型、架构、启动后的相对时间、运行状态、错误类别和退出码。旧版日志可能含个人信息，反馈时只摘录必要的错误类别。

内置猫咪画面和打字声由 AI 生成，经项目作者后期处理。代码、素材和第三方许可见 licenses 文件夹。
`;

function licenseNote() {
  return `哒哒猫 ${VERSION}（Windows）许可

代码见 LICENSE，自带 AI 素材见 素材许可.md，第三方软件见 第三方许可.md。

1. Electron ${ELECTRON}（MIT 许可）：Electron-LICENSE.txt
   它带的 Chromium、FFmpeg 等：LICENSES.chromium.html

2. uiohook-napi 1.5.5（MIT 许可，作者 Alexander Drozdov）：uiohook-napi-LICENSE.txt
   用来在 Windows 上接收全局按键，按下和松开事件用于驱动猫咪动作。
   文件：resources\\app\\desktop\\node_modules\\uiohook-napi\\prebuilds\\win32-x64\\uiohook-napi.node（单独一个文件，没有和别的东西合在一起）
   它里面编进了 libuiohook（作者 Alexander Barker），许可是 GNU LGPL 3.0 或更新版本：
     LGPL-3.0.txt（LGPL 3.0 全文）
     GPL-3.0.txt（LGPL 3.0 是在 GPL 3.0 上加的条款，所以两份一起附上）
   源码：
     uiohook-napi（含它用的 libuiohook 源码和补丁）：https://github.com/SnosMe/uiohook-napi （版本 1.5.5），
       也在 npm 上：https://www.npmjs.com/package/uiohook-napi/v/1.5.5（包里的 libuiohook/ 目录）
     libuiohook 原项目：https://github.com/kwhat/libuiohook
   你可以把上面那个 .node 文件换成自己用同样源码编出来的版本。

3. node-gyp-build 4.8.4（MIT 许可）：node-gyp-build-LICENSE.txt
   用来找到上面那个 .node 文件。

4. 声音：真猫录音和打字声，来源和许可见 resources\\app\\typingcat\\assets-sound\\许可清单.md
`;
}

// ───────── 摆 DaDaCat 文件夹 ─────────
function stage(dir, { editExe }) {
  const tmpE = fs.mkdtempSync(path.join(path.dirname(dir), 'electron-'));
  try {
    sh('ditto', ['-x', '-k', electronZip(), tmpE]);
    trimWindowsLocales(tmpE);
    fs.renameSync(tmpE, dir);
  } catch (e) { fs.rmSync(tmpE, { recursive: true, force: true }); throw e; }
  fs.renameSync(path.join(dir, 'electron.exe'), path.join(dir, EXE));
  fs.rmSync(path.join(dir, 'resources/default_app.asar'));
  const LIC = path.join(dir, 'licenses'); fs.mkdirSync(LIC);
  fs.renameSync(path.join(dir, 'LICENSE'), path.join(LIC, 'Electron-LICENSE.txt'));
  fs.renameSync(path.join(dir, 'LICENSES.chromium.html'), path.join(LIC, 'LICENSES.chromium.html'));
  // 程序内容
  const APP = path.join(dir, 'resources/app');
  const list = pick({ platform: 'win32' });
  for (const f of list) { const d = path.join(APP, f.rel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(f.abs, d); }
  fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name: 'typingcat-desktop', productName: NAME, version: VERSION, main: 'launcher.js' }, null, 1) + '\n');
  fs.writeFileSync(path.join(APP, 'launcher.js'), LAUNCHER);
  // 许可
  copyProjectLicenses(LIC);
  fs.copyFileSync(path.join(DESKTOP, 'node_modules/uiohook-napi/LICENSE'), path.join(LIC, 'uiohook-napi-LICENSE.txt'));
  fs.copyFileSync(path.join(DESKTOP, 'node_modules/node-gyp-build/LICENSE'), path.join(LIC, 'node-gyp-build-LICENSE.txt'));
  for (const f of ['LGPL-3.0.txt', 'GPL-3.0.txt']) {
    const src = path.join(TOOLS, '许可原文', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(LIC, f));
    else if (editExe) throw new Error('缺 ' + f + '（desktop/pack/工具/许可原文/，gnu.org 的原文）');
    else say('（摆目录：还没有 ' + f + '，先空着）');
  }
  fs.writeFileSync(path.join(LIC, 'README.txt'), bomText(licenseNote()));
  fs.writeFileSync(path.join(dir, 'README.txt'), bomText(README));
  if (editExe) editExeResources(path.join(dir, EXE));
  return list.length;
}

// ───────── 给 exe 换图标、写版本信息（resedit）─────────
function resedit() {
  const req = createRequire(path.join(TOOLS, 'npm/x.js'));
  try { return req('resedit'); } catch (e) { throw new Error('缺工具 resedit（desktop/pack/工具/npm/node_modules/），先停下来，不自动下载：' + e.message); }
}
const VI_STRINGS = { FileDescription: NAME, ProductName: NAME, CompanyName: PUBLISHER, InternalName: DIRNAME, OriginalFilename: EXE, FileVersion: VERSION, ProductVersion: VERSION, LegalCopyright: '哒哒猫；Electron 等别人的部分见 licenses 文件夹' };
export function editExeResources(file) {
  const R = resedit();
  const exe = R.NtExecutable.from(fs.readFileSync(file), { ignoreCert: true }); // 原来的签名（如果有）改了资源就不对了，去掉
  const res = R.NtExecutableResource.from(exe);
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  if (!groups.length) throw new Error('exe 里找不到图标组');
  const ico = R.Data.IconFile.from(fs.readFileSync(ICON));
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groups[0].id, groups[0].lang, ico.icons.map((i) => i.data));
  const vis = R.Resource.VersionInfo.fromEntries(res.entries);
  if (!vis.length) throw new Error('exe 里找不到版本信息');
  const vi = vis[0], [a, b, c] = VERSION.split('.').map(Number);
  for (const l of vi.getAllLanguagesForStringValues()) { vi.setStringValues(l, VI_STRINGS); vi.removeStringValue(l, 'SquirrelAwareVersion'); } // 不用 Squirrel 装，去掉这条
  vi.setFileVersion(a, b, c, 0); vi.setProductVersion(a, b, c, 0);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
  return readExeInfo(file);
}
// 读回来核：图标组里有几张图、版本信息里写的是什么、还有没有签名
export function readExeInfo(file) {
  const R = resedit();
  const buf = fs.readFileSync(file);
  const exe = R.NtExecutable.from(buf, { ignoreCert: false });
  const res = R.NtExecutableResource.from(exe);
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  const langs = vi.getAllLanguagesForStringValues();
  const certDir = exe.newHeader.optionalHeaderDataDirectory.get(4); // IMAGE_DIRECTORY_ENTRY_SECURITY
  return {
    iconGroups: groups.map((g) => ({ id: g.id, lang: g.lang, icons: g.icons.map((i) => i.width || 256) })),
    fixed: Object.fromEntries([['file', 'fileVersion'], ['product', 'productVersion']].map(([k, f]) => { const ms = vi.fixedInfo[f + 'MS'], ls = vi.fixedInfo[f + 'LS']; return [k, [ms >>> 16, ms & 0xffff, ls >>> 16, ls & 0xffff].join('.')]; })),
    strings: Object.fromEntries(langs.map((l) => [l.lang + '/' + l.codepage, vi.getStringValues(l)])),
    signature: certDir && certDir.size ? certDir.size + ' 字节' : '没有'
  };
}

// ───────── zip（自己写：文件名一律 UTF-8 并打上 UTF-8 标记，Windows 解压时中文名不乱）─────────
const crc32 = zlib.crc32 || ((b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; });
function dosTime(d) { return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }; }
export function writeZip(srcDir, top, outFile) {
  const files = [];
  (function walk(abs, rel) {
    for (const n of fs.readdirSync(abs).sort()) {
      const a = path.join(abs, n), r = rel + '/' + n, st = fs.lstatSync(a);
      if (st.isSymbolicLink()) throw new Error('zip 里不放符号链接：' + r);
      if (st.isDirectory()) { files.push({ rel: r + '/', dir: true }); walk(a, r); } else files.push({ rel: r, abs: a });
    }
  })(srcDir, top);
  files.unshift({ rel: top + '/', dir: true });
  const fd = fs.openSync(outFile, 'w'), cen = [], { time, date } = dosTime(new Date());
  let off = 0;
  const put = (b) => { fs.writeSync(fd, b); off += b.length; };
  for (const f of files) {
    const name = Buffer.from(f.rel, 'utf8');
    let data = Buffer.alloc(0), method = 0, crc = 0, raw = 0;
    if (!f.dir) {
      const b = fs.readFileSync(f.abs); raw = b.length; crc = crc32(b);
      const z = zlib.deflateRawSync(b, { level: 9 });
      if (z.length < b.length) { data = z; method = 8; } else data = b;
    }
    if (off > 0xfffffff0 || raw > 0xfffffff0) throw new Error('zip 太大了（要 zip64）');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const at = off; put(lh); put(name); if (data.length) put(data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(f.dir ? 0x10 : 0x20, 38); ch.writeUInt32LE(at, 42); // 外部属性：DOS 的“目录” / “存档”
    cen.push(Buffer.concat([ch, name]));
  }
  const cd = Buffer.concat(cen), cdAt = off;
  if (files.length > 0xfffe) throw new Error('zip 里文件太多（要 zip64）');
  put(cd);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(cdAt, 16);
  put(end); fs.closeSync(fd);
  return files.filter((f) => !f.dir).length;
}

// ───────── 安装程序（NSIS）─────────
function makensisPath() {
  const base = path.join(TOOLS, 'makensis');
  const found = fs.existsSync(base) ? sh('find', [base, '-type', 'f', '-name', 'makensis', '-perm', '-u+x']).trim().split('\n').filter(Boolean) : [];
  if (!found.length) return null;
  const bin = found[0], nsisdir = path.resolve(path.dirname(bin), '../share/nsis');
  if (!fs.existsSync(path.join(nsisdir, 'Stubs'))) throw new Error('makensis 旁边找不到 share/nsis/Stubs：' + nsisdir);
  return { bin, nsisdir };
}
export function nsisScript(stageDir, outExe, sizeKB) {
  const q = (s) => s.replaceAll('$', () => '$$').replace(/"/g, '$\\"');
  // 根据打包时的文件清单生成卸载指令。目录只在空了以后才删，用户另外放的文件留在原地。
  const uninstall = [];
  function visit(dir, rel = '') {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      if (/[\\/:*?"<>|\x00-\x1f]|[ .]$/.test(f.name)) throw new Error('Windows 路径无效：' + f.name);
      const dest = rel + '\\' + f.name;
      if (f.isDirectory()) visit(path.join(dir, f.name), dest);
      else if (!f.isFile()) throw new Error('安装包只接受普通文件和目录：' + dest);
      uninstall.push('  ' + (f.isDirectory() ? 'RMDir' : 'Delete') + ' "$INSTDIR' + q(dest) + '"');
    }
  }
  visit(stageDir);
  // 沿用旧的卸载标识。若已有安装位于其他目录，必须保留其卸载记录。
  const UNKEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TypingCat';
  return `; 哒哒猫 ${VERSION} 安装程序（desktop/pack/win.mjs 生成，打完就删）
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
Name "${NAME}"
Caption "${NAME} ${VERSION} 安装"
UninstallCaption "卸载${NAME}"
BrandingText "${NAME} ${VERSION}"
OutFile "${q(outExe)}"
InstallDir "$LOCALAPPDATA\\Programs\\${DIRNAME}"
RequestExecutionLevel user
ShowInstDetails nevershow
ShowUninstDetails nevershow

!include "MUI2.nsh"
!define MUI_ICON "${q(ICON)}"
!define MUI_UNICON "${q(ICON)}"
!define MUI_WELCOMEPAGE_TITLE "安装${NAME}"
!define MUI_WELCOMEPAGE_TEXT "${NAME}会接收其他软件里的键位，用来跟着你打字。$\\r$\\n$\\r$\\n首次使用时“显示按键”默认关闭。打开后，别人可能看到你的按键，包括密码。$\\r$\\n$\\r$\\n安装在当前用户文件夹里，开始菜单和桌面各放一个快捷方式。"
!define MUI_FINISHPAGE_TITLE "装好了"
!define MUI_FINISHPAGE_TEXT "猫会出现在屏幕右下角。$\\r$\\n屏幕最右下角（时间旁边）的橘色猫头图标可以换猫、改大小、退出；看不到的话点时间旁边的小箭头“^”。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "现在打开${NAME}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

VIProductVersion "${VERSION}.0"
VIFileVersion "${VERSION}.0"
VIAddVersionKey /LANG=\${LANG_SIMPCHINESE} "ProductName" "${NAME}"
VIAddVersionKey /LANG=\${LANG_SIMPCHINESE} "FileDescription" "${NAME} 安装程序"
VIAddVersionKey /LANG=\${LANG_SIMPCHINESE} "CompanyName" "${PUBLISHER}"
VIAddVersionKey /LANG=\${LANG_SIMPCHINESE} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=\${LANG_SIMPCHINESE} "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=\${LANG_SIMPCHINESE} "LegalCopyright" "${NAME}"

; 正开着的时候文件换不掉：叫用户先退出（不强行关）
!macro WAIT_CLOSED UN
Function \${UN}WaitClosed
  again:
  IfFileExists "$INSTDIR\\${EXE}" 0 done
  ClearErrors
  FileOpen $0 "$INSTDIR\\${EXE}" a
  IfErrors busy
  FileClose $0
  Goto done
  busy:
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${NAME}正开着。$\\r$\\n请点屏幕右下角的橘色猫头图标 → 退出，然后点“重试”。" IDRETRY again
  Abort
  done:
FunctionEnd
!macroend
!insertmacro WAIT_CLOSED ""
!insertmacro WAIT_CLOSED "un."

Section "main"
  SetShellVarContext current
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  StrCmp $0 "" install_here
  StrCmp $0 "$INSTDIR" install_here
  IfFileExists "$0\\Uninstall.exe" 0 install_here
    Abort "已在其他位置安装哒哒猫。请先卸载旧版，再运行此安装程序。"
  install_here:
  Call WaitClosed
  ; 升级时只覆盖本次安装包内的文件，保留其他内容。
  SetOverwrite on
  SetOutPath "$INSTDIR"
  File /r "${q(stageDir)}/*"
  WriteUninstaller "$INSTDIR\\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\\${NAME}.lnk" "$INSTDIR\\${EXE}" "" "$INSTDIR\\${EXE}" 0
  CreateShortCut "$DESKTOP\\${NAME}.lnk" "$INSTDIR\\${EXE}" "" "$INSTDIR\\${EXE}" 0
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${sizeKB}
SectionEnd

; 卸载时确认注册的安装位置，只处理本版本装过的文件。设置和日志保留。
Section "Uninstall"
  SetShellVarContext current
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" validated
    Abort "卸载程序的位置与安装记录不符。请在原安装位置卸载。"
  validated:
  Call un.WaitClosed
  Delete "$SMPROGRAMS\\${NAME}.lnk"
  Delete "$DESKTOP\\${NAME}.lnk"
${uninstall.join('\n')}
  Delete "$INSTDIR\\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
`;
}

function duKB(dir) { return Number(sh('du', ['-sk', dir]).split('\t')[0]); }

// ───────── 主流程 ─────────
function buildWindows(outputDir, { nsis }) {
  const tmp = fs.mkdtempSync(path.join(process.env.TC_PACK_TMP || os.tmpdir(), 'typingcat-pack-win-'));
  try {
    const dir = path.join(tmp, DIRNAME);
    const n = stage(dir, { editExe: true });
    say('exe 读回来：', JSON.stringify(readExeInfo(path.join(dir, EXE))));
    const sizeKB = duKB(dir);
    const zip = path.join(outputDir, ZIP_NAME);
    const nz = writeZip(dir, DIRNAME, zip);
    say(`免安装版：安装包/${ZIP_NAME}  ${(fs.statSync(zip).size / 1e6).toFixed(1)} MB（${nz} 个文件，解开 ${(sizeKB / 1024).toFixed(0)} MB）`);
    if (!nsis) {
      say('只打免安装版。原有安装程序保留在原处，不列入本次校验。');
      return [ZIP_NAME];
    }
    const nsi = path.join(tmp, 'setup.nsi'), exe = path.join(outputDir, SETUP_NAME);
    fs.writeFileSync(nsi, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(nsisScript(dir, exe, sizeKB), 'utf8')]));
    const t1 = Date.now();
    const log = sh(nsis.bin, ['-V4', '-INPUTCHARSET', 'UTF8', nsi], { env: { ...process.env, NSISDIR: nsis.nsisdir, LANG: 'en_US.UTF-8' } });
    const files = (log.match(/^File: "/gm) || []).length, warn = log.match(/^\d+ warnings?:[\s\S]*$/m);
    say(`makensis：装进去的文件 ${files} 个（摆好的文件夹里 ${nz} 个）；` + (warn ? '警告：' + warn[0].replace(/\s+/g, ' ').slice(0, 400) : '没有警告'));
    say('makensis 小结：' + log.split('\n').filter((l) => /^(Install|Uninstall|Total size|Output|Processed|EXE header|Install code|Install data|CRC)/.test(l.trim())).map((l) => l.trim()).join(' | '));
    if (files !== nz) throw new Error('安装程序里的文件数和 zip 不一样：' + files + ' / ' + nz);
    say(`安装程序：安装包/${SETUP_NAME}  ${(fs.statSync(exe).size / 1e6).toFixed(1)} MB（${n} 个程序内容文件，做了 ${((Date.now() - t1) / 1000).toFixed(0)} 秒）`);
    return [ZIP_NAME, SETUP_NAME];
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const isMain = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const argv = isMain ? process.argv.slice(2) : [];
if (argv[0] === '--stage') {
  const dir = path.resolve(argv[1] || '');
  if (!argv[1] || argv[1].startsWith('--') || argv.length > 3 || (argv[2] && argv[2] !== '--exe') || fs.lstatSync(dir, { throwIfNoEntry: false })) {
    throw new Error('--stage 要一个还不存在的目录，可选参数 --exe');
  }
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const n = stage(dir, { editExe: argv.includes('--exe') });
  say(`摆好了：${dir}（${n} 个程序内容文件，${(duKB(dir) / 1024).toFixed(0)} MB）`);
} else if (isMain) {
  if (argv.length && (argv.length !== 1 || argv[0] !== '--zip-only')) throw new Error('用法：node desktop/pack/win.mjs [--zip-only | --stage <目录> [--exe]]');
  const zipOnly = argv.includes('--zip-only');
  const t0 = Date.now();
  if (!fs.existsSync(ICON)) throw new Error('缺图标 ' + ICON);
  resedit();
  const nsis = zipOnly ? null : makensisPath();
  if (!zipOnly && !nsis) throw new Error('缺工具 makensis（desktop/pack/工具/makensis/）。只打免安装版：node desktop/pack/win.mjs --zip-only');
  publishArtifacts(OUT, (dir) => buildWindows(dir, { nsis }));
  say(`好了，共 ${((Date.now() - t0) / 1000).toFixed(0)} 秒。校验写在 安装包/校验.txt`);
}
