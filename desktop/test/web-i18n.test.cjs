'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '../../typingcat', file), 'utf8');
const source = new vm.Script(read('i18n.js'));
const languageKey = 'typingcat.v6.language';

function page({ url = 'https://example.test/', parent, storage = {}, languages = ['ja-JP'] } = {}) {
  const events = {};
  const picker = { dataset: { i18nLabel: 'language' }, addEventListener(k, fn) { events[k] = fn; }, setAttribute(k, v) { this[k] = v; } };
  const box = { value: 'Test かな', dataset: { i18nPlaceholder: 'tryText' } };
  const controls = [picker, box];
  const ctx = vm.createContext({
    URL, URLSearchParams, location: new URL(url),
    navigator: { languages, language: languages[0] },
    document: { documentElement: {}, getElementById: id => id === 'language-picker' ? picker : null, querySelectorAll: () => controls },
    addEventListener(k, fn) { events[k] = fn; },
    history: { replaceState(state, unused, href) { ctx.location = href; } },
    localStorage: { getItem: key => storage[key], setItem: (key, value) => { storage[key] = value; } }
  });
  ctx.window = ctx;
  ctx.parent = parent || ctx;
  source.runInContext(ctx);
  return { ctx, events, picker, box, controls, ui: ctx.TCI18n };
}

test('网页三语词条、插值和可访问性属性齐全，和桌面端内置猫名一致', () => {
  const { ui } = page();
  const { translations } = require('../src/i18n');
  const keys = Object.keys(ui.messages.en);
  const variables = text => (text.match(/\{\w+\}/g) || []).sort();
  assert.deepEqual(Object.keys(ui.messages), ['zh-CN', 'en', 'ja']);
  for (const [lang, catalog] of Object.entries(ui.messages)) {
    assert.equal(catalog.app, lang === 'zh-CN' ? '哒哒猫' : 'DaDaCat');
    assert.equal(catalog.app, translations[lang].title);
    assert.deepEqual(Object.keys(catalog), keys);
    for (const key of keys) {
      assert.ok(catalog[key]?.trim(), lang + ' ' + key);
      assert.deepEqual(variables(catalog[key]), variables(ui.messages.en[key]), lang + ' ' + key);
    }
    ui.setLanguage(lang);
    for (const { id, name } of JSON.parse(read('cats.json')).cats) {
      assert.equal(ui.catName(id, name), translations[lang].cats[id]);
    }
    assert.equal(ui.catName('my-cat', 'ルナ'), 'ルナ');
    assert.equal(ui.catName('toString', 'Mochi'), 'Mochi');
    assert.equal(ui.catName('orange', 'Sunny'), 'Sunny');
    assert.ok(ui.t('currentCat', { name: 'Mochi' }).includes('Mochi'));
  }
  for (const file of ['cat.html', 'index.html']) {
    const html = read(file);
    assert.ok(html.indexOf('src="i18n.js"') >= 0 && html.indexOf('src="i18n.js"') < html.indexOf('src="sound.js"'));
    for (const [, key] of html.matchAll(/data-i18n(?:-label|-title|-placeholder)?="([^"]+)"/g)) {
      assert.ok(keys.includes(key), 'missing ' + key);
    }
  }
  for (const file of ['index.html', 'player.js', 'petting.js', 'interact.js', 'framepack.js']) {
    for (const [, key] of read(file).matchAll(/(?:I18n\.t\(|i18n(?:Label|Title|Placeholder)?:\s*)'([^']+)'/g)) {
      assert.ok(keys.includes(key), file + ' missing ' + key);
    }
  }
});

test('网址优先于偏好，系统语言回退到英语，存储不可用时仍可切换', () => {
  const storage = { [languageKey]: 'en' };
  const { ctx, ui, picker, events, box } = page({ storage, url: 'https://example.test/?lang=zh-TW&size=p#view' });
  assert.equal(ui.language, 'zh-CN');
  assert.equal(storage[languageKey], 'en');
  assert.equal(picker['aria-label'], '语言');
  picker.value = 'auto';
  events.change();
  assert.equal(ui.language, 'ja');
  assert.equal(picker['aria-label'], '言語');
  assert.equal(ctx.location.searchParams.get('lang'), 'auto');
  assert.equal(ctx.location.searchParams.get('size'), 'p');
  assert.equal(ctx.location.hash, '#view');
  ctx.navigator.languages = ['fr-FR', 'en-GB'];
  events.languagechange();
  assert.equal(ui.language, 'en');
  assert.equal(box.value, 'Test かな');
  assert.match(box.placeholder, /sensitive/);
  assert.equal(ui.setLanguage('https://example.invalid/'), false);
  assert.equal(storage[languageKey], 'auto');
  assert.equal(page({ languages: ['fr'] }).ui.language, 'en');
  const denied = new Proxy({}, { get() { throw new Error(); }, set() { throw new Error(); } });
  const { ui: next } = page({ storage: denied });
  assert.equal(next.setLanguage('zh-CN'), true);
  assert.equal(next.language, 'zh-CN');
});

test('网页外壳与两个换猫页面同步，无需重载，不保存试打文字，旧页卸载后解除订阅', () => {
  const storage = {};
  const host = page({ storage });
  const frame = () => page({ parent: host.ctx, storage, url: 'https://example.test/cat.html?embedded=1&lang=en' });
  const a = frame(), b = frame();
  const button = { dataset: {} };
  a.controls.push(button);
  a.ui.bind(button, { i18n: 'pet', i18nTitle: 'petTip' });
  assert.equal(button.textContent, 'なでる');
  a.picker.value = 'en';
  a.events.change();
  assert.equal(button.textContent, 'Pet the cat');
  assert.equal(b.ui.language, 'en');
  assert.equal(host.ctx.document.documentElement.lang, 'en');
  assert.equal(a.box.value, 'Test かな');
  assert.deepEqual(storage, { [languageKey]: 'en' });
  a.events.pagehide();
  host.ui.setLanguage('zh-CN');
  assert.equal(b.ui.language, 'zh-CN');
  assert.equal(frame().ui.language, 'zh-CN');
  assert.equal(a.ui.language, 'en');
  assert.equal(page({ storage }).ui.language, 'zh-CN');
});

test('桌面网页只跟随主进程语言，不读写浏览器偏好', () => {
  const storage = { [languageKey]: 'zh-CN' };
  const host = page({ storage, url: 'tcat://app/index.html?lang=en' });
  const child = page({ storage, parent: host.ctx, url: 'tcat://app/cat.html?embedded=1' });
  assert.equal(child.ui.language, 'en');
  host.ui.setLanguage('ja');
  assert.equal(child.ctx.document.documentElement.lang, 'ja');
  assert.deepEqual(storage, { [languageKey]: 'zh-CN' });
});
