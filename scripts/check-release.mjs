// 仓库根目录运行 node scripts/check-release.mjs。只读本地文件，无需 Electron、网络或已打好的包。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPrivateFile } from '../desktop/pack/pick.mjs';
import { checkPublicText } from './privacy.mjs';

// 第一版只发布桌面程序、三只内置猫和配套说明。
const releaseCats = new Set(['orange', 'ragdoll', 'silver']);
const releaseDirs = new Set(['.github', 'desktop', 'typingcat', 'docs', 'scripts']);
const releaseDocs = new Set(['源码运行.md', 'setup.en.md', 'setup.ja.md', '项目结构.md', '安装包.md', '构建安装包.md', '发布清单.md']);

const root = fileURLToPath(new URL('../', import.meta.url));
const disk = name => path.join(root, name);
const files = new Set(), dirs = new Set();
const local = /(^|\/)(gen|node_modules|安装包|\.venv|__pycache__)(\/|$)|^desktop\/out(\/|$)/;

// Git 中被强制提交的 gen/ 也要报错。纯源码导出目录不依赖 Git，跳过常见本地产物。
function inventory() {
  const listed = fs.existsSync(disk('.git')) ? new Set(execFileSync('git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\0').filter(Boolean)) : null;
  if (listed) for (const name of listed) {
    assert(!local.test(name) && !isPrivateFile(name), '发布清单含本机设置、工作区数据或依赖，请检查 Git 索引及忽略规则');
  }
  // 不跟随符号链接。后续只读这里列出的仓库内普通文件。
  function walk(dir) {
    const before = files.size;
    for (const item of fs.readdirSync(disk(dir), { withFileTypes: true })) {
      const name = path.posix.join(dir, item.name);
      if (item.name === '.git' || local.test(name)) continue;
      if (dir === 'desktop/pack/工具' && item.name !== '许可原文') continue;
      if (item.isDirectory()) walk(name);
      else if (item.isFile() && (!listed || listed.has(name))) {
        // 没有 Git 时，环境变量文件同样会随文件夹分享。只按文件名阻止，不读原文。
        assert(!isPrivateFile(name), '发现本机配置、凭据、个人照片或日志，请移出待发布目录');
        files.add(name);
      }
    }
    if (files.size > before) dirs.add(dir);
  }
  walk('.');
  for (const name of listed ?? files) {
    const [dir, child] = name.split('/');
    if (child) assert(releaseDirs.has(dir), '发布清单含未经核对的目录，请先检查本次提交');
    if (dir === 'docs' && child !== '图') assert(releaseDocs.has(name.slice(5)), '发现发布清单外的文档，请先核对公开范围');
  }
}

function file(name) {
  assert(files.has(name), '缺少文件或文件已被忽略：' + name);
  return disk(name);
}
function json(name) {
  const source = fs.readFileSync(file(name), 'utf8');
  try { return JSON.parse(source); } catch { throw new Error('JSON 格式错误：' + name); }
}

function checkDocs() {
  // 安装指令会被用户单独复制给助手。即使脱离 README，也应能定位到同一个仓库。
  const { productName, repository } = json('desktop/package.json');
  const source = repository?.url?.match(/^git\+(https:\/\/github\.com\/[\w.-]+\/([\w.-]+))\.git$/);
  assert(source && repository.directory === 'desktop', '请在 desktop/package.json 指定 GitHub 源码地址及子目录');
  const [, url, project] = source;
  for (const ext of ['icns', 'ico']) file('desktop/icon/成品/' + productName + '.' + ext);
  let setupCommands;
  for (const lang of ['zh-CN', 'en', 'ja']) {
    const suffix = lang === 'zh-CN' ? '' : '.' + lang;
    file('CONTRIBUTING' + suffix + '.md');
    for (const kind of ['bug', 'idea']) file('.github/ISSUE_TEMPLATE/' + kind + (suffix ? '-' + lang : '') + '.yml');
    const locale = json('desktop/src/locales/' + lang + '.json');
    assert.equal(locale.title, suffix ? project : productName, lang + ' 窗口标题与产品名称不一致');
    const guide = suffix ? 'docs/setup' + suffix + '.md' : 'docs/源码运行.md';
    for (const name of ['README' + suffix + '.md', guide]) {
      const doc = fs.readFileSync(file(name), 'utf8').replaceAll('\r\n', '\n');
      const request = [...doc.matchAll(/^```text\n([\s\S]*?)^```$/gm)].find(m => m[1].includes('AGENTS.md'))?.[1];
      assert(request?.includes(guide) && request.split(/\s+/).includes(url),
        name + ' 的代装指令应包含完整仓库地址、AGENTS.md 和对应语言的源码指南');
    }
    const text = fs.readFileSync(file(guide), 'utf8').replaceAll('\r\n', '\n');
    const commands = [...text.matchAll(/^```(?:bash|powershell)\n([\s\S]*?)^```$/gm)].map(m => m[1].trim());
    assert(commands.some(block => block.includes('npm run setup:desktop')), guide + ' 缺少桌面快捷方式安装命令');
    setupCommands ??= commands;
    assert.deepEqual(commands, setupCommands, guide + ' 与中文版源码指南命令不一致');
  }
  for (const name of ['AGENTS.md', 'SECURITY.md', 'LICENSE', '素材许可.md', '第三方许可.md',
    'typingcat/i18n.js', 'desktop/src/i18n.js', 'desktop/tools/cli-i18n.mjs',
    'typingcat/assets-sound/许可清单.md', 'desktop/pack/工具/许可原文/LGPL-3.0.txt', 'desktop/pack/工具/许可原文/GPL-3.0.txt',
    'docs/项目结构.md']) file(name);
  for (const name of files) {
    if (!/\.(?:md|txt|[cm]?js|json|py|c|sh|html|css|svg|ya?ml|gitignore)$/i.test(name) &&
      name !== 'LICENSE') continue;
    const text = fs.readFileSync(file(name), 'utf8');
    checkPublicText(name, text);
    if (!name.endsWith('.md')) continue;
    assert(!/【\s*发布后补\s*】/.test(text), name + ' 仍有发布占位符');
    // 只查内联 Markdown 链接和 HTML 图片/链接的本地路径，忽略外部地址和锚点。
    const links = /\]\(\s*(?:<([^>]+)>|([^\s)]+))|<(?:img|a|source)\b[^>]*?\b(?:src|href|srcset)=["']([^"']+)["']/gi;
    for (const [, angle, plain, html] of text.matchAll(links)) {
      const href = (angle || plain || html).split(/[?#]/)[0];
      if (!href || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) continue;
      const target = path.posix.join(href.startsWith('/') ? '.' : path.posix.dirname(name), decodeURIComponent(href)).replace(/\/$/, '');
      assert(files.has(target) || dirs.has(target), name + ' 链接失效：' + href);
    }
  }
}

function checkVersion() {
  const { version, dependencies, devDependencies } = json('desktop/package.json');
  const lock = json('desktop/package-lock.json');
  assert(version && version === lock.version && version === lock.packages[''].version, 'desktop 版本号与锁文件不一致');
  const licenses = fs.readFileSync(file('第三方许可.md'), 'utf8');
  for (const [key, declared] of Object.entries({ dependencies, devDependencies })) {
    for (const [name, expected] of Object.entries(declared)) {
      assert(expected === lock.packages[''][key]?.[name] && expected === lock.packages['node_modules/' + name]?.version,
        name + ' 需要在依赖和锁文件中固定为相同版本');
      const row = licenses.split(/\r?\n/).map(line => line.split('|'))
        .find(cols => cols[1]?.split('（')[0].trim().toLowerCase() === name);
      assert(row?.[2]?.trim() === expected, '第三方许可中的版本未同步：' + name);
    }
  }
  if (process.env.GITHUB_REF_TYPE === 'tag') {
    assert.equal(process.env.GITHUB_REF_NAME?.replace(/^v/, ''), version, '发布标签与 desktop/package.json 版本号不一致');
  }
  return version;
}

// 对应 typingcat/framepack.js 的 TCAV v1 段表。只检查结构，不解码 AVIF。
function checkPack(name, spec) {
  const data = fs.readFileSync(file(name));
  const u32 = offset => data.readUInt32LE(offset);
  assert(spec.type === 'avifs' && data.length >= 12 && data.toString('ascii', 0, 4) === 'TCAV' && u32(4) === 1,
    name + ' 帧包格式错误');
  const segments = u32(8);
  let end = 12 + segments * 16, next = 0;
  assert(end <= data.length && segments === spec.keys?.length, name + ' 段表不完整');
  for (let k = 0; k < segments; k++) {
    const pos = 12 + k * 16;
    const offset = u32(pos), length = u32(pos + 4), first = u32(pos + 8), count = u32(pos + 12);
    assert(offset >= end && length >= 8 && offset + length <= data.length &&
      data.toString('ascii', offset + 4, offset + 8) === 'ftyp', name + ' 第 ' + k + ' 段边界或文件头错误');
    assert(count > 0 && first === next && first === spec.keys[k], name + ' 第 ' + k + ' 段帧号与清单不符');
    end = offset + length;
    next += count;
  }
  assert.equal(next, spec.count, name + ' 帧数与清单不符');
}

function visit(obj, fn) {
  if (!obj || typeof obj !== 'object') return;
  fn(obj);
  for (const child of Object.values(obj)) visit(child, fn);
}

const webps = new Set(), packs = new Set();
function checkManifest(dir, suffix = '') {
  const name = dir + '/manifest' + suffix + '.json';
  const m = json(name);
  const clips = new Map();
  if (m.count != null) clips.set('.', m.count); // 双猫过场的帧直接放在根目录
  visit(m, obj => {
    if (obj.dir && obj.i == null) clips.set(obj.dir, obj.count ?? obj.frames?.length);
    if (obj.mask) file(dir + '/' + obj.mask);
    if (obj.dir && obj.i != null) file(dir + '/' + obj.dir + '/' + String(obj.i).padStart(4, '0') + '.webp');
  });
  for (const mask of Object.values(m.masks ?? {})) file(dir + '/' + mask);
  if (m.plate) webps.add(dir + '/' + m.plate);
  assert(clips.size, name + ' 未列出动画');
  for (const [key, spec] of Object.entries(m.packs ?? {})) {
    const pack = dir + '/' + spec.file;
    assert.equal(clips.get(key), spec.count, name + ' 动画与帧包帧数不一致：' + key);
    checkPack(pack, spec);
    packs.add(pack);
  }
  for (const [clip, count] of clips) {
    assert(Number.isSafeInteger(count) && count > 0, name + ' 帧数无效：' + clip);
    if (m.packs?.[clip]) continue;
    const prefix = dir + '/' + (clip === '.' ? '' : clip + '/');
    for (let i = 0; i < count; i++) {
      const frame = prefix + String(i).padStart(4, '0') + '.webp';
      file(frame);
      webps.add(frame);
    }
  }
  return m;
}

function checkAssets() {
  const registry = json('typingcat/cats.json');
  const ids = new Set(registry.cats.map(cat => cat.id));
  assert(ids.size === registry.cats.length && ids.has(registry.default) && ids.has(registry.ref.id), '猫登记表有重复或未知的 ID');
  assert(ids.size === releaseCats.size && [...releaseCats].every(id => ids.has(id)),
    '内置猫名单与发布清单不同，请核对素材授权和发布范围。');
  for (const cat of registry.cats) {
    for (const size of ['p', 's', 'm', 'l']) assert(cat.assets[size]?.length, cat.id + ' 缺少尺寸：' + size);
    for (const dir of new Set(Object.values(cat.assets).flat())) {
      for (const suffix of ['', '.s2a', '.s2b', '.s3']) {
        const m = checkManifest('typingcat/' + dir, suffix);
        if (m.cat) assert.equal(m.cat, cat.id, dir + ' 与登记的猫不符');
      }
    }
    for (const dir of [cat.petting, cat.walk]) assert.equal(checkManifest('typingcat/' + dir).cat, cat.id, dir + ' 与登记的猫不符');
  }
  for (const { from, to, dir } of registry.transitions) {
    const m = checkManifest('typingcat/' + dir);
    assert(ids.has(from) && ids.has(to) && m.from === from && m.to === to, dir + ' 过场与登记表不符');
  }
  visit(json('typingcat/assets-sound/sound-map.json'), obj => {
    if (obj.file) file('typingcat/assets-sound/' + obj.file);
  });
  for (const name of files) {
    if (name.startsWith('typingcat/assets-') && /\.(webp|tcav)$/i.test(name)) {
      assert(webps.has(name) || packs.has(name), '发现清单以外的猫素材，请检查是否有个人素材残留：' + name);
    }
  }
  for (const frame of webps) {
    const data = fs.readFileSync(file(frame));
    assert(data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' &&
      data.readUInt32LE(4) + 8 === data.length, frame + ' WebP 文件头或长度错误');
  }
  return ids.size;
}

try {
  inventory();
  const version = checkVersion();
  const cats = checkAssets();
  checkDocs();
  console.log(`源码检查通过。版本 ${version}，${cats} 只猫，${webps.size} 张 WebP，${packs.size} 个 TCAV 帧包。`);
} catch (error) {
  console.error('源码检查未通过：' + error.message);
  process.exitCode = 1;
}
