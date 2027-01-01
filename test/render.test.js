const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Game = require('../src/game.js');
const Chain = require('../src/chain.js');
const Render = require('../src/render.js');

const { RED, BLUE, EMPTY, ANY_BLOCK, ULTIMATE_BLOCK, REGULAR_CELLS, CELLS } = Game;
const PREVIEW = Render.PREVIEW_OPACITY;
const COLORS = { grid: '#grid', green: '#green', [RED]: '#red', [BLUE]: '#blue' };

// 测试内独立定义的宫格形状
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8]];
const NO_LINES = [RED, BLUE, RED, BLUE, RED, BLUE, RED, BLUE, BLUE];
const RED_ONLY_LINES = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, BLUE];
const BLUE_ONLY_LINES = [BLUE, BLUE, BLUE, RED, RED, BLUE, RED, BLUE, RED];
// 红方落子前：落子后同时连成一行一列，并使宫格成为优势宫格
const RED_WINNING_DROP = [RED, RED, EMPTY, RED, BLUE, RED, BLUE, BLUE, RED];

function boardWith(blocks, lastPos) {
  const state = Game.createGame();
  blocks.forEach((cells, block) => {
    if (!cells) return;
    cells.forEach((side, i) => {
      state.board[block * 9 + i] = side;
    });
  });
  state.lastPos = lastPos;
  return state;
}

/** 给一幅“要画的图形”里的每个图形起名，方便比较 */
function names(scene) {
  const rings = scene.rings.map((ring) => `ring ${ring.block}.${ring.index} ${ring.side}`);
  const lines = scene.lines.map((line) => `line ${line.block}.${line.index} ${line.side}`);
  const borders = scene.borders.flatMap((border, block) => (border ? [`border ${block} ${border.side}`] : []));
  return [...rings, ...lines, ...borders].sort();
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 记下每次调用的假画笔 */
function fakeContext(width, height) {
  const calls = [];
  let path = [];
  const saved = [];
  const state = { strokeStyle: '', fillStyle: '', lineWidth: 1, globalAlpha: 1, lineCap: 'butt', globalCompositeOperation: 'source-over' };
  const record = (name, extra = {}) => calls.push({
    name, style: state.strokeStyle, alpha: state.globalAlpha, width: state.lineWidth, composite: state.globalCompositeOperation, ...extra,
  });
  const ctx = {
    canvas: { width, height },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(value) { state.strokeStyle = value; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(value) { state.fillStyle = value; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(value) { state.lineWidth = value; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(value) { state.globalAlpha = value; },
    get lineCap() { return state.lineCap; },
    set lineCap(value) { state.lineCap = value; },
    get globalCompositeOperation() { return state.globalCompositeOperation; },
    set globalCompositeOperation(value) { state.globalCompositeOperation = value; },
    setTransform(...args) { calls.push({ name: 'setTransform', args }); },
    clearRect(...args) { calls.push({ name: 'clearRect', args }); },
    save() { saved.push({ ...state }); },
    restore() { Object.assign(state, saved.pop()); },
    beginPath() { path = []; },
    moveTo(x, y) { path.push(['moveTo', x, y]); },
    lineTo(x, y) { path.push(['lineTo', x, y]); },
    rect(x, y, w, h) { path.push(['rect', x, y, w, h]); },
    arc(x, y, r) { path.push(['arc', x, y, r]); },
    stroke() { record('stroke', { path }); },
    strokeRect(...args) { record('strokeRect', { args }); },
    fillRect(...args) { record('fillRect', { args, style: state.fillStyle }); },
    fill(rule) { record('fill', { path, rule }); },
  };
  const of = (name) => calls.filter((call) => call.name === name);
  const rings = () => of('stroke').filter((call) => call.path[0][0] === 'arc');
  const rules = () => of('stroke').filter((call) => call.path[0][0] === 'moveTo');
  return { ctx, calls, of, rings, rules };
}

const BOARD_VIEW = { unit: 50, gap: 40, margin: 4, dpr: 1, blocks: [0, 1, 2, 3, 4, 5, 6, 7, 8] };
const ULTIMATE_VIEW = { unit: 50, gap: 40, margin: 4, dpr: 1, blocks: [ULTIMATE_BLOCK] };

test('开局第一手不画绿框；之后绿框围着允许落子的宫格', () => {
  assert.deepEqual(Render.scene(Game.analyze(Game.createGame()), []).frames, []);
  assert.equal(Render.scene(Game.analyze(Game.createGame()), []).boardFrame, false);

  const state = Game.createGame();
  Game.place(state, 13);
  const scene = Render.scene(Game.analyze(state), []);
  assert.deepEqual(scene.frames, [4]);
  assert.equal(scene.boardFrame, false);
  assert.deepEqual(names(scene), ['ring 1.4 1']);

  // 上一步指向的宫格（第 0 宫）已满，可以任意落子：绿框画在整个棋盘的外围
  const anywhere = Game.analyze(boardWith([NO_LINES], 0));
  assert.equal(anywhere.allowed, ANY_BLOCK);
  assert.equal(Render.scene(anywhere, []).boardFrame, true);
  assert.deepEqual(Render.scene(anywhere, []).frames, []);
});

test('悬停预览的绿框：这一步连同连锁反应落完之后允许落子的宫格，半透明；与现在的绿框重合时不另画', () => {
  // 棋盘上只有第 4 宫正中一颗红子（上一手下的）：现在只能在第 4 宫落子，绿框在第 4 宫
  const one = [EMPTY, EMPTY, EMPTY, EMPTY, RED, EMPTY, EMPTY, EMPTY, EMPTY];
  const info = Game.analyze(boardWith([null, null, null, null, one], 40));
  assert.deepEqual(Render.scene(info, []).frames, [4]);
  // 没有预览（null、不传都一样）
  assert.deepEqual([Render.scene(info, []).previewFrames, Render.scene(info, []).previewBoardFrame], [[], false]);
  assert.deepEqual([Render.scene(info, [], null, null, null, null).previewFrames, Render.scene(info, [], null, null, null, null).previewBoardFrame], [[], false]);

  // 落完之后轮到对方在第 2 宫落子
  const toBlock2 = { gameOver: false, placed: 6, allowed: 2, turn: BLUE };
  const preview = Render.scene(info, [], null, null, null, toBlock2);
  assert.deepEqual([preview.frames, preview.boardFrame], [[4], false]);
  assert.deepEqual([preview.previewFrames, preview.previewBoardFrame], [[2], false]);

  // 落完之后可以任意落子：预览的绿框围着整个棋盘，现在的绿框照旧
  const anywhere = { gameOver: false, placed: 6, allowed: ANY_BLOCK, turn: BLUE };
  const wide = Render.scene(info, [], null, null, null, anywhere);
  assert.deepEqual([wide.frames, wide.boardFrame], [[4], false]);
  assert.deepEqual([wide.previewFrames, wide.previewBoardFrame], [[], true]);

  // 与现在的绿框重合：不另画（同一宫格，或同样是整个棋盘）
  assert.deepEqual(Render.scene(info, [], null, null, null, { ...toBlock2, allowed: 4 }).previewFrames, []);
  const boardNow = Game.analyze(boardWith([NO_LINES], 0));
  assert.equal(boardNow.allowed, ANY_BLOCK);
  assert.equal(Render.scene(boardNow, [], null, null, null, anywhere).previewBoardFrame, false);

  // 这一步落完对局就结束：没有预览的绿框
  assert.deepEqual([Render.scene(info, [], null, null, null, { ...toBlock2, gameOver: true }).previewFrames,
    Render.scene(info, [], null, null, null, { ...anywhere, gameOver: true }).previewBoardFrame], [[], false]);

  // 与 chain.js 连起来：下在 13 之后该在第 4 宫落子；悬停在第 36 格（第 4 宫的第 0 格），落完之后对方在第 0 宫落子
  const state = Game.createGame();
  Game.place(state, 13);
  const chained = Render.scene(Game.analyze(state), [], null, null, null, Chain.after(state, 36));
  assert.deepEqual([chained.frames, chained.previewFrames], [[4], [0]]);

  // draw：预览的绿框与绿框同一位置、同一粗细，不透明度是预览的。宫格按顺序画：第 2 宫在前，第 4 宫在后
  const painter = fakeContext(1072, 308);
  Render.draw(painter.ctx, preview, BOARD_VIEW, COLORS);
  assert.deepEqual(painter.of('strokeRect').filter((call) => call.style === '#green').map((call) => [call.args, call.alpha, call.width]), [
    [[382.5, 2.5, 153, 153], PREVIEW, 3], [[192.5, 192.5, 153, 153], 1, 3],
  ]);
  // 整个棋盘外围的预览绿框
  const none = { rings: [], lines: [], borders: new Array(10).fill(null), frames: [] };
  const outer = fakeContext(1072, 308);
  Render.draw(outer.ctx, { ...none, previewBoardFrame: true }, BOARD_VIEW, COLORS);
  assert.deepEqual(outer.of('strokeRect').map((call) => [call.args, call.style, call.alpha]), [[[2.5, 2.5, 533, 533], '#green', PREVIEW]]);
  assert.equal(outer.calls[outer.calls.length - 1].alpha, 1, '画完之后不留半透明');

  // 页面：悬停的那一步和它引起的连锁反应落完之后的局面交给 scene；接下来轮到的一方写在执子方旁边
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const setHover = app.slice(app.indexOf('function setHover(pos)'), app.indexOf('function handlePointerMove('));
  assert.ok(setHover.includes('hoverAfter = hoverMoves ? Chain.after(state, pos) : null;'), 'setHover does not work out the position after the preview');
  assert.ok(setHover.indexOf('hoverAfter =') < setHover.indexOf('paint();'));
  for (const call of ['paint();', 'updateInfo();', 'fitInfo();']) assert.ok(setHover.includes(call), `setHover does not say “${call}”`);
  assert.ok(app.includes('Render.scene(view, marks(), panel, plays, certain, hoverAfter, undo, { opacities: theme.opacities })'));
  assert.ok(app.includes('const coming = undo ? undo.after.turn'));
  assert.ok(app.includes('(!review && hoverAfter && !hoverAfter.gameOver) ? hoverAfter.turn : null;'));
  assert.ok(app.includes('nextEl.hidden = coming === null;'));
  assert.ok(app.includes("nextEl.textContent = coming === Game.RED ? t('next-red') : t('next-blue');"));
  assert.ok(app.includes('extraEl.hidden = forecastEl.hidden && nextEl.hidden;'));
  // 那一行不占文档流（执子方的位置不因它显隐而改变），由脚本钉在执子方右边的空位里，放不下时放到执子方下方
  assert.ok(app.includes('if (beside >= FORECAST_MIN) {'), 'the extra row is placed beside the turn text whenever that fits');
  assert.ok(app.includes("extraEl.style.setProperty('--fit', String(Math.min(1, beside)));"));
  assert.ok(app.includes("extraEl.style.left = `${turnRect.right - cellRect.left + columnGap}px`;"));
  assert.ok(app.includes("extraEl.style.top = `${turnRect.bottom - cellRect.top + 1}px`;"));
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.ok(page.includes('<span class="turn-extra" id="turn-extra" hidden><span id="forecast" hidden></span><span id="next" hidden></span></span>'), 'the page does not hold the two translucent items in one row');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /#next \{[^}]*opacity: var\(--opacity-preview, 0\.55\);/);
  assert.match(css, /#next\[hidden\] \{\s*display: none;/);
  assert.match(css, /\.turn-extra \{[^}]*position: absolute;/);
  assert.match(css, /\.turn-extra\[hidden\] \{\s*display: none;/);
  assert.match(css, /\.info-turn \{[^}]*position: relative;/);
});

test('悔棋的预览：将失效的子、连线、优势边框与底色变淡；预览悔棋之后的绿框与最后一子的双环', () => {
  // 第 4 宫只差 44 一格：红方刚下在 38，连成一线（第 0 条）、第 4 宫成为优势宫格、生成终极子 85。
  // 悔棋就是撤掉这一手：38 与 85 两颗子、那条线、第 4 宫的边框、38 上的底色都会消失，最后一颗子还是 38
  const info = Game.analyze(boardWith([null, null, null, null, [RED, RED, RED, RED, EMPTY, BLUE, RED, BLUE, BLUE]], 38));
  assert.deepEqual(info.allowed, 2);
  const fade = {
    pos: new Set([38, REGULAR_CELLS + 4]),
    lines: [{ block: 4, index: 0, side: RED }],
    borders: new Set([4]),
    tint: new Set([38]),
  };
  const after = { gameOver: false, placed: 7, allowed: 0, turn: RED };
  const plays = [{ move: 38, chain: [38] }];
  const scene = Render.scene(info, [], null, plays, null, null, { fade, after, last: 38 });

  // 失效的两颗子变淡（38 还是标出的双环，双环跟着变淡），预览里 38 再画一圈半透明的双环（盖在它上面）
  const ring = (block, index) => scene.rings.filter((item) => item.block === block && item.index === index);
  assert.deepEqual(ring(4, 2), [
    { block: 4, index: 2, side: RED, alpha: PREVIEW, double: true },
    { block: 4, index: 2, side: RED, alpha: PREVIEW, double: true },
  ]);
  assert.deepEqual(ring(9, 4), [{ block: 9, index: 4, side: RED, alpha: PREVIEW, double: false }]);
  // 没有失效的子照旧
  assert.deepEqual(ring(4, 0), [{ block: 4, index: 0, side: RED, alpha: 1, double: false }]);
  // 失效的连线与优势边框变淡；不经过 38 的那条线（36、39、42）悔棋之后还在，照旧
  assert.deepEqual(scene.lines, [
    { block: 4, index: 0, side: RED, alpha: PREVIEW },
    { block: 4, index: 3, side: RED, alpha: 1 },
  ]);
  assert.deepEqual(scene.borders[4], { side: RED, alpha: PREVIEW });
  // 现在的绿框照旧，悔棋之后允许落子的宫格画预览的绿框
  assert.deepEqual([scene.frames, scene.boardFrame, scene.previewFrames, scene.previewBoardFrame], [[2], false, [0], false]);
  // 底色是标出的那一手的，其中要撤销的画得更淡
  assert.deepEqual(scene.tint, [38]);
  assert.deepEqual(scene.tintFade, [38]);
  // 没有悔棋预览时没有这些（底色照常，也没有多画的半透明双环）
  assert.deepEqual(Render.scene(info, [], null, plays).tintFade, null);
  assert.equal(Render.scene(info, [], null, plays).rings.filter((item) => item.block === 4 && item.index === 2).length, 1);

  // draw：两圈双环（一圈变淡的、一圈预览的）都在 38 上，底色按预览的透明度变淡；预览的绿框半透明
  const painter = fakeContext(1072, 308);
  Render.draw(painter.ctx, scene, BOARD_VIEW, { ...COLORS, guide: '#guide' });
  // 第 4 宫左上角在 (194, 194)：38 是它的第 2 格，中心在 (319, 219)
  const at38 = painter.rings().filter((call) => call.path[0][1] === 319 && call.path[0][2] === 219);
  assert.deepEqual(at38.map((call) => [call.path[0][3], call.style, call.alpha]), [
    [15, '#red', PREVIEW], [Render.INNER, '#red', PREVIEW], [15, '#red', PREVIEW], [Render.INNER, '#red', PREVIEW],
  ]);
  assert.deepEqual(painter.of('fillRect').map((call) => [call.args, call.style, call.alpha]), [
    [[294, 194, 50, 50], '#guide', Render.GUIDE_OPACITY * PREVIEW],
  ]);
  assert.deepEqual(painter.of('strokeRect').filter((call) => call.style === '#green').map((call) => [call.args, call.alpha, call.width]), [
    [[2.5, 2.5, 153, 153], PREVIEW, 3],        // 第 0 宫：预览的绿框
    [[382.5, 2.5, 153, 153], 1, 3],            // 第 2 宫（上一手落在第 2 格）：现在的绿框
  ]);
  // 第 4 宫变淡的优势边框
  assert.deepEqual(painter.of('strokeRect').filter((call) => call.style === '#red').map((call) => [call.args, call.alpha, call.width]), [
    [[194, 194, 150, 150], PREVIEW, 2],
  ]);

  // 悔棋之后可以任意落子：预览的绿框围着整个棋盘；全撤光（last 为 -1）没有预览的双环
  const wide = Render.scene(info, [], null, plays, null, null, { fade, after: { ...after, allowed: ANY_BLOCK }, last: -1 });
  assert.deepEqual([wide.previewFrames, wide.previewBoardFrame], [[], true]);
  assert.equal(wide.rings.filter((item) => item.block === 4 && item.index === 2).length, 1);

  // 悔棋进行中的闪烁：灭的那一拍，将失效的子、连线、优势边框都不画（其余变化要等闪烁结束），底色照旧
  const blinkFade = { pos: fade.pos, lines: fade.lines, borders: fade.borders };
  const off = Render.scene(info, [], null, plays, null, null, { fade: blinkFade, fadeAlpha: 0 });
  const offRing = (block, index) => off.rings.filter((item) => item.block === block && item.index === index);
  assert.deepEqual(offRing(4, 2), [{ block: 4, index: 2, side: RED, alpha: 0, double: true }]);
  assert.deepEqual(offRing(9, 4), [{ block: 9, index: 4, side: RED, alpha: 0, double: false }]);
  assert.deepEqual(off.lines, [
    { block: 4, index: 0, side: RED, alpha: 0 },
    { block: 4, index: 3, side: RED, alpha: 1 },
  ]);
  assert.deepEqual(off.borders[4], { side: RED, alpha: 0 });
  assert.deepEqual([off.frames, off.previewFrames], [[2], []]);
  assert.equal(off.tintFade, null);
  const offPainter = fakeContext(1072, 308);
  Render.draw(offPainter.ctx, off, BOARD_VIEW, { ...COLORS, guide: '#guide' });
  assert.deepEqual(offPainter.of('strokeRect').filter((call) => call.style === '#green').map((call) => [call.args, call.alpha]), [
    [[382.5, 2.5, 153, 153], 1],
  ]);
  assert.deepEqual(offPainter.of('strokeRect').filter((call) => call.style === '#red'), []);
  assert.equal(offPainter.rings().filter((call) => call.path[0][1] === 319 && call.path[0][2] === 219).length, 0);
  assert.deepEqual(offPainter.of('fillRect').map((call) => [call.args, call.style, call.alpha]), [
    [[294, 194, 50, 50], '#guide', Render.GUIDE_OPACITY],
  ]);
  // 亮的那一拍照旧：与没有悔棋预览时一样
  assert.deepEqual(Render.scene(info, [], null, plays, null, null, { fade: blinkFade, fadeAlpha: 1 }).rings,
    Render.scene(info, [], null, plays).rings);
});

test('对局结束后不画绿框，已有的棋子、连线、优势边框照画', () => {
  const state = boardWith(new Array(10).fill(NO_LINES), 80);
  const info = Game.analyze(state);
  assert.equal(info.gameOver, true);
  const scene = Render.scene(info, []);
  assert.deepEqual(scene.frames, []);
  assert.equal(scene.boardFrame, false);
  assert.equal(scene.rings.length, CELLS);
  assert.ok(scene.rings.every((ring) => ring.alpha === 1));
  assert.ok(scene.lines.every((line) => line.alpha === 1));
});

test('实际的连线与优势边框按归属着色', () => {
  const info = Game.analyze(boardWith([
    RED_ONLY_LINES, BLUE_ONLY_LINES, null, null, null, null, null, null, null,
    NO_LINES.slice(0, 5).map((side, i) => (i === 0 ? RED : side)).concat(Array(4).fill(EMPTY)),
  ], 80));
  const scene = Render.scene(info, []);
  assert.deepEqual(scene.lines, [
    { block: 0, index: 0, side: RED, alpha: 1 },
    { block: 1, index: 0, side: BLUE, alpha: 1 },
  ]);
  assert.deepEqual(scene.borders.slice(0, 2), [{ side: RED, alpha: 1 }, { side: BLUE, alpha: 1 }]);
  // 优势宫格生成的终极子也要画
  assert.ok(names(scene).includes('ring 9.0 1'));
  assert.ok(names(scene).includes('ring 9.1 2'));
});

test('悬停的连锁反应：整条链的棋子、连线、终极子、优势边框半透明显示', () => {
  // 第 0 宫剩两格；下在第 7 格后，蓝方被迫下在第 7 宫，红方再被迫下在第 3 宫
  const state = boardWith([
    [RED, BLUE, RED, BLUE, RED, BLUE, BLUE, EMPTY, EMPTY],
    null,
    null,
    [RED, EMPTY, RED, BLUE, RED, BLUE, RED, BLUE, BLUE],
    NO_LINES,
    null,
    BLUE_ONLY_LINES,
    [BLUE, RED, RED, EMPTY, BLUE, RED, BLUE, RED, BLUE],
    BLUE_ONLY_LINES,
  ], 0);
  const info = Game.analyze(state);
  const moves = Chain.chain(state, 7);
  const scene = Render.scene(info, moves.map((move) => ({ move, alpha: PREVIEW })));

  const previewed = scene.rings.filter((ring) => ring.alpha === PREVIEW);
  assert.deepEqual(previewed.map((ring) => `${ring.block}.${ring.index} ${ring.side}`), ['0.7 1', '7.3 2', '9.7 2', '3.1 1', '9.3 1']);
  assert.deepEqual(scene.lines.filter((line) => line.alpha === PREVIEW).map((line) => `${line.block}.${line.index} ${line.side}`),
    ['7.3 2', '9.2 2', '3.0 1']);
  assert.deepEqual(scene.borders[7], { side: BLUE, alpha: PREVIEW });
  assert.deepEqual(scene.borders[3], { side: RED, alpha: PREVIEW });
  // 绿框围着允许落子的第 0 宫
  assert.deepEqual(scene.frames, [0]);
});

test('预览或闪烁优势边框时，允许落子的宫格上照样画绿框，不被挤掉', () => {
  // 第 1、2 宫已是红方优势宫，第 0 宫只差一格；下在那里会连成线并使第 0 宫成为优势宫格
  const state = boardWith([RED_WINNING_DROP, RED_ONLY_LINES, RED_ONLY_LINES], 9);
  const info = Game.analyze(state);
  assert.deepEqual(info.legal, [2]);
  const [move] = Chain.chain(state, 2);

  const preview = Render.scene(info, [{ move, alpha: PREVIEW }]);
  assert.deepEqual(preview.frames, [0]);
  assert.deepEqual(preview.borders[0], { side: RED, alpha: PREVIEW });

  const lit = Render.scene(info, [{ move, alpha: 1 }]);
  assert.deepEqual(lit.frames, [0]);
  assert.deepEqual(lit.borders[0], { side: RED, alpha: 1 });
  assert.deepEqual(lit.rings.filter((ring) => ring.alpha !== 1), []);

  const dark = Render.scene(info, [{ move, alpha: 0 }]);
  // 灭的那一拍绿框还在，只是盖着看不见的优势边框
  assert.deepEqual(dark.frames, [0]);
  // 这一手的棋子、终极子和 3 条线都还在图形列表里，只是透明度为 0（画的时候跳过）
  assert.equal(dark.rings.filter((ring) => ring.alpha === 0).length, 2);
  assert.equal(dark.lines.filter((line) => line.alpha === 0).length, 3);
});

test('终极宫格的优势边框也在预览之列，终极宫格上的绿框照样画', () => {
  const state = boardWith([
    NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES,
    NO_LINES, [RED, RED, EMPTY, RED, BLUE, RED, BLUE, RED, EMPTY],
  ], 80);
  const info = Game.analyze(state);
  const [move] = Chain.chain(state, 83);
  assert.equal(move.ultimateOwner, RED);
  const scene = Render.scene(info, [{ move, alpha: PREVIEW }]);
  assert.deepEqual(scene.borders[ULTIMATE_BLOCK], { side: RED, alpha: PREVIEW });
  assert.deepEqual(scene.frames, [ULTIMATE_BLOCK]);
  assert.deepEqual(scene.lines, [{ block: ULTIMATE_BLOCK, index: 0, side: RED, alpha: PREVIEW }]);
});

test('实际的优势边框上照样画绿框，两者互不影响', () => {
  // 第 4 宫是红方优势宫格，但还剩一格空着，可以下在那里
  const info = Game.analyze(boardWith([
    null, null, null, null, [RED, RED, RED, RED, BLUE, RED, BLUE, RED, EMPTY],
  ], 40));
  assert.equal(info.allowed, 4);
  assert.equal(info.advantages[4], RED);
  const scene = Render.scene(info, []);
  assert.deepEqual(scene.frames, [4]);
  assert.deepEqual(scene.borders[4], { side: RED, alpha: 1 });
});

test('随机对局中，悬停时预览的内容与连锁下完后的实际内容一致', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const random = mulberry32(seed);
    const state = Game.createGame();
    let info = Game.analyze(state);

    while (!info.gameOver) {
      const pos = info.legal[Math.floor(random() * info.legal.length)];
      const moves = Chain.chain(state, pos);
      const before = names(Render.scene(info, []));
      const preview = Render.scene(info, moves.map((move) => ({ move, alpha: PREVIEW })));
      for (const move of moves) Game.place(state, move.pos);
      const after = names(Render.scene(Game.analyze(state), []));

      const added = (list) => list.filter((name) => !before.includes(name));
      // 预览出来的都是对局里即将真实出现的，真实新增的也都预览到了
      assert.deepEqual(added(names(preview)), added(after), `seed ${seed}: 预览与实际不符`);
      // 绿框只围着允许落子的宫格（哪里都能下时围住整个棋盘，开局第一手之前不画），预览不改变它
      assert.deepEqual(preview.frames, info.allowed === ANY_BLOCK ? [] : [info.allowed]);
      assert.equal(preview.boardFrame, info.allowed === ANY_BLOCK && info.placed > 0);

      info = Game.analyze(state);
    }
  }
});

test('draw：网格每个宫格 8 条线，按 3×3 排在棋盘画布上，四边对齐像素', () => {
  const { ctx, calls, of, rings, rules } = fakeContext(1072, 308);
  Render.draw(ctx, Render.scene(Game.analyze(Game.createGame()), []), BOARD_VIEW, COLORS);

  assert.deepEqual(of('setTransform')[0].args, [1, 0, 0, 1, 0, 0]);
  assert.deepEqual(of('clearRect')[0].args, [0, 0, 1072, 308]);
  assert.equal(rings().length, 0);
  assert.equal(rules().length, 9 * 8);
  assert.ok(rules().every((call) => call.style === '#grid' && call.alpha === 1));

  // 第 0 宫的左上角在 (4, 4)：外圈网格线贴在宫格边线内侧，占 1 像素
  const first = rules().slice(0, 8).map((call) => call.path);
  assert.deepEqual(first[0], [['moveTo', 4.5, 4], ['lineTo', 4.5, 154]]);
  assert.deepEqual(first[1], [['moveTo', 4, 4.5], ['lineTo', 154, 4.5]]);
  assert.deepEqual(first[6], [['moveTo', 153.5, 4], ['lineTo', 153.5, 154]]);
  // 第 4 宫在正中：横竖各隔一个宫格的宽度与一道间距
  const middle = rules()[8 * 4].path;
  assert.deepEqual(middle, [['moveTo', 194.5, 194], ['lineTo', 194.5, 344]]);
});

test('draw：悬停预览是半透明的，排在它后面宫格的网格仍完全不透明', () => {
  // 开局没有绿框。悬停在第 0 宫时，预览的环是这块画布上半透明的最后一笔，
  // 透明度不能带到第 1~8 宫的网格上（那会让这些宫格的线发灰）
  const state = Game.createGame();
  const [move] = Chain.chain(state, 4);
  const painter = fakeContext(1072, 308);
  Render.draw(painter.ctx, Render.scene(Game.analyze(state), [{ move, alpha: PREVIEW }]), BOARD_VIEW, COLORS);

  const grid = painter.rules().filter((call) => call.style === '#grid');
  assert.equal(grid.length, 9 * 8);
  assert.ok(grid.every((call) => call.alpha === 1), '有网格线不是完全不透明的，画出来会发灰');
  assert.deepEqual(painter.rings().filter((call) => call.alpha === PREVIEW).map((call) => call.path), [
    [['arc', 79, 79, 15]],
  ]);
});

test('draw：棋子是环，连线贯通一行或一列，颜色与透明度按图形给定', () => {
  const info = Game.analyze(boardWith([
    RED_ONLY_LINES, null, null, null, null, null, null, null, null, NO_LINES.slice(0, 5),
  ], 80));
  const scene = Render.scene(info, []);

  const board = fakeContext(1072, 308);
  Render.draw(board.ctx, scene, BOARD_VIEW, COLORS);
  const rings = board.rings();
  assert.equal(rings.length, 9);
  // 第 0 宫左上角那一格的棋子
  const corner = rings.find((call) => call.path[0][1] === 29 && call.path[0][2] === 29);
  assert.deepEqual(corner.path, [['arc', 29, 29, 15]]);
  assert.equal(corner.style, '#red');
  assert.equal(corner.alpha, 1);
  assert.equal(corner.width, 2);
  // 第 0 宫只有顶行连成横线。线宽 3 像素时中心落在 29 会让两条边都压着半个像素，
  // 于是整条线让到 29.5，两条边对齐像素
  const lines = board.rules().filter((call) => call.style === '#red');
  assert.deepEqual(lines.map((call) => call.path), [
    [['moveTo', 4, 29.5], ['lineTo', 154, 29.5]],
  ]);
  assert.equal(lines[0].width, 3);

  // 终极宫格的棋子画在另一块画布上：一个由优势宫格生成，四个是直接下上去的
  const ultimate = fakeContext(308, 308);
  Render.draw(ultimate.ctx, scene, ULTIMATE_VIEW, COLORS);
  assert.deepEqual(ultimate.rings().map((call) => call.path[0].slice(1)), [
    [29, 29, 15], [79, 29, 15], [129, 29, 15], [29, 79, 15], [79, 79, 15],
  ]);
  assert.equal(ultimate.rules().length, 8);
});

test('标出的几步画成双环、铺琥珀色底色（同一方连着选的每一步）；预览与闪烁的棋子照旧', () => {
  const doubles = (scene) => scene.rings.filter((ring) => ring.double).map((ring) => `${ring.block}.${ring.index} ${ring.side} ${ring.alpha}`);
  const round = (value) => Math.round(value * 100) / 100;
  // 第 0 宫有 9 个子、第 4 宫有 5 个子。最近一手自己选的着是第 40 格（第 4 宫正中），它引起了连锁：第 3 格是强制落子
  const info = Game.analyze(boardWith([NO_LINES, null, null, null, NO_LINES.slice(0, 5)], 40));
  const play = { move: 40, chain: [40, 3] };
  const scene = Render.scene(info, [], null, [play]);
  assert.deepEqual(doubles(scene), [`4.4 ${NO_LINES[4]} 1`]);
  assert.deepEqual(scene.tint, [40, 3]);
  assert.notEqual(scene.tint, play.chain, '副本：之后改动传进来的对象不影响要画的图形');
  // 同一方连着选的几步都在里面：每一步自己选的着是双环，底色是各步的格子按先后接起来
  const earlier = { move: 38, chain: [38, 0] };
  const both = Render.scene(info, [], null, [earlier, play]);
  assert.deepEqual(doubles(both), [`4.2 ${NO_LINES[2]} 1`, `4.4 ${NO_LINES[4]} 1`]);
  assert.deepEqual(both.tint, [38, 0, 40, 3]);
  assert.deepEqual(earlier, { move: 38, chain: [38, 0] }, '传进来的几步不被改动');
  // 没有谁下过子：没有双环，也没有底色（空的、null 都一样）
  assert.deepEqual(Render.scene(info, []).tint, []);
  assert.deepEqual(doubles(Render.scene(info, [])), []);
  assert.deepEqual(doubles(Render.scene(info, [], null, [])), []);
  assert.deepEqual(Render.scene(Game.analyze(Game.createGame()), [], null, null).tint, []);

  // 强制落子正闪烁着（亮的那一拍）：它还没落下，不画双环；双环仍在自己选的那一着上
  const pending = boardWith([RED_WINNING_DROP], 0);
  const waiting = Game.analyze(pending);
  assert.deepEqual(waiting.legal, [2]);
  const [move] = Chain.chain(pending, 2);
  assert.deepEqual(doubles(Render.scene(waiting, [{ move, alpha: 1 }], null, [{ move: 0, chain: [0] }])), ['0.0 1 1']);

  // draw：双环是在环里面再画一圈；底色铺满那几格，盖在棋子、边框之上
  const washes = (painter) => painter.of('fillRect').map((call) => [call.args, call.style, round(call.alpha)]);
  const board = fakeContext(1072, 308);
  Render.draw(board.ctx, scene, BOARD_VIEW, { ...COLORS, guide: '#guide' });
  // 第 4 宫左上角在 (194, 194)：第 40 格在 (244, 244)；第 0 宫左上角在 (4, 4)：第 3 格在 (4, 54)
  // 宫格按顺序画，所以第 0 宫的在前
  assert.deepEqual(washes(board), [[[4, 54, 50, 50], '#guide', Render.GUIDE_OPACITY], [[244, 244, 50, 50], '#guide', Render.GUIDE_OPACITY]]);
  // 第 40 格的中心 (269, 269)：外环半径 15，里环半径 Render.INNER
  const at = board.rings().filter((call) => call.path[0][1] === 269 && call.path[0][2] === 269);
  assert.deepEqual(at.map((call) => [call.path[0][3], call.style, call.width, call.alpha]), [
    [15, COLORS[NO_LINES[4]], 2, 1], [Render.INNER, COLORS[NO_LINES[4]], 2, 1],
  ]);
  // 底色之后不留半透明
  assert.equal(board.calls[board.calls.length - 1].alpha, 1);

  // 终极阶段：双环与底色画在终极宫格的那块画布上
  const ultimate = Game.analyze(boardWith([
    ...new Array(9).fill(NO_LINES), [RED, BLUE, RED, BLUE, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY],
  ], 83));
  const ultimatePainter = fakeContext(308, 308);
  Render.draw(ultimatePainter.ctx, Render.scene(ultimate, [], null, [{ move: 83, chain: [83, 85] }]), ULTIMATE_VIEW, { ...COLORS, guide: '#guide' });
  // 第 83 格是终极宫格的第 2 格（左上角在 (4, 4)）：(104, 4)；第 85 格是它的第 4 格：(54, 54)
  assert.deepEqual(washes(ultimatePainter), [[[104, 4, 50, 50], '#guide', Render.GUIDE_OPACITY], [[54, 54, 50, 50], '#guide', Render.GUIDE_OPACITY]]);
  // 第 83 格的中心 (129, 29)
  assert.deepEqual(ultimatePainter.rings().filter((call) => call.path[0][1] === 129 && call.path[0][2] === 29).map((call) => call.path[0][3]), [15, Render.INNER]);

  // 没有最近这一手：不多画任何一笔
  const plain = fakeContext(1072, 308);
  Render.draw(plain.ctx, Render.scene(info, []), BOARD_VIEW, { ...COLORS, guide: '#guide' });
  assert.deepEqual(washes(plain), []);
  assert.equal(plain.rings().length, 14);
  assert.equal(board.rings().length, 15);

  // 页面把标出的几步交给 scene：由这一局到此刻为止的每一手算出来（同一方连着选的每一步），摆出来的局面要等玩家动手之后。
  // 悔棋之后只把最后一颗子画成双环（plays 是那一步），鼠标悬停在「悔棋」按钮上时再带上悔棋的预览（undo）
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(app.includes('Render.scene(view, marks(), panel, plays, certain, hoverAfter, undo, { opacities: theme.opacities })'), 'app.js does not pass the marked steps and the undo preview to scene');
  assert.ok(app.includes('history.length > historyBase ? Chain.streak(history, historyBase) : []'), 'app.js does not compute the marked steps from the history');
  assert.ok(app.includes('Chain.undoAt(moves, computerSide() || Game.EMPTY, historyBase)'), 'app.js does not find the undo point');
  assert.ok(app.includes("btnUndo.addEventListener('pointerenter'"), 'app.js does not wire the undo hover preview');
  assert.ok(app.includes("const plays = undid && moves.length ? [{ move: moves[moves.length - 1], chain: [] }] : streak();"), 'app.js does not mark the last piece with a double ring after an undo');
  assert.ok(app.includes('fade: undoBlink.fade, after: null, last: -1, fadeAlpha: undoBlink.on ? 1 : 0'), 'app.js does not blink the doomed content while the undo is under way');
  assert.ok(app.includes('function landUndo()') && app.includes('undoBlink.frame = requestAnimationFrame(advanceUndoBlink)'), 'app.js does not land the undo after the blink');
  // 闪烁进行中点击任意位置跳过（与点击跳过连锁反应同一处捕获），跳过的这一下不算落子
  assert.ok(app.includes('skipClick = auto !== null || undoBlink !== null;') && app.includes('if (undoBlink) skipUndoBlink();'), 'app.js does not skip the undo blink on a click');
  for (const call of ['put(pos);', 'freshBoard();', 'history = settings.game.slice();', 'history = prepared.slice();', 'historyBase = history.length;']) {
    assert.ok(app.includes(call), `app.js does not say “${call}” any more`);
  }
});

test('draw：优势边框压在宫格边框上，画在绿框之后；绿框在宫格外侧，内侧贴着宫格边框', () => {
  // 第 0 宫只差一格；下在那里会连成两线，并使第 0 宫成为红方优势宫格
  const state = boardWith([RED_WINNING_DROP], 9);
  const info = Game.analyze(state);
  assert.deepEqual(info.legal, [2]);
  const [move] = Chain.chain(state, 2);
  assert.equal(move.ultimateBlock, 0);
  const boxes = (painter) => painter.of('strokeRect').map((call) => [call.args, call.style, call.alpha, call.width]);
  const erases = (painter) => painter.of('fill').map((call) => [call.path, call.alpha, call.composite, call.rule]);
  // 第 0 宫左上角在 (4, 4)。绿框 3 宽，整个在宫格外侧：内缘贴着宫格边框 (4, 4)，外缘在 (1, 1)
  const frame = [[2.5, 2.5, 153, 153], '#green', 1, 3];
  // 优势边框 2 宽，中心线在宫格边线上：外缘 (3, 3)，内缘 (5, 5)，盖住网格的外圈和绿框最里侧的 1
  const border = [[4, 4, 150, 150], '#red', 1, 2];

  const lit = fakeContext(1072, 308);
  Render.draw(lit.ctx, Render.scene(info, [{ move, alpha: 1 }]), BOARD_VIEW, COLORS);
  // 不透明的优势边框直接盖在绿框上，两者都看得见
  assert.deepEqual(boxes(lit), [frame, border]);
  assert.deepEqual(erases(lit), []);
  assert.equal(lit.rings().length, 9);

  const preview = fakeContext(1072, 308);
  Render.draw(preview.ctx, Render.scene(info, [{ move, alpha: PREVIEW }]), BOARD_VIEW, COLORS);
  assert.deepEqual(boxes(preview), [frame, [[4, 4, 150, 150], '#red', PREVIEW, 2]]);
  // 半透明的优势边框先把它底下的绿框、网格线擦掉（只剩页面背景）再画，不混进别的颜色
  assert.deepEqual(erases(preview), [[
    [['rect', 3, 3, 152, 152], ['rect', 5, 5, 148, 148]], 1, 'destination-out', 'evenodd',
  ]]);
  assert.deepEqual(
    preview.calls.filter((call) => call.name === 'strokeRect' || call.name === 'fill').map((call) => `${call.name} ${call.style}`),
    ['strokeRect #green', 'fill #red', 'strokeRect #red'],
  );
  // 悬停的第 2 格：半透明的环画在该格中心
  assert.deepEqual(preview.rings().filter((call) => call.alpha === PREVIEW).map((call) => call.path), [
    [['arc', 129, 29, 15]],
  ]);

  const dark = fakeContext(1072, 308);
  Render.draw(dark.ctx, Render.scene(info, [{ move, alpha: 0 }]), BOARD_VIEW, COLORS);
  // 灭的那一拍不画这一手带来的内容，只剩绿框
  assert.equal(dark.rings().length, 8);
  assert.deepEqual(boxes(dark), [frame]);
  assert.deepEqual(erases(dark), []);
});

test('draw：没有绿框的宫格上，优势边框同样压在宫格边线上，内外各超出 1', () => {
  // 第 0 宫是红方优势宫格；上一步指向第 4 宫，绿框在第 4 宫
  const info = Game.analyze(boardWith([RED_ONLY_LINES, null, null, null, null], 40));
  assert.equal(info.allowed, 4);
  const painter = fakeContext(1072, 308);
  Render.draw(painter.ctx, Render.scene(info, []), BOARD_VIEW, COLORS);
  const boxes = painter.of('strokeRect').map((call) => [call.args, call.style, call.alpha, call.width]);
  assert.deepEqual(boxes.filter(([, style]) => style === '#red'), [[[4, 4, 150, 150], '#red', 1, 2]]);
  // 第 4 宫左上角在 (194, 194)：绿框的内缘贴着它，外缘在 (191, 191)
  assert.deepEqual(boxes.filter(([, style]) => style === '#green'), [[[192.5, 192.5, 153, 153], '#green', 1, 3]]);
});

test('draw：可任意落子时绿框围住整个棋盘，边上宫格的优势边框盖在它上面', () => {
  const none = { rings: [], lines: [], borders: new Array(10).fill(null), frames: [] };
  const painter = fakeContext(1072, 308);
  Render.draw(painter.ctx, { ...none, boardFrame: true }, BOARD_VIEW, COLORS);
  // 棋盘左上角在 (4, 4)，边长 450 + 2 × 40 = 530。绿框 3 宽，整个在棋盘外侧：
  // 内缘贴着棋盘边框，外缘在 (1, 1)，到 (537, 537)
  assert.deepEqual(painter.of('strokeRect').map((call) => [call.args, call.style]), [
    [[2.5, 2.5, 533, 533], '#green'],
  ]);

  // 左上角宫格是红方优势宫格：先画整盘绿框，再画压在宫格边框上的优势边框
  const edged = fakeContext(1072, 308);
  Render.draw(edged.ctx, { ...none, boardFrame: true, borders: [{ side: RED, alpha: 1 }, ...none.borders.slice(1)] }, BOARD_VIEW, COLORS);
  assert.deepEqual(
    edged.of('strokeRect').map((call) => [call.args, call.style]),
    [[[2.5, 2.5, 533, 533], '#green'], [[4, 4, 150, 150], '#red']],
  );

  // 终极宫格的画布上没有整盘绿框
  const ultimate = fakeContext(308, 308);
  Render.draw(ultimate.ctx, { ...none, boardFrame: true }, ULTIMATE_VIEW, COLORS);
  assert.equal(ultimate.of('strokeRect').length, 0);
});

test('draw：宫格边缘不在整数像素上时，绿框的内缘与网格线的外缘重合，优势边框恰好盖住网格线', () => {
  // 一格 47 像素、像素密度 1.25：宫格左上角换算到设备像素是 4.7，不在像素边界上。
  // 第 0 宫是红方优势宫格，第 4 宫有绿框
  const unit = 47;
  const view = { unit, gap: 38, margin: Render.MARGIN * unit / 50, dpr: 1.25, blocks: [0, 1, 2, 3, 4, 5, 6, 7, 8] };
  const info = Game.analyze(boardWith([RED_ONLY_LINES, null, null, null, null], 40));
  const painter = fakeContext(2000, 600);
  Render.draw(painter.ctx, Render.scene(info, []), view, COLORS);

  const same = (a, b) => Math.abs(a - b) < 1e-9;
  const onPixel = (value) => Number.isInteger(Math.round(value * view.dpr * 1e6) / 1e6);
  const grid = (block) => {
    // 只看网格线（连线也是用同样的方式画的，会混进来）
    const own = painter.rules().filter((call) => call.style === COLORS.grid).slice(block * 8, block * 8 + 8);
    // 依次是左、上两条外圈线的外缘，右、下两条外圈线的外缘，以及网格线的宽度
    return {
      left: own[0].path[0][1] - own[0].width / 2,
      top: own[1].path[0][2] - own[1].width / 2,
      right: own[6].path[0][1] + own[6].width / 2,
      bottom: own[7].path[0][2] + own[7].width / 2,
      line: own[0].width,
    };
  };
  for (const [block, style] of [[4, '#green'], [0, '#red']]) {
    const found = painter.of('strokeRect').find((call) => call.style === style);
    const [x, y, width, height] = found.args;
    // 方框的四条边都落在设备像素边界上
    for (const edge of [x - found.width / 2, y - found.width / 2, x + width + found.width / 2, y + height + found.width / 2]) {
      assert.ok(onPixel(edge), `第 ${block} 宫的方框边 ${edge} 不在设备像素边界上`);
    }
    const g = grid(block);
    const box = { left: x, top: y, right: x + width, bottom: y + height };
    const half = found.width / 2;
    if (style === '#green') {
      // 绿框贴在网格线的外侧：内缘就是网格线的外缘
      assert.ok(same(box.left + half, g.left) && same(box.top + half, g.top) && same(box.right - half, g.right) && same(box.bottom - half, g.bottom));
      assert.ok(box.left + half < g.left + g.line, '绿框盖住了宫格外圈的网格线');
    } else {
      // 优势边框压在网格线上：内缘是网格线的内缘，外缘在网格线外缘之外一个网格线的宽度
      assert.equal(found.width, 2 * g.line);
      assert.ok(same(box.left + half, g.left + g.line) && same(box.top + half, g.top + g.line) && same(box.right - half, g.right - g.line) && same(box.bottom - half, g.bottom - g.line));
      assert.ok(same(box.left - half, g.left - g.line) && same(box.top - half, g.top - g.line) && same(box.right + half, g.right + g.line) && same(box.bottom + half, g.bottom + g.line));
    }
  }
});

test('draw：按屏幕像素密度放大画布，细线的边落在整数设备像素上', () => {
  const { ctx, of, rules, rings } = fakeContext(1072 * 2, 308 * 2);
  const view = { ...BOARD_VIEW, unit: 61, gap: 49, margin: Render.MARGIN * 61 / 50, dpr: 2 };
  const info = Game.analyze(boardWith([null, null, null, null, [EMPTY, EMPTY, EMPTY, EMPTY, RED, EMPTY, EMPTY, EMPTY, EMPTY]]));
  Render.draw(ctx, Render.scene(info, []), view, COLORS);

  assert.deepEqual(of('setTransform')[0].args, [2, 0, 0, 2, 0, 0]);
  assert.deepEqual(of('clearRect')[0].args, [0, 0, 1072, 308]);
  // 每条网格线的两条边都是整数设备像素：线宽换算成 2 个设备像素，也就是 1 个 CSS 像素
  for (const call of rules()) {
    const [[, x, y]] = call.path;
    const across = call.path[1][1] === x ? x : y;
    assert.equal(Number.isInteger(across * 2 - call.width), true);
    assert.equal(call.width, 1);
  }
  // 棋子环的半径随格子大小缩放：61 / 50 × 15
  assert.equal(rings().length, 1);
  assert.ok(Math.abs(rings()[0].path[0][3] - 18.3) < 1e-9);
});

test('引导的高亮：宫格铺半透明底色，格子铺底色并在里面画粗框；只画在它所在的那块画布上', () => {
  const guide = { cells: [40, 72, 85], blocks: [4, Game.ULTIMATE_BLOCK] };
  const scene = Render.scene(Game.analyze(Game.createGame()), [], guide);
  assert.deepEqual(scene.guide, guide, 'scene 带着高亮');
  assert.notEqual(scene.guide, guide, '副本：之后改动传进来的对象不影响要画的图形');
  assert.equal(Render.scene(Game.analyze(Game.createGame()), []).guide, null);
  assert.equal(Render.scene(Game.analyze(Game.createGame()), [], null).guide, null);

  const GUIDE = Render.GUIDE_OPACITY;
  const tinted = (painter) => painter.of('fillRect').map((call) => [call.args, call.style, call.alpha]);
  const framed = (painter, color) => painter.of('strokeRect').filter((call) => call.style === color).map((call) => [call.args, call.alpha, call.width]);

  // 棋盘画布：第 4 宫整个高亮，里面的第 40 格只加框；第 72 格（第 8 宫左上角）铺底色加框；终极宫格不在这块画布上
  const board = fakeContext(1072, 1072);
  Render.draw(board.ctx, scene, { ...BOARD_VIEW, blocks: [0, 1, 2, 3, 4, 5, 6, 7, 8] }, { ...COLORS, guide: '#guide' });
  // 第 4 宫左上角在 (194, 194)，边长 150；第 8 宫在 (384, 384)
  assert.deepEqual(tinted(board), [
    [[194, 194, 150, 150], '#guide', GUIDE],
    [[384, 384, 50, 50], '#guide', GUIDE],
  ]);
  // 粗框 3 宽，贴在格子里面：第 40 格在 (244, 244)
  assert.deepEqual(framed(board, '#guide'), [
    [[245.5, 245.5, 47, 47], 1, 3],
    [[385.5, 385.5, 47, 47], 1, 3],
  ]);
  // 高亮之后不留半透明：下一个宫格的网格仍然完全不透明
  assert.equal(board.calls[board.calls.length - 1].alpha, 1);

  // 终极宫格画布：终极宫格整个高亮，里面的第 85 格（正中）只加框；第 4 宫的底色不会画到这里
  const ultimate = fakeContext(308, 308);
  Render.draw(ultimate.ctx, scene, ULTIMATE_VIEW, { ...COLORS, guide: '#guide' });
  assert.deepEqual(tinted(ultimate), [[[4, 4, 150, 150], '#guide', GUIDE]]);
  assert.deepEqual(framed(ultimate, '#guide'), [[[55.5, 55.5, 47, 47], 1, 3]]);

  // 没有高亮时不多画任何一笔
  const plain = fakeContext(1072, 308);
  Render.draw(plain.ctx, Render.scene(Game.analyze(Game.createGame()), []), BOARD_VIEW, { ...COLORS, guide: '#guide' });
  assert.deepEqual(plain.of('fillRect'), []);
  assert.equal(plain.calls.some((call) => call.style === '#guide'), false);
});
