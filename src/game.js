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
   * 优势宫格归属：宫格已满，且只有一方在其中成线。
   * 终极宫格同样适用：填满后判定，但不生成新子，只计入得分。
   */
  function advantageOwner(board, block) {
    if (!isBlockFull(board, block)) return EMPTY;
    const redLines = countLines(board, block, RED);
    const blueLines = countLines(board, block, BLUE);
    if (redLines > 0 && blueLines === 0) return RED;
    if (blueLines > 0 && redLines === 0) return BLUE;
    return EMPTY;
  }

  function score(board, side) {
    let total = 0;
    for (let block = 0; block < BLOCKS; block++) {
      total += countLines(board, block, side);
    }
    return total;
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

    const redScore = score(effective, RED) + (advantages[ULTIMATE_BLOCK] === RED ? 1 : 0);
    const blueScore = score(effective, BLUE) + (advantages[ULTIMATE_BLOCK] === BLUE ? 1 : 0);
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
    LINES,
    createGame,
    lineOwner,
    countLines,
    isBlockFull,
    advantageOwner,
    analyze,
    legalMoves,
    isLegalMove,
    place,
  };
});
