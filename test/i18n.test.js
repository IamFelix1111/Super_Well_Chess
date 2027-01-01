const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../src/i18n.js');
const Layout = require('../src/layout.js');
const Tutorial = require('../src/tutorial.js');

const { LANGS, MESSAGES, DEFAULT } = I18n;
const codes = LANGS.map((lang) => lang.code);
const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const placeholders = (text) => (text.match(/\{[a-z]+\}/g) || []).sort();
const lineBreaks = (text) => (text.match(/\n/g) || []).length;
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
// 英语的应用清单沿用原来的文件名
const manifestFile = (code) => (code === DEFAULT ? 'manifest.webmanifest' : `manifest.${code}.webmanifest`);

test('语言的顺序与名称和个人站点一致', () => {
  assert.deepEqual(codes, ['de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'zh-cn', 'zh-tw']);
  for (const lang of LANGS) assert.ok(String(lang.name).trim(), lang.code);
});

test('每种语言的文字表键相同，占位符与换行和英语一致，不混入别的语言的文字', () => {
  const english = MESSAGES[DEFAULT];
  for (const code of codes) {
    const table = MESSAGES[code];
    assert.deepEqual(Object.keys(table), Object.keys(english), code);
    for (const [key, text] of Object.entries(table)) {
      assert.equal(typeof text, 'string', `${code} ${key}`);
      assert.ok(text && text.trim() === text, `${code} ${key}: empty or padded`);
      assert.deepEqual(placeholders(text), placeholders(english[key]), `${code} ${key}: placeholders`);
      assert.equal(lineBreaks(text), lineBreaks(english[key]), `${code} ${key}: line breaks`);
      // 汉字与全角标点只对拉丁、西里尔字母的语言算混入：日语本来就少不了它们
      if (['de', 'en', 'es', 'fr', 'it', 'pt', 'ru'].includes(code)) assert.ok(!CJK.test(text), `${code} ${key}: Chinese characters`);
      if (code !== 'ru') assert.ok(!/[\u0400-\u04ff]/.test(text), `${code} ${key}: Cyrillic`);
      if (code !== 'ja') assert.ok(!/[\u3040-\u30ff]/.test(text), `${code} ${key}: Japanese letters`);
      if (code !== 'ko') assert.ok(!/[\uac00-\ud7af]/.test(text), `${code} ${key}: Hangul`);
    }
  }
});

test('t 取某种语言的文字并填上占位符；语言或条目缺失时用英语', () => {
  assert.equal(I18n.t('en', 'rotate-title', { key: 'R' }), 'Move the ultimate block and the info panel (R)');
  assert.equal(I18n.t('zh-cn', 'rotate-where', { side: '左侧', key: 'R' }), '切换终极宫格与信息的位置，当前在左侧（R）');
  // 没有给值的占位符原样保留
  assert.equal(I18n.t('en', 'rotate-title'), 'Move the ultimate block and the info panel ({key})');
  assert.equal(I18n.t('de', 'new-game', {}), I18n.MESSAGES.de['new-game']);
  // 不认识的语言用英语；谁都没有的条目返回键名，界面上不至于出现 undefined
  assert.equal(I18n.t('xx', 'new-game'), 'New game');
  assert.equal(I18n.t('en', 'no-such-key', { key: 'N' }), 'no-such-key');
});

test('list 把几个词连成一行：中文和日文用顿号，其余用逗号', () => {
  assert.equal(I18n.list('zh-cn', ['强制落子', '连锁反应', '结算']), '强制落子、连锁反应、结算');
  assert.equal(I18n.list('zh-tw', ['平局', '結算']), '平局、結算');
  assert.equal(I18n.list('ja', ['a', 'b']), 'a、b');
  assert.equal(I18n.list('en', ['forced move', 'chain reaction', 'scoring']), 'forced move, chain reaction, scoring');
  for (const code of ['de', 'es', 'fr', 'it', 'ko', 'pt', 'ru', 'xx']) assert.equal(I18n.list(code, ['a', 'b']), 'a, b', code);
  assert.equal(I18n.list('en', ['only']), 'only');
  assert.equal(I18n.list('en', []), '');
});

test('detect 按浏览器的语言偏好挑第一种有的语言', () => {
  assert.equal(I18n.detect(['en-US']), 'en');
  assert.equal(I18n.detect(['pt-BR', 'en-US']), 'pt');
  assert.equal(I18n.detect(['fr-CA']), 'fr');
  assert.equal(I18n.detect(['nl-NL', 'de-DE', 'en']), 'de');
  // 中文按地区和文字定繁简
  assert.equal(I18n.detect(['zh-TW']), 'zh-tw');
  assert.equal(I18n.detect(['zh-HK']), 'zh-tw');
  assert.equal(I18n.detect(['zh-MO']), 'zh-tw');
  assert.equal(I18n.detect(['zh-Hant-HK']), 'zh-tw');
  assert.equal(I18n.detect(['zh']), 'zh-cn');
  assert.equal(I18n.detect(['zh-CN']), 'zh-cn');
  assert.equal(I18n.detect(['zh-Hans-CN']), 'zh-cn');
  assert.equal(I18n.detect(['zh-SG']), 'zh-cn');
  assert.equal(I18n.detect(['zh_CN']), 'zh-cn');
  // 一种都没有，或标签不成样子
  assert.equal(I18n.detect(['nl', 'fi']), DEFAULT);
  assert.equal(I18n.detect([]), DEFAULT);
  assert.equal(I18n.detect([undefined, null, '']), DEFAULT);
});

test('resolve：设置里选了语言就用它，auto 或不认识的值跟随浏览器', () => {
  assert.equal(I18n.resolve('ja', ['de']), 'ja');
  assert.equal(I18n.resolve('auto', ['de-DE']), 'de');
  assert.equal(I18n.resolve('klingon', ['fr']), 'fr');
  assert.equal(I18n.resolve(undefined, []), DEFAULT);
});

test('代码里用到的每一个键都在文字表里，表里的每一个键也有地方用到', () => {
  const used = new Set();
  // 页面里写的是 t('键', …)
  for (const match of read('src/app.js').matchAll(/(?<![\w.])t\('([a-z-]+)'/g)) used.add(match[1]);
  // 主进程里写的是 I18n.t(语言, '键')，ipc.js 里是引入后直接写的 t(语言, '键')
  for (const file of ['electron/ipc.js', 'electron/main.js']) {
    for (const match of read(file).matchAll(/(?:I18n\.|(?<![\w.]))t\((?:[^'"()\n]+, )?'([a-z-]+)'/g)) used.add(match[1]);
  }
  // 拼出来的键：四个方向、两套主题
  for (const side of Layout.SIDES) used.add(`side-${side}`);
  used.add('theme-dark');
  used.add('theme-light');
  // 只在页面里当静态文字用的键（旋转按钮的提示，启动后换成带当前位置的那一条）
  used.add('rotate-title');
  // 只在应用清单里用到的键（build-manifests.js 读文字表生成清单，见下面的测试）
  used.add('full-name');
  used.add('description');
  // 规则引导：tutorial.js 里写死的键（按钮、点错的原因、各阶段的文字）
  for (const match of read('src/tutorial.js').matchAll(/'(tu-[a-z0-9-]+)'/g)) used.add(match[1]);
  // 拼出来的键：基础阶段后两手的提示（`tu-basic-${step}`）、规则说明更新时的那一句（app.js 里）
  used.add('tu-basic-1');
  used.add('tu-basic-2');
  used.add('tu-updated');
  // 每种情况的名称、讲解、动手提示；宫内的 9 个位置；胜负
  for (const topic of Tutorial.TOPICS) {
    for (const family of ['name', 'topic', 'act']) used.add(`tu-${family}-${topic.id}`);
  }
  for (let index = 0; index < 9; index++) used.add(`tu-pos-${index}`);
  for (const outcome of ['red', 'blue', 'draw']) used.add(`tu-outcome-${outcome}`);
  for (const action of Object.values(Tutorial.LABELS)) assert.ok(used.has(action), `LABELS: ${action}`);
  assert.ok(used.size >= 100, `only found ${used.size} keys`);
  for (const key of used) {
    for (const code of codes) assert.ok(key in MESSAGES[code], `${code} has no key ${key}`);
  }
  // 反过来也要查：表里有、代码里没用到的键，说明有一处文字没换成译文（只留着页面里的英语）
  assert.deepEqual(Object.keys(MESSAGES[DEFAULT]).filter((key) => !used.has(key)), []);
});

test('页面里的静态文字是英语的译文（脚本没跑起来时的兜底）', () => {
  const html = read('src/index.html');
  const english = MESSAGES[DEFAULT];
  assert.match(html, /<html lang="en"/);
  assert.ok(html.includes(`<title>${english.name}</title>`));
  assert.ok(html.includes(`<meta name="description" content="${english.summary}">`));
  assert.ok(html.includes(`title="${I18n.t(DEFAULT, 'new-game-title', { key: 'N' })}">${english['new-game']}</button>`));
  assert.ok(html.includes(`title="${I18n.t(DEFAULT, 'rotate-title', { key: 'R' })}">${english.rotate}</button>`));
  assert.ok(html.includes(`<select id="theme-select" aria-label="${english['theme-label']}"></select>`));
  assert.ok(html.includes(`<span class="menu-name" id="theme-name">${english['theme-dark']}</span>`));
  assert.ok(html.includes(`<select id="lang-select" aria-label="${english.language}"></select>`));
  assert.ok(html.includes(`aria-label="${english['score-label']}">`));
  assert.ok(html.includes(`<span class="score-label" id="label-red">${english.red}</span>`));
  assert.ok(html.includes(`<span class="score-label" id="label-blue">${english.blue}</span>`));
  assert.ok(html.includes(`<span id="turn">${english['turn-red']}</span>`));
  assert.ok(html.includes(`aria-label="${english['ultimate-label']}"></canvas>`));
  assert.ok(html.includes(`aria-label="${english['board-label']}"></canvas>`));
  // 规则引导：面板的标题、结果下方的按钮；tutorial.js 排在 app.js 前面
  assert.ok(html.includes(`<h2 class="tutorial-title" id="tutorial-title">${english['tu-title']}</h2>`));
  // 对局结束后结果下方的两个小按钮：回顾棋局、再引导一遍
  assert.ok(html.includes(`<button id="btn-review" class="result-link" type="button" hidden>${english['review-title']}</button>`));
  assert.ok(html.includes(`<button id="btn-tutorial" class="result-link" type="button" hidden>${english['tu-title']}</button>`));
  // 回顾棋局的一栏：默认不显示
  assert.ok(html.includes(`<aside id="review" class="review" aria-label="${english['review-title']}" hidden>`));
  assert.ok(html.includes(`<span class="review-title" id="review-title">${english['review-title']}</span>`));
  assert.ok(html.includes(`<button id="review-prev" type="button" class="button">&lsaquo; Previous</button>`));
  assert.ok(html.includes(`<button id="review-next" type="button" class="button">Next &rsaquo;</button>`));
  assert.ok(html.includes(`<button id="review-exit" type="button" class="button">${english['review-exit']}</button>`));
  assert.equal(english['review-prev'], '‹ Previous');
  assert.equal(english['review-next'], 'Next ›');
  assert.ok(html.indexOf('src="i18n.js"') < html.indexOf('src="tutorial.js"'));
  assert.ok(html.indexOf('src="tutorial.js"') < html.indexOf('src="app.js"'));
  // 对局方式的菜单（app.js 用它改电脑执哪一方、棋力）：面上的文字、提示、各个选项；ai.js 排在 app.js 前面
  assert.ok(html.includes(`<span class="menu-name" id="mode-name">${english['mode-two']}</span>`));
  assert.ok(html.includes(`<select id="mode-select" aria-label="${english['mode-title-two']}" title="${english['mode-title-two']}">`));
  assert.ok(html.includes(`<option value="none" selected>${english['mode-two']}</option>`));
  for (const [side, group] of [['blue', 'group-blue'], ['red', 'group-red']]) {
    assert.ok(html.includes(`<optgroup label="${english[group]}">`), group);
    for (const level of ['easy', 'normal', 'hard']) {
      assert.ok(html.includes(`<option value="${side}-${level}">${english[`level-${level}`]}</option>`), `${side}-${level}`);
    }
  }
  assert.ok(html.indexOf('src="ai.js"') < html.indexOf('src="app.js"'));
});

test('引导的文字：占位符齐全，填上数字与名称后是一句完整的话', () => {
  for (const code of codes) {
    // 每种情况都有名称、讲解和动手提示
    for (const topic of Tutorial.TOPICS) {
      for (const family of ['name', 'topic', 'act']) assert.ok(MESSAGES[code][`tu-${family}-${topic.id}`], `${code} tu-${family}-${topic.id}`);
    }
    const fill = (key, params) => I18n.t(code, key, params);
    // 结算：三个数字和胜负都填进去，不留占位符
    const scoring = fill('tu-topic-scoring', { ultimate: 2, bonus: 2, red: 12, blue: 10, outcome: fill('tu-outcome-red', {}) });
    assert.doesNotMatch(scoring, /\{[a-z]+\}/, `${code} tu-topic-scoring`);
    assert.ok(scoring.includes('12') && scoring.includes('10') && scoring.includes('2'), `${code} tu-topic-scoring: numbers`);
    // 落点决定宫格：先后手与宫内位置都填进去（页面先翻译这几个值，再填进句子）
    const words = { side: fill('tu-side-blue', {}), other: fill('tu-side-red', {}), position: fill('tu-pos-2', {}) };
    const target = fill('tu-basic-1', words);
    assert.doesNotMatch(target, /\{[a-z]+\}/, `${code} tu-basic-1`);
    assert.ok(target.includes(words.side) && target.includes(words.other) && target.includes(words.position), `${code} tu-basic-1: the words`);
    // 九个位置都能放进这句话和“只能点那一格”的提示
    for (let index = 0; index < 9; index++) {
      for (const key of ['tu-basic-1', 'tu-wrong-outside']) {
        const line = fill(key, { side: 'S', other: 'O', position: fill(`tu-pos-${index}`, {}) });
        assert.ok(line.includes('S') && line.includes('O') && line.includes(fill(`tu-pos-${index}`, {})), `${code} ${key} with tu-pos-${index}`);
        assert.doesNotMatch(line, /\{[a-z]+\}/, `${code} ${key} with tu-pos-${index}`);
      }
    }
    // 点错时的解释是同一句话（不必再叫人点高亮的格子），几个词也都填进去
    const outside = fill('tu-wrong-outside', { side: 'S', other: 'O', position: 'P' });
    assert.ok(outside.includes('S') && outside.includes('O') && outside.includes('P'), `${code} tu-wrong-outside`);
    assert.doesNotMatch(outside, /\{[a-z]+\}/, `${code} tu-wrong-outside`);
    // 列出缺的情况
    const names = Tutorial.COUNTED.map((id) => fill(`tu-name-${id}`, {}));
    for (const key of ['tu-missing', 'tu-summary-missing']) {
      const line = fill(key, { met: 3, total: 8, list: I18n.list(code, names) });
      assert.doesNotMatch(line, /\{[a-z]+\}/, `${code} ${key}`);
      assert.ok(line.includes(names[0]) && line.includes(names[names.length - 1]), `${code} ${key}: the list`);
    }
    // 每种语言的名称都不短于两个字符（列表里不会出现空的项）
    for (const id of Tutorial.SUPPLEMENT) assert.ok(fill(`tu-name-${id}`, {}).trim().length >= 2, `${code} tu-name-${id}`);
  }
});

test('每种语言有一份应用清单，名称与说明取自文字表', () => {
  for (const lang of LANGS) {
    const file = manifestFile(lang.code);
    const manifest = JSON.parse(read(`src/${file}`));
    assert.equal(manifest.name, MESSAGES[lang.code]['full-name'], file);
    assert.equal(manifest.short_name, MESSAGES[lang.code].name, file);
    assert.equal(manifest.description, MESSAGES[lang.code].description, file);
    assert.equal(manifest.lang.toLowerCase(), lang.code, file);
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.display, 'standalone');
  }
  // 页面引用的正是这些文件名
  assert.ok(read('src/index.html').includes('<link rel="manifest" href="manifest.webmanifest">'));
  assert.ok(read('src/app.js').includes('`manifest.${lang}.webmanifest`'));
});

test('悬停预览里接下来轮到的一方：“→ ”加上这一种语言里对那一方的叫法，红蓝各一条', () => {
  for (const lang of LANGS) {
    for (const side of ['red', 'blue']) {
      const text = MESSAGES[lang.code][`next-${side}`];
      assert.ok(text.startsWith('→ '), `${lang.code} ${side}: ${text}`);
      assert.deepEqual(placeholders(text), [], `${lang.code} ${side}: no placeholder`);
      assert.ok(text.length > 2, `${lang.code} ${side}`);
    }
    assert.notEqual(MESSAGES[lang.code]['next-red'], MESSAGES[lang.code]['next-blue'], lang.code);
  }
});
