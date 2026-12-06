const test = require('node:test');
const assert = require('node:assert/strict');
const { readViewport } = require('../electron/ipc.js');

/** 模拟一个内容区为 752×635 的窗口：渲染进程按脚本依次回报视口（最后一项一直重复），'throw' 表示读取失败 */
function fakeWindow(snapshots, contentSize = [752, 635]) {
  let reads = 0;
  return {
    reads: () => reads,
    isDestroyed: () => false,
    getContentSize: () => contentSize,
    webContents: {
      executeJavaScript: async () => {
        const snapshot = snapshots[Math.min(reads, snapshots.length - 1)];
        reads += 1;
        if (snapshot === 'throw') throw new Error('Render frame was disposed before a call');
        return snapshot;
      },
    },
  };
}

test('readViewport 返回与窗口内容区一致的视口尺寸', async () => {
  const win = fakeWindow([[752, 635]]);
  assert.deepEqual(await readViewport(win), { width: 752, height: 635 });
  assert.equal(win.reads(), 1);

  // 非 100% 缩放下视口可能比内容区多 1 像素，仍算一致
  const near = fakeWindow([[753, 636]]);
  assert.deepEqual(await readViewport(near), { width: 753, height: 636 });
  assert.equal(near.reads(), 1);
});

test('readViewport 等渲染进程处理完上一次尺寸变化再读，不用过期的视口', async () => {
  // 刚从 736×598 转成 752×635：第一次读到的还是旧视口，第二次才是当前的
  const win = fakeWindow([[736, 598], [752, 635]]);
  assert.deepEqual(await readViewport(win, { timeoutMs: 1000, pollMs: 1 }), { width: 752, height: 635 });
  assert.equal(win.reads(), 2);
});

test('readViewport 在窗口不存在、已销毁、读不到或一直对不上时返回 null', async () => {
  assert.equal(await readViewport(null), null);

  const destroyed = fakeWindow([[752, 635]]);
  destroyed.isDestroyed = () => true;
  assert.equal(await readViewport(destroyed), null);
  assert.equal(destroyed.reads(), 0);

  const failing = fakeWindow(['throw']);
  assert.equal(await readViewport(failing, { timeoutMs: 1000 }), null);
  assert.equal(failing.reads(), 1);

  const stale = fakeWindow([[736, 598]]);
  assert.equal(await readViewport(stale, { timeoutMs: 15, pollMs: 5 }), null);
  assert.ok(stale.reads() >= 2);
});
