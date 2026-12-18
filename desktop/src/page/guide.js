/* 权限引导：画面全由主进程说的状态决定（ask 还没点 / wait 等开关 / done 好了）。大窗和小板是同一个页面，看网址结尾是哪个 */
(function () {
  'use strict';
  const G = window.deskGuide, $ = (id) => document.getElementById(id), board = location.search === '?board';
  document.body.dataset.view = board ? 'board' : 'big';
  G.onState((s) => {
    const d = document.body.dataset, flag = (k, v) => { if (v) d[k] = '1'; else delete d[k]; };
    d.st = s.st;
    flag('slow', s.slow && !s.moved); flag('at', s.at && s.went); flag('file', s.file); flag('moved', s.moved);
    const msg = key => s.messages[key].replaceAll('{name}', () => s.name);
    document.documentElement.lang = s.language;
    document.title = s.title;
    for (const e of document.querySelectorAll('[data-msg]')) e.textContent = msg(e.dataset.msg);
    for (const e of document.querySelectorAll('.name')) e.textContent = s.name;
    $('x').setAttribute('aria-label', msg('close'));
    $('x').title = msg('later');
    if (s.icon && $('img').src !== s.icon) $('img').src = s.icon;
    $('big').textContent = msg(s.file ? (s.at ? 'above' : 'drag') : 'enable');
    $('mid').textContent = msg(s.file ? 'listed' : 'add');
    $('openText').textContent = msg(s.at ? 'wrongPage' : 'closed');
    $('tiny').textContent = s.file ? msg('add') : '';
    d.localized = '1';
  });
  $('go').onclick = $('again').onclick = () => G.act('go');
  $('later').onclick = $('x').onclick = () => G.act('later');
  $('restart').onclick = () => G.act('restart');
  $('icon').addEventListener('dragstart', (e) => { e.preventDefault(); G.act('drag'); }); // 页面自己不拖，请主进程拖出真的程序
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') G.act('later'); });
  G.act('hello');
})();
