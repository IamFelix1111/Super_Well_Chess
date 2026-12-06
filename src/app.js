(function () {
  'use strict';

  const Game = window.SuperWellChess;
  const Layout = window.SuperWellLayout;
  const api = hasApi(window.electronAPI) ? window.electronAPI : null;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BLOCK_SIZE = 150;
  const SIDE_LABELS = { top: '上方', right: '右侧', bottom: '下方', left: '左侧' };
  const DEFAULT_SETTINGS = { theme: 'dark', side: 'top' };

  const root = document.documentElement;
  const area = document.getElementById('board-area');
  const stage = document.getElementById('stage');
  const boardEl = document.getElementById('board');
  const ultimateEl = document.getElementById('ultimate');
  const scoreRedEl = document.getElementById('score-red');
  const scoreBlueEl = document.getElementById('score-blue');
  const turnEl = document.getElementById('turn');
  const btnNew = document.getElementById('btn-new');
  const btnRotate = document.getElementById('btn-rotate');
  const btnTheme = document.getElementById('btn-theme');

  let state = Game.createGame();
  let settings = { ...DEFAULT_SETTINGS };
  let busy = false;

  const blockViews = [];
  const cellViews = [];
  const lineViews = [];

  function hasApi(candidate) {
    return Boolean(candidate)
      && typeof candidate.getSettings === 'function'
      && typeof candidate.setSettings === 'function'
      && typeof candidate.confirmRestart === 'function';
  }

  function svgElement(name, attributes) {
    const element = document.createElementNS(SVG_NS, name);
    for (const key of Object.keys(attributes)) {
      element.setAttribute(key, attributes[key]);
    }
    return element;
  }

  function buildBlock(container, block) {
    const svg = svgElement('svg', {
      viewBox: `0 0 ${BLOCK_SIZE} ${BLOCK_SIZE}`,
      class: 'block',
      'aria-hidden': 'true',
    });
    svg.dataset.block = String(block);

    svg.appendChild(svgElement('path', {
      class: 'grid-lines',
      d: 'M.5 0V150M50.5 0V150M100.5 0V150M149.5 0V150M0 .5H150M0 50.5H150M0 100.5H150M0 149.5H150',
    }));

    const cells = svgElement('g', { class: 'cells' });
    for (let i = 0; i < Game.CELLS_PER_BLOCK; i++) {
      const pos = block * Game.CELLS_PER_BLOCK + i;
      const cx = (i % 3) * 50 + 25;
      const cy = Math.floor(i / 3) * 50 + 25;
      const cell = svgElement('g', { class: 'cell' });
      cell.dataset.pos = String(pos);
      cell.appendChild(svgElement('rect', { class: 'hit', x: cx - 25, y: cy - 25, width: 50, height: 50 }));
      cell.appendChild(svgElement('circle', { class: 'ghost', cx, cy, r: 15 }));
      cell.appendChild(svgElement('circle', { class: 'piece', cx, cy, r: 15 }));
      cells.appendChild(cell);
      cellViews[pos] = cell;
    }
    svg.appendChild(cells);

    const lines = svgElement('g', { class: 'win-lines' });
    for (let index = 0; index < Game.LINES.length; index++) {
      const horizontal = index < 3;
      const at = (index % 3) * 50 + 25;
      const line = svgElement('line', {
        class: 'win',
        x1: horizontal ? 0 : at,
        y1: horizontal ? at : 0,
        x2: horizontal ? BLOCK_SIZE : at,
        y2: horizontal ? at : BLOCK_SIZE,
      });
      lines.appendChild(line);
      lineViews.push({ element: line, block, index });
    }
    svg.appendChild(lines);

    svg.appendChild(svgElement('rect', { class: 'border-advantage', x: 0, y: 0, width: BLOCK_SIZE, height: BLOCK_SIZE }));
    svg.appendChild(svgElement('rect', { class: 'border-allowed', x: -0.5, y: -0.5, width: BLOCK_SIZE + 1, height: BLOCK_SIZE + 1 }));

    container.appendChild(svg);
    blockViews[block] = svg;
  }

  function build() {
    for (let block = 0; block < Game.REGULAR_BLOCKS; block++) {
      buildBlock(boardEl, block);
    }
    buildBlock(ultimateEl, Game.ULTIMATE_BLOCK);
  }

  function sideOf(value) {
    return value === Game.RED ? 'red' : value === Game.BLUE ? 'blue' : '';
  }

  function render() {
    const info = Game.analyze(state);
    const legal = new Set(info.legal);

    for (let pos = 0; pos < Game.CELLS; pos++) {
      const owner = sideOf(info.effective[pos]);
      cellViews[pos].setAttribute('class', `cell${owner ? ` ${owner}` : ''}${legal.has(pos) ? ' legal' : ''}`);
    }

    for (const view of lineViews) {
      const owner = sideOf(Game.lineOwner(info.effective, view.block * Game.CELLS_PER_BLOCK, view.index));
      view.element.setAttribute('class', `win${owner ? ` ${owner}` : ''}`);
    }

    for (let block = 0; block < Game.BLOCKS; block++) {
      const owner = sideOf(info.advantages[block]);
      blockViews[block].setAttribute('class', `block${owner ? ` advantage-${owner}` : ''}${info.allowed === block ? ' allowed' : ''}`);
    }

    scoreRedEl.textContent = String(info.redScore);
    scoreBlueEl.textContent = String(info.blueScore);

    if (info.gameOver) {
      turnEl.textContent = info.winner === Game.DRAW ? '平局' : info.winner === Game.RED ? '红胜' : '蓝胜';
      turnEl.dataset.result = info.winner === Game.DRAW ? 'draw' : sideOf(info.winner);
      turnEl.classList.add('game-over');
    } else {
      const owner = sideOf(info.turn);
      turnEl.textContent = owner === 'red' ? '红方\n执子' : '蓝方\n执子';
      turnEl.dataset.result = owner;
      turnEl.classList.remove('game-over');
      stage.dataset.turn = owner;
    }
  }

  function layout() {
    // unitFor 接收窗口内容区尺寸（含工具栏），与主进程的计算口径一致
    const unit = Layout.unitFor(settings.side, root.clientWidth, root.clientHeight);
    root.style.setProperty('--u', String(unit));
    root.style.setProperty('--gap', `${Layout.spacing(unit).gap}px`);
    return unit;
  }

  function applySettings() {
    root.dataset.theme = settings.theme;
    root.dataset.side = settings.side;
    btnTheme.textContent = settings.theme === 'light' ? '主题：浅色' : '主题：深色';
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
      const confirmed = api ? await api.confirmRestart() : window.confirm('当前对局尚未结束，确定重新开始吗？');
      if (!confirmed) return;
    }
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
    const cell = event.target instanceof Element ? event.target.closest('.cell') : null;
    if (!cell || busy) return;
    if (Game.place(state, Number(cell.dataset.pos))) render();
  });

  btnNew.addEventListener('click', () => newGame());
  btnRotate.addEventListener('click', rotate);
  btnTheme.addEventListener('click', toggleTheme);
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('resize', layout);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(layout).observe(area);
  }

  async function init() {
    if (api) {
      try {
        settings = await api.getSettings();
      } catch (error) {
        settings = { ...DEFAULT_SETTINGS };
      }
    }
    build();
    applySettings();
    render();
    root.dataset.ready = 'true';
  }

  init();
})();
