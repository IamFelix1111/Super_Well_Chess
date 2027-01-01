const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');

// 窗口窄时工具栏按档收紧，每种语言都放得下、不折行。
// 用到哪一档不按窗口宽度定：各语言的按钮长短不一（俄语、法语最长），按宽度定档总会在某种语言、某个宽度下溢出；
// 页面每次排版前量一量工具栏（app.js 的 fitToolbar），从最松的一档试到放得下为止。
test('窄窗口的分档：样式表里写的每一档，app.js 都会试到', () => {
  const css = read('styles.css');
  const app = read('app.js');
  const levels = [...new Set([...css.matchAll(/#toolbar\[data-compact~="(\d)"\]/g)].map((match) => Number(match[1])))];
  assert.deepEqual(levels, [1, 2, 3, 4]);
  assert.equal(Number(/const COMPACT_LEVELS = (\d);/.exec(app)[1]), Math.max(...levels));
  // 每次排版都先定工具栏收到哪一档
  assert.match(app, /function layout\(\) \{\n(?:\s*\/\/[^\n]*\n)*\s*fitToolbar\(\);/);
  // 从最松的一档试起，放得下就停；用上的各档都写在 data-compact 里
  assert.match(app, /if \(level === 0\) delete toolbar\.dataset\.compact;/);
});

test('第一档起两个菜单只留图标，第三档起箭头也省掉；前两档留着箭头', () => {
  const text = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const body = (selector, level) => new RegExp(`#toolbar\\[data-compact~="${level}"\\]${selector} \\{([^}]*)\\}`).exec(text)[1];
  // 一档比一档紧：工具栏的间距与留白、菜单的留白（后面几档没有再收紧的就沿用前面的）。
  // 最窄的一档再紧一档（字号 10.5 px），「悔棋」在那里也只留图标
  const gaps = { 1: body('', 1).match(/gap: (\d+)px;/)[1], 2: body('', 2).match(/gap: (\d+)px;/)[1], 3: body('', 3).match(/gap: (\d+)px;/)[1] };
  assert.deepEqual(Object.values(gaps).map(Number), [6, 4, 2]);
  assert.deepEqual([1, 2, 3, 4].map((level) => Number(body('', level).match(/padding: 0 (\d+)px;/)[1])), [10, 6, 4, 3]);
  assert.deepEqual([1, 2, 3, 4].map((level) => Number(body(' .menu-face', level).match(/padding: 0 (\d+)px;/)[1])), [8, 6, 5, 2]);
  assert.deepEqual([1, 2, 4].map((level) => Number(body(' .button', level).match(/font-size: (\d+(?:\.\d+)?)px;/)[1])), [13, 12, 10.5]);
  const hidden = (selector, level) => new RegExp(`#toolbar\\[data-compact~="${level}"\\] ${selector} \\{\\s*display: none;`).test(text);
  assert.ok(hidden('.menu-name', 1));
  assert.ok(hidden('.menu-caret', 3));
  assert.ok(!hidden('.menu-caret', 1) && !hidden('.menu-caret', 2));
  // 最窄的一档：「悔棋」也只留图标
  assert.ok(hidden('#undo-label', 4));
  assert.ok(!hidden('#undo-label', 3));
});

test('分档不按窗口宽度定：工具栏、按钮和菜单的规则都不在按宽度的条件里', () => {
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of css.matchAll(/(^|\n|\{)([^{}\n][^{}]*?)\s*\{([^{}]*)\}/g)) {
    const header = rule[2].trim();
    if (!/^(#toolbar|\.button|\.menu)/.test(header)) continue;
    // 这条规则之前最近的 @media (max-width …) 还没有括完，这条规则就在它里面
    const before = css.slice(0, rule.index + rule[1].length);
    const at = before.lastIndexOf('@media (max-width');
    if (at < 0) continue;
    const opened = before.slice(at).split('{').length - 1;
    const closed = before.slice(at).split('}').length - 1;
    assert.ok(opened <= closed, `「${header}」按窗口宽度定了：工具栏收到哪一档，该由 app.js 量过再定`);
  }
});

// 电脑的“思考中”是文字自带换行的两行（界面说明和网站上都这么写）。那一格平时允许在格里折行：
// 窄窗口里第一行比格子宽时就会再折一次，变成三行。所以显示它时不折行，放不下就由脚本缩小字号。
test('电脑的“思考中”不在格里再折行，并且每种语言都恰好是两行', () => {
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const app = read('app.js');
  assert.match(css, /#turn \{[^}]*white-space: pre-line;/);
  assert.match(css, /#turn\.thinking \{\s*white-space: pre;/);
  assert.match(app, /turnEl\.classList\.toggle\('thinking', !review && !shown\.gameOver && thinking\);/);
  const { MESSAGES } = require('../src/i18n.js');
  for (const [code, table] of Object.entries(MESSAGES)) {
    for (const key of ['thinking-red', 'thinking-blue']) {
      assert.equal(table[key].split('\n').length, 2, `${code} ${key} is not two lines`);
    }
  }
});

// 电脑从轮到它到落子至少 1 秒（界面说明和网站上都这么写）：算得快就等到时间再落子。
// 时间从轮到电脑那一刻起算，所以它连着下两手（中间只有自动落下的强制落子）时，每一手都看得清。
test('电脑从轮到它到落子至少 1 秒', () => {
  const app = read('app.js');
  assert.equal(Number(/const THINKING_DELAY = (\d+);/.exec(app)[1]), 1000);
  assert.ok(app.includes('thinkingSince = performance.now();'));
  assert.ok(app.includes('const left = THINKING_DELAY - (performance.now() - thinkingSince);'));
  assert.ok(app.includes('if (left > 0) computerTimer = setTimeout(() => placeComputer(pos), left);'));
});
