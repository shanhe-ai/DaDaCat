'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { Settings } = require('../src/settings');
const { makeSupport } = require('../src/support');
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
function menuApp(t, { openURL, shell, dialog, autostart } = {}) {
  const dir = scratch(t);
  const app = Object.assign(new EventEmitter(), {
    setName() {}, setPath() {}, getPath: () => dir, requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}), getPreferredSystemLanguages: () => ['ja-JP']
  });
  const mod = { exports: {} };
  const popups = [];
  const electron = {
    app, ipcMain: new EventEmitter(), shell, dialog,
    Menu: { buildFromTemplate: rows => Object.assign(rows, { popup: () => popups.push('cat') }) }
  };
  const modules = {
    electron, './layout': require('../src/layout'), './guide': {}, './support': { makeSupport },
    './autostart': { makeAutostart: () => ({ read: () => 'off', set: assert.fail }) },
    './scheme': { ORIGIN: 'tcat://app', register() {}, hardenSwitches() {}, softwareCanvas() {} },
    './settings': { Settings }, './i18n': require('../src/i18n'), './keys': require('../src/keys'),
    './mackeys': { MacKeyHook: class {} }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), {
    module: mod, process: { platform: 'win32' }, setTimeout, require: id => modules[id] || require(id)
  });
  const api = mod.exports.start({ userData: dir, openURL, autostart, noHook: true });
  const events = [];
  const state = { ready: true, cats: [{id: 'orange', name: '橘猫'}, {id: 'milo', name: 'Milo'}], cat: 'milo', keys: false, petOk: true, hang: 'off' };
  api.S.tray = { setToolTip() {}, popUpContextMenu: () => popups.push('tray') };
  api.S.win = { isDestroyed: () => false, setTitle() {}, webContents: {
    isCrashed: () => false, send: (channel, m) => events.push([channel, m.language]),
    executeJavaScript: async js => { assert.match(js, /__desk.state/); return state; }
  } };
  t.after(() => clearTimeout(api.settings.timer));
  return { api, events, popups };
}

test('切换菜单语言时不重载窗口或改动猫咪与按键设置，切回系统语言会应用当前偏好', async t => {
  const { api, events } = menuApp(t);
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

test('猫咪和托盘共用系统登录项，启动、切换语言和打开菜单都不修改它', async t => {
  let state = 'off';
  const writes = [];
  const { api } = menuApp(t, { autostart: {
    read: () => state,
    set(on) { writes.push(on); state = on ? 'on' : 'off'; return state; }
  } });
  const item = async atCursor => (await api.popMenu(atCursor)).find(i => i.id === 'autostart');
  for (const lang of Object.keys(languages)) {
    api.setLanguage(lang);
    const rows = await api.buildMenu();
    const row = rows[rows.findIndex(i => i.id === 'language') - 1];
    assert.equal(row.id, 'autostart');
    assert.equal(row.type, 'checkbox');
    assert.equal(row.label, translations[lang].menu.autostart);
    assert.equal(row.checked, false);
  }
  assert.deepEqual(writes, []);
  const prefs = { ...api.settings.data };
  const cat = await item(true);
  await cat.click({ ...cat, checked: true });
  api.S.hidden = true;
  const tray = await item(false);
  assert.equal(tray.checked, true);
  await tray.click({ ...tray, checked: false });
  assert.equal((await item(false)).checked, false);
  state = 'on'; // 用户直接在系统中调整后，下次打开菜单应反映新状态。
  assert.equal((await item(false)).checked, true);
  assert.deepEqual(writes, [true, false]);
  assert.deepEqual(api.settings.data, prefs);
});

test('登录项写入失败时不误报开启，待批准或被系统禁用时提示并允许撤销', async t => {
  const errors = [], notices = [];
  let state = 'off', result;
  const { api } = menuApp(t, {
    autostart: {
      read: () => state,
      set(on) {
        assert.notEqual(state, 'error', '无法读取状态时不得写入登录项');
        if (on && ['error', 'tooLong'].includes(result)) return result;
        state = on ? result : 'off';
        return state;
      }
    },
    dialog: {
      showErrorBox: (_title, detail) => errors.push(detail),
      showMessageBox: async ({ detail }) => { notices.push(detail); return { response: 0 }; }
    }
  });
  api.setLanguage('en');
  const { login } = translations.en;
  const item = async () => (await api.buildMenu()).find(i => i.id === 'autostart');
  for (result of ['error', 'tooLong', 'approval', 'disabled']) {
    const row = await item();
    assert.equal(row.checked, false);
    await row.click({ ...row, checked: true });
    const updated = await item();
    if (result === 'error' || result === 'tooLong') {
      assert.equal(updated.checked, false);
      assert.deepEqual(errors.splice(0), [result === 'error' ? login.winError : login.tooLong]);
    } else {
      assert.deepEqual(notices.splice(0), [login[result + 'Help']]);
      assert.equal(updated.checked, true);
      assert.ok(updated.label.endsWith(login[result]));
      assert.notEqual(updated.enabled, false);
      await updated.click({ ...updated, checked: false });
      assert.equal(state, 'off');
    }
  }
  state = 'error';
  const unknown = await item();
  assert.equal(unknown.checked, false);
  assert.ok(unknown.label.endsWith(login.error));
  await unknown.click();
  assert.deepEqual(errors, [login.winError]);
  assert.deepEqual(notices, []);
});

test('猫咪和托盘菜单的三语外链顺序一致，只有主动点击才交给浏览器', async t => {
  const opened = [];
  const targets = ['https://github.com/shanhe-ai/DaDaCat', 'https://shanhe.pro/', 'https://github.com/shanhe-ai/DaDaCat/issues'];
  const { api, popups } = menuApp(t, { openURL: url => opened.push(url) });
  for (const lang of Object.keys(languages)) {
    api.setLanguage(lang);
    const m = translations[lang].menu;
    for (const mode of ['cat', 'hidden', 'locked']) {
      const atCursor = mode === 'cat';
      api.S.hidden = mode === 'hidden';
      api.S.locked = mode === 'locked';
      const rows = await api.popMenu(atCursor);
      assert.equal(popups.pop(), atCursor ? 'cat' : 'tray');
      const [language, before, star, about, after, visibility, quit] = rows.slice(-7);
      assert.equal(language.id, 'language');
      assert.equal(before.type, 'separator');
      assert.deepEqual([star.id, star.label], ['support-star', m.star]);
      assert.deepEqual([about.id, about.label], ['support-about', m.about]);
      assert.notEqual(about.enabled, false);
      assert.deepEqual(Array.from(about.submenu, i => [i.id, i.label]), [
        ['support-library', m.library], ['support-feedback', m.feedback]
      ]);
      assert.equal(after.type, 'separator');
      assert.equal(visibility.label, api.S.hidden ? m.show : m.hide);
      assert.equal(quit.label, m.quit);
      assert.deepEqual(opened, []);
      for (const [i, item] of [star, ...about.submenu].entries()) {
        assert.notEqual(item.enabled, false);
        await item.click();
        assert.deepEqual(opened.splice(0), [targets[i]]);
      }
    }
  }
});

test('外链只接受固定标识，拒绝未知地址、原型属性和隐式字符串转换', async () => {
  const open = makeSupport({ openURL: assert.fail, onFailure: assert.fail });
  for (const id of ['https://example.invalid/', 'toString', '__proto__', 'constructor', '', null, ['star']]) {
    assert.equal(await open(id), false);
  }
});

test('打开外链失败时只显示当前语言的提示和固定网址，退出时不再提示', async t => {
  const opened = [], errors = [];
  const project = 'https://github.com/shanhe-ai/DaDaCat';
  const { api } = menuApp(t, {
    shell: { openExternal: async url => { opened.push(url); throw new Error('sensitive-error'); } },
    dialog: { showErrorBox: (...args) => errors.push(args) }
  });
  for (const lang of Object.keys(languages)) {
    api.setLanguage(lang);
    const star = (await api.buildMenu()).find(item => item.id === 'support-star');
    await star.click();
    assert.deepEqual(opened.splice(0), [project]);
    assert.deepEqual(errors.splice(0), [[translations[lang].support.openFailed, project]]);
  }
  const star = (await api.buildMenu()).find(item => item.id === 'support-star');
  const opening = star.click();
  api.S.quitting = true;
  await opening;
  assert.deepEqual(errors, []);
});
