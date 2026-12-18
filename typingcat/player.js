/* 哒哒猫 · 动画播放器
 *
 * 打字时按键位和输入速度选择全身动画片段。
 *   - 单下：按键 → 定哪只爪 → 在键所在那一片里挑最近的一下 → a → f 按每帧速度压到 150–200 ms 落到底 → 收回 → 淡回待机。
 *     素材里一下拍了好几下的，跳过中间那几下（只按一下）。收回途中来键：能等就收完再接，来不及才淡 2 帧跳。
 *   - 连打：最近 1.2 秒 ≥ 5 个键、两只爪都用到 → 播连打片段，调速（0.6–2.0 倍）让落爪对上按键；停手后最多空敲 1 下就收手。
 * 头、鼠标（读分片 manifest.s2a.json / s2b.json）：头沿"环 + 辐条"跟鼠标（照 v5），一直动鼠标近爪伸出去扶（唯一的贴层）；
 *   打字优先：鼠标在动时按键只冒字母，近爪在鼠标上时先收回再打。分片可以头顶加高（pad.top）。
 * 给互动层的接口 window.TC：片段（playAct）、tapAt、头看哪儿、扶不扶鼠标、藏猫、hitCat、事件……。
 *   tapAt(u, v, { tap, stay }) 扑到底停住、releaseTap()、
 *   片段起点 at: { tap: { dir, i } }（从停住的那一下进出）、读分片 manifest.s3.json（hang 原样带给互动层）、TC.state().tap。
 * 播放逻辑全部按虚拟时间：step(dt 毫秒) 推进，平时由 requestAnimationFrame 调用。解码 / 缓存照 v5（按字节收）。
 * 清单只需要：idle、typing.units、typing.runs、keyboard（quad、keys）。键的位置：清单 keyboard.keys（keypop 的 TCKeyMap 先查它）。
 */
(function () {
  'use strict';
  // 正式页（player.js）和试玩页（player.next.js）是同一份代码：配套文件按自己的名字找（*.next.js → *.next.json）
  //   试玩页的副本 *.wip.js 也算试玩（读 *.next.json）；登记表也跟着分：试玩读 cats.next.json，读不到退回 cats.json
  const SELF_NEXT = /\.(next|wip)\.js(\?|$)/.test((document.currentScript && document.currentScript.src) || '');
  const SELF_SLIM = /\.slim\.js(\?|$)/.test((document.currentScript && document.currentScript.src) || ''); // 瘦身试玩副本：登记表读 cats.json；改回正式名后自动是 false

  // ───────────────────────── 可调的数 ─────────────────────────
  const CONFIG = {
    // 单下（规格 5.2）
    unitDownMs: 150,      // 按键后最好多久落到底（a → f 压到这么长；片段本来就短时不放慢，早一点落）
    unitDownMaxMs: 200,   // ……动作大、压到 150 会太快时，最晚可以到这么久
    unitMaxRate: 3,       // a → f 任何一帧最多几倍速（几乎不动的帧才会到这么快）
    unitMinRate: 1,       // a → f 最慢几倍速
    unitStillPx: 3, unitStillRate: 6, // 几乎不动的帧（原速每帧 ≤ 3 像素，比如爪伸出去悬着）可以快到 6 倍：画面上每帧也才动 ≤ 18 像素
    unitSpeedCap: 60,     // 压的时候，画面上每帧最多动这么多像素（K6 1440 坐标；头挪的距离、爪挪的一半取大的）。
                          //   连打片段中 95% 的帧 ≤ 40、最快 62；单下伸爪那几帧原速就有 35–60，所以它们基本保持原速，
                          //   快进的是开头"头慢慢探过去"的那些帧。需要每帧速度（清单 taps[].spd，或 unitspeed.next.json），没有就整段均匀压
    unitEnterFrames: 2,   // 从待机进一下：整幅淡几帧
    unitJumpFrames: 2,    // 收回途中来键、接新的一下：淡几帧
    unitExitFrames: 3,    // 到 r：淡几帧回待机
    unitHoldMaxMs: 300,   // 按住不放：停在 f 最多多久
    unitOnePress: true,   // 按一个键只按一下：素材里那一下按到底以后又在键上拍了几下的（速度表 pats > 1），播到第一次按到底（f1）就淡 2 帧跳到最后一次按着（f2）再抬起
    unitDwellFrames: 2,
    badTaps: [],          // 停用的单下，写 '目录@a'，比如 'tapR_in@8'
    unitWaitMs: 260,      // 收回途中来键：这一下加速收完（≤ unitUpMaxRate）、坐回去再接下一下，能在按键后这么久内落到底就等（不淡跳）；来不及才淡 2 帧跳过去
    unitWeightV: 0.3,     // 挑一下：横向差 × 1 + 纵向差 × 它
    unitTieTol: 0.04,     // 和最近的差不多近（差 ≤ 它、同一片）的几下轮着用
    unitSliceFirst: true, // 先限定在键所在的那一片（远爪 u < 1/6 外、< 1/3 中、其余里；近爪 < 2/3 里、< 5/6 中、其余外），再按距离挑
    unitUpFit: true,      // 收回段按最近的打字节奏最多加快到 unitUpMaxRate，赶在下一个键之前收完（规格 5.6 第 3 条：开）
    unitUpMaxRate: 1.6,   // ……也受 unitSpeedCap 管：本来就快的帧不再加快
    pendingMax: 8,        // 攒着没处理的键最多几个（再多丢最旧的；有追赶，正常到不了）
    // 连打（规格 5.3）
    run: true,            // false（或网址 ?run=0）= 只用单下
    runWindowMs: 1200, runMinKeys: 5, // 最近 1.2 秒 ≥ 5 个键、两只爪都用到 → 连打（阶段 2 规格 1.2：快按 2–4 个键不许进连打）
    runSamePawMax: 6,     // 一只爪连着按这么多个 → 退回单下（规格 5.6 第 2 条：4 → 6）
    runClips: ['run_calm'], // 只用这几条连打（目录名）；空 = 清单里的都用。网址 ?runs=all 全用（run_fast 留着当开关）
    runDownMs: 110,       // 连打时也按"按键后约 110 ms 落爪"对
    runRateMin: 0.6, runRateMax: 2.0, // 规格 1.8；真素材上 2.0 对上爪 91→95%、带抖动 86→93%，超过 1.8 倍的时间约 5%
    runIdleRateTauMs: 300,// 没有在等的键时：倍速按打字快慢慢慢变
    runSkipFrames: 2,     // 跳过另一只爪的一下：淡几帧
    runJumpPerSec: 1,     // 跳过另一只爪的一下：最近 runJumpWindowMs 里平均每秒最多几次，超了就认错爪（不跳）
    runJumpWindowMs: 3000,
    runSkipLook: 6,       // 往后最多看几下去找同一只爪的落点
    runPlayThrough: true, // 同一只爪连按：加速能播过另一只爪那一下就直接播过去（不淡化；另一只爪多敲一下）。false = 规格原样（只有淡跳 / 认错爪）
    runThroughMs: 60,     // ……这种键允许晚落这么多（110 + 60 ms）
    runCatchSlack: 1.5,   // 1.8 倍也来不及、差得超过这么多帧：淡 2 帧跳近
    runStopMs: 250,       // 最后一下落爪后这么久没新键：开始收手
    runEmptyMax: 1,       // 最后一个键落爪以后，片子最多空敲这么多下；再要敲下一下又没有在等的键，马上收手（阶段 2 规格 1.2）
    runExitLead: 1.5,     // ……"马上要敲"= 离下一下落点不到这么多帧
    runSwitchFrames: 3,   // 单下 ↔ 连打、淡到收手的 to、收完回待机：淡几帧
    runLoopXfade: 4,      // 循环段尾 → 头：整幅淡几帧
    runSettleRate: 1,     // 收手段倍速

    // 头跟鼠标、扶鼠标（阶段 2 规格 5.1：照 v5 搬过来，数一个没改；读分片 look / mouseMode，缺了就不开）
    follow: true,         // 网址 ?follow=0 关
    faceR: 0.12, faceHyst: 0.02, lookTau: 0.08, lookMaxDegPerSec: 540, spokeDeg: 90, snapDeg: 0.01,
    lookWakeMs: 250, lookIdleMs: 5000, lookEnterMs: 150, lookExitMs: 300, returnEps: 1.5, returnMaxMs: 1500,
    headAheadDeg: 60, headBehind: 3, pinSpan: 3,
    reachWindowMs: 1500, reachDistPx: 300, reachRate: 2, typeRetractMs: 300, mouseIdleMs: 3000, armSwitchMs: 80, restMaxMs: 600, layerFadeMs: 80,
    armDirTau: 0.12, armMinSpeed: 60, armMaxFps: 240, armRefN: 112, armEaseSec: 0.06, armPathPrefetch: 24, reachPreloadPx: 80, reachPreload: 24, backPreload: 16, backFastRate: 8,
    // armRefN：扶着鼠标转的限速按 v5 那圈（112 帧）定；圈的帧数不同时按比例换算，转一圈的快慢和 v5 一样
    trimLookMB: 24, trimArmMB: 0, armBudgetPad: 1.1,
    // 打字优先（5.2）
    lookToTypeMs: 150,    // 正在看鼠标时来了键：底淡到打字用这么久
    typeToLookMs: 600,    // 打完这么久没键：回去跟鼠标
    armQueueMax: 3,       // 近爪收回途中来的键最多排几个
    // 片段（5.4 TC.playAct）
    actEnterMs: 200, actExitMs: 200, actLoopXfade: 4, actSeekMaxMs: 1500,
    actSnapDeg: 30,      // 片段起点是看镜头 / 环上某个角度：头离起点（沿头那张图走的路，度）≤ 它就不转了，直接淡进去
    actSnapMs: 120,      // ……这种直接淡进去（和转到了、超时了再淡进去）用多久
    actArmWaitMs: 1000,  // 等近爪离开鼠标最多这么久；超了直接把近爪那层剪掉、开始播
    // 扑完按住（互动第二批规格第 5 节）：tapAt(..., { stay: true }) 落到底停住；片段 at: { tap } 从停住的那一下进出
    tapActFrames: 2,     // 从停住的那一下淡进片段、片段播完淡回那一下：几帧
    tapCutMs: 100,       // 片段半路被收掉（按键、releaseTap、stop(true)、被顶掉）时淡回那一下用多久
    tapFromActFrames: 3, // TC.tapAt 顶掉正在播的片段（或片段刚被 stop(true) 收掉）：从片段那帧直接淡进单下用几帧
    tapStayMaxMs: 15000, // 停住（没在播片段）最多这么久，超了自己收爪（保险：互动层忘了 releaseTap）
    lookFastTau: 0.05, lookFastMaxDegPerSec: 900, // TC.setLookTarget(pt, { fast: true })：逗猫棒模式，头跟得快一点（平时 0.08 秒 / 540°/s）
    bounceAmp: 0.035, bounceMs: 420, bouncePeriodMs: 240, // TC.setCatVisible(true, { bounce: true })：落地压扁 3.5% 再回弹（阻尼振动，从下边中点缩放）
    hitAlpha: 0.5,       // TC.hitCat：这一点当前画面的不透明度 ≥ 它算在猫身上
    blend: true,          // 慢放 / 调速时相邻两帧按比例混着画
    maxDtMs: 100,         // rAF 一次最多推进这么多
    loadConcurrency: 12,
    assetsBySize: { l: ['assets-v6'], m: ['assets-v6'], s: ['assets-v6'], p: ['assets-v6'] }, // 只有一套 840×800，小尺寸解码时缩
    speedFile: SELF_NEXT ? 'unitspeed.next.json' : 'unitspeed.json', // 单下每帧速度（清单里没有 spd 时用；rev 要和清单对上）
    petWidth: 260,

    // 解码 / 缓存（照 v5，按字节收；v6 只有整幅帧，全进一个池子）
    decodeScale: true, resizeQuality: 'high',
    decodeInflight: 10,
    budgetMB: { base: 150, arm: 110 }, baseFrames: 190, // 底（打字、头、片段，按裁切后计）：上限 150 MB × 像素比，但小档位至少装得下 baseFrames 张（连打一圈 + 头那一片，打字和鼠标轮着来不互相挤）；扶鼠标（贴层，按遮罩裁过）
    cropFrames: true,     // 解好的帧裁掉四周全透明的边再记（画出来一样，内存少三到四成）
    placeFrames: true,    // 摆到画布上会落在半个像素上的帧，解的时候就摆好再记（桌宠、小档每次画省一次插值）
    cropPad: 3,           // ……裁的框四周多留几个像素（缩放、半像素位置时边上要用到透明的邻居）
    idleMaxMB: 260,       // 待机单独一个池子：整圈都记住，不超过这么多；机器内存 ≤ 4 GB 用 idleMaxMBLow。记不下时只记一部分（丢"刚播过的"，不是最旧的——绕圈播时丢最旧的等于一张都记不住）
    idleMaxMBLow: 120,
    restAfterMs: 20000,   // 待机这么久没事：底池里打字、片段那些帧先放掉（常驻的留着）
    keepMs: 20000,        // 片段不在用了，过这么久才清（以前马上清：鼠标反复划过猫时同一套图一遍遍重解）
    keepMouseMs: 300000, keepMouseBigMs: 60000, keepMouseMaxKB: 1400, // 一整幅 ≤ 1400 KB（桌宠、小，和 1 倍屏）留 5 分钟，大的留 1 分钟。 头、扶鼠标不在用了，过这么久才清
    warm: true,           // 待机闲着时慢慢把头、扶鼠标那些图先解好（鼠标一动不用一下子解几百张）；网址 ?warm=0 关
    warmEveryMs: 90, warmAfterMs: 1500, warmLookDeg: 75, // 每 90 毫秒解一张；待机满 1.5 秒才开始；头：朝鼠标那个方向左右各 75 度
    blobCacheMB: 40,      // 本机文件：读过的压缩原文件最多留这么多（不反复找主进程读），最旧的先放
    poolRefW: 698, poolRefH: 720, poolPow: 1, // 上限正好跟着像素数走（1 倍屏的桌宠也装得下一整圈连打）
    idleAhead: 12,        // 待机往后预解几帧
    clipAhead: 14,        // 单下 / 连打往后预解几帧（连打按倍速放大）
    pinUnitA: true,       // 每一下的 a 帧常驻（一按键就要画）
    pinUnitF: false,      // 每一下的 f 帧也常驻（弱电脑缺帧多时打开；多占 单下数 × 一帧）
    warmKeys: 2           // 最近 1 秒 ≥ 这么多键、两只爪都用到：预解连打开头那几帧
  };

  // ───────────────────────── 小工具 ─────────────────────────
  const $ = (id) => document.getElementById(id);
  const I18n = window.TCI18n;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const params = new URLSearchParams(location.search);
  const forcedAssets = params.get('assets');
  const DEBUG = params.get('debug') === '1';
  const EMBED = params.get('embedded') === '1'; // 布偶猫 R5：嵌在外壳页 index.html 的 iframe 里（后台载入时不抢焦点，等外壳发 tc-activate）
  let DISPOSED = false;                           // 布偶猫 R5：__tc.dispose() 以后 = true（循环停、还在路上的载入作废）
  if (params.get('netlog') === '1') { try { performance.setResourceTimingBufferSize(200000); } catch (e) { /* 无所谓 */ } } // 查网络请求用：资源记录不止留前 250 条（外壳页原样传进 iframe）
  const MB = 1048576;
  // 素材是本机文件（桌面外壳的 tcat: 源；测试用 ?disk=1）：压缩的原文件不整套留在内存里，解码时再读（每一下开头那几帧除外，见 keepBlob）
  const DESKTOP = location.protocol === 'tcat:';
  const LOCAL = DESKTOP || params.get('disk') === '1';
  if (params.get('crop') === '0') CONFIG.cropFrames = false;
  if (params.get('warm') === '0') CONFIG.warm = false;
  if (params.get('bake') === '0') CONFIG.placeFrames = false;
  if (params.get('run') === '0' || params.get('run') === 'off') CONFIG.run = false;
  if (params.get('onepress') === '0') CONFIG.unitOnePress = false;
  if (params.get('follow') === '0') CONFIG.follow = false;
  const S2_DIR = params.get('s2'); // 分片从哪个目录读（不写 = 和 manifest.json 同一个目录）；测逻辑用 ?s2=assets-dev6（假分片，指向 v5 的旧素材）
  const S3_DIR = params.get('s3'); // 分片 s3 单独从哪个目录读（不写 = 和 s2a / s2b 同一个目录）；测逻辑用 ?s3=assets-dev6/s3（假的 hold）
  const deg = (a) => ((a % 360) + 360) % 360;
  const sdiff = (a, b) => { let d = deg(a - b); if (d > 180) d -= 360; return d; };
  if (params.get('runs') === 'all') CONFIG.runClips = [];
  else if (params.get('runs')) CONFIG.runClips = params.get('runs').split(',');

  const MODIFIER_CODES = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'CapsLock', 'Fn', 'FnLock']);
  const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'OS', 'CapsLock', 'Fn', 'FnLock', 'AltGraph']);
  const KM = window.TCKeyMap;
  if (!KM) throw new Error('要先载入 keypop.next.js（键位表 TCKeyMap 在里面）');
  const SLICES = { L: ['out', 'mid', 'in'], R: ['in', 'mid', 'out'] };
  // 键盘面 u 落在这只爪的哪一片（远爪 L 管 u < 0.5：外 / 中 / 里；近爪 R 管 u > 0.5：里 / 中 / 外）
  function sliceOf(side, u) {
    if (side === 'L') return u < 1 / 6 ? 'out' : u < 2 / 6 ? 'mid' : 'in';
    return u < 4 / 6 ? 'in' : u < 5 / 6 ? 'mid' : 'out';
  }

  // ───────────────────────── 状态 ─────────────────────────
  let M = null, BASE = '', FPS = 24, FW = 0, FH = 0;
  // 头顶加高（阶段 2 规格第 4 节 pad.top）：FW × FH 是基础画面（840×800）；画布顶上常年多留 PADT 行（所有分片里最大的 pad.top，基础画面的像素）。
  // 每组帧有自己的 pt（0 或它那片的 pad.top）：基础画面里 y 从 −pt 到 FH。画布上 y = (基础 y + PADT) / FHT × 画布高。
  let PADT = 0;
  const FHT = () => FH + PADT;
  let store = null, misses = 0, ready = false, paused = false;
  let GEO = {};
  let UNITS = [];  // { g, dir, n, paw, taps: [{ a, f, r, u, v, slice, used }] }
  let RUNS = [];   // { g, dir, n, rate, loopIn, loopOut, len, taps: [{ f, paw, u, v }], list0, loopTaps, exits: [{ f, to }] }

  const P = { now: 0, lastSide: 'R', idlePos: 0, fade: null };
  // T：打字的总状态。mode 'idle' | 'unit' | 'run'
  const T = {
    mode: 'idle',
    U: null,        // 单下：{ c, k, pos, rate, phase: 'down' | 'hold' | 'up', rec, holdUntil }
    R: null,        // 连打：{ c, x(虚拟帧号，循环展开), rate, phase: 'run' | 'toExit' | 'settle', pos(收手段的真帧号), exitX, exitTo, lastAssignedX, lastLandAt, lastKeyAt }
    q: [],          // 单下排着的键（rec）
    rq: [],         // 连打排着的键 { rec, X, skipX }
    recent: [],     // 只存连打窗口内的时刻，不存每一下是哪只爪
    streak: { side: '', n: 0 },
    held: new Map(), // 只用键码找当前按住的键，松开就删。动作持有的标记里没有键码。
    gaps: [],        // 收爪预测只需要最后 5 个间隔（毫秒）
    jumpTimes: [],   // 连打跳帧限速窗口
    fades: emptyFades(),
    seq: 0, runSeq: 0, useSeq: 0, startRot: { L: 0, R: 0 },
    armQ: [],       // 近爪收回途中排着的键（5.2）
    lookFade: false,
    stayU: null     // 停住的那一下（tapAt stay）正被一条 at: { tap } 的片段借走时，先存在这儿；片段收尾时还回 T.U
  };
  // 头、扶鼠标、片段（阶段 2）
  let HG = null;      // 头的图（look.ring / spokes），见 buildHead；没有 look 分片 = null（头不跟鼠标）
  let MASK = {};      // 'arm' → 遮罩
  const LAYER = {};
  let ACTS = {};      // 名字 → { name, g, n, at, loopIn, loopOut, hits, from, to, peak }
  let PLATE = null;   // 去猫底图 { blob, bmp, sc }
  let catVisible = true;
  const CLIPST = { on: false, target: null }; // 过场 T2：过场状态（外壳页放过场片子时，旧页的猫看不见、不接鼠标、不敲），见 __tc.clipState
  const LK = { follow: CONFIG.follow, holdOK: true, armOK: false, reachN: 0, backN: 0, ring: null, cursor: null, target: null,
    acc: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, moves: [], lastMouseAt: -1e9, retractAt: -1e9, lastKeyAt: -1e9, lookAgain: false };
  // 头的位置：on = 'ring'（ang 度）| 'spoke'（s 第几条，rho 0 = 看镜头、1 = 接到环上）；seek = 片段要的起点（{ face } | { th }）
  const H = { on: 'ring', ang: 270, s: 0, rho: 0, vel: 0, lastKey: '', faceOn: false, returning: null, T: null, D: 0, seek: null };
  // 近爪扶鼠标（贴层）：rest | reach | track | park | back | mout
  const ARM = { phase: 'rest', pos: 0, t: 0, fast: false, xf: null, frozen: null, alpha: 0 };
  const A = { cur: null, seq: 0 }; // 正在播的片段
  const EV = new Map();  // TC.on
  const JUMP_KINDS = new Set(['unit', 'mode', 'skip', 'catch']); // 算"淡跳"的；enter / exit / settle（进出待机、淡到收手）、chain（收完一下坐回去、接下一下）、dwell（跳过又拍的那几下）和 loop（循环）另算

  // ───────────────────────── 画布 ─────────────────────────
  const view = $('cat');
  const vctx = view.getContext('2d');
  const comp = document.createElement('canvas');
  const cctx = comp.getContext('2d');
  const KP = window.TCKeyPop || null;
  const SIZES = { p: 268, s: 240, m: 360, l: 520 };
  let sizeKey = 'm';
  let RW = 0, RH = 0;
  // 布偶猫 R5 对齐：登记表里这只猫有 place（而且不是参考猫）时 = { k, dx, dy, refW, refH }：这只猫基础画面的像素 (x, y) 摆到参考猫基础画面的 (k·x + dx, k·y + dy)；
  // 大小、锚点都按参考猫算（每像素 CSS = 参考猫这一档的 × k，锚点 = 参考猫基础画面的右下角）。没有 = null，照老算法（参考猫自己、?assets= 直接指定目录、登记表读不到）
  let PL = null;
  const placeOff = { x: 0, y: 0 };

  // Only the browser demo shares its space with the typing area.
  const demoToolbar = !DESKTOP && document.querySelector('.toolbar');
  if (demoToolbar && window.ResizeObserver) {
    new ResizeObserver(() => {
      document.body.style.setProperty('--toolbar-bottom', Math.ceil(demoToolbar.getBoundingClientRect().bottom) + 'px');
    }).observe(demoToolbar);
  }
  function viewSize() {
    const v = naturalViewSize();
    if (!demoToolbar) return v;
    const vertical = window.innerWidth <= 680;
    const factor = Math.min(1, (vertical ? window.innerHeight * 0.36 : window.innerHeight * 0.65) / v.baseH,
      (vertical ? window.innerWidth - 48 : window.innerWidth * 0.5) / v.cssW);
    if (!(factor > 0 && factor < 1)) return v;
    for (const k of ['cssW', 'cssH', 'baseH', 'offX', 'offY']) if (v[k]) v[k] *= factor;
    v.vw = Math.max(1, Math.round(v.vw * factor));
    v.vh = Math.max(1, Math.round(v.vh * factor));
    return v;
  }
  function naturalViewSize() {
    if (PL) {
      const sr = (sizeKey === 'p' ? CONFIG.petWidth * PL.refH / PL.refW : SIZES[sizeKey]) / PL.refH, s = sr * PL.k; // 参考猫每像素多少 CSS 像素；这只猫的
      const cssW = FW * s, baseH = FH * s, cssH = FHT() * s;
      const dpr = window.devicePixelRatio || 1, kk = Math.min(dpr, FW / cssW, FHT() / cssH);
      return { cssW, cssH, baseH, vw: Math.round(cssW * kk), vh: Math.round(cssH * kk),
        offX: (PL.dx + PL.k * FW - PL.refW) * sr, offY: (PL.dy + PL.k * FH - PL.refH) * sr }; // 这只猫基础画面右下角比参考猫的往右 / 往下多出多少 CSS 像素
    }
    const baseH = sizeKey === 'p' ? CONFIG.petWidth * FH / FW : SIZES[sizeKey], cssW = baseH * FW / FH; // 猫的大小按基础画面定，加高的部分往上长
    const cssH = baseH * FHT() / FH;
    const dpr = window.devicePixelRatio || 1;
    const k = Math.min(dpr, FW / cssW, FHT() / cssH);
    return { cssW, cssH, baseH, vw: Math.round(cssW * k), vh: Math.round(cssH * k) };
  }
  function renderSize() {
    const v = viewSize();
    if (!CONFIG.decodeScale || v.vh >= FHT() * 0.95) return [FW, FHT()];
    return [v.vw, v.vh];
  }
  // 基础画面（不含加高）在屏幕上的位置：比例坐标 (x, y) → 屏幕 (left + x × width, top + y × height)，y 可以是负数
  function baseRect() {
    const r = view.getBoundingClientRect(), k = r.height / (FHT() || 1);
    return { left: r.left, top: r.top + PADT * k, width: r.width, height: FH * k };
  }
  // 一组帧（基础画面里 y 从 −pt 到 FH）在画布上的位置
  function groupDest(pt) { const k = RH / FHT(); return [0, (PADT - pt) * k, RW, (FH + pt) * k]; }
  function setRenderSize(w, h) {
    if (w === RW && h === RH) return false;
    RW = w; RH = h;
    comp.width = RW; comp.height = RH; drawn = null;
    if (store) { store.sc = RW + 'x' + RH; store.warmDone = false; }
    return true;
  }
  function layoutCanvas() {
    if (!FW) return;
    const v = viewSize();
    if (demoToolbar) {
      document.body.style.setProperty('--stage-width', Math.ceil(v.cssW - (v.offX || 0) + 24) + 'px');
      document.body.style.setProperty('--stage-height', Math.ceil(v.baseH - (v.offY || 0) + 26) + 'px');
    }
    view.style.width = v.cssW + 'px';
    view.style.height = v.cssH + 'px';
    if (view.width !== v.vw || view.height !== v.vh) { view.width = v.vw; view.height = v.vh; drawn = null; }
    if (PL || placeOff.x || placeOff.y) { // 对齐到参考猫：画布和弹键帽那层一起挪（transform 也算进 getBoundingClientRect，互动层从 TC.geom() 拿位置自动跟着）
      placeOff.x = v.offX || 0; placeOff.y = v.offY || 0;
      const tf = PL ? `translate(${placeOff.x}px, ${placeOff.y}px)` : '';
      view.style.transform = tf; const kpEl = $('keypop'); if (kpEl) kpEl.style.transform = tf;
    }
    if (KP) KP.layout(v.cssW, v.baseH); // 弹键帽那层和画布一样贴右下角，只盖基础画面那块
    if (setRenderSize(...renderSize()) && ready) { for (const k of Object.keys(LAYER)) delete LAYER[k]; if (store) repin(store); }
    render();
  }

  // ───────────────────────── 画什么（items = [[组, 帧号, 权重], ...]）─────────────────────────
  function clipItems(g, pos, n, noBlendTo) {
    const i0 = clamp(Math.floor(pos + 1e-6), 0, n - 1), f = pos - i0;
    if (!CONFIG.blend || f < 0.02 || i0 >= n - 1 || i0 + 1 === noBlendTo) return [[g, i0, 1]];
    return [[g, i0, 1 - f], [g, i0 + 1, f]];
  }
  function mixItems(from, cur, f) {
    const m = new Map();
    const add = (list, k) => { for (const [g, i, w] of list) { const key = g + ':' + i; const e = m.get(key); if (e) e[2] += w * k; else m.set(key, [g, i, w * k]); } };
    add(from, 1 - f); add(cur, f);
    const out = [...m.values()].filter((e) => e[2] > 1e-6).sort((a, b) => b[2] - a[2]).slice(0, 4);
    const s = out.reduce((a, e) => a + e[2], 0) || 1;
    return out.map((e) => [e[0], e[1], e[2] / s]);
  }
  // 连打：虚拟帧号 x（循环段展开成一条直线）→ 真帧号
  const runPos = (C, x) => (x < C.loopOut ? x : C.loopIn + ((x - C.loopIn) % C.len));
  const runLap = (C, x) => (x < C.loopOut ? 0 : 1 + Math.floor((x - C.loopOut) / C.len));
  function curItems() {
    if (T.mode === 'look' && HG) return headItems();
    if (T.mode === 'act' && A.cur && A.cur.phase === 'play') return actItems();
    if (T.mode === 'unit' && T.U) { const C = UNITS[T.U.c]; return clipItems(C.g, T.U.pos, C.n); }
    if (T.mode === 'run' && T.R) {
      const C = RUNS[T.R.c];
      if (T.R.phase === 'settle') return clipItems(C.g, T.R.pos, C.n);
      return clipItems(C.g, runPos(C, T.R.x), C.n, C.loopOut);
    }
    return [['idle', Math.floor(P.idlePos) % M.clips.idle.count, 1]];
  }
  function baseItems() { return P.fade ? mixItems(P.fade.from, curItems(), clamp(P.fade.t / P.fade.ms, 0, 1)) : curItems(); }
  const fr2ms = (n) => n * 1000 / FPS;
  // 整幅淡化：从"刚才画的那张"淡到新状态。只累计各种淡化次数
  function fade(from, frames, kind) {
    if (T.lookFade) { T.lookFade = false; return fadeMs(from, CONFIG.lookToTypeMs, 'lookType'); } // 正在看鼠标时来了键：底用 150 ms 淡到打字（5.2）
    fadeMs(from, fr2ms(frames), kind);
  }
  function fadeMs(from, ms, kind) {
    P.fade = ms > 0 ? { from, t: 0, ms, kind } : null;
    T.fades[kind] = (T.fades[kind] || 0) + 1;
    if (JUMP_KINDS.has(kind)) T.fades.jumps++;
    if (kind === 'skip' || kind === 'catch') T.jumpTimes.push(P.now);
  }

  // ───────────────────────── 头的图（照 v5，阶段 2 规格 5.1）─────────────────────────
  // ring：按角度递增、闭合一圈；spokes：每条从看镜头往外排，最后接到环上离 a 最近的那帧
  function buildHead(lk) {
    const pose = new Map();
    for (const f of lk.frames || []) if (f && Number.isInteger(f.i) && Number.isFinite(f.x) && Number.isFinite(f.y)) pose.set(f.i, { x: f.x, y: f.y });
    const rr = (lk.ring || []).filter((e) => e && Number.isInteger(e.i) && Number.isFinite(e.a));
    if (rr.length < 3) throw new Error('look.ring 少于 3 帧');
    const un = [];
    rr.forEach((e, k) => { let a = +e.a; if (k) { while (a <= un[k - 1]) a += 360; } un.push(a); });
    if (un[un.length - 1] - un[0] >= 360) throw new Error('look.ring 转了不止一圈');
    const shift = deg(un[0]) - un[0];
    const ang = un.map((a) => a + shift);
    const n = rr.length;
    const files = rr.map((e) => e.i);
    const neutral = Number.isInteger(lk.neutral) ? lk.neutral : null;
    if (neutral === null) throw new Error('look.neutral 没写');
    const nearestK = (a) => { let b = 0; for (let k = 1; k < n; k++) if (Math.abs(sdiff(ang[k], a)) < Math.abs(sdiff(ang[b], a))) b = k; return b; };
    let kbK = -1;
    if (Number.isInteger(lk.keyboard)) for (let k = 0; k < n; k++) if (files[k] === lk.keyboard && (kbK < 0 || Math.abs(sdiff(ang[k], 270)) < Math.abs(sdiff(ang[kbK], 270)))) kbK = k;
    if (kbK < 0) { kbK = nearestK(270); console.warn('look.keyboard 不在环上，用环上离 270° 最近的那帧', files[kbK]); }
    const spokes = (lk.spokes || []).filter((sp) => sp && Number.isFinite(sp.a) && Array.isArray(sp.frames)).map((sp, id) => {
      const jk = nearestK(+sp.a);
      const fl = [neutral];
      for (const f of sp.frames) if (Number.isInteger(f) && f !== fl[fl.length - 1]) fl.push(f);
      if (fl[fl.length - 1] !== files[jk]) fl.push(files[jk]);
      const cum = [0];
      for (let k = 1; k < fl.length; k++) {
        const a = pose.get(fl[k - 1]), b = pose.get(fl[k]);
        cum.push(cum[k - 1] + (a && b ? Math.max(1e-4, Math.hypot(a.x - b.x, a.y - b.y)) : 0.05));
      }
      const tot = cum[cum.length - 1];
      return { id, a: deg(ang[jk]), aDecl: +sp.a, files: fl, rho: cum.map((c) => c / tot), jk };
    });
    if (!spokes.length) throw new Error('look.spokes 是空的');
    return { files, ang, n, neutral, kbK, kbAng: deg(ang[kbK]), spokes, pose, kbFile: files[kbK], restNeutral: lk.rest === 'neutral' };
  }
  // 头歇着的姿势：清单写了 look.rest = 'neutral' 的猫歇着 = 看镜头（辐条中心）；别的猫 = 环上低头看键盘那帧
  const restPos = () => (HG.restNeutral ? { on: 'spoke', s: 0, rho: 0, ang: HG.spokes[0].a } : { on: 'ring', ang: HG.kbAng, s: 0, rho: 0 });
  const restGoal = () => (HG.restNeutral ? { face: true } : { th: HG.kbAng });
  const atRest = (h) => (HG.restNeutral ? h.on === 'spoke' && h.rho <= 1e-3 : h.on === 'ring' && Math.abs(sdiff(h.ang, HG.kbAng)) < CONFIG.returnEps);
  function ringAt(a) {
    const G = HG, x = G.ang[0] + deg(a - G.ang[0]);
    let lo = 0, hi = G.n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (G.ang[m] <= x) lo = m; else hi = m - 1; }
    const k = lo, next = k < G.n - 1 ? G.ang[k + 1] : G.ang[0] + 360;
    return { k0: k, k1: (k + 1) % G.n, w: clamp((x - G.ang[k]) / (next - G.ang[k]), 0, 1) };
  }
  function spokeAt(si, rho) {
    const sp = HG.spokes[si], R = sp.rho;
    let i = 0;
    while (i < R.length - 2 && R[i + 1] <= rho) i++;
    return { i0: i, i1: i + 1, w: clamp((rho - R[i]) / Math.max(1e-9, R[i + 1] - R[i]), 0, 1) };
  }
  function headItems(h) {
    h = h || H;
    if (h.on === 'ring') { const r = ringAt(h.ang); return r.w < 1e-6 ? [['look', HG.files[r.k0], 1]] : [['look', HG.files[r.k0], 1 - r.w], ['look', HG.files[r.k1], r.w]]; }
    const sp = HG.spokes[h.s], q = spokeAt(h.s, h.rho);
    return q.w < 1e-6 ? [['look', sp.files[q.i0], 1]] : [['look', sp.files[q.i0], 1 - q.w], ['look', sp.files[q.i1], q.w]];
  }

  // ───────────────────────── 头：沿图走（照 v5）─────────────────────────
  function route(h, Tg) {
    const Ls = CONFIG.spokeDeg, S = HG.spokes;
    const ringLeg = (from, to, extra) => {
      let d = sdiff(to, from);
      if (Math.abs(d) > 179 && h.lastKey && h.lastKey[0] === 'r') d = (h.lastKey === 'r+' ? 1 : -1) * Math.abs(d);
      return Object.assign({ kind: 'ring', dir: d >= 0 ? 1 : -1, len: Math.abs(d) }, extra || {});
    };
    const best = (cands) => { let b = null; for (const c of cands) { const t = c.reduce((a, l) => a + l.len, 0); if (!b || t < b.total - 1e-9) b = { legs: c, total: t }; } return b; };
    if (h.on === 'ring') {
      if (Tg.face) return best(S.map((sp) => [ringLeg(h.ang, sp.a, { toSpoke: sp.id }), { kind: 'in', s: sp.id, len: Ls }]));
      const l = ringLeg(h.ang, Tg.th);
      return { legs: [l], total: l.len };
    }
    const cur = S[h.s];
    if (Tg.face) return { legs: [{ kind: 'in', s: h.s, len: h.rho * Ls }], total: h.rho * Ls };
    if (h.rho <= 1e-9) return best(S.map((sp) => [{ kind: 'out', s: sp.id, len: Ls }, ringLeg(sp.a, Tg.th)]));
    const cands = [[{ kind: 'out', s: h.s, len: (1 - h.rho) * Ls }, ringLeg(cur.a, Tg.th)]];
    for (const sp of S) cands.push([{ kind: 'in', s: h.s, len: h.rho * Ls }, { kind: 'out', s: sp.id, len: Ls }, ringLeg(sp.a, Tg.th)]);
    return best(cands);
  }
  const legKey = (l) => (!l ? '' : l.kind === 'ring' ? (l.dir > 0 ? 'r+' : 'r-') : (l.kind === 'out' ? 'o' : 'i') + l.s);
  const opposite = (a, b) => !!a && !!b && a !== b && ((a[0] === 'r' && b[0] === 'r') || (a.slice(1) === b.slice(1) && 'oi'.includes(a[0]) && 'oi'.includes(b[0])));
  function moveAlong(h, Tg, m) {
    for (let guard = 0; guard < 12 && m > 1e-9; guard++) {
      const r = route(h, Tg), leg = r.legs[0];
      if (!leg || r.total < 1e-9) break;
      const st = Math.min(m, leg.len);
      m -= st;
      if (leg.kind === 'out' && leg.s !== h.s) { h.s = leg.s; h.rho = 0; }
      if (leg.kind === 'ring') h.ang = deg(h.ang + leg.dir * st);
      else if (leg.kind === 'out') h.rho = Math.min(1, h.rho + st / CONFIG.spokeDeg);
      else h.rho = Math.max(0, h.rho - st / CONFIG.spokeDeg);
      if (st >= leg.len - 1e-9) {
        if (leg.kind === 'ring' && leg.toSpoke !== undefined) { h.on = 'spoke'; h.s = leg.toSpoke; h.rho = 1; h.ang = HG.spokes[h.s].a; }
        else if (leg.kind === 'out') { h.on = 'ring'; h.ang = HG.spokes[leg.s].a; h.rho = 1; }
        else if (leg.kind === 'in') { h.rho = 0; }
      }
    }
    if (h.on === 'spoke' && h.rho >= 1 - 1e-9) { h.on = 'ring'; h.ang = HG.spokes[h.s].a; }
  }
  function headPoint() {
    const r = baseRect();
    const hd = (M && M.head) || { cx: 0.5, cy: 0.25 };
    return { r, hx: r.left + hd.cx * r.width, hy: r.top + hd.cy * r.height, H: r.height || SIZES[sizeKey] }; // 远近按基础画面的高算（和 v5 一样）
  }
  // 头要看的点（屏幕坐标）：TC.setLookTarget 给的点（画面比例坐标）优先，没有就是鼠标
  function lookPoint() {
    if (LK.target) { const r = baseRect(); return { x: r.left + LK.target.x * r.width, y: r.top + LK.target.y * r.height }; }
    return LK.cursor;
  }
  function headGoal() {
    const c = lookPoint();
    if (!c) return null;
    const g = headPoint();
    const dx = c.x - g.hx, dy = g.hy - c.y;
    return { d: Math.hypot(dx, dy) / g.H, th: deg(Math.atan2(dy, dx) * 180 / Math.PI) };
  }
  function headTarget() {
    if (H.seek) return H.seek;
    if (H.returning) return restGoal();
    const g = headGoal();
    if (!g) return H.T || restGoal();
    if (H.faceOn) { if (g.d > CONFIG.faceR + CONFIG.faceHyst) H.faceOn = false; }
    else if (g.d < CONFIG.faceR) H.faceOn = true;
    return H.faceOn ? { face: true } : { th: g.th };
  }
  function headStep(dms) {
    const Tg = (H.T = headTarget());
    const r = route(H, Tg), D = r.total;
    H.D = D;
    const key = legKey(r.legs[0]);
    if (opposite(key, H.lastKey)) H.vel = 0;
    if (key) H.lastKey = key;
    if (D < CONFIG.snapDeg) { moveAlong(H, Tg, D); H.vel = 0; return; }
    const fast = (LK.target && LK.fast) || !!H.seek; // 片段把头带到起点：用快的速度转
    const dt = dms / 1000, w = 1 / Math.max(1e-3, fast ? CONFIG.lookFastTau : CONFIG.lookTau), ex = Math.exp(-w * dt);
    const e = -D, k = H.vel + w * e;
    const xn = (e + k * dt) * ex;
    let vn = (H.vel - w * k * dt) * ex, mv = xn - e;
    const vmax = fast ? CONFIG.lookFastMaxDegPerSec : CONFIG.lookMaxDegPerSec, cap = vmax * dt;
    if (mv > cap) { mv = cap; vn = Math.min(vn, vmax); }
    if (mv <= 0) { mv = 0; vn = Math.max(0, vn); }
    if (mv >= D) { mv = D; vn = 0; }
    moveAlong(H, Tg, mv);
    H.vel = vn;
  }
  function headPathFiles() {
    const Tg = H.T || headTarget(), out = [];
    const h = { on: H.on, ang: H.ang, s: H.s, rho: H.rho, lastKey: H.lastKey };
    const tot = Math.min(CONFIG.headAheadDeg, route(h, Tg).total);
    for (let m = 0; m <= tot + 1e-9; m += 2) { for (const [, f] of headItems(h)) out.push(f); moveAlong(h, Tg, 2); }
    for (const [, f] of headItems(h)) out.push(f);
    if (H.on === 'ring') { const r = ringAt(H.ang); for (let j = 1; j <= CONFIG.headBehind; j++) { out.push(HG.files[(r.k0 - j + HG.n) % HG.n]); out.push(HG.files[(r.k1 + j) % HG.n]); } }
    else { const sp = HG.spokes[H.s], q = spokeAt(H.s, H.rho); for (let j = 1; j <= CONFIG.headBehind; j++) { if (q.i0 - j >= 0) out.push(sp.files[q.i0 - j]); if (q.i1 + j < sp.files.length) out.push(sp.files[q.i1 + j]); } }
    return out;
  }
  // 进"看"：底从刚才画的淡到头那套，头从低头看键盘那帧起
  function enterLook(keepHead) {
    const from = baseItems();
    if (!keepHead) Object.assign(H, { vel: 0, lastKey: '', faceOn: false, returning: null, T: null, D: 0 }, restPos());
    H.returning = null;
    T.mode = 'look'; T.U = null; T.R = null;
    fadeMs(from, CONFIG.lookEnterMs, 'look');
  }
  function beginReturn(reason) { if (!H.returning) H.returning = { at: P.now, reason }; }
  function exitLook() {
    const from = baseItems();
    T.mode = 'idle'; P.idlePos = 0; H.returning = null;
    fadeMs(from, CONFIG.lookExitMs, 'exit');
  }
  const mouseRecent = (ms) => !!LK.cursor && P.now - LK.lastMouseAt < ms;
  const lookOK = () => !!HG && LK.follow;
  function headWhere() {
    const headAct = T.mode === 'act' && A.cur && (atKind(A.cur.C.at) === 'neutral' || atKind(A.cur.C.at) === 'ring'); // 片段从看镜头 / 环上起：报片段开始时头在哪
    if ((T.mode !== 'look' && !headAct) || !HG) return HG && HG.restNeutral ? { where: 'face', a: +HG.spokes[0].a.toFixed(1) } : { where: 'keyboard', a: HG ? +HG.kbAng.toFixed(1) : 270 };
    if (H.on === 'spoke' && H.rho <= 0.05) return { where: 'face', a: +HG.spokes[H.s].a.toFixed(1) };
    return { where: H.on === 'ring' ? 'ring' : 'spoke', a: +(H.on === 'ring' ? H.ang : HG.spokes[H.s].a).toFixed(1) };
  }

  // ───────────────────────── 近爪扶鼠标（照 v5 / v3；v6 里是唯一的贴层，只在"看"的时候出现）─────────────────────────
  function makeRing(armSet, spec) {
    const rg = spec.ring;
    if (!Array.isArray(rg) || rg.length !== 2) return null;
    const nodes = armSet.filter((n) => n.i >= rg[0] && n.i <= rg[1]);
    if (nodes.length < 8) return null;
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const raw = nodes.map((n) => Math.atan2(n.y - cy, n.x - cx));
    const un = [raw[0]];
    for (let k = 1; k < raw.length; k++) { let d = raw[k] - raw[k - 1]; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; un.push(un[k - 1] + d); }
    const phi = un.map((_, k) => { let a = 0, c = 0; for (let j = Math.max(0, k - 2); j <= Math.min(un.length - 1, k + 2); j++) { a += un[j]; c++; } return a / c; });
    let restK = nodes.findIndex((n) => n.i === spec.rest);
    if (restK < 0) restK = 0;
    return { files: nodes.map((n) => n.i), phi, n: nodes.length, restK, q: restK, kT: restK, phiT: phi[restK], range: rg };
  }
  function ringReset() { const R = LK.ring; if (R) { R.q = R.restK; R.kT = R.restK; R.phiT = R.phi[R.restK]; } }
  function ringTargetK() {
    const R = LK.ring;
    if (Math.hypot(LK.vel.x, LK.vel.y) >= CONFIG.armMinSpeed) R.phiT = Math.atan2(LK.vel.y, LK.vel.x);
    let best = R.kT, bd = Infinity;
    for (let k = 0; k < R.n; k++) { let d = Math.abs(R.phi[k] - R.phiT) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; if (d < bd) { bd = d; best = k; } }
    R.kT = best;
    return best;
  }
  const ringDelta = (R, k) => { let d = (((k - R.q) % R.n) + R.n) % R.n; if (d > R.n / 2) d -= R.n; return d; };
  function ringStep(dt, k) {
    const R = LK.ring, d = ringDelta(R, k), ad = Math.abs(d);
    if (ad < 1e-3) { R.q = ((k % R.n) + R.n) % R.n; return; }
    const m = Math.min(ad, Math.min(CONFIG.armMaxFps * R.n / CONFIG.armRefN, ad / CONFIG.armEaseSec) * dt);
    R.q = (((R.q + Math.sign(d) * m) % R.n) + R.n) % R.n;
  }
  function ringItems() {
    const R = LK.ring;
    if (!R) return [];
    const k0 = Math.floor(R.q + 1e-9) % R.n, f = R.q - Math.floor(R.q + 1e-9), k1 = (k0 + 1) % R.n;
    if (f < 1e-6) return [['arm', R.files[k0], 1]];
    return [['arm', R.files[k0], 1 - f], ['arm', R.files[k1], f]];
  }
  function ringWanted() {
    const R = LK.ring, out = [], k0 = Math.floor(R.q), d = ringDelta(R, R.kT), sg = d >= 0 ? 1 : -1;
    const at = (j) => R.files[(((k0 + j) % R.n) + R.n) % R.n];
    for (let j = -2; j <= 3; j++) out.push(at(j));
    for (let j = 4; j <= CONFIG.armPathPrefetch; j++) out.push(at(sg * j));
    for (let j = 3; j <= R.n / 2 + 1; j++) { out.push(at(-sg * j)); out.push(at(sg * (j + CONFIG.armPathPrefetch - 2))); }
    return out;
  }
  function fastBackItem(pos) {
    const n = LK.backN, i = clamp(Math.round(pos), 0, n - 1);
    for (const d of [0, -1, 1, -2, 2]) { const j = i + d; if (j >= 0 && j < n && store.map.has(fkey('back', j))) return [['back', j, 1]]; }
    return [['back', i, 1]];
  }
  const ARM_ON = new Set(['reach', 'track', 'park', 'back', 'mout']);
  const armOnMouse = () => ARM_ON.has(ARM.phase);
  function armItems() {
    let cur;
    switch (ARM.phase) {
      case 'reach': cur = clipItems('reach', ARM.pos, LK.reachN); break;
      case 'track': case 'park': cur = ringItems(); break;
      case 'back': cur = ARM.fast ? fastBackItem(ARM.pos) : clipItems('back', ARM.pos, LK.backN); break;
      case 'mout': cur = ARM.frozen || []; break;
      default: return [];
    }
    if (!ARM.xf) return cur;
    return mixItems(ARM.xf.from, cur, clamp(ARM.xf.t / ARM.xf.ms, 0, 1));
  }
  function setArmPhase(phase, fadeMsArg) {
    ARM.xf = fadeMsArg > 0 ? { from: armItems(), t: 0, ms: fadeMsArg } : null;
    ARM.phase = phase; ARM.t = 0; ARM.pos = 0;
  }
  function startReach() {
    ringReset();
    Object.assign(ARM, { xf: null, frozen: null, fast: false, t: 0, pos: 0, phase: LK.reachN ? 'reach' : 'track' });
  }
  function retract(fast) {
    LK.retractAt = P.now;
    if (ARM.phase === 'rest' || ARM.phase === 'mout') return;
    if (fast) {
      if (ARM.phase === 'back') { ARM.fast = true; return; }
      ARM.fast = true;
      if (LK.backN) setArmPhase('back', CONFIG.armSwitchMs); else { ARM.frozen = armItems(); ARM.phase = 'mout'; }
      return;
    }
    if (ARM.phase === 'reach') { retract(true); return; }
    if (ARM.phase !== 'back') setArmPhase('park', 0);
  }
  function armAdvance(d) {
    if (ARM.xf) { ARM.xf.t += d; if (ARM.xf.t >= ARM.xf.ms) ARM.xf = null; }
    ARM.t += d;
    const down = ARM.phase === 'mout' || ARM.phase === 'rest';
    ARM.alpha = clamp(ARM.alpha + (down ? -1 : 1) * d / Math.max(1, ARM.phase === 'mout' ? CONFIG.armSwitchMs : CONFIG.layerFadeMs), 0, 1);
    const dt = d / 1000, R = LK.ring;
    const adv = d * FPS / 1000 * (ARM.fast ? CONFIG.backFastRate : CONFIG.reachRate);
    switch (ARM.phase) {
      case 'reach':
        ARM.pos += adv;
        if (ARM.pos >= LK.reachN - 1) { ARM.pos = LK.reachN - 1; ringReset(); setArmPhase('track', CONFIG.armSwitchMs); }
        break;
      case 'track': if (R) ringStep(dt, ringTargetK()); break;
      case 'park': {
        let there = true;
        if (R) { R.kT = R.restK; ringStep(dt, R.restK); there = Math.abs(ringDelta(R, R.restK)) < 0.3; }
        if (there || ARM.t >= CONFIG.restMaxMs) { if (LK.backN) setArmPhase('back', CONFIG.armSwitchMs); else { ARM.frozen = armItems(); ARM.phase = 'mout'; } }
        break;
      }
      case 'back':
        ARM.pos += adv;
        if (ARM.pos >= LK.backN - 1) { ARM.pos = LK.backN - 1; ARM.frozen = armItems(); ARM.xf = null; ARM.phase = 'mout'; }
        break;
      case 'mout':
        if (ARM.alpha <= 0) { Object.assign(ARM, { phase: 'rest', pos: 0, t: 0, fast: false, xf: null, frozen: null, alpha: 0 }); releaseArmQueue(); }
        break;
    }
  }
  // 近爪收回途中排着的键（5.2：最多 armQueueMax 个）：收完了按顺序打
  function releaseArmQueue() {
    const q = T.armQ.splice(0);
    for (const rec of q) typeRec(rec);
  }

  // ───────────────────────── 片段（TC.playAct，5.4）─────────────────────────
  // 一次只播一条。phase：wait（等打字收完）| arm（等近爪收回）| seek（头转到起点）| play | out
  function actItems() {
    const a = A.cur, C = ACTS[a.name];
    return clipItems(C.g, a.pos, C.n, a.looping ? C.loopOut : undefined);
  }
  // 片段起点是哪一种：'K6' | 'neutral' | 'ring'（{ ring: 角度 }）| 'tap'（{ tap: { dir, i } }，互动第二批）
  function atKind(at) {
    if (at === 'neutral') return 'neutral';
    if (at && typeof at === 'object') { if (at.tap && typeof at.tap === 'object') return 'tap'; if (Number.isFinite(at.ring)) return 'ring'; }
    return 'K6';
  }
  // 现在停住的那一下（tapAt stay 落到底、或者正被一条 at: { tap } 的片段借走）；没有 = null
  function stayedU() {
    const c = T.tapCur;
    if (!c || !c.rec.stay) return null;
    if (T.stayU === c.U) return c.U;
    return T.mode === 'unit' && T.U === c.U && c.U.phase === 'stay' ? c.U : null;
  }
  function playAct(name, opts) {
    opts = opts || {};
    const C = ACTS[name];
    const mk = (res) => ({ done: Promise.resolve(res), stop() {}, frame: () => null });
    if (!ready || !C) return mk({ name, reason: C ? 'notReady' : 'unknown' });
    const pri = +opts.priority || 0;
    const tapStart = atKind(C.at) === 'tap';
    if (tapStart) { // 起点是"某一下按到底"：猫正停在这一下才能播，否则返回 null（规格 5.2）
      const U = stayedU();
      if (!C.tapRef || !U || U.c !== C.tapRef.c || U.k !== C.tapRef.k) return null;
    }
    if (A.cur) {
      if (pri <= A.cur.pri) return mk({ name, reason: 'ignored' });
      endAct('preempted', true, tapStart); // 起点是停住那一下的片段顶掉另一条同样的：爪留在那一下，不收
    }
    if (!tapStart) { // 别的片段：猫停在某一下时先松开（照常收爪），收完再播（和打字收完再播一样）
      const U = stayedU();
      if (U && T.U === U) leaveStay(U, 'act');
      else if (T.tapCur && T.tapCur.U.stay && T.tapCur.U.phase === 'down') T.tapCur.U.stay = false;
    }
    const from = Number.isFinite(opts.from) ? clamp(opts.from | 0, 0, C.n - 1) : 0;
    const to = Number.isFinite(opts.to) ? clamp(opts.to | 0, from, C.n - 1) : C.n - 1;
    let resolve;
    const done = new Promise((r) => { resolve = r; });
    const a = { id: ++A.seq, name, C, opts, pri, from, to, pos: from, rate: opts.rate > 0 ? opts.rate : 1, phase: 'wait', t0: P.now, resolve, stopReq: false,
      dir: 1, pingpong: !!opts.pingpong && to > from,
      looping: !opts.pingpong && !!opts.loop && Number.isFinite(C.loopIn) && Number.isFinite(C.loopOut) && C.loopIn >= from && C.loopOut <= to && C.loopOut > C.loopIn + 1 };
    A.cur = a;
    if (tapStart) { // 直接从停住的那一帧淡 2 帧进去；那一下先存起来，片段收尾时还回去、接着收爪
      if (!T.stayU) T.stayU = T.U;
      actStartPlay(fr2ms(CONFIG.tapActFrames), 'tap');
    } else {
      if (actBlocks(a) && (T.mode === 'unit' || T.mode === 'run')) cutTyping();
      actTick(0);
    }
    return {
      done,
      stop(now) { if (A.cur !== a) return; if (now || a.phase !== 'play') endAct('stopped', !!now || a.phase !== 'play'); else { a.stopReq = true; a.looping = false; if (a.pingpong) a.dir = -1; } }, // 来回播：stop() = 马上往回走
      frame: () => (A.cur === a && a.phase === 'play' ? Math.floor(a.pos + 1e-6) : null),
      dir: () => (A.cur === a ? a.dir : 0)
    };
  }
  // 这条片段现在挡不挡按键（挡 = 按键只冒字母）：
  //   opts.blockTypingUntil（帧号）：只挡到这一帧——播到（或从后面起播就已经过了）这一帧以后不再挡，来键照常让路、照常打；给了它就不看 blockTyping
  //   否则 opts.blockTyping：整条都挡
  function actBlocks(a) {
    if (!a) return false;
    const u = a.opts.blockTypingUntil;
    if (Number.isFinite(u)) return !(a.passedUntil || a.from >= u);
    return !!a.opts.blockTyping;
  }
  function cutTyping() { // 片段要求不理按键：正在打的收掉（排着的键丢掉，只冒过字母）
    T.q.length = 0; T.rq.length = 0; T.armQ.length = 0;
    const from = baseItems();
    T.mode = 'idle'; T.U = null; T.R = null; P.idlePos = 0;
    fadeMs(from, CONFIG.actEnterMs, 'act');
  }
  function actStartPlay(ms, how) {
    const a = A.cur, from = baseItems();
    a.phase = 'play'; H.seek = null; a.startedAt = P.now; a.startHow = how || 'direct';
    T.mode = 'act'; T.U = null; T.R = null;
    fadeMs(from, ms === undefined ? CONFIG.actEnterMs : ms, 'act');
    emit('actStart', { name: a.name, t: P.now, waitedMs: Math.round(P.now - a.t0), how: a.startHow });
  }
  function actTick(d) {
    const a = A.cur;
    if (!a) return;
    const C = a.C, at = C.at;
    if (a.phase === 'wait') {
      if (T.mode === 'unit' || T.mode === 'run') return; // 打字优先：等这一下 / 这一串收完
      a.phase = armOnMouse() ? 'arm' : 'seek';
      if (a.phase === 'arm') { retract(true); a.armT0 = P.now; }
    }
    if (a.phase === 'arm') {
      if (armOnMouse() && P.now - a.armT0 < CONFIG.actArmWaitMs) return;
      if (armOnMouse()) { // 等太久：近爪那层直接剪掉（收爪途中排着的键只冒过字母，不再补打）
        Object.assign(ARM, { phase: 'rest', pos: 0, t: 0, fast: false, xf: null, frozen: null, alpha: 0 });
        for (const r of T.armQ.splice(0)) { r.mode = 'pop'; r.why = 'armCut'; }
        a.armCut = true;
      }
      a.phase = 'seek'; a.seekT0 = P.now;
    }
    if (a.phase === 'seek') {
      if (a.seekT0 === undefined) a.seekT0 = P.now;
      const ringAt0 = at && typeof at === 'object' && Number.isFinite(at.ring);
      const wantHead = HG && (at === 'neutral' || ringAt0);
      if (!wantHead) { actStartPlay(); return; }
      const goal = at === 'neutral' ? { face: true } : { th: deg(at.ring) };
      // 头现在在哪：在看就是 H；不在看（待机 / 刚打完字）就是低头看键盘那帧
      const h = T.mode === 'look' ? H : Object.assign({ lastKey: '' }, restPos());
      const dist = route(h, goal).total;
      const maxMs = Number.isFinite(a.opts.seekMaxMs) ? a.opts.seekMaxMs : CONFIG.actSeekMaxMs;
      if (dist <= CONFIG.actSnapDeg) { actStartPlay(CONFIG.actSnapMs, 'snap'); return; } // 离起点不远：直接淡进去
      H.seek = goal;
      if (T.mode !== 'look') enterLook(false);
      if (P.now - a.seekT0 >= maxMs) { actStartPlay(CONFIG.actSnapMs, 'timeout'); return; }
      return;
    }
    if (a.phase !== 'play') return;
    if (a.pingpong) { // 从 from 播到 to，再倒着播回 from（扑的动作：钉住最高点、加速播上去再倒放回来）
      a.pos += a.dir * d * FPS / 1000 * a.rate;
      if (!a.passedUntil && a.pos >= a.opts.blockTypingUntil) a.passedUntil = true;
      if (a.dir > 0 && a.pos >= a.to) { a.pos = a.to; a.dir = -1; emit('actTurn', { name: a.name, t: P.now, frame: a.to }); return; } // 掉头那一刻停在 to（frame() 正好返回 to），下一步再往回
      if (a.dir < 0 && a.pos <= a.from) { a.pos = a.from; endAct(a.stopReq ? 'stopped' : 'end', false); }
      return;
    }
    a.pos += d * FPS / 1000 * a.rate;
    if (!a.passedUntil && a.pos >= a.opts.blockTypingUntil) a.passedUntil = true; // 过了 blockTypingUntil 那帧（循环回去也不再挡）
    if (a.looping && a.pos >= C.loopOut) {
      const from = baseItems();
      a.pos = C.loopIn + Math.min(a.pos - C.loopOut, 1);
      fade(from, CONFIG.actLoopXfade, 'actLoop');
    }
    if (a.pos >= a.to) { a.pos = a.to; endAct(a.stopReq ? 'stopped' : 'end', false); }
  }
  // opts.exitMs：片段自己收尾（播完 end、stop() 播到尾 stopped）时淡回起点姿势用多久；不给照旧（200 ms，起点是 tap 的 2 帧）。
  //   半路被收掉的（stop(true)、按键、被顶掉、releaseTap）不看它，照旧快淡（100 ms），免得按键等太久
  function exitMsOf(a, dflt) { const v = a.opts.exitMs; return Number.isFinite(v) && v >= 0 ? +v : dflt; }
  // 片段收尾：回到起点姿势（K6 = 待机；neutral = 看镜头；ring = 头在那个角度；tap = 停住的那一下，接着收爪），再照常
  //   keepStay：起点是 tap 的片段被另一条同样起点的顶掉时，爪留在那一下不收
  function endAct(reason, cut, keepStay) {
    const a = A.cur;
    if (!a) return;
    // 先记下屏幕上现在是哪张（片段的最后一帧）再清 A.cur：以前反过来，清了以后 baseItems() 取到的是待机那帧，
    // 片段一结束先闪回待机再淡到起点姿势（空中扑完头先"点一下"回键盘再抬起来）。
    const from = baseItems();
    A.cur = null;
    H.seek = null;
    const at = a.C.at, wasPlaying = a.phase === 'play';
    if (atKind(at) === 'tap' && T.stayU) {
      const U = T.stayU;
      T.stayU = null;
      T.mode = 'unit'; T.U = U; T.R = null;
      U.pos = UNITS[U.c].taps[U.k].f;
      const ms = cut ? CONFIG.tapCutMs : exitMsOf(a, fr2ms(CONFIG.tapActFrames));
      if (keepStay) { U.phase = 'stay'; U.stayAt = P.now; fadeMs(from, ms, 'actEnd'); }
      else { U.phase = 'stay'; leaveStay(U, 'actEnd', from, ms, reason); }
      const res = a.endBy ? { name: a.name, reason, by: a.endBy } : { name: a.name, reason };
      emit('actEnd', res);
      a.resolve(res);
      return;
    }
    if (wasPlaying || T.mode === 'act') {
      if (HG && at === 'neutral') { Object.assign(H, { on: 'spoke', s: H.on === 'spoke' ? H.s : 0, rho: 0, vel: 0, returning: null, faceOn: false }); T.mode = 'look'; }
      else if (HG && at && typeof at === 'object' && Number.isFinite(at.ring)) { Object.assign(H, { on: 'ring', ang: deg(at.ring), rho: 0, vel: 0, returning: null, faceOn: false }); T.mode = 'look'; }
      else { T.mode = 'idle'; P.idlePos = 0; }
      fadeMs(from, cut ? CONFIG.actEnterMs / 2 : exitMsOf(a, CONFIG.actExitMs), 'actEnd');
    }
    const res = a.endBy ? { name: a.name, reason, by: a.endBy } : { name: a.name, reason };
    emit('actEnd', res);
    a.resolve(res);
  }

  // ───────────────────────── TC.tapAt(u, v)─────────────────────────
  // 像按了键盘面 (u, v) 那个位置的键一样扑一下：u < 0.5 远爪、否则近爪，挑离它最近的单下来播（同打字的挑法、压法），不冒字母、不算打字
  // 正在打字 / 播片段 / 藏着 / 近爪在鼠标上：不理，返回 null。时间都是播放器的钟（TC.state().now、'frame' 事件的 t）
  //   互动第二批（规格第 5 节）加了 opts：
  //   opts.tap = { dir, i }：指定用哪一下单下（dir = 清单 typing.units[].dir，i = 它 taps 里的第几个，从 0 数）；这时 u、v 可以不给（用那一下的落点）。
  //     找不到这一下：返回 null。
  //   opts.stay = true：落到底以后停在那一帧不收回（那一下有"多拍"的停在第一次按到底 f1），直到 releaseTap()（照常收回，有多拍的照旧先跳到 f2）、
  //     或者接着播一条起点是这一下的片段（at: { tap }，播完 / stop() 回到这一帧再收回）、或者按键来了（马上让路，这个键照常打）。
  function findTap(spec) {
    if (!spec || typeof spec !== 'object') return null;
    const i = Number(spec.i), dir = String(spec.dir || '');
    if (!Number.isInteger(i) || !dir) return null;
    const base = (s) => s.replace(/\/+$/, '').replace(/^.*\//, '');
    for (let c = 0; c < UNITS.length; c++) {
      const C = UNITS[c];
      if (C.dir !== dir && base(C.dir) !== base(dir)) continue;
      const k = C.taps.findIndex((t) => t.idx === i);
      if (k >= 0) return { c, k };
    }
    return null;
  }
  function tapAt(u, v, opts) {
    opts = opts || {};
    const force = opts.tap ? findTap(opts.tap) : null;
    if (opts.tap && !force) { console.warn('TC.tapAt：清单里没有这一下', opts.tap); return null; }
    if (force) { const tp = UNITS[force.c].taps[force.k]; if (!Number.isFinite(u)) u = tp.u; if (!Number.isFinite(v)) v = tp.v; }
    if (!ready || !catVisible || !Number.isFinite(u) || !Number.isFinite(v)) return null;
    if (T.tapCur || T.mode === 'unit' || T.mode === 'run' || T.q.length || T.rq.length || T.armQ.length || armOnMouse()) return null;
    // 正在播片段：能顶掉就顶掉，从片段那帧直接淡进这一下（不先淡回待机）；顶不掉返回 null。
    //   顶得掉 = 片段这会儿不挡按键（blockTyping / 还没过 blockTypingUntil 的挡）、起点不是 tap（按住时本来就不能再 tapAt），
    //   而且片段的 priority ≤ opts.priority（不给 = 0，所以 priority ≥ 1 播的片段默认顶不掉）
    if (A.cur && (atKind(A.cur.C.at) === 'tap' || actBlocks(A.cur) || A.cur.pri > (+opts.priority || 0))) return null;
    const side = force ? UNITS[force.c].paw : u < 0.5 ? 'L' : 'R';
    const rec = { id: ++T.seq, side, t: P.now, u, v, tapAt: true, force, stay: !!opts.stay };
    let fromAct = false;
    if (A.cur) { fromAct = A.cur.phase === 'play'; A.cur.endBy = 'tapAt'; endAct('preempted', true); }
    else if (P.fade && P.fade.kind === 'actEnd' && P.fade.t < fr2ms(1)) fromAct = true; // 片段刚被 stop(true) 收掉、同一帧就 tapAt：同样从片段那帧直接淡进来
    rec.fromAct = fromAct;
    if (T.mode === 'look' && !fromAct) T.lookFade = true;
    T.q.push(rec);
    startNextUnit(fromAct ? 'fromAct' : undefined);
    T.lookFade = false;
    if (!T.U || T.U.rec !== rec) return null;
    let resolve;
    const done = new Promise((r) => { resolve = r; });
    const C = UNITS[T.U.c], tap = C.taps[T.U.k];
    const landAt = Math.round(P.now + downDur(tap, T.U.pos, T.U.cap) * 1000 / FPS);
    T.tapCur = { U: T.U, rec, resolve };
    emit('tapStart', { side, u, v, landAt, clip: C.dir, tapU: tap.u, tapV: tap.v, dir: C.dir, i: tap.idx, stay: rec.stay });
    return { done, side, u, v, landAt, clip: C.dir, stay: rec.stay, tap: { u: tap.u, v: tap.v, dir: C.dir, i: tap.idx, frame: tap.f } };
  }
  // 停住 → 收回。from / ms：从哪张画面淡过来（片段收尾时用）；不给就是从停住那帧起，有多拍的淡 2 帧跳到 f2（和打字一样）
  function leaveStay(U, why, from, ms, actReason) {
    if (!U || U.phase !== 'stay') return false;
    const C = UNITS[U.c], tap = C.taps[U.k];
    U.stay = false; U.phase = 'up';
    if (from) { if (tap.skipTo) U.pos = tap.skipTo; fadeMs(from, ms, 'actEnd'); }
    else if (tap.skipTo) { const f0 = baseItems(); U.pos = tap.skipTo; fade(f0, CONFIG.unitDwellFrames, 'dwell'); }
    const c = T.tapCur;
    if (c && c.U === U) c.released = why;
    emit('tapRelease', { t: P.now, why, actReason: actReason || null, dir: C.dir, i: tap.idx });
    return true;
  }
  // TC.releaseTap()：松开停住的那一下，照常收回。正在播起点是这一下的片段：片段马上收掉（done 的 reason = 'released'），淡回这一下再收回。
  //   还没落到底（stay 的那一下还在往下落）：落到底就照常收回，不停住。返回 true = 有东西被松开；没有停住的 = false
  function releaseTap() {
    const c = T.tapCur;
    if (!c || !c.rec.stay) return false;
    if (T.stayU === c.U && A.cur) { endAct('released', true); return true; }
    if (T.U === c.U && c.U.phase === 'stay') return leaveStay(c.U, 'release');
    if (T.U === c.U && c.U.phase === 'down' && c.U.stay) { c.U.stay = false; c.released = 'release'; return true; }
    return false;
  }
  function tapTick() {
    const c = T.tapCur;
    if (!c) return;
    if (c.rec.landAt !== undefined && !c.landed) { c.landed = true; const tp = UNITS[c.U.c].taps[c.U.k]; const st = c.U.phase === 'stay'; if (st) c.stayAt = c.rec.landAt; emit('tapLand', { t: c.rec.landAt, side: c.rec.side, u: tp.u, v: tp.v, askU: c.rec.u, askV: c.rec.v, dir: UNITS[c.U.c].dir, i: tp.idx, frame: tp.f, stay: st }); } // u、v = 实际落点（那一下片子里爪落在键盘面哪儿）
    if (T.U === c.U || T.stayU === c.U) return;
    T.tapCur = null; // 收完紧接着开始播排着的片段（mode = act）也算 end；藏猫算 hidden
    c.resolve({ reason: c.why || (T.mode === 'unit' || T.mode === 'run' ? 'key' : 'end'), landAt: c.rec.landAt === undefined ? null : Math.round(c.rec.landAt), stayed: c.stayAt !== undefined, released: c.released || null });
  }

  // ───────────────────────── 事件（TC.on）─────────────────────────
  function emit(name, data) {
    const fs = EV.get(name);
    if (!fs) return;
    for (const fn of [...fs]) { try { fn(data); } catch (e) { console.error('TC.on 回调失败', name); } }
  }
  let wasTyping = false;
  const isTyping = () => (T.mode === 'unit' && !(T.U && T.U.rec.tapAt)) || T.mode === 'run';
  function syncTyping() {
    const now = isTyping();
    if (now !== wasTyping) { wasTyping = now; emit(now ? 'typeStart' : 'typeEnd', { t: P.now }); }
  }

  // ───────────────────────── 按键 ─────────────────────────
  function sideOfCode(code) {
    if (code === 'Space') return P.lastSide === 'L' ? 'R' : 'L';
    return KM.isLeft(code) ? 'L' : 'R';
  }
  function kps() { // 连打窗口内的打字速度（键 / 秒）
    const r = T.recent;
    if (r.length < 2) return r.length;
    const span = r[r.length - 1] - r[0];
    return span > 1 ? (r.length - 1) * 1000 / span : r.length;
  }
  function wantRun() {
    if (!CONFIG.run || !RUNS.length) return false;
    if (T.recent.length < CONFIG.runMinKeys) return false;
    if (T.recent.length <= T.streak.n) return false; // 窗口里全是最后一只爪，没有左右交替
    return T.streak.n < CONFIG.runSamePawMax;
  }
  // 打字优先（5.2）：这个键演不演打字
  //   猫藏着（拎起来）、片段要求不理按键、鼠标还在动（< typeRetractMs）：只冒字母
  //   近爪在鼠标上、鼠标停了 ≥ typeRetractMs：近爪快速收回，这个键排队（最多 armQueueMax 个），收完再打
  function pressKey(code) {
    if (!ready) return false;
    const side = sideOfCode(code);
    P.lastSide = side;
    const uv = KM.uv(code);
    const rec = { id: ++T.seq, hold: T.held.get(code), side, t: P.now, u: uv.u, v: uv.v };
    const gap = P.now - LK.lastKeyAt;
    if (gap <= 2000) {
      if (T.gaps.length >= 5) T.gaps.shift();
      T.gaps.push(gap);
    } else T.gaps.length = 0;
    LK.lastKeyAt = P.now;
    let why = null;
    if (!catVisible) why = 'hidden';
    else if (A.cur && actBlocks(A.cur)) why = 'act';
    else if (T.tapCur && T.tapCur.rec.stay) why = null; // 扑完按住（stay）这一整段：按键一来就让路、照常打，不管鼠标在不在动（拔河时鼠标一直在动）
    else if (lookOK() && mouseRecent(CONFIG.typeRetractMs)) why = 'mouse';
    else if (armOnMouse()) why = 'arm';
    if (why === 'arm') {
      if (ARM.phase !== 'back' || !ARM.fast) { retract(true); LK.moves = []; }
      if (T.armQ.length >= CONFIG.armQueueMax) return 'pop';
      T.armQ.push(rec);
      return 'wait';
    }
    if (why) return 'pop';
    if (A.cur) endAct('key', true); // 片段：按键一来马上让路
    typeRec(rec);
    return rec.wantRun ? 'run' : 'unit';
  }
  function typeRec(rec) {
    const side = rec.side;
    if (T.mode === 'look') { T.lookFade = true; LK.lookAgain = true; H.returning = null; }
    T.recent.push(rec.t);
    if (T.recent.length > 128) T.recent.shift(); // 即使同一帧收到大量输入也限制内存
    while (T.recent.length && T.recent[0] <= P.now - CONFIG.runWindowMs) T.recent.shift();
    if (T.streak.side === side) T.streak.n++; else T.streak = { side, n: 1 };
    rec.wantRun = wantRun();
    if (T.mode === 'run' && T.R) T.R.lastKeyAt = P.now;
    if (rec.wantRun) runKey(rec); else unitKey(rec);
    T.lookFade = false;
    syncTyping();
  }
  function land(rec, at) {
    if (rec.landAt !== undefined) return;
    rec.landAt = at;
    if (T.mode === 'unit') emit('unitLand', { id: rec.id, t: at });
  }

  // ───────────────────────── 单下（规格 5.2）─────────────────────────
  // 挑一下：这只爪所有单下里 横向差 + 纵向差 × unitWeightV 最小的；差不多近的几下轮着用（最久没用的那下）
  function pickUnit(side, uv, peek) {
    let best = Infinity, bestSlice = null;
    let cand = [];
    UNITS.forEach((C, c) => { if (C.paw === side) C.taps.forEach((t, k) => { const d = Math.abs(uv.u - t.u) + CONFIG.unitWeightV * Math.abs(uv.v - t.v); cand.push({ c, k, d, s: t.slice }); }); });
    if (!cand.length) return null;
    // 先在键所在的那一片里挑（规格：单下落在对的那一片）；这只爪没有那一片的单下，才在所有片里按距离挑
    const ks = sliceOf(side, uv.u);
    if (CONFIG.unitSliceFirst && cand.some((e) => e.s === ks)) cand = cand.filter((e) => e.s === ks);
    for (const e of cand) if (e.d < best) { best = e.d; bestSlice = e.s; }
    const near = cand.filter((e) => e.d <= best + CONFIG.unitTieTol && e.s === bestSlice); // 只在最近那一下的同一片里轮
    near.sort((x, y) => (UNITS[x.c].taps[x.k].used - UNITS[y.c].taps[y.k].used) || (x.d - y.d) || (x.c - y.c) || (x.k - y.k));
    const p = near[0];
    if (!peek) UNITS[p.c].taps[p.k].used = ++T.useSeq;
    return { c: p.c, k: p.k, d: p.d, best, near: near.length };
  }
  function unitKey(rec) {
    if (T.mode === 'run' && T.R) { // 连打 → 单下：还没落爪的那几个键挪过来按单下补上
      for (const e of T.rq) T.q.push(e.rec);
      T.rq = [];
      T.q.push(rec);
      startNextUnit('mode');
      return;
    }
    T.q.push(rec);
    if (T.q.length > CONFIG.pendingMax) T.q.shift();
    if (T.mode === 'unit' && T.U && T.U.phase === 'stay') leaveStay(T.U, 'key'); // 扑完停住时来了键：松开（有多拍的先跳到 f2），下面照收回途中来键处理
    if (T.mode === 'unit' && T.U && T.U.phase !== 'down' && (T.U.wait || canWait(rec))) { T.U.wait = true; T.U.phase = 'up'; rec.waited = true; return; }
    if (T.mode !== 'unit' || !T.U || T.U.phase !== 'down') startNextUnit();
  }
  // 收回途中来键：这一下按 unitUpMaxRate 收完要几帧 + 下一下最快多久落到底，能在 unitWaitMs 内就等
  function upDur(tap, pos, rate) {
    let t = 0, x = pos;
    while (x < tap.r - 1e-9) {
      const j = Math.floor(x + 1e-9), e = Math.min(j + 1, tap.r);
      const r = tap.spd ? Math.min(rate, Math.max(1, CONFIG.unitSpeedCap / tap.spd[clamp(j - tap.a, 0, tap.spd.length - 1)])) : rate;
      t += (e - x) / r; x = e;
    }
    return t;
  }
  function canWait(rec) {
    if (!(CONFIG.unitWaitMs > 0)) return false;
    const U = T.U, tap = UNITS[U.c].taps[U.k];
    const pk = pickUnit(rec.side, rec, true);
    if (!pk) return false;
    const nt = UNITS[pk.c].taps[pk.k];
    const fr = upDur(tap, U.pos, CONFIG.unitUpMaxRate) + downDur(nt, nt.a, nt.spd ? CONFIG.unitSpeedCap : CONFIG.unitMaxRate);
    return P.now + fr * 1000 / FPS <= rec.t + CONFIG.unitWaitMs;
  }
  function startNextUnit(kindOverride) {
    const rec = T.q.shift();
    if (!rec) return;
    if (rec.wantRun && CONFIG.run && RUNS.length) { enterRun(rec); for (const r of T.q.splice(0)) assignRun(r); return; }
    const pk = rec.force ? { c: rec.force.c, k: rec.force.k, near: 1 } : pickUnit(rec.side, rec, false); // tapAt 指定了哪一下就用那一下
    if (!pk) return;
    if (rec.force) UNITS[pk.c].taps[pk.k].used = ++T.useSeq;
    const C = UNITS[pk.c], tap = C.taps[pk.k];
    const kind = kindOverride || (T.mode === 'unit' ? 'unit' : T.mode === 'run' ? 'mode' : 'enter');
    const from = baseItems();
    const pl = planDown(tap, rec);
    T.mode = 'unit'; T.R = null;
    T.U = { c: pk.c, k: pk.k, pos: pl.pos, cap: pl.cap, rate: stepRate(tap, Math.floor(pl.pos), pl.cap), phase: 'down', rec, holdUntil: 0, stay: !!rec.stay };
    if (!rec.tapAt) rec.u = rec.v = null; // 动作已经选好，不再需要原来的落点
    fade(from, kind === 'enter' || kind === 'chain' ? CONFIG.unitEnterFrames : kind === 'fromAct' ? CONFIG.tapFromActFrames : kind === 'mode' ? CONFIG.runSwitchFrames : CONFIG.unitJumpFrames, kind);
  }
  // a → f 怎么压：每一步（帧 j → j+1）的倍速 = clamp(cap / 这一步原速动了多少, 1, unitMaxRate)。
  //   几乎不动的帧快进（最多 3 倍），动得快的帧接近原速 → 画面上每帧最多动 cap 像素，不像抽一下。
  //   1) 能在 unitDownMs（150）内落：取刚好在 150 落的最小 cap（片段本来就短时 cap = 0 → 全原速，早落）
  //   2) cap 到 unitSpeedCap 才能落、但 ≤ unitDownMaxMs（200）：用 unitSpeedCap，晚一点落
  //   3) 200 也来不及：从 a、f 之间靠后的帧开始（晚进），刚好 200 落
  //   没有每帧速度（spd）时 cap 就是整段的倍速，上限 unitMaxRate（= 以前的均匀压）
  function stepRate(tap, j, cap) {
    if (!tap.spd) return clamp(cap, CONFIG.unitMinRate, CONFIG.unitMaxRate);
    const v = tap.spd[clamp(j - tap.a, 0, tap.spd.length - 1)];
    return clamp(cap / v, CONFIG.unitMinRate, v <= CONFIG.unitStillPx ? Math.max(CONFIG.unitMaxRate, CONFIG.unitStillRate) : CONFIG.unitMaxRate);
  }
  function downDur(tap, pos, cap) { // 从 pos 播到 f 要几帧（显示时间）
    let t = 0, x = pos;
    while (x < tap.f - 1e-9) { const j = Math.floor(x + 1e-9), e = Math.min(j + 1, tap.f); t += (e - x) / stepRate(tap, j, cap); x = e; }
    return t;
  }
  function planDown(tap, rec) {
    const ms2f = FPS / 1000;
    let availP = Math.max(0, rec.t + CONFIG.unitDownMs - P.now) * ms2f, availM = Math.max(0, rec.t + CONFIG.unitDownMaxMs - P.now) * ms2f;
    if (rec.waited) { availM = Math.max(availM, (rec.t + CONFIG.unitWaitMs - P.now) * ms2f); availP = 0; } // 等过的键：尽快落（按速度上限），最晚 unitWaitMs
    const hi = tap.spd ? CONFIG.unitSpeedCap : CONFIG.unitMaxRate;
    if (availM <= 1e-6) { const pos = Math.max(tap.a, tap.f - 0.5); return { pos, cap: hi, dur: downDur(tap, pos, hi) }; }
    const dHi = downDur(tap, tap.a, hi);
    if (dHi <= availP) {
      if (downDur(tap, tap.a, 0) <= availP) return { pos: tap.a, cap: 0, dur: downDur(tap, tap.a, 0) };
      let lo = 0, h = hi;
      for (let i = 0; i < 30; i++) { const m = (lo + h) / 2; if (downDur(tap, tap.a, m) > availP) lo = m; else h = m; }
      return { pos: tap.a, cap: h, dur: downDur(tap, tap.a, h) };
    }
    if (dHi <= availM) return { pos: tap.a, cap: hi, dur: dHi };
    let t = 0, pos = tap.a; // 晚进：从 f 往回数，攒够 availM 的地方起
    for (let j = tap.f - 1; j >= tap.a; j--) {
      const r = stepRate(tap, j, hi), st = 1 / r;
      if (t + st >= availM) { pos = j + 1 - (availM - t) * r; break; }
      t += st;
    }
    return { pos, cap: hi, dur: downDur(tap, pos, hi) };
  }
  function unitAdvance(d) {
    const U = T.U, C = UNITS[U.c], tap = C.taps[U.k];
    if (U.phase === 'down') {
      let left = d;
      while (left > 1e-9 && U.pos < tap.f - 1e-9) {
        const j = Math.floor(U.pos + 1e-9), e = Math.min(j + 1, tap.f);
        U.rate = stepRate(tap, j, U.cap);
        const v = FPS / 1000 * U.rate, need = (e - U.pos) / v;
        if (need <= left) { left -= need; U.pos = e; } else { U.pos += left * v; left = 0; }
      }
      if (U.pos >= tap.f - 1e-9) {
        land(U.rec, P.now - left);
        U.pos = tap.f;
        if (U.stay && !T.q.length) { U.phase = 'stay'; U.stayAt = P.now; return; } // tapAt stay：停在第一次按到底那帧（f1），不跳 f2、不收（落的途中来了键就照常，马上接）
        if (tap.skipTo) { const from = baseItems(); U.pos = tap.skipTo; fade(from, CONFIG.unitDwellFrames, 'dwell'); } // 跳过又拍的那几下
        if (U.rec.hold?.down) { U.phase = 'hold'; U.holdUntil = P.now + CONFIG.unitHoldMaxMs; } else U.phase = 'up';
        if (T.q.length) { startNextUnit(); return; }
      }
      return;
    }
    if (U.phase === 'stay') { // 停住：等 releaseTap / 片段 / 按键；太久没人管自己收
      if (P.now - U.stayAt >= CONFIG.tapStayMaxMs) leaveStay(U, 'timeout');
      return;
    }
    if (U.phase === 'hold') {
      if (U.rec.hold?.down && P.now < U.holdUntil) return;
      U.phase = 'up';
    }
    let ur = U.wait ? CONFIG.unitUpMaxRate : upRate(U, tap);
    if (ur > 1 && tap.spd) ur = Math.min(ur, Math.max(1, CONFIG.unitSpeedCap / tap.spd[clamp(Math.floor(U.pos) - tap.a, 0, tap.spd.length - 1)])); // 本来就快的帧不再加快
    U.rate = ur;
    U.pos += d * FPS / 1000 * ur;
    if (U.pos >= tap.r) {
      U.pos = tap.r;
      if (T.q.length) { startNextUnit('chain'); return; } // 坐回去了，接着按下一下（两头都接近 K6，淡 2 帧）
      toIdle(CONFIG.unitExitFrames);
    }
  }
  // 收回段倍速：默认原速。unitUpFit 开着时，按最近几个键的间隔估下一个键什么时候来，赶在那之前（留淡化的 2 帧）收完
  function upRate(U, tap) {
    if (!CONFIG.unitUpFit) return 1;
    if (T.gaps.length < 2 || P.now - LK.lastKeyAt > 2000) return 1;
    const gaps = T.gaps.slice().sort((a, b) => a - b);
    const next = LK.lastKeyAt + gaps[gaps.length >> 1], left = (next - P.now) * FPS / 1000 - CONFIG.unitExitFrames;
    const remain = tap.r - U.pos;
    return left > 0.5 ? clamp(remain / left, 1, CONFIG.unitUpMaxRate) : 1;
  }
  function toIdle(frames) {
    const from = baseItems();
    T.mode = 'idle'; T.U = null; T.R = null; P.idlePos = 0;
    fade(from, frames, 'exit');
  }

  // ───────────────────────── 连打（规格 5.3）─────────────────────────
  // 从虚拟帧号 x 起（含），片子里往后的落点（循环段展开）
  function* tapSeq(C, x) {
    for (let lap = Math.max(0, runLap(C, x) - 1); lap < runLap(C, x) + 50; lap++) {
      const list = lap === 0 ? C.list0 : C.loopTaps, off = lap === 0 ? 0 : lap * C.len;
      for (const t of list) { const X = t.f + off; if (X >= x - 1e-9) yield { X, t }; }
    }
  }
  function pickRun() {
    const s = kps();
    let b = 0;
    RUNS.forEach((C, i) => { if (Math.abs(Math.log(C.rate / s)) < Math.abs(Math.log(RUNS[b].rate / s))) b = i; });
    return b;
  }
  // 进连打：挑一条，从这只爪的某一下（轮着用）前面起播，约 110 ms 后落到它
  function startTapOf(C, side, peek) {
    const list = C.loopTaps.filter((t) => t.paw === side);
    if (!list.length) return null;
    const k = T.startRot[side] % list.length;
    if (!peek) T.startRot[side] += 3;
    return list[k];
  }
  function enterRun(rec) {
    const c = pickRun(), C = RUNS[c];
    const kind = T.mode === 'idle' ? 'enter' : (T.mode === 'run' && T.R && T.R.phase === 'settle') ? 'mode' : T.mode === 'unit' ? 'mode' : 'enter';
    const from = baseItems();
    let tap = startTapOf(C, rec.side) || C.loopTaps[0];
    const X = tap.f;
    const avail = Math.max(0, rec.t + CONFIG.runDownMs - P.now) * FPS / 1000;
    let x = X - avail;
    // 别从另一只爪的那一下之前起（不然一进来先看见另一只爪敲）
    let prev = -Infinity;
    for (const t of C.taps) if (t.f < X && t.f > prev) prev = t.f;
    x = Math.max(x, prev + 0.5, 0);
    T.mode = 'run'; T.U = null;
    T.R = { c, x, rate: 1, phase: 'run', pos: 0, exitX: null, exitTo: null, lastAssignedX: X, lastLandAt: P.now, lastKeyAt: P.now, lastLandX: -Infinity, empty: 0 };
    T.rq = [{ rec, X, skipX: null, dl: rec.t + CONFIG.runDownMs }];
    T.runSeq++;
    fade(from, CONFIG.runSwitchFrames, kind);
  }
  function jumpsRecent() { return T.jumpTimes.length + T.rq.filter((e) => e.skipX !== null && !e.skipDone).length; }
  function assignRun(rec) {
    const R = T.R, C = RUNS[R.c];
    const fromX = Math.max(R.lastAssignedX + 0.5, R.x);
    const it = tapSeq(C, fromX);
    const first = it.next().value;
    if (!first) return;
    let pick = first, skipX = null, dl = rec.t + CONFIG.runDownMs;
    if (first.t.paw !== rec.side) {
      let same = null;
      for (let k = 0; k < CONFIG.runSkipLook; k++) { const e = it.next().value; if (!e) break; if (e.t.paw === rec.side) { same = e; break; } }
      const budget = CONFIG.runJumpPerSec * CONFIG.runJumpWindowMs / 1000;
      // ① 加速（≤ runRateMax、最多晚 runThroughMs）就能播过另一只爪那一下、赶到同一只爪的落点：直接播过去（不淡化，另一只爪"空敲"一下）
      const prev = T.rq[T.rq.length - 1], sX = prev ? prev.X : R.x, sT = prev ? Math.max(prev.dl, P.now) : P.now;
      const dl2 = dl + CONFIG.runThroughMs;
      if (same && CONFIG.runPlayThrough && same.X - sX <= CONFIG.runRateMax * Math.max(0, dl2 - sT) * FPS / 1000) { pick = same; dl = dl2; }
      // ② 赶不上：淡 2 帧跳过去（预算内）；③ 预算用完：认错爪
      else if (same && jumpsRecent() < budget) { pick = same; skipX = first.X; }
    }
    R.lastAssignedX = pick.X;
    T.rq.push({ rec, X: pick.X, skipX, dl });
    if (T.rq.length > CONFIG.pendingMax) T.rq.shift();
  }
  function runKey(rec) {
    if (T.mode === 'unit' && T.U && T.U.phase === 'down') { T.q.push(rec); if (T.q.length > CONFIG.pendingMax) T.q.shift(); return; } // 正在落的那一下先落完
    if (T.mode !== 'run' || !T.R || T.R.phase === 'settle') { enterRun(rec); return; }
    if (T.R.phase === 'toExit') { T.R.phase = 'run'; T.R.exitX = null; }
    assignRun(rec);
  }
  function runItemsAtX(C, x) { return clipItems(C.g, runPos(C, x), C.n, C.loopOut); }
  function runAdvance(d) {
    const R = T.R, C = RUNS[R.c];
    if (R.phase === 'settle') {
      R.pos += d * FPS / 1000 * CONFIG.runSettleRate;
      if (R.pos >= C.n - 1) { R.pos = C.n - 1; toIdle(CONFIG.runSwitchFrames); }
      return;
    }
    let head = T.rq[0];
    // 排头这个键要跳过另一只爪的一下：现在还没播到那一下，就淡 2 帧跳过去
    if (head && head.skipX !== null && !head.skipDone) {
      head.skipDone = true;
      if (R.x < head.skipX - 0.25) {
        const from = baseItems();
        const lead = Math.max(0, head.dl - P.now) * FPS / 1000;
        R.x = Math.min(head.X - 0.25, Math.max(head.skipX + 1, head.X - lead));
        fade(from, CONFIG.runSkipFrames, 'skip');
      }
    }
    let rate;
    if (head && R.phase === 'run') {
      const left = head.X - R.x, msLeft = head.dl - P.now;
      const avail = Math.max(msLeft, 0) * FPS / 1000;
      if (left > CONFIG.runRateMax * avail + CONFIG.runCatchSlack) { // 1.8 倍也来不及：淡 2 帧跳近
        const from = baseItems();
        R.x = head.X - Math.max(avail, 0.5);
        fade(from, CONFIG.unitJumpFrames, 'catch');
        rate = 1;
      } else rate = avail > 1e-6 ? clamp(left / avail, CONFIG.runRateMin, CONFIG.runRateMax) : CONFIG.runRateMax;
      R.rate = rate;
    } else if (R.phase === 'run') {
      // 没有在等的键：按打字快慢；快到下一下了就放慢等键
      const base = clamp(kps() / C.rate, CONFIG.runRateMin, CONFIG.runRateMax);
      R.rate += (base - R.rate) * (1 - Math.exp(-d / CONFIG.runIdleRateTauMs));
      const nx = tapSeq(C, R.x + 1e-6).next().value;
      rate = nx && nx.X - R.x < 1.5 ? CONFIG.runRateMin : R.rate;
    } else rate = CONFIG.runSettleRate; // toExit
    const x0 = R.x, v = FPS / 1000 * rate;
    R.x += d * v;
    // 落爪
    while (T.rq.length && R.x >= T.rq[0].X - 1e-9) { const e = T.rq.shift(); land(e.rec, P.now - (R.x - e.X) / v); R.lastLandAt = e.rec.landAt; R.lastLandX = e.X; R.empty = 0; }
    // 数空敲：最后一个键落爪以后、没有在等的键时，片子里播过去的落点
    if (R.phase === 'run') {
      if (T.rq.length) R.empty = 0;
      else for (const it = tapSeq(C, x0 + 1e-6); ;) { const n = it.next().value; if (!n || n.X > R.x) break; if (n.X > R.lastLandX + 1e-6) { R.empty++; T.emptyTaps = (T.emptyTaps || 0) + 1; } }
    }
    // 循环段尾 → 头：整幅淡
    if (runLap(C, R.x) !== runLap(C, x0)) {
      const from = runItemsAtX(C, x0);
      fade(P.fade ? baseItems() : from, CONFIG.runLoopXfade, 'loop');
    }
    const nxt = R.phase === 'run' && !T.rq.length ? tapSeq(C, R.x + 1e-6).next().value : null;
    const emptyStop = nxt && R.empty >= CONFIG.runEmptyMax && nxt.X - R.x < CONFIG.runExitLead;
    if (R.phase === 'run' && !T.rq.length && (emptyStop || P.now - Math.max(R.lastLandAt, R.lastKeyAt) >= CONFIG.runStopMs)) {
      // 停手：往后最近的"可以收手"的帧；要先再敲一下才到的话，就在这里收
      let best = null;
      for (let lap = runLap(C, R.x); lap <= runLap(C, R.x) + 1 && !best; lap++) {
        for (const e of C.exits) {
          const X = e.f < C.loopOut && e.f >= C.loopIn ? e.f + (lap === 0 ? 0 : lap * C.len) : (lap === 0 ? e.f : null);
          if (X !== null && X >= R.x && (!best || X < best.X)) best = { X, to: e.to };
        }
      }
      if (!best) { toIdle(CONFIG.runSwitchFrames); return; }
      if (nxt && best.X > nxt.X - 0.5) best.X = R.x; // 收手点在下一下后面：不再敲，马上收
      R.phase = 'toExit'; R.exitX = best.X; R.exitTo = best.to;
    }
    if (R.phase === 'toExit' && R.x >= R.exitX) {
      const from = baseItems();
      R.phase = 'settle'; R.pos = R.exitTo;
      fade(from, CONFIG.runSwitchFrames, 'settle');
    }
  }

  // ───────────────────────── 推进时间 ─────────────────────────
  function advance(d) {
    P.now += d;
    if (P.now - LK.lastKeyAt > 2000) T.gaps.length = 0;
    while (T.jumpTimes.length && T.jumpTimes[0] <= P.now - CONFIG.runJumpWindowMs) T.jumpTimes.shift();
    while (T.recent.length && T.recent[0] <= P.now - CONFIG.runWindowMs) T.recent.shift();
    if (!T.recent.length && T.streak.n) T.streak = { side: '', n: 0 };
    if (P.fade) { P.fade.t += d; if (P.fade.t >= P.fade.ms) P.fade = null; }
    P.idlePos = (P.idlePos + d * FPS / 1000) % M.clips.idle.count;
    if (P.bounce) { P.bounce.t += d; if (P.bounce.t >= CONFIG.bounceMs) P.bounce = null; }
    const mcut = P.now - CONFIG.reachWindowMs;
    while (LK.moves.length && LK.moves[0].t <= mcut) LK.moves.shift();
    if (T.mode === 'unit' && T.U) unitAdvance(d);
    else if (T.mode === 'run' && T.R) runAdvance(d);
    lookAdvance(d);
    if (LK.armOK) armAdvance(d);
    actTick(d);
    tapTick();
    syncTyping();
  }
  // 头（照 v5）+ 打字优先（5.2）：
  //   待机时鼠标动了（或 TC.setLookTarget 给了点）→ 看；打完 typeToLookMs 没键、鼠标 lookIdleMs 内动过 → 回去看
  //   看的时候：一直动鼠标 → 伸近爪扶；鼠标停 mouseIdleMs → 收爪；鼠标停 lookIdleMs → 头回低头看键盘，再淡回待机
  function lookAdvance(d) {
    if (!HG) return;
    if (T.mode === 'idle' && !A.cur && lookOK() && P.now - LK.lastKeyAt >= CONFIG.typeToLookMs) {
      if (LK.target || mouseRecent(LK.lookAgain ? CONFIG.lookIdleMs : CONFIG.lookWakeMs)) enterLook(false);
      LK.lookAgain = false;
    }
    if (T.mode !== 'look') return;
    if (H.returning && H.returning.reason !== 'off' && LK.follow && (LK.lastMouseAt > H.returning.at || LK.target)) H.returning = null; // 鼠标又动了：接着跟
    headStep(d);
    if (A.cur) return; // 片段在把头带到起点
    if (H.returning) {
      const there = atRest(H);
      if (!armOnMouse() && (there || P.now - H.returning.at >= CONFIG.returnMaxMs)) exitLook();
    } else if (LK.armOK && LK.follow && LK.holdOK && ARM.phase === 'rest' && mouseRecent(CONFIG.mouseIdleMs) && movedPx() > CONFIG.reachDistPx) {
      startReach();
    } else if (ARM.phase === 'track' && P.now - LK.lastMouseAt > CONFIG.mouseIdleMs) {
      retract(false);
    } else if (!LK.target && !armOnMouse() && P.now - Math.max(LK.lastMouseAt, LK.retractAt) > CONFIG.lookIdleMs) {
      beginReturn('idle');
    }
    if (!LK.follow && !H.returning) beginReturn('off');
  }
  function movedPx() { let a = 0; for (const m of LK.moves) a += m.d; return a; }
  function updateVel(dms) {
    const dt = dms / 1000, k = 1 - Math.exp(-dt / CONFIG.armDirTau);
    LK.vel.x += (LK.acc.x / dt - LK.vel.x) * k;
    LK.vel.y += (LK.acc.y / dt - LK.vel.y) * k;
    LK.acc.x = LK.acc.y = 0;
  }
  function step(dt) {
    if (KP && dt > 0) KP.step(dt);
    if (!ready || !(dt > 0)) return;
    const dt0 = dt;
    updateVel(dt);
    const chunk = 1000 / FPS / 2;
    while (dt > 1e-9) { const d = Math.min(dt, chunk); advance(d); dt -= d; }
    prefetch();
    render();
    updateDebug();
    emit('frame', { t: P.now, dt: dt0 });
  }

  // ───────────────────────── 合成 ─────────────────────────
  const perfBuf = [];
  let lastDraw = null;
  // 画面没变就不重画：先算好"要画什么"（哪几张图、各多少权重），和上次画的一样就直接返回。片子每秒 24 张，循环每秒 30 / 60 次
  let direct = false; // 上一帧是直接画在 view 上的（comp 里是旧的，要用先 syncComp）
  function syncComp() { if (direct) { cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.globalAlpha = 1; cctx.globalCompositeOperation = 'copy'; cctx.drawImage(view, 0, 0); cctx.globalCompositeOperation = 'source-over'; } return comp; }
  let drawn = null; // 上次画的清单；画布换大小时置 null = 一定重画
  const sameList = (a, b) => { if (a.length !== b.length) return false; for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false; return true; };
  function render() {
    if (!ready) return;
    const t0 = performance.now();
    const bs = bounceScale();
    let base = null, arm = null, armA = 0, pb = null;
    const sig = [RW, RH, view.width, view.height, catVisible, bs ? bs.sx : 0, bs ? bs.sy : 0];
    if (!catVisible) { pb = plateBitmap(); sig.push(pb); } // 拎起来：只画去猫底图（没有就空着）
    else {
      base = resolveItems(baseItems()); for (const e of base) sig.push(e.ent, e.a);
      if (LK.armOK && ARM.phase !== 'rest' && ARM.alpha > 1e-3 && MASK.arm) { arm = resolveItems(armItems()); armA = ARM.alpha; sig.push('arm', armA); for (const e of arm) sig.push(e.ent, e.a); }
    }
    lastDraw = !catVisible ? { base: [], plate: !!pb } : { base: drawnList(base), layers: arm ? [{ mask: 'arm', alpha: +armA.toFixed(3), items: drawnList(arm) }] : [] };
    if (drawn && sameList(drawn, sig)) return;
    drawn = sig;
    const scene = (c) => { // 把这一帧画进 c（RW × RH）
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'low';
      c.clearRect(0, 0, RW, RH);
      if (!catVisible) { if (pb) { const d = groupDest(PLATE.pt || 0); c.drawImage(pb, d[0], d[1], d[2], d[3]); } }
      else { drawItems(c, base); if (arm) composeLayer(c, 'arm', arm, armA); }
    };
    direct = !bs && RW === view.width && RH === view.height; // 一样大、没在回弹：直接画到看得见的画布上，省一次整幅拷贝
    if (direct) scene(vctx);
    else {
      scene(cctx);
      vctx.setTransform(1, 0, 0, 1, 0, 0);
      vctx.clearRect(0, 0, view.width, view.height);
      vctx.imageSmoothingEnabled = true; vctx.imageSmoothingQuality = 'high';
      if (bs) vctx.setTransform(bs.sx, 0, 0, bs.sy, view.width / 2 * (1 - bs.sx), view.height * (1 - bs.sy));
      vctx.drawImage(comp, 0, 0, view.width, view.height);
      vctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    perfBuf.push(performance.now() - t0);
    if (perfBuf.length > 4000) perfBuf.splice(0, 2000);
  }
  // [[组, 帧号, 权重], ...] → 真要画的 [{ ent(仓库里那张), g, i, a(画的透明度) }, ...]；没解好的换成最近的、同一张的并在一起
  function resolveItems(items) {
    const m = new Map();
    let miss = false;
    for (const [g, i, w] of items) {
      const r = resolveFrame(g, i);
      if (r.miss) miss = true;
      if (r.ent) { const e = m.get(r.ent); if (e) e.w += w; else m.set(r.ent, { ent: r.ent, g, i: r.i, w }); }
    }
    if (miss) misses++;
    const list = [...m.values()], sum = list.reduce((s, e) => s + e.w, 0) || 1;
    for (const e of list) e.a = list.length === 1 ? 1 : e.w / sum;
    return list;
  }
  const drawnList = (list) => list.map((e) => [e.g, e.i, +e.a.toFixed(4)]);
  function drawItems(c, list) {
    list.forEach((e, k) => {
      const E = e.ent, d = E.placed ? [0, 0, RW, RH] : destOf(e.g), kx = d[2] / E.tw, ky = d[3] / E.th; // 裁过的帧：按它在整幅里的位置摆回去
      c.globalAlpha = e.a;
      c.globalCompositeOperation = k ? 'lighter' : 'source-over';
      if (E.whole) c.drawImage(E.bmp, d[0], d[1], d[2], d[3]);
      else c.drawImage(E.bmp, d[0] + E.ox * kx, d[1] + E.oy * ky, E.bmp.width * kx, E.bmp.height * ky);
    });
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }

  // 扶鼠标贴层（照 v5）：c = c × (1 − 遮罩 × a) + 贴层 × 遮罩 × a；只在遮罩外接框里做
  function destOf(g) {
    const G = GEO[g];
    if (!G) return groupDest(0);
    const pt = G.pt || 0;
    if (!G.crop) return groupDest(pt);
    const c = G.crop, ky = (FH + pt) / G.h * RH / FHT();
    return [c.x * RW / G.w, (PADT - pt) * RH / FHT() + c.y * ky, c.w * RW / G.w, c.h * ky];
  }
  function maskRect(mk) { const m = MASK[mk], b = m.box, pt = m.pt || 0, ky = (FH + pt) / m.h * RH / FHT(); return { x: b.x * RW / m.w, y: (PADT - pt) * RH / FHT() + b.y * ky, w: b.w * RW / m.w, h: b.h * ky }; }
  function layerCanvas(mk) {
    let L = LAYER[mk];
    if (!L) {
      const r = maskRect(mk), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil(r.w)); cv.height = Math.max(1, Math.ceil(r.h));
      L = LAYER[mk] = { cv, cx: cv.getContext('2d'), r };
    }
    return L;
  }
  // 遮罩按画布的像素摆好、存成一张（换大小时跟着 LAYER 一起清）
  function maskPlaced(mk) {
    let L = LAYER['#' + mk];
    if (!L) {
      const r = maskRect(mk), x0 = Math.floor(r.x), y0 = Math.floor(r.y), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil(r.x + r.w) - x0); cv.height = Math.max(1, Math.ceil(r.y + r.h) - y0);
      cv.getContext('2d').drawImage(MASK[mk].canvas, r.x - x0, r.y - y0, r.w, r.h);
      L = LAYER['#' + mk] = { cv, x: x0, y: y0 };
    }
    return L;
  }
  function composeLayer(c, mk, items, a) {
    if (!items.length) return;
    if (items.every((e) => e.ent.masked)) { // 爪的图已经抠过遮罩：底按遮罩挖掉，爪直接加上去。和下面的老画法是同一个式子，少来回抠三次
      const L = maskPlaced(mk);
      c.globalCompositeOperation = 'destination-out'; c.globalAlpha = a; c.drawImage(L.cv, L.x, L.y);
      c.globalCompositeOperation = 'lighter';
      for (const e of items) { const E = e.ent, kx = RW / E.tw, ky = RH / E.th; c.globalAlpha = a * e.a; c.drawImage(E.bmp, E.ox * kx, E.oy * ky, E.bmp.width * kx, E.bmp.height * ky); }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      return;
    }
    const Lc = layerCanvas(mk), r = Lc.r, x = Lc.cx, m = MASK[mk].canvas;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    x.clearRect(0, 0, Lc.cv.width, Lc.cv.height);
    x.setTransform(1, 0, 0, 1, -r.x, -r.y);
    drawItems(x, items);
    x.globalCompositeOperation = 'destination-in'; x.globalAlpha = 1;
    x.drawImage(m, r.x, r.y, r.w, r.h);
    x.globalCompositeOperation = 'source-over';
    x.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'destination-out'; c.globalAlpha = a;
    c.drawImage(m, r.x, r.y, r.w, r.h);
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = a;
    c.drawImage(Lc.cv, r.x, r.y);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }
  // 去猫底图：按当前画布大小解一张
  function plateBitmap() {
    if (!PLATE) return null;
    const sc = RW + 'x' + RH;
    if (PLATE.bmp && PLATE.sc === sc) return PLATE.bmp;
    if (!PLATE.pending) {
      PLATE.pending = createImageBitmap(PLATE.blob, { resizeWidth: RW, resizeHeight: Math.max(1, Math.round(groupDest(PLATE.pt || 0)[3])), resizeQuality: CONFIG.resizeQuality }).then((b) => { if (PLATE.bmp) PLATE.bmp.close(); PLATE.bmp = b; PLATE.sc = sc; PLATE.pending = null; drawn = null; render(); }, () => { PLATE.pending = null; });
    }
    return PLATE.bmp || null;
  }

  let DOT = null;
  function alphaAt(pt) {
    if (!ready || !catVisible || !pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
    const X = Math.floor(pt.x * RW), Y = Math.floor((pt.y * FH + PADT) / FHT() * RH);
    if (X < 0 || Y < 0 || X >= RW || Y >= RH) return 0;
    // 读一个像素：先搬到一张 1 × 1 的小画布再读（直接在大画布上读，浏览器会把大画布从显卡挪到内存）
    if (!DOT) { const c = document.createElement('canvas'); c.width = c.height = 1; DOT = c.getContext('2d', { willReadFrequently: true }); DOT.globalCompositeOperation = 'copy'; DOT.imageSmoothingEnabled = false; }
    DOT.drawImage(direct ? view : comp, X, Y, 1, 1, 0, 0, 1, 1);
    return DOT.getImageData(0, 0, 1, 1).data[3] / 255;
  }
  // 落地回弹：阻尼振动，开始时压扁（竖着缩 bounceAmp、横着胖一半），从画布下边中点缩放
  function bounceScale() {
    const b = P.bounce;
    if (!b) return null;
    const t = b.t, k = CONFIG.bounceAmp * Math.exp(-t / (CONFIG.bounceMs / 3)) * Math.cos(2 * Math.PI * t / CONFIG.bouncePeriodMs);
    return { sy: 1 - k, sx: 1 + k / 2 };
  }

  // ───────────────────────── 帧仓库（照 v5，按字节收；三个池子：idle = 待机整圈，底 = 别的整幅帧，arm = 扶鼠标贴层）─────────────────────────
  const ARM_GROUPS = new Set(['arm', 'reach', 'back']);
  const fkey = (g, i) => g + ':' + i;
  const groupOf = (k) => k.slice(0, k.indexOf(':'));
  function makeStore(blobs) {
    return { blobs, map: new Map(), pending: new Map(), queue: new Map(), ord: 0, pins: new Set(), bad: new Set(), tick: 0, dead: false,
      sc: RW + 'x' + RH, bytes: 0, gb: new Map(), useAt: new Map(), peak: 0, decodes: 0, dropped: 0, evicted: 0, missBy: {}, lat: [] };
  }
  function dropEntry(s, k) { const e = s.map.get(k); if (!e) return; s.bytes -= e.bytes; s.gb.set(e.g, s.gb.get(e.g) - e.bytes); e.bmp.close(); s.map.delete(k); }
  function disposeStore(s) { if (!s) return; s.dead = true; for (const k of [...s.map.keys()]) dropEntry(s, k); s.pending.clear(); s.queue.clear(); }
  function decodePlan(g) {
    const G = GEO[g] || { w: FW, h: FH, crop: null, pt: 0 }, c = G.crop, pt = G.pt || 0;
    const sw = c ? c.w : G.w, sh = c ? c.h : G.h;
    const tw = Math.max(1, Math.round(sw * RW / G.w)), th = Math.max(1, Math.round(sh * (FH + pt) / G.h * RH / FHT()));
    return { crop: c ? [c.x, c.y, c.w, c.h] : null, sw, sh, tw, th, d: ARM_GROUPS.has(g) && !(CONFIG.placeFrames && MASK.arm) ? null : destOf(g), mask: ARM_GROUPS.has(g) && CONFIG.placeFrames && MASK.arm ? 'arm' : null, RW, RH, /* d：摆到画布上的位置；mask：扶鼠标贴层，摆好以后顺手按遮罩抠好 */ scale: Math.abs(tw - sw) > 0.5 || Math.abs(th - sh) > 0.5 };
  }
  // 缩到要的大小、裁掉四周全透明的边。裁的框一组帧共用一个（源图像素，只会变大）：每张图第一次解时核对框外面真的全透明，不是就把框撑大
  const SCALER = { c: null, x: null, p: null, px: null, b: null, bx: null };
  const BOX = new Map(); // 组 → { x0, y0, x1, y1, ok: Set(核对过的帧号) }
  function probeCtx(w, h) {
    if (!SCALER.p) { SCALER.p = new OffscreenCanvas(w, h); SCALER.px = SCALER.p.getContext('2d', { willReadFrequently: true }); }
    if (SCALER.p.width !== w || SCALER.p.height !== h) { SCALER.p.width = w; SCALER.p.height = h; }
    return SCALER.px;
  }
  const emptyAt = (x, r) => { if (r[2] <= 0 || r[3] <= 0) return true; const a = new Uint32Array(x.getImageData(r[0], r[1], r[2], r[3]).data.buffer); for (let k = 0; k < a.length; k++) if (a[k] >>> 24) return false; return true; };
  function boxOf(g, i, bmp) {
    let B = BOX.get(g);
    if (B && B.ok.has(i)) return B;
    const w = bmp.width, h = bmp.height, x = probeCtx(w, h);
    x.globalCompositeOperation = 'copy'; x.drawImage(bmp, 0, 0);
    if (B && emptyAt(x, [0, 0, w, B.y0]) && emptyAt(x, [0, B.y1, w, h - B.y1]) && emptyAt(x, [0, B.y0, B.x0, B.y1 - B.y0]) && emptyAt(x, [B.x1, B.y0, w - B.x1, B.y1 - B.y0])) { B.ok.add(i); return B; }
    const a = new Uint32Array(x.getImageData(0, 0, w, h).data.buffer);
    let x0 = w, x1 = -1, y0 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const o = y * w; let l = 0; while (l < w && !(a[o + l] >>> 24)) l++;
      if (l === w) continue;
      let r = w - 1; while (!(a[o + r] >>> 24)) r--;
      if (y0 < 0) y0 = y; y1 = y; if (l < x0) x0 = l; if (r > x1) x1 = r;
    }
    if (y0 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; } // 整张全透明
    const G = 6, n = { x0: Math.max(0, x0 - G), y0: Math.max(0, y0 - G), x1: Math.min(w, x1 + 1 + G), y1: Math.min(h, y1 + 1 + G) };
    if (!B) { B = Object.assign(n, { ok: new Set() }); BOX.set(g, B); }
    else { B.x0 = Math.min(B.x0, n.x0); B.y0 = Math.min(B.y0, n.y0); B.x1 = Math.max(B.x1, n.x1); B.y1 = Math.max(B.y1, n.y1); }
    B.ok.add(i);
    return B;
  }
  // → { bmp, ox, oy, tw, th, whole }：整幅是 tw × th，bmp 是其中从 (ox, oy) 起的一块
  function finishFrame(bmp, plan, g, i) {
    const whole = (b) => ({ bmp: b, ox: 0, oy: 0, tw: b.width, th: b.height, whole: true });
    if (typeof OffscreenCanvas === 'undefined') return plan.scale ? createImageBitmap(bmp, { resizeWidth: plan.tw, resizeHeight: plan.th, resizeQuality: CONFIG.resizeQuality }).then((o) => { bmp.close(); return whole(o); }) : whole(bmp);
    const tw = plan.scale ? plan.tw : bmp.width, th = plan.scale ? plan.th : bmp.height;
    let ox = 0, oy = 0, cw = tw, ch = th;
    if (CONFIG.cropFrames) {
      const B = boxOf(g, i, bmp), kx = tw / bmp.width, ky = th / bmp.height, p = CONFIG.cropPad;
      ox = Math.max(0, Math.floor(B.x0 * kx) - p); oy = Math.max(0, Math.floor(B.y0 * ky) - p);
      cw = Math.min(tw, Math.ceil(B.x1 * kx) + p) - ox; ch = Math.min(th, Math.ceil(B.y1 * ky) + p) - oy;
    }
    if (!plan.scale && cw === tw && ch === th && !plan.mask) return whole(bmp);
    if (!SCALER.c) { SCALER.c = new OffscreenCanvas(cw, ch); SCALER.x = SCALER.c.getContext('2d'); }
    if (SCALER.c.width !== cw || SCALER.c.height !== ch) { SCALER.c.width = cw; SCALER.c.height = ch; }
    const x = SCALER.x;
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = CONFIG.resizeQuality;
    x.clearRect(0, 0, cw, ch); x.drawImage(bmp, -ox, -oy, tw, th);
    bmp.close();
    // 摆到画布上会落在半个像素上（桌宠、小档）：现在就按画布的位置摆好再记，以后画的时候一比一拷，不用每次重新插值。画出来一样
    const d = plan.d, kx = d ? d[2] / tw : 1, ky = d ? d[3] / th : 1, on = (v) => Math.abs(v - Math.round(v)) < 1e-6;
    if (CONFIG.placeFrames && d && (plan.mask || !(on(d[0]) && on(d[1]) && Math.abs(kx - 1) < 1e-6 && Math.abs(ky - 1) < 1e-6))) {
      const X = d[0] + ox * kx, Y = d[1] + oy * ky, x0 = Math.max(0, Math.floor(X)), y0 = Math.max(0, Math.floor(Y)), x1 = Math.min(plan.RW, Math.ceil(X + cw * kx)), y1 = Math.min(plan.RH, Math.ceil(Y + ch * ky));
      if (!SCALER.b) { SCALER.b = new OffscreenCanvas(x1 - x0, y1 - y0); SCALER.bx = SCALER.b.getContext('2d'); }
      if (SCALER.b.width !== x1 - x0 || SCALER.b.height !== y1 - y0) { SCALER.b.width = x1 - x0; SCALER.b.height = y1 - y0; }
      const bx = SCALER.bx;
      bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'low';
      bx.globalCompositeOperation = 'source-over'; bx.clearRect(0, 0, x1 - x0, y1 - y0); bx.drawImage(SCALER.c, X - x0, Y - y0, cw * kx, ch * ky);
      if (plan.mask && MASK[plan.mask]) { const r = maskRect(plan.mask); bx.globalCompositeOperation = 'destination-in'; bx.drawImage(MASK[plan.mask].canvas, r.x - x0, r.y - y0, r.w, r.h); bx.globalCompositeOperation = 'source-over'; }
      return { bmp: SCALER.b.transferToImageBitmap(), ox: x0, oy: y0, tw: plan.RW, th: plan.RH, placed: true, masked: !!plan.mask };
    }
    return { bmp: SCALER.c.transferToImageBitmap(), ox, oy, tw, th, whole: cw === tw && ch === th };
  }
  // 一帧的压缩原文件：平时是 Blob；本机文件时是 { url, blob }，用到再读
  const RAW = { map: new Map(), bytes: 0, reads: 0 }; // 网址 → Blob，按用过的先后排
  function blobOf(b) {
    if (b instanceof Blob || b.pk) return Promise.resolve(b);
    if (b.blob) return Promise.resolve(b.blob);
    const hit = RAW.map.get(b.url);
    if (hit) { RAW.map.delete(b.url); RAW.map.set(b.url, hit); return Promise.resolve(hit); }
    return fetch(b.url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then((v) => {
      RAW.reads++;
      if (!RAW.map.has(b.url) && !DISPOSED) { RAW.map.set(b.url, v); RAW.bytes += v.size; }
      for (const [u, o] of RAW.map) { if (RAW.bytes <= CONFIG.blobCacheMB * MB) break; RAW.map.delete(u); RAW.bytes -= o.size; }
      return v;
    });
  }
  const frameBitmap = (src, ...a) => (window.TCPacks ? window.TCPacks.bitmap(src, ...a) : createImageBitmap(src, ...a));
  function decodeBlob(b, plan, g, i) { return blobOf(b).then((blob) => (plan.crop ? frameBitmap(blob, ...plan.crop) : frameBitmap(blob))).then((bmp) => finishFrame(bmp, plan, g, i)); }
  function ensure(s, g, i, urgent) {
    const arr = s.blobs[g];
    if (!arr || i < 0 || i >= arr.length || !arr[i]) return null;
    const k = fkey(g, i), e = s.map.get(k);
    if (e) { e.used = s.tick; if (e.sc !== s.sc && !s.pending.has(k)) request(s, g, i, k, urgent); return e; }
    if (s.pending.has(k) || s.bad.has(k)) { if (urgent && window.TCPacks) window.TCPacks.rush(arr[i]); return null; }
    request(s, g, i, k, urgent);
    return null;
  }
  function request(s, g, i, k, urgent) {
    const q = s.queue.get(k), ord = urgent ? -1e6 + s.ord++ : s.ord++;
    if (urgent && window.TCPacks) window.TCPacks.rush(s.blobs[g] && s.blobs[g][i]);
    if (!q || q.tick < s.tick || ord < q.ord) s.queue.set(k, { g, i, tick: s.tick, ord });
    pump(s);
  }
  function pump(s) {
    while (s.pending.size < CONFIG.decodeInflight && s.queue.size) {
      let bk = null, bq = null;
      for (const [k, q] of s.queue) {
        if (q.tick < s.tick - 2 && !s.pins.has(k)) { s.queue.delete(k); s.dropped++; continue; }
        if (!bq || q.tick > bq.tick || (q.tick === bq.tick && q.ord < bq.ord)) { bk = k; bq = q; }
      }
      if (!bq) break;
      s.queue.delete(bk);
      decode(s, bq.g, bq.i, bk);
    }
  }
  function decode(s, g, i, k) {
    const sc = s.sc, t0 = performance.now();
    const p = decodeBlob(s.blobs[g][i], decodePlan(g), g, i).then((fr) => {
      s.pending.delete(k);
      s.lat.push(performance.now() - t0); if (s.lat.length > 400) s.lat.splice(0, 200);
      if (s.dead) { fr.bmp.close(); return; }
      const old = s.map.get(k);
      if (old) dropEntry(s, k);
      const bytes = fr.bmp.width * fr.bmp.height * 4;
      s.map.set(k, Object.assign(fr, { g, i, used: old ? old.used : s.tick, sc, bytes }));
      s.bytes += bytes; s.gb.set(g, (s.gb.get(g) || 0) + bytes); s.decodes++;
      if (s.bytes > s.peak) s.peak = s.bytes;
      evictExtra(s);
      pump(s);
    }, () => { s.pending.delete(k); s.bad.add(k); pump(s); });
    s.pending.set(k, p);
  }
  const poolK = () => Math.pow(clamp(RW * RH / (CONFIG.poolRefW * CONFIG.poolRefH), 0.05, 1), CONFIG.poolPow);
  const poolOf = (g) => (g === 'idle' ? 'idle' : ARM_GROUPS.has(g) ? 'arm' : 'base');
  const idleCap = () => (navigator.deviceMemory && navigator.deviceMemory <= 4 ? CONFIG.idleMaxMBLow : CONFIG.idleMaxMB) * MB;
  // 池子上限（字节）。扶鼠标那个至少装得下"整圈 + reach / back 里较长的那段"（照 v5）
  function poolBudget(pool) {
    pool = pool || 'base';
    if (pool === 'idle') return idleCap();
    const b = CONFIG.budgetMB[pool] * MB * poolK();
    if (pool === 'base') { const pl = decodePlan('idle'); return Math.max(b, Math.min(CONFIG.budgetMB.base * MB, CONFIG.baseFrames * pl.tw * pl.th * 4 * 0.68)); } // 0.68：裁过边大约剩这么多
    if (pool !== 'arm' || !LK.armOK) return b;
    const fb = (g) => { const pl = decodePlan(g); return pl.tw * pl.th * 4; };
    const need = (LK.ring ? LK.ring.n * fb('arm') : 0) + Math.max(LK.reachN * fb('reach'), LK.backN * fb('back'));
    return Math.max(b, need * CONFIG.armBudgetPad);
  }
  function evictExtra(s) { trimIdle(s); trimPool(s, poolBudget('base'), 'base'); if (LK.armOK) trimPool(s, poolBudget('arm'), 'arm'); }
  function poolBytes(s, pool) { let n = 0; for (const [g, b] of s.gb) if (poolOf(g) === pool) n += b; return n; }
  function trimPool(s, cap, pool, group) {
    if ((group ? s.gb.get(group) || 0 : poolBytes(s, pool)) <= cap) return; // 连常驻的算上都没超：不用细数
    const list = [];
    let sum = 0;
    for (const [k, e] of s.map) if (!s.pins.has(k) && poolOf(e.g) === pool && (!group || e.g === group)) { list.push([e.used, k, e.bytes]); sum += e.bytes; }
    if (sum <= cap) return;
    list.sort((a, b) => a[0] - b[0]);
    for (const [, k, b] of list) { if (sum <= cap) break; dropEntry(s, k); sum -= b; s.evicted++; }
  }
  // 待机池超了：先丢换过大小的旧图，再丢"离下次播到最久"的（= 刚播过的）。这样记得住的那部分每圈都省，而不是一张都省不到
  function trimIdle(s) {
    let sum = s.gb.get('idle') || 0;
    const cap = idleCap();
    if (sum <= cap || !M) return;
    const n = M.clips.idle.count, c = Math.floor(P.idlePos) % n, list = [];
    for (const [k, e] of s.map) if (e.g === 'idle' && !s.pins.has(k)) { const d = (e.i - c + n) % n; list.push([e.sc !== s.sc ? 1e9 + d : d === n - 1 || T.mode !== 'idle' && d === 0 ? -1 : d, k, e.bytes]); }
    list.sort((a, b) => b[0] - a[0]);
    for (const [d, k, b] of list) { if (sum <= cap || d <= CONFIG.idleAhead) break; dropEntry(s, k); sum -= b; s.evicted++; }
  }
  // 要画的帧没解好：画同一组里帧号最近的已解帧，misses +1
  function resolveFrame(g, i) {
    const s = store, e = ensure(s, g, i, true);
    if (e) return { ent: e, i, miss: false };
    s.missBy[g] = (s.missBy[g] || 0) + 1;
    let best = null, bd = Infinity, bi = -1;
    const pose = g === 'look' && HG ? HG.pose : null, p0 = pose && pose.get(i); // 头那套按姿势最近（照 v5）
    for (const f of s.map.values()) {
      if (f.g !== g) continue;
      const j = f.i;
      let dd = Math.abs(j - i);
      if (p0) { const q = pose.get(j); dd = q ? Math.hypot(q.x - p0.x, q.y - p0.y) : 1e6 + dd; }
      if (dd < bd) { bd = dd; best = f; bi = j; }
    }
    if (best) best.used = s.tick;
    return { ent: best, i: bi, miss: true };
  }
  function settled(s) {
    return (async () => {
      for (;;) {
        pump(s);
        if (!s.pending.size) { if (!s.queue.size) break; s.tick++; continue; }
        await Promise.all([...s.pending.values()]);
      }
    })();
  }
  // 常驻：待机开头、每一下的 a（一按键就要画）；连打不常驻（打单下那几个键的时候预解，见 prefetch 的 warm）
  function computePins(s) {
    const pins = s.pins;
    pins.clear();
    for (let i = 0; i <= 2; i++) pins.add(fkey('idle', i));
    for (const C of UNITS) for (const t of C.taps) { if (CONFIG.pinUnitA) pins.add(fkey(C.g, t.a)); if (CONFIG.pinUnitF) pins.add(fkey(C.g, t.f)); }
    if (HG && HG.restNeutral) { for (const sp of HG.spokes) for (let j = 0; j <= CONFIG.pinSpan && j < sp.files.length; j++) pins.add(fkey('look', sp.files[j])); pins.add(fkey('look', HG.neutral)); } // 歇着 = 看镜头：钉每条辐条开头那几帧
    else if (HG) { for (let j = -CONFIG.pinSpan; j <= CONFIG.pinSpan; j++) pins.add(fkey('look', HG.files[(HG.kbK + j + HG.n) % HG.n])); pins.add(fkey('look', HG.neutral)); }
    const R = LK.ring;
    if (R) for (let j = -CONFIG.pinSpan; j <= CONFIG.pinSpan; j++) pins.add(fkey('arm', R.files[(((R.restK + j) % R.n) + R.n) % R.n]));
    for (let i = 0; i < 3; i++) { if (i < LK.reachN) pins.add(fkey('reach', i)); if (i < LK.backN) pins.add(fkey('back', i)); }
    for (const C of Object.values(ACTS)) pins.add(fkey(C.g, 0));
    for (const k of [...pins]) { const g = groupOf(k), i = +k.slice(k.indexOf(':') + 1); if (!s.blobs[g] || !s.blobs[g][i]) pins.delete(k); }
  }
  function repin(s) { computePins(s); for (const k of s.pins) ensure(s, groupOf(k), +k.slice(k.indexOf(':') + 1)); }
  function prefetch() {
    const s = store;
    if (!s || !ready) return;
    s.tick++;
    // 待机很久没事：底池收小（打字、头、片段那些帧放掉，下次用到再解；以前待机时它们也会被待机的帧挤光）
    if (T.mode !== 'idle' || A.cur || P.fade) { s.restAt = P.now; s.rested = false; }
    else if (!s.rested && P.now - (s.restAt || 0) > CONFIG.restAfterMs && P.now - LK.lastKeyAt > CONFIG.restAfterMs) { s.rested = true; for (const g of [...s.gb.keys()]) if (g !== 'look' && poolOf(g) === 'base') trimPool(s, 0, 'base', g); } // 头那些另按 keepMouse 清；歇一次只清一次
    const want = (g, a, b) => { for (let i = Math.max(0, a); i <= b; i++) ensure(s, g, i); };
    if (T.mode === 'idle') warmTick(s);
    prefetchS2(s, want);
    if (T.mode === 'idle' || P.fade) { const n = M.clips.idle.count, c = Math.floor(P.idlePos); for (let k = 0; k <= CONFIG.idleAhead; k++) ensure(s, 'idle', (c + k) % n); }
    if (T.mode === 'unit' && T.U) {
      const C = UNITS[T.U.c], t = C.taps[T.U.k], c = Math.floor(T.U.pos);
      want(C.g, c, Math.min(t.r, c + CONFIG.clipAhead));
      if (T.U.phase === 'stay') { // 停住：收回那段（有多拍的从 f2 起）和起点是这一下的片段开头先解好
        if (t.skipTo) want(C.g, t.skipTo, Math.min(t.r, t.skipTo + CONFIG.clipAhead));
        for (const A2 of Object.values(ACTS)) if (A2.tapRef && A2.tapRef.c === T.U.c && A2.tapRef.k === T.U.k) want(A2.g, 0, 6);
      }
    }
    if (T.stayU) { const C = UNITS[T.stayU.c], t = C.taps[T.stayU.k], s0 = t.skipTo || t.f; want(C.g, s0, Math.min(t.r, s0 + 8)); } // 片段借着那一下：回来要收爪的那几帧
    if (T.mode === 'run' && T.R) {
      const R = T.R, C = RUNS[R.c];
      if (R.phase === 'settle') want(C.g, Math.floor(R.pos), Math.min(C.n - 1, Math.floor(R.pos) + CONFIG.clipAhead));
      else {
        const N = Math.ceil(CONFIG.clipAhead * Math.max(1, R.rate));
        for (let k = 0; k <= N; k++) ensure(s, C.g, Math.floor(runPos(C, Math.floor(R.x) + k)));
        for (const e of T.rq) for (let k = -3; k <= 1; k++) ensure(s, C.g, Math.floor(runPos(C, Math.max(0, e.X + k)))); // 跳过去 / 追上去的地方
        const to = C.exits.length ? C.exits[0].to : null; // 收手段开头
        if (to !== null) want(C.g, to, Math.min(C.n - 1, to + 6));
      }
    } else if (CONFIG.run && RUNS.length && T.recent.length >= CONFIG.warmKeys && T.recent.length > T.streak.n) {
      // 快进连打了：预解要进的那条的起点（两只爪各一处）
      const C = RUNS[pickRun()];
      for (const sd of ['L', 'R']) { const t = startTapOf(C, sd, true); if (t) want(C.g, t.f - 3, t.f + 4); }
    }
  }

  // 头沿要走的路往前；扶鼠标照 v5；片段往后；不在用的清到小数目
  // 待机闲着：每隔一会儿解一张。先扶鼠标那只爪（伸、转、收），再头朝鼠标那边的一片。都解好了就不再做；池子快满了也不做
  const keepMouse = () => (RW * RH * 4 / 1024 <= CONFIG.keepMouseMaxKB ? CONFIG.keepMouseMs : CONFIG.keepMouseBigMs);
  function warmList() {
    const R = LK.ring, out = [];
    if (R) { for (let i = 0; i < LK.reachN; i++) out.push(['reach', i]); for (const f of R.files) out.push(['arm', f]); for (let i = 0; i < LK.backN; i++) out.push(['back', i]); }
    if (HG) { const t = headTarget(), c = t && Number.isFinite(t.th) ? t.th : 150, k = [];
      for (let j = 0; j < HG.n; j++) { const d = Math.abs(sdiff(HG.ang[j], c)); if (d <= CONFIG.warmLookDeg) k.push([d, HG.files[j]]); }
      k.sort((a, b) => a[0] - b[0]); const fb = decodePlan('look'), room = Math.floor(poolBudget('base') * 0.6 / (fb.tw * fb.th * 4 * 0.68));
      for (const [, f] of k.slice(0, Math.max(0, room))) out.push(['look', f]); }
    return out;
  }
  function warmTick(s) {
    if (!CONFIG.warm || !LOCAL || keepMouse() !== CONFIG.keepMouseMs || !LK.follow || s.warmDone || P.now - (s.restAt || 0) < CONFIG.warmAfterMs || s.pending.size || s.queue.size) return;
    if (P.now - (s.warmAt || -1e9) < CONFIG.warmEveryMs && P.now >= (s.warmAt || 0)) return;
    if ((s.gb.get('idle') || 0) && [...s.map.values()].filter((e) => e.g === 'idle').length < M.clips.idle.count && s.gb.get('idle') < idleCap() * 0.95) return; // 待机那圈先记完
    s.warmAt = P.now;
    for (const [g, i] of warmList()) if (!s.map.has(fkey(g, i)) && s.blobs[g] && s.blobs[g][i] && !s.bad.has(fkey(g, i))) { ensure(s, g, i); s.useAt.set(g === 'look' ? 'look' : 'arm', P.now); return; }
    s.warmDone = true;
  }
  function prefetchS2(s, want) {
    const use = (k) => { s.useAt.set(k, P.now); }, stale = (k) => { const t = s.useAt.get(k); return t === undefined || P.now - t > (k === 'look' || k === 'arm' ? keepMouse() : CONFIG.keepMs) || P.now < t; };
    if (T.mode === 'look') use('look');
    if (A.cur) use(A.cur.C.g);
    if (LK.armOK && armOnMouse()) use('arm');
    if (HG) {
      if (T.mode === 'look') for (const f of headPathFiles()) ensure(s, 'look', f);
      else if (stale('look')) trimPool(s, CONFIG.trimLookMB * MB * poolK(), 'base', 'look');
    }
    if (A.cur && A.cur.phase === 'play') { const C = A.cur.C, c = Math.floor(A.cur.pos); want(C.g, c, Math.min(A.cur.to, c + CONFIG.clipAhead)); if (A.cur.looping) want(C.g, C.loopIn, C.loopIn + 4); }
    else if (A.cur) want(A.cur.C.g, A.cur.from, A.cur.from + CONFIG.clipAhead);
    for (const C of Object.values(ACTS)) if ((!A.cur || A.cur.C !== C) && stale(C.g)) trimPool(s, CONFIG.trimLookMB * MB * poolK(), 'base', C.g);
    if (!LK.armOK) return;
    const ph = ARM.phase;
    if (!armOnMouse()) {
      if (LK.reachN && LK.follow && LK.holdOK && T.mode === 'look' && movedPx() > CONFIG.reachPreloadPx) for (let i = 0; i < Math.min(LK.reachN, CONFIG.reachPreload); i++) ensure(s, 'reach', i);
      if (stale('arm')) trimPool(s, CONFIG.trimArmMB * MB, 'arm');
      return;
    }
    if (ph === 'reach') { const a = Math.floor(ARM.pos); for (let i = a; i <= Math.min(LK.reachN - 1, a + 16); i++) ensure(s, 'reach', i); }
    if (LK.ring && (ph === 'reach' || ph === 'track' || ph === 'park')) for (const i of ringWanted()) ensure(s, 'arm', i);
    if ((ph === 'track' || ph === 'park') && LK.backN) {
      for (let i = 0; i < Math.min(LK.backN, CONFIG.backPreload); i++) ensure(s, 'back', i);
      for (let i = CONFIG.backPreload; i < LK.backN; i += 3) ensure(s, 'back', i);
    }
    if (ph === 'back') { const a = Math.floor(ARM.pos); for (let i = a; i <= Math.min(LK.backN - 1, a + 16); i++) ensure(s, 'back', i); }
  }

  // ───────────────────────── 载入 ─────────────────────────
  let loadingMessage;
  function setLoading(key, values) {
    loadingMessage = key && { key, values };
    const el = $('loading');
    if (el) { el.textContent = key ? I18n.t(key, values) : ''; el.hidden = !key; }
  }
  const pad4 = (n) => String(n).padStart(4, '0');
  async function fetchManifest(dir, name) {
    const base = new URL(dir.replace(/\/?$/, '/'), location.href);
    try {
      const r = await fetch(new URL(name, base), { cache: 'no-cache' });
      if (!r.ok) return null;
      const m = await r.json();
      if (!m || !(m.version >= 6) || !m.clips || !m.clips.idle || !m.typing || !(m.fps > 0)) return null;
      if (window.TCPacks) window.TCPacks.register(new URL(name, base).href, m.packs);
      return { m, base: base.href };
    } catch (e) { return null; }
  }
  const BLOBS = new Map();
  function fetchBlob(url) {
    let p = BLOBS.get(url);
    if (!p) {
      p = fetch(url).then(async (r) => {
        if (!r.ok) throw new Error(`取不到 ${url}（${r.status}）`);
        const b = await r.blob();
        if (b.type && !b.type.startsWith('image/')) throw new Error(`${url} 不是图片（${b.type}）`);
        return b;
      });
      p.catch(() => BLOBS.delete(url));
      BLOBS.set(url, p);
    }
    return p;
  }
  async function fetchGroups(base, jobs, onProgress, keep) {
    const out = {}, list = [];
    if (LOCAL) { // 只记网址；keep 里那几帧（每一下开头）后台读进来留着，按键那一刻不等硬盘
      for (const j of jobs) { out[j.g] = []; for (const i of j.files) { const url = new URL(`${j.dir}/${pad4(i)}.webp`, j.base || base).href; out[j.g][i] = (window.TCPacks && window.TCPacks.lookup(url)) || { url, blob: null }; } }
      (async () => { for (const [g, i] of keep || []) { const o = out[g] && out[g][i]; if (DISPOSED) return; if (o) try { if (o.pk) await window.TCPacks.load(o); else { const b = await blobOf(o); o.blob = b; } } catch (e) { /* 用到时再读 */ } } })();
      return out;
    }
    for (const j of jobs) { out[j.g] = new Array(j.files.length ? Math.max(...j.files) + 1 : 0); for (const i of j.files) list.push({ g: j.g, i, url: new URL(`${j.dir}/${pad4(i)}.webp`, j.base || base).href }); }
    let cur = 0, done = 0;
    async function worker() { while (cur < list.length) { if (DISPOSED) throw new Error('已收尾（dispose）'); const j = list[cur++]; const ref = window.TCPacks && window.TCPacks.lookup(j.url); out[j.g][j.i] = ref ? await window.TCPacks.load(ref) : await fetchBlob(j.url); onProgress(++done, list.length); } }
    await Promise.all(Array.from({ length: CONFIG.loadConcurrency }, worker));
    return out;
  }
  // ── 阶段 2 分片（规格第 4 节）：manifest.s2a.json（head、look、acts）、manifest.s2b.json（mouseMode、masks、acts、plate）
  //    有就合进去（acts 按名字合并）；每片里的目录按那一片自己所在的目录算。缺哪片，对应的功能就不开。
  async function fetchJson(url) { try { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; } }
  function padOf(p, dflt) {
    if (!p || typeof p !== 'object') return dflt || { pt: 0, w: null, h: null };
    return { pt: Number.isFinite(p.top) && p.top > 0 ? +p.top : 0, w: p.width > 0 ? p.width : null, h: p.height > 0 ? p.height : null };
  }
  const FRAG_SKIP = new Set(['version', 'rev', 'fps', 'width', 'height', '_说明', 'clips', 'typing', 'keyboard', 'cat', 'packs']); // cat：布偶猫 R4 加（分片里的 cat 不盖主清单的）
  async function mergeFragments(m, base) {
    const fb0 = S2_DIR ? new URL(S2_DIR.replace(/\/?$/, '/'), location.href).href : base;
    const out = Object.assign({}, m, { _bases: {}, _fragments: [], _pads: {} });
    const fb3 = S3_DIR ? new URL(S3_DIR.replace(/\/?$/, '/'), location.href).href : fb0;
    for (const name of ['manifest.s2a.json', 'manifest.s2b.json', 'manifest.s3.json']) { // s3 = 互动第二批（逗猫棒加戏、拎起来的 hang 那块）；hang 原样合进来，播放器不用
      const fb = name === 'manifest.s3.json' ? fb3 : fb0;
      const j = await fetchJson(new URL(name, fb).href);
      if (!j || typeof j !== 'object') continue;
      out._fragments.push(name);
      if (window.TCPacks) window.TCPacks.register(new URL(name, fb).href, j.packs);
      // 头顶加高：单个目录自己写了 pad 就用它自己的，没写用这一片顶层的，都没写 = 0
      const fragPad = padOf(j.pad, null);
      out._fragRevs = Object.assign({}, out._fragRevs, { [name]: j.rev || null });
      for (const [k, v] of Object.entries(j)) {
        if (k === 'pad' || FRAG_SKIP.has(k)) continue; // 分片自己的 rev / version / fps / 宽高 / 说明不盖主清单（盖了会让速度表对不上 rev）
        if (k === 'acts' && v && typeof v === 'object') { out.acts = Object.assign({}, out.acts || {}); for (const [n, a] of Object.entries(v)) out.acts[n] = Object.assign({}, a, { _base: fb, _pad: padOf(a && a.pad, fragPad) }); }
        else { out[k] = v; out._bases[k] = fb; out._pads[k] = padOf(v && v.pad, fragPad); }
      }
    }
    return out;
  }
  async function loadMask(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`取不到遮罩 ${url}（${r.status}）`);
    const b = await r.blob();
    if (b.type && !b.type.startsWith('image/')) throw new Error(`${url} 不是图片`);
    const bmp = await createImageBitmap(b);
    const w = bmp.width, h = bmp.height;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0); bmp.close();
    const d = x.getImageData(0, 0, w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let k = 0, q = 0; k < d.data.length; k += 4, q++) {
      const v = d.data[k];
      d.data[k + 3] = v; d.data[k] = d.data[k + 1] = d.data[k + 2] = 0;
      if (v) { const px = q % w, py = (q / w) | 0; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
    }
    if (x1 < x0) throw new Error(`遮罩 ${url} 是空的`);
    const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    x.putImageData(d, 0, 0);
    const cut = document.createElement('canvas');
    cut.width = box.w; cut.height = box.h;
    cut.getContext('2d').drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return { canvas: cut, w, h, box };
  }
  // 读分片里的头、扶鼠标、片段、去猫底图：往 jobs 里加要取的帧，返回要装上的东西
  async function parseS2(m, base, jobs, FH0) {
    const out = { hg: null, masks: {}, armList: null, reachN: 0, backN: 0, acts: {}, plate: null, geo: {} };
    const bOf = (k) => m._bases[k] || base;
    const pOf = (k) => (m._pads && m._pads[k]) || { pt: 0, w: null, h: null };
    if (m.look) {
      try {
        const hg = buildHead(m.look);
        const files = new Set([...hg.files, hg.neutral, ...hg.spokes.flatMap((sp) => sp.files)]);
        jobs.push({ g: 'look', dir: m.look.dir, base: bOf('look'), files: [...files].sort((a, b) => a - b) });
        out.hg = hg;
        const pl = pOf('look');
        out.geo.look = { w: m.look.width || pl.w || FW || 1, h: m.look.height || pl.h || (FH ? FH + pl.pt : 1), crop: null, pt: pl.pt };
      } catch (e) { console.warn('look 分片不能用，头不跟鼠标'); }
    }
    const mm = m.mouseMode;
    const maskPath = mm && (mm.mask || (m.masks && m.masks.arm));
    if (out.hg && mm && mm.arm && Array.isArray(mm.arm.frames) && typeof maskPath === 'string') {
      try {
        const mb = mm.mask ? bOf('mouseMode') : bOf('masks'), pm = pOf('mouseMode');
        out.masks.arm = await loadMask(new URL(maskPath, mb).href);
        out.masks.arm.pt = (mm.mask ? pm : pOf('masks')).pt;
        out.armList = mm.arm.frames.filter((f) => f && Number.isInteger(f.i) && Number.isFinite(f.x) && Number.isFinite(f.y)).sort((a, b) => String(a.clip).localeCompare(String(b.clip)) || a.t - b.t);
        jobs.push({ g: 'arm', dir: mm.arm.dir, base: bOf('mouseMode'), files: out.armList.map((f) => f.i) });
        for (const g of ['reach', 'back']) if (mm[g] && mm[g].count > 1) { jobs.push({ g, dir: mm[g].dir, base: bOf('mouseMode'), files: Array.from({ length: mm[g].count }, (_, i) => i) }); if (g === 'reach') out.reachN = mm[g].count; else out.backN = mm[g].count; }
        const MK = out.masks.arm, aw = mm.arm.width || mm.width || pm.w || MK.w, ah = mm.arm.height || mm.height || pm.h || MK.h;
        const crop = (w, h) => { const b = MK.box; const x0 = Math.floor(b.x * w / MK.w), y0 = Math.floor(b.y * h / MK.h); return { x: x0, y: y0, w: Math.ceil((b.x + b.w) * w / MK.w) - x0, h: Math.ceil((b.y + b.h) * h / MK.h) - y0 }; };
        // 遮罩按 mouseMode（或 masks）的加高；arm / reach / back 自己写了 pad 就用自己的（裁切框按各自的加高换算）
        const cropP = (w, h, pt) => { const b = MK.box, mp = MK.pt || 0, ky = (h / (FH0 + pt)) * ((FH0 + mp) / MK.h); const y0 = Math.floor((b.y - mp * MK.h / (FH0 + mp) + pt * MK.h / (FH0 + mp)) * ky); const x0 = Math.floor(b.x * w / MK.w); return { x: x0, y: Math.max(0, y0), w: Math.ceil((b.x + b.w) * w / MK.w) - x0, h: Math.ceil(b.h * ky) }; };
        const pa = padOf(mm.arm.pad, pm);
        out.geo.arm = { w: mm.arm.width || pa.w || aw, h: mm.arm.height || pa.h || ah, pt: pa.pt };
        out.geo.arm.crop = pa.pt === (MK.pt || 0) ? crop(out.geo.arm.w, out.geo.arm.h) : cropP(out.geo.arm.w, out.geo.arm.h, pa.pt);
        for (const g of ['reach', 'back']) { const pg = padOf(mm[g] && mm[g].pad, pm), w = (mm[g] && mm[g].width) || mm.width || pg.w || MK.w, h = (mm[g] && mm[g].height) || mm.height || pg.h || MK.h; out.geo[g] = { w, h, pt: pg.pt, crop: pg.pt === (MK.pt || 0) ? crop(w, h) : cropP(w, h, pg.pt) }; }
      } catch (e) { console.warn('mouseMode 分片不能用，只看不扶'); out.armList = null; delete out.masks.arm; out.reachN = out.backN = 0; }
    }
    for (const [name, a] of Object.entries(m.acts || {})) {
      const n = a && a.count | 0;
      if (!a || typeof a.dir !== 'string' || n < 2) { console.warn('acts.', name, '不能用'); continue; }
      const g = 'act_' + name;
      jobs.push({ g, dir: a.dir, base: a._base || base, files: Array.from({ length: n }, (_, i) => i) });
      out.acts[name] = { name, g, n, dir: a.dir, at: a.at || 'K6', loopIn: Number.isFinite(a.loopIn) ? a.loopIn : null, loopOut: Number.isFinite(a.loopOut) ? a.loopOut : null,
        from: Number.isFinite(a.from) ? a.from : null, to: Number.isFinite(a.to) ? a.to : null, peak: a.peak !== undefined ? a.peak : null, hits: Array.isArray(a.hits) ? a.hits : [],
        extra: Object.fromEntries(Object.entries(a).filter(([k]) => !['dir', 'count', '_base', '_pad', 'pad'].includes(k))) }; // raise / peak / side / closed 等原样给互动层
      const pa = a._pad || { pt: 0 };
      out.geo[g] = { w: a.width || pa.w || FW || 1, h: a.height || pa.h || (FH ? FH + pa.pt : 1), crop: null, pt: pa.pt };
    }
    if (typeof m.plate === 'string') {
      try { const r = await fetch(new URL(m.plate, bOf('plate')).href); if (r.ok) out.plate = { blob: await r.blob(), bmp: null, sc: '', pt: pOf('plate').pt }; } catch (e) { console.warn('去猫底图载不了'); }
    }
    return out;
  }

  // 读清单 typing.units / typing.runs（规格第 4 节）；不合格的条目跳过并在控制台说
  function parseTyping(m, jobs) {
    const gOf = new Map(), units = [], runs = [];
    const groupFor = (dir, n, pre) => {
      if (!gOf.has(dir)) { gOf.set(dir, pre + gOf.size); jobs.push({ g: gOf.get(dir), dir, files: Array.from({ length: n }, (_, i) => i) }); }
      return gOf.get(dir);
    };
    const ty = m.typing || {};
    (ty.units || []).forEach((u, j) => {
      const n = u && u.count | 0;
      if (!u || typeof u.dir !== 'string' || n < 2 || (u.paw !== 'L' && u.paw !== 'R') || !Array.isArray(u.taps)) { console.warn('typing.units 第', j, '条不能用'); return; }
      const taps = u.taps.map((t, idx) => (t && typeof t === 'object' ? Object.assign({}, t, { _idx: idx }) : t)) // idx = 清单 taps 里的第几个（TC.tapAt 的 tap.i、片段 at.tap.i 按它对）
        .filter((t) => t && [t.a, t.f, t.r, t.u, t.v].every(Number.isFinite) && t.a <= t.f && t.f <= t.r && t.r <= n - 1 && !CONFIG.badTaps.includes(u.dir + '@' + t.a))
        .map((t) => ({ idx: t._idx, a: t.a, f: t.f, r: t.r, u: t.u, v: t.v, slice: sliceOf(u.paw, t.u), used: 0, pats: Number.isFinite(t.pats) ? t.pats : undefined, f1: t.f1, f2: t.f2, ph: Array.isArray(t.ph) ? t.ph : undefined, // ph：布偶猫 R2 加（清单里带了就带上，自测 press 用）
          spd: Array.isArray(t.spd) && t.spd.length >= t.r - t.a && t.spd.every((x) => x > 0) ? t.spd : null }));
      if (taps.length < u.taps.length) console.warn('typing.units 第', j, '条有', u.taps.length - taps.length, '下不合格（a ≤ f ≤ r ≤ count−1）');
      if (taps.length) units.push({ j, dir: u.dir, g: groupFor(u.dir, n, 'u'), n, paw: u.paw, taps });
    });
    (ty.runs || []).forEach((r, j) => {
      const n = r && r.count | 0;
      if (!r || typeof r.dir !== 'string' || n < 4 || !Array.isArray(r.taps)) { console.warn('typing.runs 第', j, '条不能用'); return; }
      if (CONFIG.runClips && CONFIG.runClips.length && !CONFIG.runClips.includes(r.dir)) return; // 没选的连打不载入
      const loopIn = Number.isFinite(r.loopIn) ? clamp(r.loopIn, 0, n - 3) : 0;
      const loopOut = Number.isFinite(r.loopOut) && r.loopOut > loopIn + 1 ? Math.min(r.loopOut, n - 1) : n - 1;
      const taps = r.taps.filter((t) => t && Number.isFinite(t.f) && t.f >= 0 && t.f < n && (t.paw === 'L' || t.paw === 'R')).map((t) => ({ f: t.f, paw: t.paw, u: t.u, v: t.v })).sort((a, b) => a.f - b.f);
      const loopTaps = taps.filter((t) => t.f >= loopIn && t.f < loopOut);
      if (!loopTaps.some((t) => t.paw === 'L') || !loopTaps.some((t) => t.paw === 'R')) { console.warn('typing.runs 第', j, '条循环段里两只爪没都敲'); return; }
      const exits = (r.exits || []).filter((e) => e && Number.isFinite(e.f) && Number.isFinite(e.to) && e.to < n - 1).map((e) => ({ f: e.f, to: e.to }));
      runs.push({ j, dir: r.dir, g: groupFor(r.dir, n, 'r'), n, rate: r.rate > 0 ? r.rate : loopTaps.length / ((loopOut - loopIn) / m.fps), loopIn, loopOut, len: loopOut - loopIn,
        taps, list0: taps.filter((t) => t.f < loopOut), loopTaps, exits });
    });
    return { units, runs };
  }
  // 单下每帧速度：清单 taps[].spd 优先；没有就读 unitspeed.next.json（rev 要对上），按 dir + a 对
  let speedSrc = 'none';
  function setPats(t, e) {
    t.pats = e.pats | 0; t.f1 = e.f1; t.f2 = e.f2; if (Array.isArray(e.ph)) t.ph = e.ph;
    if (CONFIG.unitOnePress && t.pats > 1 && Number.isFinite(t.f1) && Number.isFinite(t.f2) && t.a < t.f1 && t.f1 < t.f2 && t.f2 < t.r) { t.fOrig = t.f; t.f = t.f1; t.skipTo = t.f2; }
  }
  async function attachSpeeds(m, units) {
    for (const C of units) for (const t of C.taps) if (t.pats !== undefined) setPats(t, t); // 清单里直接带了 pats / f1 / f2
    const all = () => units.every((C) => C.taps.every((t) => t.spd));
    if (all()) { speedSrc = 'manifest'; return; }
    try {
      const r = await fetch(CONFIG.speedFile, { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      if (j.rev !== m.rev) { console.warn('单下速度表的 rev', j.rev, '和清单', m.rev, '对不上，不用（单下按均匀压）'); return; }
      for (const C of units) for (const t of C.taps) {
        const e = j.units && j.units[C.dir] && j.units[C.dir][String(t.a)];
        const v = Array.isArray(e) ? e : e && e.spd;
        if (!t.spd && Array.isArray(v) && v.length >= t.r - t.a) t.spd = v.map((x) => Math.max(1, +x || 1));
        if (e && !Array.isArray(e) && t.pats === undefined) setPats(t, e);
      }
      speedSrc = all() ? 'file' : 'partial';
    } catch (e) { console.warn('没读到单下速度表（单下按均匀压）'); }
  }
  async function applyManifest(found) {
    const base = found.base;
    const m = await mergeFragments(found.m, base);
    const jobs = [{ g: 'idle', dir: m.clips.idle.dir, files: Array.from({ length: m.clips.idle.count }, (_, i) => i) }];
    const ty = parseTyping(m, jobs);
    if (!ty.units.some((u) => u.paw === 'L') || !ty.units.some((u) => u.paw === 'R')) throw new Error('typing.units 要两只爪都有');
    const s2 = await parseS2(m, base, jobs, m.height > 0 ? m.height : 800);
    const keep = [];
    for (const C of ty.units) for (const t of C.taps) for (let i = t.a; i <= t.f; i++) keep.push([C.g, i]);
    const blobs = await fetchGroups(base, jobs, (done, total) => setLoading('progress', { done, total }), keep);
    M = m; BASE = base; FPS = m.fps; FW = m.width; FH = m.height;
    if (!(FW > 0 && FH > 0)) { const b = await frameBitmap(await blobOf(blobs.idle[0])); FW = b.width; FH = b.height; b.close(); }
    await attachSpeeds(m, ty.units);
    UNITS = ty.units; RUNS = ty.runs;
    GEO = {}; BOX.clear();
    // 画布顶上留所有在用的目录（和遮罩、底图）里最大的加高；每个目录往下挪"最大值 − 它自己的"
    PADT = Math.max(0, ...Object.values(s2.geo).map((G) => G.pt || 0), ...Object.values(s2.masks).map((mk) => mk.pt || 0), s2.plate ? s2.plate.pt || 0 : 0, m.pad && m.pad.top > 0 ? m.pad.top : 0);
    for (const j of jobs) GEO[j.g] = s2.geo[j.g] || { w: FW, h: FH, crop: null, pt: 0 };
    HG = s2.hg; MASK = s2.masks; ACTS = s2.acts; PLATE = s2.plate;
    for (const C of Object.values(ACTS)) if (atKind(C.at) === 'tap') { // 起点是某一下按到底：先对上是哪一下（对不上的片段留着，playAct 时返回 null）
      C.tapRef = findTap(C.at.tap);
      if (!C.tapRef) console.warn('acts.', C.name, '的起点', C.at.tap, '在单下里找不到（dir 要和 typing.units[].dir 一样，i 是它 taps 里的第几个）');
    }
    for (const k of Object.keys(LAYER)) delete LAYER[k];
    LK.armOK = !!(HG && s2.armList && MASK.arm);
    LK.reachN = LK.armOK ? s2.reachN : 0; LK.backN = LK.armOK ? s2.backN : 0;
    LK.ring = LK.armOK ? makeRing(s2.armList, m.mouseMode.arm) : null;
    setRenderSize(...renderSize());
    const s = makeStore(blobs);
    computePins(s);
    for (const k of s.pins) ensure(s, groupOf(k), +k.slice(k.indexOf(':') + 1));
    await settled(s);
    const bad = [...s.pins].filter((k) => !s.map.has(k));
    if (bad.length) { disposeStore(s); throw new Error(`有 ${bad.length} 帧解不出来（如 ${bad[0]}）`); }
    if (DISPOSED) { disposeStore(s); throw new Error('已收尾（dispose）'); } // 布偶猫 R5：载到一半被收尾，作废
    const old = store; store = s; disposeStore(old);
    if (PLATE) { const d = groupDest(PLATE.pt || 0); try { PLATE.bmp = await createImageBitmap(PLATE.blob, { resizeWidth: RW, resizeHeight: Math.max(1, Math.round(d[3])), resizeQuality: CONFIG.resizeQuality }); PLATE.sc = RW + 'x' + RH; } catch (e) { console.warn('去猫底图解不出来'); } } // 载入时就解好、常驻（第一次藏猫不空一帧）
    resetState();
    misses = 0; perfBuf.length = 0; drawn = null;
    ready = true;
    if (KP) { KP.clear(); KP.setKeyboard(m.keyboard); }
    layoutCanvas();
    prefetch();
    render();
  }
  function resetState() {
    Object.assign(P, { now: 0, lastSide: 'R', idlePos: 0, fade: null, bounce: null });
    Object.assign(T, { mode: 'idle', U: null, R: null, q: [], rq: [], recent: [], streak: { side: '', n: 0 }, gaps: [], jumpTimes: [], fades: emptyFades(), seq: 0, runSeq: 0, useSeq: 0, startRot: { L: 0, R: 0 }, emptyTaps: 0, armQ: [], lookFade: false, stayU: null });
    T.held.clear();
    Object.assign(LK, { acc: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, moves: [], lastMouseAt: -1e9, retractAt: -1e9, lastKeyAt: -1e9, lookAgain: false });
    Object.assign(H, { on: 'ring', ang: 270, s: 0, rho: 0, vel: 0, lastKey: '', faceOn: false, returning: null, T: null, D: 0, seek: null }, HG ? restPos() : null);
    Object.assign(ARM, { phase: 'rest', pos: 0, t: 0, fast: false, xf: null, frozen: null, alpha: 0 });
    ringReset();
    if (A.cur) { const a = A.cur; A.cur = null; a.resolve({ name: a.name, reason: 'reset' }); }
    if (T.tapCur) { const c = T.tapCur; T.tapCur = null; c.resolve({ reason: 'reset', landAt: null }); }
    wasTyping = false;
    for (const C of UNITS) for (const t of C.taps) t.used = 0;
  }
  // 只显示当前猫具备的互动。切换语言时更新文字，不重建画布或试打框。
  function syncHint() {
    const node = $('trial-note');
    if (!node || !M) return;
    const keys = ['hintType'];
    if (HG) keys.push(LK.armOK ? 'hintMouse' : 'hintLook');
    const orange = !M.cat || M.cat === 'orange';
    if (document.querySelector('script[src*="interact.js"], script[src*="interact.next.js"], script[src*="interact.wip.js"]')) {
      if (ACTS.pet && (M.head || HG)) keys.push('hintPet');
      if (ACTS.yawn) keys.push('hintYawn');
      if (orange || M.look || ['swat_ul', 'swat_u', 'swat_ur'].some(name => ACTS[name])) {
        keys.push(ACTS.wiggle ? 'hintWiggle' : 'hintWand');
        if (ACTS.hold) keys.push('hintHold');
        if (ACTS.chatter) keys.push('hintChatter');
      }
      if (orange || M.hang) keys.push(orange || M.hang.clips?.dizzy ? 'hintDizzy' : 'hintLift');
    }
    node.textContent = (node.dataset.prefix || '') + keys.map(key => I18n.t(key)).join(' ');
  }
  I18n.onChange(() => {
    if (loadingMessage) setLoading(loadingMessage.key, loadingMessage.values);
    if (ready) syncHint();
    syncCatBtns();
  });
  async function load(dirs, name) {
    ready = false;
    setLoading('loading');
    // 异常原文和素材网址可能含本机路径，提示只显示失败环节。
    let reason = 'manifestError';
    for (const d of dirs) {
      const found = await fetchManifest(d, name);
      if (!found) continue;
      try {
        await applyManifest(found);
        setLoading('');
        syncFollowBtn();
        syncHint();
        const info = $('source');
        if (info) info.textContent = !DEBUG ? '' : ' · ' + new URL(found.base).pathname.replace(/^.*\/typingcat\//, '') + ` · 速度表 ${speedSrc} · 单下 ${UNITS.length} 条（${UNITS.reduce((a, C) => a + C.taps.length, 0)} 下）· 连打 ${RUNS.map((C) => C.dir).join('、') || '无'}${CONFIG.run ? '' : '（关着）'} · 分片 ${M._fragments.join('、') || '无'}${HG ? ' · 头' : ''}${LK.armOK ? ' · 扶鼠标' : ''}${Object.keys(ACTS).length ? ' · 片段 ' + Object.keys(ACTS).join('、') : ''}${PLATE ? ' · 底图' : ''}`;
        return state();
      } catch (e) {
        reason = 'decodeError';
        console.warn(I18n.t(reason));
      }
    }
    setLoading(reason);
    throw new Error(I18n.t(reason));
  }

  // ───────────────────────── 状态（调试 / 自测）─────────────────────────
  const MODE_CN = { idle: '待机', unit: '单下', run: '连打', look: '看', act: '片段' };
  const ARM_CN = { rest: '', reach: '伸爪', track: '扶着', park: '回 rest', back: '收爪', mout: '淡掉' };
  const PH_CN = { down: '落', hold: '按住', stay: '停住', up: '收回', run: '敲', toExit: '找收手', settle: '收手' };
  function emptyFades() { return { unit: 0, mode: 0, skip: 0, catch: 0, loop: 0, enter: 0, exit: 0, settle: 0, jumps: 0 }; }
  // TC.state().tap：猫现在停在哪一下（tapAt stay 落到底了、或者正在播起点是这一下的片段）；没有 = null
  //   { dir, i, side, frame(停住那帧 = f1), u, v(那一下落在键盘面哪儿), phase: 'stay'（光停着）| 'act'（片段借着）, since(停住那一刻，播放器的钟) }
  function tapState() {
    const U = stayedU();
    if (!U) return null;
    const C = UNITS[U.c], tp = C.taps[U.k], c = T.tapCur;
    return { dir: C.dir, i: tp.idx, side: C.paw, frame: tp.f, u: tp.u, v: tp.v, phase: T.stayU === U ? 'act' : 'stay', since: c && c.stayAt !== undefined ? Math.round(c.stayAt) : Math.round(U.stayAt) };
  }
  function state() {
    const U = T.U, R = T.R;
    const o = { now: Math.round(P.now), ready, misses, mode: T.mode, fading: !!P.fade, items: ready ? baseItems().map(([g, i, w]) => [g, i, +w.toFixed(3)]) : [], pending: T.q.length + T.rq.length, kps: +kps().toFixed(2), streak: { ...T.streak } };
    if (U) { const C = UNITS[U.c], t = C.taps[U.k]; o.unit = { dir: C.dir, clip: U.c, tap: U.k, a: t.a, f: t.f, r: t.r, pos: +U.pos.toFixed(2), rate: +U.rate.toFixed(2), phase: U.phase, id: U.rec.id }; }
    if (R) { const C = RUNS[R.c]; o.run = { dir: C.dir, clip: R.c, x: +R.x.toFixed(2), frame: R.phase === 'settle' ? Math.floor(R.pos) : Math.floor(runPos(C, R.x)), rate: +R.rate.toFixed(2), phase: R.phase, id: T.runSeq, queued: T.rq.length }; }
    o.fades = { ...T.fades };
    o.head = HG ? { ...headWhere(), on: H.on, ang: +H.ang.toFixed(1), rho: +H.rho.toFixed(3), returning: !!H.returning, seek: H.seek } : null;
    o.arm = LK.armOK ? { phase: ARM.phase, pos: +ARM.pos.toFixed(2), alpha: +ARM.alpha.toFixed(3), fast: ARM.fast, ring: LK.ring ? +LK.ring.q.toFixed(2) : null } : null;
    o.armQ = T.armQ.length;
    o.tap = tapState(); o.stayU = !!T.stayU;
    o.act = A.cur ? { name: A.cur.name, phase: A.cur.phase, pos: +A.cur.pos.toFixed(2), looping: A.cur.looping } : null;
    o.visible = catVisible; o.bounce = P.bounce ? +P.bounce.t.toFixed(1) : null;
    o.mouseAgoMs = Math.round(P.now - LK.lastMouseAt);
    return o;
  }
  const dbgEl = $('debug');
  let dbgAt = 0;
  function updateDebug() {
    if (!DEBUG || !dbgEl) return;
    const t = performance.now();
    if (t - dbgAt < 80) return;
    dbgAt = t;
    const s = state(), f = s.fades;
    const where = s.unit ? `${s.unit.dir.replace(/^.*\//, '')}#${Math.floor(s.unit.pos)} ${PH_CN[s.unit.phase]} ×${s.unit.rate}` : s.run ? `${s.run.dir.replace(/^.*\//, '')}#${s.run.frame} ${PH_CN[s.run.phase]} ×${s.run.rate}` : `idle#${Math.floor(P.idlePos)}`;
    const hd = s.head && s.mode === 'look' ? ` · 头 ${s.head.where} ${s.head.a}°` : '', am = s.arm && s.arm.phase !== 'rest' ? ` · 近爪 ${ARM_CN[s.arm.phase]}` : '', ac = (s.act ? ` · 片段 ${s.act.name} ${s.act.phase}#${Math.floor(s.act.pos)}` : '') + (s.tap ? ` · 停在 ${s.tap.dir}#${s.tap.i}（${s.tap.phase}）` : '');
    dbgEl.textContent = `${MODE_CN[s.mode]}${hd}${am}${ac}${catVisible ? '' : ' · 藏着'} · ${where} · 淡跳 ${f.jumps}（换下${f.unit} 换模式${f.mode} 跳爪${f.skip} 追${f.catch}）· 循环 ${f.loop} · ${s.kps} 键/秒 · misses ${misses}`;
  }

  // ───────────────────────── 事件 ─────────────────────────
  function handleKey(code, key, down) {
    const modifier = MODIFIER_CODES.has(code) || MODIFIER_KEYS.has(key);
    if (CLIPST.on) {
      // 撸猫只统计非修饰键次数。调试时中括号切换姿势，事件里不携带按键内容。
      if (CLIPST.owner === 'pet' && !modifier) {
        const pose = DEBUG && (code === 'BracketLeft' ? 'lie' : code === 'BracketRight' ? 'belly' : null);
        emit('petKey', { pose });
      }
      return false;
    }
    if (KP && ready) KP.press(code, key);
    if (down && ready && !modifier && !T.held.has(code)) T.held.set(code, { down: true });
    const mode = !modifier && pressKey(code || 'KeyA');
    emit('key', { typed: !!mode && mode !== 'pop', mode: mode || 'ignored' });
    return !!mode;
  }
  function onPointer(x, y) {
    const c = LK.cursor, d = c ? Math.hypot(x - c.x, y - c.y) : 0;
    if (c && d === 0) return;
    if (c) { LK.acc.x += x - c.x; LK.acc.y += y - c.y; }
    LK.cursor = { x, y };
    LK.lastMouseAt = P.now;
    LK.moves.push({ t: P.now, d });
  }
  window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') onPointer(e.clientX, e.clientY); });
  const followBtn = $('follow-toggle');
  function syncFollowBtn() {
    if (!followBtn) return;
    followBtn.hidden = !HG; if (followBtn.parentElement) followBtn.parentElement.style.display = HG ? '' : 'none';
    followBtn.disabled = !ready;
    followBtn.classList.toggle('on', LK.follow);
    followBtn.setAttribute('aria-pressed', String(LK.follow));
  }
  function setFollow(v, save) {
    LK.follow = !!v;
    if (!LK.follow && ready) { if (armOnMouse()) retract(true); if (T.mode === 'look' && !A.cur) beginReturn('off'); }
    if (save !== false) saveSetting('follow', LK.follow ? '1' : '0');
    syncFollowBtn();
  }
  if (followBtn) followBtn.addEventListener('click', () => { setFollow(!LK.follow); $('box').focus(); });
  function keyDown(code, key) {
    return handleKey(code, key || '', true);
  }
  function keyUp(code) {
    const token = T.held.get(code);
    if (token) { token.down = false; T.held.delete(code); }
  }
  function clearInput() {
    for (const code of T.held.keys()) keyUp(code);
    if (KP) KP.clear();
    T.recent.length = T.gaps.length = T.jumpTimes.length = 0;
    T.streak = { side: '', n: 0 };
    T.q.length = T.rq.length = T.armQ.length = 0;
  }
  window.addEventListener('keydown', (e) => { if (!e.repeat && e.target?.id !== 'language-picker') keyDown(e.code, e.key); });
  window.addEventListener('keyup', (e) => keyUp(e.code));
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });

  let lastT = 0;
  function frame(t) {
    if (DISPOSED) return; // 布偶猫 R5：收尾以后不再要下一帧
    requestAnimationFrame(frame);
    if (paused) { lastT = 0; return; }
    if (lastT) step(Math.min(t - lastT, CONFIG.maxDtMs));
    lastT = t;
  }
  requestAnimationFrame(frame);
  window.addEventListener('resize', layoutCanvas);

  // 试玩页自己记设置（不和正式页共用：试玩页默认"中"，不跟着正式页上次选的大小）
  function saveSetting(k, v) { try { localStorage.setItem('typingcat.v6.' + k, v); } catch (e) { /* 无所谓 */ } }
  function fetchSetting(k) { try { return localStorage.getItem('typingcat.v6.' + k); } catch (e) { return null; } }
  function setBg(bg) {
    document.body.dataset.bg = bg;
    document.querySelectorAll('[data-bg-btn]').forEach((b) => {
      const active = b.dataset.bgBtn === bg;
      b.classList.toggle('on', active); b.setAttribute('aria-pressed', String(active));
    });
    saveSetting('bg', bg);
  }
  function setSize(s) {
    sizeKey = s in SIZES ? s : 'm';
    document.querySelectorAll('[data-size-btn]').forEach((b) => {
      const active = b.dataset.sizeBtn === sizeKey;
      b.classList.toggle('on', active); b.setAttribute('aria-pressed', String(active));
    });
    saveSetting('size', sizeKey);
    layoutCanvas();
  }
  const assetsFor = (k) => CONFIG.assetsBySize[k] || CONFIG.assetsBySize.m;
  const typeBox = $('box');
  if (DESKTOP) typeBox.readOnly = true; // 桌面没有试打功能，隐藏的输入框不接收文本
  document.querySelectorAll('[data-bg-btn]').forEach((b) => b.addEventListener('click', () => { setBg(b.dataset.bgBtn); typeBox.focus(); }));
  document.querySelectorAll('[data-size-btn]').forEach((b) => b.addEventListener('click', () => { setSize(b.dataset.sizeBtn); typeBox.focus(); }));
  setBg(params.get('bg') || fetchSetting('bg') || 'wall');
  setSize(params.get('size') || fetchSetting('size') || 'm');
  LK.follow = CONFIG.follow && fetchSetting('follow') !== '0';
  if (DEBUG && dbgEl) dbgEl.hidden = false;
  if (!EMBED) typeBox.focus(); // 嵌在外壳里：等 tc-activate 再拿焦点（后台载入的那张页不许抢）

  // ───────────────────────── 调试钩子 ─────────────────────────
  window.__tc = {
    version: 6,
    config: CONFIG,
    state,
    step,
    key: (code, key) => handleKey(code, key || '', false),
    keyDown, keyUp, clearInput,
    keycaps: () => (KP ? KP.caps() : []),
    setKeys: (v) => { if (KP) KP.setEnabled(v, false); },
    keypop: KP,
    pause() { paused = true; },
    resume() { paused = false; lastT = 0; },
    decoded: () => (store ? settled(store) : Promise.resolve()),
    cache: () => {
      if (!store) return null;
      const byGroup = {};
      for (const k of store.map.keys()) { const g = groupOf(k); byGroup[g] = (byGroup[g] || 0) + 1; }
      let pinned = 0; for (const [k, e] of store.map) if (store.pins.has(k)) pinned += e.bytes;
      const lat = store.lat.slice().sort((a, b) => a - b);
      return {
        bytes: store.bytes, peakBytes: store.peak, MB: +(store.bytes / MB).toFixed(1), peakMB: +(store.peak / MB).toFixed(1), pinnedMB: +(pinned / MB).toFixed(1), warmDone: !!store.warmDone, idleMB: +((store.gb.get('idle') || 0) / MB).toFixed(1), local: LOCAL, rawMB: +(RAW.bytes / MB).toFixed(1), reads: RAW.reads, budgetMB: +(poolBudget() / MB).toFixed(1),
        frames: store.map.size, byGroup, pinned: store.pins.size, pending: store.pending.size, queued: store.queue.size,
        evicted: store.evicted, droppedStale: store.dropped, bad: store.bad.size, decodes: store.decodes, missBy: { ...store.missBy },
        render: [RW, RH], frame: [FW, FH], view: [view.width, view.height], frameKB: Math.round(RW * RH * 4 / 1024),
        canvasMB: +((comp.width * comp.height + view.width * view.height) * 4 / MB).toFixed(1),
        decodeMs: lat.length ? { p50: +lat[lat.length >> 1].toFixed(1), p90: +lat[Math.floor(lat.length * 0.9)].toFixed(1) } : null,
        packs: window.TCPacks ? window.TCPacks.stats() : null
      };
    },
    resetPeak() { if (store) store.peak = store.bytes; },
    lastDraw: () => lastDraw,
    canvas: () => syncComp(),
    // 待机、画面只会在片子换下一帧时变：离那一刻还有几毫秒（外壳照它醒，省得白醒）。别的时候 0 = 照常每帧来
    idleDue: () => (ready && !paused && catVisible && T.mode === 'idle' && !P.fade && !P.bounce && !A.cur && !T.tapCur && ARM.phase === 'rest' ? (1 - (P.idlePos - Math.floor(P.idlePos))) * 1000 / FPS : 0),
    assetsDir: () => (BASE ? new URL(BASE).pathname.replace(/^.*\/typingcat\//, '').replace(/\/$/, '') : null),
    // 仅返回淡化次数，不保留逐键记录或事件时间线。
    fades: () => ({ ...T.fades }),
    // 打字声用（只读，不改任何状态）：这么多毫秒内画面上爪子要落键的几下 [{ id, inMs }]；没在打字 = []；猫藏着 / 过场里 = null
    nextLands(ms) {
      if (!ready || !catVisible || CLIPST.on) return null;
      const out = [], U = T.U, R = T.R, f = 1000 / FPS;
      if (T.mode === 'unit' && U) {
        const tp = UNITS[U.c].taps[U.k], id = 'u' + U.rec.id; let c = tp.f; // c：爪子真的碰到键的那一帧（有几下碰到以后还慢慢压几帧才到 f）
        if (tp.ph) while (c > tp.a && tp.ph[c - 1 - tp.a] !== null && tp.ph[c - 1 - tp.a] <= 6) c--;
        const at = (to) => ({ a: tp.a, f: to, spd: tp.spd });
        if (U.phase === 'down') out.push({ id, inMs: (U.pos <= c ? downDur(at(c), U.pos, U.cap) : -downDur(at(U.pos), c, U.cap)) * f });
        else if (U.rec.landAt !== undefined && P.now - U.rec.landAt < 100) out.push({ id, inMs: U.rec.landAt - P.now });
        return out;
      }
      if (T.mode !== 'run' || !R || R.phase === 'settle') return out;
      const C = RUNS[R.c], key = 'r' + T.runSeq + ':', q = T.rq; let t = 0, x = R.x, k = 0;
      for (const n of tapSeq(C, R.x + 1e-6)) {
        while (k < q.length && q[k].X < n.X - 1e-6) k++;
        const h = q[k];
        if (R.phase === 'toExit') { if (n.X >= R.exitX) break; t += (n.X - x) * f / CONFIG.runSettleRate; }
        else if (h) {
          const left = h.X - x, av = Math.max(0, h.dl - P.now - t) / f, jump = left > CONFIG.runRateMax * av + CONFIG.runCatchSlack;
          if (n.X < h.X - 1e-6 && (jump || (h.skipX !== null && !h.skipDone && n.X >= h.skipX - 1e-6))) continue; // 会跳过去的：看不见它落
          t += (jump || h.skipX !== null && !h.skipDone ? Math.max(av, 0.5) : (n.X - x) / (av > 1e-6 ? clamp(left / av, CONFIG.runRateMin, CONFIG.runRateMax) : CONFIG.runRateMax)) * f;
        } else { // 没有键在等：片子自己往下走，快到了会放慢
          const d = n.X - x, slow = Math.min(d, 1.5);
          if (R.empty >= CONFIG.runEmptyMax) break;
          t += ((d - slow) / clamp(R.rate, CONFIG.runRateMin, CONFIG.runRateMax) + slow / CONFIG.runRateMin) * f;
          if (P.now + t - Math.max(R.lastLandAt, R.lastKeyAt) >= CONFIG.runStopMs) break;
        }
        if (t > ms) break;
        out.push({ id: key + n.X, inMs: t });
        x = n.X; if (!h && R.phase === 'run') break;
      }
      return out;
    },
    units: () => UNITS.map((C) => ({ dir: C.dir, g: C.g, n: C.n, paw: C.paw, taps: C.taps.map((t) => ({ i: t.idx, a: t.a, f: t.f, r: t.r, u: t.u, v: t.v, slice: t.slice, spd: !!t.spd, pats: t.pats, skipTo: t.skipTo || null, fOrig: t.fOrig || null, ph: t.ph || null })) })),
    emptyTaps: () => T.emptyTaps || 0,
    speedSrc: () => speedSrc, speeds: (c, k) => UNITS[c].taps[k].spd, planDown: (c, k, msAgo) => planDown(UNITS[c].taps[k], { t: P.now - (msAgo || 0) }), downDur: (c, k, pos, cap) => downDur(UNITS[c].taps[k], pos, cap), stepRate: (c, k, j, cap) => stepRate(UNITS[c].taps[k], j, cap),
    runs: () => RUNS.map((C) => ({ dir: C.dir, g: C.g, n: C.n, rate: C.rate, loopIn: C.loopIn, loopOut: C.loopOut, taps: C.taps.length, seq: C.loopTaps.map((t) => t.paw).join(''), exits: C.exits.slice() })),
    pickUnit: (side, code) => pickUnit(side, KM.uv(code), true),
    sliceOf,
    keyUV: (code) => KM.uv(code),
    sideOf: (code) => sideOfCode(code),
    size: (s) => { if (s) setSize(s); return sizeKey; },
    perf() { const a = perfBuf.slice().sort((x, y) => x - y), n = a.length; return { n, avg: n ? a.reduce((p, q) => p + q, 0) / n : 0, p95: n ? a[Math.floor(n * 0.95)] : 0, max: n ? a[n - 1] : 0 }; },
    resetStats() { misses = 0; perfBuf.length = 0; if (store) { store.missBy = {}; store.lat = []; } },
    misses: () => misses,
    dropCache() { if (!store) return; store.queue.clear(); for (const k of [...store.map.keys()]) if (!store.pins.has(k)) dropEntry(store, k); },
    manifest: () => M,
    // 阶段 2：自测用（虚拟时间里挪鼠标：x、y 是画面比例坐标，换成屏幕坐标交给 onPointer）
    pointer(x, y) { const r = baseRect(); onPointer(r.left + x * r.width, r.top + y * r.height); },
    padTop: () => PADT, destOf: (g) => destOf(g).map((v) => +v.toFixed(2)), maskRect: (k) => (MASK[k] ? maskRect(k) : null),
    pointerClient: (x, y) => onPointer(x, y),
    follow: (v) => { if (v !== undefined) setFollow(v, false); return LK.follow; },
    head: () => (HG ? { kbAng: HG.kbAng, spokes: HG.spokes.map((sp) => ({ a: sp.a, n: sp.files.length })), ring: HG.n, neutral: HG.neutral } : null),
    load: (dir, name) => load([dir], name || 'manifest.json'),
    ready: null,
    reset() { resetState(); if (KP) KP.clear(); misses = 0; render(); }
  };

  // ───────────────────────── 给互动层的接口 window.TC（阶段 2 规格 5.4）─────────────────────────
  // 位置都是画面比例坐标（0–1，相对整个猫画面；可以在 0–1 之外）
  window.TC = {
    ready: null,
    get manifest() { return M; },
    // 所有比例坐标（head、keyboard、hits、setLookTarget 的点）都相对 frameW × frameH 那个基础画面（840×800），不含头顶加高；
    // 加高那几行里的点 y 是负数。换成屏幕坐标：clientX = baseRect.left + x × baseRect.width，clientY = baseRect.top + y × baseRect.height。
    // canvasRect 是整个画布（含头顶加高 padTop 行）；baseRect 是基础画面那块（canvasRect 下面 frameH / (frameH + padTop) 那部分）。
    geom() {
      const r = view.getBoundingClientRect(), b = baseRect();
      const hd = (M && M.head) || null;
      // 过场 T2：refRect = 参考猫（cats.json 的 ref）的基础画面在屏幕上的矩形（CSS 像素）。参考猫自己 / 没有 place = baseRect；有 place 时按 place 反推
      let rr = { left: b.left, top: b.top, width: b.width, height: b.height };
      if (PL && FW) { const sr = b.width / (PL.k * FW); rr = { left: b.left - PL.dx * sr, top: b.top - PL.dy * sr, width: PL.refW * sr, height: PL.refH * sr }; }
      return { canvasRect: { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom },
        baseRect: { left: b.left, top: b.top, width: b.width, height: b.height, right: b.left + b.width, bottom: b.top + b.height },
        refRect: rr,
        frameW: FW, frameH: FH, padTop: PADT,
        toClient: (x, y) => ({ x: b.left + x * b.width, y: b.top + y * b.height }),
        fromClient: (cx, cy) => ({ x: (cx - b.left) / b.width, y: (cy - b.top) / b.height }),
        head: hd ? { cx: hd.cx, cy: hd.cy, r: Number.isFinite(hd.r) ? hd.r : null, neutral: hd.neutral && Number.isFinite(hd.neutral.cx) ? { cx: hd.neutral.cx, cy: hd.neutral.cy, r: Number.isFinite(hd.neutral.r) ? hd.neutral.r : hd.r } : null } : null,
        keyboard: M ? M.keyboard : null };
    },
    state() {
      const typing = T.mode === 'unit' || T.mode === 'run' || T.q.length > 0 || T.rq.length > 0 || T.armQ.length > 0;
      const mode = !catVisible ? 'hidden' : (A.cur || T.tapCur) ? 'act' : isTyping() ? 'type' : T.mode === 'look' ? 'look' : 'idle';
      return { mode, typing: typing && !T.tapCur, lastKeyAt: LK.lastKeyAt, now: P.now, head: headWhere(), arm: ARM.phase,
        act: A.cur ? { name: A.cur.name, phase: A.cur.phase, frame: Math.floor(A.cur.pos + 1e-6), dir: A.cur.dir, blocking: actBlocks(A.cur) } : T.tapCur ? { name: 'tapAt', phase: T.U ? T.U.phase : null } : null,
        tap: tapState() };
    },
    on(name, fn) {
      if (typeof fn !== 'function') return () => {};
      if (!EV.has(name)) EV.set(name, new Set());
      EV.get(name).add(fn);
      return () => { const fs = EV.get(name); if (fs) fs.delete(fn); };
    },
    off(name, fn) { const fs = EV.get(name); if (fs) fs.delete(fn); },
    setLookTarget(pt, opts) { LK.target = pt && Number.isFinite(pt.x) && Number.isFinite(pt.y) ? { x: pt.x, y: pt.y } : null; LK.fast = !!(LK.target && opts && opts.fast); if (!LK.target && T.mode === 'look') LK.retractAt = P.now; },
    // 这一点（基础画面的比例坐标）在不在猫身上：看当前画出来的那一帧（含扶鼠标那层）的不透明度。藏着时 false
    hitCat(pt) { const a = alphaAt(pt); return a !== null && a >= CONFIG.hitAlpha; },
    alphaAt: (pt) => alphaAt(pt),
    setMouseHold(on) { LK.holdOK = !!on; if (!LK.holdOK && armOnMouse()) retract(ARM.phase === 'reach'); },
    playAct: (name, opts) => playAct(name, opts),
    tapAt: (u, v, opts) => tapAt(u, v, opts),
    releaseTap: () => releaseTap(),
    // 起点是 tap 的片段多给一项 tapRef：清单里那一下找到了没有（null = 找不到，playAct 一定返回 null），找到了是 { dir, i, side, frame(停住那帧), u, v }
    acts: () => Object.values(ACTS).map((C) => Object.assign({}, C.extra, { name: C.name, count: C.n, at: C.at, loopIn: C.loopIn, loopOut: C.loopOut, from: C.from, to: C.to, peak: C.peak, hits: C.hits },
      atKind(C.at) === 'tap' ? { tapRef: C.tapRef ? (() => { const U = UNITS[C.tapRef.c], tp = U.taps[C.tapRef.k]; return { dir: U.dir, i: tp.idx, side: U.paw, frame: tp.f, u: tp.u, v: tp.v }; })() : null } : {})),
    setCatVisible(on, opts) {
      const v = !!on;
      if (v && opts && opts.bounce) P.bounce = { t: 0 };
      if (v === catVisible) { render(); return; }
      catVisible = v;
      if (!v) { if (T.tapCur) T.tapCur.why = 'hidden'; if (A.cur) endAct('hidden', true); T.stayU = null; T.q.length = 0; T.rq.length = 0; T.armQ.length = 0; if (T.mode === 'unit' || T.mode === 'run') { T.mode = 'idle'; T.U = null; T.R = null; } if (armOnMouse()) Object.assign(ARM, { phase: 'rest', alpha: 0, xf: null, frozen: null }); P.fade = null; }
      else { T.mode = 'idle'; P.idlePos = 0; P.fade = null; }
      emit(v ? 'shown' : 'hidden', { t: P.now });
      render();
    },
    hasPlate: () => !!PLATE
  };

  // ───────────────────────── 换猫 ─────────────────────────
  // 登记表 cats.json：{ default, cats: [{ id, name, assets: { l, m, s, p } }] }。用哪只猫：?assets=（直接指定目录，绕过登记表）＞ ?cat=<id>（强制，不记）
  //   ＞ localStorage typingcat.v6.cat ＞ 登记表的 default；id 不认识用 default。登记表读不到：用上面写死的 CONFIG.assetsBySize（橘猫），不出换猫按钮。
  // 换猫时，独立网页只记设置，试打框的字不随刷新保存。嵌入页由外壳在内存里传递状态。
  const CAT_DEFAULT = 'orange', CARRY_KEY = 'typingcat.v6.carry';
  // 试玩页单独保存选择（cat.next），避免试玩猫尚未登记到正式页时重置正式页的选项。
  const CAT_SETTING = SELF_NEXT ? 'cat.next' : 'cat';
  const CATS = { list: null, id: null, def: null, src: 'builtin' };
  let catSwitching = false;
  const validAssets = (a) => {
    if (!a || typeof a !== 'object') return null;
    const o = {};
    for (const k of ['l', 'm', 's', 'p']) if (Array.isArray(a[k]) && a[k].length) o[k] = a[k].map(String);
    return o.m || o.l || o.s || o.p ? Object.assign({ m: o.m || o.l || o.s || o.p }, o) : null;
  };
  async function pickCat() {
    let reg = null;
    let regFile = null;
    for (const f of SELF_NEXT ? ['cats.next.json', 'cats.json'] : SELF_SLIM ? ['cats.json'] : ['cats.json']) { // 试玩页先读 cats.next.json（多登记的猫先在这里试），读不到退回 cats.json
      try { const r = await fetch(new URL(f, location.href), { cache: 'no-cache' }); if (r.ok) { reg = await r.json(); regFile = f; break; } } catch (e) { reg = null; }
    }
    const list = reg && Array.isArray(reg.cats) ? reg.cats.filter((c) => c && typeof c.id === 'string' && validAssets(c.assets)) : [];
    if (!list.length) { console.warn('换猫登记表 cats.json 读不到或是空的：用写死的橘猫，不出换猫按钮'); CATS.id = forcedAssets ? null : CAT_DEFAULT; return null; }
    CATS.list = list; CATS.src = regFile;
    CATS.trans = Array.isArray(reg.transitions) && reg.transitions.length > 0; // 过场 T2：登记了过场（才出"过场动画"开关）
    const byId = (id) => list.find((c) => c.id === id) || null;
    const def = byId(reg.default) || list[0];
    CATS.def = def.id;
    const ref = reg.ref && typeof reg.ref === 'object' ? reg.ref : null;
    CATS.ref = ref && ref.frameW > 0 && ref.frameH > 0 ? { id: typeof ref.id === 'string' ? ref.id : def.id, frameW: +ref.frameW, frameH: +ref.frameH } : null;
    if (forcedAssets) { // 直接指定目录：不看登记表选猫；按钮高亮目录对得上的那只（对不上就都不亮）
      const d0 = forcedAssets.split(',')[0].trim().replace(/\/+$/, '');
      const hit = list.find((c) => Object.values(validAssets(c.assets)).some((a) => a.some((d) => d.replace(/\/+$/, '') === d0)));
      CATS.id = hit ? hit.id : null;
      return null;
    }
    const c = byId(params.get('cat')) || byId(fetchSetting(CAT_SETTING)) || def;
    CATS.id = c.id;
    const pl = c.place;
    if (CATS.ref && c.id !== CATS.ref.id && pl && Number.isFinite(pl.k) && pl.k > 0 && Number.isFinite(pl.dx) && Number.isFinite(pl.dy))
      PL = { k: +pl.k, dx: +pl.dx, dy: +pl.dy, refW: CATS.ref.frameW, refH: CATS.ref.frameH };
    return c;
  }
  let catBusy = false;
  function setCatBusy(on) { catBusy = !!on; syncCatBtns(); }
  // 换猫按钮的可点 / 提示：换的过程中都置灰；过场状态里"目标那只"保持能点（= 跳过过场，外壳那边的过场听到 tc-switch 就跳过）
  function syncCatBtns() {
    document.querySelectorAll('[data-cat-btn]').forEach((b) => {
      const id = b.dataset.catBtn, skip = CLIPST.on && id === CLIPST.target;
      const c = CATS.list && CATS.list.find((x) => x.id === id), name = I18n.catName(id, c?.name);
      b.disabled = catBusy && !skip;
      b.textContent = name;
      b.title = skip ? I18n.t('skip') : I18n.t(id === CATS.id ? 'currentCat' : 'switchCat', { name });
    });
  }
  function makeCatButtons() {
    if (!CATS.list || CATS.list.length < 2) return;
    const bar = document.querySelector('.toolbar');
    if (!bar || document.getElementById('cat-switch')) return;
    const g = document.createElement('div');
    g.className = 'group'; g.id = 'cat-switch'; g.setAttribute('role', 'group'); I18n.bind(g, { i18nLabel: 'chooseCat' });
    for (const c of CATS.list) {
      const b = document.createElement('button'), on = c.id === CATS.id;
      b.type = 'button'; b.dataset.catBtn = c.id;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      b.addEventListener('click', () => requestSwitch(c.id));
      g.appendChild(b);
    }
    if (EMBED && window.parent !== window && CATS.trans) { // 过场 T2："过场动画"开关（嵌在外壳里、至少两只猫、登记了过场才出）
      const t = document.createElement('button');
      t.type = 'button'; t.id = 'clip-toggle'; I18n.bind(t, { i18n: 'transition', i18nTitle: 'transitionTip' });
      t.addEventListener('click', () => {
        const v = !clipOn();
        saveSetting('clip', v ? '1' : '0'); clipUrl = null; syncClipBtn(v);
        try { window.parent.postMessage({ type: 'tc-clip', on: v }, location.origin); } catch (e) { /* 无所谓 */ }
        if (!EMBED || catActive) typeBox.focus();
      });
      g.appendChild(t); syncClipBtn(undefined, t);
    }
    bar.insertBefore(g, bar.firstChild);
    syncCatBtns();
  }
  // 过场开关：网址 ?clip=0/1 优先（不写回），没有就看 localStorage typingcat.v6.clip（没有这个键 = 开）
  let clipUrl = params.get('clip') === '0' ? false : params.get('clip') === '1' ? true : null;
  function clipOn() { return clipUrl !== null ? clipUrl : fetchSetting('clip') !== '0'; }
  function syncClipBtn(v, el) {
    const t = el || document.getElementById('clip-toggle'); if (!t) return;
    const on = typeof v === 'boolean' ? v : clipOn();
    t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on));
  }
  function requestSwitch(id) {
    const back = () => { if (!EMBED || catActive) typeBox.focus(); };
    if (catSwitching || id === CATS.id || !CATS.list || !CATS.list.some((c) => c.id === id)) { back(); return false; }
    const I = window.__interact;
    try { if (I && I.hang && I.hang.mode !== 'off') { back(); return false; } if (I && I.wand && I.wand.on) I.setWand(false); } catch (e) { /* 无所谓 */ } // 拎着不让换；逗猫棒先放下
    if (EMBED && window.parent !== window) { window.parent.postMessage({ type: 'tc-switch', cat: id }, location.origin); back(); return true; }
    catSwitching = true; setCatBusy(true);
    saveSetting(CAT_SETTING, id);
    const u = new URL(location.href); u.searchParams.delete('cat'); u.searchParams.delete('assets');
    location.replace(u.href);
    return true;
  }
  // 两张页之间搬的状态。仅网页外壳能在换猫时直接移交用户在试打框里输入的内容。
  function snapshot() {
    const settings = { keys: KP && KP.isEnabled ? KP.isEnabled() : null, follow: LK.follow, bg: document.body.dataset.bg, size: sizeKey };
    if (DESKTOP || !EMBED) return settings;
    return { ...settings, text: typeBox.value, selStart: typeBox.selectionStart, selEnd: typeBox.selectionEnd, selDir: typeBox.selectionDirection,
      scrollTop: typeBox.scrollTop, scrollLeft: typeBox.scrollLeft, page: [window.scrollX, window.scrollY] };
  }
  function restore(s) {
    if (!s || typeof s !== 'object') return false;
    if (!DESKTOP && EMBED) {
      if (typeof s.text === 'string' && typeBox.value !== s.text) typeBox.value = s.text;
      try { if (Number.isFinite(s.selStart) && Number.isFinite(s.selEnd)) typeBox.setSelectionRange(s.selStart, s.selEnd, s.selDir || 'none'); } catch (e) { /* 无所谓 */ }
      if (Number.isFinite(s.scrollTop)) typeBox.scrollTop = s.scrollTop;
      if (Number.isFinite(s.scrollLeft)) typeBox.scrollLeft = s.scrollLeft;
      if (Array.isArray(s.page)) window.scrollTo(s.page[0] || 0, s.page[1] || 0);
    }
    if (typeof s.keys === 'boolean' && KP && KP.isEnabled && KP.isEnabled() !== s.keys) KP.setEnabled(s.keys, false);
    if (typeof s.follow === 'boolean' && LK.follow !== s.follow) setFollow(s.follow, false);
    if (typeof s.bg === 'string' && s.bg && document.body.dataset.bg !== s.bg) setBg(s.bg);
    if (typeof s.size === 'string' && s.size in SIZES && sizeKey !== s.size) setSize(s.size);
    return true;
  }
  // 收尾：停循环、关掉所有已解码的帧、还在路上的载入作废、互动层的缓存也放掉。只给外壳换猫用（收尾以后这张页就不能用了）
  function dispose() {
    if (DISPOSED) return false;
    DISPOSED = true; paused = true; ready = false;
    try { if (window.__interact && window.__interact.dispose) window.__interact.dispose(); } catch (e) { console.warn('互动层收尾出错'); }
    try { if (window.__pet && window.__pet.dispose) window.__pet.dispose(); } catch (e) { console.warn('撸猫层收尾出错'); } // 撸猫 P3a
    EV.clear();
    if (store) { disposeStore(store); store.blobs = {}; }
    if (PLATE) { if (PLATE.bmp) PLATE.bmp.close(); PLATE.bmp = null; PLATE.blob = null; }
    if (window.TCPacks) window.TCPacks.dispose(); BLOBS.clear(); RAW.map.clear(); RAW.bytes = 0; BOX.clear(); SCALER.c = SCALER.x = SCALER.p = SCALER.px = SCALER.b = SCALER.bx = null; MASK = {};
    for (const k of Object.keys(LAYER)) delete LAYER[k];
    clearInput();
    comp.width = comp.height = 0; view.width = view.height = 0;
    return true;
  }
  let catActive = !EMBED;
  if (EMBED) window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const d = e.data || {};
    if (d.type === 'tc-activate') { catActive = true; if (!DISPOSED) typeBox.focus(); }
    else if (d.type === 'tc-busy') setCatBusy(!!d.busy);
    else if (d.type === 'tc-clip-state') { clipUrl = null; syncClipBtn(!!d.on); } // 过场 T2：外壳改了开关（CatShell.clip.setEnabled）
  });
  // 过场 T2：过场状态。on：猫的画布、键帽弹出层、互动层 120 毫秒淡掉；猫不接鼠标、不敲、键帽不弹；大小按钮、逗猫棒置灰；换猫按钮里 target 那只保持能点（= 跳过）。
  // 播放器暂停（省下解码给过场片子用），off 时从原地接着走。输入框、别的按钮照常。opts：{ target, fadeMs }
  const clipFadeEls = () => [view, $('keypop'), document.getElementById('tci-overlay')].filter(Boolean);
  function clipState(on, opts) {
    on = !!on; const o = opts || {};
    if (DISPOSED) return false;
    if (on && CLIPST.on && CLIPST.owner === 'pet' && o.owner !== 'pet') { // 撸猫 P3a：撸猫层占着、别人（换猫过场）要：先把撸猫层收掉，再照常往下走
      try { if (window.__pet && window.__pet.cut) window.__pet.cut(); } catch (e) { console.warn('撸猫层收尾出错'); }
      CLIPST.on = false;
    }
    if (on === CLIPST.on) { if (on && o.target) { CLIPST.target = o.target; syncCatBtns(); } return true; }
    const ms = Number.isFinite(o.fadeMs) ? Math.max(0, o.fadeMs) : 120;
    CLIPST.on = on; CLIPST.target = on ? (o.target || null) : null;
    CLIPST.owner = on ? (o.owner || null) : null; // 撸猫 P3a：谁占着（撸猫层传 'pet'；过场不传）
    const I = window.__interact;
    if (on) {
      try { if (I && ((I.wand && I.wand.on) || (I.hang && I.hang.mode !== 'off'))) I.reset(); } catch (e) { /* 无所谓 */ }
      clearInput();
    }
    try { if (I && I.block) I.block(on); } catch (e) { /* 无所谓 */ }
    for (const el of clipFadeEls()) { // 先把目标值写进 style，再用 Web Animations 从现在的值淡过去；后台动画不走时 ms + 400 毫秒后取消动画，直接是目标值
      const from = +getComputedStyle(el).opacity;
      if (el.__clipFade) { try { el.__clipFade.cancel(); } catch (e) { /* 无所谓 */ } el.__clipFade = null; }
      el.style.opacity = on ? '0' : '';
      if (ms > 0 && Number.isFinite(from) && from !== (on ? 0 : 1)) {
        try { const a = el.animate([{ opacity: from }, { opacity: on ? 0 : 1 }], { duration: ms, easing: 'linear' }); el.__clipFade = a; setTimeout(() => { if (el.__clipFade === a) { a.cancel(); el.__clipFade = null; } }, ms + 400); } catch (e) { /* 无所谓 */ }
      }
    }
    document.querySelectorAll('[data-size-btn]').forEach((b) => { b.disabled = on; });
    if (on && o.keepSize) document.querySelectorAll('[data-size-btn]').forEach((b) => { b.disabled = false; }); // 撸猫 P3a：撸猫时大小按钮照常能点
    syncCatBtns();
    if (on) paused = true; else { paused = false; lastT = 0; render(); }
    return true;
  }
  // 过场 T2：待机拨到第 n 帧（过场片子最后一帧 = 新猫待机第 0 帧）。只在待机、没在播片段时拨；拨了返回 true
  function idleAt(n) {
    if (!ready || !M || DISPOSED) return false;
    if (T.mode !== 'idle' || A.cur || T.tapCur) return false;
    const c = M.clips.idle.count;
    P.idlePos = ((Math.floor(n) % c) + c) % c; P.fade = null;
    render();
    return true;
  }
  Object.assign(window.__tc, {
    cat: () => ({ id: CATS.id, def: CATS.def, src: CATS.src, place: PL ? { ...PL } : null, placeOff: { ...placeOff }, list: CATS.list ? CATS.list.map((c) => ({ id: c.id, name: I18n.catName(c.id, c.name) })) : null, embedded: EMBED, active: catActive, disposed: DISPOSED }),
    switchCat: (id) => requestSwitch(id),
    snapshot, restore, dispose,
    clipState, idleAt, clipStateOn: () => CLIPST.on // 过场 T2
  });
  // 撸猫 P3a：把打字这边整个收回"待机第 0 帧"：没有在打的字、没有片段、头低头看键盘、近爪不在鼠标上、没有正在淡的东西。
  //   不管现在在干什么（进撸猫状态时头多半正跟着鼠标，idleAt(0) 那时不管用）。清状态照 setCatVisible(false) 那一行。返回 true
  function toIdleAll() {
    if (!ready || !M || DISPOSED) return false;
    if (T.tapCur) T.tapCur.why = 'idle'; if (A.cur) endAct('idle', true); T.stayU = null; T.q.length = 0; T.rq.length = 0; T.armQ.length = 0;
    T.mode = 'idle'; T.U = null; T.R = null; T.lookFade = false;
    Object.assign(ARM, { phase: 'rest', pos: 0, t: 0, fast: false, xf: null, frozen: null, alpha: 0 }); ringReset();
    Object.assign(H, { on: 'ring', ang: 270, s: 0, rho: 0, vel: 0, faceOn: false, returning: null, T: null, D: 0, seek: null }, HG ? restPos() : null);
    LK.moves.length = 0; LK.lastMouseAt = -1e9; LK.target = null; LK.acc.x = LK.acc.y = 0; LK.vel.x = LK.vel.y = 0;
    P.idlePos = 0; P.fade = null; P.bounce = null;
    render();
    return true;
  }
  window.__tc.toIdle = toIdleAll;
  // 撸猫 点撸猫按钮时头多半正跟着鼠标抬着。撸猫层盖上来之前，让头用自己的办法转回低头看键盘（快的那档，和片段把头带到起点一样用 H.seek），
  //   近爪在鼠标上就快收；到了照常淡回待机。返回 true = 头已经在低头看键盘、近爪不在鼠标上（或本来就没在看）。只有撸猫层叫它。
  //   H.seek 留着（盖上来之前鼠标再动，头也不再跟），toIdle() 会清掉；cancel = true：不进了，清掉
  function headHome(cancel) {
    if (!ready || !M || DISPOSED || !HG) return true;
    if (cancel) { if (H.seek && !A.cur) H.seek = null; return true; }
    if (T.mode !== 'look') return true;
    if (armOnMouse()) retract(true);
    if (!A.cur) { H.seek = restGoal(); beginReturn('off'); }
    return atRest(H) && !armOnMouse();
  }
  window.__tc.headHome = headHome;
  // 旧版独立试玩页换猫时曾写过试打框内容，直接移除，不读取。
  try { sessionStorage.removeItem(CARRY_KEY); } catch (e) { /* 无所谓 */ }

  async function announce() { // 嵌在外壳里：素材载好、互动层起来、第一帧待机画出来 → tc-ready；失败 → tc-error
    if (!EMBED || window.parent === window) return;
    const post = (o) => { try { window.parent.postMessage(Object.assign({ cat: CATS.id }, o), location.origin); } catch (e) { /* 无所谓 */ } };
    try {
      await window.__tc.ready;
      if (DISPOSED) return;
      if (!ready) throw new Error(($('loading') && $('loading').textContent) || I18n.t('assetError'));
      const I = window.__interact;
      if (I && I.ready) await I.ready;
      render();
      const it = state().items;
      if (!lastDraw || !lastDraw.base || !lastDraw.base.length || !it.some((x) => x[0] === 'idle')) throw new Error(I18n.t('idleError'));
      post({ type: 'tc-ready', dir: window.__tc.assetsDir() });
    } catch (e) { post({ type: 'tc-error', message: I18n.t(ready ? 'idleError' : 'assetError') }); }
  }

  window.__tc.ready = (async () => {
    const c = await pickCat();
    if (c) CONFIG.assetsBySize = validAssets(c.assets);
    makeCatButtons();
    const dirs = forcedAssets ? forcedAssets.split(',').map((d) => d.trim()).filter(Boolean) : assetsFor(sizeKey);
    return load(dirs, params.get('manifest') || 'manifest.json');
  })().catch(() => { console.error('猫咪素材载入失败'); });
  window.TC.ready = window.__tc.ready.then(() => { if (!ready) throw new Error(I18n.t('assetError')); return window.TC; });
  announce();
})();
