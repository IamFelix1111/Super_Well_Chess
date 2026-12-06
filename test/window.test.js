const test = require('node:test');
const assert = require('node:assert/strict');
const { fitContent, centerWindow } = require('../electron/window.js');

/** 模拟一个窗口：边框固定，内容区尺寸由 setContentSize 改变，外框跟着变 */
function fakeWindow(content, frame = { width: 14, height: 37 }) {
  const win = {
    content: { ...content },
    position: { x: 10, y: 20 },
    frame,
    resizes: 0,
    moves: [],
    isDestroyed: () => false,
    getContentSize: () => [win.content.width, win.content.height],
    setContentSize: (width, height) => {
      win.resizes += 1;
      win.content = { width, height };
    },
    getBounds: () => ({
      x: win.position.x,
      y: win.position.y,
      width: win.content.width + frame.width,
      height: win.content.height + frame.height,
    }),
    setPosition: (x, y) => {
      win.moves.push([x, y]);
      win.position = { x, y };
    },
  };
  return win;
}

test('fitContent 把建窗时偏大的内容区重设到目标尺寸（多要 1 像素取整余量）', () => {
  // 建窗时 Electron 还不知道真实边框，按估算边框换算：想要 555×774 的内容区，却得到了 560×781
  const win = fakeWindow({ width: 560, height: 781 });
  assert.equal(fitContent(win, 555, 774), true);
  assert.deepEqual(win.getContentSize(), [556, 775]);

  // 已经贴合时不再改动
  assert.equal(fitContent(win, 555, 774), false);
  assert.equal(win.resizes, 1);
});

test('fitContent 容忍取整带来的余量（至多 2 像素），但内容区偏大或偏小时仍会校正', () => {
  const snug = fakeWindow({ width: 557, height: 776 });
  assert.equal(fitContent(snug, 555, 774), false);
  assert.equal(snug.resizes, 0);

  const wide = fakeWindow({ width: 558, height: 776 });
  assert.equal(fitContent(wide, 555, 774), true);
  assert.deepEqual(wide.getContentSize(), [556, 775]);

  const short = fakeWindow({ width: 555, height: 773 });
  assert.equal(fitContent(short, 555, 774), true);
  assert.deepEqual(short.getContentSize(), [556, 775]);
});

test('fitContent 在窗口不存在或已销毁时什么都不做', () => {
  assert.equal(fitContent(null, 555, 774), false);
  const destroyed = fakeWindow({ width: 560, height: 781 });
  destroyed.isDestroyed = () => true;
  assert.equal(fitContent(destroyed, 555, 774), false);
  assert.equal(destroyed.resizes, 0);
});

test('centerWindow 连边框一起居中到工作区内，只移动不改尺寸', () => {
  const workArea = { x: 0, y: 0, width: 1536, height: 824 };
  // 按内容区 (555×774) 居中建窗：外框 570×815 的底边在 840，沉到了 824 高的任务栏上面
  const win = fakeWindow({ width: 556, height: 776 }, { width: 14, height: 39 });
  win.position = { x: 491, y: 25 };
  assert.equal(centerWindow(win, workArea), true);
  assert.deepEqual(win.getBounds(), { x: 483, y: 5, width: 570, height: 815 });
  assert.ok(483 + 570 <= workArea.width && 5 + 815 <= workArea.height);
  assert.equal(win.resizes, 0);

  // 已经居中时不动
  assert.equal(centerWindow(win, workArea), false);
  assert.equal(win.moves.length, 1);
});

test('centerWindow 在窗口不存在或已销毁时什么都不做', () => {
  const workArea = { x: 0, y: 0, width: 1536, height: 824 };
  assert.equal(centerWindow(null, workArea), false);
  const destroyed = fakeWindow({ width: 556, height: 776 }, { width: 14, height: 39 });
  destroyed.isDestroyed = () => true;
  assert.equal(centerWindow(destroyed, workArea), false);
  assert.equal(destroyed.moves.length, 0);
});
