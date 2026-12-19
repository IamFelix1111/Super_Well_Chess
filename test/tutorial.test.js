const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Game = require('../src/game.js');
const Chain = require('../src/chain.js');
const Tutorial = require('../src/tutorial.js');

const { EMPTY, DRAW, ANY_BLOCK, ULTIMATE_BLOCK, REGULAR_CELLS, CELLS } = Game;
const infoOf = Game.analyze;
const topicOf = (id) => Tutorial.TOPICS.find((topic) => topic.id === id);
const empty = () => Game.createGame();

/** 确定性的伪随机数：同样的种子走同样的棋 */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

/** 一局随机对局里玩家下的着法。只剩一个合法位置的那一手由界面自动落下，不算玩家下的 */
function randomGame(next) {
  const state = Game.createGame();
  const moves = [];
  for (;;) {
    let info = infoOf(state);
    while (!info.gameOver && info.legal.length === 1) {
      Game.place(state, info.legal[0]);
      info = infoOf(state);
    }
    if (info.gameOver) break;
    const pos = info.legal[Math.floor(next() * info.legal.length)];
    moves.push(pos);
    Game.place(state, pos);
  }
  return moves;
}

/**
 * 走完一串玩家下的着法：每落一手（含界面自动落下的强制落子）调用 after。
 * 返回终局的面，以及实际落下的每一手。
 */
function walk(moves, after = () => {}) {
  const state = Game.createGame();
  const placed = [];
  const place = (pos) => {
    assert.ok(Game.place(state, pos), `move ${pos} is legal`);
    placed.push(pos);
    after(state);
  };
  for (const pos of moves) {
    place(pos);
    let info = infoOf(state);
    while (!info.gameOver && info.legal.length === 1) {
      place(info.legal[0]);
      info = infoOf(state);
    }
  }
  return { state, placed };
}

/** 这一局真正出现过的情况：与引导的实现无关的独立判定 */
function occurred(moves) {
  const found = new Set();
  let pending = 0;
  let owner = new Array(Game.BLOCKS).fill(EMPTY);
  const { state } = walk(moves, (board) => {
    const info = infoOf(board);
    for (let block = 0; block < Game.BLOCKS; block++) {
      if (owner[block] === EMPTY && info.advantages[block] !== EMPTY) found.add(block === ULTIMATE_BLOCK ? 'ultimate-advantage' : 'advantage');
    }
    owner = info.advantages;
    if (info.legal.length === 1 && !info.gameOver) pending += 1;
    else {
      if (pending >= 1) found.add('forced');
      if (pending >= 2) found.add('chain');
      pending = 0;
    }
    if (info.gameOver) return;
    if (info.allowed === ANY_BLOCK) found.add('free');
    if (info.finalPhase) found.add('final-phase');
  });
  const end = infoOf(state);
  if (end.gameOver) found.add('scoring');
  if (end.gameOver && end.winner === DRAW) found.add('draw');
  return found;
}

/**
 * 像 app.js 那样把一局喂给引导：每落一手就找情况、把排队的卡片讲完，棋盘静下来时结算。
 * state 是开始时的局面（默认空盘；补充阶段是摆好的局面）。返回讲过的卡片
 */
function feed(progress, moves, state = Game.createGame()) {
  const cards = [];
  const tell = () => {
    while (progress.queue.length) {
      cards.push(`${progress.queue[0].id}:shown`);
      Tutorial.next(progress);
    }
  };
  const place = (pos) => {
    Game.place(state, pos);
    cards.push(...Tutorial.moved(progress, infoOf(state), state).map((card) => card.id));
    tell();
  };
  for (const pos of moves) {
    place(pos);
    while (!infoOf(state).gameOver && infoOf(state).legal.length === 1) place(infoOf(state).legal[0]);
    Tutorial.settle(progress, infoOf(state));
    tell();
  }
  return cards;
}

/** 已经走完基础三手、选了自己探索、讲过悬停预览的进度 */
function exploring() {
  const progress = Tutorial.start(null);
  progress.met.first = progress.told.first = true;
  progress.met.target = progress.told.target = true;
  Tutorial.choose(progress, 'explore');
  Tutorial.next(progress);
  assert.equal(progress.stage, 'explore');
  return progress;
}

test('摆好的局面：回放合法，并且确实带来那种情况', () => {
  for (const topic of Tutorial.TOPICS) {
    const { moves, prompt } = Tutorial.position(topic.id);
    assert.ok(Tutorial.validMoves(moves), `${topic.id}: moves are numbers`);
    const state = Tutorial.replayMoves(moves);
    assert.ok(state, `${topic.id}: every move is legal`);
    const info = infoOf(state);
    if (topic.act !== 'show') assert.ok(!info.gameOver, `${topic.id}: a position to act in is not over`);
    const afterPrompt = () => {
      assert.notEqual(prompt, null, `${topic.id}: has a prompt`);
      const before = Tutorial.replayMoves(moves);
      const after = Tutorial.replayMoves(moves);
      assert.ok(Game.place(after, prompt), `${topic.id}: the prompt is legal`);
      return { before, after };
    };
    switch (topic.id) {
      case 'first':
        assert.equal(info.placed, 0);
        break;
      case 'target':
        assert.equal(info.placed, 1);
        assert.ok(info.legal.every((pos) => Math.floor(pos / 9) === 4));
        break;
      case 'preview':
        assert.ok(info.legal.length > 0);
        break;
      case 'free':
        assert.equal(info.allowed, ANY_BLOCK);
        assert.ok(info.legal.length > 1);
        break;
      case 'forced': {
        const { after } = afterPrompt();
        assert.equal(infoOf(after).legal.length, 1);
        assert.ok(Game.place(after, infoOf(after).legal[0]));
        assert.notEqual(infoOf(after).legal.length, 1, 'exactly one forced move follows');
        break;
      }
      case 'chain': {
        const { before } = afterPrompt();
        assert.ok(Chain.chain(before, prompt).length - 1 >= 2, 'at least two forced moves follow');
        break;
      }
      case 'advantage': {
        assert.ok(info.advantages.slice(0, 9).every((owner) => owner === EMPTY), 'no advantage block yet');
        const { after } = afterPrompt();
        assert.ok(infoOf(after).advantages.slice(0, 9).some((owner) => owner !== EMPTY));
        break;
      }
      case 'ultimate-advantage': {
        assert.equal(info.advantages[ULTIMATE_BLOCK], EMPTY);
        const { after } = afterPrompt();
        assert.notEqual(infoOf(after).advantages[ULTIMATE_BLOCK], EMPTY);
        break;
      }
      case 'final-phase':
        assert.ok(info.finalPhase);
        assert.ok(info.legal.length > 1);
        break;
      case 'scoring':
        assert.ok(info.gameOver);
        assert.notEqual(info.winner, DRAW);
        break;
      case 'draw':
        assert.ok(info.gameOver);
        assert.equal(info.winner, DRAW);
        break;
      default:
        assert.fail(`unknown topic ${topic.id}`);
    }
  }
});

test('欢迎与基础三手：接受与拒绝的点击，以及各自的原因', () => {
  const progress = Tutorial.start(null);
  assert.equal(progress.stage, 'welcome');
  assert.equal(progress.resume, false);
  assert.deepEqual(Tutorial.view(progress, infoOf(empty()), empty()).actions, ['start', 'exit']);
  assert.equal(Tutorial.start([40]).resume, true);

  progress.stage = 'basic';
  const state = Game.createGame();
  let info = infoOf(state);
  let panel = Tutorial.view(progress, info, state);
  assert.deepEqual(panel.body.map((item) => item.key), ['tu-basic-0']);
  assert.deepEqual(panel.cells, [40]);
  // 第一手哪里都能下
  assert.deepEqual(Tutorial.click(progress, info, state, 40), { ok: true });
  Game.place(state, 40);
  Tutorial.accepted(progress);
  assert.equal(progress.told.first, true);

  // 第二手：只能下在目标宫格里
  info = infoOf(state);
  panel = Tutorial.view(progress, info, state);
  assert.deepEqual(panel.body.map((item) => item.key), ['tu-basic-1']);
  assert.deepEqual(panel.body[0].params, {
    position: { key: 'tu-pos-4' },
    side: { key: 'tu-side-red' },
    other: { key: 'tu-side-blue' },
  });
  // 要点的那一格在目标宫格里而且是空格：与上一手在宫内同样位置的那一格正被上一手占着，取宫格里的第一个空格
  assert.deepEqual(panel.cells, [36]);
  assert.ok(info.legal.includes(panel.cells[0]));
  const outside = [...Array(CELLS).keys()].find((pos) => Math.floor(pos / 9) !== info.allowed && state.board[pos] === EMPTY);
  const rejected = Tutorial.click(progress, info, state, outside);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.key, 'tu-wrong-outside');
  assert.deepEqual(rejected.blocks, [info.allowed]);
  assert.deepEqual(rejected.cells, [40]);
  assert.equal(rejected.params.side.key, 'tu-side-red');
  assert.equal(rejected.params.other.key, 'tu-side-blue');
  assert.equal(Tutorial.click(progress, info, state, 40).key, 'tu-wrong-occupied');
  assert.equal(Tutorial.click(progress, info, state, 85).key, 'tu-wrong-ultimate-block');
  // 解释替换正文，点在空处没有解释
  panel = Tutorial.view(progress, info, state);
  assert.deepEqual(panel.body.map((item) => item.key), ['tu-wrong-ultimate-block']);
  Tutorial.click(progress, info, state, -1);
  assert.equal(Tutorial.view(progress, info, state).body[0].key, 'tu-basic-1');
  // 面板在显示卡片时不接受落子
  progress.queue.push({ id: 'preview', cells: [], blocks: [] });
  assert.deepEqual(Tutorial.click(progress, info, state, info.legal[0]), { ok: false, wait: true });
  progress.queue = [];

  const inside = info.legal.find((pos) => pos !== 40);
  assert.deepEqual(Tutorial.click(progress, info, state, inside), { ok: true });
  Game.place(state, inside);
  Tutorial.accepted(progress);
  info = infoOf(state);
  assert.deepEqual(Tutorial.view(progress, info, state).body.map((item) => item.key), ['tu-basic-2']);
  assert.equal(Tutorial.view(progress, info, state).body[0].params.position.key, `tu-pos-${inside % 9}`);
  // 第三手：目标宫格里同样位置的那一格（上一手在左上角，就点左上宫格的左上格）
  const third = Tutorial.view(progress, info, state).cells;
  assert.deepEqual(third, [(inside % 9) * 9 + (inside % 9)]);
  assert.ok(info.legal.includes(third[0]));
  assert.deepEqual(Tutorial.click(progress, info, state, info.legal[0]), { ok: true });
  Game.place(state, info.legal[0]);
  Tutorial.accepted(progress);
  assert.equal(progress.told.target, true);

  // 三手下完、棋盘静下来：选接下来怎么下
  Tutorial.moved(progress, infoOf(state), state);
  Tutorial.settle(progress, infoOf(state));
  assert.equal(progress.stage, 'choice');
  assert.deepEqual(Tutorial.view(progress, infoOf(state), state).actions, ['explore', 'fast', 'exit']);
});

test('终极阶段的提示：点了常规宫格、点了终极子，各有一句原因', () => {
  const progress = exploring();
  const state = Tutorial.replayMoves(Tutorial.position('final-phase').moves);
  const info = infoOf(state);
  assert.equal(Tutorial.click(progress, info, state, 0).key, 'tu-wrong-regular');
  const taken = [...Array(9).keys()].map((index) => REGULAR_CELLS + index).find((pos) => info.effective[pos] !== EMPTY);
  assert.equal(Tutorial.click(progress, info, state, taken).key, 'tu-wrong-ultimate');
});

test('欢迎页上是空盘：开局第一手哪里都能下，不算自由落子；没有人落子的阶段不出卡片', () => {
  const progress = Tutorial.start(null);
  const board = empty();
  const info = infoOf(board);
  assert.equal(info.allowed, ANY_BLOCK);
  assert.deepEqual(Tutorial.view(progress, info, board).body.map((item) => item.key), ['tu-welcome']);
  assert.deepEqual(Tutorial.moved(progress, info, board), []);
  assert.equal(progress.met.free, undefined);
  for (const stage of ['choice', 'summary', 'done', 'supplement']) {
    progress.stage = stage;
    assert.deepEqual(Tutorial.moved(progress, info, board), [], stage);
  }
  // 下过一手之后，目标宫格已满才是自由落子
  const full = boardWithFull();
  assert.equal(infoOf(full).allowed, ANY_BLOCK);
  progress.stage = 'explore';
  progress.owner = new Array(Game.BLOCKS).fill(EMPTY);
  assert.deepEqual(Tutorial.moved(progress, infoOf(full), full).map((card) => card.id), ['free']);
});

/** 第 0 宫下满、谁也没连成线，上一手落在某个宫格的左上角（指向第 0 宫）：接下来可以自由落子 */
function boardWithFull() {
  const board = Game.createGame();
  [Game.RED, Game.BLUE, Game.RED, Game.BLUE, Game.RED, Game.BLUE, Game.RED, Game.BLUE, Game.BLUE]
    .forEach((side, index) => {
      board.board[index] = side;
    });
  board.board[36] = Game.RED;
  board.lastPos = 36;
  return board;
}

test('60 局随机对局：每种情况只讲一张卡片，对局结束进入结算，缺的在补充里补齐', () => {
  const next = random(20261213);
  const metSomewhere = new Set();
  for (let game = 0; game < 60; game++) {
    const moves = randomGame(next);
    const truth = occurred(moves);
    truth.forEach((id) => metSomewhere.add(id));
    const progress = exploring();
    const board = Game.createGame();
    const cards = feed(progress, moves, board);
    const shown = cards.filter((card) => card.endsWith(':shown')).map((card) => card.replace(':shown', ''));
    // 结算不是卡片：它是结算阶段显示的那一段
    const expected = [...truth].filter((id) => !['draw', 'first', 'target', 'scoring'].includes(id));
    assert.deepEqual([...shown].sort(), expected.sort(), `game ${game}: cards ${shown}`);
    assert.equal(new Set(shown).size, shown.length, `game ${game}: no card twice`);
    // 讲完排着队的卡片就到了结算：那段文字只显示一次，点“继续”到总结
    assert.equal(progress.queue.length, 0, `game ${game}: every card has been told`);
    assert.equal(progress.stage, 'result', `game ${game}: the game ends in the result`);
    const end = infoOf(board);
    const result = Tutorial.view(progress, end, board);
    assert.equal(result.title.key, 'tu-name-scoring');
    assert.deepEqual(result.body.map((item) => item.key), ['tu-topic-scoring']);
    assert.deepEqual(result.actions, ['continue', 'exit']);
    Tutorial.next(progress);
    assert.equal(progress.stage, 'summary', `game ${game}: the summary follows the result`);
    assert.equal(progress.told.scoring, true);
    assert.equal(Boolean(progress.told.draw), truth.has('draw'), `game ${game}: a draw is told with the scoring`);
    for (const id of Tutorial.COUNTED) assert.equal(Boolean(progress.told[id]), truth.has(id), `game ${game}: told ${id}`);

    // 缺的就是这一局没遇到的
    const gap = Tutorial.missing(progress);
    assert.equal(gap.total, 8);
    assert.equal(gap.met, 8 - gap.list.filter((id) => id !== 'preview').length);
    assert.deepEqual(gap.list.filter((id) => id !== 'preview'), Tutorial.COUNTED.filter((id) => !truth.has(id)));

    // 总结里缺的进入补充；补完全部讲过
    Tutorial.beginSupplement(progress, gap.list);
    assert.equal(progress.stage, 'supplement');
    for (let guard = 0; progress.stage === 'supplement'; guard++) {
      assert.ok(guard < Tutorial.TOPICS.length, 'the supplement ends');
      const topic = topicOf(progress.supplement.list[progress.supplement.index]);
      const position = Tutorial.replayMoves(Tutorial.position(topic.id).moves);
      const info = infoOf(position);
      Tutorial.loaded(progress, info);
      if (topic.act === 'show') {
        assert.deepEqual(Tutorial.click(progress, info, position, 0), { ok: false, wait: true });
        Tutorial.next(progress);
        continue;
      }
      const pick = progress.supplement.prompt === null ? info.legal[0] : progress.supplement.prompt;
      if (topic.act === 'prompt') {
        const other = info.legal.find((pos) => pos !== pick);
        if (other !== undefined) assert.equal(Tutorial.click(progress, info, position, other).key, 'tu-wrong-cell');
      }
      assert.deepEqual(Tutorial.click(progress, info, position, pick), { ok: true });
      assert.deepEqual(feed(progress, [pick], position), [], 'no cards while supplementing');
      // 动过手之后停在这一种上：面板指出了这一下落下的子（连同生成的终极子），等玩家点“继续”才换下一种
      assert.equal(progress.supplement.done, true, `${topic.id}: waits for "Continue"`);
      const after = infoOf(position);
      const done = Tutorial.view(progress, after, position);
      assert.deepEqual(done.body.map((item) => item.key), [`tu-topic-${topic.id}`, 'tu-act-done']);
      assert.deepEqual(done.actions, ['continue', 'exit']);
      assert.deepEqual(done.cells, [...Array(CELLS).keys()].filter((pos) => info.effective[pos] === EMPTY && after.effective[pos] !== EMPTY));
      assert.ok(done.cells.length >= after.placed - info.placed, `${topic.id}: points out what was placed`);
      Tutorial.next(progress);
    }
    assert.equal(progress.stage, 'done');
    assert.deepEqual(Tutorial.view(progress, infoOf(empty()), empty()).actions, ['new']);
    for (const topic of Tutorial.TOPICS) assert.equal(progress.told[topic.id], true, `game ${game}: told ${topic.id} after the supplement`);
    const saved = Tutorial.record(progress, null);
    assert.equal(saved.seen, true);
    assert.deepEqual(Object.keys(saved.topics).sort(), Tutorial.TOPICS.map((topic) => topic.id).sort());
    assert.equal(saved.explore, null);
  }
  // 60 局里 8 种情况都出现过，上面的断言才都真的检验过
  for (const id of Tutorial.COUNTED) assert.ok(metSomewhere.has(id), `${id} occurred in the 60 games`);
});

test('补充阶段的面板：标题是情况的名称，正文是卡片加动手的提示；动完手指出带来的东西', () => {
  const progress = Tutorial.startSupplement(['free', 'advantage', 'ultimate-advantage', 'chain']);
  assert.equal(progress.note, null);
  for (const id of ['free', 'advantage', 'ultimate-advantage', 'chain']) {
    const { moves, prompt } = Tutorial.position(id);
    const board = Tutorial.replayMoves(moves);
    const info = infoOf(board);
    Tutorial.loaded(progress, info);
    const panel = Tutorial.view(progress, info, board);
    assert.equal(panel.title.key, `tu-name-${id}`);
    assert.deepEqual(panel.body.map((item) => item.key), [`tu-topic-${id}`, `tu-act-${id}`]);
    assert.deepEqual(panel.actions, ['exit']);
    assert.deepEqual(panel.cells, prompt === null ? [] : [prompt]);
    assert.deepEqual(panel.blocks, []);
    const before = info.advantages;
    feed(progress, [prompt === null ? info.legal[0] : prompt], board);
    const after = infoOf(board);
    const done = Tutorial.view(progress, after, board);
    assert.deepEqual(done.cells, done.cells.filter((pos) => info.effective[pos] === EMPTY && after.effective[pos] !== EMPTY), 'the new pieces');
    const fresh = after.advantages.map((owner, block) => (owner !== EMPTY && before[block] === EMPTY ? block : -1)).filter((block) => block >= 0);
    if (id === 'advantage') {
      const regular = fresh.filter((block) => block !== ULTIMATE_BLOCK);
      assert.ok(regular.length > 0, 'a regular block became an advantage block');
      assert.deepEqual([...done.blocks].sort(), regular.concat(ULTIMATE_BLOCK).sort());
      assert.ok(done.cells.some((pos) => pos >= REGULAR_CELLS), 'the ultimate piece it generated');
    } else if (id === 'ultimate-advantage') {
      assert.deepEqual(done.blocks, [ULTIMATE_BLOCK]);
    } else {
      assert.deepEqual(done.blocks, []);
    }
    Tutorial.next(progress);
  }
  assert.equal(progress.stage, 'done');
});

test('快进：每一手都合法且确定，一局能走到总结', () => {
  for (let game = 0; game < 5; game++) {
    const progress = exploring();
    progress.stage = 'fast';
    const state = Game.createGame();
    const cards = [];
    const tell = () => {
      while (progress.queue.length) {
        cards.push(progress.queue[0].id);
        Tutorial.next(progress);
      }
    };
    const put = (pos) => {
      Game.place(state, pos);
      cards.push(...Tutorial.moved(progress, infoOf(state), state));
      tell();
    };
    for (let turns = 0; !infoOf(state).gameOver && turns < 81; turns++) {
      const pos = Tutorial.pickMove(progress, state);
      assert.ok(infoOf(state).legal.includes(pos), 'a legal move');
      assert.equal(Tutorial.pickMove(progress, state), pos, 'the same move again');
      put(pos);
      while (!infoOf(state).gameOver && infoOf(state).legal.length === 1) put(infoOf(state).legal[0]);
      Tutorial.settle(progress, infoOf(state));
      tell();
    }
    assert.ok(infoOf(state).gameOver, `game ${game}: finished`);
    assert.equal(progress.stage, 'result', `game ${game}: reached the result`);
    Tutorial.next(progress);
    assert.equal(progress.stage, 'summary', `game ${game}: reached the summary`);
    assert.ok(cards.length > 0, `game ${game}: situations were met`);
    // 暂停与继续只改一个标记
    progress.stage = 'fast';
    progress.paused = true;
    assert.deepEqual(Tutorial.view(progress, infoOf(state), state).actions, ['unpause', 'summary', 'exit']);
    progress.paused = false;
    assert.deepEqual(Tutorial.view(progress, infoOf(state), state).actions, ['pause', 'summary', 'exit']);
    // 快进时点棋盘没有反应
    assert.deepEqual(Tutorial.click(progress, infoOf(state), state, 0), { ok: false, wait: true });
  }
});

test('接着上次探索到一半的一局', () => {
  const moves = randomGame(random(99)).slice(0, 20);
  const first = exploring();
  feed(first, moves);
  const { placed } = walk(moves);
  const progress = Tutorial.start(placed);
  assert.equal(progress.resume, true);
  assert.deepEqual(Tutorial.view(progress, infoOf(empty()), empty()).actions, ['resume', 'exit']);
  const state = Tutorial.resume(progress, placed);
  assert.deepEqual(state.board, Tutorial.replayMoves(placed).board);
  assert.equal(state.lastPos, Tutorial.replayMoves(placed).lastPos);
  assert.equal(progress.stage, 'explore');
  assert.equal(progress.queue.length, 0, 'no card for what was already played');
  for (const id of Object.keys(first.met)) assert.equal(progress.told[id], true, `told ${id}`);
  // 讲过的不再讲：同一个种子生成的是同一局，第 20 手之后的就是剩下的着法
  const rest = feed(progress, randomGame(random(99)).slice(20));
  const again = rest.filter((card) => card.endsWith(':shown')).some((card) => first.told[card.replace(':shown', '')]);
  assert.equal(again, false);
  // 记下的着法不对，或那一局已经结束：不接着下
  assert.equal(Tutorial.resume(Tutorial.start(null), [CELLS]), null);
  assert.equal(Tutorial.resume(Tutorial.start(null), [0, 0]), null);
  assert.equal(Tutorial.resume(Tutorial.start(null), Tutorial.position('draw').moves), null);
});

test('进度：讲过的记下版本；文字更新过的、后来新增的要补讲，玩家自己跳过的不补', () => {
  const progress = exploring();
  const saved = Tutorial.record(progress, { seen: true, topics: { first: 1 } });
  assert.equal(saved.seen, true);
  assert.deepEqual(saved, { seen: true, topics: { first: 1, target: 1, preview: 1 }, explore: null });
  // 记录齐全、版本都不低：不用补
  const complete = { seen: true, topics: Object.fromEntries(Tutorial.TOPICS.map((topic) => [topic.id, topic.version])) };
  assert.deepEqual(Tutorial.outdated(complete), []);
  // 记下的版本比现在还高（比如以后又改回了更低的版本号）也不用补
  assert.deepEqual(Tutorial.outdated({ topics: { ...complete.topics, first: 2 } }), []);
  // 讲过之后文字更新了（这种情况的版本提高）：补讲这一种；记成 0 的是玩家跳过的，不算
  const chain = topicOf('chain');
  chain.version = 2;
  try {
    assert.deepEqual(Tutorial.outdated({ topics: { ...complete.topics, free: 0 } }), ['chain']);
    assert.deepEqual(Tutorial.outdated({ topics: { ...complete.topics, chain: 2, free: 0 } }), []);
  } finally {
    chain.version = 1;
  }
  const { draw, ...withoutDraw } = complete.topics;
  assert.deepEqual(Tutorial.outdated({ topics: { ...withoutDraw, first: 0 } }), ['draw'], 'a skipped one (0) is not outdated, a missing one is');
  assert.deepEqual(Tutorial.outdated({ topics: {} }), Tutorial.TOPICS.map((topic) => topic.id));
  assert.deepEqual(Tutorial.outdated(null), []);
  assert.deepEqual(Tutorial.outdated({ seen: true }), []);
  // 中途关掉（没点“退出引导”）不算看过
  assert.equal(Tutorial.record(Tutorial.start(null), null).seen, false);
  // 整套引导在总结时跳过了补充就结束：缺的、以前也没讲过的记成 0，看过；以前讲过的原样留着
  const skipped = Tutorial.startSupplement(['free', 'draw'], null);
  skipped.stage = 'done';
  assert.deepEqual(Tutorial.record(skipped, null), {
    seen: true,
    topics: Object.fromEntries(Tutorial.TOPICS.map((topic) => [topic.id, 0])),
    explore: null,
  });
  assert.deepEqual(Tutorial.record(skipped, complete).topics, complete.topics);
  const partly = { seen: true, topics: { ...complete.topics, draw: 2 } };
  assert.deepEqual(Tutorial.record(skipped, partly).topics, partly.topics, 'a record newer than the current version is kept as it is');
  const update = Tutorial.startSupplement(['free'], 'tu-updated');
  assert.equal(update.stage, 'supplement');
  const panel = Tutorial.view(update, infoOf(empty()), empty());
  assert.deepEqual(panel.body.map((item) => item.key), ['tu-updated', 'tu-topic-free', 'tu-act-free']);
  // 规则说明更新时，基础阶段讲的两种也有摆好的局面，可以补
  for (const id of ['first', 'target']) assert.deepEqual(Object.keys(Tutorial.position(id)).sort(), ['moves', 'prompt']);
  // 只补讲的这一遍：其余几种的记录原样留着，只更新这一遍讲过的；最后一步是“继续”，回到原来那一局
  assert.equal(Tutorial.start(null).brief, false);
  const brief = Tutorial.startSupplement(['scoring'], 'tu-updated');
  assert.equal(brief.brief, true);
  Tutorial.next(brief);
  assert.equal(brief.stage, 'done');
  const last = Tutorial.view(brief, infoOf(empty()), empty());
  assert.deepEqual(last.body, [{ key: 'tu-done-update', params: {} }]);
  assert.deepEqual(last.actions, ['continue']);
  const refresh = { seen: true, topics: { ...withoutDraw, first: 0 } };
  assert.deepEqual(Tutorial.record(brief, refresh), { seen: true, topics: { ...refresh.topics, scoring: 1 }, explore: null });
  // 整套引导的最后一步才是开新的一局
  const whole = Tutorial.start(null);
  whole.stage = 'done';
  assert.deepEqual(Tutorial.view(whole, infoOf(empty()), empty()).body, [{ key: 'tu-done', params: {} }]);
  assert.deepEqual(Tutorial.view(whole, infoOf(empty()), empty()).actions, ['new']);
});

test('点“退出引导”也算看过：先记下看过再收起面板，没讲过的照“完成”那样记成 0', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const body = /function exitLesson\(\) \{\n([^}]*\n  )\}/.exec(app)[1];
  // 趁进度还在时记成 done（record 把它记成看过），然后才收起面板；收起之后这一局按普通对局保存
  assert.match(body, /lesson\.stage = 'done';\n {4}persist\(\);\n/);
  assert.ok(body.indexOf('persist();') < body.indexOf('hidePanel();'), 'persist() comes before hidePanel()');
  // 自己探索时棋盘上就是接着下的那一局；其余阶段回到之前没下完的那一局
  assert.match(body, /const keep = lesson\.stage === 'explore';/);
  assert.match(body, /if \(!keep\) state = restoreGame\(\);/);
  // 记下的进度与整套引导结束时一样：看过；讲过的记下版本，没讲过的记成 0；探索到一半的那一局不单独记
  const told = ['first', 'target', 'preview'];
  const zeros = Object.fromEntries(Tutorial.TOPICS.map((topic) => [topic.id, told.includes(topic.id) ? topic.version : 0]));
  const progress = exploring();
  const played = walk(randomGame(random(7)).slice(0, 15)).placed;
  for (const stage of ['welcome', 'basic', 'choice', 'explore', 'fast', 'result', 'summary', 'supplement']) {
    progress.stage = stage;
    // 中途关掉（没点退出）：不算看过
    assert.equal(Tutorial.record(progress, null, played).seen, false, stage);
    // 点了“退出引导”：app.js 把阶段记成 done，按整套结束来记
    progress.stage = 'done';
    const saved = Tutorial.record(progress, null, played);
    assert.deepEqual(saved, { seen: true, topics: zeros, explore: null }, stage);
    assert.deepEqual(Tutorial.outdated(saved), [], `${stage}: nothing is supplemented afterwards`);
  }
  // 以前讲过的原样留着：看过的人从介绍页的链接再看一遍、中途退出，不改从前的记录
  const versions = Object.fromEntries(Tutorial.TOPICS.map((topic) => [topic.id, topic.version]));
  assert.deepEqual(Tutorial.record(progress, { seen: true, topics: versions }).topics, versions);
  assert.deepEqual(Tutorial.record(progress, { seen: true, topics: { ...versions, draw: 0 } }).topics, { ...versions, draw: 0 });
  // 只补讲的那一遍退出：其余几种的记录不动，没补的下次打开仍会补讲
  const { draw: dropped, ...kept } = versions;
  kept.free = 0;
  const brief = Tutorial.startSupplement(['scoring'], 'tu-updated');
  brief.stage = 'done';
  const saved = Tutorial.record(brief, { seen: true, topics: kept });
  assert.deepEqual(saved, { seen: true, topics: { ...kept, scoring: 1 }, explore: null });
  assert.deepEqual(Tutorial.outdated(saved), ['draw']);
});

test('只有自己探索途中记下那一局；其余阶段、普通对局与已下完的局都不记', () => {
  const played = randomGame(random(7)).slice(0, 15);
  const { placed } = walk(played);
  const progress = exploring();
  const previous = { seen: false, topics: { first: 1, target: 1 } };
  assert.deepEqual(Tutorial.record(progress, previous, placed), {
    seen: false, topics: { first: 1, target: 1, preview: 1 }, explore: placed,
  });
  // 欢迎页：上次探索到一半的那一局原样留着（等着人点“接着上次那一局”）；别的值不像是着一局的清掉
  const welcome = Tutorial.start(played);
  assert.equal(Tutorial.record(welcome, previous, []).explore, null);
  assert.deepEqual(Tutorial.record(welcome, { ...previous, explore: placed }).explore, placed);
  assert.equal(Tutorial.record(welcome, { ...previous, explore: [CELLS] }).explore, null);
  // 记下的不是原来那个数组：之后接着下不会改动它
  assert.notEqual(Tutorial.record(progress, previous, placed).explore, placed);
  for (const stage of ['welcome', 'basic', 'choice', 'fast', 'result', 'summary', 'supplement', 'done']) {
    const other = Tutorial.start(null);
    other.stage = stage;
    assert.equal(Tutorial.record(other, previous, placed).explore, null, stage);
  }
  // 普通对局：引导的进度原样留着
  assert.deepEqual(Tutorial.record(null, previous, placed), { seen: false, topics: { first: 1, target: 1 }, explore: null });
  assert.equal(Tutorial.record(null, null).seen, false);
  // 那一局已经下完，或者着法不成样子
  assert.equal(Tutorial.record(progress, null, walk(randomGame(random(7))).placed).explore, null);
  assert.equal(Tutorial.record(progress, null, []).explore, null);
  assert.equal(Tutorial.record(progress, null, [CELLS]).explore, null);
});

test('自己探索时的面板：已遇到几种、还缺哪几种，用名称列出来', () => {
  const progress = exploring();
  const state = Tutorial.replayMoves(Tutorial.position('chain').moves);
  const body = (board) => Tutorial.view(progress, infoOf(board), board).body;
  let items = body(state);
  assert.deepEqual(items.map((item) => item.key), ['tu-explore', 'tu-count', 'tu-missing']);
  assert.deepEqual(items[1].params, { met: 0, total: 8 });
  assert.deepEqual(items[2].params.list.slice(0, 3), [{ key: 'tu-name-free' }, { key: 'tu-name-advantage' }, { key: 'tu-name-ultimate-advantage' }]);
  // 总结：缺的列出来，一句都不缺就只有一句
  progress.stage = 'summary';
  items = body(state);
  assert.deepEqual(items.map((item) => item.key), ['tu-summary-missing', 'tu-summary-next']);
  assert.deepEqual(Object.keys(items[0].params).sort(), ['list', 'met', 'total']);
  for (const id of Tutorial.COUNTED) progress.told[id] = true;
  progress.told.preview = true;
  items = body(state);
  assert.deepEqual(items.map((item) => item.key), ['tu-summary-complete']);
  assert.deepEqual(items[0].params, { met: 8, total: 8 });
  progress.stage = 'explore';
  assert.deepEqual(body(state).map((item) => item.key), ['tu-explore', 'tu-count']);
});

test('计分的那一段用这一局的真实数字；平局跟着一起讲，总结里不再列为缺的', () => {
  const progress = exploring();
  const state = Tutorial.replayMoves(Tutorial.position('draw').moves);
  const info = infoOf(state);
  Tutorial.settle(progress, info);
  assert.equal(progress.stage, 'result');
  assert.equal(progress.queue.length, 0, 'the result is not a card');
  // 再静下来几次也还是结算，不会走过头
  Tutorial.settle(progress, info);
  assert.equal(progress.stage, 'result');
  const panel = Tutorial.view(progress, info, state);
  assert.deepEqual(panel.body[0].params, {
    ultimate: Game.ULTIMATE_POINTS,
    bonus: Game.ULTIMATE_POINTS,
    red: info.redScore,
    blue: info.blueScore,
    outcome: { key: 'tu-outcome-draw' },
  });
  assert.equal(Boolean(progress.told.draw), false);
  assert.equal(Boolean(progress.told.scoring), false);
  Tutorial.next(progress);
  assert.equal(progress.stage, 'summary');
  assert.equal(progress.told.draw, true);
  assert.equal(progress.told.scoring, true);
  assert.equal(Tutorial.missing(progress).list.includes('draw'), false);

  // 分出胜负的一局
  const won = Tutorial.replayMoves(Tutorial.position('scoring').moves);
  const end = infoOf(won);
  const other = exploring();
  Tutorial.settle(other, end);
  const text = Tutorial.view(other, end, won).body[0].params;
  assert.equal(text.outcome.key, `tu-outcome-${end.winner === Game.RED ? 'red' : 'blue'}`);
  assert.equal(text.red, end.redScore);
  assert.equal(text.blue, end.blueScore);
});
