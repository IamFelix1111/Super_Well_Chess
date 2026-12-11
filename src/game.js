/*
 * 超级井字棋规则引擎（纯逻辑，不依赖界面）。
 * 浏览器中挂到 window.SuperWellChess，Node 中通过 module.exports 使用。
 *
 * 棋盘共 90 个格子：0~80 是 9 个常规宫格（每宫 9 格），81~89 是终极宫格。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SuperWellChess = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EMPTY = 0;
  const RED = 1;
  const BLUE = 2;
  const DRAW = 0;
  const ANY_BLOCK = -1;

  const REGULAR_BLOCKS = 9;
  const ULTIMATE_BLOCK = 9;
  const BLOCKS = 10;
  const CELLS_PER_BLOCK = 9;
  const REGULAR_CELLS = REGULAR_BLOCKS * CELLS_PER_BLOCK;
  const CELLS = BLOCKS * CELLS_PER_BLOCK;

  // 终极宫格的分数乘以 2：每条连线 2 分，终极宫格成为优势宫格时再奖励 2 分
  const ULTIMATE_POINTS = 2;

  // 每个宫格只算 3 条横线、3 条竖线，不含对角线
  const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
  ];

  function createGame() {
    return { board: new Array(CELLS).fill(EMPTY), lastPos: -1 };
  }

  /** 返回 base 宫格第 lineIndex 条线的归属方；未成线返回 EMPTY */
  function lineOwner(board, base, lineIndex) {
    const line = LINES[lineIndex];
    const first = board[base + line[0]];
    if (first === EMPTY) return EMPTY;
    return board[base + line[1]] === first && board[base + line[2]] === first ? first : EMPTY;
  }

  function countLines(board, block, side) {
    const base = block * CELLS_PER_BLOCK;
    let count = 0;
    for (let i = 0; i < LINES.length; i++) {
      if (lineOwner(board, base, i) === side) count++;
    }
    return count;
  }

  function isBlockFull(board, block) {
    const base = block * CELLS_PER_BLOCK;
    for (let i = 0; i < CELLS_PER_BLOCK; i++) {
      if (board[base + i] === EMPTY) return false;
    }
    return true;
  }

  /**
   * 宫格内是否每条线上都有 side 的子。
   * 一旦如此，对方即使把剩余空格全部填上也不可能再在该宫格成线。
   */
  function sideTouchesEveryLine(board, block, side) {
    const base = block * CELLS_PER_BLOCK;
    return LINES.every((line) => line.some((i) => board[base + i] === side));
  }

  /**
   * 优势宫格归属：一方已成线，且对方已不可能在该宫格成线。
   * “不可能”有两种情况：宫格已下满，或每条线上都已有己方的子。
   * 因此不必等宫格下满，优势一旦确定就生效。
   * 终极宫格同样适用：不生成新子，只计入得分。
   */
  function advantageOwner(board, block) {
    const redLines = countLines(board, block, RED);
    const blueLines = countLines(board, block, BLUE);
    if (redLines > 0 && blueLines === 0 && sideTouchesEveryLine(board, block, RED)) return RED;
    if (blueLines > 0 && redLines === 0 && sideTouchesEveryLine(board, block, BLUE)) return BLUE;
    return EMPTY;
  }

  /** 连线得分：常规宫格每条 1 分，终极宫格每条 ULTIMATE_POINTS 分 */
  function score(board, side) {
    let total = 0;
    for (let block = 0; block < REGULAR_BLOCKS; block++) {
      total += countLines(board, block, side);
    }
    return total + countLines(board, ULTIMATE_BLOCK, side) * ULTIMATE_POINTS;
  }

  /**
   * 由当前局面推导全部信息：
   *   placed      实际落子数（含终局阶段落在终极宫格的子，不含推导出的优势子）
   *   effective   实际落满子的棋盘（含优势宫格生成的终极子）
   *   advantages  每个宫格的优势方
   *   allowed     当前允许落子的宫格，ANY_BLOCK 表示任意常规宫格
   *   legal       全部合法落子位置
   */
  function analyze(state) {
    const board = state.board;
    const effective = board.slice();
    const advantages = new Array(BLOCKS).fill(EMPTY);

    let placed = 0;
    let regularPlaced = 0;
    for (let pos = 0; pos < CELLS; pos++) {
      if (board[pos] === EMPTY) continue;
      placed++;
      if (pos < REGULAR_CELLS) regularPlaced++;
    }

    for (let block = 0; block < REGULAR_BLOCKS; block++) {
      const owner = advantageOwner(board, block);
      advantages[block] = owner;
      if (owner !== EMPTY) effective[REGULAR_CELLS + block] = owner;
    }
    advantages[ULTIMATE_BLOCK] = advantageOwner(effective, ULTIMATE_BLOCK);

    let occupied = 0;
    for (let pos = 0; pos < CELLS; pos++) {
      if (effective[pos] !== EMPTY) occupied++;
    }

    const finalPhase = regularPlaced >= REGULAR_CELLS;
    const gameOver = occupied >= CELLS;
    const turn = placed % 2 === 0 ? RED : BLUE;

    let allowed;
    if (finalPhase) {
      allowed = ULTIMATE_BLOCK;
    } else if (state.lastPos < 0) {
      allowed = ANY_BLOCK;
    } else {
      const target = state.lastPos % CELLS_PER_BLOCK;
      allowed = isBlockFull(board, target) ? ANY_BLOCK : target;
    }

    const legal = [];
    if (!gameOver) {
      if (finalPhase) {
        for (let i = 0; i < CELLS_PER_BLOCK; i++) {
          const pos = REGULAR_CELLS + i;
          if (board[pos] === EMPTY && advantages[i] === EMPTY) legal.push(pos);
        }
      } else if (allowed === ANY_BLOCK) {
        for (let pos = 0; pos < REGULAR_CELLS; pos++) {
          if (board[pos] === EMPTY) legal.push(pos);
        }
      } else {
        for (let i = 0; i < CELLS_PER_BLOCK; i++) {
          const pos = allowed * CELLS_PER_BLOCK + i;
          if (board[pos] === EMPTY) legal.push(pos);
        }
      }
    }

    const ultimateOwner = advantages[ULTIMATE_BLOCK];
    const redScore = score(effective, RED) + (ultimateOwner === RED ? ULTIMATE_POINTS : 0);
    const blueScore = score(effective, BLUE) + (ultimateOwner === BLUE ? ULTIMATE_POINTS : 0);
    const winner = !gameOver ? null
      : redScore > blueScore ? RED
        : blueScore > redScore ? BLUE
          : DRAW;

    return {
      effective,
      advantages,
      allowed,
      legal,
      placed,
      occupied,
      finalPhase,
      gameOver,
      turn,
      redScore,
      blueScore,
      winner,
    };
  }

  function legalMoves(state) {
    return analyze(state).legal;
  }

  function isLegalMove(state, pos) {
    return legalMoves(state).includes(pos);
  }

  /** 执子方在 pos 落一子之后的局面，不改变 state */
  function applied(state, pos, side) {
    const next = { board: state.board.slice(), lastPos: pos };
    next.board[pos] = side;
    return next;
  }

  /**
   * 一手落子带来的内容（比较落子前后的局面）：
   *   lines          新成的线（含新生成的终极子在终极宫格连成的线）
   *   ultimateBlock  因此成为优势宫格并生成终极子的常规宫格；没有则为 -1
   *   ultimateOwner  终极宫格因此确定的优势方；没有则为 EMPTY
   */
  function effectBetween(before, after) {
    const lines = [];
    for (let block = 0; block < BLOCKS; block++) {
      const base = block * CELLS_PER_BLOCK;
      for (let index = 0; index < LINES.length; index++) {
        if (lineOwner(before.effective, base, index) === EMPTY && lineOwner(after.effective, base, index) !== EMPTY) {
          lines.push({ block, index });
        }
      }
    }

    let ultimateBlock = -1;
    for (let block = 0; block < REGULAR_BLOCKS; block++) {
      if (before.advantages[block] === EMPTY && after.advantages[block] !== EMPTY) ultimateBlock = block;
    }

    const ultimateOwner = before.advantages[ULTIMATE_BLOCK] === EMPTY
      ? after.advantages[ULTIMATE_BLOCK]
      : EMPTY;

    return { lines, ultimateBlock, ultimateOwner };
  }

  /**
   * 狭义连锁反应：下在 pos 之后一连串的强制落子（每一手都只剩一个合法位置），
   * 到不再强制或对局结束时为止。不改变局面，返回这一串落子，第一项是 pos 本身：
   *   [{ pos, side, lines, ultimateBlock, ultimateOwner }, ...]
   * 每一项的 lines 等是前面几手都已下完时，这一手新增的内容。
   * pos 不合法时返回空数组；之后没有强制落子时只有第一项。
   */
  function chain(state, pos) {
    let before = analyze(state);
    if (!before.legal.includes(pos)) return [];

    const moves = [];
    let current = state;
    let at = pos;
    for (;;) {
      const next = applied(current, at, before.turn);
      const after = analyze(next);
      const effect = effectBetween(before, after);
      moves.push({
        pos: at,
        side: before.turn,
        lines: effect.lines,
        ultimateBlock: effect.ultimateBlock,
        ultimateOwner: effect.ultimateOwner,
      });
      current = next;
      before = after;
      if (after.gameOver || after.legal.length !== 1) break;
      at = after.legal[0];
    }
    return moves;
  }

  /** 在 pos 落一子；不合法则返回 false 且局面不变 */
  function place(state, pos) {
    const info = analyze(state);
    if (!info.legal.includes(pos)) return false;
    state.board[pos] = info.turn;
    state.lastPos = pos;
    return true;
  }

  return {
    EMPTY,
    RED,
    BLUE,
    DRAW,
    ANY_BLOCK,
    REGULAR_BLOCKS,
    ULTIMATE_BLOCK,
    BLOCKS,
    CELLS_PER_BLOCK,
    REGULAR_CELLS,
    CELLS,
    ULTIMATE_POINTS,
    LINES,
    createGame,
    lineOwner,
    countLines,
    isBlockFull,
    sideTouchesEveryLine,
    advantageOwner,
    analyze,
    legalMoves,
    isLegalMove,
    chain,
    place,
  };
});
