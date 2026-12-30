const test = require('node:test');
const assert = require('node:assert/strict');
const Game = require('../src/game.js');
const Certainty = require('../src/certainty.js');

const { RED, BLUE, EMPTY, DRAW } = Game;
const PER = Game.CELLS_PER_BLOCK;
const REGULAR = Game.REGULAR_CELLS;

let seed = 20261225;
function random() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randomGame() {
  const state = Game.createGame();
  const moves = [];
  for (;;) {
    const info = Game.analyze(state);
    if (info.gameOver) break;
    const pos = info.legal[Math.floor(random() * info.legal.length)];
    Game.place(state, pos);
    moves.push(pos);
  }
  return moves;
}

/** 一局的前 shown 手之后的局面 */
function position(moves, shown) {
  const state = Game.createGame();
  for (let i = 0; i < shown; i++) state.board[moves[i]] = i % 2 === 0 ? RED : BLUE;
  state.lastPos = shown ? moves[shown - 1] : -1;
  return state;
}

/** 随机对局里常规空格恰好剩 free 格的局面（free 为 0 时是刚进终局阶段的局面） */
function positions(free, count) {
  const found = [];
  while (found.length < count) {
    const moves = randomGame();
    const first = Math.max(REGULAR - free, 0);
    for (let shown = first; shown < Math.max(first + 1, REGULAR) && found.length < count; shown++) found.push(position(moves, shown));
  }
  return found;
}

// 一格最后可能是谁的子：只有一种可能时才是“一定是”
const ownerOf = (mask) => (mask === RED ? RED : mask === BLUE ? BLUE : EMPTY);
// 一个宫格最后可能是谁的优势宫格。只可能是红方（或蓝方）还不够：还可能谁的优势宫格都不是
const advantageOf = (expected, block) => (expected.noAdv[block] ? EMPTY : ownerOf(expected.advantages[block]));

/**
 * 不借助分析器，把之后每一种走法都走到底（不缓存，只适合剩的空格很少的局面）：
 * 每一格最后可能是谁的子、每个宫格可能是谁的优势宫格、双方最终得分与分差的范围。
 * 走到底的次数超过 cap 时返回 null。
 */
function reference(state, cap = 6000) {
  const owners = new Array(Game.CELLS).fill(0);
  const advantages = new Array(Game.BLOCKS).fill(0);
  const noAdv = new Array(Game.BLOCKS).fill(false);
  const range = { owners, advantages, noAdv, red: [255, -1], blue: [255, -1], diff: [127, -128] };
  let endings = 0;
  let overflow = false;
  const walk = (board, lastPos) => {
    if (overflow) return;
    const info = Game.analyze({ board, lastPos });
    if (info.gameOver) {
      if (++endings > cap) {
        overflow = true;
        return;
      }
      for (let pos = 0; pos < Game.CELLS; pos++) owners[pos] |= info.effective[pos];
      for (let block = 0; block < Game.BLOCKS; block++) {
        advantages[block] |= info.advantages[block];
        if (!info.advantages[block]) noAdv[block] = true;
      }
      for (const [name, value] of [['red', info.redScore], ['blue', info.blueScore], ['diff', info.redScore - info.blueScore]]) {
        range[name][0] = Math.min(range[name][0], value);
        range[name][1] = Math.max(range[name][1], value);
      }
      return;
    }
    for (const pos of info.legal) {
      board[pos] = info.turn;
      walk(board, pos);
      board[pos] = EMPTY;
    }
  };
  walk(state.board.slice(), state.lastPos);
  return overflow ? null : range;
}

/**
 * 同样不借助分析器，换成直白的写法：每个局面记最终得分与分差的范围（缓存用 Map），
 * 剩的空格稍多时用。算的是绝对的最终得分，与分析器里“从现在起至少再得多少”的记法互为对照。
 */
function referenceMemo(state) {
  const memo = new Map();
  const solve = (board, lastPos) => {
    const key = `${board.join('')}|${lastPos}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const info = Game.analyze({ board, lastPos });
    let out;
    if (info.gameOver) {
      out = { owners: info.effective.slice(), advantages: info.advantages.slice(), noAdv: info.advantages.map((side) => !side),
        red: [info.redScore, info.redScore], blue: [info.blueScore, info.blueScore], diff: [info.redScore - info.blueScore, info.redScore - info.blueScore] };
    } else {
      out = { owners: new Array(Game.CELLS).fill(0), advantages: new Array(Game.BLOCKS).fill(0), noAdv: new Array(Game.BLOCKS).fill(false),
        red: [255, -1], blue: [255, -1], diff: [127, -128] };
      for (const pos of info.legal) {
        board[pos] = info.turn;
        const child = solve(board, pos);
        board[pos] = EMPTY;
        for (let cell = 0; cell < Game.CELLS; cell++) out.owners[cell] |= child.owners[cell];
        out.owners[pos] |= info.turn;
        for (let block = 0; block < Game.BLOCKS; block++) {
          out.advantages[block] |= child.advantages[block];
          out.noAdv[block] = out.noAdv[block] || child.noAdv[block];
        }
        for (const name of ['red', 'blue', 'diff']) {
          out[name][0] = Math.min(out[name][0], child[name][0]);
          out[name][1] = Math.max(out[name][1], child[name][1]);
        }
      }
    }
    memo.set(key, out);
    return out;
  };
  return solve(state.board.slice(), state.lastPos);
}

/** 分析器的结果与穷举的结果比较 */
function compare(state, facts, expected, label) {
  for (let pos = 0; pos < Game.CELLS; pos++) {
    assert.equal(facts.cells[pos], ownerOf(expected.owners[pos]), `${label}: 第 ${pos} 格最后是谁的子`);
  }
  for (let block = 0; block < Game.BLOCKS; block++) {
    assert.equal(facts.advantages[block], advantageOf(expected, block), `${label}: 第 ${block} 个宫格的优势方`);
  }
  const info = Game.analyze(state);
  assert.equal(info.redScore + facts.least[0], expected.red[0], `${label}: 红方最终至少得多少`);
  assert.equal(info.blueScore + facts.least[1], expected.blue[0], `${label}: 蓝方最终至少得多少`);
  const winner = expected.diff[0] > 0 ? RED : expected.diff[1] < 0 ? BLUE
    : expected.diff[0] === 0 && expected.diff[1] === 0 ? DRAW : null;
  assert.equal(facts.winner, winner, `${label}: 必然的结果`);
}

/** 一小步一小步算到底，并与直白写法的结果比较 */
function check(state, analyzer, label) {
  analyzer.start(state);
  while (!analyzer.step(1)) { /* 中途中断、续算也要对 */ }
  const facts = analyzer.facts();
  assert.equal(facts.exact, true, `${label}: 应当算得完`);
  compare(state, facts, referenceMemo(state), label);
  return facts;
}

test('宫格表与规则引擎一致', () => {
  let tested = 0;
  for (let idx = 0; idx < Certainty.STATES; idx += 7) {
    const cells = new Array(PER).fill(EMPTY);
    let rest = idx;
    let empty = 0;
    for (let cell = 0; cell < PER; cell++) {
      cells[cell] = rest % 3;
      rest = (rest - cells[cell]) / 3;
      if (!cells[cell]) empty |= 1 << cell;
    }
    assert.equal(Certainty.emptyOf[idx], empty);
    assert.equal(Certainty.linesOf[idx * 2], Game.countLines(cells, 0, RED));
    assert.equal(Certainty.linesOf[idx * 2 + 1], Game.countLines(cells, 0, BLUE));
    assert.equal(Certainty.advOf[idx], Game.advantageOwner(cells, 0));
    tested++;
  }
  assert.ok(tested > 2000);
});

test('终局阶段：终极宫格每种局面、轮到谁，各种走法下的结果与穷举一致', () => {
  // 双方都没有连线的满盘：终极宫格的 9 格都可以随意摆放，常规宫格也没有得分
  const noLines = [RED, RED, BLUE, BLUE, RED, RED, RED, BLUE, BLUE];
  let tested = 0;
  for (let sample = 0; sample < 300; sample++) {
    const state = Game.createGame();
    for (let block = 0; block < PER; block++) noLines.forEach((side, cell) => { state.board[block * PER + cell] = side; });
    let index = 0;
    for (let cell = 0; cell < PER; cell++) {
      // 终局阶段还空着 1~4 格
      const digit = cell < 9 - (1 + (sample % 4)) ? 1 + Math.floor(random() * 2) : 0;
      state.board[REGULAR + cell] = digit;
      index += Certainty.POW3[cell] * digit;
    }
    const info = Game.analyze(state);
    const at = index * 2 + info.turn - 1;
    const expected = reference(state);
    assert.ok(expected, `样本 ${sample}: 走法太多`);
    assert.equal(Certainty.finalMin[at * 2], expected.red[0]);
    assert.equal(Certainty.finalMax[at * 2], expected.red[1]);
    assert.equal(Certainty.finalMin[at * 2 + 1], expected.blue[0]);
    assert.equal(Certainty.finalMax[at * 2 + 1], expected.blue[1]);
    assert.equal(Certainty.finalDiff[at * 2], expected.diff[0]);
    assert.equal(Certainty.finalDiff[at * 2 + 1], expected.diff[1]);
    const cells = Certainty.finalCells[at];
    for (let cell = 0; cell < PER; cell++) {
      assert.equal(ownerOf(((cells >> cell) & 1) | (((cells >> (PER + cell)) & 1) << 1)), ownerOf(expected.owners[REGULAR + cell]));
    }
    assert.equal(Certainty.finalAdv[at] === 1 ? RED : Certainty.finalAdv[at] === 2 ? BLUE : EMPTY, advantageOf(expected, Game.ULTIMATE_BLOCK));
    tested++;
  }
  assert.equal(tested, 300);
});

test('剩的空格很少的局面：每一种走法走到底的结果与穷举一致', () => {
  const analyzer = Certainty.createAnalyzer();
  let tested = 0;
  let inevitable = 0;
  let decided = 0;
  for (const free of [0, 1, 2, 3]) {
    for (const state of positions(free, 20)) {
      const expected = reference(state);
      if (!expected) continue;
      analyzer.start(state);
      while (!analyzer.step(1)) { /* 一步一步地算 */ }
      const facts = analyzer.facts();
      assert.equal(facts.exact, true, `剩 ${free} 格: 应当算得完`);
      compare(state, facts, expected, `剩 ${free} 格`);
      tested++;
      const info = Game.analyze(state);
      // 还没下、但最后一定是某一方的子
      if (facts.cells.some((side, pos) => side && !info.effective[pos])) inevitable++;
      if (facts.winner !== null && !info.gameOver) decided++;
    }
  }
  assert.ok(tested > 40, `只检查了 ${tested} 个局面`);
  assert.ok(inevitable > 0, '没有遇到“必然的子”的局面，样本不够');
  assert.ok(decided > 0, '没有遇到“胜负已定”的局面，样本不够');
});

test('剩的空格稍多的局面：与直白写法的结果一致', () => {
  const analyzer = Certainty.createAnalyzer();
  let tested = 0;
  let decided = 0;
  let pending = 0;
  for (const free of [6, 9, 12]) {
    for (const state of positions(free, 12)) {
      const facts = check(state, analyzer, `剩 ${free} 格`);
      tested++;
      const info = Game.analyze(state);
      if (facts.winner !== null) decided++;
      if (facts.cells.some((side, pos) => side && !info.effective[pos])) pending++;
    }
  }
  assert.equal(tested, 36);
  assert.ok(decided >= 6, `胜负已定的只有 ${decided} 个`);
  assert.ok(pending > 0, '没有遇到“必然的子”的局面');
});

test('对方不可能成为优势宫格，不等于这一方一定会成为：还可能谁的优势宫格都不是', () => {
  // 9 个常规宫格都已下满、谁都没有连线；终极宫格里只有 (0,0) 一颗红子，还空着 8 格
  const state = Game.createGame();
  const noLines = [RED, BLUE, RED, BLUE, RED, BLUE, RED, BLUE, BLUE];
  for (let block = 0; block < PER; block++) noLines.forEach((side, cell) => { state.board[block * PER + cell] = side; });
  state.board[REGULAR] = RED;
  const analyzer = Certainty.createAnalyzer();
  analyzer.start(state);
  assert.equal(analyzer.step(1e9), true);
  const facts = analyzer.facts();
  assert.equal(facts.exact, true);
  assert.equal(facts.advantages[Game.ULTIMATE_BLOCK], EMPTY);
  // 穷举里既有红方成为优势宫格的结局，也有谁都不是的结局；(0,1) 两方都可能下，不一定
  const expected = referenceMemo(state);
  assert.equal(expected.advantages[Game.ULTIMATE_BLOCK], RED);
  assert.equal(expected.noAdv[Game.ULTIMATE_BLOCK], true);
  assert.equal(facts.cells[REGULAR + 1], EMPTY);
  compare(state, facts, expected, '终极宫格只下一子');
});

test('一小片一小片地算、算到一半换局面再回来，结果都一样', () => {
  const states = [];
  for (let game = 0; game < 4; game++) {
    const moves = randomGame();
    for (let shown = 80; shown >= 74; shown--) states.push(position(moves, shown));
  }
  const expected = states.map((state) => {
    const analyzer = Certainty.createAnalyzer();
    analyzer.start(state);
    analyzer.step(1e9);
    return analyzer.facts();
  });
  const analyzer = Certainty.createAnalyzer();
  states.forEach((state, index) => {
    analyzer.start(state);
    // 每次只算几步
    let slices = 0;
    while (!analyzer.step(3)) slices++;
    assert.deepEqual(analyzer.facts(), expected[index]);
    assert.ok(slices < 20000, `切了 ${slices} 片`);
    // 算完之后再问一次，还是一样的
    assert.deepEqual(analyzer.facts(), expected[index]);
  });
  // 算到一半换成别的局面，再回来：结果一样
  const fresh = Certainty.createAnalyzer();
  const first = states[5];
  fresh.start(first);
  fresh.step(5);
  assert.equal(fresh.facts().exact, false);
  fresh.start(states[1]);
  fresh.step(1e9);
  assert.equal(fresh.facts().exact, true);
  assert.deepEqual(check(first, fresh, '回来之后'), expected[5]);
});

test('算过的局面留着：下一手之后的局面立刻有结果', () => {
  const moves = randomGame();
  const analyzer = Certainty.createAnalyzer();
  const state = position(moves, 74);
  analyzer.start(state);
  assert.equal(analyzer.step(1e9), true);
  const size = analyzer.size;
  const info = Game.analyze(state);
  for (const pos of info.legal) {
    const next = { board: state.board.slice(), lastPos: pos };
    next.board[pos] = info.turn;
    analyzer.start(next);
    // 一步都不用算：step 一上来就返回算完了
    assert.equal(analyzer.step(0), true);
    assert.equal(analyzer.facts().exact, true, `下了第 ${pos} 格之后应当已经算过`);
  }
  assert.equal(analyzer.size, size);
});

test('缓存太小时算不完：不报错，规则直接看得出的那部分照样有', () => {
  const analyzer = Certainty.createAnalyzer({ capacity: 64 });
  const state = positions(12, 1)[0];
  analyzer.start(state);
  assert.equal(analyzer.step(1e9), true);
  const facts = analyzer.facts();
  assert.equal(facts.exact, false);
  assert.equal(facts.winner, null);
  assert.deepEqual(facts.least, [0, 0]);
  assert.ok(analyzer.size <= 32);
  const info = Game.analyze(state);
  for (let block = 0; block < Game.BLOCKS; block++) assert.equal(facts.advantages[block], info.advantages[block]);
  for (let pos = 0; pos < REGULAR; pos++) assert.equal(facts.cells[pos], state.board[pos]);
  // 同一个分析器换一个局面不多的局面：清空后放得下，照常能算
  assert.equal(check(positions(1, 1)[0], analyzer, '只剩一格').exact, true);
});

test('缓存本来是空的、这一局自己的局面装不下：不清空重来一遍', () => {
  // 缓存装满一遍不超过 capacity 步（每放一条至多走两步）。从前会清空重来，再装满一遍才罢休
  const capacity = 1024;
  let givenUp = 0;
  for (const state of positions(14, 6)) {
    const analyzer = Certainty.createAnalyzer({ capacity });
    analyzer.start(state);
    let steps = 0;
    while (!analyzer.step(25)) steps += 25;
    if (analyzer.facts().exact) continue;
    givenUp++;
    assert.ok(steps <= capacity * 1.5, `算不动之后一共走了 ${steps} 步（容量 ${capacity}）`);
  }
  assert.ok(givenUp >= 3, `这 6 个局面里应有算不动的（只有 ${givenUp} 个）`);
});

test('没算完时给出的那部分一定是对的', () => {
  const analyzer = Certainty.createAnalyzer();
  let partial = 0;
  for (const state of positions(12, 10)) {
    analyzer.start(state);
    analyzer.step(1);
    const facts = analyzer.facts();
    const expected = referenceMemo(state);
    if (!facts.exact) partial++;
    for (let pos = 0; pos < Game.CELLS; pos++) {
      if (facts.cells[pos]) assert.equal(expected.owners[pos], facts.cells[pos], `第 ${pos} 格`);
    }
    for (let block = 0; block < Game.BLOCKS; block++) {
      if (facts.advantages[block]) assert.equal(advantageOf(expected, block), facts.advantages[block], `第 ${block} 个宫格`);
    }
    assert.equal(facts.winner, null);
    assert.deepEqual(facts.least, [0, 0]);
  }
  assert.equal(partial, 10, '一步之内就算完了，样本没有代表性');
});

function boardWith(blocks, lastPos) {
  const state = Game.createGame();
  blocks.forEach((cells, block) => {
    if (!cells) return;
    cells.forEach((side, cell) => { state.board[block * PER + cell] = side; });
  });
  state.lastPos = lastPos;
  return state;
}

const staticFacts = (state) => {
  const analyzer = Certainty.createAnalyzer();
  analyzer.start(state);
  return analyzer.facts();
};

const exactFacts = (state) => {
  const analyzer = Certainty.createAnalyzer();
  analyzer.start(state);
  assert.equal(analyzer.step(1e9), true);
  const facts = analyzer.facts();
  assert.equal(facts.exact, true);
  return facts;
};

// 谁都连不成线的满盘
const NO_LINES = [RED, BLUE, RED, BLUE, RED, BLUE, RED, BLUE, BLUE];
// 一条红线的满盘，蓝方不可能再连线：红方的优势宫格
const RED_LINE = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, BLUE];
// 同一个宫格还空着一格：红线已成、蓝方仍不可能连线，优势已经提前确定
const RED_PENDING = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, EMPTY];
// 一条蓝线的满盘，红方不可能再连线
const BLUE_LINE = [BLUE, BLUE, BLUE, RED, RED, BLUE, RED, BLUE, RED];
const BLUE_PENDING = [BLUE, BLUE, BLUE, RED, RED, BLUE, RED, BLUE, EMPTY];

test('已经落实的优势宫格与还没落实的', () => {
  // 只剩宫格 1 的一格；上一手落在宫格 0 的第 8 格，所以轮到的一方只能下在宫格 1
  const state = boardWith([RED_LINE, RED_PENDING, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES], 8);
  const info = Game.analyze(state);
  assert.deepEqual(info.legal, [17]);
  assert.equal(info.turn, RED);
  const facts = exactFacts(state);
  assert.deepEqual(facts.actual.slice(0, 2), [true, false]);
  assert.deepEqual(facts.full.slice(0, 2), [true, false]);
  assert.equal(facts.advantages[0], RED);
  assert.equal(facts.advantages[1], RED);
  assert.equal(facts.cells[REGULAR + 1], RED);
  // 现在的得分：宫格 0、1 各一条线，都落实了
  assert.equal(info.redScore, 2);
  const solid = Certainty.solidScore(info, facts);
  assert.deepEqual(solid, [2, 0]);
  // 之后红方至少还能再得的分，与没记在账上的那部分对得上
  const gain = Certainty.certainGain(info, facts);
  assert.equal(solid[0] + gain[0], info.redScore + facts.least[0]);
  // 必然的结果与直白写法的一致
  const diff = referenceMemo(state).diff;
  assert.equal(facts.winner, diff[0] > 0 ? RED : diff[1] < 0 ? BLUE : diff[0] === 0 && diff[1] === 0 ? DRAW : null);
});

test('必然的终极连线：得分先记在“+2”里，三颗子都落实后才算进得分', () => {
  // 宫格 0、1、2 在终极宫格里排成一行：三颗红方终极子连成一线
  const pending = boardWith([RED_PENDING, RED_PENDING, RED_PENDING], 40);
  const pendingInfo = Game.analyze(pending);
  const pendingFacts = staticFacts(pending);
  // 规则上的得分：常规宫格 3 条线，终极宫格里 1 条线（2 分）
  assert.equal(pendingInfo.redScore, 3 + Game.ULTIMATE_POINTS);
  assert.deepEqual(Certainty.solidScore(pendingInfo, pendingFacts), [3, 0]);
  assert.deepEqual(Certainty.certainGain(pendingInfo, pendingFacts), [Game.ULTIMATE_POINTS, 0]);

  const full = boardWith([RED_LINE, RED_LINE, RED_LINE], 40);
  const fullInfo = Game.analyze(full);
  const fullFacts = staticFacts(full);
  assert.equal(fullInfo.redScore, 3 + Game.ULTIMATE_POINTS);
  assert.deepEqual(Certainty.solidScore(fullInfo, fullFacts), [3 + Game.ULTIMATE_POINTS, 0]);
  assert.deepEqual(Certainty.certainGain(fullInfo, fullFacts), [0, 0]);
});

test('必然还会再连成线：算到底之后，“至少还能再得”里有了之后躲不开的那几线', () => {
  // 只剩宫格 0 的左上角，轮到红方：下在那里同时连成一行一列
  const state = boardWith([[EMPTY, RED, RED, RED, BLUE, BLUE, RED, BLUE, BLUE], NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES], 9);
  const info = Game.analyze(state);
  assert.deepEqual(info.legal, [0]);
  assert.equal(info.turn, RED);
  const facts = exactFacts(state);
  assert.equal(facts.cells[0], RED);
  assert.equal(facts.advantages[0], RED);
  assert.ok(facts.least[0] >= 2);
  assert.equal(info.redScore + facts.least[0], referenceMemo(state).red[0]);
  const gain = Certainty.certainGain(info, facts);
  assert.equal(Certainty.solidScore(info, facts)[0] + gain[0], info.redScore + facts.least[0]);
});

test('对局结束时一切落实：得分就是规则的得分，没有“至少还能再得”的', () => {
  for (let game = 0; game < 5; game++) {
    const moves = randomGame();
    const state = position(moves, moves.length);
    const info = Game.analyze(state);
    const facts = exactFacts(state);
    assert.equal(facts.winner, info.winner);
    assert.ok(facts.actual.every(Boolean));
    assert.ok(facts.full.every(Boolean));
    assert.deepEqual(facts.cells, info.effective);
    assert.deepEqual(Certainty.solidScore(info, facts), [info.redScore, info.blueScore]);
    assert.deepEqual(Certainty.certainGain(info, facts), [0, 0]);
  }
});

test('还没算完时“至少还能再得的分”只算提前确定的优势宫格已经带来的', () => {
  // 宫格 0、1、2 必然是蓝方的优势宫格，都没下满：终极宫格里第一行三颗蓝子连成一线
  const state = boardWith([BLUE_PENDING, BLUE_PENDING, BLUE_PENDING], 40);
  const info = Game.analyze(state);
  const facts = staticFacts(state);
  assert.equal(facts.exact, false);
  assert.equal(facts.winner, null);
  assert.equal(info.blueScore, 3 + Game.ULTIMATE_POINTS);
  assert.deepEqual(Certainty.solidScore(info, facts), [0, 3]);
  assert.deepEqual(Certainty.certainGain(info, facts), [0, Game.ULTIMATE_POINTS]);
  assert.deepEqual(facts.cells.slice(81), [BLUE, BLUE, BLUE, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
});
