// Mac 和 Windows 安装包共用的文件选择规则。
//   包里的摆法 = 开发时的相对位置：<程序内容>/desktop/src/…、<程序内容>/typingcat/…，所以 desktop/src 一个字不用改。
//   pick({ platform }) 返回 [{ rel, abs, size }]（rel 相对项目根目录，包内维持同一层级），按名字排好。
//   列着的文件 / 目录找不到就报错（宁可打不出来，也别打出一个缺东西的包）。
//   程序图标不在这里挑（它不进程序内容，由各平台的打包脚本放）：Mac 用 desktop/icon/成品/哒哒猫.icns，Windows 用 desktop/icon/成品/哒哒猫.ico。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// 正式页（index.html / cat.html）用的
// framepack.js 用于读取帧包。互动动作、撸猫、换猫过场的画面每组是一个 .tcav 包（在下面那些素材夹里，跟着夹一起带）；
//   打字、待机、连打、拎起来吊着、转头看鼠标、伸爪扶鼠标时跟着鼠标动的那只胳膊，这些画面还是一张张的图。
const TYPINGCAT_FILES = ['index.html', 'cat.html', 'i18n.js', 'cats.json', 'style.css', 'sound.js', 'transition.js', 'player.js', 'framepack.js', 'keypop.js', 'interact.js', 'interact.css', 'petting.js', 'petting.css', 'unitspeed.json'];
// 每只猫的素材夹不写死，从登记表 typingcat/cats.json 里读（assets 里列的夹 + petting 的夹），新登记的猫自动带上。
//   assets-trans 整个带：换猫过场（o2r、r2o）和各只猫的“走掉 / 走进来”（walk/<id>/）都在它下面。assets-pet/dev 是假素材，登记表里没有，所以不带。
//   登记表读不了就报错（宁可打不出来，也别打出一个缺猫的包）。
function catDirs() {
  let cats;
  try { cats = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'typingcat/cats.json'), 'utf8')).cats; } catch (e) { throw new Error('登记表 typingcat/cats.json 读不了：' + e.message); }
  if (!Array.isArray(cats) || !cats.length) throw new Error('登记表 typingcat/cats.json 里没有猫');
  const dirs = [];
  for (const c of cats) {
    const own = Object.values((c && c.assets) || {}).flat();
    if (!own.length) throw new Error('登记表里这只猫没有写 assets：' + ((c && c.id) || '?'));
    dirs.push(...own, ...(c.petting ? [c.petting] : []));
  }
  for (const d of dirs) if (typeof d !== 'string' || !d || path.isAbsolute(d) || d.split('/').includes('..')) throw new Error('登记表里的夹名不对：' + JSON.stringify(d));
  return [...new Set([...dirs.map((d) => d.replace(/\/+$/, '')), 'assets-trans', 'assets-sound'])]; // assets-sound：声音，里面有 许可清单.md
}
// 外壳
const DESKTOP_COMMON = ['desktop/src', 'desktop/assets'];
// 各平台另外要的。Mac 的两个小程序（mac-keytap、mac-winpos）按芯片现编，不从这里拿。
const DESKTOP_PLATFORM = {
  darwin: [],
  // Windows 听键盘用 uiohook-napi（里面编进了 LGPL-3.0 的 libuiohook：.node 文件不能压进 asar，要带许可全文）。
  // 注意：npm 包里只有外层的 MIT 许可，没有 LGPL 全文，win.mjs 另外放了 LGPL / GPL 全文（licenses/）。
  // Windows x64 使用 prebuilds/win32-x64 下的 .node 文件，实际加载仍需在目标系统验证。
  win32: ['desktop/node_modules/uiohook-napi/package.json', 'desktop/node_modules/uiohook-napi/LICENSE', 'desktop/node_modules/uiohook-napi/dist',
    'desktop/node_modules/uiohook-napi/prebuilds/win32-x64', 'desktop/node_modules/node-gyp-build']
};
// 打包直接遍历磁盘，不依赖 .gitignore。与发布检查共用本机数据的排除范围。
const PRIVATE_FILE = /(^|\/)(本机设置\.json|ledger\.json|credentials\.json|typingcat-log(?:\.old)?\.txt|\.env(?!\.example$)(\..*)?|\.npmrc|\.envrc|id_(?:rsa|ed25519)|[^/]+\.(?:log(?:\.\d+)?|local|key|pem|p12|pfx|dmp))$/i;
const PRIVATE_MEDIA = /(^|\/)(?:codex-clipboard-[a-f0-9-]+|IMG_\d{4,}|DSC_?\d{4,})\.(?:jpe?g|heic|png|mov|mp4|webp)$/i;
export const isPrivateFile = rel => PRIVATE_FILE.test(rel) || PRIVATE_MEDIA.test(rel);
const SKIP = [/(^|\/)\.DS_Store$/, /(^|\/)\._/, /(^|\/)Thumbs\.db$/, /(^|\/)desktop\.ini$/i, /\.next\./, /(^|\/)\.git(\/|$)/];

function walk(abs, rel, out) {
  if (isPrivateFile(rel) || SKIP.some((r) => r.test(rel))) return;
  const st = fs.lstatSync(abs);
  if (st.isSymbolicLink()) throw new Error('不带符号链接：' + rel);
  if (st.isDirectory()) { for (const n of fs.readdirSync(abs).sort()) walk(path.join(abs, n), rel + '/' + n, out); return; }
  if (!st.isFile()) throw new Error('不是普通文件：' + rel);
  out.push({ rel, abs, size: st.size });
}

export function pick({ platform = 'darwin' } = {}) {
  const extra = DESKTOP_PLATFORM[platform]; if (!extra) throw new Error('不认得的平台：' + platform);
  const roots = [...TYPINGCAT_FILES.map((f) => 'typingcat/' + f), ...catDirs().map((d) => 'typingcat/' + d), ...DESKTOP_COMMON, ...extra];
  const out = [];
  for (const r of roots) { const abs = path.join(PROJECT_ROOT, r); if (!fs.existsSync(abs)) throw new Error('要带的找不到：' + r); walk(abs, r, out); }
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

// 直接跑：node desktop/pack/pick.mjs [darwin|win32]  → 打出清单和合计
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = pick({ platform: process.argv[2] || 'darwin' }), by = {};
  for (const f of list) { const k = f.rel.split('/').slice(0, f.rel.startsWith('typingcat/assets-pet') ? 3 : 2).join('/'); by[k] = (by[k] || 0) + f.size; }
  for (const [k, v] of Object.entries(by)) console.log((v / 1e6).toFixed(1).padStart(8) + ' MB  ' + k);
  console.log(list.length + ' 个文件，合计 ' + (list.reduce((s, f) => s + f.size, 0) / 1e6).toFixed(1) + ' MB');
}
