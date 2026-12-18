// Exercise the shipped preload and HTML without invoking any macOS permission APIs.
'use strict';
const { BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { translations } = require('../src/i18n');
const { BOARD, INTRO } = require('../src/guide');
const { ORIGIN } = require('../src/scheme');

async function waitUntil(wc, script, label) {
  for (let i = 0; i < 100; i++) {
    if (await wc.executeJavaScript(script)) return;
    await delay(40);
  }
  assert.fail(label);
}

async function checkGuide() {
  for (const view of ['big', 'board']) {
    const size = view === 'big' ? INTRO : { width: BOARD.width, height: BOARD.height + 2 * BOARD.row };
    const win = new BrowserWindow({ ...size, frame: false, show: false, useContentSize: true,
      webPreferences: { preload: path.resolve(__dirname, '../src/preload-guide.js'),
        nodeIntegration: false, offscreen: true, sandbox: true, contextIsolation: true, backgroundThrottling: false }
    });
    const wc = win.webContents;
    try {
      await win.loadURL(ORIGIN + '/__desk/guide.html?' + view);
      for (const [language, strings] of Object.entries(translations)) {
        const options = { title: strings.title, language, messages: strings.guide, name: '哒哒猫' };
        wc.send('guide:state', { ...options, st: view === 'big' ? 'ask' : 'wait', slow: true, file: true });
        await waitUntil(wc, 'document.documentElement.lang === ' + JSON.stringify(language), 'guide locale ' + language);
        const summary = await wc.executeJavaScript(`({
          go: document.querySelector('#go').textContent,
          title: document.title,
          instructions: document.body.innerText,
          overflow: [...document.querySelectorAll('body, main, footer, .row, .more, .board')].some(el =>
            el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        })`);
        assert.equal(summary.go, strings.guide.go);
        assert.equal(summary.title, strings.title);
        assert.match(summary.instructions, /哒哒猫/);
        assert.doesNotMatch(summary.instructions, /undefined|\{name\}/);
        assert.equal(summary.overflow, false, 'guide overflow ' + language + ' ' + view);
        wc.send('guide:state', { ...options, st: 'done' });
        await waitUntil(wc, 'document.body.innerText.includes(' + JSON.stringify(strings.guide.done) + ')', 'guide done ' + language);
      }
    } finally { win.destroy(); }
  }
}

async function checkLanguage(wc, language) {
  wc.send('desk:mode', { language, hook: true, visible: true, sound: false });
  await waitUntil(wc, 'document.documentElement.lang === ' + JSON.stringify(language), 'shell language ' + language);
  const data = await wc.executeJavaScript(`({
    frame: CatShell.frame().contentDocument.documentElement.lang,
    title: document.title,
    cats: CatShell.cats,
    keys: __desk.state().keys
  })`);
  assert.equal(data.frame, language);
  assert.equal(data.title, translations[language].title);
  assert.equal(data.keys, false);
  assert.equal(data.cats.length, 3);
  for (const cat of data.cats) assert.equal(cat.name, translations[language].cats[cat.id]);
}
module.exports = { checkLanguage, checkGuide };
