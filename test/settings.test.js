const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { THEMES, isLang, COMPUTERS, isLevel, DEFAULT_SETTINGS, normalizeSettings, readSettings, writeSettings } = require('../electron/settings.js');
const { LEVELS, DEFAULT_LEVEL } = require('../src/ai.js');

// 设置的三个基本项，以及“没有下过的一局、不在回顾、没看过引导”时的另外三项
const basics = { theme: 'dark', side: 'top', lang: 'auto' };
const fresh = { game: null, review: null, tutorial: { seen: false, topics: {}, explore: null } };
// 人机对弈：默认双人对弈；档位留着上次选的
const opponent = { computer: 'none', level: DEFAULT_LEVEL };

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'super-well-chess-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'user-data', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

test('提供深色与浅色两套主题', () => {
  assert.deepEqual(THEMES, ['dark', 'light']);
  assert.deepEqual(DEFAULT_SETTINGS, { ...basics, ...opponent, ...fresh });
});

test('normalizeSettings 丢弃未知字段并修正非法值', () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings('junk'), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings([['theme', 'light']]), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ theme: 'light', side: 'left', extra: 1 }), { ...basics, ...opponent, ...fresh, theme: 'light', side: 'left' });
  assert.deepEqual(normalizeSettings({ theme: 'light' }), { ...basics, ...opponent, ...fresh, theme: 'light' });
  assert.deepEqual(normalizeSettings({ theme: 'solarized', side: 'middle' }), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
});

test('设置里的 lang：auto（跟随系统）或 i18n.js 里的一种语言，其余回落到 auto', () => {
  assert.equal(isLang('auto'), true);
  assert.equal(isLang('de'), true);
  assert.equal(isLang('zh-tw'), true);
  assert.equal(isLang('klingon'), false);
  assert.equal(isLang('English'), false);
  assert.equal(isLang(undefined), false);
  assert.equal(isLang(['de']), false);

  assert.deepEqual(normalizeSettings({ lang: 'ja' }), { ...basics, ...opponent, ...fresh, lang: 'ja' });
  assert.equal(normalizeSettings({ lang: 'english' }).lang, 'auto');
  assert.equal(normalizeSettings({ lang: ['de'] }).lang, 'auto');
});

test('人机对弈：电脑执红、执蓝，或者不参战（双人对弈）；棋力是 ai.js 里的一个档位', () => {
  assert.deepEqual(COMPUTERS, ['none', 'red', 'blue']);
  assert.deepEqual(Object.keys(LEVELS), ['easy', 'normal', 'hard']);
  assert.equal(isLevel('normal'), true);
  assert.equal(isLevel('expert'), false);
  assert.equal(isLevel(undefined), false);
  assert.equal(isLevel(['easy']), false);

  assert.deepEqual(normalizeSettings({ computer: 'blue', level: 'hard' }), { ...basics, ...opponent, ...fresh, computer: 'blue', level: 'hard' });
  // 双人对弈时档位照样留着：下次换成人机时还是原来那一档
  assert.equal(normalizeSettings({ computer: 'none', level: 'easy' }).level, 'easy');
  assert.equal(normalizeSettings({ computer: 'green' }).computer, 'none');
  assert.equal(normalizeSettings({ computer: ['blue'] }).computer, 'none');
  assert.equal(normalizeSettings({ level: 'insane' }).level, DEFAULT_LEVEL);
});

test('上一局：只记每颗子的位置，一串数字；不像的当作没有。下完的一局也这样记（留着回顾）', () => {
  assert.deepEqual(normalizeSettings({ game: [40, 4, 31] }).game, [40, 4, 31]);
  for (const game of ['40', [40, 4.5], [90], [-1], [], null, { moves: [40] }, [40, '4']]) {
    assert.equal(normalizeSettings({ game }).game, null, `${JSON.stringify(game)} is not a game`);
  }
});

test('回顾棋局翻到第几步：null 是不在回顾，其余是不小于 0 的整数；不像的当作不在回顾', () => {
  const { isStep } = require('../electron/settings.js');
  assert.equal(isStep(null), true);
  assert.equal(isStep(0), true);
  assert.equal(isStep(3), true);
  for (const step of [undefined, '2', 2.5, -1, [2], NaN]) {
    assert.equal(isStep(step), false, `${JSON.stringify(step)} is not a step`);
  }

  // 0 是刚开始回顾（还没落子的空棋盘），和不在回顾（null）分得开
  assert.deepEqual(normalizeSettings({ review: 0 }).review, 0);
  assert.deepEqual(normalizeSettings({ review: 7 }).review, 7);
  for (const step of ['2', 2.5, -1, [2], {}]) {
    assert.equal(normalizeSettings({ review: step }).review, null, `${JSON.stringify(step)} is not a step`);
  }
});

test('引导的进度：看过没有、讲过的每种情况的版本、探索到一半的那一局；不认识的丢掉', () => {
  // 版本 0 是合法的：玩家结束时跳过的那一种
  const saved = normalizeSettings({
    tutorial: { seen: true, topics: { free: 1, forced: 2, junk: 3, chain: 0, draw: '1', scoring: -1 }, explore: [40, 4], extra: 1 },
  }).tutorial;
  assert.deepEqual(saved, { seen: true, topics: { free: 1, forced: 2, chain: 0 }, explore: [40, 4] });
  assert.deepEqual(normalizeSettings({ tutorial: { seen: 'yes', topics: 'x', explore: 'nope' } }).tutorial, fresh.tutorial);
  assert.deepEqual(normalizeSettings({ tutorial: 'junk' }).tutorial, fresh.tutorial);
  assert.deepEqual(normalizeSettings({ tutorial: { seen: false, topics: null } }).tutorial, fresh.tutorial);
});

test('设置文件读写往返，写入时规范化并保留缩进', (t) => {
  const file = tempFile(t);
  assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);

  const saved = { theme: 'light', side: 'right', lang: 'ja', computer: 'blue', level: 'hard', game: [40, 4], review: 5, tutorial: { seen: true, topics: { free: 1 } }, junk: true };
  const written = { theme: 'light', side: 'right', lang: 'ja', computer: 'blue', level: 'hard', game: [40, 4], review: 5, tutorial: { seen: true, topics: { free: 1 }, explore: null } };
  assert.deepEqual(writeSettings(file, saved), written);
  assert.deepEqual(readSettings(file), written);
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    '{\n  "theme": "light",\n  "side": "right",\n  "lang": "ja",\n  "computer": "blue",\n  "level": "hard",\n  "game": [\n    40,\n    4\n  ],\n  "review": 5,\n  "tutorial": {\n    "seen": true,\n    "topics": {\n      "free": 1\n    },\n    "explore": null\n  }\n}\n',
  );
});

test('旧版本的设置文件没有 lang、对局与进度：读出来是默认值，原文件不动', (t) => {
  const file = tempFile(t);
  const old = '{\n  "theme": "light",\n  "side": "right"\n}\n';
  fs.writeFileSync(file, old);
  assert.deepEqual(readSettings(file), { ...basics, ...opponent, ...fresh, theme: 'light', side: 'right' });
  assert.equal(fs.readFileSync(file, 'utf8'), old);
});

test('损坏的设置文件回落到默认值', (t) => {
  const file = tempFile(t);
  fs.writeFileSync(file, '{ not json');
  assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);

  fs.writeFileSync(file, JSON.stringify({ theme: 42, side: null }));
  assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);

  fs.writeFileSync(file, 'null');
  assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);
});

// 网页版把设置存在浏览器本地，打开页面时自己读出来校验。
// 这一份校验（src/settings.js）两版共用：网页版曾另抄一份，抄错一个名字，
// 语言是“跟随系统”时一读就出错，主题、换边、没下完的一局和引导的进度全部回到默认。
test('桌面版的主进程与网页版用的是同一份校验（src/settings.js）', () => {
  const shared = require('../src/settings.js');
  assert.equal(normalizeSettings, shared.normalizeSettings);
  assert.equal(DEFAULT_SETTINGS, shared.DEFAULT_SETTINGS);
  assert.equal(isLang, shared.isLang);
  assert.equal(isLevel, shared.isLevel);

  // 浏览器本地存着的一串：语言跟随系统，其余各不相同，读出来一项不丢
  const stored = { theme: 'light', side: 'right', lang: 'auto', computer: 'blue', level: 'hard', game: [40, 4], review: 2, tutorial: { seen: true, topics: { free: 1 }, explore: [2, 26] } };
  assert.deepEqual(shared.normalizeSettings(JSON.parse(JSON.stringify(stored))), stored);
  assert.equal(shared.normalizeSettings({ lang: 'auto' }).lang, 'auto');

  // 存的东西不是一组设置：网页版当作没有保存过
  assert.equal(shared.isPlainObject({ theme: 'light' }), true);
  for (const junk of [null, undefined, 'junk', 5, [['theme', 'light']]]) {
    assert.equal(shared.isPlainObject(junk), false, `${JSON.stringify(junk)} is not a set of settings`);
  }
});

test('网页版读设置时用的就是这一份，app.js 里没有另写一遍', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(app.includes('window.SuperWellSettings'));
  assert.ok(app.includes('Settings.normalizeSettings(saved)'));
  assert.doesNotMatch(app, /I18N\b/);
});

test('浏览器里按页面的顺序加载后，window.SuperWellSettings 与 Node 里的行为一致', () => {
  const context = { console };
  context.self = context;
  vm.createContext(context);
  const order = ['game.js', 'chain.js', 'layout.js', 'i18n.js', 'tutorial.js', 'ai.js', 'settings.js'];
  for (const name of order) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8'), context, { filename: name });
  }
  const input = { theme: 'light', side: 'right', lang: 'auto', computer: 'red', level: 'easy', game: [40], review: 0, extra: 1 };
  const page = JSON.parse(JSON.stringify(context.SuperWellSettings.normalizeSettings(input)));
  assert.deepEqual(page, normalizeSettings(input));
  assert.equal(page.lang, 'auto');

  // 页面里脚本的先后与这里一致，settings.js 排在 app.js 前面
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  const positions = order.map((name) => html.indexOf(`src="${name}"`));
  assert.ok(positions.every((at) => at >= 0), 'the page does not load every script');
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.ok(html.indexOf('src="settings.js"') < html.indexOf('src="app.js"'));
});
