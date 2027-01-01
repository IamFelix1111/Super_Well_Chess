const test = require('node:test');
const assert = require('node:assert/strict');
const Game = require('../src/game.js');
const Chain = require('../src/chain.js');

const { RED, BLUE, EMPTY } = Game;
const ULTIMATE = Game.ULTIMATE_BLOCK;

// 测试内独立定义的宫格形状（不依赖引擎内部常量）
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8]];
const RED_ONLY_LINES = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, BLUE];
const BLUE_ONLY_LINES = [BLUE, BLUE, BLUE, RED, RED, BLUE, RED, BLUE, RED];
const NO_LINES = [RED, BLUE, RED, BLUE, RED, BLUE, RED, BLUE, BLUE];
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

/** 不借助引擎，比较落子前后的局面，列出一手落子带来的内容 */
function ownEffect(before, after) {
  const complete = (cells, index) => {
    const line = LINES[index];
    return line.every((i) => cells[i] !== EMPTY && cells[i] === cells[line[0]]);
  };
  const lines = [];
  for (let block = 0; block < 10; block++) {
    const earlier = before.effective.slice(block * 9, block * 9 + 9);
    const later = after.effective.slice(block * 9, block * 9 + 9);
    LINES.forEach((line, index) => {
      if (!complete(earlier, index) && complete(later, index)) lines.push({ block, index });
    });
  }
  const ultimateBlock = before.advantages.slice(0, 9)
    .findIndex((owner, block) => owner === EMPTY && after.advantages[block] !== EMPTY);
  const ultimateOwner = before.advantages[9] === EMPTY ? after.advantages[9] : EMPTY;
  return { lines, ultimateBlock, ultimateOwner };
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

test('狭义连锁反应：悬停的一手加上之后一连串的强制落子，各手带来的内容依次列出', () => {
  // 第 0 宫剩两格。下在第 7 格会把下一手指向只剩一格的第 7 宫，
  // 蓝方在那里落子后又指向只剩一格的第 3 宫，红方落子后指向空着的第 1 宫，连锁结束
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
  assert.deepEqual(Game.legalMoves(state), [7, 8]);

  // 蓝方的强制落子在第 7 宫连成一列，第 7 宫成为优势宫格，
  // 新终极子与第 6、8 宫的终极子连成终极宫格的底行
  assert.deepEqual(Chain.chain(state, 7), [
    { pos: 7, side: RED, lines: [], ultimateBlock: -1, ultimateOwner: EMPTY },
    { pos: 66, side: BLUE, lines: [{ block: 7, index: 3 }, { block: ULTIMATE, index: 2 }], ultimateBlock: 7, ultimateOwner: EMPTY },
    { pos: 28, side: RED, lines: [{ block: 3, index: 0 }], ultimateBlock: 3, ultimateOwner: EMPTY },
  ]);
  // 计算连锁不改变局面
  assert.equal(state.board[7], EMPTY);
  assert.equal(state.lastPos, 0);

  // 下在第 8 格：第 8 宫已满，之后可以任意落子，没有强制落子
  assert.deepEqual(Chain.chain(state, 8), [
    { pos: 8, side: RED, lines: [], ultimateBlock: -1, ultimateOwner: EMPTY },
  ]);
});

test('狭义连锁反应：链上有终极宫格的优势边框，最后一手下完对局结束', () => {
  // 终局阶段：红方在终极宫格连成一行并使它成为优势宫格，只剩最后一格留给蓝方
  const state = boardWith([
    NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES,
    NO_LINES, [RED, RED, EMPTY, RED, BLUE, RED, BLUE, RED, EMPTY],
  ], 80);
  assert.deepEqual(Chain.chain(state, 83), [
    { pos: 83, side: RED, lines: [{ block: ULTIMATE, index: 0 }], ultimateBlock: -1, ultimateOwner: RED },
    { pos: 89, side: BLUE, lines: [], ultimateBlock: -1, ultimateOwner: EMPTY },
  ]);
});

test('狭义连锁反应：一手带来的连线、终极子与随之连成的终极宫格连线', () => {
  // 第 1、2 宫已是红方优势宫，终极宫格的上排只差最左一格；之后指向已满的第 2 宫，不再强制
  const state = boardWith([RED_WINNING_DROP, RED_ONLY_LINES, RED_ONLY_LINES], 9);
  assert.deepEqual(Chain.chain(state, 2), [{
    pos: 2,
    side: RED,
    lines: [{ block: 0, index: 0 }, { block: 0, index: 5 }, { block: ULTIMATE, index: 0 }],
    ultimateBlock: 0,
    ultimateOwner: EMPTY,
  }]);
  assert.equal(state.board[2], EMPTY);
  assert.equal(state.lastPos, 9);

  // 什么都不带来的一手只有它自己；非法位置没有连锁
  const fresh = Game.createGame();
  assert.deepEqual(Chain.chain(fresh, 40), [{ pos: 40, side: RED, lines: [], ultimateBlock: -1, ultimateOwner: EMPTY }]);
  assert.deepEqual(Chain.chain(fresh, 81), []);
});

test('随机对局中，连锁的每一手都是当时唯一的合法位置，带来的内容与逐手落子的一致', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const state = Game.createGame();
    let info = Game.analyze(state);

    while (!info.gameOver) {
      const before = state.board.join('');
      for (const start of info.legal) {
        const moves = Chain.chain(state, start);
        const replay = { board: state.board.slice(), lastPos: state.lastPos };
        let earlier = info;
        assert.equal(moves[0].pos, start, `seed ${seed}: 连锁的第一手不是悬停的位置`);
        moves.forEach((move, k) => {
          if (k > 0) assert.deepEqual(earlier.legal, [move.pos], `seed ${seed}: 强制落子不是唯一的合法位置`);
          assert.equal(move.side, earlier.turn, `seed ${seed}: 落子方不对`);
          assert.equal(Game.place(replay, move.pos), true);
          const later = Game.analyze(replay);
          const effect = { lines: move.lines, ultimateBlock: move.ultimateBlock, ultimateOwner: move.ultimateOwner };
          assert.deepEqual(effect, ownEffect(earlier, later), `seed ${seed}: 第 ${k} 手带来的内容不对`);
          earlier = later;
        });
        assert.ok(earlier.gameOver || earlier.legal.length !== 1, `seed ${seed}: 连锁反应提前结束`);
      }
      // 计算连锁不改变局面
      assert.equal(state.board.join(''), before, `seed ${seed}: 计算连锁改变了局面`);

      assert.equal(Game.place(state, info.legal[Math.floor(random() * info.legal.length)]), true);
      info = Game.analyze(state);
    }
  }
});

test('最近一手自己选的着和它引起的连锁反应：只凭一局按先后排的位置就分得出来', () => {
  assert.equal(Chain.lastPlay([]), null);
  // 第一手哪里都能下，是自己选的；之后没有强制落子
  assert.deepEqual(Chain.lastPlay([40]), { move: 40, chain: [40] });
  // 着法不合法时到此为止
  assert.deepEqual(Chain.lastPlay([40, 0]), { move: 40, chain: [40] });

  // 随机对局的每一步之后：落子前只剩一个合法位置的是强制落子，其余是自己选的。
  // 最近一手自己选的着之后落下的，是 chain() 给出的那一串的前面几手（随机对局一手一手地下，连锁可能还没走完）
  let withChain = 0;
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

      let start = played.length - 1;
      while (start > 0 && forced[start]) start -= 1;
      const chain = played.slice(start);
      assert.deepEqual(Chain.lastPlay(played), { move: played[start], chain }, `seed ${seed}: 第 ${played.length} 手之后`);
      if (chain.length > 1) {
        withChain += 1;
        const before = Game.createGame();
        for (const earlier of played.slice(0, start)) Game.place(before, earlier);
        assert.deepEqual(Chain.chain(before, played[start]).map((move) => move.pos).slice(0, chain.length), chain, `seed ${seed}: 与 chain() 不一致`);
      }
    }
  }
  assert.ok(withChain > 100, `these games contain chains (${withChain})`);
});

test('同一方连着选的几步：一方下完一步，连锁反应过后又轮到它，它接着下的每一步都在里面', () => {
  // 还没有谁下过子时是空的
  assert.deepEqual(Chain.streak([]), []);
  // 只有一方下过、或最后换了另一方：只有最后这一步（就是 lastPlay）。第 40 格在第 4 宫的正中，所以下一手要下在第 4 宫里
  assert.deepEqual(Chain.streak([40]), [{ move: 40, chain: [40] }]);
  assert.deepEqual(Chain.streak([40, 36]), [{ move: 36, chain: [36] }]);
  // 着法不合法时到此为止
  assert.deepEqual(Chain.streak([40, 36, 40]), [{ move: 36, chain: [36] }]);

  // 随机对局的每一步之后：结尾连着由同一方选的几步。与测试里的另一种算法比——
  // 第 i 手是谁下的只看 i 的奇偶（红方先走、轮流落子）：从最后一步往前，直到换成另一方选的着。
  // from（摆好的局面的手数）之前选的着不算；upto 是只看前面的几步（回顾棋局翻到某一步）。
  const expected = (list, from = 0, upto = list.length) => {
    // 每一步的第一手在整局里是第几手
    const starts = list.map((_, k) => list.slice(0, k).reduce((count, play) => count + play.chain.length, 0));
    const kept = [];
    for (let k = 0; k < Math.min(upto, list.length); k++) {
      if (starts[k] >= from) kept.push(k);
    }
    const run = [];
    for (let j = kept.length - 1; j >= 0; j--) {
      if (j < kept.length - 1 && starts[kept[j]] % 2 !== starts[kept[j + 1]] % 2) break;
      run.unshift(list[kept[j]]);
    }
    return run;
  };
  let runs = 0;
  let longest = 0;
  let reviewed = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const state = Game.createGame();
    const played = [];
    let info = Game.analyze(state);
    while (!info.gameOver) {
      const pos = info.legal[Math.floor(random() * info.legal.length)];
      played.push(pos);
      Game.place(state, pos);
      info = Game.analyze(state);

      const list = Chain.plays(played);
      const run = Chain.streak(played);
      assert.deepEqual(run, expected(list), `seed ${seed}: 第 ${played.length} 手之后`);
      // 最后一步总在
      assert.deepEqual(run[run.length - 1], list[list.length - 1], `seed ${seed}: 最后一步总在`);
      if (run.length > 1) {
        runs += 1;
        longest = Math.max(longest, run.length);
      }
      if (!info.gameOver) continue;
      // 下完之后，每四步处各查一遍（每一步处都查要慢好几倍，前面逐手核对时各种长度的着法都已经查过）：
      // 摆好的局面：第 from 手之前选的着不算（from 取每一步第一手的序号）；
      // 回顾棋局翻到某一步时：到那一步为止的着法，标出的几步就是下到那一步时的样子
      list.forEach((_, k) => {
        if (k % 4 !== 0 && k !== list.length - 1) return;
        const shown = list.slice(0, k + 1).reduce((count, play) => count + play.chain.length, 0);
        const from = shown - list[k].chain.length;
        assert.deepEqual(Chain.streak(played, from), expected(list, from), `seed ${seed}: 前 ${from} 手是摆好的`);
        assert.deepEqual(Chain.streak(played.slice(0, shown)), expected(list, 0, k + 1), `seed ${seed}: 回顾到第 ${k + 1} 步`);
        reviewed += 1;
      });
    }
  }
  assert.ok(runs > 100 && longest >= 3, `these games contain runs of moves by the same side (${runs}, longest ${longest})`);
  assert.ok(reviewed > 500, `the prepared-position and review forms were checked (${reviewed})`);
});

test('悬停预览之后的局面（after）：与把这一串落子按先后落下去得到的局面相同；不合法的位置返回 null', () => {
  let checked = 0;
  let ended = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const random = mulberry32(seed);
    const state = Game.createGame();
    for (;;) {
      const info = Game.analyze(state);
      if (info.gameOver) break;
      for (const pos of info.legal) {
        const replayed = Game.createGame();
        replayed.board = state.board.slice();
        replayed.lastPos = state.lastPos;
        for (const move of Chain.chain(state, pos)) Game.place(replayed, move.pos);
        const after = Chain.after(state, pos);
        assert.deepEqual(after, Game.analyze(replayed), `seed ${seed}: 下在 ${pos} 之后`);
        if (after.gameOver) ended += 1;
        checked += 1;
      }
      // 不合法的位置：没有预览
      const illegal = Array.from({ length: Game.CELLS }, (_, pos) => pos).find((pos) => !info.legal.includes(pos));
      assert.equal(Chain.after(state, illegal), null);
      Game.place(state, info.legal[Math.floor(random() * info.legal.length)]);
    }
  }
  assert.ok(checked > 2000, `checked ${checked} hovered moves`);
  assert.ok(ended > 0, 'some hovered moves end the game');
});

test('悔棋撤到哪：双人对弈是最近一手自己选的着；人机对弈是自己最近的一手，连它之后电脑下的都撤掉', () => {
  // 一整局随机对局：悔棋点就是最后一步自己选的着（连同它引起的连锁反应），撤掉之后轮到那一手下之前的一方
  let games = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const random = mulberry32(seed);
    const moves = [];
    const state = Game.createGame();
    for (;;) {
      const info = Game.analyze(state);
      if (info.gameOver) break;
      moves.push(info.legal[Math.floor(random() * info.legal.length)]);
      Game.place(state, moves[moves.length - 1]);
    }
    games += 1;
    const at = Chain.undoAt(moves);
    assert.ok(at, `seed ${seed}: 没有可撤的着`);
    const steps = Chain.steps(moves);
    const last = steps[steps.length - 1];
    assert.equal(at.at, last.index, `seed ${seed}: 撤到最近一手自己选的着之前`);
    assert.equal(at.side, at.at % 2 === 0 ? RED : BLUE, `seed ${seed}: 撤掉的是当时执子的一方`);
    const kept = Game.createGame();
    for (const pos of moves.slice(0, at.at)) Game.place(kept, pos);
    assert.equal(Game.analyze(kept).turn, at.side, `seed ${seed}: 悔棋之后又轮到被撤掉的那一方`);
    // 人机对弈（电脑执蓝）：撤到红方最近一手自己选的着，电脑刚下的一手（含连锁）一起撤掉
    const human = [...steps].reverse().find((step) => step.side === RED);
    const humanAt = Chain.undoAt(moves, BLUE);
    if (human) {
      assert.equal(humanAt.at, human.index);
      assert.equal(humanAt.side, RED);
    } else {
      assert.equal(humanAt, null);
    }
  }
  assert.ok(games >= 8, `played ${games} games`);

  // 还没有可撤的着；人机对弈里自己还没下过（电脑执红先下了）；摆好的局面不算
  assert.equal(Chain.undoAt([]), null);
  assert.equal(Chain.undoAt([40], RED), null);
  assert.deepEqual(Chain.undoAt([40]), { at: 0, side: RED });
  assert.equal(Chain.undoAt([40], EMPTY, 1), null);
});
