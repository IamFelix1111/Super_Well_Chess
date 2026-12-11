/*
 * 狭义连锁反应。它是界面的行为，不属于规则。
 * 浏览器中挂到 window.SuperWellChain，Node 中通过 module.exports 使用。
 *
 * 规则（game.js）只回答“现在哪些位置可以落子”。只剩一个合法位置时，界面替玩家把这一手
 * 自动下掉；它下完若又只剩一个合法位置，就接着下。这一连串的强制落子就是狭义连锁反应，
 * 悬停预览、闪烁与自动落子、点击跳过都建立在 chain() 之上。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game.js'));
  } else {
    root.SuperWellChain = factory(root.SuperWellChess);
  }
})(typeof self !== 'undefined' ? self : this, function (Game) {
  'use strict';

  const { EMPTY, ULTIMATE_BLOCK, BLOCKS, REGULAR_BLOCKS, CELLS_PER_BLOCK, LINES } = Game;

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
        if (Game.lineOwner(before.effective, base, index) === EMPTY && Game.lineOwner(after.effective, base, index) !== EMPTY) {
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
    let before = Game.analyze(state);
    if (!before.legal.includes(pos)) return [];

    const moves = [];
    let current = state;
    let at = pos;
    for (;;) {
      const next = Game.applied(current, at, before.turn);
      const after = Game.analyze(next);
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

  return { chain };
});
