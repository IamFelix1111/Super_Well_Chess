(function () {
  'use strict';

  const Game = window.SuperWellChess;
  const Chain = window.SuperWellChain;
  const Layout = window.SuperWellLayout;
  const Render = window.SuperWellRender;
  const api = hasApi(window.electronAPI) ? window.electronAPI : null;

  const SIDE_LABELS = { top: '上方', right: '右侧', bottom: '下方', left: '左侧' };
  const DEFAULT_SETTINGS = { theme: 'dark', side: 'top' };
  const STORAGE_KEY = 'super-well-chess.settings';
  // 只剩一个合法位置时，棋子闪烁三下（亮、灭、亮、灭、亮）后自动落子
  const BLINK_STEPS = 5;
  const BLINK_INTERVAL = 200;
  // 两帧之间隔了这么久，说明页面中途不可见：恢复后从头再闪
  const BLINK_RESUME_GAP = 500;
  // 系统要求减少动效时不闪烁，静止显示片刻再落子
  const STILL_HOLD = 600;

  const root = document.documentElement;
  const area = document.getElementById('board-area');
  const stage = document.getElementById('stage');
  const scoreRedEl = document.getElementById('score-red');
  const scoreBlueEl = document.getElementById('score-blue');
  const turnEl = document.getElementById('turn');
  const btnNew = document.getElementById('btn-new');
  const btnRotate = document.getElementById('btn-rotate');
  const btnTheme = document.getElementById('btn-theme');
  const themeColorEl = document.querySelector('meta[name="theme-color"]');

  // 两块画布：棋盘上是 9 个常规宫格，另一块只有终极宫格
  const surfaces = [
    { canvas: document.querySelector('#board canvas'), blocks: Array.from({ length: Game.REGULAR_BLOCKS }, (_, block) => block) },
    { canvas: document.querySelector('#ultimate canvas'), blocks: [Game.ULTIMATE_BLOCK] },
  ].map((surface) => ({ ...surface, context: surface.canvas.getContext('2d'), dpr: 1 }));

  let state = Game.createGame();
  // 最近一次渲染时的局面，绘制以它为准
  let view = Game.analyze(state);
  let settings = { ...DEFAULT_SETTINGS };
  let busy = false;
  // 画布的尺寸：格子大小、宫格间距、宫格区域距画布边缘的留白（CSS 像素）
  let geometry = { unit: 0, gap: 0, margin: 0 };
  // 鼠标悬停的合法格，-1 表示没有
  let hoverPos = -1;
  // 悬停预览的狭义连锁反应：这一手与之后一连串的强制落子
  let hoverMoves = null;
  // 用来跳过连锁反应的那一下点击，不再当作落子
  let skipClick = false;
  // 上一次布局的换边与格子大小，用来判断格子是否移位
  let layoutMark = { side: '', unit: -1 };
  // 等待自动落子的那一手：{ pos, current, rest, step, steps, interval, start, last, on, frame }
  // current 是正在闪烁的落子，rest 是连锁反应里排在它后面的强制落子
  let auto = null;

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

  function paint() {
    // 像素密度可能变了而画布的 CSS 尺寸没变（窗口挪到缩放比例不同的屏幕上），每次绘制前都核对像素数
    for (const surface of surfaces) fit(surface);
    const scene = Render.scene(view, marks());
    // 颜色随主题定义在样式表里
    const style = getComputedStyle(root);
    const color = (name) => style.getPropertyValue(`--${name}`).trim();
    const colors = {
      grid: color('grid'),
      green: color('green'),
      [Game.RED]: color('red'),
      [Game.BLUE]: color('blue'),
    };
    for (const surface of surfaces) {
      Render.draw(surface.context, scene, { ...geometry, dpr: surface.dpr, blocks: surface.blocks }, colors);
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
    // 悬停预览是整条狭义连锁反应：这一手，加上之后一连串的强制落子
    hoverMoves = pos < 0 ? null : Chain.chain(state, pos);
    paint();
  }

  function handlePointerMove(event) {
    // 触屏没有悬停：拖动过后不留下预览
    if (event.pointerType === 'touch') return setHover(-1);
    const pos = cellAt(event);
    setHover(!auto && pos >= 0 && Game.isLegalMove(state, pos) ? pos : -1);
  }

  function cancelAuto() {
    if (!auto) return;
    cancelAnimationFrame(auto.frame);
    auto = null;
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
    Game.place(state, pos);
    render();
  }

  /** 连锁反应进行中点击了任意位置：剩下的强制落子立即全部下完 */
  function skipAuto(event) {
    const pos = auto.pos;
    cancelAuto();
    for (const move of Chain.chain(state, pos)) Game.place(state, move.pos);
    render();
    // 指针正停在某一格上：按新的局面给出悬停预览
    const at = event.pointerType === 'touch' ? -1 : cellAt(event);
    if (at >= 0 && Game.isLegalMove(state, at)) setHover(at);
  }

  function render() {
    setHover(-1);
    view = Game.analyze(state);

    scoreRedEl.textContent = scoreText(view.redScore);
    scoreBlueEl.textContent = scoreText(view.blueScore);

    if (view.gameOver) {
      turnEl.textContent = view.winner === Game.DRAW ? '平局' : view.winner === Game.RED ? '红胜' : '蓝胜';
      turnEl.dataset.result = view.winner === Game.DRAW ? 'draw' : sideOf(view.winner);
      turnEl.classList.add('game-over');
    } else {
      const owner = sideOf(view.turn);
      turnEl.textContent = owner === 'red' ? '红方\n执子' : '蓝方\n执子';
      turnEl.dataset.result = owner;
      turnEl.classList.remove('game-over');
    }

    scheduleAuto(view);
    paint();
  }

  function layout() {
    // unitFor 接收窗口内容区尺寸（含工具栏），与主进程的计算口径一致
    const unit = Layout.unitFor(settings.side, root.clientWidth, root.clientHeight);
    geometry = { unit, gap: Layout.spacing(unit).gap, margin: Render.MARGIN * unit / Render.CELL };
    root.style.setProperty('--u', String(unit));
    root.style.setProperty('--gap', `${geometry.gap}px`);
    root.style.setProperty('--margin', `${geometry.margin}px`);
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

  function applySettings() {
    root.dataset.theme = settings.theme;
    root.dataset.side = settings.side;
    btnTheme.textContent = settings.theme === 'light' ? '主题：浅色' : '主题：深色';
    // 浏览器的地址栏、安装成应用后的标题栏跟随主题
    themeColorEl.content = getComputedStyle(root).getPropertyValue('--bg').trim();
    btnRotate.title = `切换终极宫格与信息的位置，当前在${SIDE_LABELS[settings.side]}（R）`;
    layout();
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

  function defaultSettings() {
    // 网页版没有保存过设置时，主题跟随系统
    const light = window.matchMedia('(prefers-color-scheme: light)').matches;
    return { ...DEFAULT_SETTINGS, theme: light ? 'light' : 'dark' };
  }

  /** 网页版把设置存在浏览器本地；内容不对时当作没有保存过 */
  function loadLocalSettings() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
      return {
        theme: saved.theme === 'light' ? 'light' : 'dark',
        side: Layout.SIDES.includes(saved.side) ? saved.side : DEFAULT_SETTINGS.side,
      };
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
  }

  function rotate() {
    return updateSettings({ side: Layout.nextSide(settings.side) });
  }

  function toggleTheme() {
    return updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' });
  }

  async function newGame() {
    if (busy) return;
    if (Game.analyze(state).placed > 0 && !Game.analyze(state).gameOver) {
      cancelAuto();
      const confirmed = api ? await api.confirmRestart() : window.confirm('当前对局尚未结束，确定重新开始吗？');
      if (!confirmed) {
        // 这一局继续：被取消的自动落子重新来
        scheduleAuto(Game.analyze(state));
        paint();
        return;
      }
    }
    cancelAuto();
    state = Game.createGame();
    render();
  }

  function handleKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const onButton = event.target instanceof Element && event.target.tagName === 'BUTTON';
    if (onButton && (event.key === 'Enter' || event.key === ' ')) return;

    switch (event.key.toLowerCase()) {
      case 'n': newGame(); break;
      case 'r': rotate(); break;
      case 't': toggleTheme(); break;
      default: return;
    }
    event.preventDefault();
  }

  stage.addEventListener('click', (event) => {
    // 跳过连锁反应的那一下点击不算落子
    if (auto || busy || skipClick) return;
    if (Game.place(state, cellAt(event))) render();
  });
  window.addEventListener('pointerdown', (event) => {
    skipClick = auto !== null;
    if (auto) skipAuto(event);
  }, true);
  stage.addEventListener('pointermove', handlePointerMove);
  stage.addEventListener('pointerleave', () => setHover(-1));

  btnNew.addEventListener('click', () => newGame());
  btnRotate.addEventListener('click', rotate);
  btnTheme.addEventListener('click', toggleTheme);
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
    render();
    root.dataset.ready = 'true';
  }

  init();
})();
