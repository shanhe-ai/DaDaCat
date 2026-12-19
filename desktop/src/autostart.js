'use strict';
const path = require('node:path');
const { createHash } = require('node:crypto');

// 菜单和安装助手共用同一份系统状态。日常启动、查询、退出都不登记登录项。
function makeAutostart(app, { platform = process.platform, execPath = process.execPath, root = path.resolve(__dirname, '..') } = {}) {
  const mac = platform === 'darwin';
  const source = platform === 'win32' && !app.isPackaged;
  // 源码版需要把项目目录作为一个独立参数传给 Electron，不能只启动 electron.exe。
  const args = source ? [root] : [];
  const options = mac ? {} : { path: execPath, args };
  // 源码、安装版和不同目录下的免安装版都独立登记，不覆盖另一份程序。
  const target = source ? root : execPath;
  const name = (source ? 'DaDaCat.Source.' : 'DaDaCat.Desktop.') +
    createHash('sha256').update(target.toLowerCase()).digest('hex').slice(0, 16);

  function read() {
    try {
      if (mac) {
        // 源码版也从自己的 .app 启动。直接调试时不要把通用 Electron 登记为登录项。
        if (!execPath.includes('/哒哒猫.app/Contents/MacOS/')) return 'error';
        const { status, openAtLogin } = app.getLoginItemSettings(options);
        if (status === 'enabled') return 'on';
        if (status === 'not-registered') return 'off';
        // 临时签名的源码版首次查询也可能返回 not-found。允许用户尝试登记，
        // 但写入之后必须回读到 enabled 或待批准，仍找不到时报告失败。
        if (status === 'not-found' && openAtLogin === false) return 'off';
        if (status === 'requires-approval') return 'approval';
        return 'error';
      }
      if (platform !== 'win32') return 'error';
      // openAtLogin 只看默认名称，executableWillLaunchAtLogin 忽略参数。
      const { launchItems } = app.getLoginItemSettings(options);
      const item = launchItems.find(i => i.scope === 'user' && i.name.toLowerCase() === name.toLowerCase());
      if (!item) return 'off';
      const samePath = (a, b) => path.win32.isAbsolute(a) && path.win32.isAbsolute(b) && path.win32.relative(a, b) === '';
      if (!samePath(item.path, execPath) || item.args.length !== args.length ||
          !args.every((arg, i) => samePath(arg, item.args[i])) || typeof item.enabled !== 'boolean') return 'error';
      return item.enabled ? 'on' : 'disabled';
    } catch {
      return 'error';
    }
  }

  function set(enable) {
    if (typeof enable !== 'boolean') return 'error';
    const before = read();
    // 不重写已有登记，尤其不能绕过系统中待批准或手动停用的状态。
    if (before === 'error' || (enable ? before !== 'off' : before === 'off')) return before;
    if (!mac && enable && [execPath, ...args].map(s => '"' + s + '"').join(' ').length > 260) return 'tooLong';
    try {
      app.setLoginItemSettings(mac ? { openAtLogin: enable } : { ...options, name, openAtLogin: enable, enabled: enable });
    } catch {
      return 'error';
    }
    // 系统可能静默拒绝写入，不能把调用完成当作登记成功。
    const after = read();
    if (enable ? after === 'off' : after !== 'off') return 'error';
    return after;
  }
  return { read, set };
}

// 独立命令的回执。普通退出码（包括 0）不代表成功读取或写入。
const resultCodes = Object.freeze({ on: 71, off: 72, approval: 73, disabled: 74, tooLong: 75, error: 76 });
module.exports = { makeAutostart, resultCodes };
