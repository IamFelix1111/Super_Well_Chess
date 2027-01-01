/*
 * 狭义连锁反应。它是界面的行为，不属于规则。
 * 浏览器中挂到 window.SuperWellChain，Node 中通过 module.exports 使用。
 *
 * 规则（game.js）只回答“现在哪些位置可以落子”。只剩一个合法位置时，界面替玩家把这一手
 * 自动下掉；它下完若又只剩一个合法位置，就接着下。这一连串的强制落子就是狭义连锁反应，
 * 悬停预览、闪烁与自动落子、点击跳过都建立在 chain() 之上；after() 给出这一串落完之后的局面，悬停预览据此显示
 * 接下来的绿框和执子方。
 * plays() 和 lastPlay() 反过来从一局的着法里分出每一步（一次自己选的着，连同它引起的连锁反应），回顾棋局按它翻；
 * streak() 取出结尾连着由同一方选的几步，界面上标出的就是这几步。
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
   * 下在 pos、连锁反应落完之后的局面（Game.analyze 的结果）：轮到谁、允许落子的宫格、对局是否结束。
   * 悬停预览据此显示接下来的绿框和执子方。pos 不合法时返回 null。
   */
  function after(state, pos) {
    const moves = chain(state, pos);
    if (!moves.length) return null;
    let current = state;
    for (const move of moves) current = Game.applied(current, move.pos, move.side);
    return Game.analyze(current);
  }

  /**
   * 一局分成的每一步：一步是一次自己选的着（不是自动落下的强制落子），连同它引起的连锁反应。
   * moves 是这一局到此刻为止每一手的位置，按先后排（自动落下的强制落子也在内）。
   * 返回 [{ move, chain }]，按先后排：move 是那一手的位置；chain 是它落下的格子，即那一手本身和它之后一连串的强制落子。
   * 落子之前只剩一个合法位置的就是强制落子，所以只凭这一串位置就分得出来。
   * 回顾棋局一步翻一段；还没有落过子时是空的。连着两步是不是同一方选的，看两步之间隔了几个强制落子：
   * 隔了奇数个，连锁完了又轮到这一方；一个也没有或隔了偶数个，就换成另一方。
   */
  function plays(moves) {
    return steps(moves).map((step) => ({ move: step.move, chain: step.chain }));
  }

  /**
   * plays() 的每一步，另记着这一步是谁选的（side）、选在 moves 的第几手（index）。
   */
  function steps(moves) {
    const state = Game.createGame();
    const list = [];
    for (let index = 0; index < moves.length; index++) {
      const pos = moves[index];
      const info = Game.analyze(state);
      if (!info.legal.includes(pos)) break;
      const forced = info.legal.length === 1;
      Game.place(state, pos);
      if (list.length && forced) list[list.length - 1].chain.push(pos);
      else list.push({ move: pos, chain: [pos], side: info.turn, index });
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

  /**
   * 结尾连着由同一方选的几步：一方下完一步，连锁反应过后又轮到它，它接着下的每一步都在里面，
   * 一直往前到换成另一方选的着为止（那一步不在内）。所以最后一步一定在，前面只有与它同一方的。
   * 返回 plays(moves) 结尾的一段，按先后排。
   * moves 的第 from 手之前选的着不算：那是摆好的局面，要等玩家在那里动过手才标。
   * 还没有可标的时是空的。
   */
  function streak(moves, from = 0) {
    const list = steps(moves).filter((step) => step.index >= from);
    const run = [];
    for (let k = list.length - 1; k >= 0; k--) {
      if (k < list.length - 1 && list[k].side !== list[k + 1].side) break;
      run.unshift({ move: list[k].move, chain: list[k].chain.slice() });
    }
    return run;
  }

  /**
   * 悔棋撤到哪一手：双人对弈是最近一手自己选的着（连同它引起的连锁反应，以及之后的一切）；
   * 人机对弈（computerSide 不是 EMPTY）是玩家最近一手自己选的着，连同它的连锁反应和之后电脑下的那一步（及它的连锁反应）。
   * 返回 { at, side }：at 是要保留的着法数（moves.slice(0, at) 就是悔棋之后的着法），side 是撤掉的那一手自己选的着的一方；
   * 没有可撤的（还没落子，或人机对弈里自己还没下过）返回 null。
   * moves 的第 from 手之前选的着不算（那是摆好的局面）；悔棋在引导里没有，但口径与 streak 一致。
   */
  function undoAt(moves, computerSide = Game.EMPTY, from = 0) {
    const list = steps(moves).filter((step) => step.index >= from);
    if (!list.length) return null;
    if (computerSide === Game.EMPTY) {
      const last = list[list.length - 1];
      return { at: last.index, side: last.side };
    }
    for (let k = list.length - 1; k >= 0; k--) {
      if (list[k].side !== computerSide) return { at: list[k].index, side: list[k].side };
    }
    return null;
  }

  return { chain, after, plays, steps, lastPlay, streak, undoAt };
});
