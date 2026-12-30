/*
 * 必然的结果（纯逻辑，不依赖界面）。
 * 浏览器中挂到 window.SuperWellCertainty，Node 中通过 module.exports 使用。
 *
 * “必然”指无论双方接下来怎么落子（哪怕明知吃亏也照下）都不会变的结果：胜负、每一方至少还能再得几分、
 * 哪些格子最后一定是哪一方的子（含终极宫格里的终极子）、哪些宫格最后一定会成为哪一方的优势宫格。
 * 这里把之后所有能走到的局面都算一遍来回答，所以只在剩余的局面不太多时算得完；
 * 算不完时只给出规则直接看得出的那部分（一定是对的，但不一定全）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game.js'));
  } else {
    root.SuperWellCertainty = factory(root.SuperWellChess);
  }
})(typeof self !== 'undefined' ? self : this, function (Game) {
  'use strict';

  const RED = Game.RED;
  const BLUE = Game.BLUE;
  const EMPTY = Game.EMPTY;
  const DRAW = Game.DRAW;
  const PER = Game.CELLS_PER_BLOCK;
  const REGULAR = Game.REGULAR_CELLS;
  const CELLS = Game.CELLS;
  const POINTS = Game.ULTIMATE_POINTS;
  const POW3 = [1, 3, 9, 27, 81, 243, 729, 2187, 6561];
  const STATES = POW3[PER - 1] * 3;
  // 没有被限制的宫格（目标宫格已满，或还没下过子）
  const ANY = -1;
  // 每个局面记 9 个 32 位的字：0~2 是“这一格最后可能是红子”（90 格），3~5 是“可能是蓝子”，
  // 6 是双方从现在起至少、至多再得的分，7 是分差至少、至多是多少，
  // 8 是每个宫格最后可能是谁的优势宫格：每宫 3 位，依次是可能是红方的、可能是蓝方的、可能谁的优势宫格都不是
  const WORDS = 9;

  /** 单个宫格的局面（3^9 = 19683 种）的空格、双方的连线数、优势方 */
  const emptyOf = new Uint16Array(STATES);
  const linesOf = new Uint8Array(STATES * 2);
  const advOf = new Uint8Array(STATES);
  for (let idx = 0; idx < STATES; idx++) {
    const cells = new Array(PER).fill(EMPTY);
    let rest = idx;
    for (let cell = 0; cell < PER; cell++) {
      cells[cell] = rest % 3;
      rest = (rest - cells[cell]) / 3;
    }
    let empty = 0;
    for (let cell = 0; cell < PER; cell++) if (!cells[cell]) empty |= 1 << cell;
    emptyOf[idx] = empty;
    linesOf[idx * 2] = Game.countLines(cells, 0, RED);
    linesOf[idx * 2 + 1] = Game.countLines(cells, 0, BLUE);
    advOf[idx] = Game.advantageOwner(cells, 0);
  }

  /** 终局阶段：终极宫格的局面（含优势宫格生成的子）× 轮到谁 → 终极宫格最后的得分（各种走法下的最小值、最大值） */
  const finalMin = new Uint8Array(STATES * 4);
  const finalMax = new Uint8Array(STATES * 4);
  const finalDiff = new Int8Array(STATES * 4);
  /** 终极宫格最后可能是谁的优势宫格（bit0 红方、bit1 蓝方、bit2 谁的都不是）；每一格最后可能是谁的子（bit c 红方、bit 9+c 蓝方） */
  const finalAdv = new Uint8Array(STATES * 2);
  const finalCells = new Uint32Array(STATES * 2);
  // 局面编号大的子多，从大到小算，算到一半时它之后的局面都有了
  for (let idx = STATES - 1; idx >= 0; idx--) {
    const empty = emptyOf[idx];
    for (let mover = 0; mover < 2; mover++) {
      const at = idx * 2 + mover;
      if (!empty) {
        const owner = advOf[idx];
        const red = POINTS * linesOf[idx * 2] + (owner === RED ? POINTS : 0);
        const blue = POINTS * linesOf[idx * 2 + 1] + (owner === BLUE ? POINTS : 0);
        finalMin[at * 2] = finalMax[at * 2] = red;
        finalMin[at * 2 + 1] = finalMax[at * 2 + 1] = blue;
        finalDiff[at * 2] = finalDiff[at * 2 + 1] = red - blue;
        finalAdv[at] = owner === RED ? 1 : owner === BLUE ? 2 : 4;
        let cells = 0;
        let rest = idx;
        for (let cell = 0; cell < PER; cell++) {
          const digit = rest % 3;
          rest = (rest - digit) / 3;
          if (digit === RED) cells |= 1 << cell;
          else if (digit === BLUE) cells |= 1 << (PER + cell);
        }
        finalCells[at] = cells;
        continue;
      }
      let minRed = 255;
      let maxRed = 0;
      let minBlue = 255;
      let maxBlue = 0;
      let minDiff = 127;
      let maxDiff = -128;
      // 还没有并入任何一种走法
      let adv = 0;
      let cells = 0;
      for (let bits = empty; bits;) {
        const low = bits & -bits;
        bits ^= low;
        const cell = 31 - Math.clz32(low);
        // 下完这一子轮到对方
        const child = (idx + POW3[cell] * (mover + 1)) * 2 + (1 - mover);
        minRed = Math.min(minRed, finalMin[child * 2]);
        maxRed = Math.max(maxRed, finalMax[child * 2]);
        minBlue = Math.min(minBlue, finalMin[child * 2 + 1]);
        maxBlue = Math.max(maxBlue, finalMax[child * 2 + 1]);
        minDiff = Math.min(minDiff, finalDiff[child * 2]);
        maxDiff = Math.max(maxDiff, finalDiff[child * 2 + 1]);
        adv |= finalAdv[child];
        cells |= finalCells[child] | (mover === 0 ? 1 << cell : 1 << (PER + cell));
      }
      finalMin[at * 2] = minRed;
      finalMax[at * 2] = maxRed;
      finalMin[at * 2 + 1] = minBlue;
      finalMax[at * 2 + 1] = maxBlue;
      finalDiff[at * 2] = minDiff;
      finalDiff[at * 2 + 1] = maxDiff;
      finalAdv[at] = adv;
      finalCells[at] = cells;
    }
  }

  /** 终极宫格在这种局面下，双方已经得到的分（连线 × 2，优势方再加 2） */
  const ultOf = new Uint8Array(STATES * 2);
  for (let idx = 0; idx < STATES; idx++) {
    ultOf[idx * 2] = POINTS * linesOf[idx * 2] + (advOf[idx] === RED ? POINTS : 0);
    ultOf[idx * 2 + 1] = POINTS * linesOf[idx * 2 + 1] + (advOf[idx] === BLUE ? POINTS : 0);
  }

  // 缓存用的随机数（Zobrist）
  const Z = new Int32Array(PER * STATES);
  const ZT = new Int32Array(11);
  const ZM = new Int32Array(3);
  (function seed() {
    let a = 0x2512e6c3;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (t ^ (t >>> 14)) | 0;
    };
    for (let i = 0; i < Z.length; i++) Z[i] = next();
    for (let i = 0; i < ZT.length; i++) ZT[i] = next();
    for (let i = 0; i < ZM.length; i++) ZM[i] = next();
  })();

  const lowBit = (bits) => 31 - Math.clz32(bits);

  /**
   * 建一个分析器。算过的局面都记着，下一手之后的局面多半已经算过，所以一局里越往后越快。
   *   start(state)      设定局面，同时给出规则直接看得出的结果
   *   step(limit)       接着算，最多再走 limit 步；返回 true 表示算完了（或算不动了）
   *   facts()           目前的结果
   * capacity 是缓存最多放多少条（默认 2^20）。state 是 { board, lastPos }（见 game.js）。
   */
  function createAnalyzer(options = {}) {
    const maxCapacity = options.capacity || 1 << 20;
    const blocks = new Int32Array(PER);
    const scratch = new Uint32Array(WORDS);
    let target = ANY;
    let mover = RED;
    let capacity = Math.min(1 << 12, maxCapacity);
    let mask = capacity - 1;
    let hashTable = new Int32Array(capacity);
    let flagTable = new Uint8Array(capacity);
    let runTable = new Uint16Array(capacity);
    let keys = new Uint16Array(capacity * (PER + 1));
    let payload = new Uint32Array(capacity * WORDS);
    let size = 0;
    // 每开始算一个局面加一：上次没算完的条目据此作废
    let run = 0;
    const OPEN = 1;
    const DONE = 2;
    const FULL = new Error('缓存已满');
    // 每一层用自己的着法与汇总的缓冲区
    const moves = new Int32Array(82 * REGULAR);
    const total = new Uint32Array(82 * WORDS);
    // 算到一半的那些局面，每一层一个：{ blocks, target, mover, count, next, index }。count 是能下的格子数，next 是下一个要算的，
    // index 是这个局面下终极宫格的局面
    const stack = [];
    let state = null;
    let info = null;
    let rootEmpty = 0;
    let running = false;
    let exact = false;
    let retried = false;
    // 开始算这个局面之前缓存里已经有多少条：算不动时要不要清空重来，看它
    let sizeAtStart = 0;
    let rootWords = null;
    // 起始局面：算到一半清空缓存重来时，从这里重新开始
    let rootFrame = null;

    function clear() {
      size = 0;
      flagTable.fill(0);
      run = (run + 1) & 0xffff || 1;
    }

    function grow() {
      if (capacity >= maxCapacity) throw FULL;
      const oldHash = hashTable;
      const oldFlag = flagTable;
      const oldRun = runTable;
      const oldKeys = keys;
      const oldPayload = payload;
      capacity *= 2;
      mask = capacity - 1;
      hashTable = new Int32Array(capacity);
      flagTable = new Uint8Array(capacity);
      runTable = new Uint16Array(capacity);
      keys = new Uint16Array(capacity * (PER + 1));
      payload = new Uint32Array(capacity * WORDS);
      for (let old = 0; old < oldFlag.length; old++) {
        if (!oldFlag[old]) continue;
        let at = oldHash[old] & mask;
        while (flagTable[at]) at = (at + 1) & mask;
        hashTable[at] = oldHash[old];
        flagTable[at] = oldFlag[old];
        runTable[at] = oldRun[old];
        for (let k = 0; k <= PER; k++) keys[at * (PER + 1) + k] = oldKeys[old * (PER + 1) + k];
        for (let k = 0; k < WORDS; k++) payload[at * WORDS + k] = oldPayload[old * WORDS + k];
      }
    }

    function hashOf() {
      let h = ZM[mover] ^ ZT[target + 1];
      for (let b = 0; b < PER; b++) h ^= Z[b * STATES + blocks[b]];
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
      h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
      return h ^ (h >>> 15);
    }

    /** 缓存里这个局面的条目在不在：在就返回它的位置（只认已经算完的、或这一次正在算的），不在返回 -1 */
    function findSlot() {
      const hash = hashOf();
      const packed = (mover - 1) * 10 + target + 1;
      let at = hash & mask;
      for (;;) {
        const flags = flagTable[at];
        if (!flags) return -1;
        if (hashTable[at] === hash) {
          let same = keys[at * (PER + 1) + PER] === packed;
          for (let b = 0; same && b < PER; b++) same = keys[at * (PER + 1) + b] === blocks[b];
          // 上一次没算完的条目不算在
          if (same) return flags === OPEN && runTable[at] !== run ? -1 : at;
        }
        at = (at + 1) & mask;
      }
    }

    /** 这个局面的条目：在就用它的，不在就建一条。装不下时抛出 FULL */
    function openSlot() {
      let slot = findSlot();
      if (slot >= 0) return slot;
      if (size * 2 >= capacity) grow();
      const hash = hashOf();
      const packed = (mover - 1) * 10 + target + 1;
      let at = hash & mask;
      // 上一次没算完的条目占着的位置可以直接用
      while (flagTable[at] && !(flagTable[at] === OPEN && runTable[at] !== run)) at = (at + 1) & mask;
      if (!flagTable[at]) size++;
      for (let b = 0; b < PER; b++) keys[at * (PER + 1) + b] = blocks[b];
      keys[at * (PER + 1) + PER] = packed;
      hashTable[at] = hash;
      flagTable[at] = OPEN;
      runTable[at] = run;
      return at;
    }

    function restore(frame) {
      blocks.set(frame.blocks);
      target = frame.target;
      mover = frame.mover;
    }

    /** 现在能下的格子（哪个宫格的哪一格），写进这一层的缓冲区。返回个数 */
    function generate(depth) {
      let n = 0;
      const base = depth * REGULAR;
      if (target >= 0 && emptyOf[blocks[target]] !== 0) {
        for (let bits = emptyOf[blocks[target]]; bits;) {
          const low = bits & -bits;
          bits ^= low;
          moves[base + n] = target * PER + lowBit(low);
          n++;
        }
      } else {
        for (let b = 0; b < PER; b++) {
          for (let bits = emptyOf[blocks[b]]; bits;) {
            const low = bits & -bits;
            bits ^= low;
            moves[base + n] = b * PER + lowBit(low);
            n++;
          }
        }
      }
      return n;
    }

    /** 这一层的汇总清空：还没有并入任何一种走法 */
    function begin(depth) {
      const at = depth * WORDS;
      total[at] = total[at + 1] = total[at + 2] = total[at + 3] = total[at + 4] = total[at + 5] = 0;
      total[at + 6] = 0x00ff00ff;
      total[at + 7] = 0x0000807f;
      total[at + 8] = 0;
    }

    /** 把一种走法之后的结果并进这一层的汇总：下在 pos 的是 side 的子，这一子让 side 成了 gain 条线 */
    function merge(depth, from, offset, pos, side, gain) {
      const at = depth * WORDS;
      for (let w = 0; w < 6; w++) total[at + w] |= from[offset + w];
      total[at + (pos >> 5) + (side === RED ? 0 : 3)] |= 1 << (pos & 31);
      const scores = from[offset + 6];
      let minRed = scores & 255;
      let maxRed = (scores >>> 8) & 255;
      let minBlue = (scores >>> 16) & 255;
      let maxBlue = scores >>> 24;
      const diffs = from[offset + 7];
      let minDiff = (diffs << 24) >> 24;
      let maxDiff = (diffs << 16) >> 24;
      if (side === RED) {
        minRed += gain;
        maxRed += gain;
        minDiff += gain;
        maxDiff += gain;
      } else {
        minBlue += gain;
        maxBlue += gain;
        minDiff -= gain;
        maxDiff -= gain;
      }
      const kept = total[at + 6];
      total[at + 6] = (Math.min(kept & 255, minRed) | Math.max((kept >>> 8) & 255, maxRed) << 8
        | Math.min((kept >>> 16) & 255, minBlue) << 16 | Math.max(kept >>> 24, maxBlue) << 24) >>> 0;
      const keptDiffs = total[at + 7];
      total[at + 7] = ((Math.min((keptDiffs << 24) >> 24, minDiff) & 255)
        | ((Math.max((keptDiffs << 16) >> 24, maxDiff) & 255) << 8)) >>> 0;
      total[at + 8] |= from[offset + 8];
    }

    /** 常规宫格都已下满的局面：终局阶段的结果，加上 9 个常规宫格各自已定的优势方 */
    function settledFacts(side) {
      finalFacts(ultimateIndex(), side);
      for (let b = 0; b < PER; b++) scratch[8] |= 1 << (3 * b + (advOf[blocks[b]] === RED ? 0 : advOf[blocks[b]] === BLUE ? 1 : 2));
    }

    /** 常规宫格都已下满：终极宫格的局面是优势宫格生成的子，加上终局阶段下上去的子 */
    function ultimateIndex() {
      let index = 0;
      for (let b = 0; b < PER; b++) index += POW3[b] * (state.board[REGULAR + b] || advOf[blocks[b]]);
      return index;
    }

    /**
     * 终局阶段的各种走法下的结果，写进 scratch：ultimate 是终极宫格的局面，轮到 side。
     * 表里是终极宫格最后的得分，换成“从现在起还能再得多少”：现在的得分里已经算了终极宫格目前的连线与加 2 分
     */
    function finalFacts(ultimate, side) {
      const at = ultimate * 2 + side - 1;
      const nowRed = POINTS * linesOf[ultimate * 2] + (advOf[ultimate] === RED ? POINTS : 0);
      const nowBlue = POINTS * linesOf[ultimate * 2 + 1] + (advOf[ultimate] === BLUE ? POINTS : 0);
      scratch[0] = scratch[1] = scratch[3] = scratch[4] = 0;
      scratch[2] = (finalCells[at] & 0x1ff) << 17;
      scratch[5] = (finalCells[at] >>> 9) << 17;
      scratch[6] = (finalMin[at * 2] - nowRed | (finalMax[at * 2] - nowRed) << 8
        | (finalMin[at * 2 + 1] - nowBlue) << 16 | (finalMax[at * 2 + 1] - nowBlue) << 24) >>> 0;
      scratch[7] = (((finalDiff[at * 2] - nowRed + nowBlue) & 255) | (((finalDiff[at * 2 + 1] - nowRed + nowBlue) & 255) << 8)) >>> 0;
      scratch[8] = finalAdv[at] << 27;
    }

    function pushRoot() {
      stack.length = 0;
      restore(rootFrame);
      if (rootEmpty === 0) {
        // 已经在终局阶段：直接查表
        settledFacts(mover);
        rootWords = scratch.slice();
        running = false;
        exact = true;
        return;
      }
      let slot;
      try {
        slot = openSlot();
      } catch (error) {
        if (error !== FULL) throw error;
        // 缓存里装满了之前几个局面的东西：清空了再放
        clear();
        retried = true;
        slot = openSlot();
      }
      if (flagTable[slot] === DONE) {
        rootWords = payload.slice(slot * WORDS, slot * WORDS + WORDS);
        running = false;
        exact = true;
        return;
      }
      stack.push({ ...rootFrame });
      running = true;
      exact = false;
      rootWords = null;
    }

    function start(next) {
      state = next;
      info = Game.analyze(state);
      let empty = 0;
      for (let b = 0; b < PER; b++) {
        let index = 0;
        for (let cell = 0; cell < PER; cell++) {
          const value = state.board[b * PER + cell];
          if (value) index += POW3[cell] * value;
          else empty++;
        }
        blocks[b] = index;
      }
      rootEmpty = empty;
      target = state.lastPos >= 0 && state.lastPos < REGULAR ? state.lastPos % PER : ANY;
      if (target !== ANY && emptyOf[blocks[target]] === 0) target = ANY;
      mover = info.turn;
      rootFrame = { blocks: blocks.slice(), target, mover, count: -1, next: 0, index: 0 };
      run = (run + 1) & 0xffff || 1;
      retried = false;
      sizeAtStart = size;
      rootWords = null;
      if (info.gameOver) {
        exact = true;
        running = false;
        stack.length = 0;
        return;
      }
      pushRoot();
    }

    /**
     * 算不动了：缓存里多半是之前几个局面的东西，清空重来一次；再不行就只给规则直接看得出的那部分。
     * 开始算之前缓存里本来就没有多少（不到容量的十六分之一）：是这一局自己的局面装不下，清空重来也是一样，不白算这一遍
     */
    function giveUp() {
      stack.length = 0;
      if (!retried && sizeAtStart > capacity / 16) {
        retried = true;
        clear();
        pushRoot();
      } else {
        running = false;
        exact = false;
      }
    }

    function step(limit) {
      while (running) {
        if (limit-- <= 0) return false;
        const depth = stack.length - 1;
        const frame = stack[depth];
        restore(frame);
        if (frame.count < 0) {
          frame.count = generate(depth);
          begin(depth);
          // 这个局面下终极宫格的局面（各宫格已确定的优势方生成的子）
          frame.index = 0;
          for (let b = 0; b < PER; b++) frame.index += POW3[b] * advOf[blocks[b]];
        }
        const base = depth * REGULAR;
        let descended = false;
        while (frame.next < frame.count) {
          const pos = moves[base + frame.next];
          const block = Math.floor(pos / PER);
          const from = blocks[block];
          const to = from + POW3[pos % PER] * mover;
          blocks[block] = to;
          // 这一下让下子的一方得的分：常规宫格里连成的线，加上这个宫格新确定的优势在终极宫格里的连线与加 2 分
          const after = frame.index + POW3[block] * (advOf[to] - advOf[from]);
          const gain = linesOf[to * 2 + mover - 1] - linesOf[from * 2 + mover - 1] + ultOf[after * 2 + mover - 1] - ultOf[frame.index * 2 + mover - 1];
          if (depth + 1 === rootEmpty) {
            // 这一下之后常规宫格就下满了
            finalFacts(after, 3 - mover);
            for (let b = 0; b < PER; b++) scratch[8] |= 1 << (3 * b + (advOf[blocks[b]] === RED ? 0 : advOf[blocks[b]] === BLUE ? 1 : 2));
            merge(depth, scratch, 0, pos, mover, gain);
            blocks[block] = from;
            frame.next++;
            continue;
          }
          // 这一下之后对方被限制在哪个宫格
          const sent = pos % PER === block ? to : blocks[pos % PER];
          target = emptyOf[sent] === 0 ? ANY : pos % PER;
          mover = 3 - mover;
          let slot;
          try {
            slot = openSlot();
          } catch (error) {
            if (error !== FULL) throw error;
            giveUp();
            descended = true;
            break;
          }
          if (flagTable[slot] === DONE) {
            merge(depth, payload, slot * WORDS, pos, 3 - mover, gain);
            restore(frame);
            frame.next++;
            continue;
          }
          // 这一种走法还没算：往下走。这一子先留着，回来时再并进来
          stack.push({ blocks: blocks.slice(), target, mover, count: -1, next: 0 });
          descended = true;
          break;
        }
        if (descended) continue;
        // 各种走法都并进来了：结果记下，回到上一层
        const slot = findSlot();
        for (let w = 0; w < WORDS; w++) payload[slot * WORDS + w] = total[depth * WORDS + w];
        flagTable[slot] = DONE;
        stack.pop();
        if (!stack.length) {
          running = false;
          exact = true;
          rootWords = payload.slice(slot * WORDS, slot * WORDS + WORDS);
        }
      }
      return true;
    }

    /**
     * 目前的结果：
     *   exact        之后所有能走到的局面是否都算过了
     *   winner       必然的结果（RED、BLUE、DRAW），还不能确定时为 null
     *   least        双方至少还能再得的分 [红, 蓝]（没有算完时是 [0, 0]）
     *   cells        每一格最后的子一定是谁的（RED、BLUE），还不一定的格子是 EMPTY
     *   advantages   每个宫格最后一定会成为谁的优势宫格（RED、BLUE），否则是 EMPTY
     *   actual       终极宫格里哪些子已经落实：终局阶段下上去的，或者它所在的常规宫格已经下满
     *   full         每个宫格是否已经下满
     */
    function facts() {
      const board = state.board;
      const out = {
        exact,
        winner: null,
        least: [0, 0],
        cells: board.slice(),
        advantages: info.advantages.slice(),
        actual: new Array(PER).fill(false),
        full: new Array(Game.BLOCKS).fill(false),
      };
      for (let b = 0; b < Game.BLOCKS; b++) out.full[b] = b < PER ? Game.isBlockFull(board, b) : info.gameOver;
      for (let b = 0; b < PER; b++) out.actual[b] = board[REGULAR + b] !== EMPTY || out.full[b];
      if (info.gameOver) out.winner = info.winner;
      if (!rootWords) {
        // 规则直接看得出的：优势一经确定就不会变，它生成的终极子也一定在
        for (let b = 0; b < PER; b++) out.cells[REGULAR + b] = board[REGULAR + b] || info.advantages[b];
        return out;
      }
      const words = rootWords;
      for (let pos = 0; pos < CELLS; pos++) {
        if (board[pos]) continue;
        const red = (words[pos >> 5] >> (pos & 31)) & 1;
        const blue = (words[3 + (pos >> 5)] >> (pos & 31)) & 1;
        out.cells[pos] = red === blue ? EMPTY : red ? RED : BLUE;
      }
      // 只有红方可能的才是“一定是红方的优势宫格”：对方不可能成为，不代表这一方一定会成为
      for (let b = 0; b < Game.BLOCKS; b++) {
        const mask = (words[8] >> (3 * b)) & 7;
        out.advantages[b] = mask === 1 ? RED : mask === 2 ? BLUE : EMPTY;
      }
      out.least = [words[6] & 255, (words[6] >>> 16) & 255];
      const shown = info.redScore - info.blueScore;
      const low = shown + ((words[7] << 24) >> 24);
      const high = shown + ((words[7] << 16) >> 24);
      out.winner = low > 0 ? RED : high < 0 ? BLUE : low === high ? DRAW : null;
      return out;
    }

    return {
      start,
      step,
      facts,
      get size() { return size; },
      get running() { return running; },
    };
  }

  /**
   * 已经实打实记在账上的分：常规宫格里的连线；终极宫格里三颗子都已落实的连线；终极宫格下满时的优势加 2 分。
   * 优势宫格提前确定时生成的终极子、它连成的线、提前确定的加分都还不算：它们是必然的，但还没有真的发生。
   */
  function solidScore(info, facts) {
    const out = [0, 0];
    for (let block = 0; block < PER; block++) {
      out[0] += Game.countLines(info.effective, block, RED);
      out[1] += Game.countLines(info.effective, block, BLUE);
    }
    for (let side = 0; side < 2; side++) {
      for (let index = 0; index < Game.LINES.length; index++) {
        if (Game.lineOwner(info.effective, REGULAR, index) !== side + 1) continue;
        // 连线上的三颗子都已落实才算
        if (Game.LINES[index].every((cell) => facts.actual[cell])) out[side] += POINTS;
      }
    }
    if (info.gameOver && info.advantages[Game.ULTIMATE_BLOCK]) {
      out[info.advantages[Game.ULTIMATE_BLOCK] - 1] += POINTS;
    }
    return out;
  }

  /** 必然至少还能再得的分：还没记在账上的那部分（提前确定的优势宫格已经带来的，加上之后无论怎么下都躲不开的） */
  function certainGain(info, facts) {
    const solid = solidScore(info, facts);
    return [
      Math.max(0, info.redScore - solid[0] + facts.least[0]),
      Math.max(0, info.blueScore - solid[1] + facts.least[1]),
    ];
  }

  return {
    createAnalyzer,
    solidScore,
    certainGain,
    emptyOf,
    linesOf,
    advOf,
    finalMin,
    finalMax,
    finalDiff,
    finalAdv,
    finalCells,
    ultOf,
    POW3,
    STATES,
  };
});
