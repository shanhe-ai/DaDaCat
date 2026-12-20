// 安装依赖前也能使用。只决定终端文字，不改变应用设置、文件名或启动回执。
export function cliLanguage(env = process.env, system = Intl.DateTimeFormat().resolvedOptions().locale) {
  const override = (env.DADACAT_LANG ?? env.TYPINGCAT_LANG)?.trim();
  const locale = (override && override.toLowerCase() !== 'auto' ? override : '')
    || env.LC_ALL || env.LC_MESSAGES || env.LANG || system;
  const language = locale.trim().split(/[-_.@]/, 1)[0].toLowerCase();
  return language === 'zh' || language === 'ja' ? language : 'en';
}

const language = cliLanguage();
export function t(key, values = {}) {
  return messages[key][language].replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
}

export const messages = {
  nodeRequired: {
    zh: '需要 Node.js 22.12 或更新版本。',
    en: 'Install Node.js 22.12 or later.',
    ja: 'Node.js 22.12 以降をインストールしてください。'
  },
  macRequired: {
    zh: '此版本需要 macOS 13 或更新版本，支持 Apple 芯片和 Intel。',
    en: 'DaDaCat requires macOS 13 or later on Apple silicon or Intel.',
    ja: 'Apple シリコンまたは Intel 搭載の Mac で、macOS 13 以降が必要です。'
  },
  windowsRequired: {
    zh: '需要 Windows 10/11 和 x64 版 Node.js。',
    en: 'DaDaCat requires Windows 10 or 11 and the x64 version of Node.js.',
    ja: 'Windows 10 または 11 と x64 版の Node.js が必要です。'
  },
  desktopRequired: {
    zh: '桌面快捷方式目前支持 macOS 和 Windows。',
    en: 'Desktop shortcuts are available on macOS and Windows.',
    ja: 'デスクトップショートカットは macOS と Windows で作成できます。'
  },
  platformReady: {
    zh: '系统、架构和 Node.js 版本检查通过。',
    en: 'OS, CPU architecture and Node.js version checks passed.',
    ja: 'OS、CPU アーキテクチャ、Node.js のバージョンを確認しました。'
  },
  electronMissing: {
    zh: '缺少 Electron 开发依赖。请在 desktop 目录执行 npm ci --include=dev --ignore-scripts 后重试。',
    en: 'Electron is missing. Run npm ci --include=dev --ignore-scripts in the desktop directory and try again.',
    ja: 'Electron が見つかりません。desktop ディレクトリで npm ci --include=dev --ignore-scripts を実行し、再試行してください。'
  },
  checksumMissing: {
    zh: '未找到目标系统和架构对应的 Electron 校验值，已停止下载。',
    en: 'No Electron checksum is available for this OS and architecture. Download cancelled.',
    ja: 'この OS とアーキテクチャ用の Electron のチェックサムが見つからないため、ダウンロードを中止しました。'
  },
  cacheReady: {
    zh: 'Electron 缓存已就绪，文件为 {name}',
    en: 'The Electron archive {name} is ready in the cache.',
    ja: 'Electron のキャッシュに {name} を用意しました。'
  },
  wrongVersion: {
    zh: '需要 Electron {expected}，当前版本为 {actual}。',
    en: 'Expected Electron {expected}, but found {actual}.',
    ja: '必要な Electron は {expected} です。現在のバージョンは {actual} です。'
  },
  cacheMissing: {
    zh: '缓存里没有 {name}。请先运行 npm run fetch:electron。',
    en: 'The cache does not contain {name}. Run npm run fetch:electron first.',
    ja: 'キャッシュに {name} がありません。先に npm run fetch:electron を実行してください。'
  },
  checksumMismatch: {
    zh: '{name} 的 SHA-256 校验值不一致，已停止解压。',
    en: 'The SHA-256 checksum for {name} did not match. Extraction cancelled.',
    ja: '{name} の SHA-256 チェックサムが一致しないため、展開を中止しました。'
  },
  cacheExtracted: {
    zh: '已核对缓存文件 {name} 的 SHA-256，并解压到 {path}',
    en: 'Verified the SHA-256 checksum of {name} and extracted it to {path}',
    ja: '{name} の SHA-256 チェックサムを検証し、{path} に展開しました。'
  },
  localRuntimeOnly: {
    zh: '桌面安装只使用本机系统和架构。要解压到指定目录或为其他平台准备运行时，请使用 npm run setup。',
    en: 'Desktop setup targets the current OS and CPU. Use npm run setup for custom output or other platforms.',
    ja: 'デスクトップ版のセットアップは現在の OS と CPU 用です。出力先や対象環境を指定する場合は npm run setup を使ってください。'
  },
  macRuntimeReady: {
    zh: '已核对 {name} 的 SHA-256。哒哒猫在 {path}，无需另存 Electron.app。',
    en: 'Verified the SHA-256 checksum of {name}. The app at {path} includes the runtime.',
    ja: '{name} の SHA-256 を照合しました。{path} にランタイムが含まれています。'
  },
  outputExists: {
    zh: '输出位置已被占用，请先检查或改用一个不存在的目录。目标为 {path}',
    en: 'The output path is in use. Check {path} or choose a new directory.',
    ja: '出力先はすでに使われています。{path} を確認するか、新しいディレクトリを指定してください。'
  },
  outputMissing: {
    zh: '输出里缺少 {file}',
    en: 'The build output is missing {file}.',
    ja: '出力先に {file} がありません。'
  },
  restoreFailed: {
    zh: '无法还原原目录，备份保留在 {path}',
    en: 'Could not restore the original directory. Its backup is at {path}',
    ja: '元のディレクトリを復元できませんでした。バックアップは {path} にあります。'
  },
  macOnly: {
    zh: '仅适用于 macOS。',
    en: 'This command runs on macOS only.',
    ja: 'このコマンドは macOS 専用です。'
  },
  macRuntime: {
    zh: '本机 Electron 与项目版本不一致。请按源码指南重新准备依赖和运行时。',
    en: 'The installed Electron version does not match the project. Follow the source setup guide to reinstall dependencies and Electron.',
    ja: 'Electron のバージョンがプロジェクトの指定と異なります。セットアップ手順に従って依存パッケージと Electron を再インストールしてください。'
  },
  macBuilt: {
    zh: '已创建本机应用 {path}',
    en: 'Created the local app at {path}',
    ja: 'この Mac 用のアプリを {path} に作成しました。'
  },
  macDesktopMissing: {
    zh: '无法定位当前用户的桌面。',
    en: 'Could not locate your Desktop folder.',
    ja: 'デスクトップフォルダが見つかりません。'
  },
  macOtherApp: {
    zh: 'desktop/out 中已有其他应用，已保留原文件。请先核对来源。',
    en: 'Another app already exists in desktop/out. It was left unchanged. Check its origin before continuing.',
    ja: 'desktop/out に別のアプリがあります。上書きせずに停止しました。先に入手元を確認してください。'
  },
  macConflict: {
    zh: '桌面已有同名项目，已保留原文件。请核对后再运行 npm run shortcut。',
    en: 'An item named “哒哒猫” is already on your desktop. Check it before running npm run shortcut again. It was left unchanged.',
    ja: 'デスクトップに同名の「哒哒猫」があります。上書きしていません。内容を確認してから npm run shortcut を再実行してください。'
  },
  windowsHook: {
    zh: 'Windows 键盘组件 uiohook-napi 缺失或无法加载。请核对 x64 架构和依赖。可用 npm start 手动启动，但全局跟打尚未就绪。',
    en: 'The Windows keyboard module uiohook-napi could not load. Check that you use x64 and have installed the dependencies. You can run npm start, but the cat cannot follow typing in other apps yet.',
    ja: 'Windows のキーボードモジュール uiohook-napi を読み込めません。x64 版と依存パッケージを確認してください。npm start で起動できますが、他のアプリでの入力にはまだ反応しません。'
  },
  windowsFilesMissing: {
    zh: '源码、图标或 Windows 依赖不完整。请先按源码运行指南完成依赖安装和 npm run setup。',
    en: 'Source files, icons or Windows dependencies are missing. Follow the source setup guide to install dependencies and run npm run setup.',
    ja: 'ソースファイル、アイコン、または Windows 用の依存パッケージが不足しています。セットアップ手順に従って依存パッケージをインストールし、npm run setup を実行してください。'
  },
  windowsTimeout: {
    zh: 'Windows 快捷方式助手未能正常启动或已超时。请检查 Electron 是否可以运行。',
    en: 'The Windows shortcut helper failed to start or timed out. Check that Electron can run.',
    ja: 'Windows のショートカット作成ツールの起動に失敗したか、タイムアウトしました。Electron を実行できるか確認してください。'
  },
  windowsConflict: {
    zh: '桌面已有其他名为「哒哒猫」的项目，已保留原文件。请先确认它的用途，再决定是否改名。',
    en: 'An item named “哒哒猫” is already on your desktop. It was left unchanged. Check what it is before deciding whether to rename it.',
    ja: 'デスクトップに「哒哒猫」という別の項目があります。上書きしていません。用途を確認してから、名前を変更するか判断してください。'
  },
  windowsLinkFailed: {
    zh: '无法创建或校验 Windows 快捷方式，请检查桌面写入权限和项目路径长度。',
    en: 'Could not create or verify the Windows shortcut. Check desktop write permissions and the project path length.',
    ja: 'Windows のショートカットを作成または検証できません。デスクトップへの書き込み権限とプロジェクトのパスの長さを確認してください。'
  },
  windowsExit: {
    zh: 'Windows 快捷方式助手意外退出，退出码 {code}',
    en: 'The Windows shortcut helper stopped unexpectedly with exit code {code}.',
    ja: 'Windows のショートカット作成ツールが予期せず終了しました。終了コードは {code} です。'
  },
  sourceMissing: {
    zh: '缺少启动文件或猫咪素材登记表，请先检查源码是否完整。',
    en: 'The startup file or cat registry is missing. Check that you have the complete source tree.',
    ja: '起動ファイルまたは猫の登録ファイルがありません。ソース一式がそろっているか確認してください。'
  },
  macHelpersMissing: {
    zh: '缺少 Mac 辅助程序，请先完成源码运行指南里的 Mac 编译步骤。',
    en: 'Mac helpers are missing. Follow the macOS build steps in the source setup guide.',
    ja: 'Mac 用の補助プログラムがありません。セットアップ手順の macOS の項目に従ってビルドしてください。'
  },
  shortcutCreated: {
    zh: '已在桌面创建「哒哒猫」，以后双击即可启动。',
    en: 'Created the “哒哒猫” desktop shortcut. Double-click it to open DaDaCat.',
    ja: 'デスクトップに「哒哒猫」のショートカットを作成しました。ダブルクリックで DaDaCat が起動します。'
  },
  shortcutExists: {
    zh: '桌面已有指向本项目的「哒哒猫」，无需重复创建。',
    en: 'The “哒哒猫” desktop shortcut already points to this project.',
    ja: 'デスクトップの「哒哒猫」はすでにこのプロジェクトを参照しています。'
  },
  shortcutFailed: {
    zh: '桌面入口未就绪。{reason}',
    en: 'Desktop shortcut unavailable. {reason}',
    ja: 'デスクトップショートカットを準備できませんでした。{reason}'
  },
  desktopAccess: {
    zh: '请检查本机文件和桌面访问权限，再运行 npm run shortcut。',
    en: 'Check file and desktop access permissions, then run npm run shortcut again.',
    ja: 'ファイルとデスクトップへのアクセス権を確認し、npm run shortcut を再実行してください。'
  },
  ready: {
    zh: '猫咪页面已载入，按键监听已启动。实际跟打效果尚未验证。',
    en: 'DaDaCat loaded and keyboard monitoring started. Try typing some sample text in another app to check the response.',
    ja: 'DaDaCat を読み込み、キーボードの監視を開始しました。他のアプリでテスト用の文字を入力して、猫の反応を確認してください。'
  },
  off: {
    zh: '猫咪页面已载入，全局跟打未开启。',
    en: 'DaDaCat loaded. Following typing in other apps is off.',
    ja: 'DaDaCat を読み込みました。他のアプリでの入力に反応する機能はオフです。'
  },
  permission: {
    zh: '猫咪页面已载入。需要本人开启 Mac 的输入监控才能全局跟打。',
    en: 'DaDaCat loaded. To follow typing in other apps, enable Input Monitoring for “哒哒猫” yourself in System Settings.',
    ja: 'DaDaCat を読み込みました。他のアプリでの入力に反応させるには、ご自身でシステム設定の「入力監視」で「哒哒猫」を許可してください。'
  },
  pending: {
    zh: '猫咪页面已载入，按键监听状态尚未确认。请查看猫头菜单。',
    en: 'DaDaCat loaded. Keyboard monitoring is unconfirmed. Check the cat icon menu.',
    ja: 'DaDaCat を読み込みました。キーボードの監視状態は未確認です。猫アイコンのメニューを確認してください。'
  },
  'hook-error': {
    zh: '猫咪页面已载入，但按键监听启动失败。请检查本机辅助程序或原生组件。',
    en: 'DaDaCat loaded, but keyboard monitoring failed to start. Check the helper programs or native keyboard module.',
    ja: 'DaDaCat を読み込みましたが、キーボードの監視を開始できませんでした。補助プログラムまたはネイティブモジュールを確認してください。'
  },
  assets: {
    zh: '猫咪未能载入，请检查素材和页面是否完整。',
    en: 'Could not load the cat. Check the animation assets and page files.',
    ja: '猫を読み込めませんでした。アニメーション素材とページのファイルがそろっているか確認してください。'
  },
  existing: {
    zh: '已有哒哒猫实例占用。未验证这次启动，请先从猫头菜单退出旧实例。',
    en: 'DaDaCat is already running. Quit it from the cat icon menu before trying to launch this copy.',
    ja: 'DaDaCat はすでに起動しています。猫アイコンのメニューから終了してから、このバージョンを起動してください。'
  },
  failed: {
    zh: '未能正常启动哒哒猫，请检查依赖和本机程序。',
    en: 'Could not start DaDaCat. Check the dependencies and helper programs.',
    ja: 'DaDaCat を起動できませんでした。依存パッケージと補助プログラムを確認してください。'
  },
  timeout: {
    zh: '等待启动回执超时，无法确认是否已载入。请查看猫头菜单或桌面。',
    en: 'Startup confirmation timed out. Check the desktop or cat icon menu to see whether DaDaCat loaded.',
    ja: '起動確認がタイムアウトしました。デスクトップまたは猫アイコンのメニューで起動状態を確認してください。'
  }
};
