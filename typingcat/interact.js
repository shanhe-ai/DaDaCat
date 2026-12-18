/* 哒哒猫 · 互动层（逗猫棒、摸头、累了烦了、拎起来）
 *
 * 通过 window.TC 调用播放器接口。
 *   - 自己有一层盖满窗口的画布（#tci-overlay，不挡鼠标）：画逗猫棒、吊着的猫、星星、"啪"。
 *   - 鼠标事件挂在 window 上（猫的画布本来就不接鼠标）。
 *   - 时间用自己的钟（step(dt) 推进，平时 rAF 调）；自测可以 __interact.manual(true) 后手动步进。
 * 缺哪条片段，对应的功能就不开：没有 swat_* 就只让头跟羽毛不扑；没有 pet 就不摸头；没有 yawn / hiss 就不打哈欠 / 不哈气；
 *   第二批：没有 wiggle 不蓄力、没有 hold（或播放器没有 releaseTap）不按住、没有 clap 不合扑、没有 chatter 不咔咔叫、没有 sit_dizzy / land 照老做法落地。
 * 拎起来：清单里有 manifest.hang 就用它的几条片段（刚拎起 / 平静 / 挣扎 / 晕）；没有就照老做法用 assets-pickup-test/ 一条循环。
 *   第一次把鼠标放到猫身上才开始下载。
 */
(function () {
  'use strict';

  // ───────────────────────── 可调的数 ─────────────────────────
  // 长度没写单位的都是"猫画面宽"的比例（画面比例坐标），这样四档大小手感一样。
  const CONFIG = {
    // 逗猫棒（规格 6.1 / 原规格 3.1）
    stickLen: 0.42,         // 棒子多长
    stickUpDeg: 58,         // 棒子往上翘多少度（朝着猫那边）
    ropeLen: 0.55,          // 绳子多长
    ropeSegs: 12,           // 绳子分几段
    gravity: 3.2,           // 重力（画面宽 / 秒²）
    ropeDamp: 1.6,          // 绳子阻尼（每秒）
    featherDrag: 3.5,       // 羽毛额外的空气阻力（每秒），所以甩起来羽毛"飘"
    ropeIters: 10,          // 绳长约束每步迭代几次
    physHz: 120,            // 物理多少步一秒
    reach: 0.12,            // 空中：羽毛离某条 swat_* 的最高点不超过这么远，算"够得着"
    hitDist: 0.10,          // 空中：到最高点那一帧，羽毛离爪尖不超过这么远，算打中
    swatRate: 3,            // 空中：新拍法的扑最少几倍速播（raise.from → raise.to，再倒着播回来）
    swatRaiseMs: 350,       // ……按"抬上去用这么久"算倍速（raise 长的片子播得快一点），夹在 swatRate 和 swatRateMax 之间
    swatRateMax: 6,
    tapNear: 0.06,          // 键盘上方：羽毛在键帽那片里，或离它不超过这么远，就用 TC.tapAt 扑
    tapHitDist: 0.12,       // 键盘上方：爪子落到底（landAt）那一刻羽毛离落点不超过这么远，算按到
    tapLandFallbackMs: 150, // 播放器没给 landAt / state().now 时，按调用后这么久算落到底
    pinMs: 450,             // 按到：羽毛钉在爪子下面这么久，再放开
    movingSpeed: 0.25,      // 羽毛速度超过这么多（画面宽 / 秒）算"在动"
    movingMemoryMs: 800,    // ……最近这么久里动过就算"最近在动"
    interestFillMs: 700,    // 够得着又在动：兴致从 0 涨满要多久
    interestDecayMs: 1500,  // 不够得着或不动：兴致从满掉到 0 要多久
    cooldownMs: [600, 1200],// 兴致满了以后还要过这么久（随机）才扑；每次扑完重新算
    chainSwats: true,       // 一下扑完羽毛还够得着：接着扑下一下（不等兴致、不等冷却）
    chainWaitMs: 400,       // ……播放器还没让出来（state 还是 act）最多等这么久
    chainStillMax: 1,       // ……羽毛已经 movingMemoryMs 没动了：最多再接着扑这么多下，之后等它动（第二批加：不然一根不动的羽毛会被一直扑到走神）
    afterKeyMs: 600,        // 最后一个键之后这么久内不扑（打字优先）
    keyCooldownMs: 900,     // 扑被按键打断：这么久之后才再扑
    hitSpeed: 2.6,          // 打中：羽毛被打飞的速度（画面宽 / 秒）
    hitUp: 0.6,             // ……再加一点往上的
    popMs: 380,             // "啪"的效果多长
    lookEveryFrame: true,
    frameWaitMs: 100,       // 100 毫秒内没收到播放器的 'frame'，就退回自己的 rAF 推进   // 每帧都把羽毛位置告诉播放器（false：动了 0.004 以上才告诉）

    // ── 逗猫棒第二批（第二批规格 6.1）。清单里没有对应片段的那一样自动不做
    // 蓄力（wiggle）
    slowWindowMs: 500,      // "速度慢"看最近这么久的平均速度
    wiggleSlowSpeed: 0.15,  // ……平均每秒挪不到画面宽的这么多，算慢
    wiggleAfterMs: 600,     // 羽毛在键盘上方、慢了这么久 → 开始扭屁股（兴奋时减半）
    wiggleNeedMoveMs: 3000, // ……而且这么久以内动过（一直放着不动的羽毛不蓄力，等它走神）
    wiggleGoSpeed: 0.25,    // 扭的时候羽毛速度（约 80 毫秒平滑）超过这么多 = "一动" → 马上扑
    wiggleMaxMs: 1500,      // 扭满这么久也扑（兴奋时减半）
    wiggleCut: true,        // 扑的时候 stop(true) 立刻淡出扭屁股（false：stop() 播完后半段再扑，会慢 1 秒多）
    // 按住不放、拔河（hold）
    holdNear: 0.12,         // 羽毛离 hold.paw 不超过这么远，扑就用 hold 指定的那一下 + stay
    holdPullK: 1.15,        // 棒尖到爪下的距离 > 绳长 × 这么多，算在拽
    holdTugMs: 800,         // 累计拽够这么久，羽毛挣脱
    holdJerkSpeed: 2.5,     // 绳子绷着时棒尖速度超过这么多（画面宽 / 秒）= 猛一抽，当场挣脱
    holdLetGoMs: [2500, 3500], // 没挣脱：按住这么久（随机）猫自己松开
    holdEscapeSpeed: 2.2,   // 挣脱时羽毛朝棒尖弹出去的速度（画面宽 / 秒）
    holdEscapeCut: true,    // 挣脱时 stop(true)（立刻淡回按到底那一帧再收爪）；false 用 stop() 播完后半段
    holdRopeShake: 0.004,   // 绳子绷直时轻轻抖的幅度（画面宽）
    holdTugsBeforeEscape: 1,// 清单里有 tugs（爪子被拽起又拍回去）：头这么多次"拽开 / 猛一抽"先播一段被拽了一下（猫还按着），之后再拽才挣脱
    holdTugPeek: 0.06,      // ……被拽起那一下羽毛从爪下露出来、往拽的方向探出这么远（画面宽）
    // 空中双爪合扑（clap）
    clapHoldMs: 300,        // 夹中了：羽毛停在两爪之间这么久再放
    clapExitMs: 400,        // 合扑播完淡回起点姿势用多久（播放器 opts.exitMs，默认 200 太急）
    clapForward: true,      // 合扑不来回播：从 raise.from 播到合拢（peak.f）再往后播 clapHoldMs 那么多帧（片子里合拢后一直合着），播完播放器淡回起点。false = 和单爪拍一样来回播
    // 咔咔叫（chatter）
    chatterAbove: 0.1,      // 羽毛比所有扑的最高点都高出这么多，算"高处"
    chatterTopFallback: -0.013, // 清单里一条扑都没有时，"最高点"按这个 y 算（swat_u 的最高点）
    chatterConeDeg: 35,     // 从头中心看羽毛的方向在 90° ± 这么多以内
    chatterAfterMs: 2000,   // 高处、方向对、一直在动，超过这么久 → 咔咔叫
    // 走神、来劲
    boredMs: 8000,          // 拿着逗猫棒但羽毛这么久没怎么动 → 不看了（setLookTarget(null)）
    boredYawnP: 0.3,        // ……这么大概率打个哈欠
    exciteMax: 5,           // 兴奋度：打中或按住 +1，最多这么多
    exciteDecayMs: 4000,    // ……每这么久 −1（连续地掉）
    exciteAt: 3,            // 兴奋度 ≥ 这么多：冷却、蓄力、兴致涨满的时间都乘 exciteMul
    exciteMul: 0.5,
    // 不花钱的变化
    doubleSwatP: 0.2,       // 空中单爪拍：这么大概率连拍两下
    swatRateJitter: [0.85, 1.15], // 空中扑的倍速再乘一个随机数（结果仍夹在 swatRate–swatRateMax 之间）
    fluffN: [3, 5],         // 打中时掉几根小毛
    fluffMs: 600,           // ……多久淡掉

    // 摸头（规格 6.2 / 原规格 3.2）
    petWindowMs: 800,       // 最近这么久里……
    petPathHeads: 1.2,      // ……在头的范围里走过的路程 ≥ 头宽 × 这么多，才算摸（路过不算）
    petStopMs: 600,         // 停手这么久就收
    petHeadMargin: 1.0,     // 头的范围 = 头的半径 × 这么多（判"开始摸"）
    petLeaveMargin: 1.15,   // 离开头 = 出了 半径 × 这么多（判"摸着摸着走了"）
    petAfterKeyMs: 800,     // 摸头被按键打断：最后一个键之后这么久才能重新开始

    // 累了、烦了（规格 6.3 / 原规格 3.3）
    workPerKey: 1,
    restAfterMs: 5000,      // 停手超过这么久，干活量开始往下掉
    restDropPerS: 8,        // ……每秒掉这么多
    petDropPerS: 60,        // 摸头时每秒掉这么多（消气）
    yawnAt: [250, 450],     // 过这几个数：等下一次停手打哈欠
    hissAt: 600,            // 到这个数：当场哈气
    hissBackTo: 350,        // 哈完干活量退到这么多
    rearmGap: 100,          // 干活量掉回门槛下面这么多，这个门槛才重新生效（再过一次会再打哈欠）
    pauseMs: 300,           // 停手这么久算"停手"（打哈欠的时机）
    slowMul: 5,             // ?tired=slow：上面四个门槛（250 / 450 / 600 / 350）和 rearmGap 都乘它
    yawnRetryBeforePeak: true, // 哈欠还没张到最大就被按键打断：下一次停手再打一次

    // 拎起来（规格 6.4，照 pickup-test.html）
    liftPx: 30,             // 在猫身上按住往上拖过这么多（CSS 像素）就拎起来
    liftAny: false,         // true = 往任何方向拖过 liftAnyPx 都算拎（桌面外壳打开它；网页不变）
    liftAnyPx: 6,
    periodS: 1.1, comFrac: 0.42, damping: 0.9, maxDeg: 30, accelSmooth: 0.35,
    dizzyWindowS: 1.5, dizzyReversals: 5, dizzyMinDeg: 8, dizzyCalmS: 4,
    starsAfterDropS: 2,
    grabEaseS: 0.28, dropS: 0.28, fadeS: 0.10,   // grabEaseS：刚拎起时后颈从座位滑到鼠标用多久
    starCount: 5, starSpinS: 1.1,
    // 吊着的猫多大：K6 上两眼瞳孔距离 ÷ 画面宽 = 95 / 840；吊着的猫视频上瞳孔距离 68.1。
    catPupilFrac: 0.113, hangPupilPx: 68.1,
    // 坐着时后颈在哪儿：头中心往上 头半径 × 这么多
    scruffAboveHead: 0.85,
    headRFallback: 0.159,   // geom().head.r 没给时用（K6 上量的）
    // 猫身子（判"按在猫身上"；接口没给猫的形状，先用头 + 一个椭圆，切掉键盘那片）。都按头半径算
    bodyDy: 1.25, bodyRx: 1.6, bodyRy: 1.3,
    hangDir: 'assets-pickup-test/',
    hangFrameStep: 1,       // 吊着的猫每几帧取一帧（2 = 只下载、只解一半）
    hangUnloadS: 60,        // 放下以后这么久没再拎，就把吊着的猫的帧扔掉（省内存）

    // ── 拎起来第二批（第二批规格 6.2）。没有 manifest.hang 就照上面的老做法（一条循环）
    hangXfadeFrames: 4,     // 吊着的猫换片段时淡几帧
    startMinMs: 1200,       // 刚拎起的"吓一跳"至少播这么久，才让挣扎 / 晕顶掉
    shakeTauS: 0.4,         // 晃劲 = 后颈（手）速度的平滑值（画面宽 / 秒），平滑时间常数
    struggleOn: 0.45,       // 晃劲 ≥ 这么多 → 挣扎
    struggleOff: 0.25,      // 挣扎时晃劲 < 这么多……
    struggleCalmMs: 1000,   // ……持续这么久 → 回平静
    struggleExitTail: true, // 挣扎 → 平静：不硬切，挣扎那条接着播完它自己"平静下来"的尾巴（清单 loopWide 的后一个数，没有就播到最后一帧）再换
    struggleTailMs: 1500,   // ……尾巴想在这么久里播完：剩得多就播快一点，最多 struggleTailRate 倍
    struggleTailRate: 1.4,
    dizzyLevelRevs: [8, 18],// 晕了以后又换向这么多次 → 2 级、3 级
    levelMinShake: 0.25,    // ……只算手还在晃（晃劲 ≥ 这么多）时的换向；手停了、猫自己荡的不算
    starCounts: [3, 5, 7],  // 1 / 2 / 3 级的星星数
    dizzyDampMul: 1.4,      // 晕了：摆的阻尼乘这么多
    dizzyPeriodMul: 1.15,   // ……摆的周期乘这么多（跟手稍慢）
    dizzyAccelMul: 0.6,     // ……手的加速度只算这么多进摆里
    dizzyMaxDeg: 14,        // ……最多摆这么多度（平时 maxDeg 30），晕上的那 0.5 秒里慢慢收过去
    dizzyXfadeFrames: 8,    // 挣扎 / 平静中晕了：换到晕的那条淡这么多帧（平时 hangXfadeFrames 4）
    sitDizzyFrom: [0.5, 0.25, 0], // 放下后 sit_dizzy 从哪儿播：1 / 2 / 3 级分别从 shakeAt × 这么多那帧开始（3 级从头）
    starSwayFrac: 0.18, starSwayS: 1.7, // 坐着晕时星星跟着身子左右摇：幅度（头半径的比例）、周期
    starBurstMs: 400,       // 甩头那一下星星四散飞出、这么久淡掉
    starBurstSpeed: 3.2,    // ……飞出去的速度（头半径 / 秒）
    hangHeadFallback: { dy: 0.089, rx: 0.239, bottom: 0.968 }, // manifest.hang 没给头、身子长时，按帧的高 / 宽估（老吊着循环量的比例）
    headTrack: true,        // 晕着的头会歪来歪去：载入后从帧的透明度量每帧头顶在哪，星星跟着走（吊着的 dizzy、坐着的 sit_dizzy）
    headTrackScale: 0.25,   // ……量的时候缩成这么大
    headTrackSmoothMs: 60,  // ……画的时候再平滑一下

    // 优先级（TC.playAct 的 priority；高的才能顶掉正在播的）
    prio: { swat: 1, yawn: 1, pet: 2, hiss: 5, wiggle: 1, hold: 1, holdTug: 2, chatter: 1, boredYawn: 1, land: 1, sitDizzy: 6 }
  };

  const params = new URLSearchParams(location.search);
  const SLOW = params.get('tired') === 'slow';
  if (SLOW) {
    CONFIG.yawnAt = CONFIG.yawnAt.map((v) => v * CONFIG.slowMul);
    CONFIG.hissAt *= CONFIG.slowMul; CONFIG.hissBackTo *= CONFIG.slowMul; CONFIG.rearmGap *= CONFIG.slowMul;
  }
  const DEBUG = params.get('debug') === '1';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);

  // 样式表：跟着脚本走（interact.next.js 旁边的 interact.next.css）
  (function addCss() {
    const src = (document.currentScript && document.currentScript.src) || '';
    const href = src ? src.replace(/\.js(\?.*)?$/, '.css') : 'interact.next.css';
    if (![...document.styleSheets].some((s) => s.href && s.href.indexOf('interact.next.css') >= 0)) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
    }
  })();

  // ───────────────────────── 状态 ─────────────────────────
  let TC = null;
  let now = 0;               // 自己的钟（毫秒）
  let manualMode = false;
  let G = null;              // 这一帧的 geom()：{ rect, FW, FH, head:{cx,cy,r} } + 换算好的 CSS 值
  const ptr = { x: -1e4, y: -1e4, down: false, inside: false, hist: [] };   // hist: [{t, x, y}] 最近的鼠标位置（CSS）
  let lastKeyAt = -1e9;
  const stats = { taps: 0, tapHits: 0, tapMisses: 0, swats: 0, hits: 0, misses: 0, swatKeyStops: 0, pets: 0, yawns: 0, hisses: 0, lifts: 0, dizzy: 0, drops: 0,
    // 第二批
    wiggles: 0, wigglePounces: 0, wiggleAborts: 0, holds: 0, holdTugs: 0, holdEscapes: 0, holdLetGos: 0, holdMisses: 0, claps: 0, clapHits: 0,
    chatters: 0, bored: 0, boredYawns: 0, reengaged: 0, doubles: 0, struggles: 0, sitDizzy: 0, lands: 0, starBursts: 0, sitYields: 0 };
  const events = [];         // [{t, kind, ...}] 给自测和调试看
  function note(kind, extra) { events.push(Object.assign({ t: Math.round(now), kind }, extra || {})); if (events.length > 2000) events.splice(0, 500); if (DEBUG) console.log('[interact]', kind, extra || ''); }

  let acts = {};
  const has = (n) => !!acts[n];
  // 非橘猫只启用当前清单中的互动。逗猫棒需要扑的片段或头部动画，拎起需要 manifest.hang。
  const otherCat = () => !!(TC && TC.manifest && TC.manifest.cat && TC.manifest.cat !== 'orange');
  const swatNames = () => ['swat_ul', 'swat_u', 'swat_ur'].filter(has);
  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  // hold 能不能做：清单里有 hold（带 at.tap、paw），播放器有 releaseTap（第二批规格 5.1）
  function holdInfo() {
    const a = acts.hold;
    if (!a || !a.at || typeof a.at !== 'object' || !a.at.tap || !a.paw || typeof TC.releaseTap !== 'function') return null;
    return a;
  }

  // ───────────────────────── 画布 ─────────────────────────
  const ov = document.createElement('canvas');
  ov.id = 'tci-overlay';
  const octx = ov.getContext('2d');
  let OW = 0, OH = 0, DPR = 1, ovDirty = true;
  function ovResize() {
    DPR = window.devicePixelRatio || 1; OW = innerWidth; OH = innerHeight;
    ov.width = Math.round(OW * DPR); ov.height = Math.round(OH * DPR);
    ovDirty = true;
  }

  // ───────────────────────── 坐标 ─────────────────────────
  function readGeom() {
    const g = TC.geom();
    // 比例坐标一律相对"基础画面"（840×800 那块，不含头顶加高）：有 baseRect 用它，没有才退到整个画布
    const r = g.baseRect || g.canvasRect;
    const FW = g.frameW || 840, FH = g.frameH || 800;
    const mh = (TC.manifest && TC.manifest.head) || null;
    const gh = g.head || mh;
    const head = gh && Number.isFinite(gh.cx) && Number.isFinite(gh.cy)
      ? { cx: gh.cx, cy: gh.cy, r: Number.isFinite(gh.r) ? gh.r : (mh && Number.isFinite(mh.r) ? mh.r : CONFIG.headRFallback) } : null;
    const nh0 = (g.head && g.head.neutral) || (mh && mh.neutral);
    const nh = nh0 && Number.isFinite(nh0.cx) ? nh0 : null;   // 看镜头时头的圆（摸头时猫在看镜头）
    G = { rect: r, canvas: g.canvasRect, FW, FH, head, keyboard: g.keyboard || (mh && TC.manifest.keyboard) || (TC.manifest && TC.manifest.keyboard) || null };
    if (head) {
      G.hx = r.left + head.cx * r.width; G.hy = r.top + head.cy * r.height;
      G.hr = head.r * r.width;           // r 按"画面宽"的比例（清单 s2a 的说明也是这么写的）
      G.nx = nh ? r.left + nh.cx * r.width : G.hx; G.ny = nh ? r.top + nh.cy * r.height : G.hy;
      G.nr = nh && Number.isFinite(nh.r) ? nh.r * r.width : G.hr;
    }
    G.unit = r.width;                    // 1 个画面宽 = 多少 CSS 像素
    return G;
  }
  const toFrame = (x, y) => ({ x: (x - G.rect.left) / G.rect.width, y: (y - G.rect.top) / G.rect.height });
  const toCss = (p) => ({ x: G.rect.left + p.x * G.rect.width, y: G.rect.top + p.y * G.rect.height });
  // 画面比例坐标里的距离，按画面宽算（y 换成同样的尺度）
  const fdist = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * G.FH / G.FW);

  // 头的范围 = 低头（K6）那个圆 ∪ 看镜头（neutral）那个圆：头跟着鼠标时会在两者之间
  function inHead(x, y, m) { return G && G.head ? Math.hypot(x - G.hx, y - G.hy) <= G.hr * m || Math.hypot(x - G.nx, y - G.ny) <= G.nr * m : false; }
  function onCatBody(x, y) {
    if (!G || !G.head) return false;
    if (typeof TC.hitCat === 'function') { try { return !!TC.hitCat(toFrame(x, y)); } catch (_) {} }   // 接口以后要是给了猫的形状就用它
    if (inHead(x, y, 1.05)) return true;
    const bx = G.hx, by = G.hy + CONFIG.bodyDy * G.hr, rx = CONFIG.bodyRx * G.hr, ry = CONFIG.bodyRy * G.hr;
    const kbTop = G.keyboard && G.keyboard.quad ? G.rect.top + G.keyboard.quad[0][1] * G.rect.height : Infinity;
    if (y > kbTop) return false;
    return ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2 <= 1;
  }

  function mode() { try { return TC.state().mode; } catch (_) { return 'idle'; } }
  function typingNow() { try { return !!TC.state().typing; } catch (_) { return false; } }
  function actBusy() { const m = mode(); return m === 'act' || m === 'hidden'; }

  // 播一条片段，统一包一下：返回 { name, h, reason?, frame() } 或 null（被拒）
  function play(name, opts, onEnd) {
    let h = null;
    try { h = TC.playAct(name, opts); } catch (e) { console.warn('[interact] playAct 出错', name); }
    if (!h) { note('refused', { name }); return null; }
    const job = { name, h, ended: false, reason: null, startedAt: now };
    Promise.resolve(h.done).then((r) => {
      job.ended = true;
      job.reason = (r && r.reason) || (typeof r === 'string' ? r : 'end');
      job.refused = REFUSED.has(job.reason);          // 真播放器被拒时不返回 null，而是 done 马上给 'ignored' 之类
      if (job.refused) note('refused', { name, reason: job.reason });
      onEnd && onEnd(job);
    });
    return job;
  }

  // 近爪能不能去扶鼠标：拿着逗猫棒、在摸头、鼠标停在头上（准备摸）时都不行。统一在这儿告诉播放器，变了才调
  let holdState = null, overHead = false;
  function overHeadNow() { return overHead; }
  function setOverHead(v) { overHead = v; syncHold(); }
  const FPS_GUESS = () => (TC && TC.manifest && TC.manifest.fps) || 24;
  function syncHold() {
    const on = !(wand.on || pet.job || overHead);
    if (on !== holdState) { holdState = on; TC.setMouseHold(on); }
  }

  // ───────────────────────── 声音─────────────────────────
  // 只管"什么时候、第几帧"；用哪个文件、多大声在 assets-sound/sound-map.json，放声音在 sound.js（在外壳页里，没有就没声音）
  const SND = () => window.TCSound || null;
  const FPS24 = () => (TC && TC.manifest && TC.manifest.fps) || 24;
  function sndCat() { let id = null; try { id = window.__tc.cat().id; } catch (_) {} return id || (TC && TC.manifest && TC.manifest.cat) || 'orange'; }
  const snd = { hissOf: null };
  function soundStep() {
    const s = SND(); if (!s || !s.on) return;
    // 哈气：张嘴那一帧（先开好喇叭）
    const h = tired.job && tired.job.name === 'hiss' ? tired.job : null;
    if (h && !h.ended && snd.hissOf !== h) {
      let f = null; try { f = h.h.frame(); } catch (_) {}
      let at = s.startFrame('hiss', sndCat());
      // 哈气声是借别的猫的（这只猫在声音表里没有自己的）：张嘴那帧用这只猫自己片子的 peakRange 开头前一帧（橘猫 31→30、布偶猫 18→17，和声音表里写的一样）
      if (at != null && typeof s.borrowed === 'function' && s.borrowed('hiss', sndCat()) && acts.hiss && Array.isArray(acts.hiss.peakRange)) at = acts.hiss.peakRange[0] - 1 - s.lead('hiss', sndCat());
      if (f != null && at != null && f >= Math.floor(at)) { snd.hissOf = h; if (f <= at + 6) { s.play('hiss', sndCat()); note('snd', { name: 'hiss', f }); } }
    }
    // 呼噜：摸头进到循环那一段，手还在
    const p = pet.job;
    if (p && !p.ended && !p.stopping) {
      let f = null; try { f = p.h.frame(); } catch (_) {}
      if (f != null && f >= ((acts.pet && acts.pet.loopIn) || 0)) s.loop('purr', sndCat());
    }
    tapStep(s);
  }
  // 打字声：爪子落键那一下。播放器说快要落的是哪几下（nextLands），每帧交给 sound.js，到时候它去响。看不见爪子（拎着、换猫、藏着）就不响
  const lands = new Map(); // 号 → 什么时候落（performance.now 的钟）；done = 已经响了 / 丢了
  function tapStep(s) {
    if (!s.tap || !TC || !window.__tc.nextLands) return;
    const list = blocked || hang.mode === 'hang' || hang.mode === 'drop' ? null : window.__tc.nextLands(420), t = performance.now();
    if (!list) { if (lands.size) { lands.clear(); s.tapCancel(); } return; }
    if (!list.length && !lands.size) return;
    const cat = sndCat();
    if (list.length) s.tapReady(cat);
    for (const e of lands.values()) e.seen = false;
    for (const x of list) { const e = lands.get(x.id); if (e) { e.seen = true; if (!e.done) e.at = t + x.inMs; } else lands.set(x.id, { at: t + x.inMs, seen: true, done: false }); }
    for (const [id, e] of lands) {
      if (!e.seen && (e.done || e.at > t + 25)) { if (e.done && e.at > t - 500) continue; lands.delete(id); continue; } // 改主意了、不落了（跳过去了）；响过的留半秒，免得重来一遍
      if (e.done) continue;
      if (s.tap(cat, e.at - t, id) !== 'wait') e.done = true;
    }
  }

  // ═════════════════════════ 1 逗猫棒 ═════════════════════════
  const wand = {
    on: false, pts: [], grip: null, tip: null, dirX: -1,
    interest: 0, cooldownUntil: 0, lastMoveAt: -1e9, speed: 0,
    job: null, hit: null, judged: null, pops: [],
    lastLook: null, debugFeather: null,    // debugFeather(tMs) → {x, y}（画面比例坐标）：自测用，按预定路线走
    lastFeatherF: null, pin: null,
    // 第二批
    path: [],               // [{t, d}] 最近 slowWindowMs 里羽毛每一步走了多远（算平均速度）
    slowSince: null,        // 羽毛在键盘上方、慢下来是从什么时候起
    highSince: null,        // 羽毛在高处、方向对、一直在动是从什么时候起（咔咔叫）
    excite: 0,              // 兴奋度
    bored: false, engagedAt: -1e9,
    lastTip: null, tipSpeed: 0,
    fluff: [], chainForce: false, yawnJob: null
  };
  let wandBtn = null;

  function makeWandButton() {
    if (!(typeof TC.tapAt === 'function' || swatNames().length || (TC.manifest && TC.manifest.look) || params.get('wand') === '1')) return;
    if (otherCat() && !(swatNames().length || (TC.manifest && TC.manifest.look))) return; // 别的猫：只会打字的时候不给逗猫棒
    wandBtn = document.createElement('button');
    wandBtn.type = 'button'; wandBtn.id = 'tci-wand-btn';
    window.TCI18n.bind(wandBtn, { i18n: 'wand', i18nTitle: 'wandTip' });
    wandBtn.setAttribute('aria-pressed', 'false');
    wandBtn.addEventListener('click', () => setWand(!wand.on));
    const bar = document.querySelector('.toolbar');
    if (bar) {
      const g = bar.querySelector('.group[data-i18n-label="interaction"]') || document.createElement('div');
      g.className = 'group'; g.setAttribute('role', 'group');
      window.TCI18n.bind(g, { i18nLabel: 'interaction' });
      g.appendChild(wandBtn); bar.appendChild(g);
    }
    else { wandBtn.classList.add('tci-float'); document.body.appendChild(wandBtn); }
  }

  function setWand(on) {
    if (on === wand.on) return;
    if (on && hang.mode !== 'off') return;
    wand.on = on;
    if (wandBtn) { wandBtn.classList.toggle('on', on); wandBtn.setAttribute('aria-pressed', String(on)); wandBtn.blur(); }
    document.documentElement.classList.toggle('tci-wand', on);
    if (on) {
      stopPet('wand');
      readGeom();
      const g = ptr.x > -1e3 ? { x: ptr.x, y: ptr.y } : { x: G.rect.left - G.unit * 0.3, y: G.rect.top + G.unit * 0.3 };
      initRope(g);
      wand.interest = 0; wand.cooldownUntil = now + rand(...CONFIG.cooldownMs); wand.lastLook = null;
      wand.lastMoveAt = now; wand.engagedAt = now; wand.bored = false; wand.slowSince = null; wand.highSince = null; wand.path = [];
      wand.lastTip = null; wand.tipSpeed = 0;
      syncHold();
      note('wandOn');
    } else {
      endWandJob();
      wand.job = null; wand.pin = null; wand.chainPick = null; wand.chainForce = false; wand.bored = false;
      TC.setLookTarget(null);
      syncHold();
      note('wandOff');
    }
    ovDirty = true;
  }
  // 放下逗猫棒、被拎、reset：正在播的扑 / 扭 / 按住 / 咔咔叫都收掉
  function endWandJob() {
    const j = wand.job;
    if (!j) return;
    if (j.hold && j.hold.job && !j.hold.job.ended) j.hold.job.h.stop(true);
    if (j.stay && !j.released && typeof TC.releaseTap === 'function') { j.released = true; try { TC.releaseTap(); } catch (_) {} }
    if (!j.ended && j.h && j.h.stop) j.h.stop();
  }

  function initRope(grip) {
    const U = G.unit, n = CONFIG.ropeSegs;
    wand.grip = { ...grip };
    stickTip();
    wand.pts = [];
    for (let i = 0; i <= n; i++) {
      const x = wand.tip.x, y = wand.tip.y + CONFIG.ropeLen * U * i / n;
      wand.pts.push({ x, y, px: x, py: y });
    }
  }
  function stickTip(h) {
    const U = G.unit, L = CONFIG.stickLen * U, a = CONFIG.stickUpDeg * Math.PI / 180;
    // 棒尖朝着猫那边（在猫左边就往右伸），在猫正上方时慢慢转过去，不突然翻
    const want = Math.tanh((G.hx - wand.grip.x) / (U * 0.25));
    wand.dirX = h == null ? want : wand.dirX + (want - wand.dirX) * (1 - Math.exp(-h * 8));
    wand.tip = { x: wand.grip.x + Math.cos(a) * L * wand.dirX, y: wand.grip.y - Math.sin(a) * L };
  }

  function ropeStep(dt) {
    const U = G.unit, n = CONFIG.ropeSegs, seg = CONFIG.ropeLen * U / n;
    const steps = Math.max(1, Math.round(dt / 1000 * CONFIG.physHz)), h = dt / 1000 / steps;
    const grip1 = { x: ptr.x > -1e3 ? ptr.x : wand.grip.x, y: ptr.x > -1e3 ? ptr.y : wand.grip.y };
    const grip0 = wand.grip;
    for (let s = 1; s <= steps; s++) {
      const k = s / steps;
      wand.grip = { x: grip0.x + (grip1.x - grip0.x) * k, y: grip0.y + (grip1.y - grip0.y) * k };
      stickTip(h);
      const P = wand.pts;
      P[0].x = wand.tip.x; P[0].y = wand.tip.y; P[0].px = P[0].x; P[0].py = P[0].y;
      for (let i = 1; i <= n; i++) {
        const p = P[i];
        const damp = Math.exp(-(CONFIG.ropeDamp + (i === n ? CONFIG.featherDrag : 0)) * h);
        const vx = (p.x - p.px) * damp, vy = (p.y - p.py) * damp;
        p.px = p.x; p.py = p.y;
        p.x += vx; p.y += vy + CONFIG.gravity * U * h * h;
      }
      for (let it = 0; it < CONFIG.ropeIters; it++) {
        for (let i = 0; i < n; i++) {
          const a = P[i], b = P[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
          if (d <= seg) continue;                         // 绳子能弯、不能拉长
          const diff = (d - seg) / d;
          if (i === 0) { b.x -= dx * diff; b.y -= dy * diff; }
          else { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; }
        }
        if (wand.pin) { const e = P[n]; e.x = e.px = wand.pin.pt.x; e.y = e.py = wand.pin.pt.y; }   // 被爪子按住 / 被两爪夹住：羽毛不动
        else if (wand.debugFeather) { const d = toCss(wand.debugFeather(now)), e = P[n]; e.x = e.px = d.x; e.y = e.py = d.y; }   // 自测按预定路线走：画出来的羽毛也在那儿
      }
    }
    if (wand.pin && now >= wand.pin.until) { const p = wand.pin; wand.pin = null; if (p.onRelease) p.onRelease(); }
  }

  function featherCss() { const p = wand.pts[wand.pts.length - 1]; return { x: p.x, y: p.y }; }
  function featherFrame() {
    if (wand.pin && wand.pin.hold) return toFrame(wand.pin.pt.x, wand.pin.pt.y);   // 按在爪下：羽毛就在爪下
    if (wand.debugFeather) return wand.debugFeather(now);
    const c = featherCss(); return toFrame(c.x, c.y);
  }
  function kickFeather(vxF, vyF) {
    // 给羽毛（和靠近它的几段绳子）一个速度；vx / vy 按画面宽 / 秒
    const U = G.unit, n = wand.pts.length - 1, h = 1 / CONFIG.physHz;
    for (let j = 0; j < 4; j++) {
      const p = wand.pts[n - j]; if (!p) break;
      const k = 1 - j * 0.25;
      p.px = p.x - vxF * U * h * k; p.py = p.y - vyF * U * h * k;
    }
  }
  // 平均速度（画面宽 / 秒）：最近 slowWindowMs 里走过的路 ÷ 时间
  function avgSpeed() { const s = wand.path.reduce((a, p) => a + p.d, 0); return s / (CONFIG.slowWindowMs / 1000); }
  const excited = () => wand.excite >= CONFIG.exciteAt;
  const exMul = () => (excited() ? CONFIG.exciteMul : 1);
  const coolMs = () => rand(...CONFIG.cooldownMs) * exMul();
  function addExcite(why) { wand.excite = Math.min(CONFIG.exciteMax, wand.excite + 1); note('excite', { v: +wand.excite.toFixed(2), why }); }
  // 打中时掉几根小毛（画的）
  function spawnFluff(at) {
    const U = G.unit, n = randInt(CONFIG.fluffN[0], CONFIG.fluffN[1]), cols = ['#e2557a', '#f29bb4', '#3ab0a6'];
    for (let i = 0; i < n; i++) wand.fluff.push({ t0: now, x: at.x, y: at.y, vx: rand(-0.45, 0.45) * U, vy: rand(-0.55, -0.1) * U, rot: rand(0, 6.28), vr: rand(-6, 6), col: cols[i % 3], len: rand(0.018, 0.03) * U });
    note('fluff', { n });
  }

  // ── 扑分两种
  //   tap：羽毛在键盘上方（键帽那片里或离它 ≤ tapNear）→ TC.tapAt(u, v)，猫用打字的"单下"探身扑过去按住；landAt 那一刻羽毛离落点 ≤ tapHitDist 算按到。
  //        第二批：羽毛在 hold.paw 附近时用 hold 指定的那一下 + stay，按到了就播 hold（按住不放、拔河）。
  //   air：羽毛在空中、离某条 swat_* / clap 的最高点 ≤ reach → playAct(name, { from: raise.from, to: raise.to, rate, pingpong })，到 peak.f 判打没打中。
  //   清单里没有 swat_* / clap 就没有 air，头照样跟着看。
  const quad = () => (G && G.keyboard && G.keyboard.quad && G.keyboard.quad.length === 4 ? G.keyboard.quad : null);
  function quadPt(u, v) {   // 键盘 (u, v) → 画面比例坐标；quad = 左上、右上、右下、左下
    const q = quad(); if (!q) return null;
    const top = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u];
    const bot = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u];
    return { x: top[0] + (bot[0] - top[0]) * v, y: top[1] + (bot[1] - top[1]) * v };
  }
  function quadUV(F) {      // 反过来：牛顿法解双线性，几步就收敛
    if (!quad()) return null;
    let u = 0.5, v = 0.5;
    for (let i = 0; i < 12; i++) {
      const p = quadPt(u, v), e = 1e-3, pu = quadPt(u + e, v), pv = quadPt(u, v + e);
      const a = (pu.x - p.x) / e, b = (pv.x - p.x) / e, c = (pu.y - p.y) / e, d = (pv.y - p.y) / e, det = a * d - b * c;
      if (Math.abs(det) < 1e-9) break;
      const rx = F.x - p.x, ry = F.y - p.y;
      u += (d * rx - b * ry) / det; v += (-c * rx + a * ry) / det;
    }
    return { u, v };
  }
  function tapTarget(F) {
    if (typeof TC.tapAt !== 'function') return null;
    const uv = quadUV(F); if (!uv) return null;
    const cu = clamp(uv.u, 0, 1), cv = clamp(uv.v, 0, 1), on = quadPt(cu, cv);
    const d = (uv.u === cu && uv.v === cv) ? 0 : fdist(F, on);           // 键帽那片里 = 0；外面 = 离最近那点多远
    if (d > CONFIG.tapNear) return null;
    const H = holdInfo();
    const hold = !!(H && fdist(F, H.paw) <= CONFIG.holdNear);           // 羽毛在 hold 那一下的爪下附近：用那一下扑、扑完不收爪
    return { kind: 'tap', u: cu, v: cv, pt: on, d, hold };
  }
  // 空中的扑：新格式 raise / peak；旧格式 hits 也认（每一下当一条）。clap（双爪合扑）和三个方向的单爪拍一起挑最近的
  function airList() {
    const out = [];
    for (const name of swatNames().concat(has('clap') ? ['clap'] : [])) {
      const a = acts[name];
      if (a.raise && a.peak) out.push({ kind: 'air', name, idx: 0, from: a.raise.from, to: a.raise.to, peak: a.peak, pingpong: true, clap: name === 'clap' });
      else (a.hits || []).forEach((h, i) => (h.peaks || []).slice(0, 1).forEach((pk) => out.push({ kind: 'air', name, idx: i, from: h.in, to: h.out, peak: pk, pingpong: false, clap: name === 'clap' })));
    }
    return out;
  }
  function airTarget(F, prefer) {
    let best = null, bd = Infinity;
    for (const c of airList()) {
      let d = fdist(F, c.peak);
      if (prefer && c.name === prefer.name && c.idx !== prefer.idx) d -= 1e-3;
      if (d < bd) { bd = d; best = c; }
    }
    return best && bd <= CONFIG.reach ? { ...best, d: bd } : null;
  }
  // 羽毛现在该扑哪种：键盘上方优先
  function pickTarget(F, prefer) { return tapTarget(F) || airTarget(F, prefer && prefer.kind === 'air' ? prefer : null); }

  function canSwat() {
    return wand.on && hang.mode === 'off' && !actBusy() && !typingNow() && now - lastKeyAt >= CONFIG.afterKeyMs;
  }
  const REFUSED = new Set(['ignored', 'unknown', 'notReady', 'refused']);
  function playerNow() { try { const n = TC.state().now; return Number.isFinite(n) ? n : null; } catch (_) { return null; } }

  function startSwat(c, pri) {
    let job = null;
    if (c.kind === 'tap') {
      const H = c.hold ? holdInfo() : null;
      let h = null;
      const o = H ? { tap: H.at.tap, stay: true } : {};
      if (pri) o.priority = pri;                                               // 顶掉正在播的片段（扭屁股），播放器直接淡进单下
      try { h = Object.keys(o).length ? TC.tapAt(c.u, c.v, o) : TC.tapAt(c.u, c.v); } catch (e) { console.warn('[interact] tapAt 出错'); }
      if (!h) { note('refused', { name: 'tapAt' }); return false; }
      // 实际挑中的那一下落在哪：h.tap（真播放器）；没有就用 h.u / h.v，再没有用我们要的
      const t = h.tap && Number.isFinite(h.tap.u) ? h.tap : h, u = Number.isFinite(t.u) ? t.u : c.u, v = Number.isFinite(t.v) ? t.v : c.v;
      job = { kind: 'tap', name: 'tapAt', h, ended: false, reason: null, startedAt: now, pn0: playerNow(),
        land: quadPt(u, v) || c.pt, landAt: h.landAt, side: h.side, judged: false, stay: !!H, target: c };
      Promise.resolve(h.done).then((r) => { job.ended = true; job.reason = (r && r.reason) || 'end'; onSwatEnd(job); });
      stats.taps++;
      note('tap', { u: +c.u.toFixed(3), v: +c.v.toFixed(3), side: h.side, landU: +u.toFixed(3), landV: +v.toFixed(3), stay: !!H });
    } else {
      const opts = { from: c.from, to: c.to, priority: CONFIG.prio.swat };
      if (c.pingpong) {
        const want = (c.to - c.from) / (CONFIG.swatRaiseMs / 1000 * FPS_GUESS()) * rand(...CONFIG.swatRateJitter);   // 每次的快慢随机差一点
        opts.rate = +clamp(want, CONFIG.swatRate, CONFIG.swatRateMax).toFixed(2); opts.pingpong = true;
        if (c.clap && CONFIG.clapForward) {                                // 合扑：播到合拢再多播一点（合着不动），不倒回去
          const A = acts[c.name];
          opts.pingpong = false; opts.exitMs = CONFIG.clapExitMs;
          opts.to = Math.min((A.count || c.to + 1) - 1, c.peak.f + Math.ceil(CONFIG.clapHoldMs / 1000 * FPS_GUESS() * opts.rate) + 1);
        }
      }
      job = play(c.name, opts, (j) => onSwatEnd(j));
      if (!job) return false;
      const double = !c.clap && !c.isDouble && Math.random() < CONFIG.doubleSwatP;   // 空中单爪拍：两成概率连拍两下
      Object.assign(job, { kind: 'air', target: c, judged: false, lastF: null, double, isDouble: !!c.isDouble });
      stats.swats++; if (c.clap) stats.claps++;
      note(c.clap ? 'clap' : 'swat', { name: c.name, idx: c.idx, from: c.from, to: c.to, pingpong: !!c.pingpong, rate: opts.rate, double, again: !!c.isDouble });
    }
    wand.job = job; wand.interest = 0; wand.slowSince = null;
    return true;
  }

  function onSwatEnd(job) {
    if (job.hold && job.hold.job && !job.hold.job.ended) holdRelease(job, 'tapEnd');
    if (wand.job !== job) return;
    wand.job = null;
    if (job.hold) wand.engagedAt = now;                                       // 按住玩了一阵（羽毛被按着不动）：走神从这儿重新算
    note(job.kind === 'tap' ? 'tapEnd' : 'swatEnd', { name: job.name, reason: job.reason });
    if (REFUSED.has(job.reason)) { if (job.kind === 'air') stats.swats--; wand.cooldownUntil = now + 300; return; }
    if (!wand.on) return;
    if (job.reason === 'key') { stats.swatKeyStops++; wand.cooldownUntil = now + CONFIG.keyCooldownMs; wand.interest = 0; return; }
    if (job.reason !== 'end') { wand.cooldownUntil = now + coolMs(); return; }
    if (job.hold) { wand.cooldownUntil = now + coolMs(); return; }      // 按住玩过一阵了：歇一下再扑
    // 连拍两下：不管羽毛还够不够得着，同一条再拍一下
    if (job.double) { wand.chainAt = now; wand.chainPick = { ...job.target, isDouble: true }; wand.chainForce = true; stats.doubles++; return; }
    // 一下扑完：羽毛还够得着就接着扑；羽毛不动了的话最多再扑 chainStillMax 下
    const still = now - wand.lastMoveAt >= CONFIG.movingMemoryMs;
    if (!still) wand.stillChains = 0;
    if (CONFIG.chainSwats && (!still || (wand.stillChains || 0) < CONFIG.chainStillMax)) {
      const c = pickTarget(featherFrame(), job.target);
      if (c && still) wand.stillChains = (wand.stillChains || 0) + 1;
      if (c) { wand.chainAt = now; wand.chainPick = job.target || c; wand.chainForce = false; return; }   // 下一步（状态稳了）再开
    }
    wand.cooldownUntil = now + coolMs();
  }

  function judgeSwat() {
    const j = wand.job; if (!j || j.ended || j.judged) return;
    const F = featherFrame();
    if (j.kind === 'tap') {
      // landAt 是播放器的钟（state().now）；播放器没给钟就按"按键后 unitDownMs"估
      const pn = playerNow();
      const due = j.landed || (Number.isFinite(j.landAt) && pn != null ? pn >= j.landAt : now - j.startedAt >= CONFIG.tapLandFallbackMs);
      if (!due) return;
      j.judged = true;
      const d = fdist(F, j.land);
      if (d <= CONFIG.tapHitDist) {
        stats.tapHits++;
        addExcite('tap');
        if (j.stay && startHold(j)) { note('tapHit', { d: +d.toFixed(3), hold: true }); return; }
        if (j.stay) releaseTap(j);                                          // 要了 stay 但按不成住：照常收爪
        wand.pin = { pt: toCss(j.land), until: now + CONFIG.pinMs };     // 按住：羽毛钉在爪子下面一会儿
        wand.pops.push({ t: now, at: toCss(j.land) });
        spawnFluff(toCss(j.land));
        note('tapHit', { d: +d.toFixed(3) });
      } else {
        stats.tapMisses++; note('tapMiss', { d: +d.toFixed(3) });
        if (j.stay) { stats.holdMisses++; releaseTap(j); }                 // 没按住（羽毛跑了）：照常收爪
      }
      return;
    }
    let f = null; try { f = j.h.frame(); } catch (_) {}
    if (f == null || f < 0) return;
    const pk = j.target.peak;
    const turned = j.lastF != null && f < j.lastF;          // 倒着播了（pingpong 折回）还没判：就在这儿判
    j.lastF = f;
    if (f < pk.f && !turned) return;
    j.judged = true;
    const d = fdist(F, pk);
    if (d <= CONFIG.hitDist) {
      stats.hits++; addExcite(j.target.clap ? 'clap' : 'swat');
      if (j.target.clap) {
        // 夹中了：羽毛停在两爪之间 clapHoldMs 再放（放了以后自己往下掉）
        stats.clapHits++;
        wand.pin = { pt: toCss(pk), until: now + CONFIG.clapHoldMs, onRelease: () => { if (!wand.debugFeather) kickFeather(0, 0.4); } };
        wand.pops.push({ t: now, at: toCss(pk) });
        spawnFluff(toCss(pk));
        note('hit', { name: j.name, f, d: +d.toFixed(3), clap: true });
        return;
      }
      let dx = F.x - pk.x, dy = (F.y - pk.y) * G.FH / G.FW, L = Math.hypot(dx, dy);
      if (L < 1e-4) { dx = 0; dy = -1; L = 1; }
      const vx = dx / L * CONFIG.hitSpeed, vy = dy / L * CONFIG.hitSpeed - CONFIG.hitUp;
      if (!wand.debugFeather) kickFeather(vx, vy);
      wand.pops.push({ t: now, at: toCss(F) });
      spawnFluff(toCss(F));
      note('hit', { name: j.name, f, d: +d.toFixed(3), vx: +vx.toFixed(2), vy: +vy.toFixed(2) });
    } else {
      stats.misses++;
      note('miss', { name: j.name, f, d: +d.toFixed(3) });
    }
  }

  // ── 按住不放、拔河（第二批规格 6.1）
  function releaseTap(j) {
    if (j.released) return;
    j.released = true;
    try { TC.releaseTap(); } catch (e) { console.warn('[interact] releaseTap 出错'); }
    note('releaseTap');
  }
  function pawCss() { const H = acts.hold; return toCss(H.paw); }
  function startHold(j) {
    // 播放器真停在那一下了吗（state().tap）；没有这一项（老播放器）或者是 null，就按不成住
    let st = null; try { st = TC.state(); } catch (_) {}
    if (!st || st.tap == null) { note('holdNoStay', { tap: st ? st.tap : undefined }); return false; }
    const hj = play('hold', { loop: true, priority: CONFIG.prio.hold }, (x) => onHoldEnd(j, x));
    if (!hj) return false;                                                   // 播放器说姿势对不上（返回 null）
    j.hold = { job: hj, t0: now, letGoAt: now + rand(...CONFIG.holdLetGoMs), tugMs: 0, state: 'holding', dist: 0, taut: false, tugsPlayed: 0 };
    wand.pin = { pt: pawCss(), until: Infinity, hidden: true, hold: true };   // 羽毛藏到爪下，只露出绳子
    wand.pops.push({ t: now, at: pawCss() });
    spawnFluff(pawCss());
    stats.holds++;
    note('holdStart', { letGoIn: Math.round(j.hold.letGoAt - now) });
    return true;
  }
  function holdStep(j, dt) {
    const H = j.hold;
    if (!H || H.job.ended) return;
    const paw = pawCss(), tip = wand.tip, U = G.unit;
    H.dist = Math.hypot(tip.x - paw.x, tip.y - paw.y) / U;
    H.taut = H.dist >= CONFIG.ropeLen;
    if (H.state === 'tugging') { tugStep(j, paw, tip); return; }
    if (H.state !== 'holding') return;
    if (wand.pin && wand.pin.hold) { wand.pin.pt = paw; wand.pin.hidden = true; }   // 换大小时跟着走
    if (H.dist > CONFIG.ropeLen * CONFIG.holdPullK) H.tugMs += dt;
    const jerk = H.taut && wand.tipSpeed > CONFIG.holdJerkSpeed;
    if ((H.tugMs >= CONFIG.holdTugMs || jerk) && startTug(j, jerk ? 'jerk' : 'tug')) return;
    if (H.tugMs >= CONFIG.holdTugMs || jerk) {
      H.state = 'escape'; stats.holdEscapes++;
      note('holdEscape', { why: jerk ? 'jerk' : 'tug', tugMs: Math.round(H.tugMs), tipSpeed: +wand.tipSpeed.toFixed(2), heldMs: Math.round(now - H.t0) });
      H.job.h.stop(CONFIG.holdEscapeCut);
      wand.pin = null;
      // 羽毛朝棒尖弹出去
      if (!wand.debugFeather) {
        let dx = tip.x - paw.x, dy = tip.y - paw.y; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        const P = wand.pts, e = P[P.length - 1]; e.x = e.px = paw.x; e.y = e.py = paw.y;
        kickFeather(dx * CONFIG.holdEscapeSpeed, dy * CONFIG.holdEscapeSpeed - 0.3);
      }
      wand.pops.push({ t: now, at: paw });
    } else if (now >= H.letGoAt) {
      H.state = 'letgo'; stats.holdLetGos++;
      note('holdLetGo', { heldMs: Math.round(now - H.t0), tugMs: Math.round(H.tugMs) });
      H.job.h.stop();                                                        // 播完后半段（猫抬起头），done 了才放开羽毛
    }
  }
  // 被拽了一下：同一个起点、priority 更高的一段（tugs 里的一段）顶掉循环，爪不收；快播完时再用更高的 priority 接回循环
  function startTug(j, why) {
    const H = j.hold, A = acts.hold;
    if (!A.tugs || !A.tugs.length || H.tugsPlayed >= CONFIG.holdTugsBeforeEscape) return false;
    const seg = A.tugs[H.tugsPlayed % A.tugs.length], pr = CONFIG.prio.holdTug + 2 * H.tugsPlayed;
    const tj = play('hold', { from: seg[0], to: seg[1], priority: pr }, (x) => onHoldEnd(j, x));
    if (!tj) return false;
    H.job = tj; H.state = 'tugging'; H.tug = { seg, pr, t0: now, why }; H.tugsPlayed++; H.tugMs = 0;
    stats.holdTugs++;
    note('holdTug', { why, seg, heldMs: Math.round(now - H.t0) });
    return true;
  }
  function tugStep(j, paw, tip) {
    const H = j.hold, T = H.tug, A = acts.hold;
    let f = null; try { f = H.job.h.frame(); } catch (_) {}
    const k = f == null ? 0 : clamp((f - T.seg[0]) / Math.max(1, T.seg[1] - T.seg[0]), 0, 1);
    // 羽毛从爪下往拽的方向探出来一点，爪子拍回去时又藏回去
    if (wand.pin && wand.pin.hold) {
      const L = Math.hypot(tip.x - paw.x, tip.y - paw.y) || 1, e = Math.sin(Math.PI * k) * CONFIG.holdTugPeek * G.unit;
      wand.pin.pt = { x: paw.x + (tip.x - paw.x) / L * e, y: paw.y + (tip.y - paw.y) / L * e };
      wand.pin.hidden = !(k > 0.12 && k < 0.88);
    }
    if (f != null && f >= T.seg[1] - 1) {                                     // 拍回去了：接回按住的循环
      const rj = play('hold', { from: A.loopIn, loop: true, priority: T.pr + 1 }, (x) => onHoldEnd(j, x));
      if (rj) { H.job = rj; H.state = 'holding'; H.tugMs = 0; note('holdResume'); }
      else { H.state = 'done'; holdRelease(j, 'resumeRefused'); }
    }
  }
  function holdRelease(j, why) {
    const H = j.hold;
    if (wand.pin && wand.pin.hold) {
      wand.pin = null;
      if (!wand.debugFeather) { const P = wand.pts, e = P[P.length - 1], p = pawCss(); e.x = e.px = p.x; e.y = e.py = p.y; kickFeather(rand(-0.2, 0.2), -0.5); }
    }
    if (H && H.state === 'holding') H.state = 'done';
    note('holdRelease', { why });
  }
  function onHoldEnd(j, hj) {
    if (j.hold && hj !== j.hold.job) return;                                 // 被自己接上的那一段（被拽了一下 / 接回循环）顶掉的：不算结束
    if (hj.refused) { note('holdRefused', { reason: hj.reason }); holdRelease(j, 'refused'); releaseTap(j); return; }
    note('holdEnd', { reason: hj.reason, state: j.hold && j.hold.state });
    if (wand.pin && wand.pin.hold) holdRelease(j, hj.reason);
  }

  // ── 蓄力（扭屁股）
  const wiggleAfter = () => CONFIG.wiggleAfterMs * exMul();
  const wiggleMax = () => CONFIG.wiggleMaxMs * exMul();
  function startWiggle() {
    const job = play('wiggle', { loop: true, priority: CONFIG.prio.wiggle }, onWandActEnd);
    if (!job) return false;
    Object.assign(job, { kind: 'wiggle', playAt: null });
    wand.job = job; wand.slowSince = null; wand.interest = 0; stats.wiggles++;
    note('wiggle', { excited: excited() });
    return true;
  }
  function wiggleStep(j, F) {
    if (j.ended || j.stopping) return;
    let f = null; try { f = j.h.frame(); } catch (_) {}
    if (f != null && j.playAt == null) j.playAt = now;
    const tt = tapTarget(F);
    if (!tt) { j.stopping = 'leave'; stats.wiggleAborts++; note('wiggleAbort'); j.h.stop(); return; }   // 羽毛离开键盘上方：收，不扑
    const go = wand.speed > CONFIG.wiggleGoSpeed;
    const full = j.playAt != null && now - j.playAt >= wiggleMax();
    if (!go && !full) return;
    // 扑：先把扭屁股收掉（stop(true) 立刻淡出），紧接着 tapAt
    j.stopping = 'pounce'; j.pounced = true;
    stats.wigglePounces++;
    note('wigglePounce', { why: go ? 'move' : 'full', wiggledMs: j.playAt != null ? Math.round(now - j.playAt) : null });
    wand.job = null;
    // 先试直接 tapAt 顶掉扭屁股（新播放器：从扭的那帧直接淡进单下）；不行（老播放器返回 null）再先 stop(true) 再扑
    const free = wand.on && hang.mode === 'off' && !typingNow() && now - lastKeyAt >= CONFIG.afterKeyMs;
    if (free && startSwat(tt, CONFIG.prio.wiggle)) { j.how = 'preempt'; return; }
    j.h.stop(CONFIG.wiggleCut);
    j.how = 'stop';
    if (!(canSwat() && startSwat(tt))) { wand.chainPick = tt; wand.chainAt = now; wand.chainForce = false; }   // 播放器还没让出来：下几帧接着试
  }

  // ── 咔咔叫（够不着）
  function chatterCond(F) {
    if (!G.head) return false;
    const peaks = airList().map((c) => c.peak.y);
    const top = peaks.length ? Math.min(...peaks) : CONFIG.chatterTopFallback;
    const high = F.y < top - CONFIG.chatterAbove;
    const a = Math.atan2(-(F.y - G.head.cy) * G.FH, (F.x - G.head.cx) * G.FW) * 180 / Math.PI;
    const cone = Math.abs(a - 90) <= CONFIG.chatterConeDeg;
    const moving = now - wand.lastMoveAt < CONFIG.movingMemoryMs;
    return high && cone && moving && !airTarget(F);
  }
  function startChatter() {
    const job = play('chatter', { loop: true, priority: CONFIG.prio.chatter }, onWandActEnd);
    if (!job) return false;
    job.kind = 'chatter';
    wand.job = job; wand.highSince = null; wand.interest = 0; stats.chatters++;
    note('chatter');
    return true;
  }
  function chatterStep(j, F) {
    if (j.ended || j.stopping) return;
    if (!chatterCond(F)) {
      const peaks = airList().map((c) => c.peak.y), top = peaks.length ? Math.min(...peaks) : CONFIG.chatterTopFallback;
      j.stopping = now - wand.lastMoveAt >= CONFIG.movingMemoryMs ? 'still' : F.y >= top - CONFIG.chatterAbove ? 'low' : 'away';
      note('chatterStop', { why: j.stopping });
      j.h.stop();
    }
  }
  // 扭屁股、咔咔叫（act 型的活）结束
  function onWandActEnd(job) {
    if (wand.job !== job) return;
    wand.job = null; wand.engagedAt = now; wand.interest = 0;
    note(job.kind + 'End', { reason: job.reason });
    if (job.refused) { wand.cooldownUntil = now + 300; return; }
    if (job.reason === 'key') { wand.cooldownUntil = now + CONFIG.keyCooldownMs; wand.interest = 0; return; }
    wand.cooldownUntil = now + coolMs();
  }

  // ── 走神：羽毛 boredMs 没怎么动 → 不看了（三成概率打个哈欠）；羽毛速度过线就重新盯上
  function boredStep() {
    if (!wand.bored) {
      if (wand.job || now - Math.max(wand.lastMoveAt, wand.engagedAt) < CONFIG.boredMs) return;
      wand.bored = true; stats.bored++;
      TC.setLookTarget(null); wand.lastLook = null;
      let yawned = false;
      if (has('yawn') && Math.random() < CONFIG.boredYawnP && !tired.job && hang.mode === 'off' && !actBusy() && !typingNow()) {
        const a = acts.yawn;
        const job = play('yawn', { from: a.from, to: a.to, priority: CONFIG.prio.boredYawn }, (j) => { if (wand.yawnJob === j) wand.yawnJob = null; if (j.refused) stats.boredYawns--; });
        if (job) { wand.yawnJob = job; stats.boredYawns++; yawned = true; }
      }
      note('bored', { yawn: yawned });
      return;
    }
    if (now - wand.lastMoveAt < 1) {                                         // 这一步羽毛速度过线了
      wand.bored = false; wand.engagedAt = now; wand.interest = 0; wand.slowSince = null; wand.highSince = null;
      stats.reengaged++;
      note('reengage');
    }
  }

  function wandStep(dt) {
    if (!wand.on) return;
    ropeStep(dt);                       // 绳子一直算（自测按预定路线走时，只是判扑用的羽毛位置换成路线上的）
    const F = featherFrame();
    // 羽毛速度（画面宽 / 秒）：平滑的 speed 判"在动"，最近 0.5 秒的平均判"慢"
    if (wand.lastFeatherF) {
      const d = fdist(F, wand.lastFeatherF), v = d / Math.max(1e-3, dt / 1000);
      wand.speed += (v - wand.speed) * Math.min(1, dt / 80);
      if (wand.speed > CONFIG.movingSpeed) wand.lastMoveAt = now;
      wand.path.push({ t: now, d });
    }
    while (wand.path.length && now - wand.path[0].t > CONFIG.slowWindowMs) wand.path.shift();
    wand.lastFeatherF = F;
    // 棒尖速度（拔河时判"猛一抽"）
    if (wand.lastTip && dt > 0) { const v = Math.hypot(wand.tip.x - wand.lastTip.x, wand.tip.y - wand.lastTip.y) / G.unit / (dt / 1000); wand.tipSpeed += (v - wand.tipSpeed) * Math.min(1, dt / 40); }
    wand.lastTip = { ...wand.tip };
    wand.excite = Math.max(0, wand.excite - dt / CONFIG.exciteDecayMs);
    boredStep();
    // 头跟羽毛（走神时不跟）
    if (!wand.bored && (CONFIG.lookEveryFrame || !wand.lastLook || fdist(F, wand.lastLook) > 0.004)) { TC.setLookTarget({ x: F.x, y: F.y }, { fast: true }); wand.lastLook = F; }
    const j = wand.job;
    if (j) {
      if (j.kind === 'wiggle') wiggleStep(j, F);
      else if (j.kind === 'chatter') chatterStep(j, F);
      else { judgeSwat(); if (j.hold) holdStep(j, dt); }
      return;
    }
    // 接着扑（播放器回到起点姿势可能要几帧，最多等 chainWaitMs）；连拍两下时不管够不够得着
    if (wand.chainPick && wand.bored) { wand.chainPick = null; wand.chainForce = false; }      // 走神了：不接着扑
    if (wand.chainPick) {
      const c = wand.chainForce ? wand.chainPick : pickTarget(F, wand.chainPick);
      if (c && canSwat() && startSwat(c)) { wand.chainPick = null; wand.chainForce = false; return; }
      if (!c || now - wand.chainAt > CONFIG.chainWaitMs) { wand.chainPick = null; wand.chainForce = false; wand.cooldownUntil = now + coolMs(); }
      else return;
    }
    if (wand.bored) { wand.interest = 0; return; }
    const c = pickTarget(F);
    // 咔咔叫：高处、方向对、一直在动超过 chatterAfterMs
    if (has('chatter') && !c && chatterCond(F)) {
      if (wand.highSince == null) wand.highSince = now;
      if (now - wand.highSince >= CONFIG.chatterAfterMs && canSwat() && startChatter()) return;
    } else wand.highSince = null;
    // 蓄力：羽毛在键盘上方、慢下来超过 wiggleAfterMs
    const slowTap = c && c.kind === 'tap' && has('wiggle') && avgSpeed() < CONFIG.wiggleSlowSpeed;
    if (slowTap && now - wand.lastMoveAt < CONFIG.wiggleNeedMoveMs) {
      if (wand.slowSince == null) wand.slowSince = now;
      if (now - wand.slowSince >= wiggleAfter() && now >= wand.cooldownUntil && canSwat() && startWiggle()) return;
    } else wand.slowSince = null;
    // 兴致
    const moving = now - wand.lastMoveAt < CONFIG.movingMemoryMs;
    if (c && moving) wand.interest = Math.min(1, wand.interest + dt / (CONFIG.interestFillMs * exMul()));
    else wand.interest = Math.max(0, wand.interest - dt / CONFIG.interestDecayMs);
    if (wand.interest >= 1 && c && !slowTap && now >= wand.cooldownUntil && canSwat()) startSwat(c);   // 羽毛慢慢挪的时候让蓄力来扑
  }

  // ═════════════════════════ 2 摸头 ═════════════════════════
  const pet = { job: null, lastMoveAt: -1e9, path: [] };   // path: [{t, d}] 在头里走过的每一小段

  function petStep() {
    if (!has('pet') || !G || !G.head) return;
    const blocked = wand.on || hang.mode !== 'off' || ptr.down;
    if (pet.job) {
      const leave = !inHead(ptr.x, ptr.y, CONFIG.petLeaveMargin);
      const still = now - pet.lastMoveAt > CONFIG.petStopMs;
      if ((leave || still || blocked) && !pet.job.stopping) {
        pet.job.stopping = true; pet.job.h.stop(); purrOff();
        note('petStop', { why: leave ? 'leave' : still ? 'still' : 'blocked' });
      }
      return;
    }
    pet.path = pet.path.filter((s) => now - s.t <= CONFIG.petWindowMs);
    if (blocked) return;
    const sum = pet.path.reduce((a, s) => a + s.d, 0);
    if (sum >= CONFIG.petPathHeads * 2 * G.hr && inHead(ptr.x, ptr.y, CONFIG.petHeadMargin) && !actBusy() && !typingNow() && now - lastKeyAt >= CONFIG.petAfterKeyMs) {
      const job = play('pet', { loop: true, priority: CONFIG.prio.pet }, (j) => {
        if (pet.job !== j) return;
        if (j.refused) stats.pets--;
        pet.job = null; pet.path = []; purrOff();
        note('petEnd', { reason: j.reason });
        syncHold();
      });
      if (job) {
        pet.job = job; stats.pets++;
        if (SND()) SND().prepare('purr', sndCat(), true);
        syncHold();
        note('petStart', { path: Math.round(sum), headW: Math.round(2 * G.hr) });
      }
    }
  }
  function purrOff() { const s = SND(); if (s) s.stop('purr'); }
  function stopPet(why) { if (pet.job && !pet.job.stopping) { pet.job.stopping = true; pet.job.h.stop(); purrOff(); note('petStop', { why }); } pet.path = []; }
  function petMove(x0, y0, x1, y1) {
    if (!G || !G.head) return;
    if (inHead(x1, y1, CONFIG.petHeadMargin) && inHead(x0, y0, CONFIG.petHeadMargin * 1.1)) {
      const d = Math.hypot(x1 - x0, y1 - y0);
      if (d > 0.5) { pet.path.push({ t: now, d }); pet.lastMoveAt = now; }
    } else if (pet.job && inHead(x1, y1, CONFIG.petLeaveMargin)) {
      pet.lastMoveAt = now;
    }
  }

  // ═════════════════════════ 3 累了、烦了 ═════════════════════════
  const tired = {
    work: 0, armed: CONFIG.yawnAt.map(() => true), pendingYawn: false, job: null, hissArmed: true,
    yawnPeakSeen: false
  };

  function onKey(ev) {
    lastKeyAt = now;
    if (ev && ev.typed && SND() && SND().tapReady && !blocked) SND().tapReady(sndCat()); // 要敲了：先把喇叭开好
    // 坐着晕、已经清醒了（过了 clearAt）：按键一来就让路（片子是 blockTyping 播的，这一个键只冒字母，下一个键就打字）
    const S = hang.sit;
    if (S && S.cleared && !S.yielded && !S.job.ended) {
      let a = null; try { a = TC.state().act; } catch (_) {}
      if (a && a.name === 'sit_dizzy' && a.blocking !== false) { S.yielded = true; stats.sitYields++; note('sitDizzyYield'); S.job.h.stop(true); }   // 播放器自己不让路（老播放器）才这样
    }
    if (wand.on) { wand.slowSince = null; wand.highSince = null; }
    tired.work += CONFIG.workPerKey;
    CONFIG.yawnAt.forEach((th, i) => {
      if (tired.armed[i] && tired.work >= th) { tired.armed[i] = false; tired.pendingYawn = true; note('yawnPending', { at: th, work: tired.work }); }
    });
    if (tired.work >= CONFIG.hissAt && tired.hissArmed && hang.mode === 'off' && !(hang.sit && !hang.sit.job.ended)) startHiss();
    void ev;
  }

  function startHiss() {
    const a = acts.hiss;
    if (!a) return;
    if (tired.job && tired.job.name === 'hiss') return;
    const job = play('hiss', { from: a.from, to: a.to, blockTyping: true, priority: CONFIG.prio.hiss }, (j) => {
      if (tired.job === j) tired.job = null;
      if (j.reason !== 'end' && snd.hissOf === j && SND()) SND().stop('hiss', 0.1);   // 半路被打断（比如拎起来）：声音跟着收
      tired.hissArmed = true;
      if (j.refused) { stats.hisses--; return; }       // 没播成：下一帧再试，干活量不退
      tired.work = Math.min(tired.work, CONFIG.hissBackTo);
      note('hissEnd', { reason: j.reason, work: tired.work });
    });
    if (!job) return;             // 被拒（比如拎着）：下一帧再试
    tired.job = job; tired.hissArmed = false; tired.pendingYawn = false;
    stats.hisses++;
    if (SND()) SND().prepare('hiss', sndCat(), true);
    note('hiss', { work: tired.work, from: a.from, to: a.to });
  }

  function tiredStep(dt) {
    const s = dt / 1000;
    if (pet.job) tired.work -= CONFIG.petDropPerS * s;
    else if (now - lastKeyAt > CONFIG.restAfterMs) tired.work -= CONFIG.restDropPerS * s;
    tired.work = Math.max(0, tired.work);
    CONFIG.yawnAt.forEach((th, i) => { if (!tired.armed[i] && tired.work <= th - CONFIG.rearmGap) tired.armed[i] = true; });
    if (tired.work >= CONFIG.hissAt && tired.hissArmed && !tired.job && hang.mode === 'off' && !(hang.sit && !hang.sit.job.ended)) startHiss();
    // 哈欠：等停手
    if (tired.pendingYawn && has('yawn') && !tired.job && hang.mode === 'off' && !pet.job &&
        now - lastKeyAt >= CONFIG.pauseMs && !typingNow() && !actBusy()) {
      const a = acts.yawn;
      const job = play('yawn', { from: a.from, to: a.to, priority: CONFIG.prio.yawn }, (j) => {
        if (tired.job === j) tired.job = null;
        if (j.refused) { stats.yawns--; tired.pendingYawn = true; return; }
        const early = j.reason === 'key' && CONFIG.yawnRetryBeforePeak && !j.peakSeen;
        if (early) tired.pendingYawn = true;
        note('yawnEnd', { reason: j.reason, retry: early });
      });
      if (job) {
        tired.job = job; tired.pendingYawn = false; stats.yawns++;
        note('yawn', { work: Math.round(tired.work), from: a.from, to: a.to });
      }
    }
    if (tired.job && tired.job.name === 'yawn' && !tired.job.peakSeen) {
      let f = null; try { f = tired.job.h.frame(); } catch (_) {}
      if (f != null && f >= (acts.yawn.peak || 0)) tired.job.peakSeen = true;
    }
  }

  // ═════════════════════════ 4 拎起来 ═════════════════════════
  // 吊着的猫有两种来源（hang.src）：
  //   new：清单里的 manifest.hang（第二批规格第 4 节）：几条片段 loop / start / struggle / dizzy，互动层自己在它们之间切换（淡 4 帧）。
  //   old：没有 manifest.hang（或里面没有 loop）就照第一批的做法，assets-pickup-test/ 里一条循环。
  const hang = {
    mode: 'off',          // off | press | hang | drop
    shift: [0, 0],        // 拎着时窗口自己挪了多少（还没算进摆里的；网页永远是 0）
    meta: null, src: null, loading: null, lastUsed: -1e9,
    downX: 0, downY: 0, piv: null, th: 0, w: 0, vx: 0, vy: 0, ax: 0, ay: 0,
    t0: 0, grabT: 0, grabFrom: null, drop: null,
    rev: [], lastSign: 0, turnTh: 0, dizzy: false, lastShake: 0, starsUntil: 0, shownCat: false,
    // 第二批
    state: 'calm',        // start | calm | struggle | dizzy（吊着时）
    cur: null, prev: null,// 正在播的片段 { name, pos }；prev = 淡出中的上一条 { name, pos, k }
    shake: 0, calmSince: null, revTotal: 0, dizzyRev0: 0, level: 0, startDone: false,
    sit: null,            // 放下后坐着晕：{ job, level, shakeAt, clearAt, burst, cleared, yielded, t0 }
    burst: null,          // 星星四散：{ t0, stars: [{x, y, vx, vy}], size }
    landJob: null
  };
  function hangManifest() {
    const H = TC && TC.manifest && TC.manifest.hang;
    return H && H.clips && H.clips.loop && H.clips.loop.dir && H.clips.loop.count > 1 ? H : null;
  }
  const isNewHang = () => !!(hang.src && hang.src.kind === 'new');
  function assetsBase(H) {
    const slash = (b) => (b.endsWith('/') || !b ? b : b + '/');
    if (H && typeof H.base === 'string') return slash(H.base);
    const B = TC.manifest && TC.manifest._bases;                            // 播放器：s3 所在目录的完整网址
    if (B && typeof B.hang === 'string') return slash(B.hang);
    try { const d = window.__tc && window.__tc.assetsDir && window.__tc.assetsDir(); if (d) return d + '/'; } catch (_) {}
    return 'assets-v6/';
  }

  // 一条片段：文件里第几帧（fileIdx）↔ 播的位置（pos = 第几个用到的帧）
  function makeClip(name, o) {
    const step = Math.max(1, o.step || 1), idx = [];
    for (let i = 0; i < o.count; i += step) idx.push(i);
    const toPos = (f) => (Number.isFinite(f) ? f / step : null);
    return { name, idx, n: idx.length, fps: o.fps / step, url: o.url, scruff: o.scruff, frames: [],
      loopIn: toPos(o.loopIn), loopOut: toPos(o.loopOut), exitAt: toPos(o.exitAt), wrapLast: o.wrapLast !== false };
  }
  function buildNewSrc(H) {
    const base = assetsBase(H), w = H.w || 440, h = H.h || 920, fps = H.fps || (TC.manifest && TC.manifest.fps) || 24;
    // 点的单位是帧像素，x、y 都 ≤ 1 时按占帧宽高的比例处理。
    const px = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 ? [p.x * w, p.y * h] : [p.x, p.y]) : null);
    const sc0 = px(H.scruff) || [w * 0.47, h * 0.03];
    const fb = CONFIG.hangHeadFallback;
    // 头支持 head {x, y, rx} 和 headC [x, y] + headRx 两种写法。
    const hp = px(H.head) || (Array.isArray(H.headC) ? px({ x: H.headC[0], y: H.headC[1] }) : null);
    const hrx = (H.head && H.head.rx) || H.headRx;
    const head = hp ? { x: hp[0], y: hp[1], rx: hrx > 1 ? hrx : (hrx || fb.rx) * w } : { x: sc0[0], y: sc0[1] + fb.dy * h, rx: fb.rx * w, guessed: true };
    const clips = {};
    for (const [name, c] of Object.entries(H.clips)) {
      if (!c || !c.dir || !(c.count > 1)) continue;
      const digits = c.digits || H.digits || 4, ext = c.ext || H.ext || '.webp', cb = typeof c.base === 'string' ? c.base : base;
      const s = c.scruff;
      const sp = px(s);
      const scruff = Array.isArray(s) ? (i) => s[Math.min(i, s.length - 1)] : sp ? () => sp : () => sc0;
      clips[name] = makeClip(name, { count: c.count, fps: c.fps || fps, step: CONFIG.hangFrameStep, loopIn: c.loopIn, loopOut: c.loopOut,
        exitAt: Array.isArray(c.loopWide) ? c.loopWide[1] : c.count - 1,
        url: (i) => cb + c.dir + '/' + String(i).padStart(digits, '0') + ext, scruff, wrapLast: !!(c.wrapLast || H.wrapLast) });   // 素材已经去掉首尾锚帧：最后一帧照常播
    }
    return { kind: 'new', w, h, head, bottom: H.bottom || fb.bottom * h, scale: H.scale, clips,
      pxCss: () => (Number.isFinite(H.scale) && H.scale > 0 ? H.scale * G.rect.width / G.FW : CONFIG.catPupilFrac * G.unit / CONFIG.hangPupilPx) };
  }
  function buildOldSrc(M) {
    const A = CONFIG.hangDir;
    const clip = makeClip('loop', { count: M.hang.n - 1, fps: M.hang.fps, step: CONFIG.hangFrameStep,    // 最后一帧 = 第 0 帧，不要
      url: (i) => A + 'hang/' + String(i).padStart(3, '0') + '.webp', scruff: (i) => M.hang.scruff[i], wrapLast: false });
    return { kind: 'old', w: M.hang.w, h: M.hang.h, head: { x: M.hang.headC[0], y: M.hang.headC[1], rx: M.hang.headRx }, bottom: M.hang.bottom,
      clips: { loop: clip }, pxCss: () => CONFIG.catPupilFrac * G.unit / CONFIG.hangPupilPx };
  }

  // ── 晕着的头在哪（清单里没有每帧的头位置，从透明度量）
  //   在"头那一带"（band：从 y0 往下 bandH 行）里取不透明像素的横向中心 cx，再在 cx ± colHalf 那几列里找最上面一行（耳朵尖）。返回帧像素 {x: cx, y: 最上面那行}
  const trk = { cv: null, ctx: null };
  function headOf(im, o) {
    const k = CONFIG.headTrackScale, W = Math.max(1, Math.round(im.width * k)), H = Math.max(1, Math.round(im.height * k));
    if (!trk.cv) { trk.cv = document.createElement('canvas'); trk.ctx = trk.cv.getContext('2d', { willReadFrequently: true }); }
    trk.cv.width = W; trk.cv.height = H; trk.ctx.clearRect(0, 0, W, H); trk.ctx.drawImage(im, 0, 0, W, H);
    const A = trk.ctx.getImageData(0, 0, W, H).data, on = (x, y) => A[(y * W + x) * 4 + 3] > 128;
    let y0 = Math.max(0, Math.floor((o.y0 != null ? o.y0 : 0) * k));
    if (o.y0 == null) { for (; y0 < H; y0++) { let n = 0; for (let x = 0; x < W; x++) if (on(x, y0)) n++; if (n >= 3) break; } }   // 没给起点：从最上面一行有东西的地方起
    const y1 = Math.min(H, y0 + Math.round(o.bandH * k));
    let sx = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (on(x, y)) { sx += x; n++; }
    if (!n) return null;
    const cx = sx / n, c0 = Math.max(0, Math.floor(cx - o.colHalf * k)), c1 = Math.min(W - 1, Math.ceil(cx + o.colHalf * k));
    let top = y1;
    for (let y = y0; y < y1 && top === y1; y++) for (let x = c0; x <= c1; x++) if (on(x, y)) { top = y; break; }
    return { x: cx / k, y: top / k };
  }
  // 量完一张马上放掉（以前用 <img> 画，解开的整幅图会一直留在内存里，两段片子约 430 MB）；量好的结果记住（同一套素材只量一次）
  const trackMemo = new Map();
  async function trackFrames(urls, o) {
    const key = 'typingcat.track.' + [TC.manifest && TC.manifest.rev, CONFIG.headTrackScale, urls.length, new URL(urls[0], location.href).pathname, JSON.stringify(o)].join('|');
    if (trackMemo.has(key)) return trackMemo.get(key);
    try { const v = JSON.parse(localStorage.getItem(key)); if (Array.isArray(v) && v.length === urls.length) { trackMemo.set(key, v); return v; } } catch (_) {}
    const out = [];
    let bad = 0;
    for (let i = 0; i < urls.length; i++) {
      let im = null;
      try { const ref = window.TCPacks && window.TCPacks.lookup(urls[i]); if (ref) im = await window.TCPacks.bitmap(ref); else { const r = await fetch(urls[i]); if (r.ok) im = await createImageBitmap(await r.blob()); } } catch (_) { im = null; }
      if (disposed) { if (im) im.close(); return out; }
      if (im) { out.push(headOf(im, o)); im.close(); } else { out.push(null); bad++; }
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));             // 别一口气占住主线程
    }
    for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = out[i - 1] || out.find(Boolean) || null;
    if (!bad) { trackMemo.set(key, out); try { localStorage.setItem(key, JSON.stringify(out)); } catch (_) {} }
    if (trk.cv) { trk.cv.width = trk.cv.height = 0; }
    return out;
  }
  const headTrack = { sit: null, sitBusy: false };
  function trackSitDizzy() {
    const a = acts.sit_dizzy;
    if (!CONFIG.headTrack || !a || headTrack.sit || headTrack.sitBusy) return;
    headTrack.sitBusy = true;
    const base = typeof a._base === 'string' ? a._base : assetsBase(null), P = a.pad && a.pad.top > 0 ? a.pad.top : (a._pad && a._pad.top) || 0;
    const FW = (TC.manifest && TC.manifest.width) || 840, FH = (TC.manifest && TC.manifest.height) || 800;
    const urls = []; for (let i = 0; i < a.count; i++) urls.push(new URL(a.dir + '/' + String(i).padStart(4, '0') + '.webp', new URL(base, location.href)).href);
    const hrPx = ((TC.manifest.head && TC.manifest.head.r) || CONFIG.headRFallback) * FW;
    trackFrames(urls, { bandH: hrPx * 1.4, colHalf: hrPx * 0.45 }).then((pts) => {
      // 帧像素（含头顶加高 P 行）→ 基础画面比例坐标
      headTrack.sit = pts.map((p) => (p ? { x: p.x / FW, y: (p.y - P) / FH } : null));
      headTrack.sitBusy = false;
      note('headTrack', { clip: 'sit_dizzy', n: pts.length });
    }).catch(() => { headTrack.sitBusy = false; });
  }
  function trackHangClip(clip, S) {
    if (!CONFIG.headTrack || clip.track || clip.tracking) return;
    clip.tracking = true;
    const sc = clip.scruff(clip.idx[0]);
    trackFrames(clip.idx.map((i) => clip.url(i)), { y0: Math.max(0, sc[1] - 6), bandH: S.head.rx * 2.0, colHalf: S.head.rx * 0.5 }).then((pts) => {
      clip.track = pts; clip.tracking = false; note('headTrack', { clip: clip.name, n: pts.length });
    });
  }

  function loadHang() {
    if (hang.loading) return hang.loading;
    hang.lastUsed = now;                                    // 刚开始下载也算"用过"，60 秒内不扔
    const H = hangManifest();
    hang.loading = (async () => {
      let src;
      const old = async () => { if (otherCat()) throw new Error('这只猫没有吊着的片段，不退回 ' + CONFIG.hangDir); const M = await (await fetch(CONFIG.hangDir + 'meta.json')).json(); hang.meta = M; return buildOldSrc(M); };
      src = H ? buildNewSrc(H) : await old();
      hang.src = src;
      let stale = () => hang.src !== src;                    // 半路被扔掉了（unloadHang），就别再往下载
      const ld = (clip, k) => new Promise((ok) => {
        if (stale() || clip.frames[k]) return ok();
        const im = new Image(); im.onload = () => { clip.frames[k] = im; ok(); }; im.onerror = () => ok(); im.src = clip.url(clip.idx[k]);
      });
      // 先要拎得起来：loop 和 start 的第 0 帧；然后 loop、start 全部，再 struggle、dizzy、别的
      let order = ['loop', 'start', 'struggle', 'dizzy'].filter((n) => src.clips[n]).concat(Object.keys(src.clips).filter((n) => !['loop', 'start', 'struggle', 'dizzy'].includes(n)));
      await Promise.all(order.slice(0, 2).map((n) => ld(src.clips[n], 0)));
      if (src.kind === 'new' && !src.clips.loop.frames[0] && hang.src === src) {     // 新片段的帧载不到：退回老的一条循环（不然就拎不起来了）
        console.warn('[interact] manifest.hang 的帧载不到，退回老的吊着循环');
        note('hangFallback');
        src = await old(); hang.src = src; stale = () => hang.src !== src;
        order = ['loop'];
        await ld(src.clips.loop, 0);
      }
      if (src.kind === 'new' && src.clips.start && !src.clips.start.frames[0]) { delete src.clips.start; order = order.filter((n) => n !== 'start'); note('hangClipMissing', { name: 'start' }); }
      note('hangReady0', { kind: src.kind, clips: order });
      const list = [];
      for (const n of order) list.push([src.clips[n], 0]);                    // 每条的第 0 帧先到（换过去时先有东西画），再一条一条下载
      for (const n of order) for (let k = 1; k < src.clips[n].n; k++) list.push([src.clips[n], k]);
      let q = 0;
      const worker = async () => { while (q < list.length) { const [c, k] = list[q++]; await ld(c, k); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      note('hangReadyAll', { n: list.length + order.length });
      if (src.kind === 'new' && src.clips.dizzy && hang.src === src) trackHangClip(src.clips.dizzy, src);   // 晕的那条：量每帧头在哪
      trackSitDizzy();
      return true;
    })().catch((e) => { console.warn('[interact] 吊着的猫载入失败'); hang.loading = null; });
    return hang.loading;
  }
  function unloadHang() { hang.src = null; hang.loading = null; hang.meta = null; hang.lastUsed = -1e9; note('hangUnload'); }
  function hangReady() {
    const s = hang.src; if (!s) return false;
    return !!(s.clips.loop.frames[0] && (!s.clips.start || s.clips.start.frames[0]));
  }

  function HS() { return hang.src ? hang.src.pxCss() : CONFIG.catPupilFrac * G.unit / CONFIG.hangPupilPx; }   // 吊着的猫：每个视频像素 = 多少 CSS 像素
  function seatScruff() {                                                    // 清单 hang.seat 有就用它（布偶猫 R4：头的圆比橘猫大、后颈离眼睛远，0.85 会让吊着的头低 57 像素）；没有照老数（橘猫）
    const S = TC && TC.manifest && TC.manifest.hang && TC.manifest.hang.seat;
    const up = S && Number.isFinite(S.scruffAboveHead) ? S.scruffAboveHead : CONFIG.scruffAboveHead, dx = S && Number.isFinite(S.scruffDx) ? S.scruffDx : 0;
    return [G.hx + dx * G.hr, G.hy - up * G.hr];
  }

  function pressStart(x, y) {
    if (hang.mode !== 'off' || wand.on || !G || !onCatBody(x, y)) return false;
    if (otherCat() && !hangManifest()) return false;                        // 别的猫没有吊着的片段：拎不起来（不退回橘猫）
    loadHang();
    hang.mode = 'press'; hang.downX = x; hang.downY = y;
    document.documentElement.classList.add('tci-grab');
    return true;
  }
  function pressMove(x, y) {
    const far = CONFIG.liftAny ? Math.hypot(x - hang.downX, y - hang.downY) > CONFIG.liftAnyPx : hang.downY - y > CONFIG.liftPx;
    if (hang.mode === 'press' && far && hangReady()) lift();
  }
  function pressEnd() {
    document.documentElement.classList.remove('tci-grab');
    if (hang.mode === 'press') hang.mode = 'off';
    else if (hang.mode === 'hang') release();
  }

  // 换片段：淡 hangXfadeFrames 帧
  function setHangClip(name, fade, force) {
    const s = hang.src; if (!s) return;
    hang.wantClip = name;
    const w = s.clips[name], c = w && w.frames[0] ? w : s.clips.loop;      // 那条还没下载到（或者清单里没有）：先画平静的循环，到了再换
    if (!c) return;
    if (hang.cur && hang.cur.exiting && !force) return;                      // 挣扎正在播它平静下来的尾巴：播完再换（advanceHangClip 里）
    if (hang.cur && hang.cur.name === c.name && !force) return;
    hang.prev = fade && hang.cur ? { name: hang.cur.name, pos: hang.cur.pos, k: 0, frames: name === 'dizzy' ? CONFIG.dizzyXfadeFrames : CONFIG.hangXfadeFrames } : null;
    hang.cur = { name: c.name, pos: 0 };
    note('hangClip', { name: c.name });
  }
  function setHangState(st) {
    if (hang.state === st) return;
    note('hangState', { from: hang.state, to: st, shake: +hang.shake.toFixed(2), level: hang.level });
    const was = hang.state;
    hang.state = st;
    if (st === 'struggle') stats.struggles++;
    if (was === 'struggle' && st === 'calm' && CONFIG.struggleExitTail && hang.cur && hang.cur.name === 'struggle') {
      const c = hang.src.clips.struggle, end = Math.min(c.n - 1, c.exitAt != null ? c.exitAt : c.n - 1);
      hang.cur.exiting = true; hang.wantClip = 'loop';
      hang.cur.rate = clamp((end - hang.cur.pos) / (CONFIG.struggleTailMs / 1000 * c.fps), 1, CONFIG.struggleTailRate);
      note('hangClipTail', { from: Math.round(hang.cur.pos), rate: +hang.cur.rate.toFixed(2) });
      return;
    }
    if (hang.cur) hang.cur.exiting = false;
    setHangClip({ start: 'start', calm: 'loop', struggle: 'struggle', dizzy: 'dizzy' }[st], true);
  }
  function advanceHangClip(s) {
    const S = hang.src; if (!S || !hang.cur) return;
    const c = S.clips[hang.cur.name];
    hang.cur.pos += s * c.fps * (hang.cur.rate || 1);
    const last = c.wrapLast ? c.n - 1 : c.n;                 // 首尾画面一致时，跳过最后一帧。
    if (hang.cur.exiting) {                                                  // 挣扎平静下来的尾巴：不再循环，播到 exitAt 换成想要的那条
      if (hang.cur.pos >= Math.min(c.n - 1, c.exitAt != null ? c.exitAt : c.n - 1)) { hang.cur.exiting = false; setHangClip(hang.wantClip || 'loop', true, true); }
    } else if (hang.cur.name === 'start' && hang.state === 'start') {
      if (hang.cur.pos >= c.n - 1) { hang.cur.pos = c.n - 1; hang.startDone = true; }
    } else if (c.loopIn != null && c.loopOut != null && c.loopOut > c.loopIn + 1 && hang.cur.name !== 'loop') {
      const p0 = hang.cur.pos - s * c.fps;
      if (p0 < c.loopOut && hang.cur.pos >= c.loopOut) hang.cur.pos = c.loopIn + (hang.cur.pos - c.loopOut);   // 只在"从前面播到 loopOut"时转回去
      else if (hang.cur.pos >= c.n - 1) hang.cur.pos = 0;                   // 已经在循环段后面（尾巴播到一半又挣扎起来）：播完从头再来，不往回跳
    } else if (hang.cur.pos >= last) hang.cur.pos %= Math.max(1, last);
    if (hang.prev) {
      const pc = S.clips[hang.prev.name];
      hang.prev.pos = Math.min(pc.n - 1, hang.prev.pos + s * pc.fps);
      hang.prev.k += s * c.fps / Math.max(1, hang.prev.frames || CONFIG.hangXfadeFrames);
      if (hang.prev.k >= 1) hang.prev = null;
    }
  }
  function dizzyLevel() {
    const extra = hang.revTotal - hang.dizzyRev0, L = CONFIG.dizzyLevelRevs;
    return 1 + (extra >= L[0] ? 1 : 0) + (extra >= L[1] ? 1 : 0);
  }

  function lift() {
    const t = now / 1000;
    stopPet('lift');
    endWandJob();
    if (tired.job && tired.job.name === 'yawn') tired.job.h.stop();
    if (hang.sit && !hang.sit.job.ended) hang.sit.job.h.stop(true);
    hang.sit = null; hang.burst = null; hang.landJob = null;
    hang.mode = 'hang'; hang.t0 = t; hang.grabT = t; hang.grabFrom = seatScruff(); hang.piv = hang.grabFrom.slice();
    hang.th = 0; hang.w = 0; hang.vx = hang.vy = hang.ax = hang.ay = 0; hang.shift = [0, 0];
    hang.rev = []; hang.lastSign = 0; hang.turnTh = 0; hang.dizzy = false; hang.starsUntil = 0; hang.lastShake = t;
    hang.shake = 0; hang.calmSince = null; hang.revTotal = 0; hang.dizzyRev0 = 0; hang.level = 0; hang.startDone = false;
    hang.cur = null; hang.prev = null; hang.state = '';
    TC.setCatVisible(false); hang.shownCat = false;
    if (isNewHang() && hang.src.clips.start) setHangState('start'); else setHangState('calm');
    stats.lifts++; note('lift', { kind: hang.src && hang.src.kind });
    ovDirty = true;
  }
  function release() {
    const t = now / 1000;
    hang.mode = 'drop'; hang.drop = { t, from: hang.piv.slice(), th: hang.th };
    note('release', { dizzy: hang.dizzy, level: hang.level, state: hang.state });
  }

  // 落地：晕的坐着晕（sit_dizzy），没晕的抖抖毛（land）；清单里没有就照老做法（晕的星星再转 2 秒）
  function landAct() {
    if (hang.dizzy && has('sit_dizzy')) {
      const a = acts.sit_dizzy, lv = clamp(hang.level || 1, 1, 3);
      const shakeAt = Number.isFinite(a.shakeAt) ? a.shakeAt : Math.round(a.count * 0.68);
      const clearAt = Number.isFinite(a.clearAt) ? a.clearAt : Math.round(a.count * 0.86);
      const from = Math.round(shakeAt * CONFIG.sitDizzyFrom[lv - 1]);
      // blockTypingUntil：播放器只挡到 clearAt；老播放器不认它，就看 blockTyping 整条挡，过了 clearAt 由 onKey 里 stop(true) 让路
      const job = play('sit_dizzy', { from, blockTyping: true, blockTypingUntil: clearAt, priority: CONFIG.prio.sitDizzy }, (j) => {
        const S = hang.sit; if (!S || S.job !== j) return;
        if (j.refused) { stats.sitDizzy--; hang.sit = null; hang.starsUntil = now / 1000 + CONFIG.starsAfterDropS; note('sitDizzyRefused', { reason: j.reason }); return; }
        if (!S.burst) burstStars();                                        // 被打断（比如又被拎起）、没甩到头：星星也散掉
        note('sitDizzyEnd', { reason: j.reason });
        hang.sit = null;
      });
      if (job) {
        hang.sit = { job, level: lv, shakeAt, clearAt, from, burst: false, cleared: false, yielded: false, t0: now };
        stats.sitDizzy++;
        note('sitDizzy', { level: lv, from, shakeAt, clearAt });
        return 'sit';
      }
      return null;
    }
    if (!hang.dizzy && has('land')) {
      const job = play('land', { priority: CONFIG.prio.land }, (j) => { if (hang.landJob === j) hang.landJob = null; if (j.refused) stats.lands--; note('landEnd', { reason: j.reason }); });
      if (job) { hang.landJob = job; stats.lands++; note('land'); return 'land'; }
    }
    return null;
  }
  function sitStep() {
    const S = hang.sit; if (!S || S.job.ended) return;
    let f = null; try { f = S.job.h.frame(); } catch (_) {}
    if (f == null) return;
    if (!S.burst && f >= S.shakeAt) burstStars();
    if (!S.cleared && f >= S.clearAt) { S.cleared = true; note('sitDizzyClear', { f }); }
  }
  // 甩头那一下：星星四散飞出、starBurstMs 淡掉
  function burstStars() {
    const S = hang.sit; if (S) S.burst = true;
    if (!G || !G.head) return;
    const n = CONFIG.starCounts[clamp((S ? S.level : hang.level) || 1, 1, 3) - 1], c = sitStarsCenter(now / 1000), stars = [];
    const ph = (now / 1000 / CONFIG.starSpinS) * 2 * Math.PI;
    for (let i = 0; i < n; i++) {
      const a = ph + i * 2 * Math.PI / n, cx = Math.cos(a), sy = Math.sin(a);
      stars.push({ x: c.x + cx * G.hr * 0.95, y: c.y + sy * G.hr * 0.2, vx: cx * CONFIG.starBurstSpeed * G.hr, vy: (sy * 0.4 - 0.6) * CONFIG.starBurstSpeed * G.hr });
    }
    hang.burst = { t0: now, stars, size: G.hr * 0.2 };
    stats.starBursts++;
    note('starBurst', { n });
  }
  function sitStarsCenter(t) {
    // 有量出来的每帧头顶（sit_dizzy 正在播）就跟着它；没有就按坐着的头往上、左右摇（第二批第一版的画法）
    const S = hang.sit, tr = headTrack.sit;
    let f = null; if (S && tr) { try { f = S.job.h.frame(); } catch (_) {} }
    let want;
    if (f != null && tr[f]) { const p = toCss(tr[f]); want = { x: p.x, y: p.y - G.hr * 0.12 }; }
    else { const top = seatScruff(), sway = Math.sin(t * 2 * Math.PI / CONFIG.starSwayS) * CONFIG.starSwayFrac * G.hr; want = { x: top[0] + sway, y: top[1] - G.hr * 0.25 }; }
    const sm = hang.sitSm;
    if (!sm || !S || sm.job !== S.job) { hang.sitSm = { x: want.x, y: want.y, job: S && S.job, t: now }; return want; }
    const a = Math.min(1, Math.max(0, now - sm.t) / CONFIG.headTrackSmoothMs); sm.t = now;
    sm.x += (want.x - sm.x) * a; sm.y += (want.y - sm.y) * a;
    return { x: sm.x, y: sm.y };
  }

  function hangStep(dt) {
    const t = now / 1000, s = dt / 1000;
    if (hang.mode === 'off' && hang.loading && now - hang.lastUsed > CONFIG.hangUnloadS * 1000) unloadHang();
    if (hang.mode === 'hang') {
      hang.lastUsed = now;
      const S = hang.src, hs = HS(), nw = isNewHang();
      const k = Math.min(1, (t - hang.grabT) / CONFIG.grabEaseS), e = k * k * (3 - 2 * k);   // 先慢后快再慢（原来是一下就到的 ease-out）
      const tx = hang.grabFrom[0] + (ptr.x - hang.grabFrom[0]) * e, ty = hang.grabFrom[1] + (ptr.y - hang.grabFrom[1]) * e;
      const prev = hang.piv || [tx, ty]; hang.piv = [tx, ty];
      const sx = hang.shift[0] * 0.5, sy = hang.shift[1] * 0.5; hang.shift[0] -= sx; hang.shift[1] -= sy;   // 窗口挪的也算手在动（分几帧算进去，抹掉两边钟对不齐的抖）
      const vx = (tx - prev[0] + sx) / s, vy = (ty - prev[1] + sy) / s, a = CONFIG.accelSmooth;
      const axr = (vx - hang.vx) / s, ayr = (vy - hang.vy) / s; hang.vx = vx; hang.vy = vy;
      hang.ax += (axr - hang.ax) * a; hang.ay += (ayr - hang.ay) * a;
      // 晃劲：手（后颈）速度的平滑值，画面宽 / 秒（刚拎起那一下的缓动不算）
      if (k >= 1) hang.shake += (Math.hypot(vx, vy) / G.unit - hang.shake) * (1 - Math.exp(-s / CONFIG.shakeTauS));
      // 钟摆：L θ'' = −(g − a_y) sin θ − a_x cos θ。晕了（新片段时）收着摆：阻尼大一点、手的加速度打折、最大角度收小
      const soft = nw && hang.dizzy;
      const L = CONFIG.comFrac * S.bottom * hs, w0 = 2 * Math.PI / (CONFIG.periodS * (soft ? CONFIG.dizzyPeriodMul : 1)), g = w0 * w0 * L;
      const damp = CONFIG.damping * (soft ? CONFIG.dizzyDampMul : 1), am = soft ? CONFIG.dizzyAccelMul : 1;
      const kd = soft ? clamp((t - (hang.dizzyT || t)) / 0.5, 0, 1) : 0;
      const sub = 4, h = s / sub, mx = (CONFIG.maxDeg + (CONFIG.dizzyMaxDeg - CONFIG.maxDeg) * kd) * Math.PI / 180;
      for (let i = 0; i < sub; i++) {
        const acc = (-(g - hang.ay * am) * Math.sin(hang.th) - hang.ax * am * Math.cos(hang.th)) / L - damp * hang.w;
        hang.w += acc * h; hang.th += hang.w * h;
        if (hang.th > mx) { hang.th = mx; if (hang.w > 0) hang.w = 0; }
        if (hang.th < -mx) { hang.th = -mx; if (hang.w < 0) hang.w = 0; }
      }
      const sg = Math.sign(hang.w), minA = CONFIG.dizzyMinDeg * Math.PI / 180;
      if (sg && hang.lastSign && sg !== hang.lastSign) {
        if (Math.abs(hang.th - hang.turnTh) > minA) { hang.rev.push(t); hang.lastShake = t; if (!hang.dizzy || hang.shake >= CONFIG.levelMinShake) hang.revTotal++; }
        hang.turnTh = hang.th;
      }
      if (sg) hang.lastSign = sg;
      hang.rev = hang.rev.filter((x) => t - x < CONFIG.dizzyWindowS);
      if (hang.rev.length >= CONFIG.dizzyReversals && !hang.dizzy) { hang.dizzy = true; hang.dizzyT = t; hang.dizzyRev0 = hang.revTotal; stats.dizzy++; note('dizzy'); }
      if (hang.dizzy) {
        const lv = dizzyLevel();
        if (lv !== hang.level) { hang.level = lv; note('dizzyLevel', { level: lv }); }
      }
      if (!nw && hang.dizzy && t - hang.lastShake > CONFIG.dizzyCalmS) { hang.dizzy = false; note('calm'); }   // 老做法：不晃 4 秒就不晕了
      // 新片段：几种状态之间切换（晕了就一直晕，不回平静）
      if (nw) {
        const sinceLift = now - hang.t0 * 1000;
        let st = hang.state;
        if (st === 'start' && !hang.startDone && sinceLift < CONFIG.startMinMs) st = 'start';
        else if (hang.dizzy) st = 'dizzy';
        else if (hang.shake >= CONFIG.struggleOn) { st = 'struggle'; hang.calmSince = null; }
        else if (st === 'struggle') {
          if (hang.shake < CONFIG.struggleOff) { if (hang.calmSince == null) hang.calmSince = now; if (now - hang.calmSince >= CONFIG.struggleCalmMs) st = 'calm'; }
          else hang.calmSince = null;
        } else if (st === 'start' && hang.startDone) st = 'calm';
        setHangState(st);
      }
      if (hang.wantClip && hang.cur && !hang.cur.exiting && hang.cur.name !== hang.wantClip && S.clips[hang.wantClip] && S.clips[hang.wantClip].frames[0]) setHangClip(hang.wantClip, true);
      advanceHangClip(s);
      ovDirty = true;
    } else if (hang.mode === 'drop') {
      hang.lastUsed = now;
      advanceHangClip(s);
      const k = (t - hang.drop.t) / CONFIG.dropS;
      if (!hang.shownCat && k >= 1 - CONFIG.fadeS / CONFIG.dropS) {
        TC.setCatVisible(true, { bounce: true }); hang.shownCat = true;
        hang.landed = landAct();                                           // 猫一露出来就开始播，淡入和压扁回弹一起
      }
      if (k >= 1) {
        hang.mode = 'off'; hang.piv = null; stats.drops++;
        if (hang.dizzy && hang.landed !== 'sit') hang.starsUntil = t + CONFIG.starsAfterDropS; else hang.starsUntil = 0;
        hang.dizzy = false;
        note('landed', { stars: hang.starsUntil > 0, act: hang.landed || null });
      }
      ovDirty = true;
    } else if (t < hang.starsUntil) ovDirty = true;
    sitStep();
  }

  // ───────────────────────── 画 ─────────────────────────
  function drawStars(t, cx, cy, rx, ry, size, alpha, n) {
    n = n || CONFIG.starCount;
    const ph = (t / CONFIG.starSpinS) * 2 * Math.PI;
    const pts = [];
    for (let i = 0; i < n; i++) { const a = ph + i * 2 * Math.PI / n; pts.push([Math.cos(a), Math.sin(a)]); }
    pts.sort((p, q) => p[1] - q[1]);
    for (const [c, s] of pts) {
      const depth = (s + 1) / 2, r = size * (0.7 + 0.45 * depth);
      starAt(cx + c * rx, cy + s * ry, r, ph * 1.5, alpha * (0.55 + 0.45 * depth));
    }
  }
  function starAt(x, y, r, rot, alpha) {
    octx.save(); octx.globalAlpha = alpha;
    octx.translate(x, y); octx.rotate(rot);
    octx.beginPath();
    for (let k = 0; k < 10; k++) { const rr = k % 2 ? r * 0.45 : r, a = -Math.PI / 2 + k * Math.PI / 5; octx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    octx.closePath(); octx.fillStyle = '#ffd84a'; octx.fill(); octx.lineWidth = Math.max(1, r * 0.14); octx.strokeStyle = '#c98a12'; octx.stroke();
    octx.restore();
  }
  const starN = () => CONFIG.starCounts[clamp(hang.level || 1, 1, 3) - 1];

  // 片段里第 pos 个用到的帧：没载到就往回找最近载到的，再没有用 loop 的第 0 帧
  function clipImage(name, pos) {
    const S = hang.src, c = S.clips[name] || S.clips.loop;
    let k = clamp(Math.floor(pos), 0, c.n - 1);
    for (let j = 0; j < c.n; j++) { const kk = (k - j + c.n) % c.n; if (c.frames[kk]) return { c, k: kk, im: c.frames[kk] }; }
    const L = S.clips.loop; return L.frames[0] ? { c: L, k: 0, im: L.frames[0] } : null;
  }
  function drawHang(t, piv, th, alpha, scale) {
    const S = hang.src; if (!S || !hang.cur) return;
    hang.lastDrawDt = Math.max(1, now - (hang.lastDrawAt || now - 16)); hang.lastDrawAt = now;
    const hs = HS() * scale;
    const one = (name, pos, a) => {
      const r = clipImage(name, pos); if (!r) return null;
      const sc = r.c.scruff(r.c.idx[r.k]);
      octx.globalAlpha = a;
      octx.drawImage(r.im, -sc[0] * hs, -sc[1] * hs, S.w * hs, S.h * hs);
      return { sc, c: r.c, k: r.k };
    };
    octx.save();
    octx.translate(piv[0], piv[1]); octx.rotate(-th);
    const main = one(hang.cur.name, hang.cur.pos, alpha);
    if (hang.prev) one(hang.prev.name, hang.prev.pos, alpha * (1 - hang.prev.k));   // 上一条淡出
    if (main && hang.dizzy) {
      const hc = S.head, sc = main.sc;
      // 有量出来的头顶就跟着它（耳朵尖往上 10 像素）；没有就用清单的头中心往上 95（第一批的画法）
      const tr = main.c.track && main.c.track[main.k];
      let sx = hc.x, sy = hc.y - 95;
      if (tr) { sx = tr.x; sy = tr.y - 10; }
      const sm = hang.starSm || (hang.starSm = { x: sx, y: sy }), a = Math.min(1, (hang.lastDrawDt || 16) / CONFIG.headTrackSmoothMs);
      sm.x += (sx - sm.x) * a; sm.y += (sy - sm.y) * a;
      drawStars(t, (sm.x - sc[0]) * hs, (sm.y - sc[1]) * hs, hc.rx * hs, 22 * hs, 13 * hs * 1.6, alpha, starN());
    }
    octx.restore();
  }

  function drawWand() {
    const U = G.unit, P = wand.pts, g = wand.grip, tp = wand.tip;
    // 棒子
    octx.lineCap = 'round';
    octx.strokeStyle = '#7a4a22'; octx.lineWidth = Math.max(3, U * 0.018);
    octx.beginPath(); octx.moveTo(g.x, g.y); octx.lineTo(tp.x, tp.y); octx.stroke();
    octx.strokeStyle = '#3d2614'; octx.lineWidth = Math.max(5, U * 0.03);   // 把手
    const hx = g.x + (tp.x - g.x) * 0.22, hy = g.y + (tp.y - g.y) * 0.22;
    octx.beginPath(); octx.moveTo(g.x, g.y); octx.lineTo(hx, hy); octx.stroke();
    // 绳子
    octx.strokeStyle = 'rgba(70,60,50,.85)'; octx.lineWidth = Math.max(1, U * 0.004);
    const hj = wand.job && wand.job.hold;
    if (wand.pin && wand.pin.hold && hj && hj.taut) {
      // 被按住、绳子绷直：画成直线，中间轻轻抖
      const e = wand.pin.pt, mx = (tp.x + e.x) / 2, my = (tp.y + e.y) / 2, L = Math.hypot(e.x - tp.x, e.y - tp.y) || 1;
      const nx = -(e.y - tp.y) / L, ny = (e.x - tp.x) / L, j = Math.sin(now / 22) * CONFIG.holdRopeShake * U;
      octx.beginPath(); octx.moveTo(tp.x, tp.y); octx.quadraticCurveTo(mx + nx * j * 2, my + ny * j * 2, e.x, e.y); octx.stroke();
    } else {
      octx.beginPath(); octx.moveTo(P[0].x, P[0].y);
      for (let i = 1; i < P.length - 1; i++) { const mx = (P[i].x + P[i + 1].x) / 2, my = (P[i].y + P[i + 1].y) / 2; octx.quadraticCurveTo(P[i].x, P[i].y, mx, my); }
      octx.lineTo(P[P.length - 1].x, P[P.length - 1].y); octx.stroke();
    }
    if (wand.pin && wand.pin.hidden) return;                               // 羽毛藏在爪下：只露出绳子
    // 羽毛：顺着最后一段绳子往下挂
    const a = P[P.length - 2], b = P[P.length - 1];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const L = U * 0.11;
    octx.save(); octx.translate(b.x, b.y); octx.rotate(ang);
    const cols = ['#e2557a', '#f29bb4', '#3ab0a6'];
    for (let i = 0; i < 3; i++) {
      octx.save(); octx.rotate((i - 1) * 0.28);
      octx.fillStyle = cols[i];
      octx.beginPath(); octx.ellipse(L * 0.5, 0, L * 0.55, L * 0.16, 0, 0, Math.PI * 2); octx.fill();
      octx.strokeStyle = 'rgba(255,255,255,.55)'; octx.lineWidth = 1;
      octx.beginPath(); octx.moveTo(L * 0.05, 0); octx.lineTo(L * 0.95, 0); octx.stroke();
      octx.restore();
    }
    octx.fillStyle = '#d8a520'; octx.beginPath(); octx.arc(0, 0, Math.max(2, U * 0.012), 0, Math.PI * 2); octx.fill();
    octx.restore();
  }
  function drawPops() {
    const U = G.unit;
    wand.pops = wand.pops.filter((p) => now - p.t < CONFIG.popMs);
    for (const p of wand.pops) {
      const k = (now - p.t) / CONFIG.popMs;
      octx.save(); octx.globalAlpha = 1 - k;
      octx.strokeStyle = '#ffb000'; octx.lineWidth = Math.max(2, U * 0.008);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, r0 = U * (0.02 + 0.05 * k), r1 = U * (0.05 + 0.08 * k);
        octx.beginPath(); octx.moveTo(p.at.x + Math.cos(a) * r0, p.at.y + Math.sin(a) * r0); octx.lineTo(p.at.x + Math.cos(a) * r1, p.at.y + Math.sin(a) * r1); octx.stroke();
      }
      octx.fillStyle = '#c0392b'; octx.font = `bold ${Math.round(U * 0.06)}px -apple-system, "PingFang SC", sans-serif`;
      octx.fillText(window.TCI18n.t('smack'), p.at.x + U * 0.04, p.at.y - U * 0.04 - U * 0.05 * k);
      octx.restore();
    }
    // 小毛：往下飘、转、淡掉
    wand.fluff = wand.fluff.filter((f) => now - f.t0 < CONFIG.fluffMs);
    for (const f of wand.fluff) {
      const s = (now - f.t0) / 1000, k = (now - f.t0) / CONFIG.fluffMs;
      const x = f.x + f.vx * s, y = f.y + f.vy * s + 0.6 * U * s * s;
      octx.save(); octx.globalAlpha = 1 - k; octx.translate(x, y); octx.rotate(f.rot + f.vr * s);
      octx.fillStyle = f.col; octx.beginPath(); octx.ellipse(0, 0, f.len, f.len * 0.28, 0, 0, Math.PI * 2); octx.fill();
      octx.restore();
    }
  }
  // 坐着晕：星星绕着头转、跟着身子左右摇；甩头时四散
  function drawSitStars(t) {
    const S = hang.sit;
    if (S && !S.burst && G.head) {
      const c = sitStarsCenter(t), a = Math.min(1, (now - S.t0) / 150);
      drawStars(t, c.x, c.y, G.hr * 0.95, G.hr * 0.2, G.hr * 0.2, a, CONFIG.starCounts[S.level - 1]);
    }
    const B = hang.burst;
    if (B) {
      const k = (now - B.t0) / CONFIG.starBurstMs;
      if (k >= 1) { hang.burst = null; return; }
      const s = (now - B.t0) / 1000;
      for (const st of B.stars) starAt(st.x + st.vx * s, st.y + st.vy * s, B.size * (1 + 0.3 * k), t * 9, 1 - k);
    }
  }

  // 调试：把判定用的范围画出来（网址 ?debug=zones 或 __interact.zones(true)）：头的两个圆、身子、键盘那片、三个扑的最高点和够得着的圈
  let showZones = params.get('debug') === 'zones';
  function drawZones() {
    if (!G || !G.head) return;
    const U = G.unit;
    octx.save(); octx.lineWidth = 1.5; octx.setLineDash([5, 4]);
    octx.strokeStyle = 'rgba(220,60,40,.8)'; octx.beginPath(); octx.arc(G.hx, G.hy, G.hr, 0, 7); octx.stroke();
    octx.strokeStyle = 'rgba(220,60,160,.8)'; octx.beginPath(); octx.arc(G.nx, G.ny, G.nr, 0, 7); octx.stroke();
    octx.strokeStyle = 'rgba(40,120,220,.8)'; octx.beginPath(); octx.ellipse(G.hx, G.hy + CONFIG.bodyDy * G.hr, CONFIG.bodyRx * G.hr, CONFIG.bodyRy * G.hr, 0, 0, 7); octx.stroke();
    const q = quad();
    if (q) {
      octx.strokeStyle = 'rgba(40,160,80,.9)'; octx.beginPath(); q.forEach((p, i) => { const c = toCss({ x: p[0], y: p[1] }); i ? octx.lineTo(c.x, c.y) : octx.moveTo(c.x, c.y); }); octx.closePath(); octx.stroke();
    }
    octx.setLineDash([]);
    for (const c of airList()) {
      const p = toCss(c.peak);
      octx.strokeStyle = 'rgba(230,140,0,.9)'; octx.beginPath(); octx.arc(p.x, p.y, CONFIG.reach * U, 0, 7); octx.stroke();
      octx.strokeStyle = 'rgba(230,0,60,.9)'; octx.beginPath(); octx.arc(p.x, p.y, CONFIG.hitDist * U, 0, 7); octx.stroke();
      octx.fillStyle = 'rgba(230,0,60,.9)'; octx.beginPath(); octx.arc(p.x, p.y, 3, 0, 7); octx.fill();
      octx.font = '11px sans-serif'; octx.fillText(c.name, p.x + 5, p.y - 5);
    }
    const s = seatScruff(); octx.fillStyle = 'rgba(40,120,220,.9)'; octx.beginPath(); octx.arc(s[0], s[1], 3, 0, 7); octx.fill();
    octx.restore();
  }

  function draw() {
    const t = now / 1000;
    const busy = showZones || wand.on || hang.mode === 'hang' || hang.mode === 'drop' || t < hang.starsUntil || wand.pops.length || wand.fluff.length || hang.sit || hang.burst;
    if (!busy && !ovDirty) return;
    octx.setTransform(DPR, 0, 0, DPR, 0, 0);
    octx.clearRect(0, 0, OW, OH);
    ovDirty = !!busy;
    if (!G) return;
    octx.imageSmoothingQuality = 'high';
    if (hang.mode === 'hang') drawHang(t, hang.piv, hang.th, 1, 1);
    else if (hang.mode === 'drop') {
      const k = Math.min(1, (t - hang.drop.t) / CONFIG.dropS), e = k * k;
      const to = seatScruff();
      const piv = [hang.drop.from[0] + (to[0] - hang.drop.from[0]) * e, hang.drop.from[1] + (to[1] - hang.drop.from[1]) * e];
      const fade = clamp((k - (1 - CONFIG.fadeS / CONFIG.dropS)) / (CONFIG.fadeS / CONFIG.dropS), 0, 1);
      drawHang(t, piv, hang.drop.th * (1 - e), 1 - fade, 1 - 0.25 * e);
    } else if (t < hang.starsUntil && G.head) {
      const a = Math.min(1, (hang.starsUntil - t) / 0.4), top = seatScruff();
      drawStars(t, top[0], top[1] - G.hr * 0.25, G.hr * 0.95, G.hr * 0.2, G.hr * 0.2, a, starN());
    }
    if (G.head && (hang.sit || hang.burst)) drawSitStars(t);
    if (wand.on && wand.pts.length) drawWand();
    drawPops();
    if (showZones) drawZones();
  }

  // ───────────────────────── 鼠标 ─────────────────────────
  const input = {
    move(x, y) {
      const x0 = ptr.x, y0 = ptr.y;
      ptr.x = x; ptr.y = y;
      if (!G || blocked) return; // 过场 T2：过场状态里猫不接鼠标
      if (x0 > -1e3) petMove(x0, y0, x, y);
      if (hang.mode === 'press') pressMove(x, y);
      // 光标
      const html = document.documentElement;
      const overHead = !wand.on && hang.mode === 'off' && has('pet') && inHead(x, y, CONFIG.petHeadMargin);
      const oh = has('pet') && inHead(x, y, CONFIG.petLeaveMargin);
      if (oh !== overHeadNow()) { setOverHead(oh); }
      const overBody = !wand.on && hang.mode === 'off' && !overHead && !(otherCat() && !hangManifest()) && onCatBody(x, y);   // 别的猫拎不起来：不出手形光标、不下载
      html.classList.toggle('tci-hand', overHead || overBody);
      if ((overHead || overBody) && !hang.loading) loadHang();      // 第一次放到猫身上才下载吊着的猫
    },
    down(x, y) { ptr.down = true; ptr.x = x; ptr.y = y; if (!G || blocked) return false; return pressStart(x, y); },
    up() { ptr.down = false; pressEnd(); }
  };

  function wireDom() {
    window.addEventListener('pointermove', (e) => input.move(e.clientX, e.clientY), { passive: true });
    window.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('button, .toolbar, textarea, input')) { ptr.down = true; return; }
      if (input.down(e.clientX, e.clientY)) { e.preventDefault(); try { e.target.setPointerCapture(e.pointerId); } catch (_) {} }
    });
    window.addEventListener('pointerup', () => input.up());
    window.addEventListener('pointercancel', () => input.up());
    window.addEventListener('blur', () => input.up());
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wand.on) setWand(false); });
    window.addEventListener('resize', ovResize);
  }

  // ───────────────────────── 每帧 ─────────────────────────
  function step(dt) {
    dt = Math.max(0, Math.min(100, dt));
    now += dt;
    readGeom();
    wandStep(dt);
    petStep();
    tiredStep(dt);
    hangStep(dt);
    soundStep();
    draw();
  }
  // 钟：有播放器的 'frame' 事件就跟它走（它带播放器的钟，虚拟时间步进时也发）；100 毫秒内等不到 'frame' 才退回自己的 rAF。
  let prevMs = 0, lastFrameEvMs = -1e9, framesSeen = 0;
  function onFrame(ev) {
    lastFrameEvMs = performance.now(); framesSeen++;
    const dt = ev && Number.isFinite(ev.dt) ? ev.dt : 16.7;
    if (dt > 0) step(dt);
  }
  function driven() { return performance.now() - lastFrameEvMs < CONFIG.frameWaitMs; }
  function raf(ms) {
    if (disposed) return; // 布偶猫 R5：收尾以后不再要下一帧
    requestAnimationFrame(raf);
    const dt = prevMs ? ms - prevMs : 16.7; prevMs = ms;
    if (manualMode || driven()) return;
    step(dt);
  }

  // ───────────────────────── 启动 ─────────────────────────
  async function waitTC() {
    for (let i = 0; i < 400 && !window.TC; i++) await new Promise((r) => setTimeout(r, 25));
    if (!window.TC) throw new Error('没有 window.TC（播放器没给接口）');
    return window.TC;
  }
  async function init() {
    TC = await waitTC();
    await TC.ready;
    acts = (TC.manifest && TC.manifest.acts) || {};
    document.body.appendChild(ov); ovResize();
    readGeom();
    makeWandButton();
    TC.on('key', onKey);
    TC.on('frame', onFrame);
    TC.on('tapLand', () => { if (wand.job && wand.job.kind === 'tap') wand.job.landed = true; });
    wireDom();
    note('ready', { acts: Object.keys(acts), slow: SLOW });
    requestAnimationFrame(raf);
  }
  const READY = init().catch((e) => console.warn('[interact] 互动层初始化失败'));
  // 过场 T2：过场状态（播放器的 __tc.clipState 调）：逗猫棒放下、摸头 / 按住停掉、手形光标去掉、逗猫棒按钮置灰；鼠标不再碰猫。off 时恢复
  let blocked = false;
  function block(on) {
    blocked = !!on;
    if (blocked) {
      try { setWand(false); } catch (_) {}
      try { stopPet('clip'); } catch (_) {}
      try { pressEnd(); } catch (_) {}
      document.documentElement.classList.remove('tci-hand', 'tci-grab');
    }
    if (wandBtn) wandBtn.disabled = blocked;
    return blocked;
  }
  // 布偶猫 R5：收尾（外壳页换猫时，旧页的 __tc.dispose() 会调它）：逗猫棒放下、停自己的循环、不再听播放器、吊着的那套帧和量头用的画布都放掉
  let disposed = false;
  function dispose() {
    if (disposed) return false;
    disposed = true; manualMode = true;
    try { setWand(false); } catch (_) {}
    if (pet.job) purrOff();
    try { if (TC) { TC.off('key', onKey); TC.off('frame', onFrame); } } catch (_) {}
    if (hang.src) { for (const c of Object.values(hang.src.clips || {})) if (c && c.frames) c.frames.length = 0; }
    unloadHang();
    headTrack.sit = null;
    if (trk.cv) { trk.cv.width = trk.cv.height = 0; trk.cv = null; trk.ctx = null; }
    ov.width = ov.height = 0; ov.remove();
    return true;
  }

  // ───────────────────────── 给自测、调试用 ─────────────────────────
  window.__interact = {
    CONFIG, stats, events, input,
    ready: READY, dispose, disposed: () => disposed, // 布偶猫 R5
    block, blocked: () => blocked, // 过场 T2
    zones(on) { showZones = !!on; ovDirty = true; draw(); },
    step, manual(on) { manualMode = !!on; }, now: () => now, driven: () => framesSeen > 0 && (manualMode || driven()), framesSeen: () => framesSeen,
    setWand, get wand() { return wand; }, get pet() { return pet; }, get tired() { return tired; }, get hang() { return hang; },
    featherFrame: () => featherFrame(), featherCss: () => featherCss(),
    geom: () => G, onCatBody: (x, y) => onCatBody(x, y), inHead: (x, y, m = 1) => inHead(x, y, m),
    seatScruff: () => seatScruff(), loadHang, unloadHang, hangReady: () => hangReady(), hangScale: () => HS(),
    // 吊着的猫现在用的什么：来源、头、后颈（第 0 帧）、换算（自测和核对素材用）
    hangInfo() {
      const S = hang.src; if (!S) return null;
      const L = S.clips.loop;
      return { kind: S.kind, clips: Object.keys(S.clips), head: [S.head.x, S.head.y], headRx: S.head.rx, headGuessed: !!S.head.guessed, scruff0: L.scruff(L.idx[0]), w: S.w, h: S.h, bottom: S.bottom, pxCss: S.pxCss(),
        cur: hang.cur && { ...hang.cur }, prev: hang.prev && { ...hang.prev }, state: hang.state, shake: hang.shake, level: hang.level, revTotal: hang.revTotal };
    },
    headTrack: () => ({ sit: headTrack.sit, hangDizzy: hang.src && hang.src.clips.dizzy ? hang.src.clips.dizzy.track || null : null }),
    airList: () => airList(), tapTarget: (F) => tapTarget(F), chatterCond: (F) => chatterCond(F), avgSpeed: () => avgSpeed(), holdInfo: () => holdInfo(),
    reset() {
      setWand(false); stopPet('reset'); pressEnd();
      if (hang.sit && !hang.sit.job.ended) hang.sit.job.h.stop(true);
      if (hang.landJob && !hang.landJob.ended) hang.landJob.h.stop(true);
      hang.sit = null; hang.burst = null; hang.landJob = null; hang.cur = null; hang.prev = null; hang.state = 'calm'; hang.dizzy = false; hang.level = 0;
      if (hang.mode !== 'off') { hang.mode = 'off'; hang.piv = null; TC.setCatVisible(true); }
      tired.work = 0; tired.armed = CONFIG.yawnAt.map(() => true); tired.pendingYawn = false; tired.hissArmed = true;
      lastKeyAt = -1e9; events.length = 0; Object.keys(stats).forEach((k) => (stats[k] = 0));
      hang.starsUntil = 0; wand.debugFeather = null; wand.pops = []; wand.fluff = []; pet.path = [];
      wand.excite = 0; wand.stillChains = 0; wand.bored = false; wand.slowSince = null; wand.highSince = null; wand.chainPick = null; wand.chainForce = false; wand.path = [];
      if (wand.yawnJob && !wand.yawnJob.ended) wand.yawnJob.h.stop(true);
      wand.yawnJob = null;
      overHead = false; holdState = null; syncHold();
    }
  };
})();
