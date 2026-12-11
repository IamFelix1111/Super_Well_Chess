const test = require('node:test');
const assert = require('node:assert/strict');
const Game = require('../src/game.js');

const { RED, BLUE, EMPTY, DRAW, ANY_BLOCK, REGULAR_CELLS, CELLS } = Game;
const ULTIMATE = Game.ULTIMATE_BLOCK;

// 测试内独立定义的宫格形状（不依赖引擎内部常量）
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8]];
const RED_ONLY_LINES = [RED, RED, RED, BLUE, BLUE, RED, BLUE, RED, BLUE];
const BLUE_ONLY_LINES = [BLUE, BLUE, BLUE, RED, RED, BLUE, RED, BLUE, RED];
const NO_LINES = [RED, BLUE, RED, BLUE, RED, BLUE, RED, BLUE, BLUE];
const BOTH_HAVE_LINES = [RED, RED, RED, BLUE, BLUE, BLUE, RED, BLUE, RED];
// 红方已成一条横线，其余每条线上都有红子：蓝方把空格全填上也无法成线
const RED_LOCKED = [RED, RED, RED, RED, BLUE, RED, BLUE, RED, EMPTY];
// 红方已成一条横线，但最下一行全空：蓝方填满就能成线
const RED_NOT_LOCKED = [RED, RED, RED, RED, BLUE, RED, EMPTY, EMPTY, EMPTY];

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

function blockState(block, cells, lastPos = -1) {
  const blocks = new Array(9).fill(null);
  blocks[block] = cells;
  return boardWith(blocks, lastPos);
}

function linesOf(cells, side) {
  return LINES.filter((line) => line.every((i) => cells[i] === side)).length;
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

test('开局：红方先手，任意常规宫格可落子，终极宫格不可', () => {
  const state = Game.createGame();
  const info = Game.analyze(state);
  assert.equal(info.turn, RED);
  assert.equal(info.allowed, ANY_BLOCK);
  assert.equal(info.legal.length, REGULAR_CELLS);
  assert.equal(info.placed, 0);
  assert.equal(info.finalPhase, false);
  assert.equal(info.gameOver, false);
  assert.equal(info.redScore, 0);
  assert.equal(info.blueScore, 0);

  assert.equal(Game.place(state, 81), false);
  assert.deepEqual(state.board, new Array(CELLS).fill(EMPTY));
  assert.equal(state.lastPos, -1);
});

test('落子后下一手被限制在上一步所在的宫格', () => {
  const state = Game.createGame();
  assert.equal(Game.place(state, 13), true);
  assert.equal(state.board[13], RED);

  let info = Game.analyze(state);
  assert.equal(info.turn, BLUE);
  assert.equal(info.allowed, 4);
  assert.deepEqual(info.legal, [36, 37, 38, 39, 40, 41, 42, 43, 44]);

  const before = state.board.slice();
  assert.equal(Game.place(state, 0), false);
  assert.deepEqual(state.board, before);
  assert.equal(state.lastPos, 13);

  assert.equal(Game.place(state, 38), true);
  info = Game.analyze(state);
  assert.equal(state.board[38], BLUE);
  assert.equal(info.turn, RED);
  assert.equal(info.allowed, 2);
});

test('目标宫格已满时可任选其他未满的常规宫格', () => {
  // 上一手在第 3 宫的第 3 格（30 % 9 = 3），而第 3 宫已满且无人成线
  const state = blockState(3, NO_LINES, 30);
  const info = Game.analyze(state);
  assert.equal(info.allowed, ANY_BLOCK);
  assert.equal(info.legal.length, REGULAR_CELLS - 9);
  assert.ok(info.legal.every((pos) => pos < REGULAR_CELLS && Math.floor(pos / 9) !== 3));
});

test('常规宫格填满且仅一方成线时，立即在终极宫格生成该方的子', () => {
  // 红方已成线，但最下一行还有一个空格且没有红子，此时还不能确定优势
  const state = blockState(0, [RED, RED, RED, RED, BLUE, RED, BLUE, BLUE, EMPTY], 9);
  assert.deepEqual(Game.legalMoves(state), [8]);
  assert.equal(Game.analyze(state).advantages[0], EMPTY);

  assert.equal(Game.place(state, 8), true);
  const info = Game.analyze(state);
  assert.equal(info.advantages[0], RED);
  assert.equal(info.effective[REGULAR_CELLS], RED);
  // 终极子是推导出来的，不写回棋盘
  assert.equal(state.board[REGULAR_CELLS], EMPTY);
  assert.equal(info.placed, 9);
  assert.equal(info.occupied, 10);
  // 常规宫格的 2 条线各 1 分；终极宫格只有 1 子，没有线也没有优势奖励
  assert.equal(info.redScore, 2);
  assert.equal(info.blueScore, 0);
});

test('双方都成线或无人成线的满宫不产生优势子；蓝方成线则归蓝方', () => {
  const shared = Game.analyze(blockState(0, BOTH_HAVE_LINES));
  assert.equal(shared.advantages[0], EMPTY);
  assert.equal(shared.effective[REGULAR_CELLS], EMPTY);

  const none = Game.analyze(blockState(5, NO_LINES));
  assert.equal(none.advantages[5], EMPTY);
  assert.equal(none.occupied, 9);

  const blue = Game.analyze(blockState(2, BLUE_ONLY_LINES));
  assert.equal(blue.advantages[2], BLUE);
  assert.equal(blue.effective[REGULAR_CELLS + 2], BLUE);
  assert.equal(blue.redScore, 0);
  assert.equal(blue.blueScore, 1);
});

test('81 格下完后进入终局：只能在终极宫格的非优势空格落子，蓝方先行', () => {
  const state = boardWith([
    RED_ONLY_LINES, RED_ONLY_LINES, RED_ONLY_LINES,
    BLUE_ONLY_LINES, BLUE_ONLY_LINES,
    NO_LINES, NO_LINES, NO_LINES, NO_LINES,
  ], 80);
  const info = Game.analyze(state);
  assert.equal(info.placed, 81);
  assert.equal(info.finalPhase, true);
  assert.equal(info.turn, BLUE);
  assert.equal(info.allowed, ULTIMATE);
  assert.deepEqual(info.legal, [86, 87, 88, 89]);

  assert.equal(Game.place(state, 82), false);
  assert.equal(Game.place(state, 86), true);
  assert.equal(state.board[86], BLUE);
  assert.equal(Game.analyze(state).turn, RED);
});

test('优势宫格提前确定：对方已不可能成线时，宫格没下满也立即生成终极子', () => {
  // 上一手指向第 0 宫，它还剩一个空格，仍然可以落子
  const state = blockState(0, RED_LOCKED, 9);
  const info = Game.analyze(state);
  assert.equal(Game.isBlockFull(state.board, 0), false);
  assert.equal(info.advantages[0], RED);
  assert.equal(info.effective[REGULAR_CELLS], RED);
  assert.equal(info.occupied, 9);
  assert.deepEqual(info.legal, [8]);

  // 蓝方把最后的空格填上，确实成不了线，优势归属不变
  assert.equal(Game.place(state, 8), true);
  const after = Game.analyze(state);
  assert.equal(after.advantages[0], RED);
  assert.equal(linesOf(state.board.slice(0, 9), BLUE), 0);
});

test('对方仍有可能成线时，即使一方已成线也不算优势宫格', () => {
  const state = blockState(0, RED_NOT_LOCKED, 9);
  const info = Game.analyze(state);
  assert.equal(linesOf(state.board.slice(0, 9), RED), 1);
  assert.equal(info.advantages[0], EMPTY);
  assert.equal(info.effective[REGULAR_CELLS], EMPTY);
  assert.deepEqual(info.legal, [6, 7, 8]);
});

test('终极宫格一定成为优势宫格时，没下满也立即加 2 分', () => {
  const state = boardWith([
    NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES,
    NO_LINES, RED_LOCKED,
  ], 80);
  const info = Game.analyze(state);
  assert.equal(Game.isBlockFull(state.board, ULTIMATE), false);
  assert.equal(info.advantages[ULTIMATE], RED);
  // 终极宫格 1 条线 2 分，优势奖励 2 分
  assert.equal(info.redScore, 4);
  assert.equal(info.blueScore, 0);
});

test('终极宫格成为优势宫格时，优势方额外加 2 分并获胜', () => {
  // 9 个常规宫无人成线（不产生优势子），终极宫由红方直接下成一条线
  const state = boardWith([
    NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES,
    NO_LINES, RED_ONLY_LINES,
  ], 80);
  const info = Game.analyze(state);
  assert.equal(info.gameOver, true);
  assert.equal(info.advantages[ULTIMATE], RED);
  // 1 条线 2 分 + 优势奖励 2 分
  assert.equal(info.redScore, 4);
  assert.equal(info.blueScore, 0);
  assert.equal(info.winner, RED);
  assert.deepEqual(info.legal, []);
});

test('9 个常规宫格全是红方优势宫时，对局立即结束', () => {
  const info = Game.analyze(boardWith(new Array(9).fill(RED_ONLY_LINES), 80));
  assert.equal(info.placed, 81);
  assert.equal(info.occupied, 90);
  assert.equal(info.gameOver, true);
  // 常规宫 9 条线各 1 分 + 终极宫 6 条线各 2 分 + 终极优势奖励 2 分
  assert.equal(info.redScore, 23);
  assert.equal(info.winner, RED);
});

test('终局阶段只剩一个空格时，只有这一手可下', () => {
  const state = boardWith([
    NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES, NO_LINES,
    NO_LINES, NO_LINES.slice(0, 8).concat(EMPTY),
  ], 80);
  assert.deepEqual(Game.legalMoves(state), [89]);
});

test('终局双方得分相同则为平局', () => {
  const info = Game.analyze(boardWith(new Array(10).fill(NO_LINES), 80));
  assert.equal(info.gameOver, true);
  assert.equal(info.redScore, 0);
  assert.equal(info.blueScore, 0);
  assert.equal(info.winner, DRAW);
});

test('推演：applied 给出落子后的局面，不改变原局面，也不检查合法性', () => {
  const state = Game.createGame();
  const next = Game.applied(state, 40, RED);
  assert.equal(next.board[40], RED);
  assert.equal(next.lastPos, 40);
  assert.ok(state.board.every((value) => value === EMPTY));
  assert.equal(state.lastPos, -1);
  // 与实际落子的结果一致
  const placed = Game.createGame();
  assert.equal(Game.place(placed, 40), true);
  assert.deepEqual(next, placed);
  // 不检查合法性：开局连终极宫格也能“落”
  assert.equal(Game.applied(state, 81, BLUE).board[81], BLUE);
});

test('随机完整对局始终保持规则不变量', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const state = Game.createGame();
    const owners = new Array(Game.BLOCKS).fill(EMPTY);
    let previous = Game.analyze(state);
    let moves = 0;

    while (!previous.gameOver) {
      assert.ok(previous.legal.length > 0, `seed ${seed}: 对局未结束却没有合法落子`);
      previous.legal.forEach((pos) => assert.equal(state.board[pos], EMPTY));
      if (previous.allowed >= 0) {
        assert.ok(previous.legal.every((pos) => Math.floor(pos / 9) === previous.allowed));
      }

      const pos = previous.legal[Math.floor(random() * previous.legal.length)];
      assert.equal(Game.place(state, pos), true);
      moves += 1;
      const info = Game.analyze(state);

      info.advantages.forEach((owner, block) => {
        if (owners[block] !== EMPTY) assert.equal(owner, owners[block], `seed ${seed}: 优势归属发生变化`);
        owners[block] = owner;
      });
      assert.ok(info.redScore >= previous.redScore && info.blueScore >= previous.blueScore);
      assert.notEqual(info.turn, previous.turn);
      assert.equal(info.placed, moves);
      for (let block = 0; block < Game.REGULAR_BLOCKS; block++) {
        // 已在终极宫实际落子的位置，其对应的常规宫不可能是优势宫
        if (state.board[REGULAR_CELLS + block] !== EMPTY) assert.equal(info.advantages[block], EMPTY);
      }

      // 对局中每个优势宫格：归属方已成线，且对方把剩余空格全部填上也成不了线
      info.advantages.forEach((owner, block) => {
        if (owner === EMPTY) return;
        const cells = info.effective.slice(block * 9, block * 9 + 9);
        const opponent = owner === RED ? BLUE : RED;
        const filled = cells.map((value) => (value === EMPTY ? opponent : value));
        assert.ok(linesOf(cells, owner) > 0, `seed ${seed}: 优势宫格的归属方没有成线`);
        assert.equal(linesOf(filled, opponent), 0, `seed ${seed}: 对方仍可能在优势宫格成线`);
      });
      previous = info;
    }

      assert.equal(previous.placed, moves);
      assert.ok(state.board.slice(0, REGULAR_CELLS).every((value) => value !== EMPTY));
      assert.equal(previous.occupied, 90);
      assert.deepEqual(previous.legal, []);

      const redPieces = state.board.filter((value) => value === RED).length;
      const bluePieces = state.board.filter((value) => value === BLUE).length;
      assert.equal(redPieces, Math.ceil(moves / 2));
      assert.equal(bluePieces, Math.floor(moves / 2));
      const advantageBlocks = previous.advantages.slice(0, 9).filter((owner) => owner !== EMPTY).length;
      assert.equal(moves, 90 - advantageBlocks);

      // 终局时每个宫格都已下满：恰好只有一方成线的宫格必须被判为该方的优势宫格
      previous.advantages.forEach((owner, block) => {
        const cells = previous.effective.slice(block * 9, block * 9 + 9);
        const expected = linesOf(cells, RED) > 0 && linesOf(cells, BLUE) === 0 ? RED
          : linesOf(cells, BLUE) > 0 && linesOf(cells, RED) === 0 ? BLUE
            : EMPTY;
        assert.equal(owner, expected, `seed ${seed}: 下满的宫格优势归属不对`);
      });

      // 不借助引擎的计数函数，独立重算得分
    const recount = { [RED]: 0, [BLUE]: 0 };
    for (let block = 0; block < Game.BLOCKS; block++) {
      const cells = previous.effective.slice(block * 9, block * 9 + 9);
      const points = block === ULTIMATE ? 2 : 1;
      recount[RED] += linesOf(cells, RED) * points;
      recount[BLUE] += linesOf(cells, BLUE) * points;
    }
    if (previous.advantages[ULTIMATE] !== EMPTY) {
      recount[previous.advantages[ULTIMATE]] += 2;
    }
    assert.equal(previous.redScore, recount[RED], `seed ${seed}`);
    assert.equal(previous.blueScore, recount[BLUE], `seed ${seed}`);
    assert.equal(previous.winner, recount[RED] > recount[BLUE] ? RED : recount[BLUE] > recount[RED] ? BLUE : DRAW);
  }
});
