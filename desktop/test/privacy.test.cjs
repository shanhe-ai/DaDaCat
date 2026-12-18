'use strict';
// 只读仓库中的 JS 和打字清单。页面、画布、解码、按键和存储都是内存模拟，无需 Electron。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { KeyFeed, KeyHook } = require('../src/keys');
const read = name => fs.readFileSync(path.join(__dirname, '../..', name), 'utf8');
function element() {
  return {
    value: '', style: {}, dataset: {}, children: [],
    focus() {}, setAttribute() {}, addEventListener() {}, classList: { toggle() {}, remove() {} },
    getContext: () => ({ setTransform() {}, drawImage() {}, clearRect() {} }),
    appendChild(el) { el.parent = this; this.children.push(el); this.firstChild = this.children[0]; return el; },
    remove() { const list = this.parent.children; list.splice(list.indexOf(this), 1); },
  };
}

function page({ platform = 'MacIntel', storage = {}, url = 'tcat://app/cat.html?embedded=1' } = {}) {
  const nodes = { keypop: element(), box: element(), cat: element(), debug: element() };
  const listeners = {};
  const hooks = {};
  const frame = {};
  const location = new URL(url);
  location.replace = () => {};
  const ctx = vm.createContext({
    navigator: { platform, language: 'zh-CN', languages: ['zh-CN'] }, performance, URL, URLSearchParams, location, console, Blob,
    requestAnimationFrame() {}, scrollTo() {}, setTimeout() {}, getComputedStyle: () => ({ opacity: 1 }),
    createImageBitmap: async (_, opts) => ({ width: opts?.resizeWidth || 840, height: opts?.resizeHeight || 800, close() {} }),
    async fetch(input) {
      const name = new URL(input, location).pathname.slice(1);
      if (name.endsWith('.webp')) return { ok: true, blob: async () => new Blob([], { type: 'image/webp' }) };
      if (!/^(cats|unitspeed|assets-(v6|silver|ragdoll|pet\/orange)\/manifest)\.json$/.test(name)) return { ok: false };
      return { ok: true, headers: { get: () => 'application/json' }, json: async () => JSON.parse(read('typingcat/' + name)) };
    },
    document: {
      visibilityState: 'visible', body: element(), head: element(), documentElement: element(), createElement: element,
      getElementById: id => nodes[id] || null, querySelectorAll: () => [], querySelector: () => null,
      addEventListener(k, fn) { listeners[k] = fn; },
    },
    localStorage: {
      getItem: k => storage[k] ?? null, setItem: (k, v) => { storage[k] = v; },
    },
    sessionStorage: { removeItem() {}, setItem: (k, v) => { storage['session:' + k] = v; } },
    addEventListener(k, fn) { listeners[k] = fn; },
    deskBridge: {
      onKey(fn) { hooks.key = fn; }, onMode(fn) { hooks.mode = fn; }, onCursor() {}, onCarry() {},
    },
    TCDeskLayout: {}, CatShell: { frame: () => frame, frames: () => [frame] },
  });
  ctx.parent = ctx.window = frame.contentWindow = ctx;
  const run = filename => vm.runInContext(read(filename), ctx, { filename });
  if (location.protocol === 'tcat:') run('desktop/src/page/shell.js');
  run('typingcat/i18n.js');
  run('typingcat/keypop.js');
  return { ctx, run, nodes, listeners, hooks, storage };
}

async function load(options) {
  const env = page(options);
  env.run('typingcat/sound.js');
  env.run('typingcat/player.js');
  await env.ctx.TC.ready;
  return { ...env, tc: env.ctx.__tc };
}

test('键盘监听失败只报告所在环节，菜单不显示错误原文', () => {
  const hook = new KeyHook(new KeyFeed(() => {}), {
    load() { throw Object.assign(new Error('private-folder'), { code: 'private-value' }); },
  });
  hook.start();
  assert.equal(hook.error, '键盘监听组件未载入');
  hook.dispose();
});

test('素材加载失败不把传入的私人目录名显示在页面或打印到控制台', async () => {
  const { ctx, run, nodes } = page({ url: 'tcat://app/cat.html?embedded=1&assets=private-folder' });
  const lines = [];
  nodes.loading = element();
  ctx.console = { warn: (...args) => lines.push(args.join(' ')), error: (...args) => lines.push(args.join(' ')) };
  run('typingcat/player.js');
  await assert.rejects(ctx.TC.ready, /素材没载好/);
  assert.match(nodes.loading.textContent, /清单/);
  assert.doesNotMatch(lines.join('') + nodes.loading.textContent, /private-folder/);
});

test('新用户默认关闭显示按键，升级保留原先选择，读取失败仍关闭', () => {
  for (const platform of ['MacIntel', 'Win32']) {
    for (const old of [null, '0', '1']) {
      for (const migrated of [false, true]) {
        const storage = {};
        if (old !== null) storage['typingcat.keys'] = old;
        if (migrated) storage['typingcat.keys.defaultV2'] = '1';
        const before = { ...storage };
        const { ctx } = page({ platform, storage });
        assert.equal(ctx.TCKeyPop.isEnabled(), old === '1');
        assert.deepEqual(storage, before);
      }
    }
  }
  const denied = new Proxy({}, { get() { throw new Error('存储不可用'); } });
  assert.equal(page({ storage: denied }).ctx.TCKeyPop.isEnabled(), false);
  assert.equal(page({ url: 'tcat://app/cat.html?keys=1' }).ctx.TCKeyPop.isEnabled(), false);
});

test('模拟全局输入能按住、松开、连打和收爪，页面没有逐键历史或键码事件', async () => {
  const { ctx, tc, hooks, nodes, storage } = await load({ url: 'tcat://app/cat.html?embedded=1&debug=1' });
  const feed = new KeyFeed(hooks.key);
  const before = { ...storage };
  let delivered = 0, leaked = false, sawRun = false;
  ctx.TC.on('key', e => { delivered++; if ('code' in e || 'key' in e) leaked = true; });
  feed.press('KeyF'); feed.press('KeyF');
  assert.equal(delivered, 1);
  assert.equal(tc.state().mode, 'unit');
  assert.equal('code' in tc.state().unit, false);
  tc.step(220);
  assert.equal(tc.state().unit.phase, 'hold');
  feed.release('KeyF');
  tc.step(4500);
  assert.equal(tc.state().mode, 'idle');
  for (let i = 0; i < 120; i++) {
    const key = i % 2 ? 'KeyJ' : 'KeyF';
    feed.press(key); feed.release(key);
    tc.step(85);
    sawRun ||= tc.state().mode === 'run';
    assert.doesNotMatch(JSON.stringify(tc.state()), /Key[JF]/);
  }
  assert.ok(sawRun);
  assert.equal(delivered, 121);
  assert.equal(leaked, false);
  tc.step(4500);
  assert.equal(tc.state().mode, 'idle');
  assert.equal(tc.state().pending, 0);
  assert.equal(tc.state().kps, 0);
  assert.equal(feed.held.size, 0);
  assert.equal(tc.keycaps().length, 0);
  assert.equal(nodes.box.readOnly, true);
  assert.equal(nodes.box.value, '');
  assert.doesNotMatch(nodes.debug.textContent || '', /Key[JF]/);
  for (const k of ['log', 'runEnters', 'stops', 'events']) assert.equal(k in tc, false);
  assert.equal('log' in ctx.TCSound, false);
  assert.deepEqual(storage, before);
  tc.dispose();
});

test('打开才弹出键帽，过期、关闭、隐藏后清除，旧节点不保留文字', async () => {
  const { ctx, tc, hooks, nodes, storage } = await load();
  ctx.__desk.keys(true);
  const tap = () => { hooks.key('KeyF', true); hooks.key('KeyF', false); };
  tap();
  const cap = nodes.keypop.children[0];
  assert.ok(cap.firstChild.textContent);
  tc.step(1100);
  assert.equal(cap.firstChild.textContent, '');
  tap(); hooks.mode({ hook: true, visible: false });
  assert.equal(nodes.keypop.children.length, 0);
  hooks.mode({ hook: true, visible: true });
  tap(); ctx.__desk.keys(false);
  assert.equal(nodes.keypop.children.length, 0);
  assert.equal(cap.firstChild.textContent, '');
  assert.equal(storage['typingcat.keys'], '0');
  tap();
  assert.equal(nodes.keypop.children.length, 0);
  tc.dispose();
});

test('旧设置里的猫已移除时回退到默认猫，保留仍有效的选择', async () => {
  const key = 'typingcat.v6.cat';
  const retired = 'retired-cat';
  const storage = { [key]: retired };
  const { tc } = await load({ storage });
  assert.equal(tc.cat().id, 'orange');
  assert.equal(tc.cat().list.some(c => c.id === retired), false);
  assert.equal(tc.switchCat(retired), false);
  assert.equal(tc.switchCat('silver'), true);
  assert.equal(storage[key], 'silver');
  tc.dispose();
  const next = await load({ storage, url: 'tcat://app/cat.html?embedded=1&cat=' + retired });
  assert.equal(next.tc.cat().id, 'silver');
  next.tc.dispose();
});

test('内置猫都能按键位选左右爪，连打和单下仍能给音效提供落爪时机', async () => {
  for (const cat of ['orange', 'ragdoll', 'silver']) {
    const { tc, ctx } = await load({ url: 'tcat://app/cat.html?embedded=1&cat=' + cat });
    assert.equal(tc.cat().id, cat);
    const lands = [];
    ctx.TC.on('unitLand', e => lands.push(e));
    for (const [code, paw] of [['KeyA', 'L'], ['KeyL', 'R']]) {
      tc.key(code);
      const unit = tc.state().unit;
      assert.equal(tc.units()[unit.clip].paw, paw);
      assert.equal(tc.nextLands(500)[0].id, 'u' + unit.id);
      tc.step(2000);
      assert.equal(lands.at(-1).id, unit.id);
    }
    for (let i = 0; i < 8; i++) {
      tc.key('KeyA');
      tc.step(100);
      assert.notEqual(tc.state().mode, 'run', '同侧连续输入仍使用单爪');
    }
    tc.step(2500);
    let predicted = false;
    for (let i = 0; i < 10; i++) {
      tc.key(i % 2 ? 'KeyA' : 'KeyL');
      const run = tc.state().run;
      if (run) predicted ||= tc.nextLands(500).some(land => land.id.startsWith('r' + run.id + ':'));
      tc.step(100);
    }
    assert.equal(tc.state().mode, 'run');
    assert.ok(predicted, cat);
    tc.dispose();
  }
});

test('撸猫只统计非修饰键，六次后请求退出，不接收键码或写入逐键调试记录', async () => {
  const { ctx, tc, run } = await load();
  run('typingcat/petting.js');
  const pet = ctx.__pet;
  await pet.ready;
  assert.ok(pet.available);
  pet.manual(true);
  tc.clipState(true, { owner: 'pet', fadeMs: 0 });
  pet.debug.S.phase = 'entering';
  const events = [];
  ctx.TC.on('petKey', e => events.push(e));
  tc.key('ShiftLeft', 'Shift');
  for (let i = 0; i < 5; i++) tc.key('KeyA', 'a');
  assert.equal(pet.debug.S.pendingExit, null);
  tc.key('KeyA', 'a');
  assert.equal(pet.debug.S.pendingExit.fast, true);
  assert.equal(events.length, 6);
  assert.ok(events.every(e => !('code' in e || 'key' in e)));
  assert.equal(pet.events.some(e => e.kind === 'key'), false);
  pet.debug.S.phase = 'off';
  tc.dispose();
});

test('桌面换猫不搬入文字，独立试玩不会把文字写进存储，网页内切换仍可保留试打内容', async () => {
  for (const url of ['tcat://app/cat.html?embedded=1', 'https://example.test/cat.html?disk=1', 'https://example.test/cat.html?embedded=1&disk=1']) {
    const { tc, nodes, storage } = await load({ url });
    nodes.box.value = '试打内容';
    const snap = tc.snapshot();
    nodes.box.value = '';
    tc.restore(snap);
    const embeddedWeb = url.startsWith('https:') && url.includes('embedded=1');
    assert.equal(nodes.box.value, embeddedWeb ? '试打内容' : '');
    if (!embeddedWeb) assert.equal('text' in snap, false);
    if (!url.includes('embedded=1')) {
      nodes.box.value = '试打内容';
      assert.equal(tc.switchCat('ragdoll'), true);
      assert.doesNotMatch(JSON.stringify(storage), /试打内容/);
    }
    tc.dispose();
  }
});
