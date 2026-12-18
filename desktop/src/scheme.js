'use strict';
// 自己的源 tcat://app/：只读 typingcat/ 里的文件和 src/page/ 里的注入文件；别的请求一律拦掉。
const fs = require('node:fs/promises');
const path = require('node:path');
const { protocol, session } = require('electron');

const SCHEME = 'tcat', ORIGIN = 'tcat://app';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: data:; frame-src 'self'; child-src 'self'; worker-src 'self' blob:; font-src 'self'; base-uri 'none'; form-action 'none'";
const PAGE = path.join(__dirname, 'page');

// 要在 app ready 之前调
function register() {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
}
// 页面文件一个字不改：只在送给窗口的时候，往 <head> 最前面插一行我们的脚本和样式（这样在页面自己的脚本之前就位，不会先闪一下背景）
const INJECT = {
  'index.html': '<script src="/__desk/layout.js"></script><script src="/__desk/shell.js"></script><link rel="stylesheet" href="/__desk/desk.css">',
  'cat.html': '<script src="/__desk/layout.js"></script><script src="/__desk/cat.js"></script><link rel="stylesheet" href="/__desk/desk.css">'
};
const DESK = { 'layout.js': path.join(__dirname, 'layout.js'), 'shell.js': path.join(PAGE, 'shell.js'), 'cat.js': path.join(PAGE, 'cat.js'), 'desk.css': path.join(PAGE, 'desk.css'),
  'guide.html': path.join(PAGE, 'guide.html'), 'guide.css': path.join(PAGE, 'guide.css'), 'guide.js': path.join(PAGE, 'guide.js') };

function handle(ses, root) {
  const stats = { root, blocked: [], blockedCount: 0, files: 0, missing: [] };
  const base = path.resolve(root);
  ses.protocol.handle(SCHEME, async (req) => {
    const none = (s) => new Response('', { status: s });
    let u; try { u = new URL(req.url); } catch (e) { return none(400); }
    if (u.host !== 'app' || (req.method !== 'GET' && req.method !== 'HEAD')) return none(403);
    let p; try { p = decodeURIComponent(u.pathname); } catch (e) { return none(400); }
    let file, inject = null;
    if (p.startsWith('/__desk/')) { file = DESK[p.slice(8)]; if (!file) return none(404); }
    else if (p.startsWith('/typingcat/')) {
      let rel = p.slice(11); if (rel === '') rel = 'index.html';
      file = path.resolve(base, rel);
      if (file !== base && !file.startsWith(base + path.sep)) return none(403);
      inject = INJECT[rel] || null;
    } else return none(404);
    try {
      let body = await fs.readFile(file);
      if (inject) {
        const s = body.toString('utf8');
        if (!/<head>/i.test(s)) throw new Error('页面里没有 <head>，注入不进去');
        body = s.replace(/<head>/i, (m) => m + inject);
      }
      stats.files++;
      return new Response(body, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache', 'content-security-policy': CSP } });
    } catch (e) { if (stats.missing.length < 50 && !stats.missing.includes(p)) stats.missing.push(p); return none(e && (e.code === 'ENOENT' || e.code === 'EISDIR') ? 404 : 500); }
  });
  ses.webRequest.onBeforeRequest((d, cb) => {
    const ok = d.url.startsWith(ORIGIN + '/') || d.url.startsWith('blob:' + ORIGIN + '/') || d.url.startsWith('data:') || d.url.startsWith('devtools:');
    if (!ok) { stats.blockedCount++; if (stats.blocked.length < 50) stats.blocked.push(d.url.slice(0, 120)); }
    cb({ cancel: !ok });
  });
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (e) => e.preventDefault());
  return stats;
}
// 浏览器内核自己在后台的联网也关掉（要在 ready 之前调）
function hardenSwitches(app) {
  const c = app.commandLine;
  c.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
  for (const s of ['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'disable-sync', 'no-pings', 'no-first-run']) c.appendSwitch(s);
}
// 软件绘制 2D 画布可减少显存中的帧缓存，但会增加 CPU 占用。
function softwareCanvas(app) { app.commandLine.appendSwitch('disable-accelerated-2d-canvas'); }
module.exports = { softwareCanvas, register, handle, hardenSwitches, SCHEME, ORIGIN, URL0: ORIGIN + '/typingcat/index.html' };
