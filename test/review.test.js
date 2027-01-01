const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Game = require('../src/game.js');
const Chain = require('../src/chain.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');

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

test('回顾棋局的一步：一次自己选的着，连同它引起的连锁反应', () => {
  assert.deepEqual(Chain.plays([]), []);
  assert.deepEqual(Chain.plays([40]), [{ move: 40, chain: [40] }]);
  // 着法不合法时到此为止
  assert.deepEqual(Chain.plays([40, 0]), [{ move: 40, chain: [40] }]);

  // 随机对局的每一步之后：各步接起来就是到此刻为止的每一手，最后一步就是 lastPlay 的结果；
  // 每一步的第一手落子之前有得选，后面的都是强制落子（落子之前只剩一个合法位置）
  let chains = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const state = Game.createGame();
    const played = [];
    const forced = [];
    let info = Game.analyze(state);
    while (!info.gameOver) {
      forced.push(info.legal.length === 1);
      const pos = info.legal[Math.floor(random() * info.legal.length)];
      played.push(pos);
      Game.place(state, pos);
      info = Game.analyze(state);

      const list = Chain.plays(played);
      assert.deepEqual(list.flatMap((play) => play.chain), played, `seed ${seed}: 第 ${played.length} 手之后`);
      assert.deepEqual(list[list.length - 1], Chain.lastPlay(played), `seed ${seed}: 最后一步就是 lastPlay`);
      list.forEach((play, step) => {
        // play.move 是这一步的第一手：它在 played 里的位置等于前面各步的手数
        const at = list.slice(0, step).reduce((count, earlier) => count + earlier.chain.length, 0);
        assert.equal(play.move, played[at], `seed ${seed}: 第 ${step + 1} 步的第一手`);
        assert.equal(forced[at], false, `seed ${seed}: 第 ${step + 1} 步的第一手是自己选的`);
        for (let k = 1; k < play.chain.length; k++) assert.equal(forced[at + k], true, `seed ${seed}: 第 ${step + 1} 步的第 ${k + 1} 手是强制落子`);
      });
      chains += list.filter((play) => play.chain.length > 1).length;
    }
  }
  assert.ok(chains > 100, `these games contain chain reactions (${chains})`);
});

test('下完的一局不清掉：下过的都存进设置，另记回顾到第几步', () => {
  const app = read('app.js');
  // 存：一局只要有子就记着（没下完的接着下，下完的留着回顾），引导进行中不动它
  assert.ok(app.includes('game: lesson ? settings.game : view.placed > 0 ? moves.slice() : null,'));
  assert.ok(app.includes('review: review ? review.step : null,'));
  // 取：着法回放得出就摆回去，下完的也摆回去（全部下满就显示出结果）
  const restore = app.slice(app.indexOf('function restoreGame()'), app.indexOf('function enterLesson('));
  assert.ok(restore.includes('if (board) {'), 'a finished game is restored as well');
  assert.doesNotMatch(restore, /gameOver/);
  // 上次回顾到哪里：摆回那一局之后接着回顾
  assert.ok(app.includes('const resumed = settings.review;'));
  assert.ok(app.includes('if (resumed !== null) reviewAt(resumed);'));
  // 默认不在回顾；回顾到第几步是不小于 0 的整数（0 是刚开始回顾）
  assert.equal(require('../src/settings.js').DEFAULT_SETTINGS.review, null);
});

test('回顾棋局：一步是一次自己选的着连同它的连锁反应，棋盘和信息区显示的是那一步之后的局面', () => {
  const app = read('app.js');
  const review = app.slice(app.indexOf('/* ---------- 回顾棋局 ---------- */'), app.indexOf('function handleKeydown('));
  assert.ok(review.length > 0, 'the review section was not found');
  // 只有下完的一局才回顾
  assert.ok(review.includes('if (!view.gameOver) return;'));
  assert.ok(review.includes('const list = Chain.plays(history);'));
  // 超出一局的步数时停在最后一步，不小于 0
  assert.ok(review.includes('const n = Math.max(0, Math.min(list.length, step));'));
  assert.ok(review.includes('info: Game.analyze(board), plays: n ? Chain.streak(history.slice(0, shown)) : []'));
  // 回顾栏占去一行：出现、收起时棋盘都要重新排
  assert.ok(review.includes('if (opened) layout();'));
  assert.ok(review.includes('reviewEl.hidden = true;\n      layout();'));
  // 换了一局就不再回顾
  const fresh = app.slice(app.indexOf('function freshBoard()'), app.indexOf('function marks()'));
  assert.ok(fresh.includes('closeReview();'));
  // 画的是翻到的那一步：局面和标记都换成那一步的
  assert.ok(app.includes('? Render.scene(review.info, marks(), null, review.plays, certain, null, null, { opacities: theme.opacities })'));
  assert.ok(app.includes('const shown = review ? review.info : view;'));
  assert.ok(app.includes("turnEl.classList.toggle('thinking', !review && !shown.gameOver && thinking);"));
  // 回顾中不出现结果下方的两个小按钮
  assert.ok(app.includes('const away = Boolean(lesson) || Boolean(review) || !view.gameOver;'));
  assert.ok(app.includes('btnReview.hidden = away;'));
  // 回顾栏的高度算进排版
  assert.ok(app.includes('(reviewEl.hidden ? 0 : reviewEl.offsetHeight)'));
  // 两头的按钮不可用
  assert.ok(app.includes('btnReviewPrev.disabled = review.step === 0;'));
  assert.ok(app.includes('btnReviewNext.disabled = review.step === review.total;'));
});

test('回顾棋局：结果下方的小按钮、回顾栏上的按钮和键盘', () => {
  const app = read('app.js');
  assert.ok(app.includes('btnReview.addEventListener(\'click\', () => reviewAt(0));'));
  assert.ok(app.includes('btnReviewPrev.addEventListener(\'click\', () => reviewAt(review.step - 1));'));
  assert.ok(app.includes('btnReviewNext.addEventListener(\'click\', () => reviewAt(review.step + 1));'));
  assert.ok(app.includes('btnReviewExit.addEventListener(\'click\', () => reviewAt(null));'));
  assert.ok(app.includes('{ ArrowLeft: review.step - 1, ArrowRight: review.step + 1, Home: 0, End: review.total }[event.key]'));
  assert.ok(app.includes("if (event.key === 'Escape') {\n        event.preventDefault();\n        return reviewAt(null);"));
  // 语言换了，回顾栏上的文字跟着换
  const language = app.slice(app.indexOf('function applyLanguage()'), app.indexOf('function applySettings('));
  for (const key of ['review-title', 'review-prev', 'review-next', 'review-exit', 'review-keys']) assert.ok(language.includes(`t('${key}')`), key);
});

test('结果下方两个小按钮竖着叠起来放不下时，这一格里的文字和按钮一起缩小', () => {
  const app = read('app.js');
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(app.includes("cell.style.setProperty('--vfit', String(fit));"));
  // 边框、内边距不随比例缩小，所以量两遍
  assert.ok(app.includes('for (let pass = 0; pass < 2; pass++)'));
  // 撤掉上一次的缩小要排在所有测量之前：带着它去量（换了语言、换了文字），量出来的 --fit 偏大，撤掉之后文字就太宽
  const fit = app.slice(app.indexOf('function fitInfo()'), app.indexOf('/** 引导面板的一段文字'));
  const reset = fit.indexOf("cell.style.setProperty('--vfit', '');");
  assert.ok(reset >= 0);
  assert.ok(reset < fit.indexOf('Math.min(...scores.map(measure))'));
  assert.ok(reset < fit.indexOf("turnEl.style.setProperty('--fit', String(measure(turnEl)));"));
  // cell 声明在函数开头（不是留着函数末尾那一份）
  assert.equal(fit.split('const cell = turnEl.parentElement;').length, 2);
  assert.ok(fit.indexOf('const cell = turnEl.parentElement;') < reset);
  assert.match(css, /#turn \{\s*font-size: calc\(var\(--u\) \* var\(--size-info, 0\.8\) \* 1px \* var\(--fit, 1\) \* var\(--vfit, 1\)\);/);
  assert.match(css, /#turn\.game-over \{\s*font-size: calc\(var\(--u\) \* var\(--size-info-result, 0\.9\) \* 1px \* var\(--fit, 1\) \* var\(--vfit, 1\)\);/);
  assert.match(css, /\.result-link \{[^}]*font-size: calc\(var\(--vfit, 1\) \* max\(11px,/);
  assert.match(css, /\.result-links \{[^}]*flex-direction: column;/);
  assert.match(css, /\.result-link\[hidden\] \{\s*display: none;/);
});

test('回顾栏：平时不显示，在工具栏下方、棋盘上方；栏窄时省掉标题', () => {
  const html = read('index.html');
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const toolbar = html.indexOf('<header id="toolbar"');
  const tutorial = html.indexOf('<aside id="tutorial"');
  const review = html.indexOf('<aside id="review" class="review" aria-label="Review game" hidden>');
  const board = html.indexOf('<main id="board-area">');
  assert.ok(toolbar > 0 && toolbar < tutorial && tutorial < review && review < board, 'the review bar must sit between the toolbar and the board');
  assert.match(css, /\.review\[hidden\] \{\s*display: none;/);
  assert.match(css, /\.review \{[^}]*container-type: inline-size;[^}]*flex-wrap: wrap;/);
  assert.match(css, /@container \(max-width: 520px\) \{\s*\.review-title \{\s*display: none;/);
});
