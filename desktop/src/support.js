'use strict';

// 只允许主进程菜单选择固定地址。页面、翻译和本地设置均不提供网址。
const links = Object.freeze({
  star: 'https://github.com/shanhe-ai/DaDaCat',
  library: 'https://shanhe.pro/',
  feedback: 'https://github.com/shanhe-ai/DaDaCat/issues'
});

function makeSupport({ openURL, onFailure }) {
  return async function openSupport(id) {
    if (typeof id !== 'string' || !Object.hasOwn(links, id)) return false;
    const url = links[id];
    try {
      await openURL(url);
      return true;
    } catch {
      onFailure(url);
      return false;
    }
  };
}

module.exports = { makeSupport };
