/*
 * 人机对弈：电脑怎么选下一手（纯逻辑，不依赖界面）。
 * 浏览器中挂到 window.SuperWellAI，Node 中通过 module.exports 使用。
 *
 * 规则（game.js）只回答“现在哪些位置可以落子”。这里在规则之上往前推演：
 * 每个可选的位置各试一遍，之后双方都挑对自己最有利的下法，被强制的落子（只剩一个合法位置）顺着下、不占深度；
 * 推到头时按那时的局面估价；常规空格所剩不多时改成把之后的每一手都算到底，取双方都不失误时的结果。
 * 终局阶段（在终极宫格里落子）也一样选，而且那时总能算到底。
 *
 * 棋力分三档（LEVELS）。校准时用“残局出错率”量过：随机走到常规空格只剩若干个的局面，先算出双方都不失误时的结果，
 * 再看电脑选的那一手有没有保住它。只往前推演的电脑，不管看 4 步还是 8 步、想 0.4 秒还是 1 秒，空格较多的残局里都是十手错一两手；
 * 算到底的在那一段不出错。（让各档互下就不行：胜负主要看开局和先后手，量不出这些差别。）所以三档主要差在这里：
 * 入门档看得浅、从不算到底，还会在估价相近的几手里随机挑；普通档看得远一些，常规空格只剩 6 个以内时算到底；
 * 较强档在半秒内能算多深算多深，常规空格只剩 18 个以内时算到底，最后二十来手不会走错。
 * 计算在界面的线程里同步进行，所以每一手都有时间上限：时间到了，就用已经算完的那一层的结果。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game.js'));
  } else {
    root.SuperWellAI = factory(root.SuperWellChess);
  }
})(typeof self !== 'undefined' ? self : this, function (Game) {
  'use strict';

  const { EMPTY, RED, BLUE, REGULAR_BLOCKS, REGULAR_CELLS, LINES } = Game;

  const LEVELS = Object.freeze({
    // 入门：只看自己和对方各一手，估价相差不超过 0.5 分的几个选择里随机挑一个；残局和终局阶段也不算到底
    easy: Object.freeze({ depth: 2, time: 0, slack: 0.5, exact: 0, inner: -1 }),
    // 普通：往前看 4 步，估价只差不到 0.2 分的几手里随机挑；常规空格只剩 6 个以内时算到底
    normal: Object.freeze({ depth: 4, time: 0, slack: 0.2, exact: 6, inner: 4 }),
    // 较强：在半秒内能算多深算多深，总挑估价最高的那一手；常规空格只剩 18 个以内时算到底（时间不够算到底时就往前推演）
    hard: Object.freeze({ depth: 8, time: 400, slack: 0, exact: 18, inner: 12 }),
  });
  const DEFAULT_LEVEL = 'normal';

  // 估价的权重，单位是分。常规宫格里一条线上已有两个自己的子、第三格还空着，很可能成线（值 1 分）
  const OPEN_ONE = 0.08;
  const OPEN_TWO = 0.3;
  // 终极宫格里的一条线值 2 分；常规阶段里那里的空位归属还没定，所以打折更多
  const ULTIMATE_ONE = 0.12;
  const ULTIMATE_TWO = 0.5;
  // 算到底得出的胜负比任何估价都大
  const WIN = 1000;
  // 每搜索这么多局面看一次表
  const CLOCK_EVERY = 256;
  // 时间用完时抛出的记号
  const ABORT = {};

  /** 棋盘上还空着几格 */
  function emptyCells(board, from, to) {
    let count = 0;
    for (let pos = from; pos < to; pos++) if (board[pos] === EMPTY) count += 1;
    return count;
  }

  /** 这些宫格里还没有成、但对方没有子的线上，每一方有几个自己的子：返回 [红方一个子的线, 红方两个子的线, 蓝方…, 蓝方…] */
  function openLines(board, from, to) {
    const count = [0, 0, 0, 0];
    for (let base = from; base < to; base += Game.CELLS_PER_BLOCK) {
      for (const line of LINES) {
        let red = 0;
        let blue = 0;
        for (const cell of line) {
          const owner = board[base + cell];
          if (owner === RED) red += 1;
          else if (owner === BLUE) blue += 1;
        }
        if (red && !blue) count[red - 1] += 1;
        else if (blue && !red) count[1 + blue] += 1;
      }
    }
    return count;
  }

  /**
   * 局面的估价（红方 - 蓝方，单位是分）：已经得的分，加上还可能成的线。
   * 终极宫格按 effective 看：优势宫格在那里生成的子也算。
   */
  function evaluate(board, info) {
    const regular = openLines(board, 0, REGULAR_BLOCKS * Game.CELLS_PER_BLOCK);
    const ultimate = openLines(info.effective, REGULAR_CELLS, Game.CELLS);
    return info.redScore - info.blueScore
      + OPEN_ONE * (regular[0] - regular[2]) + OPEN_TWO * (regular[1] - regular[3])
      + ULTIMATE_ONE * (ultimate[0] - ultimate[2]) + ULTIMATE_TWO * (ultimate[1] - ultimate[3]);
  }

  /** 常规宫格里已经成的线，红方比蓝方多几条（终局阶段它不再变） */
  function regularScore(board) {
    let score = 0;
    for (let block = 0; block < REGULAR_BLOCKS; block++) {
      score += Game.countLines(board, block, RED) - Game.countLines(board, block, BLUE);
    }
    return score;
  }

  /**
   * 算到底的一问：从这里起双方都不失误时，side 赢不赢得下来。
   * 轮到 side：有一手下去能赢就够了；轮到对方：对方只要有一手下去 side 就赢不了，也就够了（两边都不必把每种下法都试完）。
   * 问过的局面记在 ctx.memo 里：常规阶段由棋盘和被限制的宫格决定；
   * 终局阶段常规宫格已经下满，由终极宫格的 9 格、轮到谁和常规宫格的得分差决定。
   */
  function canWin(ctx, board, lastPos, side, empties) {
    const info = Game.analyze({ board, lastPos });
    if (info.gameOver) return side === RED ? info.redScore > info.blueScore : info.blueScore > info.redScore;
    tick(ctx);
    const key = empties > 0
      ? `W|${side}|${info.allowed}|${board.join('')}`
      : `V|${side}|${info.turn}|${regularScore(board)}|${info.effective.slice(REGULAR_CELLS).join('')}`;
    const cached = ctx.memo.get(key);
    if (cached !== undefined) return cached;
    const own = info.turn === side;
    let answer = !own;
    // 先试能马上成线的手（得分的下法最可能是赢的那一手，也可能是对方挡住 side 的那一手），一步成两条线的最优先
    const lines = info.finalPhase ? info.effective : board;
    for (let need = 2; need >= 0 && answer !== own; need--) {
      for (const pos of info.legal) {
        if (linesClosed(lines, pos, info.turn) !== need) continue;
        ctx.board[pos] = info.turn;
        const value = canWin(ctx, ctx.board, pos, side, pos < REGULAR_CELLS ? empties - 1 : empties);
        ctx.board[pos] = EMPTY;
        // 轮到 side：找到一手能赢的就停；轮到对方：找到一手 side 赢不了的就停
        if (value === own) {
          answer = value;
          break;
        }
      }
    }
    ctx.memo.set(key, answer);
    return answer;
  }

  /** 在 pos（空格）落一子会马上成几条线（0、1 或 2）：所在的一行、一列里另外两格都是 side 的子就成线 */
  function linesClosed(board, pos, side) {
    const cell = pos % Game.CELLS_PER_BLOCK;
    const row = pos - (cell % 3);
    const column = pos - 3 * Math.floor(cell / 3);
    let count = 0;
    let own = 0;
    for (let offset = 0; offset < 3; offset++) if (board[row + offset] === side) own += 1;
    if (own === 2) count += 1;
    own = 0;
    for (let offset = 0; offset < 9; offset += 3) if (board[column + offset] === side) own += 1;
    if (own === 2) count += 1;
    return count;
  }

  /**
   * 算到底：之后双方都不失误时，终局“红方得分 - 蓝方得分”的符号（先问红方赢不赢得下来，再问蓝方）。
   */
  function solveExact(ctx, board, lastPos, empties) {
    if (canWin(ctx, board, lastPos, RED, empties)) return 1;
    return canWin(ctx, board, lastPos, BLUE, empties) ? -1 : 0;
  }

  /** 数一个局面：时间用完了就抛出记号，由最外层接住（ctx.safe 为真时不抛：这一层必须算完） */
  function tick(ctx) {
    ctx.nodes += 1;
    if (!ctx.safe && ctx.limit > 0 && ctx.nodes % CLOCK_EVERY === 0 && ctx.now() - ctx.start > ctx.limit) throw ABORT;
  }

  /**
   * 从这个局面往下算 depth 步（被强制的落子不占步数），返回轮到的一方在双方都不失误时能得到的估价。
   * alpha、beta 是已经知道的上下界：明显更好的不用再算（剪枝）。
   */
  function search(ctx, board, lastPos, turn, depth, empties, alpha, beta) {
    const info = Game.analyze({ board, lastPos });
    if (info.gameOver) return (turn === RED ? 1 : -1) * Math.sign(info.redScore - info.blueScore) * WIN;
    // 常规空格只剩几个：从这里起算到底（终局阶段常规空格为 0，所以总在这里算到底）
    if (empties <= ctx.inner) return (turn === RED ? 1 : -1) * solveExact(ctx, board, lastPos, empties) * WIN;
    // 推到头了：按估价。还剩强制落子时先顺着下完再估（那一手没有选择的余地）
    if (depth <= 0 && info.legal.length !== 1) return (turn === RED ? 1 : -1) * evaluate(board, info);
    tick(ctx);
    const next = depth - (info.legal.length === 1 ? 0 : 1);
    let best = -Infinity;
    for (const pos of info.legal) {
      board[pos] = turn;
      const value = -search(ctx, board, pos, turn === RED ? BLUE : RED, next, pos < REGULAR_CELLS ? empties - 1 : empties, -beta, -alpha);
      board[pos] = EMPTY;
      if (value > best) best = value;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function shuffle(items, random) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
  }

  /** 各个选择的价值里取最好的；slack 大于 0 时，与最好的相差不超过 slack 的也有机会被选中 */
  function pick(values, slack, random) {
    let best = -Infinity;
    for (const value of values.values()) if (value > best) best = value;
    const choices = [];
    for (const [pos, value] of values) if (value >= best - slack) choices.push(pos);
    return choices[Math.floor(random() * choices.length)];
  }

  /**
   * 电脑的下一手：一个合法的位置；对局已经结束或没有合法位置时返回 -1。
   * options.level 是 LEVELS 里的一个档位（不认识时用 DEFAULT_LEVEL），测试里也可以给一个同样形状的设置对象；
   * options.random 与 options.now 分别是随机数来源和时钟（毫秒），测试里可以换成确定的；
   * options.report 是个对象时，这一手算了多深等统计会记进去。不改变 state。
   */
  function choose(state, options) {
    const setting = options || {};
    // level 是档位的名字；测试里也可以直接给一个同样形状的设置对象
    const config = setting.level && typeof setting.level === 'object' ? setting.level : LEVELS[setting.level] || LEVELS[DEFAULT_LEVEL];
    const random = typeof setting.random === 'function' ? setting.random : Math.random;
    const now = typeof setting.now === 'function' ? setting.now : Date.now;
    const info = Game.analyze(state);
    if (info.gameOver) return -1;
    const legal = info.legal.slice();
    // 只有一个合法位置时没什么可选的（界面会闪烁后自动落子）
    if (legal.length === 1) return legal[0];

    // 几个选择一样好时选哪个是随机的：先把顺序打乱，之后并列的取排在最前面的
    shuffle(legal, random);
    const ctx = { board: state.board.slice(), now, start: now(), limit: config.time, nodes: 0, memo: new Map(), inner: config.inner, safe: false };
    const turn = info.turn;
    const other = turn === RED ? BLUE : RED;
    const empties = emptyCells(ctx.board, 0, REGULAR_CELLS);
    // 会随机挑的档位（slack 大于 0）要把每个选择的价值都比一比，所以根节点上每个选择都用全窗口算；其余档位用剪枝
    const whole = config.slack > 0;
    let picked = legal[0];
    let done = false;

    if (config.exact && empties <= config.exact) {
      // 残局：每个选择都算到底，取不失误时结果最好的（算出来的是红方视角，蓝方要取最小的）。
      // 有时间上限时，算到底最多用其中的一多半：万一算不完，还得给往前推演留着时间
      const sign = turn === RED ? 1 : -1;
      const values = new Map();
      ctx.limit = config.time * 0.6;
      try {
        for (const pos of legal) {
          ctx.board[pos] = turn;
          values.set(pos, sign * solveExact(ctx, ctx.board, pos, pos < REGULAR_CELLS ? empties - 1 : empties) * WIN);
          ctx.board[pos] = EMPTY;
        }
        picked = pick(values, 0, random);
        done = true;
      } catch (error) {
        if (error !== ABORT) throw error;
        // 算到底的时间用完了：退回去往前推演，用剩下的时间。算到一半被打断，棋盘上可能还留着子，重新复制一份
        ctx.board = state.board.slice();
        ctx.start = now();
        ctx.limit = config.time * 0.4;
      }
    }

    // 一层一层加深：时间用完时，picked 还是上一个算完的层次的结果
    let reached = 0;
    for (let depth = 1; !done && depth <= config.depth; depth++) {
      // 第一层一定要算完：哪怕时间已经用完，也不能随手走一个
      ctx.safe = depth === 1;
      const values = new Map();
      let alpha = -Infinity;
      try {
        for (const pos of legal) {
          ctx.board[pos] = turn;
          // 本方的这一手占一步；depth 是 1 时对方那一层直接按估价
          const value = -search(ctx, ctx.board, pos, other, depth - 1, pos < REGULAR_CELLS ? empties - 1 : empties, -Infinity, whole ? Infinity : -alpha);
          ctx.board[pos] = EMPTY;
          values.set(pos, value);
          if (value > alpha) alpha = value;
        }
      } catch (error) {
        if (error !== ABORT) throw error;
        break;
      }
      reached = depth;
      picked = pick(values, config.slack, random);
      // 已经找到必胜的下法，不必再加深
      if (alpha >= WIN) break;
    }
    // options.report 是个对象时，把这一手算了多深、搜了多少局面、是不是算到底的记进去（测试和校准用）
    if (setting.report) Object.assign(setting.report, { depth: reached, nodes: ctx.nodes, exact: done });
    return picked;
  }

  return { LEVELS, DEFAULT_LEVEL, evaluate, choose };
});
