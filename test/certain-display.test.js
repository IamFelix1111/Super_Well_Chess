const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Game = require('../src/game.js');
const Render = require('../src/render.js');
const Chain = require('../src/chain.js');
const Certainty = require('../src/certainty.js');

const { RED, BLUE, EMPTY, ULTIMATE_BLOCK } = Game;

// 测试内独立定义的宫格形状：谁都连不成线的满盘；一条红线、还空着一格（蓝方不可能再连线，红方的优势已提前确定）；
// 同一个宫格下满后的样子
const NO_LINES = [RED, BLUE, RED, BLUE, RED, BLUE, RED, BLUE, BLUE];
const RED_PENDING = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, EMPTY];
const RED_FULL = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, BLUE];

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

const alphaOf = (list, block, index) => list.find((item) => item.block === block && item.index === index).alpha;

/** 算到底的结果 */
function exactFacts(state) {
  const analyzer = Certainty.createAnalyzer();
  analyzer.start(state);
  assert.equal(analyzer.step(1e9), true);
  const facts = analyzer.facts();
  assert.equal(facts.exact, true);
  return facts;
}

test('必然的结果：提前确定的优势宫格、它的终极子、由此连成的线都是半透明的，落实之后才不透明', () => {
  const SURE = Render.CERTAIN_OPACITY;
  assert.ok(SURE > 0 && SURE < Render.PREVIEW_OPACITY, '与悬停预览的半透明程度要分得开');
  // 三宫在终极宫格里排成一行，每一宫都还空着一格，但红方已成线、蓝方不可能再连线：优势已经提前确定
  const state = boardWith([RED_PENDING, RED_PENDING, RED_PENDING], 40);
  const info = Game.analyze(state);
  assert.equal(info.redScore, 3 + Game.ULTIMATE_POINTS);
  // 不把之后的走法都算一遍，规则直接看得出的部分就已经有这些
  const analyzer = Certainty.createAnalyzer();
  analyzer.start(state);
  const facts = analyzer.facts();
  assert.equal(facts.exact, false);
  assert.deepEqual(facts.actual.slice(0, 3), [false, false, false]);

  const scene = Render.scene(info, [], null, null, facts);
  // 三颗终极子、三个宫格的优势边框、终极宫格里它们连成的线：都还没落实，半透明
  for (let block = 0; block < 3; block++) {
    assert.equal(alphaOf(scene.rings, ULTIMATE_BLOCK, block), SURE);
    assert.equal(scene.borders[block].side, RED);
    assert.equal(scene.borders[block].alpha, SURE);
  }
  assert.equal(alphaOf(scene.lines, ULTIMATE_BLOCK, 0), SURE);
  // 常规宫格里的线是真下了的子：不透明
  assert.equal(alphaOf(scene.lines, 0, 0), 1);
  assert.equal(alphaOf(scene.rings, 0, 0), 1);
  // 终极宫格自己还不是优势宫格
  assert.equal(scene.borders[ULTIMATE_BLOCK], null);

  // 没有 certain 时一律按落实了的画，与以前一样
  const plain = Render.scene(info, []);
  for (let block = 0; block < 3; block++) {
    assert.equal(alphaOf(plain.rings, ULTIMATE_BLOCK, block), 1);
    assert.equal(plain.borders[block].alpha, 1);
  }
  assert.equal(alphaOf(plain.lines, ULTIMATE_BLOCK, 0), 1);
  assert.deepEqual(names(plain), names(Render.scene(info, [], null, null, null)));

  // 三宫都下满后：都落实了，不透明
  const done = boardWith([RED_FULL, RED_FULL, RED_FULL], 40);
  const finished = Certainty.createAnalyzer();
  finished.start(done);
  const settled = Render.scene(Game.analyze(done), [], null, null, finished.facts());
  assert.deepEqual(finished.facts().actual.slice(0, 3), [true, true, true]);
  for (let block = 0; block < 3; block++) {
    assert.equal(alphaOf(settled.rings, ULTIMATE_BLOCK, block), 1);
    assert.equal(settled.borders[block].alpha, 1);
  }
  assert.equal(alphaOf(settled.lines, ULTIMATE_BLOCK, 0), 1);
});

test('必然的子与必然的线：还没下、但最后一定是某一方的，半透明地画出来', () => {
  const SURE = Render.CERTAIN_OPACITY;
  // 只剩宫格 0 的左上角，轮到红方：下在那里同时连成一行一列，这个宫格也成了红方的优势宫格
  const state = boardWith([[EMPTY, RED, RED, RED, BLUE, BLUE, RED, BLUE, BLUE], NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES], 9);
  const info = Game.analyze(state);
  assert.deepEqual(info.legal, [0]);
  assert.equal(info.advantages[0], EMPTY);
  assert.equal(info.redScore, 0);
  const scene = Render.scene(info, [], null, null, exactFacts(state));
  assert.equal(alphaOf(scene.rings, 0, 0), SURE);
  assert.equal(alphaOf(scene.lines, 0, 0), SURE);
  assert.equal(alphaOf(scene.lines, 0, 3), SURE);
  assert.equal(scene.borders[0].side, RED);
  assert.equal(scene.borders[0].alpha, SURE);
  // 这个宫格成了红方的优势宫格，终极宫格的 (0,0) 也一定是红子：一共两颗必然的子、两条必然的线、一个必然的优势宫格
  assert.deepEqual(scene.rings.filter((ring) => ring.alpha === SURE).map((ring) => [ring.block, ring.index, ring.side]), [[0, 0, RED], [9, 0, RED]]);
  assert.deepEqual(scene.lines.filter((line) => line.alpha === SURE).map((line) => [line.block, line.index, line.side]), [[0, 0, RED], [0, 3, RED]]);
  assert.deepEqual(scene.borders.slice(1).filter(Boolean), []);
  // 已经落下的子照旧不透明
  assert.equal(alphaOf(scene.rings, 0, 1), 1);
  // 没有 certain 时什么都不多画
  assert.deepEqual(names(Render.scene(info, [])), names(Render.scene(info, [], null, null, null)));
  assert.equal(Render.scene(info, []).rings.length, 80);
});

test('悬停预览与闪烁照旧盖在必然的结果上，不会被它挤掉', () => {
  const state = boardWith([[EMPTY, RED, RED, RED, BLUE, BLUE, RED, BLUE, BLUE], NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES], 9);
  const facts = exactFacts(state);
  const info = Game.analyze(state);
  const [move] = Chain.chain(state, 0);
  const scene = Render.scene(info, [{ move, alpha: Render.PREVIEW_OPACITY }], null, null, facts);
  // 必然的那一圈还在，预览的那一圈画在它上面
  const atCell = scene.rings.filter((ring) => ring.block === 0 && ring.index === 0);
  assert.deepEqual(atCell.map((ring) => ring.alpha), [Render.CERTAIN_OPACITY, Render.PREVIEW_OPACITY]);
  assert.deepEqual(atCell.map((ring) => ring.side), [RED, RED]);
  // 必然的线、边框也还在；预览正在这个宫格里生成终极子：它的边框是预览的，不被算出来的必然优势宫格的边框（更淡）盖掉
  assert.ok(scene.lines.some((line) => line.block === 0 && line.index === 0 && line.alpha === Render.CERTAIN_OPACITY));
  assert.equal(facts.advantages[0], RED);
  assert.deepEqual(scene.borders[0], { side: RED, alpha: Render.PREVIEW_OPACITY });
});

test('页面：局面变了就重新给出必然的结果，分片算，算完再画；信息区显示落实的得分、半透明的“+n”和必然的结果', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(app.includes('const Certainty = window.SuperWellCertainty;'));
  // render 里局面一换就开始算，在信息区更新与绘制之前
  const body = app.slice(app.indexOf('function render()'), app.indexOf('function fitToolbar()'));
  assert.ok(body.indexOf('view = Game.analyze(state);') < body.indexOf('startCertainty();'));
  assert.ok(body.indexOf('startCertainty();') < body.indexOf('updateInfo();'));
  assert.ok(body.indexOf('startCertainty();') < body.indexOf('paint();'));
  // 分片：每片有上限，片与片之间让出去；算完才更新画面。一片花得久就减半（慢的机器上不卡），连锁反应落子时先不算
  const step = app.slice(app.indexOf('function stepCertainty()'), app.indexOf('function regularFree('));
  assert.ok(step.includes('const finished = analyzer.step(certainSlice);'));
  assert.ok(step.includes('if (took > 8) certainSlice = Math.max(40, Math.floor(certainSlice / 2));'));
  assert.ok(step.includes('if (auto) {'));
  assert.ok(step.includes('certainIdle = idle.request(stepCertainty);'));
  assert.ok(step.includes('certain = analyzer.facts();'));
  assert.ok(step.includes('if (!certain.exact) certainTooBig = regularFree(shownState()) - 3;'));
  assert.ok(step.indexOf('certain = analyzer.facts();') < step.indexOf('paint();'));
  assert.ok(app.includes('let certainSlice = Math.min(100, CERTAIN_SLICE);'));
  // 下一片等界面闲下来再算
  assert.ok(app.includes('window.requestIdleCallback(callback, { timeout: CERTAIN_IDLE })'));
  // 换局面时打断上一次的计算：撤掉排着的下一片
  const start = app.slice(app.indexOf('function startCertainty()'), app.indexOf('function stepCertainty()'));
  assert.ok(start.includes('clearTimeout(certainTimer);'));
  assert.ok(start.includes('idle.cancel(certainIdle);'));
  assert.ok(app.includes('return review ? review.state : state;'));
  assert.ok(start.includes('if (regularFree(shown) <= CERTAIN_FREE && regularFree(shown) <= certainTooBig) stepCertainty();'));
  // 还没有算不完过：门槛一开始不拦任何局面（曾经初始化成 -1，于是从来不算，只显示规则直接看得出的那部分）
  assert.ok(app.includes('let certainTooBig = Infinity;'));
  // 信息区：得分只算落实的，必然还能再得的分与必然的结果另显示
  assert.ok(app.includes('const solid = Certainty.solidScore(shown, certain);'));
  assert.ok(app.includes('const gain = Certainty.certainGain(shown, certain);'));
  assert.ok(app.includes('scoreRedEl.textContent = scoreText(solid[0]);'));
  assert.ok(app.includes('scoreBlueEl.textContent = scoreText(solid[1]);'));
  assert.ok(app.includes('element.hidden = value < 1;'));
  assert.ok(app.includes('const forecast = shown.gameOver ? null : certain.winner;'));
  assert.ok(app.includes('forecastEl.hidden = forecast === null;'));
  assert.ok(app.includes("forecastEl.dataset.result = forecast === Game.DRAW ? 'draw' : sideOf(forecast);"));
  assert.ok(!app.includes('scoreText(shown.redScore)'));
  // 回顾时算的是翻到的那一步
  assert.ok(app.includes('state: board, info: Game.analyze(board)'));
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.ok(page.indexOf('<script src="certainty.js"></script>') < page.indexOf('<script src="app.js"></script>'));
  for (const id of ['gain-red', 'gain-blue', 'forecast']) assert.ok(page.includes(`id="${id}"`), id);
  // 样式：必然的结果是半透明的（程度与画布同源，都来自 theme.js 写下的变量）
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  for (const selector of ['#forecast {', '.score-gain {']) {
    const rule = css.slice(css.indexOf(selector));
    assert.ok(/opacity: var\(--opacity-certain, 0\.4\);/.test(rule.slice(0, rule.indexOf('}'))), selector);
  }
});

test('“+n/−n”不占得分行的宽度，执子方旁边那一行不占文档流：得分与执子方的位置和大小不因预览的显隐而改变', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // “+n/−n”绝对定位，钉在得分行的右边：量得分行的 --fit 时自然不含它
  assert.match(css, /\.score \{[^}]*position: relative;/);
  assert.match(css, /\.score-gain \{[^}]*position: absolute;/);
  assert.match(css, /\.score-gain \{[^}]*left: calc\(100% \+ 0\.25em\);/);
  assert.match(css, /\.score-gain \{[^}]*font-size: calc\(var\(--u\) \* var\(--size-info, 0\.8\) \* 1px \* var\(--fit, 1\) \* var\(--gain-fit, 1\)\);/);
  // 执子方旁边那一行同样不占文档流（.info-turn 变成定位的基准）
  assert.match(css, /\.info-turn \{[^}]*position: relative;/);
  assert.match(css, /\.turn-extra \{[^}]*position: absolute;/);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  // 得分行的右边有空位就放“+n/−n”，按空位缩小（最小到 0.45），上下与那一行居中对齐
  const gains = app.slice(app.indexOf("for (const element of [gainRedEl, gainBlueEl])"), app.indexOf('function text('));
  assert.ok(gains.includes("element.style.setProperty('--gain-fit', String(Math.max(0.45, Math.min(1, (allowed - rect.left) / Math.max(rect.width, 1)))));"));
  assert.ok(gains.includes('const allowed = row.parentElement.getBoundingClientRect().right + geometry.gap * FIT_SPILL / 2;'));
  assert.ok(gains.includes("element.style.top = `${(row.getBoundingClientRect().height - element.getBoundingClientRect().height) / 2}px`;"));
  // 执子方旁边那一行：放在竖向缩放定下来之后（--vfit 会改变执子方的大小），与执子方的第一行对齐；放不下时放到执子方下方
  const fit = app.slice(app.indexOf('function fitInfo()'), app.indexOf('function text('));
  assert.ok(fit.indexOf('cell.style.setProperty(\'--vfit\', String(fit));') < fit.indexOf('if (!extraEl.hidden) {'), 'the extra row must be placed after the vertical fit is settled');
  assert.ok(fit.includes('const room = cellRect.right + geometry.gap * FIT_SPILL / 2 - turnRect.right - columnGap - 1;'));
  assert.ok(fit.includes("extraEl.style.top = `${turnRect.top - cellRect.top + (lineOf(turnEl) - lineOf(extraEl)) / 2}px`;"));
});
