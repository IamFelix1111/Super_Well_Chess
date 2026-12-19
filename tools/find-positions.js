/*
 * 给规则引导找摆好的局面（见 INTERFACE.md 的“规则引导”）：每种情况一段简短的合法着法，走到它为止；
 * 需要玩家动手的那几种，另给出带来这一情况的那一手。
 * 用固定种子的随机数下很多局来找，所以结果可以重现。
 *
 * 用法：node tools/find-positions.js [局数] [种子]
 * 找到的局面以 JavaScript 的形式打印出来，抄进 src/tutorial.js 的 SEARCHED 与 PROMPT。
 * 同一种情况见到几个局面时取代价最小的：着法数，加上路上顺带出现的别的情况每种 6
 * （引导按先后讲，别的情况这时候多半还没讲过，不该不明不白地冒出来）。
 */
const Game = require('../src/game.js');

const GAMES = Number(process.argv[2] || 200000);
const SEED = Number(process.argv[3] || 20261213);
const TARGETS = ['free', 'forced', 'chain', 'advantage', 'ultimate-advantage', 'final-phase', 'scoring', 'draw'];
const REGULAR = Game.REGULAR_BLOCKS;
const ULTIMATE = Game.ULTIMATE_BLOCK;
const best = {};

/** 确定性的伪随机数：同样的种子走同样的棋 */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一串着法一路经过哪些情况 */
function situations(moves) {
  const state = Game.createGame();
  const found = new Set();
  let pending = 0;
  moves.forEach((pos) => {
    const before = Game.analyze(state).advantages;
    Game.place(state, pos);
    const info = Game.analyze(state);
    for (let block = 0; block < Game.BLOCKS; block++) {
      if (before[block] === Game.EMPTY && info.advantages[block] !== Game.EMPTY) found.add(block === ULTIMATE ? 'ultimate-advantage' : 'advantage');
    }
    if (info.gameOver) found.add('scoring');
    if (info.gameOver && info.winner === Game.DRAW) found.add('draw');
    if (info.finalPhase && !info.gameOver) found.add('final-phase');
    // 开局第一手哪里都能下，不算自由落子
    if (!info.gameOver && info.allowed === Game.ANY_BLOCK && info.placed > 0) found.add('free');
    if (info.legal.length === 1) {
      pending += 1;
    } else {
      if (pending >= 1) found.add('forced');
      if (pending >= 2) found.add('chain');
      pending = 0;
    }
  });
  return found;
}

function consider(id, moves, prompt) {
  // 代价至少是着法数：比已有的更长的局面不可能赢
  if (best[id] && moves.length >= best[id].cost) return;
  const others = [...situations(moves)].filter((name) => name !== id).length;
  const cost = moves.length + 6 * others;
  if (!best[id] || cost < best[id].cost) best[id] = { cost, others, moves: moves.slice(), prompt };
}

function play(next) {
  const state = Game.createGame();
  const moves = [];
  let info = Game.analyze(state);
  let pending = 0;
  let runStart = -1;
  // 一半的对局偏爱下在“把对手送回同一个宫格”的位置：子堆在一个宫格里，情况出现得早
  const biased = next() < 0.5;
  while (!info.gameOver) {
    const loops = info.legal.filter((move) => move % 9 === Math.floor(move / 9));
    const pos = biased && loops.length && next() < 0.75
      ? loops[Math.floor(next() * loops.length)]
      : info.legal[Math.floor(next() * info.legal.length)];

    const before = info;
    Game.place(state, pos);
    moves.push(pos);
    info = Game.analyze(state);

    // 下完这一手才第一次出现优势宫格：这一手就是要点的那一格，局面是下它之前的
    if (before.advantages.slice(0, REGULAR).every((owner) => owner === Game.EMPTY)
      && before.advantages.slice(0, REGULAR).some((owner, block) => owner === Game.EMPTY && info.advantages[block] !== Game.EMPTY)) {
      consider('advantage', moves.slice(0, -1), pos);
    }
    if (before.advantages[ULTIMATE] === Game.EMPTY && info.advantages[ULTIMATE] !== Game.EMPTY) consider('ultimate-advantage', moves.slice(0, -1), pos);
    if (info.gameOver) {
      consider(info.winner === Game.DRAW ? 'draw' : 'scoring', moves, null);
    } else {
      if (info.finalPhase && info.legal.length > 1) consider('final-phase', moves, null);
      if (info.allowed === Game.ANY_BLOCK && info.placed > 0 && info.legal.length > 1) consider('free', moves, null);
    }
    if (info.legal.length === 1) {
      if (pending === 0) runStart = moves.length - 1;
      pending += 1;
    } else if (pending >= 1) {
      // 强制落子只收“恰好一手”的局面：连着两手以上是连锁反应那一种
      if (pending === 1) consider('forced', moves.slice(0, runStart), moves[runStart]);
      if (pending >= 2) consider('chain', moves.slice(0, runStart), moves[runStart]);
      pending = 0;
    }
  }
}

const started = Date.now();
const next = random(SEED);
for (let game = 0; game < GAMES; game++) play(next);

for (const id of TARGETS) {
  const found = best[id];
  console.log(`${id}: ${found ? `${found.moves.length} 手，路上另有 ${found.others} 种情况，代价 ${found.cost}` : '没找到'}`);
}
console.log(`（${GAMES} 局，${((Date.now() - started) / 1000).toFixed(1)} 秒）`);
console.log('const SEARCHED = {');
for (const id of TARGETS) {
  const found = best[id];
  if (found) console.log(`  '${id}': [${found.moves.join(', ')}],${found.prompt !== null && found.prompt !== undefined ? ` // 之后下 ${found.prompt}` : ''}`);
}
console.log('};');
