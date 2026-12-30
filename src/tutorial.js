/*
 * 规则引导（纯逻辑，不碰页面）。
 * 浏览器中挂到 window.SuperWellTutorial，Node 中通过 module.exports 使用。
 *
 * 引导带着玩家在真实的棋盘上把一局下完，边下边讲遇到的情况；这一局没遇到的，最后用摆好的局面补上。
 * 这里只有引导本身的逻辑：情况一览、摆好的局面、引导的进度，以及一组读写进度对象的函数。
 * 什么时候调用它们、怎样显示，在 app.js 里。
 *
 * 引导只通过 game.js 导出的接口和 Chain.chain 读规则，不改变规则。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game.js'), require('./chain.js'));
  } else {
    root.SuperWellTutorial = factory(root.SuperWellChess, root.SuperWellChain);
  }
})(typeof self !== 'undefined' ? self : this, function (Game, Chain) {
  'use strict';

  const { EMPTY, RED, BLUE, DRAW, ANY_BLOCK, ULTIMATE_BLOCK, BLOCKS, REGULAR_BLOCKS, CELLS_PER_BLOCK, REGULAR_CELLS, CELLS } = Game;

  /**
   * 情况一览。每种情况有一张卡片，文字在 i18n.js 里（tu-name-<编号>、tu-topic-<编号>、tu-act-<编号>）。
   *   version  文字的版本：讲的规则实质上变了就加 1，看过引导的人下次打开只补讲这一种
   *   docs     它讲的文档章节：rules 是规则文档，interface 是界面文档
   *   act      补充时玩家怎么动手：any 点任意合法的一格，prompt 只能点提示的那一格，show 只看不动手
   */
  const TOPICS = [
    { id: 'first', version: 1, docs: { rules: ['二.1'] }, act: 'any' },
    { id: 'target', version: 1, docs: { rules: ['二.2', '二.4'] }, act: 'any' },
    { id: 'free', version: 1, docs: { rules: ['二.3'] }, act: 'any' },
    { id: 'advantage', version: 1, docs: { rules: ['三.1', '三.2'] }, act: 'prompt' },
    { id: 'ultimate-advantage', version: 1, docs: { rules: ['三.3'] }, act: 'prompt' },
    { id: 'final-phase', version: 1, docs: { rules: ['四.1', '四.2'] }, act: 'any' },
    { id: 'scoring', version: 1, docs: { rules: ['四.3', '五.1', '五.2'] }, act: 'show' },
    { id: 'draw', version: 1, docs: { rules: ['五.3'] }, act: 'show' },
    { id: 'forced', version: 1, docs: { interface: ['三.1'] }, act: 'prompt' },
    { id: 'chain', version: 1, docs: { interface: ['三.2', '三.3', '三.4', '三.5'] }, act: 'prompt' },
    { id: 'preview', version: 1, docs: { interface: ['三.3'] }, act: 'show' },
  ];
  // 一局里可能遇不到、需要补的 8 种（面板上“已遇到 n / 8”数的就是它们）
  const COUNTED = ['free', 'advantage', 'ultimate-advantage', 'final-phase', 'scoring', 'draw', 'forced', 'chain'];
  // 总结之后可能要补的：上面 8 种，外加不计数的悬停预览
  const SUPPLEMENT = COUNTED.concat('preview');
  // 规则文档里不由引导单独讲的小节（编号是章，或“章.节”）及其原因。
  // test/tutorial-docs.test.js 据此检查：规则文档的每个小节要么有情况讲到了，要么列在这里
  const NOT_TAUGHT = {
    '一': '概述：两名玩家、棋盘、怎样算赢，看着欢迎页和棋盘就是这些',
    '六': '完整流程，是前面几条的复述',
    '七': '必然的结果是从规则推出来的事实，不是新的走法；其中规则直接看得出的那种（必然优势宫格）由“优势宫格与终极子”讲',
    '八': '讲的是规则在代码里的样子，不是规则本身',
  };
  // 一手同时带来几种情况时，按这个先后讲
  const ORDER = ['advantage', 'ultimate-advantage', 'forced', 'chain', 'free', 'final-phase'];
  // 面板上按钮的文字
  const LABELS = {
    start: 'tu-btn-start',
    resume: 'tu-btn-resume',
    exit: 'tu-btn-exit',
    explore: 'tu-btn-explore',
    fast: 'tu-btn-fast',
    continue: 'tu-btn-continue',
    unpause: 'tu-btn-continue',
    pause: 'tu-btn-pause',
    summary: 'tu-btn-summary',
    supplement: 'tu-btn-supplement',
    finish: 'tu-btn-finish',
    new: 'tu-btn-new',
  };

  /**
   * 摆好的局面：一段合法的着法，用 Game.place 回放；下在 PROMPT 里的那一手会带来这种情况
   * （PROMPT 里没有的：任意合法的一手都行，或者只看不动手）。
   * 第一手、落点定宫格、悬停预览的局面是固定的，其余由 tools 里的 find-positions.js 搜索得到。
   */
  const SEARCHED = {
    free: [11, 20, 19, 15, 57, 28, 16, 64, 9, 1, 12, 33, 55, 13, 37, 17, 72, 8, 80, 73, 14, 50, 49, 38, 24, 59, 46, 10],
    forced: [53, 76, 41, 46, 15, 62, 79, 64, 14, 45, 5, 47, 23, 50, 51, 55, 17, 77, 48, 32, 52],
    chain: [11, 23, 53, 78, 55, 10, 15, 54, 1, 14, 51, 61, 67, 41, 46, 13, 40, 42, 62, 80, 72, 6, 56, 19, 12, 31, 37, 17, 77, 49, 36, 8, 74, 20, 26, 75, 28, 9, 0, 3, 35, 76, 44, 79],
    advantage: [55, 15, 61, 69, 58, 42, 54, 6],
    'ultimate-advantage': [31, 38, 20, 23, 53, 73, 10, 13, 40, 43, 69, 59, 47, 25, 68, 50, 46, 14, 45, 3, 34, 66, 35, 74, 21, 32, 51, 61, 64, 12, 27, 2, 26, 79, 70, 67, 42, 56, 19, 16, 63, 7, 71, 77, 48, 29, 18, 8, 80, 76, 41, 49, 37, 15, 60, 62, 78, 55, 11, 22, 39, 28, 17, 75],
    'final-phase': [70, 67, 40, 42, 60, 58, 44, 79, 66, 30, 35, 80, 73, 10, 12, 32, 50, 51, 61, 71, 75, 34, 68, 53, 76, 38, 20, 19, 16, 65, 23, 52, 64, 15, 54, 0, 1, 11, 24, 59, 48, 27, 6, 56, 25, 69, 62, 72, 5, 46, 13, 39, 29, 21, 28, 14, 49, 37, 17, 77, 45, 2, 18, 7, 63, 3, 31, 41, 47, 26, 78, 57, 33, 55, 9, 8, 74, 22, 36, 4, 43],
    scoring: [46, 9, 7, 67, 41, 45, 6, 62, 72, 5, 52, 70, 63, 3, 28, 13, 40, 36, 4, 38, 24, 59, 51, 61, 68, 48, 34, 71, 74, 19, 11, 21, 29, 18, 1, 15, 55, 16, 65, 20, 22, 39, 31, 37, 10, 17, 75, 32, 47, 25, 64, 14, 49, 43, 69, 60, 58, 44, 78, 56, 23, 50, 53, 73, 12, 33, 54, 8, 79, 66, 27, 0, 2, 26, 76, 42, 57, 30, 35, 80, 77],
    draw: [0, 1, 10, 16, 65, 19, 13, 40, 43, 70, 63, 5, 50, 49, 39, 31, 37, 14, 48, 28, 11, 25, 66, 30, 32, 46, 15, 60, 57, 35, 80, 79, 64, 17, 78, 58, 44, 73, 12, 33, 59, 53, 75, 27, 8, 72, 7, 67, 36, 4, 42, 55, 9, 6, 54, 3, 29, 20, 23, 47, 24, 61, 71, 74, 22, 38, 18, 2, 21, 34, 68, 51, 62, 76, 41, 52, 69, 56, 26, 77, 45],
  };
  const PROMPT = { forced: 68, chain: 71, advantage: 62, 'ultimate-advantage': 33 };

  const topicOf = (id) => TOPICS.find((topic) => topic.id === id);
  const part = (key, params = {}) => ({ key, params });
  const sideKey = (side) => (side === RED ? 'tu-side-red' : 'tu-side-blue');
  /** 几种情况的名称，留给 app.js 翻译后连成一行 */
  const named = (ids) => ids.map((id) => ({ key: `tu-name-${id}` }));

  /** 一串着法能不能回放：数组，每一项是格子编号 */
  function validMoves(moves) {
    return Array.isArray(moves) && moves.every((pos) => Number.isInteger(pos) && pos >= 0 && pos < CELLS);
  }

  /** 回放一串着法得到局面；有不合法的一手时返回 null */
  function replayMoves(moves) {
    if (!validMoves(moves)) return null;
    const state = Game.createGame();
    for (const pos of moves) if (!Game.place(state, pos)) return null;
    return state;
  }

  /** 存下来的一局：只有一串数字（每颗子落在哪里，按落子的先后）。不像一局的着法，或是空的，就当没有 */
  function cleanGame(value) {
    return Array.isArray(value) && value.length > 0 && validMoves(value) ? value.slice() : null;
  }

  /**
   * 存下来的引导进度，丢掉不认识的字段：{ seen, topics, explore }。
   * topics 里记每种情况讲过时的版本；0 表示玩家结束引导时跳过了它（总结时选了“完成”，没有补）。
   */
  function cleanTutorial(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const told = source.topics && typeof source.topics === 'object' && !Array.isArray(source.topics) ? source.topics : {};
    const topics = {};
    for (const [id, version] of Object.entries(told)) {
      if (topicOf(id) && Number.isInteger(version) && version >= 0) topics[id] = version;
    }
    return { seen: source.seen === true, topics, explore: cleanGame(source.explore) };
  }

  /**
   * 引导的进度（纯数据）。saved 是上次探索到一半时记下的那一局的着法，有就接着下：
   *   stage      welcome | basic | choice | explore | fast | result | summary | supplement | done
   *   resume     欢迎页上有没有可以接着下的一局
   *   step       基础阶段是第几手（0~2）
   *   met、told  这一局里出现过的情况、讲过的情况
   *   owner      上次看到的每个宫格的优势方，用来发现新出现的优势宫格
   *   queue      排着队的卡片，第一张正显示着：{ id, cells, blocks }
   *   explain    点错后的解释：{ key, params, cells, blocks }
   *   paused     快进暂停中
   *   note       补充阶段开头多显示的一句（规则说明有更新时）
   *   supplement 补充阶段：{ list, index, prompt, done, … }
   *              list 是要补的情况，index 是轮到哪一种，prompt 是只能点的那一格（没有就为 null）；
   *              done 表示玩家动过手了、正停下来等“继续”，marked 与 shown 是这时要指出的格子与宫格
   */
  function start(saved) {
    return {
      stage: 'welcome',
      resume: Boolean(saved && saved.length),
      step: 0,
      met: {},
      told: {},
      owner: new Array(BLOCKS).fill(EMPTY),
      queue: [],
      explain: null,
      paused: false,
      note: null,
      // 只补讲几种情况的一次（规则说明更新过）：结束时回到玩家原来那一局，不开新的一局
      brief: false,
      supplement: null,
    };
  }

  /** 只补讲这几种情况：看过引导的人遇到规则说明更新，或从链接进来 */
  function startSupplement(list, note = null) {
    const progress = start(null);
    progress.note = note;
    progress.brief = note !== null;
    beginSupplement(progress, list);
    return progress;
  }

  /** 记下遇到的情况，排进卡片队列；返回新排进去的卡片 */
  function enqueue(progress, found) {
    const added = [];
    for (const item of found) {
      if (progress.met[item.id]) continue;
      progress.met[item.id] = true;
      if (!progress.told[item.id]) {
        progress.queue.push(item);
        added.push(item);
      }
    }
    return added;
  }

  /**
   * 一手刚落下（玩家下的或自动落下的强制落子）时调用，info 是此时的局面。
   * 找出这一手带来的情况：新出现的优势宫格、接下来会自动落下的强制落子、
   * 现在可以任意落子、进入了终极阶段。
   * 返回新排进队列的卡片；队列里有卡片时 app.js 先讲卡片，暂不启动强制落子的闪烁。
   */
  function moved(progress, info, state) {
    // 这些阶段棋盘上的变化不讲：补充阶段用的是摆好的局面，其余几个阶段没有人落子
    if (['supplement', 'done', 'welcome', 'choice', 'summary'].includes(progress.stage)) return [];
    const found = [];
    const fresh = [];
    for (let block = 0; block < BLOCKS; block++) {
      if (progress.owner[block] === EMPTY && info.advantages[block] !== EMPTY) fresh.push(block);
    }
    progress.owner = info.advantages.slice();
    const regular = fresh.filter((block) => block !== ULTIMATE_BLOCK);
    if (regular.length) found.push({ id: 'advantage', cells: [], blocks: regular.concat(ULTIMATE_BLOCK) });
    if (fresh.includes(ULTIMATE_BLOCK)) found.push({ id: 'ultimate-advantage', cells: [], blocks: [ULTIMATE_BLOCK] });
    if (!info.gameOver) {
      if (info.legal.length === 1) {
        // 接下来自动落下的那一串：第一手就是强制落子，后面还有的话就是连锁反应
        const forced = Chain.chain(state, info.legal[0]).map((move) => move.pos);
        found.push({ id: 'forced', cells: forced, blocks: [] });
        if (forced.length >= 2) found.push({ id: 'chain', cells: forced, blocks: [] });
      }
      // 开局第一手哪里都能下，是因为还没有上一手，不算自由落子
      if (info.allowed === ANY_BLOCK && info.placed > 0) found.push({ id: 'free', cells: [], blocks: [] });
      if (info.finalPhase) found.push({ id: 'final-phase', cells: [], blocks: [ULTIMATE_BLOCK] });
    }
    const added = enqueue(progress, ORDER.map((id) => found.find((item) => item.id === id)).filter(Boolean));
    // 基础的三手下完、棋盘静下来：选接下来怎么下
    if (progress.stage === 'basic' && progress.step >= 3 && !progress.queue.length && info.legal.length !== 1) progress.stage = 'choice';
    return added;
  }

  /**
   * 棋盘静下来时调用（没有等待自动落子的那一手）：对局结束就进入结算。
   * 结算的文字就是结算阶段（result）显示的那一段，不另排卡片；还排着队的卡片先讲完才轮到它。
   * 平局跟着结算一起讲（那段文字里说了总分相同），不另出一张。
   */
  function settle(progress, info) {
    if (progress.stage === 'supplement') {
      supplementSettled(progress, info);
      return;
    }
    if (!info.gameOver || ['done', 'result', 'summary'].includes(progress.stage)) return;
    if (info.winner === DRAW) progress.met.draw = true;
    progress.stage = 'result';
  }

  /** 玩家点了一格：接受返回 { ok: true }，否则返回 { ok: false } 和要显示的解释 */
  function click(progress, info, state, pos) {
    progress.explain = null;
    const stage = progress.stage;
    if (progress.queue.length || ['welcome', 'choice', 'fast', 'result', 'summary', 'done'].includes(stage)) return { ok: false, wait: true };
    if (stage === 'supplement') {
      const current = progress.supplement;
      const topic = topicOf(current.list[current.index]);
      if (!topic || topic.act === 'show') return { ok: false, wait: true };
      if (!info.legal.includes(pos)) return { ok: false, ...explain(progress, info, state, pos) };
      if (topic.act === 'prompt' && pos !== current.prompt) return { ok: false, ...show(progress, { key: 'tu-wrong-cell', params: {}, cells: [current.prompt], blocks: [] }) };
      return { ok: true };
    }
    if (!info.legal.includes(pos)) return { ok: false, ...explain(progress, info, state, pos) };
    return { ok: true };
  }

  function show(progress, reason) {
    progress.explain = reason;
    return reason;
  }

  /** 这一步为什么不能下：按规则给出原因，并指出相关的格子与宫格 */
  function explain(progress, info, state, pos) {
    const none = { key: '', params: {}, cells: [], blocks: [] };
    if (pos < 0 || pos >= CELLS) return none;
    const occupied = info.effective[pos] !== EMPTY;
    if (info.finalPhase) {
      if (pos < REGULAR_CELLS) return show(progress, { key: 'tu-wrong-regular', params: {}, cells: [pos], blocks: [ULTIMATE_BLOCK] });
      if (occupied) return show(progress, { key: 'tu-wrong-ultimate', params: {}, cells: [pos], blocks: [ULTIMATE_BLOCK] });
    } else if (pos >= REGULAR_CELLS) {
      if (occupied) return show(progress, { key: 'tu-wrong-occupied', params: {}, cells: [pos], blocks: [] });
      return show(progress, { key: 'tu-wrong-ultimate-block', params: {}, cells: [pos], blocks: [] });
    }
    if (occupied) return show(progress, { key: 'tu-wrong-occupied', params: {}, cells: [pos], blocks: [] });
    if (info.allowed !== ANY_BLOCK && Math.floor(pos / CELLS_PER_BLOCK) !== info.allowed) {
      return show(progress, {
        key: 'tu-wrong-outside',
        params: {
          side: { key: sideKey(info.turn === RED ? BLUE : RED) },
          other: { key: sideKey(info.turn) },
          position: { key: `tu-pos-${state.lastPos % CELLS_PER_BLOCK}` },
        },
        cells: [state.lastPos],
        blocks: [info.allowed],
      });
    }
    return none;
  }

  /**
   * 基础阶段（第一手之后）要点的那一格：目标宫格里、与对手上一手在宫内同样位置的那一格，
   * 正好说明“宫内的位置对应棋盘上的宫格”。第一手下在正中时它恰好是上一手自己那一格，这时取目标宫格里的第一个空格。
   */
  function basicCell(info, state) {
    const spot = state.lastPos % CELLS_PER_BLOCK;
    const same = spot * CELLS_PER_BLOCK + spot;
    return info.legal.includes(same) ? same : info.legal[0];
  }

  /** 基础阶段的一手被接受后调用 */
  function accepted(progress) {
    if (progress.stage !== 'basic') return;
    if (progress.step === 0) {
      progress.met.first = true;
      progress.told.first = true;
    }
    progress.step += 1;
    if (progress.step === 3) {
      progress.met.target = true;
      progress.told.target = true;
    }
  }

  /** 玩家选了接下来怎么下：mode 是 'explore'（自己探索）或 'fast'（快进） */
  function choose(progress, mode) {
    progress.stage = mode === 'fast' ? 'fast' : 'explore';
    progress.paused = false;
    if (progress.stage === 'explore' && !progress.told.preview) {
      enqueue(progress, [{ id: 'preview', cells: [], blocks: [] }]);
    }
  }

  /**
   * 点了“继续”：讲完正在显示的卡片（队列里还有就接着显示下一张）；
   * 没有卡片时从结算进入总结，在补充阶段换下一种情况。
   */
  function next(progress) {
    progress.explain = null;
    if (progress.queue.length) {
      progress.told[progress.queue.shift().id] = true;
      return;
    }
    if (progress.stage === 'result') {
      progress.told.scoring = true;
      if (progress.met.draw) progress.told.draw = true;
      progress.stage = 'summary';
    } else if (progress.stage === 'supplement') {
      advance(progress);
    }
  }

  /** 这一局遇到过几种（共 8 种）、还缺哪种要补 */
  function missing(progress) {
    const list = SUPPLEMENT.filter((id) => !progress.told[id]);
    return { met: COUNTED.length - list.filter((id) => COUNTED.includes(id)).length, total: COUNTED.length, list };
  }

  /** 进入补充阶段：list 是要补的情况编号 */
  function beginSupplement(progress, list) {
    progress.queue = [];
    progress.explain = null;
    progress.stage = 'supplement';
    progress.supplement = { list: list.slice(), index: 0, placed: 0, prompt: null, done: false, board: [], owner: [], shown: [], marked: [] };
    setPrompt(progress);
  }

  function setPrompt(progress) {
    const current = progress.supplement;
    const topic = topicOf(current.list[current.index]);
    current.prompt = topic && topic.act === 'prompt' ? PROMPT[topic.id] : null;
  }

  /** 摆好的局面已经放到棋盘上、还没让玩家动手时调用：记下此刻的样子，动手之后才知道哪些是新的 */
  function loaded(progress, info) {
    const current = progress.supplement;
    if (!current) return;
    current.placed = info.placed;
    current.board = info.effective.slice();
    current.owner = info.advantages.slice();
    current.done = false;
    current.shown = [];
    current.marked = [];
  }

  /**
   * 补充阶段棋盘静下来：要动手的那一种下完了，先停在这一种上（面板换成“就是这样”，等玩家点“继续”），
   * 并且把这一下带来的东西指出来：新落下的子（含生成的终极子）、新出现的优势宫格（连同终极宫格）。
   */
  function supplementSettled(progress, info) {
    const current = progress.supplement;
    const topic = current && topicOf(current.list[current.index]);
    if (!topic || topic.act === 'show' || current.done || info.placed <= current.placed) return;
    current.done = true;
    current.marked = [];
    for (let pos = 0; pos < CELLS; pos++) {
      if (info.effective[pos] !== EMPTY && current.board[pos] === EMPTY) current.marked.push(pos);
    }
    current.shown = [];
    // 与自己探索时的卡片高亮的一样：优势宫格连同终极宫格（生成的终极子在那里），终极宫格的优势只指终极宫格
    if (topic.id === 'ultimate-advantage') {
      current.shown = [ULTIMATE_BLOCK];
    } else if (topic.id === 'advantage') {
      for (let block = 0; block < REGULAR_BLOCKS; block++) {
        if (current.owner[block] === EMPTY && info.advantages[block] !== EMPTY) current.shown.push(block);
      }
      current.shown.push(ULTIMATE_BLOCK);
    }
  }

  function advance(progress) {
    const current = progress.supplement;
    const topic = topicOf(current.list[current.index]);
    if (topic) progress.told[topic.id] = true;
    current.index += 1;
    progress.note = null;
    if (current.index >= current.list.length) progress.stage = 'done';
    else setPrompt(progress);
  }

  /** 某种情况的摆好的局面：{ moves, prompt } */
  function position(id) {
    if (id === 'first') return { moves: [], prompt: null };
    if (id === 'target' || id === 'preview') return { moves: [40], prompt: null };
    return { moves: SEARCHED[id].slice(), prompt: PROMPT[id] === undefined ? null : PROMPT[id] };
  }

  /**
   * 快进的下一手：合法、确定，并且尽量引出还没遇到的情况
   * （看这一手连同之后自动落下的强制落子会带来什么；一样多时取编号小的）。不能落子时返回 -1。
   */
  function pickMove(progress, state) {
    const info = Game.analyze(state);
    let bestPos = -1;
    let bestScore = -1;
    for (const pos of info.legal) {
      let score = 0;
      for (const id of prospects(progress, state, pos)) if (!progress.met[id]) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestPos = pos;
      }
    }
    return bestPos;
  }

  /** 下在 pos 会带来哪些情况（连同之后自动落下的强制落子） */
  function prospects(progress, state, pos) {
    const found = new Set();
    let current = state;
    let at = pos;
    let pending = 0;
    for (;;) {
      const before = Game.analyze(current);
      if (!before.legal.includes(at)) break;
      current = Game.applied(current, at, before.turn);
      const after = Game.analyze(current);
      for (let block = 0; block < BLOCKS; block++) {
        if (progress.owner[block] === EMPTY && after.advantages[block] !== EMPTY) found.add(block === ULTIMATE_BLOCK ? 'ultimate-advantage' : 'advantage');
      }
      if (after.gameOver) {
        found.add('scoring');
        if (after.winner === DRAW) found.add('draw');
      } else {
        if (after.finalPhase) found.add('final-phase');
        if (after.allowed === ANY_BLOCK) found.add('free');
      }
      if (after.legal.length === 1) pending += 1;
      else {
        if (pending >= 1) found.add('forced');
        if (pending >= 2) found.add('chain');
        pending = 0;
      }
      if (after.gameOver || after.legal.length !== 1) break;
      at = after.legal[0];
    }
    // 一串强制落子把对局下结束时，循环在上面就退出了
    if (pending >= 1) found.add('forced');
    if (pending >= 2) found.add('chain');
    return found;
  }

  /**
   * 接着上次探索到一半的一局：回放记下的着法，回到当时的局面。
   * 回放时遇到的情况都算讲过（现在再出卡片就文不对题了）。着法不合法或那局已经结束时返回 null。
   */
  function resume(progress, moves) {
    const state = replayMoves(moves);
    if (!state || Game.analyze(state).gameOver) return null;
    // 回放时先当作已经在探索：moved 在欢迎阶段不找情况
    progress.stage = 'explore';
    const walk = Game.createGame();
    for (const pos of moves) {
      Game.place(walk, pos);
      for (const card of moved(progress, Game.analyze(walk), walk)) progress.told[card.id] = true;
    }
    progress.queue = [];
    progress.met.first = progress.told.first = true;
    progress.met.target = progress.told.target = true;
    progress.told.preview = true;
    return state;
  }

  /**
   * 面板现在显示什么：
   *   title   卡片的标题（情况的名称），没有卡片时为 null
   *   body    正文：几段文字，每段 { key, params }；参数里的值可以又是 { key }（要翻译的文字），
   *            或这样的一串（几种情况的名称，翻译后连成一行）
   *   cells   要高亮的格子；blocks 要高亮的宫格
   *   actions 按钮的编号，文字查 LABELS
   *   gap     这一局的情况统计（自己探索时与总结时）：{ met, total, list }
   */
  function view(progress, info, state) {
    const panel = { title: null, body: [], cells: [], blocks: [], actions: [], gap: null };
    if (progress.queue.length) {
      const card = progress.queue[0];
      panel.title = part(`tu-name-${card.id}`);
      panel.body = [part(`tu-topic-${card.id}`, topicParams(card.id, info))];
      panel.cells = card.cells;
      panel.blocks = card.blocks;
      panel.actions = ['continue', 'exit'];
      return panel;
    }
    switch (progress.stage) {
      case 'welcome':
        panel.body = [part(progress.resume ? 'tu-resume' : 'tu-welcome')];
        panel.actions = [progress.resume ? 'resume' : 'start', 'exit'];
        break;
      case 'basic':
        panel.body = progress.step === 0
          ? [part('tu-basic-0')]
          : [part(`tu-basic-${progress.step}`, {
            position: { key: `tu-pos-${state.lastPos % CELLS_PER_BLOCK}` },
            side: { key: sideKey(info.turn === RED ? BLUE : RED) },
            other: { key: sideKey(info.turn) },
          })];
        panel.cells = progress.step === 0 ? [40] : [basicCell(info, state)];
        panel.actions = ['exit'];
        break;
      case 'choice':
        panel.body = [part('tu-choice')];
        panel.actions = ['explore', 'fast', 'exit'];
        break;
      case 'explore': {
        panel.gap = missing(progress);
        panel.body = [part('tu-explore'), part('tu-count', { met: panel.gap.met, total: panel.gap.total })];
        if (panel.gap.list.length) panel.body.push(part('tu-missing', { list: named(panel.gap.list) }));
        panel.actions = ['fast', 'summary', 'exit'];
        break;
      }
      case 'fast':
        panel.body = [part('tu-fast')];
        if (progress.paused) panel.body.push(part('tu-fast-paused'));
        panel.actions = [progress.paused ? 'unpause' : 'pause', 'summary', 'exit'];
        break;
      // 结算：用这一局的真实数字讲计分与胜负，平局也在这里说
      case 'result':
        panel.title = part('tu-name-scoring');
        panel.body = [part('tu-topic-scoring', topicParams('scoring', info))];
        panel.actions = ['continue', 'exit'];
        break;
      case 'summary': {
        panel.gap = missing(progress);
        const score = { met: panel.gap.met, total: panel.gap.total };
        if (panel.gap.list.length) {
          panel.body = [
            part('tu-summary-missing', { ...score, list: named(panel.gap.list) }),
            part('tu-summary-next'),
          ];
        } else {
          panel.body = [part('tu-summary-complete', score)];
        }
        panel.actions = panel.gap.list.length ? ['supplement', 'finish'] : ['finish'];
        break;
      }
      case 'supplement': {
        const current = progress.supplement;
        const topic = topicOf(current.list[current.index]);
        if (!topic) break;
        panel.title = part(`tu-name-${topic.id}`);
        if (progress.note) panel.body.push(part(progress.note));
        panel.body.push(part(`tu-topic-${topic.id}`, topicParams(topic.id, info)));
        // 动手之前说怎么动手；动完停下来，指出这一下带来的东西
        if (current.done) {
          panel.body.push(part('tu-act-done'));
          panel.cells = current.marked;
          panel.blocks = current.shown;
        } else {
          panel.body.push(part(`tu-act-${topic.id}`));
          panel.cells = current.prompt === null ? [] : [current.prompt];
        }
        panel.actions = topic.act === 'show' || current.done ? ['continue', 'exit'] : ['exit'];
        break;
      }
      case 'done':
        // 只补讲几种的那一次：没有讲整套引导，结束时回到玩家原来那一局
        panel.body = [part(progress.brief ? 'tu-done-update' : 'tu-done')];
        panel.actions = [progress.brief ? 'continue' : 'new'];
        break;
      default:
        break;
    }
    // 点错的解释替换正文，相关的那一格、那个宫格一并高亮
    if (progress.explain) {
      panel.body = [part(progress.explain.key, progress.explain.params)];
      panel.cells = panel.cells.concat(progress.explain.cells);
      panel.blocks = panel.blocks.concat(progress.explain.blocks);
    }
    return panel;
  }

  function topicParams(id, info) {
    if (id === 'scoring') {
      return {
        ultimate: Game.ULTIMATE_POINTS,
        bonus: Game.ULTIMATE_POINTS,
        red: info.redScore,
        blue: info.blueScore,
        outcome: { key: info.winner === DRAW ? 'tu-outcome-draw' : `tu-outcome-${info.winner === RED ? 'red' : 'blue'}` },
      };
    }
    if (id === 'ultimate-advantage') return { bonus: Game.ULTIMATE_POINTS };
    return {};
  }

  /**
   * 记进设置的进度：seen（看过引导）、讲过的每种情况的版本，以及探索到一半的那一局（moves，只在自己探索时）。
   * 中途关掉时也记：讲过的留下，seen 不变，下次仍会进入。其余阶段中途关掉不记那一局，下次从头引导。
   * 点“退出引导”结束的由 app.js 记成 done（也算看过）。
   * progress 为 null 是普通对局：引导的进度原样留着。
   */
  function record(progress, previous, moves = null) {
    const kept = previous && previous.topics && typeof previous.topics === 'object' ? previous.topics : {};
    const topics = { ...kept };
    const done = Boolean(progress) && progress.stage === 'done';
    for (const topic of TOPICS) {
      if (progress && progress.told[topic.id]) topics[topic.id] = topic.version;
      // 整套引导结束时（玩家点了“退出引导”或在总结时选了“完成”）还缺的、以前也没讲过的，记成 0：
      // 玩家自己跳过的，以后不当作新增的来补讲。
      // 只补讲几种的那一遍不动其余的记录，它们以前讲没讲过照旧
      else if (done && !progress.brief && kept[topic.id] === undefined) topics[topic.id] = 0;
    }
    const board = progress && progress.stage === 'explore' ? replayMoves(cleanGame(moves)) : null;
    // 欢迎页上还没开始下：上次探索到一半的那一局原样留着，等着人点“接着上次那一局”
    const waiting = progress && progress.stage === 'welcome' ? cleanGame(keptExplore(previous)) : null;
    return {
      seen: done || Boolean(previous && previous.seen),
      topics,
      explore: (board && !Game.analyze(board).gameOver ? moves.slice() : null) || waiting,
    };
  }

  const keptExplore = (previous) => (previous && typeof previous === 'object' ? previous.explore : null);

  /**
   * 看过引导的人要补讲的情况：讲过之后文字又更新过的（记下的版本比现在的低），
   * 以及记录里还没有的（引导后来新增的情况）。记成 0 的是玩家自己跳过的，不算。
   */
  function outdated(saved) {
    const told = saved && typeof saved === 'object' && saved.topics && typeof saved.topics === 'object' ? saved.topics : null;
    if (!told) return [];
    return TOPICS.filter((topic) => told[topic.id] === undefined || (told[topic.id] > 0 && told[topic.id] < topic.version))
      .map((topic) => topic.id);
  }

  return {
    TOPICS,
    COUNTED,
    SUPPLEMENT,
    NOT_TAUGHT,
    LABELS,
    start,
    startSupplement,
    moved,
    settle,
    click,
    accepted,
    choose,
    next,
    missing,
    beginSupplement,
    loaded,
    position,
    pickMove,
    resume,
    view,
    record,
    outdated,
    cleanGame,
    cleanTutorial,
    replayMoves,
    validMoves,
  };
});
