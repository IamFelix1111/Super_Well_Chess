/*
 * 窗口与舞台的几何计算（纯函数）。
 * 主进程用它决定窗口尺寸，渲染进程用它决定格子大小，单元测试同时覆盖两者。
 *
 * 计量单位 u = 一个格子的边长（CSS 像素）。宫格为 3u × 3u。
 * 终极宫格与信息区位于棋盘的 top / right / bottom / left 一侧。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SuperWellLayout = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SIDES = ['top', 'right', 'bottom', 'left'];
  const BASE_UNIT = 60;
  const MIN_UNIT = 24;
  // 规则引导的面板占去一行时允许的最小格子：桌面版最小的窗口（加上矮窗口里的面板）连 24 都放不下，
  // 这时再小一点也比让棋盘出滚动条好
  const PANEL_MIN_UNIT = 18;
  const MAX_UNIT = 240;
  const TOOLBAR_HEIGHT = 40;
  const SCREEN_MARGIN = 24;
  // 按目标内容区换算窗口外框时多要的像素：DIP 与物理像素互相取整时可能向下少 1 像素，
  // 不多要的话内容区会比目标小 1 像素，格子随之缩小
  const SIZE_SLACK = 1;
  const GAP_RATIO = 0.8;
  const MARGIN_RATIO = 0.6;
  // 终极宫格与普通宫格之比（现在是 1：一样大，将来可能更大）；它与棋盘的间距之比（现在与宫格之间的间距相同）
  const ULTIMATE_SCALE = 1;
  const ULTIMATE_GAP_RATIO = 0.8;

  /** 补全一套布局比例（来自主题，见 theme.js）：缺的用这里的默认值 */
  function ratiosOf(ratios) {
    const own = ratios || {};
    const ultimate = own.ultimate || {};
    return {
      gapRatio: own.gapRatio !== undefined ? own.gapRatio : GAP_RATIO,
      marginRatio: own.marginRatio !== undefined ? own.marginRatio : MARGIN_RATIO,
      ultimate: {
        scale: ultimate.scale !== undefined ? ultimate.scale : ULTIMATE_SCALE,
        gapRatio: ultimate.gapRatio !== undefined ? ultimate.gapRatio : ULTIMATE_GAP_RATIO,
      },
    };
  }

  function assertSide(side) {
    if (!SIDES.includes(side)) throw new RangeError(`unknown side: ${side}`);
  }

  /** 顺时针旋转后的下一侧：上 → 右 → 下 → 左 */
  function nextSide(side) {
    assertSide(side);
    return SIDES[(SIDES.indexOf(side) + 1) % SIDES.length];
  }

  /** 信息区在左右两侧时，舞台是“宽”的 */
  function isHorizontal(side) {
    return side === 'left' || side === 'right';
  }

  /** 舞台在横向、纵向上各占多少个格子宽 */
  function gridShape(side) {
    return isHorizontal(side) ? { cols: 12, rows: 9 } : { cols: 9, rows: 12 };
  }

  /** 终极宫格与棋盘之间多出来的间距（它的间距之比与宫格之间的不同时为正） */
  function ufaceOf(ratios) {
    return Math.round(ratios.ultimate.gapRatio * 1000 - ratios.gapRatio * 1000) / 1000;
  }

  function spacing(unit, ratios) {
    const r = ratiosOf(ratios);
    return { gap: Math.round(unit * r.gapRatio), ugap: Math.round(unit * r.ultimate.gapRatio), margin: Math.round(unit * r.marginRatio) };
  }

  /** 舞台为容纳该格子大小所需的尺寸（棋盘区域，不含顶部工具栏） */
  function areaSize(side, unit, ratios) {
    assertSide(side);
    const { cols, rows } = gridShape(side);
    const { gap, margin } = spacing(unit, ratios);
    const uface = ufaceOf(ratiosOf(ratios)) * unit;
    return {
      width: cols * unit + (cols / 3 - 1) * gap + 2 * margin + (isHorizontal(side) ? uface : 0),
      height: rows * unit + (rows / 3 - 1) * gap + 2 * margin + (isHorizontal(side) ? 0 : uface),
    };
  }

  /** 窗口内容区尺寸 = 棋盘区域 + 工具栏 */
  function contentSize(side, unit) {
    const area = areaSize(side, unit);
    return { width: area.width, height: area.height + TOOLBAR_HEIGHT };
  }

  /**
   * 在给定窗口内容区尺寸（含工具栏）下能放下的最大整数格子大小。
   * extra 是被别的栏占去的高度（规则引导的面板），格子按剩下的地方算，最小可以到 PANEL_MIN_UNIT。
   */
  function unitFor(side, width, height, extra = 0, ratios) {
    const { cols, rows } = gridShape(side);
    const r = ratiosOf(ratios);
    const availableWidth = Math.max(0, width);
    const availableHeight = Math.max(0, height - TOOLBAR_HEIGHT - Math.max(0, extra));
    const estimate = Math.floor(Math.min(
      availableWidth / (cols + r.gapRatio * (cols / 3 - 1) + 2 * r.marginRatio + (isHorizontal(side) ? ufaceOf(r) : 0)),
      availableHeight / (rows + r.gapRatio * (rows / 3 - 1) + 2 * r.marginRatio + (isHorizontal(side) ? 0 : ufaceOf(r))),
    ));
    const fits = (unit) => {
      const area = areaSize(side, unit, r);
      return area.width <= availableWidth && area.height <= availableHeight;
    };

    const floor = extra > 0 ? PANEL_MIN_UNIT : MIN_UNIT;
    let unit = Math.max(floor, Math.min(MAX_UNIT, estimate));
    while (unit > floor && !fits(unit)) unit -= 1;
    while (unit < MAX_UNIT && fits(unit + 1)) unit += 1;
    return unit;
  }

  /**
   * 首次启动的窗口位置与内容区尺寸，显示在 workArea 内。
   * x/y 是内容区居中时的位置，只用作建窗的初始位置：BrowserWindow 的 x/y 其实是外框位置，
   * 建窗后还要用 centeredBounds() 把整个窗口（含边框）重新居中。
   */
  function defaultSize(side, workArea) {
    const unit = Math.min(
      BASE_UNIT,
      unitFor(side, workArea.width - 2 * SCREEN_MARGIN, workArea.height - 2 * SCREEN_MARGIN),
    );
    const size = contentSize(side, unit);
    return {
      x: Math.round(workArea.x + (workArea.width - size.width) / 2),
      y: Math.round(workArea.y + (workArea.height - size.height) / 2),
      width: size.width,
      height: size.height,
    };
  }

  /**
   * 终极宫格换边后的窗口位置：保持格子大小不变，
   * 在原窗口中心附近按新的舞台形状调整宽高，并限制在 workArea 内。
   * 新形状在 workArea 内放不下时窗口贴满工作区，格子随之缩小，
   * 没受限的那一边按缩小后的格子收紧。
   * viewport 是渲染进程实际看到的视口尺寸，格子大小以它为准；不传则用 content。
   */
  function rotatedBounds({ outer, content, viewport = content, side, nextSide, workArea }) {
    const unit = unitFor(side, viewport.width, viewport.height);
    const target = contentSize(nextSide, unit);
    const frameWidth = Math.max(0, outer.width - content.width);
    const frameHeight = Math.max(0, outer.height - content.height);
    const fullWidth = target.width + frameWidth + SIZE_SLACK;
    const fullHeight = target.height + frameHeight + SIZE_SLACK;
    let width = Math.min(fullWidth, workArea.width);
    let height = Math.min(fullHeight, workArea.height);
    if (width < fullWidth || height < fullHeight) {
      // 渲染进程会把格子缩到截短后的内容区能放下的最大值
      const shrunk = unitFor(nextSide, width - frameWidth, height - frameHeight);
      const tight = contentSize(nextSide, shrunk);
      if (width >= fullWidth) width = Math.min(width, tight.width + frameWidth + SIZE_SLACK);
      if (height >= fullHeight) height = Math.min(height, tight.height + frameHeight + SIZE_SLACK);
    }
    const centerX = outer.x + outer.width / 2;
    const centerY = outer.y + outer.height / 2;
    const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

    return {
      x: Math.round(clamp(centerX - width / 2, workArea.x, workArea.x + workArea.width - width)),
      y: Math.round(clamp(centerY - height / 2, workArea.y, workArea.y + workArea.height - height)),
      width,
      height,
    };
  }

  /**
   * 窗口外框（含标题栏和边框）在 workArea 内居中后的位置，尺寸不变。
   * 外框比 workArea 还大时左上角贴齐 workArea，保证标题栏可见。
   */
  function centeredBounds(outer, workArea) {
    return {
      x: Math.round(workArea.x + Math.max(0, workArea.width - outer.width) / 2),
      y: Math.round(workArea.y + Math.max(0, workArea.height - outer.height) / 2),
      width: outer.width,
      height: outer.height,
    };
  }

  return {
    SIDES,
    BASE_UNIT,
    MIN_UNIT,
    PANEL_MIN_UNIT,
    MAX_UNIT,
    TOOLBAR_HEIGHT,
    SCREEN_MARGIN,
    SIZE_SLACK,
    GAP_RATIO,
    MARGIN_RATIO,
    ULTIMATE_SCALE,
    ULTIMATE_GAP_RATIO,
    nextSide,
    isHorizontal,
    gridShape,
    spacing,
    areaSize,
    contentSize,
    unitFor,
    defaultSize,
    rotatedBounds,
    centeredBounds,
  };
});
