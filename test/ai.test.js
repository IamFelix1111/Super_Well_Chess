const test = require('node:test');
const assert = require('node:assert/strict');
const Game = require('../src/game.js');
const AI = require('../src/ai.js');

const { RED, BLUE, EMPTY } = Game;
const REGULAR = Game.REGULAR_CELLS;
// 算到底得出的胜负在 ai.js 里的大小（比任何估价都大）
const WIN = 1000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 随机下一局，走到常规空格只剩 target 个（已经进入终局阶段时就是终局阶段里的局面）为止 */
function randomPosition(random, target) {
  const state = Game.createGame();
  for (;;) {
    const info = Game.analyze(state);
    const left = state.board.slice(0, REGULAR).filter((cell) => cell === EMPTY).length;
    if (info.gameOver || info.finalPhase || (left <= target && info.legal.length > 1)) break;
    Game.place(state, info.legal[Math.floor(random() * info.legal.length)]);
  }
  return state;
}

/** 算到底的参考实现：board 上轮到 turn，双方都不失误时终局“红方得分 - 蓝方得分”的符号。每一步都复制棋盘，不用缓存 */
function referenceExact(board, lastPos, turn) {
  const info = Game.analyze({ board, lastPos });
  if (info.gameOver) return Math.sign(info.redScore - info.blueScore);
  const red = turn === RED;
  let best = red ? -2 : 2;
  for (const pos of info.legal) {
    const next = board.slice();
    next[pos] = turn;
    const value = referenceExact(next, pos, red ? BLUE : RED);
    best = red ? Math.max(best, value) : Math.min(best, value);
  }
  return best;
}

/**
 * 往前推演的参考实现：不用剪枝，按 ai.js 的规则算 depth 步（被强制的落子不占步数，推到头时还剩强制落子就顺着下完再估价），
 * 返回轮到的一方在双方都挑最好的下法时能得到的估价
 */
function referenceSearch(state, depth) {
  const info = Game.analyze(state);
  if (info.gameOver) return (info.turn === RED ? 1 : -1) * Math.sign(info.redScore - info.blueScore) * WIN;
  if (depth <= 0 && info.legal.length !== 1) return (info.turn === RED ? 1 : -1) * AI.evaluate(state.board, info);
  let best = -Infinity;
  for (const pos of info.legal) {
    const value = -referenceSearch(Game.applied(state, pos, info.turn), depth - (info.legal.length === 1 ? 0 : 1));
    if (value > best) best = value;
  }
  return best;
}

/** 测试用的档位：不算到底，只往前看 depth 步，不限时间，并列时取最好的 */
const looking = (depth) => ({ depth, time: 0, slack: 0, exact: 0, inner: -1 });

test('三档棋力：入门、普通、较强，一档比一档看得远、残局算得更早', () => {
  assert.deepEqual(Object.keys(AI.LEVELS), ['easy', 'normal', 'hard']);
  assert.equal(AI.DEFAULT_LEVEL, 'normal');
  const [easy, normal, hard] = Object.values(AI.LEVELS);
  assert.ok(easy.depth < normal.depth && normal.depth <= hard.depth);
  // 只有较强档要看表：在半秒内能算多深算多深
  assert.ok(easy.time === 0 && normal.time === 0 && hard.time > 0);
  // 入门、普通会在估价相近的几个选择里随机挑，入门挑的范围大；较强总是挑最好的
  assert.ok(easy.slack > normal.slack && normal.slack > 0 && hard.slack === 0);
  // 残局：入门不算到底；较强比普通算得更早
  assert.equal(easy.exact, 0);
  assert.ok(hard.exact > normal.exact);
});

test('对局结束了返回 -1；只剩一个合法位置时就是它', () => {
  const random = mulberry32(7);
  for (const level of Object.keys(AI.LEVELS)) {
    // 终局：随机下完一局
    const done = Game.createGame();
    for (;;) {
      const info = Game.analyze(done);
      if (info.gameOver) break;
      Game.place(done, info.legal[Math.floor(random() * info.legal.length)]);
    }
    assert.equal(AI.choose(done, { level }), -1, `${level}: finished game`);

    // 只剩一个合法位置：随机下到出现这种局面
    const state = Game.createGame();
    for (;;) {
      const info = Game.analyze(state);
      if (info.gameOver || info.legal.length === 1) break;
      Game.place(state, info.legal[Math.floor(random() * info.legal.length)]);
    }
    const info = Game.analyze(state);
    assert.equal(info.legal.length, 1);
    assert.equal(AI.choose(state, { level }), info.legal[0], `${level}: single legal move`);
  }
});

test('每一档给出的都是合法位置，不改变局面，同一随机序列给出同一手', () => {
  const random = mulberry32(20261218);
  const positions = [];
  for (let index = 0; index < 12; index++) positions.push(randomPosition(random, 6 + (index % 5) * 6));
  positions.push(Game.createGame());
  // 限时的两档在这里只给一点点时间：慢机器上整套测试也不至于拖得很久
  const quick = (level) => (level === 'easy' ? level : { ...AI.LEVELS[level], time: 40 });
  for (const state of positions) {
    const before = state.board.join('');
    const info = Game.analyze(state);
    for (const level of Object.keys(AI.LEVELS)) {
      const report = {};
      const pos = AI.choose(state, { level: quick(level), random: mulberry32(1), report });
      assert.ok(info.legal.includes(pos), `${level}: ${pos} is legal`);
      assert.equal(state.board.join(''), before, `${level}: state unchanged`);
      assert.ok(report.depth >= 1 || report.exact, `${level}: something was computed`);
    }
    // 不认识的档位按默认档位处理：同样的随机序列和时钟，给出同一手
    const rushing = () => {
      let clock = 0;
      return { random: mulberry32(3), now: () => { clock += 100000; return clock; } };
    };
    const expected = AI.choose(state, { ...rushing(), level: AI.DEFAULT_LEVEL });
    assert.equal(AI.choose(state, { ...rushing(), level: 'expert' }), expected);
  }
  // 不限时间的档位只取决于随机序列
  const state = positions[0];
  assert.equal(AI.choose(state, { level: 'easy', random: mulberry32(9) }), AI.choose(state, { level: 'easy', random: mulberry32(9) }));
});

test('时间用完也不出错：交给较强档一个走得飞快的时钟，仍然给出一手合法的', () => {
  const random = mulberry32(11);
  for (let index = 0; index < 6; index++) {
    const state = randomPosition(random, 30);
    const info = Game.analyze(state);
    let clock = 0;
    const report = {};
    const pos = AI.choose(state, { level: 'hard', random: mulberry32(5), now: () => { clock += 100000; return clock; }, report });
    assert.ok(info.legal.includes(pos), `${pos} is legal`);
    // 第一层节点太少，还没到看表的时候就算完了；之后一看表就超时，停在那里
    assert.ok(report.depth >= 1 && report.depth < AI.LEVELS.hard.depth, `stopped at depth ${report.depth}`);
  }
});

test('算到底算到一半时间用完：改成往前推演，仍然给出一手合法的，局面没被弄乱', () => {
  const random = mulberry32(12);
  let fellBack = 0;
  for (let index = 0; index < 8; index++) {
    // 常规空格 14~18 个的局面：较强档本来要把它们算到底
    const state = randomPosition(random, 14 + (index % 5));
    const info = Game.analyze(state);
    if (info.legal.length < 2) continue;
    const solved = {};
    assert.ok(info.legal.includes(AI.choose(state, { level: 'hard', random: mulberry32(index), report: solved })));
    if (!solved.exact) continue;
    const before = state.board.join('');
    let clock = 0;
    const report = {};
    // 时钟每走一步就过了期限：算到底一开始就被打断
    const pos = AI.choose(state, { level: 'hard', random: mulberry32(index), now: () => { clock += 100000; return clock; }, report });
    assert.ok(info.legal.includes(pos), `${pos} is legal`);
    assert.equal(state.board.join(''), before, 'state unchanged');
    assert.equal(report.exact, false);
    // 往前推演至少算完第一层，哪怕时间早就用完了
    assert.ok(report.depth >= 1, `depth reached: ${report.depth}`);
    fellBack += 1;
  }
  assert.ok(fellBack >= 4, `only ${fellBack} positions were solved exactly with the normal clock`);
});

test('残局算到底：轮到红方、轮到蓝方都选不失误时结果最好的一手（终局阶段也是）', () => {
  const random = mulberry32(20261219);
  const tally = { positions: 0, wins: 0, others: 0 };
  for (let index = 0; index < 120; index++) {
    // 常规空格 2~6 个的局面，以及终局阶段里的局面
    const state = randomPosition(random, 2 + (index % 5));
    const info = Game.analyze(state);
    if (info.gameOver || info.legal.length < 2) continue;
    const red = info.turn === RED;
    let best = red ? -2 : 2;
    const outcomes = new Map();
    for (const pos of info.legal) {
      state.board[pos] = info.turn;
      outcomes.set(pos, referenceExact(state.board, pos, red ? BLUE : RED));
      state.board[pos] = EMPTY;
      best = red ? Math.max(best, outcomes.get(pos)) : Math.min(best, outcomes.get(pos));
    }
    for (const level of ['normal', 'hard']) {
      const report = {};
      const pos = AI.choose(state, { level, random: mulberry32(index), report });
      assert.equal(report.exact, true, `${level}: solved to the end`);
      assert.equal(outcomes.get(pos), best, `${level}: move ${pos} in game position ${index} (${info.finalPhase ? 'final phase' : 'regular phase'}, ${red ? 'red' : 'blue'} to move)`);
    }
    tally.positions += 1;
    if (best === (red ? 1 : -1)) tally.wins += 1; else tally.others += 1;
  }
  // 这些局面里既有轮到的一方能赢的，也有只能求平或必输的
  assert.ok(tally.wins >= 5 && tally.others >= 5, `winning ${tally.wins}, others ${tally.others}, of ${tally.positions}`);
});

test('往前推演的结果与不用剪枝的参考实现一致（红方、蓝方轮到时都是）', () => {
  const random = mulberry32(20261220);
  for (let index = 0; index < 16; index++) {
    // 中盘的局面：常规空格 10~35 个
    const state = randomPosition(random, 10 + (index % 6) * 5);
    const info = Game.analyze(state);
    for (const depth of [1, 2, 3]) {
      let best = -Infinity;
      const values = new Map();
      for (const pos of info.legal) {
        const value = -referenceSearch(Game.applied(state, pos, info.turn), depth - 1);
        values.set(pos, value);
        if (value > best) best = value;
      }
      const pos = AI.choose(state, { level: looking(depth), random: mulberry32(index * 10 + depth) });
      assert.equal(values.get(pos), best, `depth ${depth}, move ${pos} in position ${index}`);
    }
  }
});

test('推到头时还剩强制落子：顺着下完再估价，与参考实现一致', () => {
  // 专门的局面：轮到红方，有得选；其中一手之后蓝方被强制连下好几手
  const random = mulberry32(20261221);
  let checked = 0;
  for (let index = 0; index < 400 && checked < 12; index++) {
    const state = randomPosition(random, 3 + (index % 7));
    const info = Game.analyze(state);
    let chained = 0;
    for (const pos of info.legal) {
      const after = Game.applied(state, pos, info.turn);
      if (Game.analyze(after).legal.length === 1) chained += 1;
    }
    if (!chained) continue;
    checked += 1;
    const pos = AI.choose(state, { level: looking(1), random: mulberry32(index) });
    let best = -Infinity;
    for (const move of info.legal) best = Math.max(best, -referenceSearch(Game.applied(state, move, info.turn), 0));
    assert.equal(-referenceSearch(Game.applied(state, pos, info.turn), 0), best);
  }
  assert.ok(checked > 0);
});

test('入门档：估价差不多的几个选择里随机挑，同样的局面不会总是走同一手', () => {
  const state = Game.createGame();
  const picks = new Set();
  for (let seed = 1; seed <= 30; seed++) picks.add(AI.choose(state, { level: 'easy', random: mulberry32(seed) }));
  assert.ok(picks.size >= 3, `only ${picks.size} different first moves`);
});

test('较强档想得不久：一步不到两秒（设定是半秒）', () => {
  const random = mulberry32(20261222);
  const state = randomPosition(random, 40);
  const started = Date.now();
  const info = Game.analyze(state);
  assert.ok(info.legal.includes(AI.choose(state, { level: 'hard' })));
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
});
