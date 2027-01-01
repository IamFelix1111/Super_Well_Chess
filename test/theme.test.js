const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Theme = require('../src/theme.js');
const { THEMES, DEFAULT_SETTINGS } = require('../src/settings.js');
const Layout = require('../src/layout.js');
const Render = require('../src/render.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
const rgb = (hex) => /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex).slice(1).map((part) => parseInt(part, 16));
const distance = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

// 主题是一套完整的渲染配置（src/theme.js）：颜色、透明度、粗细与大小、字体、布局比例。
// 画到棋盘上的颜色彼此要分得开，也要与背景分得开——半透明的按它的透明度叠到背景上再比
test('每套主题字段齐全、值合法，主题名单与设置共享', () => {
  assert.deepEqual(Theme.THEMES, THEMES);
  assert.ok(THEMES.includes(DEFAULT_SETTINGS.theme));
  const colorKeys = ['bg', 'fg', 'grid', 'red', 'blue', 'green', 'guide', 'toolbarBg', 'toolbarBorder', 'buttonBg', 'buttonBorder', 'buttonFg', 'buttonHover', 'focus'];
  const metricKeys = ['grid', 'ring', 'ringRadius', 'innerRadius', 'line', 'borderReach', 'frame', 'margin'];
  for (const id of Theme.THEMES) {
    const theme = Theme.themeConfig(id);
    assert.equal(theme.id, id);
    assert.equal(theme.colorScheme, id);
    for (const key of colorKeys) assert.match(theme.colors[key], /^#[0-9a-f]{6}$/i, `${id} ${key}`);
    assert.deepEqual(Object.keys(theme.colors).sort(), colorKeys.sort(), `${id} color keys`);
    assert.deepEqual(Object.keys(theme.metrics).sort(), metricKeys.sort(), `${id} metric keys`);
    for (const [key, value] of Object.entries(theme.metrics)) assert.ok(value > 0, `${id} metrics.${key}`);
    assert.ok(theme.metrics.innerRadius < theme.metrics.ringRadius, `${id} 双环的内环要小于棋子`);
    for (const [key, value] of Object.entries(theme.opacities)) assert.ok(value > 0 && value < 1, `${id} opacities.${key}`);
    assert.ok(theme.layout.gapRatio > 0 && theme.layout.marginRatio >= 0);
    assert.ok(theme.layout.ultimate.scale > 0 && theme.layout.ultimate.gapRatio > 0);
    assert.ok(theme.fonts.ui.includes('sans-serif') && theme.fonts.mono.includes('monospace'));
    assert.ok(theme.fonts.uiSize >= 11 && theme.fonts.uiSize <= 20);
    assert.ok(theme.fonts.info > 0 && theme.fonts.infoResult > theme.fonts.info);
  }
  assert.throws(() => Theme.themeConfig('solarized'), RangeError);
});

// 棋盘上的每种颜色（按它的透明度叠到背景上）与背景、与彼此都分得开
test('棋盘上的颜色分得开：与背景的距离、彼此的距离都有门槛', () => {
  for (const id of Theme.THEMES) {
    const theme = Theme.themeConfig(id);
    const bg = rgb(theme.colors.bg);
    const over = (hex, alpha) => rgb(hex).map((channel) => channel * alpha + 255 * 0 * (1 - alpha));
    const mix = (hex, alpha) => {
      const c = rgb(hex);
      return c.map((channel, index) => channel * alpha + bg[index] * (1 - alpha));
    };
    // 画在棋盘上的元素：不透明的网格、红子、蓝子、绿框；按透明度叠的必然的子（红蓝）、
    // 预览的绿框、连标的底色（琥珀）
    const onBoard = {
      grid: mix(theme.colors.grid, 1),
      red: mix(theme.colors.red, 1),
      blue: mix(theme.colors.blue, 1),
      green: mix(theme.colors.green, 1),
      certainRed: mix(theme.colors.red, theme.opacities.certain),
      previewGreen: mix(theme.colors.green, theme.opacities.preview),
      wash: mix(theme.colors.guide, theme.opacities.guide),
    };
    for (const [name, color] of Object.entries(onBoard)) {
      assert.ok(distance(color, bg) >= 60, `${id}: ${name} 与背景分不开（距离 ${Math.round(distance(color, bg))}）`);
    }
    // 红蓝是主角，彼此要分得很开；半透明的与不透明的同色不相干（同一颜色，只比不同色）
    assert.ok(distance(onBoard.red, onBoard.blue) >= 120, `${id}: 红与蓝分不开`);
    assert.ok(distance(onBoard.grid, onBoard.red) >= 80 && distance(onBoard.grid, onBoard.blue) >= 80, `${id}: 网格与红蓝分不开`);
    // 底色（琥珀）与预览的绿框、必然的红蓝子都要分得开：这三样会同时出现在棋盘上
    for (const [name, color] of Object.entries(onBoard)) {
      if (name === 'wash') continue;
      if (name.startsWith('certain') || name.startsWith('preview') || name === 'grid') {
        assert.ok(distance(onBoard.wash, color) >= 45, `${id}: 底色与 ${name} 分不开（距离 ${Math.round(distance(onBoard.wash, color))}）`);
      }
    }
  }
});

// 样式表不再自带主题色：颜色、透明度、字号都由 theme.js 写成变量；主题仍是根元素上的 data-theme
test('样式表只引用主题变量，两套主题的色块已经不在样式表里', () => {
  const css = read('styles.css');
  assert.ok(!css.includes('html[data-theme="dark"]') && !css.includes('html[data-theme="light"]'), '主题色块应已移到 theme.js');
  assert.ok(/:root\s*{[^}]*--red:/.test(css), ':root 留有深色的兜底值');
  for (const name of ['--opacity-preview', '--opacity-certain', '--size-ui', '--size-info', '--uu']) {
    assert.ok(css.includes(`var(${name}`), `样式表应引用 ${name}`);
  }
});

// 现在的两套主题在布局上与旧值一致：终极宫格一样大，间距相同（这些参数为将来的变化留好了口子）
test('终极宫格的比例与间距目前是 1 与相同值：布局与旧值完全一致', () => {
  const ratios = Theme.themeConfig('dark').layout;
  assert.equal(ratios.ultimate.scale, 1);
  assert.equal(ratios.ultimate.gapRatio, ratios.gapRatio);
  for (const side of Layout.SIDES) {
    for (const unit of [24, 37, 60, 113]) {
      const spacing = Layout.spacing(unit);
      assert.equal(Layout.spacing(unit, ratios).gap, spacing.gap);
      assert.equal(Layout.spacing(unit, ratios).ugap, spacing.gap, '终极宫格的间距目前与宫格之间的相同');
      assert.equal(Layout.spacing(unit, ratios).margin, spacing.margin);
      const area = Layout.areaSize(side, unit);
      assert.deepEqual(Layout.areaSize(side, unit, ratios), area);
    }
    assert.equal(Layout.unitFor(side, 700, 900, 0, ratios), Layout.unitFor(side, 700, 900, 0));
  }
  // 画布一侧的默认 metrics 与主题共享的相同
  assert.deepEqual(Render.METRICS, Theme.themeConfig('dark').metrics);
});

// 页面与桌面版共用这份配置：app.js 把它交给画布与布局，主进程拿它建窗
test('页面与主进程都用 theme.js 的配置', () => {
  const app = read('app.js');
  assert.ok(app.includes('const Theme = window.SuperWellTheme;'));
  assert.ok(app.includes('theme = Theme.apply(root, settings.theme);'));
  assert.ok(app.includes('const options = { metrics: theme.metrics, opacities: theme.opacities };'));
  assert.ok(app.includes('const unit = Layout.unitFor(settings.side, root.clientWidth, root.clientHeight, extra, ratios);'));
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  assert.ok(main.includes("require('../src/theme.js')"));
  assert.ok(main.includes('backgroundColor: Theme.themeConfig(settings.theme).colors.bg'));
  const html = read('index.html');
  assert.ok(html.indexOf('<script src="theme.js"></script>') < html.indexOf('<script src="app.js"></script>'), 'theme.js 要在 app.js 之前加载');
  assert.ok(html.includes('id="theme-select"'), '主题是下拉菜单');
});
