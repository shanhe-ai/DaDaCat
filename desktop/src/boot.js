'use strict';
// 仅 npm start 请求一次启动回执。只接受随机编号，不接受调用者传入的路径。
const fs = require('node:fs');
const path = require('node:path');
const flag = process.argv.find(arg => /^--typingcat-start=[a-zA-Z0-9]{6}$/.test(arg));
if (!flag || !fs.existsSync(path.join(__dirname, '../tools/start.mjs'))) {
  require('./main').start();
} else {
  const folder = path.join(__dirname, '../out/.start-' + flag.slice(-6));
  let sent = false;
  function onLaunch(status) {
    if (sent) return;
    sent = true;
    try {
      if (fs.lstatSync(folder).isDirectory()) fs.writeFileSync(path.join(folder, 'status'), status, { flag: 'wx', mode: 0o600 });
    } catch { /* 启动器已退出或超时，桌宠仍可独立工作 */ }
  }
  function fail() {
    onLaunch('failed');
    require('electron').app.exit(1);
  }
  try { require('./main').start({ onLaunch })?.whenReady.catch(fail); }
  catch { fail(); }
}
