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

  // 宫格为 3×3 格，每格 50 个单位，边长 150；棋子是半径 15 的环
  const CELL = 50;
  const BLOCK = CELL * 3;
  const RING = 15;
  // 预览（悬停的连锁反应、连锁里还没轮到闪烁的强制落子）的半透明程度
  const PREVIEW_OPACITY = 0.55;
  // 画布比它画的宫格（或棋盘）四周各宽出这么多单位，放得下超出的边框
  const MARGIN = 4;

  /**
   * 把局面与盖在它上面的标记换算成要画的图形：
   *   rings      棋子：{ block, index, side, alpha }
   *   lines      连线：{ block, index, side, alpha }
   *   borders    优势边框，按宫格序号排列，没有则为 null：{ side, alpha }
   *   frames     绿框围着的宫格序号
   *   boardFrame 是否在整个棋盘的外围画绿框
   * marks 是盖在实际局面上的标记（{ move, alpha }）：悬停的连锁反应半透明显示，
   * 正在闪烁的强制落子亮着时 alpha 为 1，灭的那一拍为 0。
   * 开局第一手哪里都能下，对局结束后无处落子，这两种情况不画绿框。
   */
  function scene(info, marks) {
    const rings = [];
    const lines = [];
    const borders = new Array(Game.BLOCKS).fill(null);

    for (const { move, alpha } of marks) {
      rings.push({
        block: Math.floor(move.pos / Game.CELLS_PER_BLOCK),
        index: move.pos % Game.CELLS_PER_BLOCK,
        side: move.side,
        alpha,
      });
      if (move.ultimateBlock >= 0) {
        rings.push({ block: Game.ULTIMATE_BLOCK, index: move.ultimateBlock, side: move.side, alpha });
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
        rings.push({
          block: Math.floor(pos / Game.CELLS_PER_BLOCK),
          index: pos % Game.CELLS_PER_BLOCK,
          side,
          alpha: 1,
        });
      }
    }
    for (let block = 0; block < Game.BLOCKS; block++) {
      for (let index = 0; index < Game.LINES.length; index++) {
        const side = Game.lineOwner(info.effective, block * Game.CELLS_PER_BLOCK, index);
        if (side !== Game.EMPTY) lines.push({ block, index, side, alpha: 1 });
      }
      if (info.advantages[block] !== Game.EMPTY) {
        borders[block] = { side: info.advantages[block], alpha: 1 };
      }
    }

    // 绿框始终围着允许落子的宫格，预览或闪烁的优势边框不挤掉它
    const frames = [];
    let boardFrame = false;
    if (!info.gameOver && info.placed > 0) {
      if (info.allowed === Game.ANY_BLOCK) boardFrame = true;
      else if (info.allowed >= 0) frames.push(info.allowed);
    }
    return { rings, lines, borders, frames, boardFrame };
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
   * 一个方框：边线宽 lineWidth，中心线在方框（x, y, width, height）的边线之外 outset 处，
   * 四条边都往外扩。边线的内外缘都对齐像素边界。返回边线内缘围成的矩形。
   */
  function box(ctx, x, y, width, height, outset, lineWidth, dpr) {
    ctx.lineWidth = thickness(lineWidth, dpr);
    const half = ctx.lineWidth / 2;
    const left = snap(x - outset - half, dpr) + half;
    const top = snap(y - outset - half, dpr) + half;
    const right = snap(x + width + outset + half, dpr) - half;
    const bottom = snap(y + height + outset + half, dpr) - half;
    ctx.strokeRect(left, top, right - left, bottom - top);
    return { left: left + half, top: top + half, right: right - half, bottom: bottom - half };
  }

  /** 沿着 inside 的四条边向内侧画一圈边线，外缘贴着 inside（它的四边已对齐像素边界） */
  function band(ctx, inside, lineWidth, dpr) {
    ctx.lineWidth = thickness(lineWidth, dpr);
    const half = ctx.lineWidth / 2;
    ctx.strokeRect(inside.left + half, inside.top + half, inside.right - inside.left - 2 * half, inside.bottom - inside.top - 2 * half);
  }

  /**
   * 把图形画到画布上。view：
   *   unit    一格的边长（CSS 像素）
   *   gap     棋盘上相邻宫格之间的间距（CSS 像素）
   *   margin  宫格区域距画布边缘的留白（CSS 像素）
   *   dpr     一个 CSS 像素对应的设备像素数
   *   blocks  这张画布上的宫格，按 3×3 排列：棋盘是 0~8，终极宫格只有 [9]
   * colors 以执子方的取值为键给出棋子颜色，另有 grid（网格）与 green（绿框）。
   */
  function draw(ctx, scene, view, colors) {
    const { unit, gap, margin, dpr, blocks } = view;
    const scale = unit / CELL;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width / dpr, ctx.canvas.height / dpr);
    ctx.lineCap = 'butt';

    // 相邻宫格左上角之间的距离
    const stride = BLOCK * scale + gap;
    blocks.forEach((block, index) => {
      const x = margin + (index % 3) * stride;
      const y = margin + Math.floor(index / 3) * stride;

      // 上一个宫格最后画的东西（悬停预览的棋子、连线）可能留着半透明，网格总是不透明
      ctx.globalAlpha = 1;
      // 网格：外圈贴在宫格边线内侧，与相邻宫格各画各的
      ctx.strokeStyle = colors.grid;
      for (let i = 0; i <= 3; i++) {
        const at = (i * CELL + (i === 3 ? -0.5 : 0.5)) * scale;
        rule(ctx, x + at, y, x + at, y + BLOCK * scale, scale, dpr);
        rule(ctx, x, y + at, x + BLOCK * scale, y + at, scale, dpr);
      }

      for (const ring of scene.rings) {
        if (ring.block !== block || ring.alpha <= 0) continue;
        ctx.globalAlpha = ring.alpha;
        ctx.strokeStyle = colors[ring.side];
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.arc(
          x + (ring.index % 3 + 0.5) * unit,
          y + (Math.floor(ring.index / 3) + 0.5) * unit,
          RING * scale,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }

      for (const line of scene.lines) {
        if (line.block !== block || line.alpha <= 0) continue;
        // 横线贯通一行棋子的中心，竖线贯通一列
        const first = Game.LINES[line.index][0];
        const horizontal = Game.LINES[line.index][1] === first + 1;
        const at = (horizontal ? Math.floor(first / 3) : first) * unit + unit / 2;
        ctx.globalAlpha = line.alpha;
        ctx.strokeStyle = colors[line.side];
        if (horizontal) rule(ctx, x, y + at, x + BLOCK * scale, y + at, 3 * scale, dpr);
        else rule(ctx, x + at, y, x + at, y + BLOCK * scale, 3 * scale, dpr);
      }

      // 绿框 3 宽，外沿超出宫格 2。优势边框 2 宽：没有绿框时压在宫格边线上，内外各超出 1；
      // 有绿框时紧贴在绿框的内侧，这样绿框与优势边框（含预览、闪烁的）都看得见，谁也不挤掉谁
      const framed = scene.frames.includes(block);
      let inside = { left: x, top: y, right: x + BLOCK * scale, bottom: y + BLOCK * scale };
      if (framed) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colors.green;
        inside = box(ctx, x, y, BLOCK * scale, BLOCK * scale, 0.5 * scale, 3 * scale, dpr);
      }
      const border = scene.borders[block];
      if (border && border.alpha > 0) {
        ctx.globalAlpha = border.alpha;
        ctx.strokeStyle = colors[border.side];
        if (framed) band(ctx, inside, 2 * scale, dpr);
        else box(ctx, x, y, BLOCK * scale, BLOCK * scale, 0, 2 * scale, dpr);
      }
    });

    // 可任意落子时，绿框画在整个棋盘的外围（只画在放着 9 个宫格的那块画布上）
    if (scene.boardFrame && blocks.length > 1) {
      const span = 3 * BLOCK * scale + 2 * gap;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.green;
      box(ctx, margin, margin, span, span, 0.5 * scale, 3 * scale, dpr);
    }
    ctx.globalAlpha = 1;
  }

  return {
    CELL,
    BLOCK,
    RING,
    PREVIEW_OPACITY,
    MARGIN,
    scene,
    draw,
  };
});
