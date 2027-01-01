/*
 * 棋盘的画布绘制（纯函数，不依赖界面）。
 * 浏览器中挂到 window.SuperWellRender，Node 中通过 module.exports 使用。
 *
 * scene 把局面和盖在它上面的标记换算成要画的图形（与尺寸无关），draw 把图形画到 canvas 2d 上。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game.js'));
  } else {
    root.SuperWellRender = factory(root.SuperWellChess);
  }
})(typeof self !== 'undefined' ? self : this, function (Game) {
  'use strict';

  // 宫格为 3×3 格，每格 50 个单位，边长 150
  const CELL = 50;
  const BLOCK = CELL * 3;
  // 半透明的程度（一套主题可以带别的值来，见 scene/draw 的 options）：预览（悬停的连锁反应、
  // 连锁里还没轮到闪烁的强制落子）、引导高亮与连标底色的底色、必然的结果（与预览的分得开）
  const OPACITIES = { preview: 0.55, guide: 0.24, certain: 0.4 };
  const PREVIEW_OPACITY = OPACITIES.preview;
  const GUIDE_OPACITY = OPACITIES.guide;
  const CERTAIN_OPACITY = OPACITIES.certain;
  // 粗细与半径，单位与格子同尺（一格 = CELL）：网格线、棋子（环）的粗细（双环的内环同粗）、棋子的半径、
  // 双环内环的半径、三连的连线（也是引导粗框的粗细）、绿框、优势边框向里外各伸的距离、
  // 画布在宫格区域外的留白（放得下伸出宫格的边框）
  const METRICS = { grid: 1, ring: 2, ringRadius: 15, innerRadius: 9, line: 3, borderReach: 1, frame: 3, margin: 4 };
  const RING = METRICS.ringRadius;
  const INNER = METRICS.innerRadius;
  const MARGIN = METRICS.margin;
  const DEFAULT_OPTIONS = { metrics: METRICS, opacities: OPACITIES };

  /**
   * 把局面与盖在它上面的标记换算成要画的图形：
   *   rings      棋子：{ block, index, side, alpha, double }，double 为真的是标出的那几手自己选的着（画成双环）
   *   lines      连线：{ block, index, side, alpha }
   *   borders    优势边框，按宫格序号排列，没有则为 null：{ side, alpha }
   *   frames     绿框围着的宫格序号
   *   boardFrame 是否在整个棋盘的外围画绿框
   *   previewFrames、previewBoardFrame   悬停预览的绿框（半透明）围着的宫格序号、是否围着整个棋盘，见下面的 after
   *   tint       要铺琥珀色底色的格子：标出的每一步自己选的着和它引起的连锁反应落子的那几格
   *   guide      规则引导的高亮（{ cells, blocks }，没有则不画）：要点的那几格、正在讲的宫格
   * marks 是盖在实际局面上的标记（{ move, alpha }）：悬停的连锁反应半透明显示，
   * 正在闪烁的强制落子亮着时 alpha 为 1，灭的那一拍为 0。
   * plays 是标出的几步（chain.js 的 streak：[{ move, chain }]）：结尾连着由同一方选的每一步，一步是自己选的着连同它引起的连锁反应。
   * 还没有谁下过子时为空的或 null。
   * 只有已落下的子才会画成双环，预览与闪烁的棋子不会。
   * 开局第一手哪里都能下，对局结束后无处落子，这两种情况不画绿框。
   * after 是悬停预览的那一步和它引起的连锁反应落完之后的局面（chain.js 的 after），没有或 null 时没有预览绿框：
   *   那时允许落子的宫格（或整个棋盘）另画一个半透明的绿框（previewFrames、previewBoardFrame，draw 按预览的不透明度画），
   *   现在的绿框照旧；两处重合时不另画。
 * certain 是必然的结果（certainty.js 的 facts），没有或 null 时什么都按已经落实的画：
 *   还没下、但最后一定是某一方的子，和这样的三子连成的线，半透明地画出来；
 *   提前确定的优势宫格，它的边框和生成的终极子也是必然的、还没落实的，半透明，宫格下满（终极宫格是对局结束）才不透明；
 *   由此连成的终极宫格里的线同样到三颗子都落实才不透明。
 * undo 是悔棋的预览（app.js 算出的），没有或 null 时没有：
 *   fade    要失效的内容：pos 是将消失的格子（含将消失的终极子）、lines 是将消失的连线（{ block, index, side }）、
 *           borders 是优势将要消失的宫格、tint 是将要撤销的琥珀色底色格子；这些都按 fadeAlpha 变淡
 *   after   悔棋之后的局面（Game.analyze 的结果）：那时允许落子的宫格（或整个棋盘）画半透明的预览绿框（与现在的绿框重合时不另画）
 *   last    悔棋之后最后一颗子的位置（连锁反应的最后一颗强制落子；没有连锁就是自己选的那一颗），半透明地画成双环；-1 时没有
 *   fadeAlpha 要失效的内容画成多不透明：悬停预览是 PREVIEW_OPACITY；悔棋进行中的闪烁，亮的那一拍是 1（照旧）、
 *             灭的那一拍是 0（不画）。本来就半透明的（必然的子、线、边框）不会因此变亮
 */
function scene(info, marks, guide = null, plays = null, certain = null, after = null, undo = null, options = DEFAULT_OPTIONS) {
    const opacities = options.opacities;
  const marked = plays || [];
  const rings = [];
  const lines = [];
  const borders = new Array(Game.BLOCKS).fill(null);
  const chosen = new Set(marked.map((play) => play.move));
  const facts = certain;
  // 悔棋预览里要失效的内容
  const fadePos = undo ? undo.fade.pos : null;
  const fadeLines = undo ? new Set(undo.fade.lines.map((line) => `${line.block}:${line.index}`)) : null;
  const fadeBorders = undo ? undo.fade.borders : null;
  const fadeTint = undo ? undo.fade.tint : null;
  // 要失效的内容画成多不透明
  const fadeAlpha = undo && undo.fadeAlpha !== undefined ? undo.fadeAlpha : opacities.preview;
  // 终极子落实了没有
  const settled = (index) => !facts || facts.actual[index];
  // 优势边框：宫格下满了才不透明
  const sure = (block) => (!facts || facts.full[block] ? 1 : opacities.certain);

    // 必然的子：还没下、但最后一定是某一方的格子
    if (facts) {
      for (let pos = 0; pos < Game.CELLS; pos++) {
        if (info.effective[pos] || !facts.cells[pos]) continue;
        rings.push({
          block: Math.floor(pos / Game.CELLS_PER_BLOCK),
          index: pos % Game.CELLS_PER_BLOCK,
          side: facts.cells[pos],
          alpha: opacities.certain,
          double: false,
        });
      }
    }

    for (const { move, alpha } of marks) {
      rings.push({
        block: Math.floor(move.pos / Game.CELLS_PER_BLOCK),
        index: move.pos % Game.CELLS_PER_BLOCK,
        side: move.side,
        alpha,
        double: false,
      });
      if (move.ultimateBlock >= 0) {
        rings.push({ block: Game.ULTIMATE_BLOCK, index: move.ultimateBlock, side: move.side, alpha, double: false });
        borders[move.ultimateBlock] = { side: move.side, alpha };
      }
      if (move.ultimateOwner !== Game.EMPTY) {
        borders[Game.ULTIMATE_BLOCK] = { side: move.ultimateOwner, alpha };
      }
      for (const line of move.lines) {
        lines.push({ block: line.block, index: line.index, side: move.side, alpha });
      }
    }

    for (let pos = 0; pos < Game.CELLS; pos++) {
      const side = info.effective[pos];
      if (side !== Game.EMPTY) {
        // 提前确定的优势宫格生成的终极子还没落实；悔棋时将要失效的子按 fadeAlpha 画（本来就半透明的不变亮）
        const unfixed = pos >= Game.REGULAR_CELLS && !settled(pos - Game.REGULAR_CELLS);
        const base = unfixed ? opacities.certain : 1;
        rings.push({
          block: Math.floor(pos / Game.CELLS_PER_BLOCK),
          index: pos % Game.CELLS_PER_BLOCK,
          side,
          alpha: fadePos && fadePos.has(pos) ? Math.min(base, fadeAlpha) : base,
          double: chosen.has(pos),
        });
      }
    }
    for (let block = 0; block < Game.BLOCKS; block++) {
      const base = block * Game.CELLS_PER_BLOCK;
      for (let index = 0; index < Game.LINES.length; index++) {
        const side = Game.lineOwner(info.effective, base, index);
        if (side !== Game.EMPTY) {
          // 终极宫格里的线：三颗子都落实了才不透明；悔棋时将要失效的线按 fadeAlpha 画
          const unfixed = block === Game.ULTIMATE_BLOCK && !Game.LINES[index].every((cell) => settled(cell));
          const faded = fadeLines && fadeLines.has(`${block}:${index}`);
          lines.push({ block, index, side, alpha: faded ? Math.min(unfixed ? opacities.certain : 1, fadeAlpha) : unfixed ? opacities.certain : 1 });
          continue;
        }
        // 还没连成、但这三格最后一定是同一方的子：必然的线
        const owner = facts ? facts.cells[base + Game.LINES[index][0]] : Game.EMPTY;
        if (owner !== Game.EMPTY && Game.LINES[index].every((cell) => facts.cells[base + cell] === owner)) {
          lines.push({ block, index, side: owner, alpha: opacities.certain });
        }
      }
      if (info.advantages[block] !== Game.EMPTY) {
        // 悔棋时优势将要消失的宫格，它的边框（和生成的终极子）按 fadeAlpha 画
        const faded = fadeBorders && fadeBorders.has(block);
        borders[block] = { side: info.advantages[block], alpha: faded ? Math.min(sure(block), fadeAlpha) : sure(block) };
      } else if (facts && facts.advantages[block] !== Game.EMPTY && !borders[block]) {
        // 规则还没有直接确定、但把之后的走法都算过之后知道一定会成为的优势宫格。
        // 悬停预览、闪烁正在这里生成终极子时，它的边框照旧是预览的
        borders[block] = { side: facts.advantages[block], alpha: opacities.certain };
      }
    }

    // 绿框始终围着允许落子的宫格，预览或闪烁的优势边框不挤掉它
    const frames = [];
    let boardFrame = false;
    if (!info.gameOver && info.placed > 0) {
      if (info.allowed === Game.ANY_BLOCK) boardFrame = true;
      else if (info.allowed >= 0) frames.push(info.allowed);
    }
    // 悬停预览的绿框：这一步和它引起的连锁反应落完之后允许落子的宫格（或整个棋盘），半透明；与现在的绿框重合时不另画。
    // 悔棋预览的绿框同理，用的是悔棋之后的局面（两者不会同时有）
    const previewFrames = [];
    let previewBoardFrame = false;
    const afterInfo = undo ? undo.after : after;
    if (afterInfo && !afterInfo.gameOver && afterInfo.placed > 0) {
      if (afterInfo.allowed === Game.ANY_BLOCK) previewBoardFrame = !boardFrame;
      else if (afterInfo.allowed >= 0 && !frames.includes(afterInfo.allowed)) previewFrames.push(afterInfo.allowed);
    }
    // 悔棋预览里“最后一子”（连锁反应的最后一颗强制落子）半透明地画成双环，画在它上面的实际棋子之上
    if (undo && undo.last >= 0 && info.effective[undo.last] !== Game.EMPTY) {
      rings.push({
        block: Math.floor(undo.last / Game.CELLS_PER_BLOCK),
        index: undo.last % Game.CELLS_PER_BLOCK,
        side: info.effective[undo.last],
        alpha: opacities.preview,
        double: true,
      });
    }
    return {
      rings,
      lines,
      borders,
      frames,
      boardFrame,
      previewFrames,
      previewBoardFrame,
      tint: marked.reduce((cells, play) => cells.concat(play.chain), []),
      // 悔棋预览里要撤销的琥珀色底色：画得比平时更淡
      tintFade: fadeTint ? [...fadeTint] : null,
      guide: guide ? { cells: guide.cells.slice(), blocks: guide.blocks.slice() } : null,
    };
  }

  /** 换算成整数设备像素 */
  const snap = (value, dpr) => Math.round(value * dpr) / dpr;
  /** 线宽取整到设备像素，至少 1 像素 */
  const thickness = (value, dpr) => Math.max(1, Math.round(value * dpr)) / dpr;

  /** 一条水平或竖直的线：两条边对齐像素边界，画出来不发虚 */
  function rule(ctx, x1, y1, x2, y2, width, dpr) {
    ctx.lineWidth = thickness(width, dpr);
    ctx.beginPath();
    if (x1 === x2) {
      const x = snap(x1 - width / 2, dpr) + ctx.lineWidth / 2;
      ctx.moveTo(x, y1);
      ctx.lineTo(x, y2);
    } else {
      const y = snap(y1 - width / 2, dpr) + ctx.lineWidth / 2;
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
    }
    ctx.stroke();
  }

  /**
   * 宫格外圈网格线的外缘围成的矩形（CSS 像素，落在设备像素边界上）：
   * 宫格左上角在 (x, y)，边长 size，网格线宽 line。取整与画网格时一致。
   * 绿框贴在它外面，优势边框压在它上面：三者以它为准，不会因为各自取整而错开一个像素。
   */
  function rim(x, y, size, line, dpr) {
    const width = thickness(line, dpr);
    return {
      left: snap(x, dpr),
      top: snap(y, dpr),
      right: snap(x + size - line, dpr) + width,
      bottom: snap(y + size - line, dpr) + width,
    };
  }

  /** 贴着 edge 的外侧画一圈线，线宽 lineWidth：内侧与 edge 的边重合 */
  function frameAround(ctx, edge, lineWidth, dpr) {
    const line = thickness(lineWidth, dpr);
    const half = line / 2;
    ctx.lineWidth = line;
    ctx.strokeRect(edge.left - half, edge.top - half, edge.right - edge.left + line, edge.bottom - edge.top + line);
  }

  /**
   * 优势边框：压在 edge 上，盖住宫格外圈的网格线，里外各超出 reach（至少 1 个设备像素）。
   * 半透明时（悬停预览）先把它底下的东西擦掉再画：透出来的只有页面背景，
   * 看起来就是不透明的边框调暗了，不会混进绿框、网格线的颜色。
   */
  function borderOn(ctx, edge, reach, dpr, alpha) {
    const out = thickness(reach, dpr);
    const width = edge.right - edge.left;
    const height = edge.bottom - edge.top;
    if (alpha < 1) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.rect(edge.left - out, edge.top - out, width + 2 * out, height + 2 * out);
      ctx.rect(edge.left + out, edge.top + out, width - 2 * out, height - 2 * out);
      ctx.fill('evenodd');
      ctx.restore();
    }
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2 * out;
    ctx.strokeRect(edge.left, edge.top, width, height);
  }

  /**
   * 规则引导的高亮，颜色是 colors.guide：宫格铺一层半透明的底色；
   * 格子铺底色，再在格子里面贴边画一圈粗框（不压网格线）。
   * 宫格整个高亮时，里面的格子只加框、不再叠一层底色。画在每个宫格的最后，盖在棋子、边框之上。
   */
  function highlight(ctx, guide, block, x, y, unit, scale, dpr, color, metrics, guideOpacity) {
    const index = (pos) => pos % Game.CELLS_PER_BLOCK;
    const spots = guide.cells.filter((pos) => Math.floor(pos / Game.CELLS_PER_BLOCK) === block);
    const whole = guide.blocks.includes(block);
    if (!spots.length && !whole) return;
    const side = BLOCK * scale;
    ctx.globalAlpha = guideOpacity;
    ctx.fillStyle = color;
    if (whole) ctx.fillRect(x, y, side, side);
    const line = thickness(metrics.line * scale, dpr);
    for (const pos of spots) {
      if (!whole) ctx.fillRect(x + (index(pos) % 3) * unit, y + Math.floor(index(pos) / 3) * unit, unit, unit);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = line;
    for (const pos of spots) {
      const left = x + (index(pos) % 3) * unit;
      const top = y + Math.floor(index(pos) / 3) * unit;
      ctx.strokeRect(left + line / 2, top + line / 2, unit - line, unit - line);
    }
  }

  /**
   * 把图形画到画布上。view：
   *   unit    一格的边长（CSS 像素）
   *   gap     棋盘上相邻宫格之间的间距（CSS 像素）
   *   margin  宫格区域距画布边缘的留白（CSS 像素）
   *   dpr     一个 CSS 像素对应的设备像素数
   *   blocks  这张画布上的宫格，按 3×3 排列：棋盘是 0~8，终极宫格只有 [9]
   * colors 以执子方的取值为键给出棋子颜色，另有 grid（网格）、green（绿框）与 guide（引导的高亮）。
   */
  function draw(ctx, scene, view, colors, options = DEFAULT_OPTIONS) {
    const { unit, gap, dpr, blocks } = view;
    const m = options.metrics;
    const opacities = options.opacities;
    const margin = view.margin;
    const scale = unit / CELL;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width / dpr, ctx.canvas.height / dpr);
    ctx.lineCap = 'butt';

    // 相邻宫格左上角之间的距离
    const stride = BLOCK * scale + gap;
    const cornerOf = (index) => ({ x: margin + (index % 3) * stride, y: margin + Math.floor(index / 3) * stride });

    // 可任意落子时，绿框画在整个棋盘的外围，内侧贴着棋盘最外圈的网格线（只画在放着 9 个宫格的那块画布上）。
    // 先画它：边上宫格的优势边框要盖在它上面。悬停预览的绿框（这一步落完之后可以任意落子）也画在这里，半透明
    if ((scene.boardFrame || scene.previewBoardFrame) && blocks.length > 1) {
      const rimOf = (index) => {
        const at = cornerOf(index);
        return rim(at.x, at.y, BLOCK * scale, m.grid * scale, dpr);
      };
      const [topLeft, topRight, bottomLeft] = [0, 2, 6].map(rimOf);
      ctx.globalAlpha = scene.boardFrame ? 1 : opacities.preview;
      ctx.strokeStyle = colors.green;
      frameAround(ctx, { left: topLeft.left, top: topLeft.top, right: topRight.right, bottom: bottomLeft.bottom }, m.frame * scale, dpr);
    }

    blocks.forEach((block, index) => {
      const { x, y } = cornerOf(index);

      // 上一个宫格最后画的东西（悬停预览的棋子、连线）可能留着半透明，网格总是不透明
      ctx.globalAlpha = 1;
      // 网格：外圈贴在宫格边线内侧，与相邻宫格各画各的
      ctx.strokeStyle = colors.grid;
      for (let i = 0; i <= 3; i++) {
        const at = (i * CELL + (i === 3 ? -0.5 : 0.5)) * scale;
        rule(ctx, x + at, y, x + at, y + BLOCK * scale, m.grid * scale, dpr);
        rule(ctx, x, y + at, x + BLOCK * scale, y + at, m.grid * scale, dpr);
      }

      for (const ring of scene.rings) {
        if (ring.block !== block || ring.alpha <= 0) continue;
        ctx.globalAlpha = ring.alpha;
        ctx.strokeStyle = colors[ring.side];
        ctx.lineWidth = m.ring * scale;
        ctx.beginPath();
        ctx.arc(
          x + (ring.index % 3 + 0.5) * unit,
          y + (Math.floor(ring.index / 3) + 0.5) * unit,
          m.ringRadius * scale,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        // 标出的自己选的着是双环：在环的里面再画一圈。其余的子都是单环，一眼看得出刚下在哪几格
        if (ring.double) {
          ctx.beginPath();
          ctx.arc(
            x + (ring.index % 3 + 0.5) * unit,
            y + (Math.floor(ring.index / 3) + 0.5) * unit,
            m.innerRadius * scale,
            0,
            Math.PI * 2,
          );
          ctx.stroke();
        }
      }

      for (const line of scene.lines) {
        if (line.block !== block || line.alpha <= 0) continue;
        // 横线贯通一行棋子的中心，竖线贯通一列
        const first = Game.LINES[line.index][0];
        const horizontal = Game.LINES[line.index][1] === first + 1;
        const at = (horizontal ? Math.floor(first / 3) : first) * unit + unit / 2;
        ctx.globalAlpha = line.alpha;
        ctx.strokeStyle = colors[line.side];
        if (horizontal) rule(ctx, x, y + at, x + BLOCK * scale, y + at, m.line * scale, dpr);
        else rule(ctx, x + at, y, x + at, y + BLOCK * scale, m.line * scale, dpr);
      }

      // 绿框 3 宽，贴在宫格外圈网格线的外侧，内侧与网格线的外缘重合。悬停预览的绿框（这一步落完之后允许落子的宫格）同一位置，半透明
      const edge = rim(x, y, BLOCK * scale, m.grid * scale, dpr);
      if (scene.frames.includes(block) || (scene.previewFrames || []).includes(block)) {
        ctx.globalAlpha = scene.frames.includes(block) ? 1 : opacities.preview;
        ctx.strokeStyle = colors.green;
        frameAround(ctx, edge, m.frame * scale, dpr);
      }
      // 优势边框压在宫格外圈的网格线上，里外各超出 1，有没有绿框都在同一位置。
      // 画在绿框之后，盖住绿框最里侧的 1：绿框与优势边框（含预览、闪烁的）都看得见
      const border = scene.borders[block];
      if (border && border.alpha > 0) {
        ctx.strokeStyle = colors[border.side];
        borderOn(ctx, edge, m.borderReach * scale, dpr, border.alpha);
      }

      // 标出的每一步：自己选的着和它引起的连锁反应落子的格子铺一层琥珀色的底色，盖在棋子、边框之上。
      // 悔棋预览里要撤销的底色（scene.tintFade）画得比平时更淡
      const tinted = (scene.tint || []).filter((pos) => Math.floor(pos / Game.CELLS_PER_BLOCK) === block);
      const fading = scene.tintFade ? new Set(scene.tintFade) : null;
      if (tinted.length) {
        ctx.fillStyle = colors.guide;
        for (const pos of tinted) {
          ctx.globalAlpha = fading && fading.has(pos) ? opacities.guide * opacities.preview : opacities.guide;
          const index = pos % Game.CELLS_PER_BLOCK;
          ctx.fillRect(x + (index % 3) * unit, y + Math.floor(index / 3) * unit, unit, unit);
        }
        ctx.globalAlpha = 1;
      }

      if (scene.guide) highlight(ctx, scene.guide, block, x, y, unit, scale, dpr, colors.guide, m, opacities.guide);
    });
    ctx.globalAlpha = 1;
  }

  return {
    CELL,
    BLOCK,
    RING,
    INNER,
    PREVIEW_OPACITY,
    GUIDE_OPACITY,
    CERTAIN_OPACITY,
    MARGIN,
    METRICS,
    OPACITIES,
    DEFAULT_OPTIONS,
    scene,
    draw,
  };
});
