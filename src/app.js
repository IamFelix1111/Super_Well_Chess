(function () {
  'use strict';

  const Game = window.SuperWellChess;
  const Chain = window.SuperWellChain;
  const Layout = window.SuperWellLayout;
  const Render = window.SuperWellRender;
  const I18n = window.SuperWellI18n;
  const Tutorial = window.SuperWellTutorial;
  const AI = window.SuperWellAI;
  const Settings = window.SuperWellSettings;
  const Certainty = window.SuperWellCertainty;
  const api = hasApi(window.electronAPI) ? window.electronAPI : null;

  // 设置里有哪几项、默认值是什么，与桌面版的主进程共用一份
  const DEFAULT_SETTINGS = Settings.DEFAULT_SETTINGS;
  const STORAGE_KEY = 'super-well-chess.settings';
  // 只剩一个合法位置时，棋子闪烁三下（亮、灭、亮、灭、亮）后自动落子
  const BLINK_STEPS = 5;
  const BLINK_INTERVAL = 200;
  // 两帧之间隔了这么久，说明页面中途不可见：恢复后从头再闪
  const BLINK_RESUME_GAP = 500;
  // 系统要求减少动效时不闪烁，静止显示片刻再落子
  const STILL_HOLD = 600;
  // 信息区的文字最多伸进两侧间距里的部分，占间距的多少
  const FIT_SPILL = 0.8;
  // 规则引导快进时，一手与下一手之间隔的时间
  const FAST_INTERVAL = 150;
  // 电脑从轮到它到落子至少隔这么久（1 秒）：算得快也看得出它想了一步，它连着下两手时也来得及看清前一手
  const THINKING_DELAY = 1000;
  // 窗口窄时工具栏按档收紧（样式表里 #toolbar[data-compact] 的一到四档）：放得下就不再收
  const COMPACT_LEVELS = 4;
  // 剩余的常规空格不超过这么多格时，才把之后所有能走到的局面都算一遍，给出必然的结果
  // （再早的局面算不完，只显示规则直接看得出的那部分）。每多两个空格，能走到的局面约是原来的三倍：
  // 剩 20 格时一局里十之六七算得完，再往上多半算不完，白算一遍
  const CERTAIN_FREE = 20;
  // 必然的结果分片算：每片最多走这么多步（几毫秒）。一片花的时间长了（慢的机器上）stepCertainty 会把片减半，
  // 片与片之间等界面闲下来（这一帧画完了、暂时没有别的事）再算下一片
  const CERTAIN_SLICE = 400;
  // 此刻每片最多走多少步：按上一片花的时间增减，最多 CERTAIN_SLICE。先用小片试：慢的机器上第一片也不至于太久
  let certainSlice = Math.min(100, CERTAIN_SLICE);
  // 排下一片：浏览器觉得界面闲下来了才调用（至多等 CERTAIN_IDLE 毫秒）；没有这个机制的浏览器用定时器让出一拍
  const CERTAIN_IDLE = 200;
  const idle = window.requestIdleCallback
    ? {
      request: (callback) => window.requestIdleCallback(callback, { timeout: CERTAIN_IDLE }),
      cancel: (id) => window.cancelIdleCallback(id),
    }
    : {
      request: (callback) => setTimeout(callback, 0),
      cancel: (id) => clearTimeout(id),
    };
  // 执子方旁边必然的结果最小缩到多大：再小就看不清了，宁可折到下一行
  const FORECAST_MIN = 0.6;
  // 对局方式菜单上的图标：两个人（双人对弈）、机器人（人机对弈），与语言菜单的地球图标同一套
  const PEOPLE_SHAPE = 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z';
  const ROBOT_SHAPE = 'M20 9V7c0-1.1-.9-2-2-2h-3c0-1.66-1.34-3-3-3S9 3.34 9 5H6c-1.1 0-2 .9-2 2v2c-1.66 0-3 1.34-3 3s1.34 3 3 3v4c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-4c1.66 0 3-1.34 3-3s-1.34-3-3-3zM7.5 11.5c0-.83.67-1.5 1.5-1.5s1.5.67 1.5 1.5S9.83 13 9 13s-1.5-.67-1.5-1.5zM16 17H8v-2h8v2zm-1-4c-.83 0-1.5-.67-1.5-1.5S14.17 10 15 10s1.5.67 1.5 1.5S15.83 13 15 13z';
  // 介绍页上的链接带来的地址参数：?tutorial=1，打开就自动开始引导
  const TUTORIAL_QUERY = 'tutorial';

  const root = document.documentElement;
  const area = document.getElementById('board-area');
  const stage = document.getElementById('stage');
  const toolbar = document.getElementById('toolbar');
  const scoreRedEl = document.getElementById('score-red');
  const scoreBlueEl = document.getElementById('score-blue');
  const gainRedEl = document.getElementById('gain-red');
  const gainBlueEl = document.getElementById('gain-blue');
  const turnEl = document.getElementById('turn');
  const forecastEl = document.getElementById('forecast');
  // 执子方旁边半透明的那一行：必然的结果、悬停预览里接下来轮到的一方
  const extraEl = document.getElementById('turn-extra');
  const nextEl = document.getElementById('next');
  const btnNew = document.getElementById('btn-new');
  const btnRotate = document.getElementById('btn-rotate');
  const btnUndo = document.getElementById('btn-undo');
  // 「悔棋」按钮的文字在它里面那个 span 上：窗口最窄的一档里按钮只显示图标
  const undoLabelEl = document.getElementById('undo-label');
  const themeSelect = document.getElementById('theme-select');
  const themeName = document.getElementById('theme-name');
  const btnTutorial = document.getElementById('btn-tutorial');
  const langSelect = document.getElementById('lang-select');
  const langName = document.getElementById('lang-name');
  const modeSelect = document.getElementById('mode-select');
  const modeName = document.getElementById('mode-name');
  const modeShape = document.getElementById('mode-shape');
  const modeSide = document.getElementById('mode-side');
  const labelRedEl = document.getElementById('label-red');
  const labelBlueEl = document.getElementById('label-blue');
  const scorePanelEl = document.getElementById('score-panel');
  const tutorialEl = document.getElementById('tutorial');
  const tutorialTitleEl = document.getElementById('tutorial-title');
  const tutorialBodyEl = document.getElementById('tutorial-body');
  const tutorialActionsEl = document.getElementById('tutorial-actions');
  const btnReview = document.getElementById('btn-review');
  const reviewEl = document.getElementById('review');
  const reviewTitleEl = document.getElementById('review-title');
  const reviewStepEl = document.getElementById('review-step');
  const btnReviewPrev = document.getElementById('review-prev');
  const btnReviewNext = document.getElementById('review-next');
  const btnReviewExit = document.getElementById('review-exit');
  const themeColorEl = document.querySelector('meta[name="theme-color"]');
  const descriptionEl = document.querySelector('meta[name="description"]');
  const manifestEl = document.querySelector('link[rel="manifest"]');

  // 两块画布：棋盘上是 9 个常规宫格，另一块只有终极宫格
  // 主题（颜色、透明度、粗细、布局比例）都在 theme.js 的配置里；applySettings 换主题时更新
  const Theme = window.SuperWellTheme;
  let theme = Theme.themeConfig(Settings.DEFAULT_SETTINGS.theme);

  const surfaces = [
    { canvas: document.querySelector('#board canvas'), blocks: Array.from({ length: Game.REGULAR_BLOCKS }, (_, block) => block) },
    { canvas: document.querySelector('#ultimate canvas'), blocks: [Game.ULTIMATE_BLOCK] },
  ].map((surface) => ({ ...surface, context: surface.canvas.getContext('2d'), dpr: 1 }));

  let state = Game.createGame();
  // 最近一次渲染时的局面，绘制以它为准
  let view = Game.analyze(state);
  // 这一局按落子先后记下的位置（含自动落下的强制落子）：存进设置，下次打开接着下；下完的也留着，用来回顾
  let moves = [];
  // 棋盘是怎么走到现在的：每一手的位置，按先后排，自动落下的强制落子、摆好的局面里的着法也在内。
  // 标出的几步（同一方连着下的每一步）从它算出来（见 chain.js 的 streak）。
  // 前 historyBase 手是摆出来的，不算谁刚下的：引导里摆好的局面，玩家动手之后才标。
  let history = [];
  let historyBase = 0;
  // 上一次算出的 streak：落一子才算一次，画每一帧时不重算
  let played = { list: null, length: -1, base: -1, value: [] };
  // 回顾棋局：对局结束后一步一步地看这一局。null 是不在回顾，棋盘上是终局；
  // 否则 { step, total, state, info, plays }：翻到第 step 步（0 是还没落子的空棋盘），一共 total 步。
  // 棋盘上显示的是那一步下完后的局面（info），标出的几步（plays）每一步自己选的着画成双环、连同它的连锁反应铺琥珀色底色
  let review = null;
  // 必然的结果（certainty.js）：certain 是棋盘上这个局面目前算出的结果；算过的局面都留在 analyzer 里，下一手之后多半已经算过
  let analyzer = Certainty.createAnalyzer();
  let certain = null;
  // 等连锁反应落完再算的定时器；排着等界面闲下来的下一片
  let certainTimer = 0;
  let certainIdle = 0;
  // 上次算不完的局面还剩几个常规空格：又少了 3 格之前不再试（再试也是白算）；还没有算不完过
  let certainTooBig = Infinity;
  let settings = { ...DEFAULT_SETTINGS };
  // 界面语言（i18n.js 里的语言代码），每次应用设置时由设置里的 lang 得出
  let lang = I18n.DEFAULT;
  const t = (key, params) => I18n.t(lang, key, params);
  let busy = false;
  // 画布的尺寸：格子大小、宫格间距、宫格区域距画布边缘的留白（CSS 像素）
  let geometry = { unit: 0, gap: 0, margin: 0 };
  // 鼠标悬停的合法格，-1 表示没有
  let hoverPos = -1;
  // 悬停预览的狭义连锁反应：这一手与之后一连串的强制落子
  let hoverMoves = null;
  // 悬停的这一手和它引起的连锁反应落完之后的局面：预览的绿框、接下来轮到谁从这里来
  let hoverAfter = null;
  // 鼠标悬停在「悔棋」按钮上：棋盘上预览悔掉这一手之后的样子（失效的内容变淡、预览绿框、最后一子、−n、轮到谁）
  let undoHover = false;
  // 悔棋之后：不标原来的那几步，只把最后一颗子画成双环；落下下一手就恢复原来的标法
  let undid = false;
  // 悔棋进行中的闪烁：点了「悔棋」之后，要失效的子、连线、优势边框一起闪烁（亮、灭、亮、灭、亮），
  // 其余的变化（底色、绿框、最后一子的双环、分数与执子方）在闪烁结束后一次画出
  let undoBlink = null;
  // 用来跳过连锁反应的那一下点击，不再当作落子
  let skipClick = false;
  // 上一次布局的换边与格子大小，用来判断格子是否移位
  let layoutMark = { side: '', unit: -1 };
  // 等待自动落子的那一手：{ pos, current, rest, step, steps, interval, start, last, on, frame }
  // current 是正在闪烁的落子，rest 是连锁反应里排在它后面的强制落子
  let auto = null;
  // 规则引导的进度（tutorial.js 里的纯数据）；null 表示普通对局
  let lesson = null;
  // 引导面板此刻的内容（Tutorial.view 的结果）：画高亮时用
  let panel = null;
  // 面板上一排按钮对应的动作，与要显示的一样时就留着原来的按钮（焦点不丢）
  let panelActions = null;
  // 快进的计时器
  let fastTimer = 0;
  // 电脑正在想这一手下哪里：从轮到它起，到它落子为止（信息区显示“思考中”，玩家不能落子）
  let thinking = false;
  let thinkingSince = 0;
  // 替电脑落子的安排：先等一帧把“思考中”画出来，再开始算
  let computerFrame = 0;
  let computerTimer = 0;
  // 这个安排是为哪一个局面做的（render 里的 view）：换了局面就重新安排，旧的安排作废
  let plannedFor = null;

  function hasApi(candidate) {
    return Boolean(candidate)
      && typeof candidate.getSettings === 'function'
      && typeof candidate.setSettings === 'function'
      && typeof candidate.confirmRestart === 'function';
  }

  function sideOf(value) {
    return value === Game.RED ? 'red' : value === Game.BLUE ? 'blue' : '';
  }

  /** 分数始终显示两位（05、15），个位数前面补 0，宽度不会随分数跳动 */
  function scoreText(value) {
    return String(value).padStart(2, '0');
  }

  /** 现在玩家能不能在棋盘上落子：普通对局；引导里只有基础三手和自己探索时，而且没有讲解卡片挡着 */
  function playing() {
    if (!lesson) return true;
    return !lesson.queue.length && (lesson.stage === 'basic' || lesson.stage === 'explore');
  }

  /** 落一子，并记下它的位置；悔棋之后那一次特殊的标法（只有最后一颗子画双环）到此为止 */
  function put(pos) {
    Game.place(state, pos);
    moves.push(pos);
    history.push(pos);
    undid = false;
  }

  /** 从空的一局开始 */
  function freshBoard() {
    state = Game.createGame();
    moves = [];
    history = [];
    historyBase = 0;
    undid = false;
    cancelUndoBlink();
    // 回顾的是刚下完的那一局：换了局面就不回顾了
    closeReview();
  }

  /**
   * 标出的几步（chain.js 的 streak）：结尾连着由同一方选的每一步，一步是自己选的着连同它引起的连锁反应。
   * 一方下完一步，连锁反应过后又轮到它，它接着下的每一步都标着；换了另一方选的着，就只标新的这一步。
   * 还没有谁下过子时是空的
   */
  function streak() {
    if (played.list !== history || played.length !== history.length || played.base !== historyBase) {
      played = {
        list: history,
        length: history.length,
        base: historyBase,
        value: history.length > historyBase ? Chain.streak(history, historyBase) : [],
      };
    }
    return played.value;
  }

  /** 当前盖在局面上的标记：悬停的连锁反应半透明显示，正在闪烁的强制落子按亮灭显示 */
  function marks() {
    const list = [];
    if (hoverMoves) {
      for (const move of hoverMoves) list.push({ move, alpha: Render.PREVIEW_OPACITY });
    }
    if (auto) {
      list.push({ move: auto.current, alpha: auto.on ? 1 : 0 });
      for (const move of auto.rest) list.push({ move, alpha: Render.PREVIEW_OPACITY });
    }
    return list;
  }

  /** 棋盘上显示的局面：回顾时是翻到的那一步 */
  function shownState() {
    return review ? review.state : state;
  }

  /**
   * 局面换了，重新给出必然的结果：规则直接看得出的那部分（已确定的优势宫格和它的终极子）立刻就有；
   * 剩的常规空格不多时，把之后所有能走到的局面分片算一遍，算完再画一次、更新信息区。
   * 算过的局面都留着，所以下一手之后多半不用再算。
   */
  function startCertainty() {
    clearTimeout(certainTimer);
    certainTimer = 0;
    idle.cancel(certainIdle);
    certainIdle = 0;
    const shown = shownState();
    analyzer.start({ board: shown.board.slice(), lastPos: shown.lastPos });
    certain = analyzer.facts();
    if (!analyzer.running) return;
    if (regularFree(shown) <= CERTAIN_FREE && regularFree(shown) <= certainTooBig) stepCertainty();
  }

  /** 接着算一片；算完了就把它带来的东西画出来。局面已经换了的话，这次计算已被 startCertainty 打断 */
  function stepCertainty() {
    // 连锁反应正在落子：等它落完再算，闪烁不卡
    if (auto) {
      certainTimer = setTimeout(stepCertainty, 100);
      return;
    }
    const started = performance.now();
    const finished = analyzer.step(certainSlice);
    // 这一片花的时间长了就减半（至少 40 步），短了就慢慢加回去：慢的机器上一片也只占几毫秒，片与片之间界面照常响应
    const took = performance.now() - started;
    if (took > 8) certainSlice = Math.max(40, Math.floor(certainSlice / 2));
    else if (took < 3 && certainSlice < CERTAIN_SLICE) certainSlice = Math.min(CERTAIN_SLICE, certainSlice + 40);
    if (!finished) {
      // 下一片等界面闲下来再做
      certainIdle = idle.request(stepCertainty);
      return;
    }
    certainIdle = 0;
    certainTimer = 0;
    certain = analyzer.facts();
    if (!certain.exact) certainTooBig = regularFree(shownState()) - 3;
    // 棋盘上多出必然的子、线、优势宫格；信息区的“+n”与必然的结果也更新
    paint();
    updateInfo();
    fitInfo();
  }

  function regularFree(shown) {
    let free = 0;
    for (let pos = 0; pos < Game.REGULAR_CELLS; pos++) if (!shown.board[pos]) free++;
    return free;
  }

  /**
   * 悔棋的预览：鼠标悬停在「悔棋」按钮上时，棋盘上预览悔掉这一手之后的样子。
   *   fade   要失效的内容：pos 将消失的格子（含将消失的终极子）、lines 将消失的连线、borders 优势将消失的宫格、tint 要撤销的底色格子
   *   after  悔棋之后的局面（链锁完、轮到谁、允许落子的宫格）
   *   last   悔棋之后最后一颗子的位置（连锁反应的最后一颗强制落子；没有连锁就是自己选的那一颗；全撤光时 -1）
   * 不能悔棋时返回 null（见 chain.js 的 undoAt）。
   */
  function undoPreview() {
    const at = Chain.undoAt(moves, computerSide() || Game.EMPTY, historyBase);
    if (!at) return null;
    const undoState = Tutorial.replayMoves(moves.slice(0, at.at)) || Game.createGame();
    const after = Game.analyze(undoState);
    const fade = { pos: new Set(), lines: [], borders: new Set(), tint: new Set() };
    // 失效的着法从撤到的局面起重放一遍，每一步带来的子、线、终极子与优势边框就是将要消失的内容
    let current = undoState;
    let pos = at.at;
    while (pos < moves.length) {
      const steps = Chain.chain(current, moves[pos]);
      for (const move of steps) {
        fade.pos.add(move.pos);
        fade.tint.add(move.pos);
        if (move.ultimateBlock >= 0) {
          fade.pos.add(Game.REGULAR_CELLS + move.ultimateBlock);
          fade.borders.add(move.ultimateBlock);
        }
        if (move.ultimateOwner !== Game.EMPTY) fade.borders.add(Game.ULTIMATE_BLOCK);
        for (const line of move.lines) fade.lines.push(line);
        current = Game.applied(current, move.pos, move.side);
      }
      pos += steps.length;
    }
    return { fade, after, last: at.at > 0 ? moves[at.at - 1] : -1 };
  }

  function paint() {
    // 像素密度可能变了而画布的 CSS 尺寸没变（窗口挪到缩放比例不同的屏幕上），每次绘制前都核对像素数
    for (const surface of surfaces) fit(surface);
    // 规则引导进行时，面板要指出的格子与宫格高亮；标出的几步（同一方连着下的每一步）自己选的着画成双环，它和它引起的连锁反应铺琥珀色底色。
    // 回顾棋局时画面是翻到的那一步，标出的几步也是到那一步为止的。两者都带上必然的结果（certain）。
    // 悔棋之后只把最后一颗子画成双环（见 undid）；鼠标悬停在「悔棋」按钮上时带上悔棋的预览；
    // 悔棋进行中的闪烁：亮的那一拍要失效的内容照旧画，灭的那一拍不画（其余的变化要等闪烁结束）
    const undo = undoHover && !review ? undoPreview()
      : undoBlink ? { fade: undoBlink.fade, after: null, last: -1, fadeAlpha: undoBlink.on ? 1 : 0 }
        : null;
    const plays = undid && moves.length ? [{ move: moves[moves.length - 1], chain: [] }] : streak();
    const scene = review
      ? Render.scene(review.info, marks(), null, review.plays, certain, null, null, { opacities: theme.opacities })
      : Render.scene(view, marks(), panel, plays, certain, hoverAfter, undo, { opacities: theme.opacities });
    // 颜色、粗细与透明度都来自当前主题（theme.js）；画布的绿框颜色等不再经过样式表
    const colors = {
      grid: theme.colors.grid,
      green: theme.colors.green,
      guide: theme.colors.guide,
      [Game.RED]: theme.colors.red,
      [Game.BLUE]: theme.colors.blue,
    };
    const options = { metrics: theme.metrics, opacities: theme.opacities };
    for (const surface of surfaces) {
      const own = surface.blocks[0] === Game.ULTIMATE_BLOCK
        ? { unit: geometry.ultimateUnit, margin: geometry.ultimateMargin }
        : {};
      Render.draw(surface.context, scene, { ...geometry, ...own, dpr: surface.dpr, blocks: surface.blocks }, colors, options);
    }
    // 悬停在可以下的格子上，或连锁反应进行中（点哪里都能跳过）时，指针是手形
    stage.style.cursor = auto || hoverMoves ? 'pointer' : '';
  }

  /** 让画布的像素数跟得上它的 CSS 尺寸与屏幕的像素密度 */
  function fit(surface) {
    const rect = surface.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    const canvas = surface.canvas;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    surface.dpr = rect.width > 0 ? canvas.width / rect.width : 1;
  }

  /** 指针落在哪一格；不在任何宫格的格子内返回 -1 */
  function cellAt(event) {
    const { unit, gap, margin } = geometry;
    const stride = 3 * unit + gap;
    for (const surface of surfaces) {
      const rect = surface.canvas.getBoundingClientRect();
      const x = event.clientX - rect.left - margin;
      const y = event.clientY - rect.top - margin;
      const col = Math.floor(x / stride);
      const row = Math.floor(y / stride);
      if (col < 0 || col > 2 || row < 0 || row > 2) continue;
      const cx = x - col * stride;
      const cy = y - row * stride;
      if (cx < 0 || cx >= 3 * unit || cy < 0 || cy >= 3 * unit) continue;
      return surface.blocks[row * 3 + col] * Game.CELLS_PER_BLOCK + Math.floor(cx / unit) + 3 * Math.floor(cy / unit);
    }
    return -1;
  }

  function setHover(pos) {
    if (pos === hoverPos) return;
    hoverPos = pos;
    // 悬停预览是整条狭义连锁反应：这一手，加上之后一连串的强制落子；落完之后的局面决定预览的绿框和接下来轮到谁
    hoverMoves = pos < 0 ? null : Chain.chain(state, pos);
    hoverAfter = hoverMoves ? Chain.after(state, pos) : null;
    paint();
    updateInfo();
    fitInfo();
  }

  function setUndoHover(on) {
    if (undoHover === on) return;
    undoHover = on;
    paint();
    updateInfo();
    fitInfo();
  }

  function handlePointerMove(event) {
    // 触屏没有悬停：拖动过后不留下预览
    if (event.pointerType === 'touch') return setHover(-1);
    const pos = cellAt(event);
    // 引导里轮不到玩家落子的时候（卡片、快进、摆好的局面）不预览：该看的是面板指出的地方；轮到电脑、悔棋正在闪烁时也不预览
    setHover(!auto && !thinking && !undoBlink && playing() && pos >= 0 && Game.isLegalMove(state, pos) ? pos : -1);
  }

  function cancelAuto() {
    if (!auto) return;
    cancelAnimationFrame(auto.frame);
    auto = null;
    updateUndo();
    paint();
  }

  /**
   * 只剩一个合法位置时，这一手闪烁后自动落下。
   * 连锁反应里后面的强制落子先显示为预览，轮到它们时再闪烁。
   */
  function scheduleAuto(info) {
    cancelAuto();
    if (info.gameOver || info.legal.length !== 1) return;
    setHover(-1);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pos = info.legal[0];
    const moves = Chain.chain(state, pos);
    auto = {
      pos,
      current: moves[0],
      rest: moves.slice(1),
      step: 0,
      steps: still ? 1 : BLINK_STEPS,
      interval: still ? STILL_HOLD : BLINK_INTERVAL,
      start: 0,
      last: 0,
      on: true,
      frame: 0,
    };
    auto.frame = requestAnimationFrame(advanceAuto);
    updateUndo();
  }

  function setBlink(on) {
    if (auto.on === on) return;
    auto.on = on;
    paint();
  }

  /**
   * 按经过的时间推进：偶数拍显示，奇数拍隐藏，时间走完后落子。
   * 用帧时间而不是计时器：嵌套的计时器在后台标签页里会被浏览器节流，帧时间不受影响。
   * 页面不可见时没有帧，闪烁随之暂停；恢复后如果中断得太久，从头再闪一遍，保证完整看到。
   */
  function advanceAuto(now) {
    if (auto.start === 0 || now - auto.last > BLINK_RESUME_GAP) {
      auto.start = now;
      auto.step = 0;
      setBlink(true);
    }
    auto.last = now;
    const elapsed = now - auto.start;
    const step = Math.min(auto.steps - 1, Math.floor(elapsed / auto.interval));
    if (step !== auto.step) {
      auto.step = step;
      setBlink(step % 2 === 0);
    }
    if (elapsed >= auto.steps * auto.interval) {
      placeAuto();
      return;
    }
    auto.frame = requestAnimationFrame(advanceAuto);
  }

  function placeAuto() {
    const pos = auto.pos;
    auto = null;
    put(pos);
    render();
  }

  /** 连锁反应进行中点击了任意位置：剩下的强制落子立即全部下完 */
  function skipAuto(event) {
    const pos = auto.pos;
    cancelAuto();
    for (const move of Chain.chain(state, pos)) put(move.pos);
    render();
    // 指针正停在某一格上：按新的局面给出悬停预览
    const at = event.pointerType === 'touch' ? -1 : cellAt(event);
    if (at >= 0 && Game.isLegalMove(state, at) && playing() && !thinking) setHover(at);
  }

  /* ---------- 人机对弈 ---------- */

  /** 电脑执哪一方；null 表示双人对弈 */
  function computerSide() {
    return settings.computer === 'red' ? Game.RED : settings.computer === 'blue' ? Game.BLUE : null;
  }

  /**
   * 现在是不是轮到电脑选棋：普通对局（引导里玩家执双方）、轮到它、这一手有得选。
   * 只剩一个合法位置时没有可选的，照常闪烁后自动落子（见 scheduleAuto）。
   */
  function computerToMove() {
    const side = computerSide();
    return !lesson && side !== null && !view.gameOver && view.turn === side && view.legal.length > 1;
  }

  function clearComputer() {
    cancelAnimationFrame(computerFrame);
    clearTimeout(computerTimer);
    computerFrame = 0;
    computerTimer = 0;
    plannedFor = null;
  }

  /**
   * 每次局面变化之后调用（render 的末尾、设置变化之后）。
   * 轮到电脑：显示“思考中”，等一帧把它画出来，再开始算；
   * 不再轮到它（玩家落了子、重新开始、进入引导、换了设置）：收起“思考中”，取消还没执行的安排。
   */
  function scheduleComputer() {
      const pending = computerToMove();
    // 什么都不用变：不是轮到电脑，或者现有的安排正是为眼前这个局面做的
    if (pending === thinking && (!pending || plannedFor === view)) return;
    thinking = pending;
    updateInfo();
    fitInfo();
    clearComputer();
    if (!pending) return;
    plannedFor = view;
    thinkingSince = performance.now();
    computerFrame = requestAnimationFrame(() => {
      computerTimer = setTimeout(stepComputer, 0);
    });
  }

  /** 让电脑停下：还没落下的那一手取消，信息区不再显示“思考中” */
  function holdComputer() {
    if (!thinking) return;
    thinking = false;
    updateInfo();
    fitInfo();
    clearComputer();
  }

  function stepComputer() {
    computerFrame = 0;
    computerTimer = 0;
    // 安排之后局面变了：不再落子
    if (!computerToMove()) return scheduleComputer();
    // 计算期间界面不动；每一手都有时间上限（见 ai.js 的 LEVELS）
    const pos = AI.choose(state, { level: settings.level, random: Math.random });
    // 从轮到电脑到落子至少隔 THINKING_DELAY（1 秒）：算得快就等一会儿再落子
    const left = THINKING_DELAY - (performance.now() - thinkingSince);
    if (left > 0) computerTimer = setTimeout(() => placeComputer(pos), left);
    else placeComputer(pos);
  }

  function placeComputer(pos) {
    computerTimer = 0;
    thinking = false;
    put(pos);
    render();
  }

  function levelName(level) {
    return level === 'easy' ? t('level-easy') : level === 'normal' ? t('level-normal') : t('level-hard');
  }

  function sideWord(side) {
    return side === Game.RED ? t('word-red') : t('word-blue');
  }

  function thinkingText(side) {
    return side === Game.RED ? t('thinking-red') : t('thinking-blue');
  }

  /** 对局方式的菜单：双人对弈一项，电脑执蓝、电脑执红各一组（三个棋力） */
  function fillModeMenu() {
    const group = (side) => {
      const element = document.createElement('optgroup');
      element.label = side === Game.BLUE ? t('group-blue') : t('group-red');
      for (const level of Object.keys(AI.LEVELS)) element.append(new Option(levelName(level), `${sideOf(side)}-${level}`));
      return element;
    };
    modeSelect.replaceChildren(new Option(t('mode-two'), 'none'), group(Game.BLUE), group(Game.RED));
  }

  /** 菜单的选项、图标、圆点和提示与设置保持一致 */
  function syncModeMenu() {
    const side = computerSide();
    modeSelect.value = side === null ? 'none' : `${settings.computer}-${settings.level}`;
    modeShape.setAttribute('d', side === null ? PEOPLE_SHAPE : ROBOT_SHAPE);
    modeSide.hidden = side === null;
    // 双人对弈时不留着上一次的圆点颜色
    if (side === null) modeSide.removeAttribute('data-side');
    else modeSide.dataset.side = sideOf(side);
    modeName.textContent = side === null ? t('mode-two') : levelName(settings.level);
    const title = side === null ? t('mode-title-two')
      : t('mode-title-computer', { side: sideWord(side), level: levelName(settings.level) });
    modeSelect.title = title;
    modeSelect.setAttribute('aria-label', title);
  }

  /** 菜单里选了哪一项，对应设置的哪两个值 */
  function modePatch(value) {
    const [side, level] = value.split('-');
    return { computer: side === 'red' || side === 'blue' ? side : 'none', level: AI.LEVELS[level] ? level : settings.level };
  }

  /** 必然还能再得的分：有就写成半透明的“+n”，没有就藏起来；悔棋预览里是“−n”（这一手撤掉之后要失掉的分） */
  function showGain(element, value, sign = '+') {
    element.textContent = `${sign}${value}`;
    element.hidden = value < 1;
  }

  /**
   * 信息区的文字：双方得分（只算已经落实的，必然还能再得的分另写在旁边）、执子方、电脑的“思考中”或终局结果。
   * 胜负已经不会变而对局还没结束时，结果半透明地显示在执子方旁边。回顾棋局时是翻到那一步时的得分与执子方
   */
  function updateInfo() {
    if (!certain) startCertainty();
    const shown = review ? review.info : view;
    const solid = Certainty.solidScore(shown, certain);
    const gain = Certainty.certainGain(shown, certain);
    const undo = !review && undoHover ? undoPreview() : null;
    // 悔棋预览：得分后面半透明的“−n”是这一手撤掉之后这一方要失掉的分（现在显示着、悔棋后就没有了）
    const lost = undo ? [Math.max(0, solid[0] - undo.after.redScore), Math.max(0, solid[1] - undo.after.blueScore)] : null;
    scoreRedEl.textContent = scoreText(solid[0]);
    scoreBlueEl.textContent = scoreText(solid[1]);
    showGain(gainRedEl, lost ? lost[0] : gain[0], lost ? '−' : '+');
    showGain(gainBlueEl, lost ? lost[1] : gain[1], lost ? '−' : '+');
    const forecast = shown.gameOver ? null : certain.winner;
    forecastEl.hidden = forecast === null;
    if (forecast !== null) {
      forecastEl.textContent = forecast === Game.DRAW ? t('result-draw') : forecast === Game.RED ? t('result-red') : t('result-blue');
      forecastEl.dataset.result = forecast === Game.DRAW ? 'draw' : sideOf(forecast);
    }
    // 悬停预览：这一手和它引起的连锁反应落完之后轮到谁，半透明地写在执子方旁边（对局就这样结束时不显示）。
    // 悔棋预览：悔棋之后轮到谁
    const coming = undo ? undo.after.turn
      : (!review && hoverAfter && !hoverAfter.gameOver) ? hoverAfter.turn : null;
    nextEl.hidden = coming === null;
    if (coming !== null) {
      nextEl.textContent = coming === Game.RED ? t('next-red') : t('next-blue');
      nextEl.dataset.result = sideOf(coming);
    }
    // 旁边那一行里两项都没有时不占位
    extraEl.hidden = forecastEl.hidden && nextEl.hidden;
    // “思考中”的两行是文字自带的换行：这时不在格里再折行（样式表里 #turn.thinking），放不下就缩小字号
    turnEl.classList.toggle('thinking', !review && !shown.gameOver && thinking);

    if (shown.gameOver) {
      turnEl.textContent = shown.winner === Game.DRAW ? t('result-draw') : shown.winner === Game.RED ? t('result-red') : t('result-blue');
      turnEl.dataset.result = shown.winner === Game.DRAW ? 'draw' : sideOf(shown.winner);
      turnEl.classList.add('game-over');
    } else if (!review && thinking) {
      // 轮到电脑：这一格显示它正在想，颜色还是它执的那一方
      turnEl.textContent = thinkingText(computerSide());
      turnEl.dataset.result = sideOf(view.turn);
      turnEl.classList.remove('game-over');
    } else {
      const owner = sideOf(shown.turn);
      turnEl.textContent = owner === 'red' ? t('turn-red') : t('turn-blue');
      turnEl.dataset.result = owner;
      turnEl.classList.remove('game-over');
    }
    // 普通对局结束后，结果下面出现回顾棋局、再引导一遍的两个小按钮（引导进行中、回顾中不出现）
    const away = Boolean(lesson) || Boolean(review) || !view.gameOver;
    btnReview.hidden = away;
    btnTutorial.hidden = away;
  }

  /**
   * 信息区里的文字太长时（有的语言里“红:”很长），把它的字号按比例缩小到放得下为止。
   * 文字居中，可以伸进两侧的间距里，所以可用宽度比所在的那一格多出一段；
   * 格子、间距与字号都随格子大小等比变化，所以比例只取决于语言和文字本身。
   */
  function fitInfo() {
    // 先把竖向的缩放撤掉（见函数末尾）：下面的几个比例都按正常大小来量。上一次留下的缩放还在时去量，量出来的比例
    // 会偏大，等它撤掉文字就比放得下的宽度宽（换了语言、换了文字就会这样）
    const cell = turnEl.parentElement;
    cell.style.setProperty('--vfit', '');
    const measure = (element) => {
      element.style.setProperty('--fit', '');
      const space = element.parentElement.clientWidth + geometry.gap * FIT_SPILL;
      // 执子方的文字平时会在格内折行，量的时候先不折
      const wrapping = element.style.whiteSpace;
      element.style.whiteSpace = 'pre';
      const width = element.getBoundingClientRect().width;
      element.style.whiteSpace = wrapping;
      return Math.min(1, space / Math.max(width, 1));
    };
    // 两行得分的字号保持一致：取两者都放得下的比例。“+n/−n”不占这一行的宽度，得分的位置和大小不因为它显隐而改变
    const scores = [scoreRedEl.parentElement, scoreBlueEl.parentElement];
    const scoreFit = Math.min(...scores.map(measure));
    for (const element of scores) element.style.setProperty('--fit', String(scoreFit));
    turnEl.style.setProperty('--fit', String(measure(turnEl)));
    // 得分后面的“+n/−n”：钉在得分行的右边，按右边的空位缩小（最小到 0.45，实在放不下就略伸进更外面的空白里）
    for (const element of [gainRedEl, gainBlueEl]) {
      if (element.hidden) continue;
      element.style.setProperty('--gain-fit', '');
      const row = element.parentElement;
      const rect = element.getBoundingClientRect();
      const allowed = row.parentElement.getBoundingClientRect().right + geometry.gap * FIT_SPILL / 2;
      element.style.setProperty('--gain-fit', String(Math.max(0.45, Math.min(1, (allowed - rect.left) / Math.max(rect.width, 1)))));
      element.style.top = `${(row.getBoundingClientRect().height - element.getBoundingClientRect().height) / 2}px`;
    }
    // 对局结束后结果下方的小按钮：文字比所在的那一格宽时同样缩小（最小缩到 0.8），再放不下就由样式折行
    for (const link of [btnReview, btnTutorial]) {
      if (link.hidden) continue;
      link.style.setProperty('--fit', '');
      link.style.whiteSpace = 'pre';
      link.style.maxWidth = 'none';
      const rect = link.getBoundingClientRect();
      const style = getComputedStyle(link);
      link.style.whiteSpace = '';
      link.style.maxWidth = '';
      const frame = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, name) => sum + parseFloat(style[name]), 0);
      const text = rect.width - frame;
      const room = link.closest('.info').clientWidth + geometry.gap * FIT_SPILL - frame;
      link.style.setProperty('--fit', String(Math.max(0.8, Math.min(1, room / Math.max(text, 1)))));
    }
    // 结果和两个小按钮竖着叠起来比所在的那一格高（小窗口里、文字长的语言）：把这一格里的文字和按钮一起按比例缩小。
    // 量两遍：边框、内边距不随比例缩小，缩过之后可能还差一点
    if (!btnReview.hidden) {
      const height = cell.getBoundingClientRect().height;
      let fit = 1;
      for (let pass = 0; pass < 2; pass++) {
        const need = btnTutorial.getBoundingClientRect().bottom - turnEl.getBoundingClientRect().top;
        if (need <= height + 0.5) break;
        fit = Math.max(0.5, fit * height / need);
        cell.style.setProperty('--vfit', String(fit));
      }
    }
    // 执子方旁边半透明的那一行（必然的结果、接下来轮到的一方）：不占文档流，钉在空位里——执子方的位置和大小不因为它显隐而改变。
    // 右边的空位放得下（缩到 FORECAST_MIN 仍放得下）就排在执子方右边、与它的第一行对齐；放不下就放到执子方下方，
    // 按整格的宽度缩小，下方有终局的小按钮时以按钮为界。放在竖向缩放定下来之后：位置按缩放后的执子方量
    if (!extraEl.hidden) {
      extraEl.style.setProperty('--fit', '');
      const cellRect = cell.getBoundingClientRect();
      const turnRect = turnEl.getBoundingClientRect();
      const width = extraEl.getBoundingClientRect().width;
      const columnGap = parseFloat(getComputedStyle(cell).columnGap) || 0;
      const room = cellRect.right + geometry.gap * FIT_SPILL / 2 - turnRect.right - columnGap - 1;
      const beside = room / Math.max(width, 1);
      const lineOf = (element) => {
        const style = getComputedStyle(element);
        return parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.15;
      };
      if (beside >= FORECAST_MIN) {
        extraEl.style.setProperty('--fit', String(Math.min(1, beside)));
        extraEl.style.left = `${turnRect.right - cellRect.left + columnGap}px`;
        extraEl.style.top = `${turnRect.top - cellRect.top + (lineOf(turnEl) - lineOf(extraEl)) / 2}px`;
      } else {
        let fit = Math.min(1, (cell.clientWidth + geometry.gap * FIT_SPILL) / Math.max(width, 1));
        extraEl.style.setProperty('--fit', String(fit));
        const boundary = btnReview.hidden ? cellRect.bottom : btnReview.getBoundingClientRect().top - 1;
        const below = boundary - turnRect.bottom - 1;
        const height = extraEl.getBoundingClientRect().height;
        if (height > below) {
          fit = Math.max(0.4, fit * below / Math.max(height, 1));
          extraEl.style.setProperty('--fit', String(fit));
        }
        const rect = extraEl.getBoundingClientRect();
        extraEl.style.left = `${(cell.clientWidth - rect.width) / 2}px`;
        extraEl.style.top = `${turnRect.bottom - cellRect.top + 1}px`;
      }
    }
  }

  /** 引导面板的一段文字：取当前语言的译文并填上参数。参数的值可以又是要翻译的文字（{ key }），或这样的一串（连成一行） */
  function text(item) {
    const params = {};
    for (const [name, value] of Object.entries(item.params || {})) {
      const phrase = value && typeof value === 'object' && typeof value.key === 'string';
      params[name] = Array.isArray(value) ? I18n.list(lang, value.map(text)) : phrase ? text(value) : value;
    }
    return t(item.key, params);
  }

  /** 引导面板显示此刻该显示的内容：标题、正文、按钮 */
  function updatePanel(rebuild = false) {
    panel = lesson ? Tutorial.view(lesson, view, state) : null;
    if (!lesson) return;
    tutorialTitleEl.textContent = panel.title ? text(panel.title) : t('tu-title');
    tutorialBodyEl.replaceChildren(...panel.body.map((item) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = text(item);
      return paragraph;
    }));
    // 按钮没变就留着原来的：刚点过的按钮不失焦，连着按回车也能一路“继续”
    if (rebuild || !panelActions || panelActions.join() !== panel.actions.join()) {
      panelActions = panel.actions.slice();
      tutorialActionsEl.replaceChildren(...panel.actions.map((action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button';
        button.dataset.action = action;
        return button;
      }));
    }
    for (const button of tutorialActionsEl.children) button.textContent = t(Tutorial.LABELS[button.dataset.action]);
  }

  function refreshPanel() {
    updatePanel();
    paint();
  }

  /** 引导中每落一手之后：找出这一手带来的情况、排好卡片；棋盘静下来时结算 */
  function lessonTurn() {
    Tutorial.moved(lesson, view, state);
    if (!auto && view.legal.length !== 1) Tutorial.settle(lesson, view);
    updatePanel();
  }

  function render() {
    setHover(-1);
    view = Game.analyze(state);
    // 局面变了：必然的结果重新算（规则直接看得出的部分立刻有，其余的分片算）
    startCertainty();

    updateInfo();
    fitInfo();

    if (lesson) lessonTurn();
    // 讲解卡片显示期间，强制落子先不闪烁：按“继续”之后才照常闪烁、自动落子
    if (!lesson || !lesson.queue.length) scheduleAuto(view);
    paint();
    // 轮到电脑时安排它落子（引导里不安排）
    scheduleComputer();
    if (lesson && lesson.stage === 'fast') scheduleFast();
    updateUndo();
    persist();
  }

  /**
   * 工具栏放不放得下。各语言的按钮长短不一（俄语、法语最长），所以不按窗口宽度定，而是真的量一量：
   * 从最松的样子试起（菜单带着文字），放不下就照样式表里的档位一档一档收紧，放得下就停。
   * 用上的各档写在 #toolbar 的 data-compact 里。
   */
  function fitToolbar() {
    for (let level = 0; ; level++) {
      if (level === 0) delete toolbar.dataset.compact;
      else toolbar.dataset.compact = Array.from({ length: level }, (_, index) => index + 1).join(' ');
      const box = toolbar.getBoundingClientRect();
      // 最后一个控件（主题）贴着右边的留白；伸进留白里就算放不下
      const limit = box.right - parseFloat(getComputedStyle(toolbar).paddingRight);
      if (toolbar.lastElementChild.getBoundingClientRect().right <= limit + 0.5 || level === COMPACT_LEVELS) return;
    }
  }

  function layout() {
    // 工具栏占的高度不变，先定它收到哪一档
    fitToolbar();
    // 引导面板、回顾栏占去的高度：棋盘按剩下的地方算格子大小
    const extra = (tutorialEl.hidden ? 0 : tutorialEl.offsetHeight) + (reviewEl.hidden ? 0 : reviewEl.offsetHeight);
    // unitFor 接收窗口内容区尺寸（含工具栏），与主进程的计算口径一致；布局比例（宫格间距、
    // 终极宫格的大小与间距、舞台留白）来自当前主题
    const ratios = theme.layout;
    const unit = Layout.unitFor(settings.side, root.clientWidth, root.clientHeight, extra, ratios);
    const space = Layout.spacing(unit, ratios);
    geometry = {
      unit,
      gap: space.gap,
      margin: theme.metrics.margin * unit / Render.CELL,
      ultimateUnit: Math.round(unit * ratios.ultimate.scale),
      ultimateMargin: theme.metrics.margin * Math.round(unit * ratios.ultimate.scale) / Render.CELL,
    };
    root.style.setProperty('--u', String(unit));
    root.style.setProperty('--uu', String(geometry.ultimateUnit));
    root.style.setProperty('--gap', `${geometry.gap}px`);
    root.style.setProperty('--margin', `${geometry.margin}px`);
    // 终极宫格与棋盘之间的间距与宫格之间的不同时，多出的部分加在它朝棋盘的那一侧
    const uface = Math.round(space.ugap - space.gap);
    for (const [side, name] of [['top', 't'], ['right', 'r'], ['bottom', 'b'], ['left', 'l']]) {
      root.style.setProperty(`--uface-${name}`, settings.side === side ? `${uface}px` : '0px');
    }
    // 换边或格子大小真的变了，格子才会移位：此时旧的悬停预览不再对应当前位置。
    // 尺寸没变的 resize 事件（例如重复触发）不打断预览
    if (unit !== layoutMark.unit || settings.side !== layoutMark.side) setHover(-1);
    layoutMark = { side: settings.side, unit };
    paint();
  }

  /**
   * 像素密度变了而窗口的 CSS 尺寸没变时不会有 resize 事件，单独盯着它。
   * 查询条件写的是当前的密度，所以每次变化后要重新盯一次。
   */
  function watchDensity() {
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    if (typeof query.addEventListener !== 'function') return;
    query.addEventListener('change', () => {
      layout();
      watchDensity();
    }, { once: true });
  }

  /** 把界面上不随局面、主题变化的文字换成当前语言 */
  function applyLanguage() {
    root.lang = lang;
    document.title = t('name');
    descriptionEl.content = t('summary');
    // 应用清单（安装成应用时的名称与说明）每种语言一份，英语的那份沿用原来的文件名
    manifestEl.href = lang === I18n.DEFAULT ? 'manifest.webmanifest' : `manifest.${lang}.webmanifest`;
    btnNew.textContent = t('new-game');
    btnNew.title = t('new-game-title', { key: 'N' });
    btnRotate.textContent = t('rotate');
    btnUndo.title = t('undo-title');
    undoLabelEl.textContent = t('undo');
    langName.textContent = I18n.LANGS.find((item) => item.code === lang).name;
    langSelect.title = t('language');
    langSelect.setAttribute('aria-label', t('language'));
    // 对局方式菜单里的文字也是译文：整块重写（选项、图标、提示与设置对得上，见 applySettings）
    fillModeMenu();
    fillThemeMenu();
    scorePanelEl.setAttribute('aria-label', t('score-label'));
    labelRedEl.textContent = t('red');
    labelBlueEl.textContent = t('blue');
    surfaces[0].canvas.setAttribute('aria-label', t('board-label'));
    surfaces[1].canvas.setAttribute('aria-label', t('ultimate-label'));
    btnTutorial.textContent = t('tu-title');
    // 回顾棋局的一栏：标题、步数、按钮；结果下方的“回顾棋局”小按钮
    btnReview.textContent = t('review-title');
    reviewTitleEl.textContent = t('review-title');
    reviewEl.setAttribute('aria-label', t('review-title'));
    btnReviewPrev.textContent = t('review-prev');
    btnReviewNext.textContent = t('review-next');
    btnReviewExit.textContent = t('review-exit');
    // 键盘怎么翻，写在步数上（悬停时的提示）
    reviewStepEl.title = t('review-keys');
    updateReviewBar();
    // 引导的文字也是译文：面板整块重写
    if (lesson) updatePanel(true);
  }

  /** 主题菜单的选项：主题的名字随界面语言 */
  function fillThemeMenu() {
    themeSelect.replaceChildren(...Theme.THEMES.map((id) => new Option(t(`theme-${id}`), id)));
  }

  /** 主题菜单的面子显示当前主题 */
  function syncThemeMenu() {
    themeSelect.value = settings.theme;
    themeName.textContent = t(`theme-${settings.theme}`);
    const label = t('theme-label');
    themeSelect.title = label;
    themeSelect.setAttribute('aria-label', label);
  }

  function applySettings() {
    lang = I18n.resolve(settings.lang, browserLanguages());
    applyLanguage();
    theme = Theme.apply(root, settings.theme);
    root.dataset.side = settings.side;
    // 浏览器的地址栏、安装成应用后的标题栏跟随主题
    themeColorEl.content = theme.colors.bg;
    btnRotate.title = t('rotate-where', { side: t(`side-${settings.side}`), key: 'R' });
    langSelect.value = lang;
    syncModeMenu();
    syncThemeMenu();
    layout();
    // 信息区的文字也是译文：换了语言要重写，并重新量它放不放得下
    updateInfo();
    fitInfo();
    // 电脑执哪一方、棋力，或者进出引导之后轮不轮到它，都可能变了
    scheduleComputer();
    updateUndo();
  }

  /** 等待可能到来的窗口尺寸变化处理完毕（最多约 200ms） */
  function settle() {
    return new Promise((resolve) => {
      const timer = setTimeout(done, 200);
      function done() {
        clearTimeout(timer);
        resolve();
      }
      requestAnimationFrame(() => requestAnimationFrame(done));
    });
  }

  /** 浏览器报告的语言，按偏好排序 */
  function browserLanguages() {
    return navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
  }

  function defaultSettings() {
    // 网页版没有保存过设置时，主题跟随系统
    const light = window.matchMedia('(prefers-color-scheme: light)').matches;
    return { ...DEFAULT_SETTINGS, theme: light ? 'light' : 'dark' };
  }

  /**
   * 网页版把设置存在浏览器本地。读出来时与桌面版用同一份校验（settings.js）：
   * 存的东西不是一组设置时当作没有保存过（返回 null）。
   */
  function loadLocalSettings() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
      return Settings.isPlainObject(saved) ? Settings.normalizeSettings(saved) : null;
    } catch (error) {
      return null;
    }
  }

  function saveLocalSettings() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (error) {
      // 存不了（例如隐私模式）也照常使用，只是不会记住设置
    }
  }

  /**
   * 把这一局和引导的进度记进设置：每落一手、每讲完一张卡片、回顾时每翻一步都会调用，
   * 所以关掉页面或刷新都不丢（不必等到关窗口那一刻）。
   * 普通对局只记这一局的着法（一串位置）：下过的都记，没下完的留着接着下，下完的留着回顾，重新开始才换掉；
   * 回顾棋局时另记翻到第几步。引导按阶段记，见 tutorial.js 的 record。
   * 引导进行中不动普通对局的记录：退出引导时回到那一局。
   */
  function persist() {
    const patch = {
      game: lesson ? settings.game : view.placed > 0 ? moves.slice() : null,
      review: review ? review.step : null,
      tutorial: Tutorial.record(lesson, settings.tutorial, moves),
    };
    settings = { ...settings, ...patch };
    if (api) {
      // 只存进度：不走 updateSettings，不重新排版
      api.setSettings(patch).catch(() => {
        // 主进程没收下：下次落子再存
      });
    } else {
      saveLocalSettings();
    }
  }

  async function updateSettings(patch) {
    if (busy) return;
    busy = true;
    // 换边时窗口会被主进程调整大小，过渡期间隐藏舞台以免布局跳动
    const relocating = patch.side !== undefined && patch.side !== settings.side;
    if (relocating) stage.classList.add('is-relocating');
    try {
      if (api) {
        settings = await api.setSettings(patch);
      } else {
        settings = { ...settings, ...patch };
        saveLocalSettings();
      }
    } catch (error) {
      // 主进程拒绝了修改：保持原设置
    }
    applySettings();
    if (relocating) await settle();
    stage.classList.remove('is-relocating');
    busy = false;
    // 设置往返期间「悔棋」被置灰（上面 applySettings 里那次看见的 busy 还是 true）：往返结束就按当前局面重算
    updateUndo();
  }

  function rotate() {
    return updateSettings({ side: Layout.nextSide(settings.side) });
  }

  function toggleTheme() {
    return updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' });
  }

  async function newGame() {
    // 规则引导中不重新开始：那一局由面板上的按钮决定
    if (busy || lesson) return;
    if (Game.analyze(state).placed > 0 && !Game.analyze(state).gameOver) {
      cancelAuto();
      // 电脑正在想的那一手先停下：等对话框的这段时间里它不能落子
      holdComputer();
      // 桌面版的对话框由主进程画出：把界面的语言告诉它，对话框与界面用同一种语言
      const confirmed = api ? await api.confirmRestart(lang) : window.confirm(t('confirm-message'));
      if (!confirmed) {
        // 这一局继续：被取消的自动落子重新来，轮到电脑它接着想
        scheduleAuto(Game.analyze(state));
        scheduleComputer();
        paint();
        return;
      }
    }
    cancelAuto();
    freshBoard();
    render();
  }

  /* ---------- 悔棋 ---------- */

  /**
   * 「悔棋」按钮有没有用：还没有可撤的着（双人对弈还没落子；人机对弈里自己还没下过）、连锁反应正在落子、
   * 规则引导或回顾棋局进行中时置灰
   */
  function updateUndo() {
    const enabled = !busy && !lesson && !review && !auto && !undoBlink
      && Chain.undoAt(moves, computerSide() || Game.EMPTY, historyBase) !== null;
    btnUndo.disabled = !enabled;
    if (!enabled) undoHover = false;
  }

  /**
   * 悔棋：撤掉最近一手自己选的着（人机对弈是自己最近的一手）连同它引起的连锁反应，以及之后的一切
   * （人机对弈里电脑刚下的那一手和它的连锁反应也在内）。对局接着下；对局已经结束的，悔棋后不再是终局。
   * 点击之后，将失效的子、连线、优势边框先一起闪烁（亮、灭、亮、灭、亮），其余的变化在闪烁结束后一次画出；
   * 闪烁期间点击任意位置可以跳过，立刻滚回（与点击跳过连锁反应一致）
   */
  function undo() {
    if (busy || lesson || review || auto || undoBlink) return;
    const at = Chain.undoAt(moves, computerSide() || Game.EMPTY, historyBase);
    if (!at) return;
    cancelAuto();
    // 电脑正在想的那一手停下：它针对的局面将被撤掉
    holdComputer();
    setUndoHover(false);
    const preview = undoPreview();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    undoBlink = {
      at,
      // 只闪烁子、连线与优势边框；底色照旧，闪烁结束后再和其余变化一起画
      fade: { pos: preview.fade.pos, lines: preview.fade.lines, borders: preview.fade.borders },
      steps: still ? 1 : BLINK_STEPS,
      interval: still ? STILL_HOLD : BLINK_INTERVAL,
      start: 0,
      last: 0,
      step: 0,
      on: true,
      frame: 0,
    };
    paint();
    updateUndo();
    undoBlink.frame = requestAnimationFrame(advanceUndoBlink);
  }

  /** 停止悔棋的闪烁（换一局、进入引导时；局面没有变过时不必） */
  function cancelUndoBlink() {
    if (!undoBlink) return;
    cancelAnimationFrame(undoBlink.frame);
    undoBlink = null;
  }

  function setUndoBlinkOn(on) {
    if (undoBlink.on === on) return;
    undoBlink.on = on;
    paint();
  }

  /**
   * 与强制落子的闪烁同一节奏（见 advanceAuto）：偶数拍亮、奇数拍灭，时间走完后悔棋落地。
   * 灭的那一拍，将失效的子、连线、优势边框都不画；其余的内容保持不变
   */
  function advanceUndoBlink(now) {
    if (undoBlink.start === 0 || now - undoBlink.last > BLINK_RESUME_GAP) {
      undoBlink.start = now;
      undoBlink.step = 0;
      setUndoBlinkOn(true);
    }
    undoBlink.last = now;
    const elapsed = now - undoBlink.start;
    const step = Math.min(undoBlink.steps - 1, Math.floor(elapsed / undoBlink.interval));
    if (step !== undoBlink.step) {
      undoBlink.step = step;
      setUndoBlinkOn(step % 2 === 0);
    }
    if (elapsed >= undoBlink.steps * undoBlink.interval) {
      landUndo();
      return;
    }
    undoBlink.frame = requestAnimationFrame(advanceUndoBlink);
  }

  /** 悔棋的闪烁进行中点击了任意位置：剩下的闪烁跳过，立刻滚回（与点击跳过连锁反应一致） */
  function skipUndoBlink() {
    cancelAnimationFrame(undoBlink.frame);
    landUndo();
  }

  /** 闪烁结束：局面真正滚回，其余的变化一次画出 */
  function landUndo() {
    const at = undoBlink.at;
    undoBlink = null;
    moves = moves.slice(0, at.at);
    history = history.slice(0, at.at);
    state = Tutorial.replayMoves(moves) || Game.createGame();
    // 悔棋之后不标原来的那几步：只把最后一颗子（连锁反应的最后一颗强制落子）画成双环，落下下一手就恢复原来的标法
    undid = true;
    render();
    // 鼠标还停在按钮上：接着预览下一次悔棋
    if (btnUndo.matches(':hover') && !btnUndo.disabled) setUndoHover(true);
  }

  /* ---------- 规则引导 ---------- */

  /** 显示引导面板，并把“重新开始”置为不可用 */
  function showPanel() {
    panelActions = null;
    tutorialEl.hidden = false;
    btnNew.disabled = true;
    // 面板占去一行，棋盘马上按剩下的地方重新排
    layout();
  }

  /** 收起引导面板：此后是普通对局，棋盘占回面板让出的地方 */
  function hidePanel() {
    clearFast();
    lesson = null;
    panel = null;
    panelActions = null;
    tutorialEl.hidden = true;
    btnNew.disabled = false;
    updateInfo();
    layout();
  }

  /**
   * 之前的那一局：着法回放得出就摆回去——没下完的接着下，下完的（全部下满）显示出结果，可以回顾；
   * 回放不出（着法不对）才开新的一局
   */
  function restoreGame() {
    const board = settings.game ? Tutorial.replayMoves(settings.game) : null;
    if (board) {
      moves = settings.game.slice();
      history = settings.game.slice();
      historyBase = 0;
      return board;
    }
    moves = [];
    history = [];
    historyBase = 0;
    return Game.createGame();
  }

  /** 开始（或接着）引导：从新的一局起步；只补讲几种情况时直接摆出第一个局面 */
  function enterLesson(progress) {
    cancelAuto();
    lesson = progress;
    freshBoard();
    showPanel();
    if (lesson.stage === 'supplement') return loadSupplement();
    render();
  }

  /** 欢迎页上点了开始：接着上次探索到一半的那一局，或者从基础的三手开始 */
  function beginLesson() {
    if (lesson.resume) {
      const board = Tutorial.resume(lesson, settings.tutorial.explore);
      if (board) {
        state = board;
        // 这一局之前落下的子也算进 moves：之后再存时才是完整的一局
        moves = settings.tutorial.explore.slice();
        history = moves.slice();
        historyBase = 0;
      } else {
        // 记下的那一局已经不能接着下了（着法不对，或已经下完）：从头来
        lesson = Tutorial.start(null);
        lesson.stage = 'basic';
      }
    } else {
      lesson.stage = 'basic';
    }
    render();
  }

  /**
   * 退出引导也算看过：没讲过的几种照“完成”那样记成 0，以后不当作新增的来补讲，下次打开不再自动进入。
   * 自己探索时这一局当作普通对局接着下；
   * 其余阶段棋盘上是引导用的局面，回到之前没下完的那一局，没有就开新的一局。
   */
  function exitLesson() {
    const keep = lesson.stage === 'explore';
    cancelAuto();
    // 先趁进度还在时记下“看过”，再收起面板
    lesson.stage = 'done';
    persist();
    if (!keep) state = restoreGame();
    hidePanel();
    render();
  }

  /**
   * 结束引导，记下看过。整套引导结束时开始新的一局；
   * 只补讲了几种情况的那一次（规则说明更新过）回到玩家原来没下完的那一局，没有才开新的一局。
   */
  function finishLesson() {
    cancelAuto();
    lesson.stage = 'done';
    // 先趁进度还在时记下“看过”，再收起面板
    persist();
    if (lesson.brief) {
      state = restoreGame();
    } else {
      freshBoard();
    }
    hidePanel();
    render();
  }

  /** 点了“继续”：这一张卡片讲完了 */
  function told() {
    const stage = lesson.stage;
    Tutorial.next(lesson);
    // 还排着卡片：接着显示下一张。结算前排着的卡片讲完后，轮到结算的那一段
    if (lesson.queue.length || stage === 'result') return refreshPanel();
    // 补充阶段换下一种情况（都补完就停在最后一步）；最后一步上是“回到我的对局”
    if (stage === 'supplement') return loadSupplement();
    if (stage === 'done') return finishLesson();
    // 回到自己探索：被卡片拦下的强制落子现在开始闪烁
    render();
  }

  /** 跳到总结：这一局不下完了，直接看遇到了哪些情况 */
  function toSummary() {
    cancelAuto();
    lesson.queue = [];
    lesson.paused = false;
    lesson.stage = 'summary';
    refreshPanel();
    persist();
  }

  /** 总结之后：把还没讲过的情况用摆好的局面补上 */
  function beginSupplement() {
    cancelAuto();
    Tutorial.beginSupplement(lesson, Tutorial.missing(lesson).list);
    return loadSupplement();
  }

  /** 补充阶段：把轮到的那种情况的摆好的局面放到棋盘上 */
  function loadSupplement() {
    cancelAuto();
    if (lesson.stage !== 'supplement') return refreshPanel();
    const prepared = Tutorial.position(lesson.supplement.list[lesson.supplement.index]).moves;
    state = Tutorial.replayMoves(prepared);
    moves = [];
    // 摆好的局面：它自己的着法也记进 history（玩家在这里落子后，连锁反应才算得准），但不算谁刚下的
    history = prepared.slice();
    historyBase = history.length;
    // 先记下摆好的局面的样子再渲染：渲染时的结算要拿它比较，才知道玩家动过手没有
    Tutorial.loaded(lesson, Game.analyze(state));
    render();
  }

  /** 快进：过一会儿替双方落下一手。卡片显示期间、强制落子闪烁期间、暂停时不排下一手 */
  function scheduleFast() {
    clearFast();
    if (!lesson || lesson.stage !== 'fast' || lesson.paused || lesson.queue.length || auto) return;
    fastTimer = setTimeout(stepFast, FAST_INTERVAL);
  }

  function clearFast() {
    clearTimeout(fastTimer);
    fastTimer = 0;
  }

  function stepFast() {
    fastTimer = 0;
    if (!lesson || lesson.stage !== 'fast' || lesson.paused || lesson.queue.length || auto) return;
    const pos = Tutorial.pickMove(lesson, state);
    if (pos < 0) return;
    put(pos);
    render();
  }

  /** 引导中点了一格：引导说行才落子；不行就把它给的原因显示出来 */
  function playInLesson(pos) {
    const verdict = Tutorial.click(lesson, view, state, pos);
    if (!verdict.ok) {
      // wait：此刻本来就不接受落子（卡片显示中、快进、只看不动的局面），什么也不变
      if (!verdict.wait) refreshPanel();
      return;
    }
    put(pos);
    if (lesson.stage === 'basic') Tutorial.accepted(lesson);
    render();
  }

  /** 面板上的按钮 */
  function act(action) {
    if (!lesson) return;
    switch (action) {
      case 'start':
      case 'resume': return beginLesson();
      case 'exit': return exitLesson();
      case 'explore':
      case 'fast':
        Tutorial.choose(lesson, action);
        return render();
      case 'continue': return told();
      case 'pause':
        lesson.paused = true;
        clearFast();
        return updatePanel();
      case 'unpause':
        lesson.paused = false;
        updatePanel();
        return scheduleFast();
      case 'summary': return toSummary();
      case 'supplement': return beginSupplement();
      case 'finish':
      case 'new': return finishLesson();
      default:
    }
  }

  /* ---------- 回顾棋局 ---------- */

  /**
   * 回顾棋局：翻到第 step 步；step 为 null 是回到结局、收起回顾栏。
   * 一步是一次自己选的着连同它引起的连锁反应（chain.js 的 plays）。翻到哪一步，棋盘上就是那一步下完后的样子，
   * 标出的几步与对局下到那里时一样：这一步与它前面连着由同一方选的每一步，自己选的着画成双环、连同它的连锁反应铺琥珀色底色；
   * 信息区的得分、执子方也是当时的。
   * 第 0 步是还没落子的空棋盘。只有下完的一局才回顾；每翻一步都记进设置（见 persist）。
   */
  function reviewAt(step) {
    if (step !== null) {
      if (!view.gameOver) return;
      const list = Chain.plays(history);
      const n = Math.max(0, Math.min(list.length, step));
      const shown = list.slice(0, n).reduce((count, play) => count + play.chain.length, 0);
      const board = shown ? Tutorial.replayMoves(history.slice(0, shown)) : Game.createGame();
      const opened = reviewEl.hidden;
      review = { step: n, total: list.length, state: board, info: Game.analyze(board), plays: n ? Chain.streak(history.slice(0, shown)) : [] };
      reviewEl.hidden = false;
      updateReviewBar();
      // 回顾栏占去一行，棋盘按剩下的地方重新排
      if (opened) layout();
    } else {
      if (!review) return;
      review = null;
      reviewEl.hidden = true;
      layout();
    }
    render();
  }

  /** 回顾栏上的步数，以及翻到两头时不可用的按钮 */
  function updateReviewBar() {
    if (!review) return;
    reviewStepEl.textContent = t('review-step', { n: review.step, total: review.total });
    btnReviewPrev.disabled = review.step === 0;
    btnReviewNext.disabled = review.step === review.total;
  }

  /** 换了一局（重新开始、进入引导）：不再回顾，回顾栏收起。之后由调用处重新渲染 */
  function closeReview() {
    if (!review) return;
    review = null;
    reviewEl.hidden = true;
    layout();
  }

  /**
   * 打开页面时进入哪一种：
   * 第一次打开（或从介绍页的链接来）自动开始引导；看过引导的人遇到规则说明更新，只补讲更新过的几种；
   * 否则是普通对局，接着上次没下完的那一局。
   */
  function start() {
    const url = new URL(window.location.href);
    const linked = url.searchParams.get(TUTORIAL_QUERY) === '1';
    if (linked) {
      // 参数只用一次：从地址栏去掉，刷新时不反复进入
      url.searchParams.delete(TUTORIAL_QUERY);
      try {
        window.history.replaceState(null, '', url);
      } catch (error) {
        // 这个地址上不允许改：参数留着也无妨
      }
    }
    const saved = settings.tutorial;
    if (linked || !saved.seen) return enterLesson(Tutorial.start(saved.explore));
    const outdated = Tutorial.outdated(saved);
    if (outdated.length) return enterLesson(Tutorial.startSupplement(outdated, 'tu-updated'));
    // 上次回顾到哪里：记在设置里，摆回那一局之后接着回顾（只对下完的一局有效）
    const resumed = settings.review;
    state = restoreGame();
    render();
    if (resumed !== null) reviewAt(resumed);
    // 记下的那一局已经不能用了：把它清掉
    if (settings.game && moves.length === 0) persist();
  }

  function handleKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const onButton = event.target instanceof Element && event.target.tagName === 'BUTTON';
    if (onButton && (event.key === 'Enter' || event.key === ' ')) return;
    // 在语言菜单里敲字母是在选语言，不是快捷键
    const tag = event.target instanceof Element ? event.target.tagName : '';
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (review) {
      // 回顾棋局：左右方向键一步一步翻，Home / End 到开头、结尾，Esc 回到结局
      const step = { ArrowLeft: review.step - 1, ArrowRight: review.step + 1, Home: 0, End: review.total }[event.key];
      if (step !== undefined) {
        event.preventDefault();
        return reviewAt(step);
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        return reviewAt(null);
      }
    }

    switch (event.key.toLowerCase()) {
      case 'n': newGame(); break;
      case 'r': rotate(); break;
      case 't': toggleTheme(); break;
      default: return;
    }
    event.preventDefault();
  }

  stage.addEventListener('click', (event) => {
    // 跳过连锁反应的那一下点击不算落子；轮到电脑、悔棋正在闪烁时玩家不能落子
    if (auto || busy || skipClick || thinking || undoBlink) return;
    const pos = cellAt(event);
    if (lesson) return playInLesson(pos);
    if (Game.isLegalMove(state, pos)) {
      put(pos);
      render();
    }
  });
  window.addEventListener('pointerdown', (event) => {
    // 跳过连锁反应、跳过悔棋闪烁的那一下点击不算落子
    skipClick = auto !== null || undoBlink !== null;
    if (auto) skipAuto(event);
    if (undoBlink) skipUndoBlink();
  }, true);
  stage.addEventListener('pointermove', handlePointerMove);
  stage.addEventListener('pointerleave', () => setHover(-1));

  btnNew.addEventListener('click', () => newGame());
  btnRotate.addEventListener('click', rotate);
  // 悔棋：悬停在按钮上预览悔掉这一手之后的样子，点击就悔
  btnUndo.addEventListener('pointerenter', () => { if (!btnUndo.disabled) setUndoHover(true); });
  btnUndo.addEventListener('pointerleave', () => setUndoHover(false));
  btnUndo.addEventListener('click', () => { if (!btnUndo.disabled) undo(); });
  themeSelect.addEventListener('change', () => updateSettings({ theme: themeSelect.value }));
  btnTutorial.addEventListener('click', () => {
    if (!lesson) enterLesson(Tutorial.start(settings.tutorial.explore));
  });
  // 回顾棋局：从还没落子的空棋盘看起
  btnReview.addEventListener('click', () => reviewAt(0));
  btnReviewPrev.addEventListener('click', () => reviewAt(review.step - 1));
  btnReviewNext.addEventListener('click', () => reviewAt(review.step + 1));
  btnReviewExit.addEventListener('click', () => reviewAt(null));
  tutorialActionsEl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (button) act(button.dataset.action);
  });
  // 语言菜单里的选项：每种语言用它自己的名字
  for (const item of I18n.LANGS) {
    langSelect.append(new Option(item.name, item.code));
  }
  langSelect.addEventListener('change', () => updateSettings({ lang: langSelect.value }));
  // 对局方式：对局中途也能换（换成电脑执一方时，正轮到它就马上开始想）
  modeSelect.addEventListener('change', () => updateSettings(modePatch(modeSelect.value)));
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('resize', layout);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(layout).observe(area);
  }
  watchDensity();

  async function init() {
    // 先按默认设置排一次版：读取设置要等主进程回复，这期间窗口不够大的话，
    // 样式表里的默认大小会溢出，滚动条出现又消失，ResizeObserver 会报“通知未送达”
    layout();
    if (api) {
      try {
        settings = await api.getSettings();
      } catch (error) {
        settings = { ...DEFAULT_SETTINGS };
      }
    } else {
      settings = loadLocalSettings() || defaultSettings();
    }
    applySettings();
    start();
    root.dataset.ready = 'true';
  }

  init();
})();
