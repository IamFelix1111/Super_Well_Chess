/*
 * 狭义连锁反应。它是界面的行为，不属于规则。
 * 浏览器中挂到 window.SuperWellChain，Node 中通过 module.exports 使用。
 *
 * 规则（game.js）只回答“现在哪些位置可以落子”。只剩一个合法位置时，界面替玩家把这一手
 * 自动下掉；它下完若又只剩一个合法位置，就接着下。这一连串的强制落子就是狭义连锁反应，
 * 悬停预览、闪烁与自动落子、点击跳过都建立在 chain() 之上。
 * plays() 和 lastPlay() 反过来从一局的着法里分出每一步（一次自己选的着，连同它引起的连锁反应）：
 * 界面上最近这一手的标记、回顾棋局都按它算。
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

  /**
   * 一局分成的每一步：一步是一次自己选的着（不是自动落下的强制落子），连同它引起的连锁反应。
   * moves 是这一局到此刻为止每一手的位置，按先后排（自动落下的强制落子也在内）。
   * 返回 [{ move, chain }]，按先后排：move 是那一手的位置；chain 是它落下的格子，即那一手本身和它之后一连串的强制落子。
   * 落子之前只剩一个合法位置的就是强制落子，所以只凭这一串位置就分得出来。
   * 回顾棋局一步翻一段；还没有落过子时是空的。
   */
  function plays(moves) {
    const state = Game.createGame();
    const list = [];
    for (const pos of moves) {
      if (!Game.isLegalMove(state, pos)) break;
      const forced = Game.analyze(state).legal.length === 1;
      Game.place(state, pos);
      if (list.length && forced) list[list.length - 1].chain.push(pos);
      else list.push({ move: pos, chain: [pos] });
    }
    return list;
  }

  /**
   * 最近一手自己选的着落在哪，以及它引起的连锁反应落在了哪几格：plays 的最后一步。
   * 返回 { move, chain }：move 是那一手的位置；chain 是要高亮的格子，即那一手本身和它之后一连串的强制落子。
   * 还没有落过子时返回 null。
   */
  function lastPlay(moves) {
    const list = plays(moves);
    return list.length ? list[list.length - 1] : null;
  }

  return { chain, plays, lastPlay };
});
