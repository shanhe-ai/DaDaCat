// The player and its same-origin cat frames share one language choice.
// No translation requests, external libraries or HTML insertion.
(function () {
  'use strict';
  const locales = ['zh-CN', 'en', 'ja'];
  const rows = {
    app: ['哒哒猫', 'DaDaCat', 'DaDaCat'],
    language: ['语言', 'Language', '言語'],
    auto: ['跟随系统', 'Follow system', 'システム設定に従う'],
    controls: ['哒哒猫选项', 'DaDaCat controls', 'DaDaCat の設定'],
    background: ['背景', 'Background', '背景'],
    wall: ['壁纸', 'Wallpaper', '壁紙'],
    light: ['浅色', 'Light', 'ライト'],
    dark: ['深色', 'Dark', 'ダーク'],
    checker: ['棋盘格', 'Checkerboard', '市松模様'],
    keys: ['显示按键', 'Show keys', 'キーを表示'],
    keysTip: ['按下的键会显示在屏幕上。输入密码或共享屏幕前请关闭。', 'Displays keystrokes on screen. Turn this off before entering passwords or sharing your screen.', '押したキーが画面に表示されます。パスワードを入力する前や画面を共有する前にオフにしてください。'],
    follow: ['跟着鼠标', 'Follow pointer', 'マウスを追う'],
    followTip: ['移动鼠标时猫会转头看，继续移动还会伸爪扶鼠标。', 'The cat turns its head as you move the pointer. Keep moving and it reaches for the mouse.', 'マウスを動かすと猫が振り向きます。動かし続けるとマウスに前足を伸ばします。'],
    catSize: ['猫的大小', 'Cat size', '猫のサイズ'],
    compact: ['桌宠', 'Compact', 'コンパクト'],
    compactTip: ['桌宠大小，画面宽约 260 像素', 'Desktop size, about 260 pixels wide', 'デスクトップ向けのサイズ（幅約 260 ピクセル）'],
    small: ['小', 'Small', '小'],
    medium: ['中', 'Medium', '中'],
    large: ['大', 'Large', '大'],
    tryBox: ['试打区', 'Typing area', '試し打ち'],
    tryText: ['试着敲几个字，慢慢按、连续快打，看看猫爪怎么动。请勿输入敏感信息。', 'Try a few words. Type slowly, then speed up and watch the paws. Keep sensitive text out of this box.', 'ゆっくり打ったり、速く打ったりして、猫の前足を見てみましょう。個人情報は入力しないでください。'],
    hintType: ['你打字，猫也跟着敲。', 'Your cat types along with you.', 'キーを押すと、猫も一緒にタイピングします。'],
    hintLook: ['移动鼠标，猫会转头看。', 'Move the pointer and your cat follows it.', '猫がマウスの動きを目で追います。'],
    hintMouse: ['持续移动鼠标，猫会伸爪扶住它。', 'Keep moving the pointer to see a paw reach for the mouse.', 'マウスを動かし続けると、猫が前足を伸ばします。'],
    hintPet: ['试试摸摸头。', 'Try a head scratch.', '頭をなでてみましょう。'],
    hintLift: ['按住猫就能拎起来。', 'Click and hold to pick up the cat.', '長押しすると猫を持ち上げられます。'],
    hintDizzy: ['拎起来使劲晃，猫会晕。', 'Hold to pick up the cat. Too much shaking makes it dizzy.', '猫を持ち上げて強く揺らすと、目を回します。'],
    hintYawn: ['打久了，猫也会打哈欠。', 'Long typing sessions bring on a yawn.', '打ち続けると、猫もあくびをします。'],
    hintWand: ['让羽毛停在键盘上，猫会扑过去。', 'Hold the feather over the keyboard to make the cat pounce.', 'キーボードの上で羽を止めると、猫が飛びつきます。'],
    hintWiggle: ['让羽毛停在键盘上，猫会扭扭屁股再扑。', 'Hold the feather over the keyboard for a wiggle and a pounce.', 'キーボードの上で羽を止めると、猫がおしりを振って飛びつきます。'],
    hintHold: ['抓住后能跟你拔河。', 'A good catch starts a tug-of-war.', '捕まえたら引っ張りっこ。'],
    hintChatter: ['举得够不着时，猫会咔咔叫。', 'Lift it out of reach to hear the cat chatter.', '届かない高さに上げると、カカカッと鳴きます。'],
    anyKey: ['在页面任意位置按键都能触发跟打。', 'Keystrokes anywhere on this page can trigger the animation.', 'このページのどこでキーを押しても猫が反応します。'],
    interaction: ['互动', 'Play', '遊び'],
    wand: ['逗猫棒', 'Wand toy', '猫じゃらし'],
    wandTip: ['点击拿起逗猫棒，再点一次或按 Esc 放下。', 'Click to pick up the wand. Click again or press Esc to put it down.', 'クリックで猫じゃらしを持ち、もう一度クリックするか Esc キーで離します。'],
    smack: ['啪', 'Pop!', 'パシッ'],
    pet: ['撸猫', 'Pet the cat', 'なでる'],
    backToTyping: ['回去打字', 'Back to typing', 'タイピングに戻る'],
    petTip: ['点击让猫趴下，移动鼠标轻抚它。再次点击或连续打字即可返回。', 'Click to let the cat lie down, then stroke it with the pointer. Click again or type a few keys to go back.', 'クリックで猫が横になります。マウスでなでてみましょう。もう一度クリックするか、続けてキーを打つと元に戻ります。'],
    stillLoading: ['还在载入，请稍后再试。', 'Still loading. Try again in a moment.', '読み込み中です。少し待ってからお試しください。'],
    chooseCat: ['换猫', 'Choose a cat', '猫を選ぶ'],
    orange: ['橘猫', 'Orange Tabby', '茶トラ'],
    ragdoll: ['布偶猫', 'Ragdoll', 'ラグドール'],
    silver: ['银渐层', 'Silver Shaded', 'シルバーシェーデッド'],
    currentCat: ['当前是{name}', '{name} is selected', '今の猫は{name}です'],
    switchCat: ['换成{name}', 'Switch to {name}', '{name}に切り替える'],
    skip: ['再点一次跳过过场', 'Click again to skip the transition', 'もう一度クリックするとアニメーションをスキップします'],
    transition: ['过场动画', 'Transitions', '交代アニメ'],
    transitionTip: ['换猫时播放过场动画，关闭后直接切换。', 'Play an animation when switching cats. Turn off for a quick switch.', '猫が交代するときにアニメーションを再生します。オフにするとすぐに切り替わります。'],
    soundOn: ['声音已开启', 'Sound on', 'サウンドをオンにしました'],
    soundOff: ['声音已关闭', 'Sound off', 'サウンドをオフにしました'],
    loading: ['载入中…', 'Loading…', '読み込み中…'],
    progress: ['载入中… {done} / {total}', 'Loading… {done} / {total}', '読み込み中… {done} / {total}'],
    manifestError: ['找不到能用的素材。请检查清单是否缺失或版本不符。', 'No usable cat assets found. Check the manifest and its version.', '猫の素材が見つかりません。マニフェストとそのバージョンを確認してください。'],
    decodeError: ['无法读取或解码猫咪素材。', 'Could not read or decode the cat assets.', '猫の素材を読み込めないか、デコードできません。'],
    assetError: ['素材没载好', 'Cat assets failed to load', '猫の素材を読み込めませんでした'],
    idleError: ['待机画面初始化失败', 'Could not display the first frame', '最初のフレームを表示できませんでした'],
    loadError: ['猫没载出来，请检查素材是否完整。', 'Could not load the cat. Check that all asset files are present.', '猫を読み込めませんでした。素材ファイルがすべて揃っているか確認してください。'],
    switchError: ['换猫失败，保留原来的猫。{reason}', 'Could not switch cats. Your current cat is still here. {reason}', '猫を切り替えられませんでした。今の猫をそのまま表示します。{reason}'],
    timeout: ['等待载入已超过 {seconds} 秒。', 'Loading took longer than {seconds} seconds.', '読み込みに {seconds} 秒以上かかりました。'],
    transitionError: ['过场动画出错。', 'The transition failed.', '交代アニメを再生できませんでした。'],
    unsupported: ['浏览器无法解码猫咪动画，请用最新版 Chrome 或 Edge 打开。', 'This browser cannot decode the cat animations. Try the latest version of Chrome or Edge.', 'このブラウザでは猫のアニメーションを再生できません。最新版の Chrome または Edge でお試しください。']
  };
  const messages = Object.freeze(Object.fromEntries(locales.map((lang, index) => [
    lang, Object.freeze(Object.fromEntries(Object.entries(rows).map(([key, strings]) => [key, strings[index]])))
  ])));

  const preferenceKey = 'typingcat.v6.language';
  const desktop = location.protocol === 'tcat:';
  const query = new URLSearchParams(location.search);
  const callbacks = new Set();
  const choice = (value) => {
    if (value === 'auto') return 'auto';
    const base = String(value || '').trim().split(/[-_.@]/)[0].toLowerCase();
    return base === 'zh' ? 'zh-CN' : ['ja', 'en'].includes(base) ? base : null;
  };
  const system = () => [...(navigator.languages || []), navigator.language].map(choice).find(lang => locales.includes(lang)) || 'en';
  let host;
  try {
    if (window.parent !== window && query.get('embedded') === '1') host = window.parent.TCI18n;
  } catch { /* 外站嵌入时保留本页选项，不与外站通信。 */ }
  let saved;
  try { if (!desktop) saved = localStorage.getItem(preferenceKey); } catch { /* 禁用存储时只保留本次设置。 */ }
  let selected = host?.preference || choice(query.get('lang')) || choice(saved) || 'auto';
  let language = selected === 'auto' ? system() : selected;

  function t(key, variables = {}) {
    if (!Object.hasOwn(messages.en, key)) throw new Error('Unknown translation: ' + key);
    const template = messages[language][key] || messages.en[key];
    return template.replace(/\{(\w+)\}/g, (_, name) => variables[name] ?? '');
  }
  function catName(id, name) {
    if (['orange', 'ragdoll', 'silver'].includes(id) && (!name || name === messages['zh-CN'][id])) return t(id);
    return name || id;
  }
  function translate(node) {
    const { i18n, i18nLabel, i18nTitle, i18nPlaceholder } = node.dataset;
    if (i18n) node.textContent = t(i18n);
    if (i18nLabel) node.setAttribute('aria-label', t(i18nLabel));
    if (i18nTitle) node.title = t(i18nTitle);
    if (i18nPlaceholder) node.placeholder = t(i18nPlaceholder);
  }
  function bind(node, attributes) {
    Object.assign(node.dataset, attributes);
    translate(node);
  }
  function refresh() {
    document.documentElement.lang = language;
    document.title = t('app');
    document.querySelectorAll('[data-i18n],[data-i18n-label],[data-i18n-title],[data-i18n-placeholder]').forEach(translate);
    const picker = document.getElementById('language-picker');
    if (picker) picker.value = selected;
    for (const callback of callbacks) callback();
  }
  function update(value) {
    selected = value;
    language = value === 'auto' ? system() : value;
    refresh();
  }
  function setLanguage(value) {
    if (!locales.includes(value) && value !== 'auto') return false;
    if (host) return host.setLanguage(value);
    if (!desktop) {
      try { localStorage.setItem(preferenceKey, value); } catch { /* 仅本页生效 */ }
      // 显式链接可以临时覆盖偏好。手动改语言后同步现有参数，以免刷新时退回去。
      if (query.has('lang')) {
        try {
          const url = new URL(location.href);
          url.searchParams.set('lang', value);
          history.replaceState(history.state, '', url);
        } catch { /* 沙盒中的页面不一定能修改 URL */ }
      }
    }
    update(value);
    return true;
  }
  function onChange(fn) {
    callbacks.add(fn);
    return () => callbacks.delete(fn);
  }

  window.TCI18n = Object.freeze({
    t, catName, bind, onChange, setLanguage, messages,
    get preference() { return selected; },
    get language() { return language; }
  });
  // 只订阅自己所在的外壳。换猫途中两页会同时收到通知，旧页卸载时解除引用。
  if (host) {
    const unsubscribe = host.onChange(() => update(host.preference));
    window.addEventListener('pagehide', (event) => { if (!event?.persisted) unsubscribe(); });
  } else {
    window.addEventListener('languagechange', () => { if (selected === 'auto') update('auto'); });
  }
  const picker = document.getElementById('language-picker');
  if (picker) picker.addEventListener('change', () => setLanguage(picker.value));
  refresh();
})();
