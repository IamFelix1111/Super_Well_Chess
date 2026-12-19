const test = require('node:test');
const assert = require('node:assert/strict');
const Layout = require('../src/layout.js');

test('旋转顺序为 上 → 右 → 下 → 左 → 上', () => {
  const seen = ['top'];
  for (let i = 0; i < 4; i++) seen.push(Layout.nextSide(seen[seen.length - 1]));
  assert.deepEqual(seen, ['top', 'right', 'bottom', 'left', 'top']);
  assert.throws(() => Layout.nextSide('middle'), RangeError);
});

test('信息区在左右两侧时舞台为横向，在上下时为纵向', () => {
  assert.deepEqual(Layout.gridShape('top'), { cols: 9, rows: 12 });
  assert.deepEqual(Layout.gridShape('bottom'), { cols: 9, rows: 12 });
  assert.deepEqual(Layout.gridShape('left'), { cols: 12, rows: 9 });
  assert.deepEqual(Layout.gridShape('right'), { cols: 12, rows: 9 });
  assert.equal(Layout.isHorizontal('left'), true);
  assert.equal(Layout.isHorizontal('top'), false);
});

test('格子 60px 时各侧的内容区尺寸', () => {
  // 纵向：宽 9 格 + 2 道间距，高 12 格 + 3 道间距；横向相反
  assert.deepEqual(Layout.areaSize('top', 60), { width: 708, height: 936 });
  assert.deepEqual(Layout.contentSize('top', 60), { width: 708, height: 976 });
  assert.deepEqual(Layout.contentSize('bottom', 60), { width: 708, height: 976 });
  assert.deepEqual(Layout.contentSize('right', 60), { width: 936, height: 748 });
  assert.deepEqual(Layout.contentSize('left', 60), { width: 936, height: 748 });
});

test('unitFor 给出能放下的最大格子，再大 1 就放不下', () => {
  const sizes = [[400, 460], [555, 774], [708, 976], [936, 748], [1920, 1040], [1366, 700], [500, 500], [2500, 1400]];
  for (const side of Layout.SIDES) {
    for (const [width, height] of sizes) {
      const unit = Layout.unitFor(side, width, height);
      const size = Layout.contentSize(side, unit);
      assert.ok(size.width <= width && size.height <= height, `${side} ${width}x${height}: ${unit} 放不下`);
      const bigger = Layout.contentSize(side, unit + 1);
      if (unit < Layout.MAX_UNIT) {
        assert.ok(bigger.width > width || bigger.height > height, `${side} ${width}x${height}: ${unit + 1} 也能放下`);
      }
    }
  }
});

test('窗口太小时格子保持最小值 24，不小于 0', () => {
  for (const side of Layout.SIDES) {
    assert.equal(Layout.unitFor(side, 0, 0), Layout.MIN_UNIT);
    assert.equal(Layout.unitFor(side, 10, 10), Layout.MIN_UNIT);
    assert.ok(Layout.unitFor(side, 100000, 100000) <= Layout.MAX_UNIT);
    assert.equal(Layout.unitFor(side, 100000, 100000, 0), Layout.unitFor(side, 100000, 100000));
    // 面板比窗口还高：剩余高度当作 0
    assert.equal(Layout.unitFor(side, 0, 0, 148), Layout.PANEL_MIN_UNIT);
    assert.equal(Layout.unitFor(side, 708, 976, 5000), Layout.PANEL_MIN_UNIT);
  }
});

test('unitFor 的 extra 是被别的栏占去的高度（规则引导的面板）：格子按剩下的地方算', () => {
  // 1080p：60 格的纵向窗口，面板占去 148 后放得下 50 格
  assert.equal(Layout.unitFor('top', 708, 976), 60);
  assert.equal(Layout.unitFor('top', 708, 976, 0), 60);
  assert.equal(Layout.unitFor('top', 708, 976, 148), 50);
  assert.equal(Layout.unitFor('right', 936, 748, 148), 47);
  // 宽度本来就放不下更小的那一边不受面板影响
  assert.equal(Layout.unitFor('top', 378, 976, 148), Layout.unitFor('top', 378, 976));
  for (const side of Layout.SIDES) {
    for (const [width, height] of [[400, 460], [555, 774], [708, 976], [936, 748], [1920, 1040], [360, 640]]) {
      for (const extra of [84, 116, 148]) {
        const unit = Layout.unitFor(side, width, height, extra);
        const size = Layout.contentSize(side, unit);
        const fits = size.width <= width && size.height + extra <= height;
        // 面板占着一行时格子最小可以到 PANEL_MIN_UNIT：只有连它也放不下才让棋盘区域滚动
        assert.ok(fits || unit === Layout.PANEL_MIN_UNIT, `${side} ${width}x${height} +${extra}: ${unit} 放不下`);
        if (unit < Layout.MAX_UNIT && fits) {
          const bigger = Layout.contentSize(side, unit + 1);
          assert.ok(bigger.width > width || bigger.height + extra > height, `${side} ${width}x${height} +${extra}: ${unit + 1} 也能放下`);
        }
      }
    }
  }
  // 桌面版最小的窗口加上矮窗口里的面板（88）：24 格放不下，格子缩到放得下为止，棋盘不出滚动条
  assert.ok(Layout.unitFor('top', 400, 460, 88) < Layout.MIN_UNIT);
  for (const side of Layout.SIDES) {
    const unit = Layout.unitFor(side, 400, 460, 88);
    const size = Layout.contentSize(side, unit);
    assert.ok(size.width <= 400 && size.height + 88 <= 460, `${side} 400x460 +88: ${unit} 格放不下`);
    assert.ok(unit >= Layout.PANEL_MIN_UNIT);
  }
  // 没有面板时最小仍是 24（放不下就由棋盘区域滚动）
  assert.equal(Layout.unitFor('right', 360, 640), Layout.MIN_UNIT);
  // 手机竖屏：面板不占宽度，格子由高度决定
  assert.equal(Layout.unitFor('top', 360, 640, 148), 29);
});

test('换边前后格子大小不变', () => {
  for (const side of Layout.SIDES) {
    for (const unit of [24, 31, 60, 90]) {
      const size = Layout.contentSize(side, unit);
      assert.equal(Layout.unitFor(side, size.width, size.height), unit, `${side} ${unit}`);
    }
  }
});

test('换边时格子大小以渲染进程的视口为准，内容区比视口小 1 像素也不缩小', () => {
  const input = {
    outer: { x: 10, y: 20, width: 555, height: 800 },
    content: { x: 10, y: 46, width: 554, height: 773 },
    side: 'top',
    nextSide: 'left',
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  };
  // 渲染进程看到 555×774，正好放下 47 格；主进程量到的内容区却小 1 像素
  assert.equal(Layout.unitFor('top', 555, 774), 47);
  assert.equal(Layout.unitFor('top', 554, 773), 46);

  const kept = Layout.rotatedBounds({ ...input, viewport: { width: 555, height: 774 } });
  // (734 + 1 边框) × (595 + 27 边框)，各再加 1 像素取整余量，左边界贴紧屏幕
  assert.deepEqual(kept, { x: 0, y: 109, width: 736, height: 623 });

  // 不传 viewport 时退回 content：格子缩小到 46
  const shrunk = Layout.rotatedBounds(input);
  assert.equal(shrunk.width, Layout.contentSize('left', 46).width + 2);
});

test('首次启动的窗口：居中、不超过 workArea，格子最大 60', () => {
  const large = Layout.defaultSize('top', { x: 0, y: 0, width: 1920, height: 1040 });
  assert.deepEqual(large, { x: 606, y: 32, width: 708, height: 976 });

  const small = Layout.defaultSize('top', { x: 100, y: 40, width: 800, height: 600 });
  assert.deepEqual(small, { x: 311, y: 70, width: 378, height: 540 });

  for (const side of Layout.SIDES) {
    const area = { x: 1920, y: 100, width: 1024, height: 640 };
    const bounds = Layout.defaultSize(side, area);
    assert.ok(bounds.x >= area.x && bounds.y >= area.y);
    assert.ok(bounds.x + bounds.width <= area.x + area.width, `${side} 超出右边界`);
    assert.ok(bounds.y + bounds.height <= area.y + area.height, `${side} 超出下边界`);
  }
});

test('换边时保持格子大小、在原窗口中心附近调整宽高并限制在屏幕内', () => {
  const bounds = Layout.rotatedBounds({
    outer: { x: 100, y: 50, width: 708, height: 1015 },
    content: { x: 100, y: 89, width: 708, height: 976 },
    side: 'top',
    nextSide: 'right',
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  });
  // 936 × (748 + 39 边框)，各再加 1 像素取整余量，左边界贴紧屏幕
  assert.deepEqual(bounds, { x: 0, y: 164, width: 937, height: 788 });

  const back = Layout.rotatedBounds({
    outer: bounds,
    content: { x: 0, y: 164, width: 936, height: 748 },
    side: 'right',
    nextSide: 'bottom',
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  });
  // (708 + 1 边框) × (976 + 40 边框)，各再加 1 像素取整余量，下边缘贴紧 workArea
  assert.deepEqual(back, { x: 114, y: 23, width: 710, height: 1017 });

  // 屏幕较窄时窗口不超出 workArea：宽度截到 800 后只放得下 51 格，高度随之收紧
  const narrow = Layout.rotatedBounds({
    outer: { x: 0, y: 0, width: 708, height: 976 },
    content: { x: 0, y: 0, width: 708, height: 976 },
    side: 'top',
    nextSide: 'right',
    workArea: { x: 0, y: 0, width: 800, height: 1000 },
  });
  assert.deepEqual(narrow, { x: 0, y: 166, width: 800, height: 644 });
  assert.equal(Layout.unitFor('right', 800, 644), 51);
});

test('屏幕放不下新形状时窗口贴满工作区、格子缩小，另一边按缩小后的格子收紧', () => {
  // 125% 缩放、1536×824 工作区的实测：横向 60 格的窗口旋转成纵向，高度差了近 200
  const input = {
    outer: { x: 292, y: 19, width: 952, height: 788 },
    content: { x: 299, y: 50, width: 937, height: 750 },
    viewport: { width: 938, height: 750 },
    side: 'right',
    workArea: { x: 0, y: 0, width: 1536, height: 824 },
  };
  const bounds = Layout.rotatedBounds({ ...input, nextSide: 'bottom' });
  // 60 格的纵向窗口要 1015 高，截到工作区的 824 后只放得下 47 格：宽度按 47 格收紧
  assert.deepEqual(bounds, { x: 483, y: 0, width: 571, height: 824 });
  assert.equal(Layout.unitFor('bottom', 571 - 15, 824 - 38), 47);

  // 放得下时不受影响
  const kept = Layout.rotatedBounds({ ...input, workArea: { x: 0, y: 0, width: 1920, height: 1080 }, nextSide: 'bottom' });
  assert.deepEqual(kept, { x: 406, y: 0, width: 724, height: 1015 });
});

test('建窗后把整个窗口（含边框）在工作区内居中，尺寸不变', () => {
  const workArea = { x: 0, y: 0, width: 1536, height: 824 };
  // 125% 缩放下的实测：内容区 555×774 按内容区居中建在 (491, 25)，外框 570×815 的底边沉到任务栏下面
  const outer = { x: 491, y: 25, width: 570, height: 815 };
  const moved = Layout.centeredBounds(outer, workArea);
  assert.deepEqual(moved, { x: 483, y: 5, width: 570, height: 815 });
  assert.ok(moved.y + moved.height <= workArea.height);

  // 已经居中时原样返回
  assert.deepEqual(Layout.centeredBounds({ x: 483, y: 5, width: 570, height: 815 }, workArea), moved);

  // 副屏（带偏移的工作区）
  const secondary = { x: 1920, y: 100, width: 1024, height: 640 };
  assert.deepEqual(
    Layout.centeredBounds({ x: 0, y: 0, width: 936, height: 600 }, secondary),
    { x: 1964, y: 120, width: 936, height: 600 },
  );

  // 窗口比工作区还大：左上角贴齐工作区，标题栏可见，尺寸不变
  assert.deepEqual(
    Layout.centeredBounds({ x: -30, y: -20, width: 1200, height: 900 }, { x: 0, y: 0, width: 1024, height: 640 }),
    { x: 0, y: 0, width: 1200, height: 900 },
  );
});
