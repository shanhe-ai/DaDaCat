'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { Settings } = require('../src/settings');
const { translations, languages, validChoice, resolveLanguage, catLabel } = require('../src/i18n');

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typingcat-language-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('语言选择按手动、系统偏好、英语的顺序解析，忽略非法值', () => {
  assert.equal(resolveLanguage('ja', ['en-GB']), 'ja');
  assert.equal(resolveLanguage('auto', ['fr-FR', 'ja_JP.UTF-8', 'en']), 'ja');
  assert.equal(resolveLanguage('auto', ['zh-Hant-HK']), 'zh-CN');
  assert.equal(resolveLanguage('auto', ['EN-us', 'ja']), 'en');
  for (const bad of [null, false, ['en'], 'constructor', '__proto__', 'jp', 'ja/path']) {
    assert.equal(validChoice(bad), false);
    assert.equal(resolveLanguage(bad, ['de']), 'en');
  }
});

test('旧设置升级和重启都保留其他偏好，非法语言回到跟随系统', t => {
  const dir = scratch(t);
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ size: 'l', sound: false, globalKeys: false }));
  const prefs = new Settings(dir);
  assert.equal(prefs.get('language'), 'auto');
  prefs.set('language', 'ja');
  prefs.flush();
  const updated = new Settings(dir);
  assert.equal(updated.get('language'), 'ja');
  assert.equal(updated.get('size'), 'l');
  assert.equal(updated.get('sound'), false);
  assert.equal(updated.get('globalKeys'), false);
  fs.writeFileSync(file, '{"language":"__proto__"}');
  assert.equal(new Settings(dir).get('language'), 'auto');
});

test('三份词表的键和变量一致，权限提示无缺失，用户自定义名字保留', () => {
  function schema(o) {
    if (typeof o === 'string') {
      assert.ok(o.trim());
      return o.match(/\{\w+\}/g)?.sort() || [];
    }
    return Object.fromEntries(Object.entries(o).map(([k,v]) => [k, schema(v)]));
  }
  const guide = fs.readFileSync(path.join(__dirname, '../src/page/guide.html'), 'utf8');
  for (const [lang, strings] of Object.entries(translations)) {
    assert.deepEqual(schema(strings), schema(translations['zh-CN']));
    for (const [, key] of guide.matchAll(/data-msg="(\w+)"/g)) assert.ok(strings.guide[key]);
    assert.equal(catLabel(lang, { id: 'ragdoll', name: '布偶猫' }), strings.cats.ragdoll);
    assert.equal(catLabel(lang, { id: 'mycat', name: 'みかん' }), 'みかん');
    assert.equal(catLabel(lang, { id: 'silver', name: 'Mochi' }), 'Mochi');
  }
});

// Load the actual menu builder without creating a window or listening for keystrokes.
test('切换菜单语言时不重载窗口或改动猫咪与按键设置，切回系统语言会应用当前偏好', async t => {
  const dir = scratch(t);
  const app = Object.assign(new EventEmitter(), {
    setName() {}, setPath() {}, getPath: () => dir, requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}), getPreferredSystemLanguages: () => ['ja-JP']
  });
  const mod = { exports: {} };
  const electron = { app, ipcMain: new EventEmitter(), Menu: { buildFromTemplate: rows => rows } };
  const modules = {
    electron, './layout': require('../src/layout'), './guide': {},
    './scheme': { ORIGIN: 'tcat://app', register() {}, hardenSwitches() {}, softwareCanvas() {} },
    './settings': { Settings }, './i18n': require('../src/i18n'), './keys': require('../src/keys'),
    './mackeys': { MacKeyHook: class {} }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), {
    module: mod, process: { platform: 'win32' }, setTimeout, require: id => modules[id] || require(id)
  });
  const api = mod.exports.start({ userData: dir });
  const events = [];
  const state = { ready: true, cats: [{id: 'orange', name: '橘猫'}, {id: 'milo', name: 'Milo'}], cat: 'milo', keys: false, petOk: true, hang: 'off' };
  api.S.win = { isDestroyed: () => false, setTitle() {}, webContents: {
    isCrashed: () => false, send: (channel, m) => events.push([channel, m.language]),
    executeJavaScript: async js => { assert.match(js, /__desk.state/); return state; }
  } };
  t.after(() => clearTimeout(api.settings.timer));
  api.hook.error = 'sensitive-error';
  for (const value of [...Object.keys(languages), 'auto']) {
    const menu = (await api.buildMenu()).find(item => item.id === 'language');
    menu.submenu.find(item => item.id === 'language-' + value).click();
    const lang = value === 'auto' ? 'ja' : value;
    assert.deepEqual(events.at(-1), ['desk:mode', lang]);
    const rows = await api.buildMenu();
    assert.equal(rows[0].label, translations[lang].cats.orange);
    assert.equal(rows[1].label, 'Milo');
    assert.ok(rows[1].checked);
    assert.equal(rows.at(-1).label, translations[lang].menu.quit);
    assert.equal(rows.find(item => item.id === 'language').submenu.filter(item => item.checked).length, 1);
    for (const item of rows.flatMap(i => [i, ...(i.submenu || [])])) {
      if (item.type !== 'separator') assert.ok(item.label && !/sensitive-error|undefined|\{key\}/.test(item.label));
    }
  }
  api.setLanguage('__proto__');
  assert.equal(events.length, 4);
  assert.equal(api.settings.get('language'), 'auto');
  assert.equal(api.settings.get('globalKeys'), true);
});
