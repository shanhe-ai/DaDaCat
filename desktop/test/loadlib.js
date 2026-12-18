'use strict'; // 只看预编译的监听库装不装得进来（不开始听）
module.exports = async (T) => { const m = require('uiohook-napi'); T.results.lib = { loaded: typeof m.uIOhook.start === 'function', file: Object.keys(require.cache).filter((f) => f.endsWith('.node')), arch: process.arch }; };
