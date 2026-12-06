const { screen } = require('electron');
const { SIZE_SLACK, centeredBounds, isHorizontal, rotatedBounds } = require('../src/layout.js');

/**
 * 把内容区调整为 width × height（另加 SIZE_SLACK 像素），返回窗口是否被改动。
 * 用 setContentSize()：它按实测边框换算外框，125% 缩放下内容区只比目标多 1~2 像素。
 * 建窗时 Electron 还拿不到真实边框，内容区会偏大，所以建窗后要校正一次。
 */
function fitContent(win, width, height) {
  if (!win || win.isDestroyed()) return false;
  const [contentWidth, contentHeight] = win.getContentSize();
  const close = (actual, expected) => actual >= expected && actual <= expected + SIZE_SLACK + 1;
  if (close(contentWidth, width) && close(contentHeight, height)) return false;
  win.setContentSize(width + SIZE_SLACK, height + SIZE_SLACK);
  return true;
}

/**
 * 把窗口（含标题栏和边框）整体移到 workArea 中央，不改尺寸。
 * BrowserWindow 的 x,y 是外框位置，按内容区居中建窗后，窗口底边会沉到任务栏下面。
 */
function centerWindow(win, workArea) {
  if (!win || win.isDestroyed()) return false;
  const outer = win.getBounds();
  const target = centeredBounds(outer, workArea);
  if (target.x === outer.x && target.y === outer.y) return false;
  win.setPosition(target.x, target.y);
  return true;
}

/**
 * 换边只在“横/竖”形状改变时调整窗口，尺寸才能保持不变。
 * viewport 是渲染进程实际看到的视口尺寸，格子大小以它为准
 * （getContentBounds() 与视口在非 100% 缩放下可能相差 1 像素）；不传则退回主进程量到的内容区。
 */
function rotateWindow(win, fromSide, toSide, viewport = null) {
  if (!win || win.isDestroyed() || fromSide === toSide) return;
  if (isHorizontal(fromSide) === isHorizontal(toSide)) return;
  if (win.isMaximized() || win.isMinimized() || win.isFullScreen()) return;

  const outer = win.getBounds();
  const content = win.getContentBounds();
  const workArea = screen.getDisplayMatching(outer).workArea;
  win.setBounds(rotatedBounds({ outer, content, viewport, side: fromSide, nextSide: toSide, workArea }));
}

module.exports = { fitContent, centerWindow, rotateWindow };
