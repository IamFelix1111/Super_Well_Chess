const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Tutorial = require('../src/tutorial.js');

/*
 * 引导跟着文档走（INTERFACE.md“规则引导”一节的“文档更新时”）：
 *   1. 每种情况记着它讲的文档章节，那些章节必须还在；
 *   2. 规则文档的每个小节都要有情况讲到，或者写明不属于引导的内容；
 *   3. 讲到的章节各记一个文字的哈希（test/tutorial-docs.json）。文档改了，这里就失败，提醒改引导的文字：
 *      实质更新就改文字、把那种情况的 version 加 1；只是措辞就什么都不用改。然后运行
 *          node test/tutorial-docs.test.js --update
 *      刷新哈希。
 */
const DOCS = { rules: 'Super_Well_Chess.md', interface: 'INTERFACE.md' };
const HASH_FILE = path.join(__dirname, 'tutorial-docs.json');
const UPDATE = process.argv.includes('--update');
const CHAPTERS = '一二三四五六七八九十';
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

/** 把一份文档拆成小节：{ id, level, title, text }。章是“## 二、标题”，节是“### 3. 标题”，编号记作“二.3” */
function parse(markdown) {
  const lines = markdown.split('\n');
  const sections = [];
  let chapter = null;
  let current = null;
  const heading = (line) => {
    const top = line.match(/^## ([一二三四五六七八九十]+)、(.*)$/);
    if (top) {
      if (current) sections.push(current);
      chapter = top[1];
      // 章本身也算一节：它到第一个“###”之前的文字
      current = { id: chapter, level: 2, title: top[2].trim(), text: '' };
      return true;
    }
    const sub = line.match(/^### (\d+)\. (.*)$/);
    if (sub) {
      if (!chapter) throw new Error(`a section before the first chapter: ${line}`);
      if (current) sections.push(current);
      current = { id: `${chapter}.${sub[1]}`, level: 3, title: sub[2].trim(), text: '' };
      return true;
    }
    return false;
  };
  for (const line of lines) {
    if (heading(line)) continue;
    if (current) current.text += `${line}\n`;
  }
  if (current) sections.push(current);
  // 没有小节的章是“叶子”，有小节的章只算它的小节
  const leaves = sections.filter((section) => section.level === 3 || !sections.some((other) => other.level === 3 && other.id.startsWith(`${section.id}.`)));
  return { sections, leaves };
}

const docs = Object.fromEntries(Object.entries(DOCS).map(([name, file]) => [name, parse(read(file))]));
const taught = Object.fromEntries(Object.keys(DOCS).map((name) => [name, new Set(Tutorial.TOPICS.flatMap((topic) => topic.docs[name] || []))]));
const digest = (text) => crypto.createHash('sha256').update(text.trim()).digest('hex');
const titleOf = (name, id) => docs[name].leaves.find((section) => section.id === id).title;

test('每种情况都记着它讲的文档章节，那些章节现在还在', () => {
  for (const [name, doc] of Object.entries(docs)) {
    for (const id of taught[name]) {
      const section = doc.leaves.find((item) => item.id === id);
      assert.ok(section, `${DOCS[name]} 里没有“${id}”这一节了：改了编号就同步 src/tutorial.js 里情况的 docs`);
    }
  }
  // 每种情况至少讲一节；情况编号不重复
  assert.equal(new Set(Tutorial.TOPICS.map((topic) => topic.id)).size, Tutorial.TOPICS.length);
  for (const topic of Tutorial.TOPICS) {
    assert.ok(Object.keys(topic.docs).some((name) => name in DOCS && topic.docs[name].length), `${topic.id}: docs`);
    assert.ok(Number.isInteger(topic.version) && topic.version >= 1, `${topic.id}: version`);
  }
  // 界面文档里引导自己那一节不属于任何一种情况（它是引导的说明，不是被讲的内容）
  for (const section of docs.interface.leaves) {
    if (/规则引导/.test(section.title)) assert.ok(!taught.interface.has(section.id), `“${section.id}”是引导自己的说明，不该被引用`);
  }
});

test('规则文档的每个小节都有情况讲到，或者写明不属于引导的内容', () => {
  const { leaves } = docs.rules;
  const ids = leaves.map((section) => section.id);
  const outside = Tutorial.NOT_TAUGHT;
  for (const id of Object.keys(outside)) assert.ok(ids.includes(id), `NOT_TAUGHT 里的“${id}”在规则文档里已经没有了`);
  const untaught = ids.filter((id) => !taught.rules.has(id) && !(id in outside));
  assert.deepEqual(untoldList(untaught), [], '规则文档里有了引导没讲的新小节：在 src/tutorial.js 里让某种情况讲它（写进 docs），或者把它列进 NOT_TAUGHT 并写明原因');
  for (const id of Object.keys(outside)) assert.ok(!taught.rules.has(id), `“${id}”既列在 NOT_TAUGHT 里，又有情况讲它：二选一`);
});

/** 没人讲的小节：编号加标题，报错时一眼看得出是哪一节 */
function untoldList(untaught) {
  return untaught.map((id) => `${id} ${titleOf('rules', id)}`);
}

test('讲到的章节文字没变；变了就决定要不要改引导的文字，然后 --update 刷新哈希', () => {
  const now = {};
  for (const [name, doc] of Object.entries(docs)) {
    now[name] = {};
    for (const id of taught[name]) now[name][id] = digest(doc.leaves.find((section) => section.id === id).text);
  }
  if (UPDATE) {
    fs.writeFileSync(HASH_FILE, `${JSON.stringify(now, null, 2)}\n`, 'utf8');
    return;
  }
  const saved = JSON.parse(fs.readFileSync(HASH_FILE, 'utf8'));
  const changed = [];
  for (const [name, doc] of Object.entries(docs)) {
    assert.deepEqual(Object.keys(saved[name] || {}).sort(), Object.keys(now[name]).sort(), `${DOCS[name]}：讲到的章节变了，运行 node test/tutorial-docs.test.js --update`);
    for (const id of Object.keys(now[name])) {
      if (saved[name][id] !== now[name][id]) {
        const topics = Tutorial.TOPICS.filter((topic) => (topic.docs[name] || []).includes(id)).map((topic) => topic.id);
        changed.push(`${DOCS[name]} 的“${id} ${titleOf(name, id)}” → 讲它的引导文字：${topics.join('、')}`);
      }
    }
  }
  assert.deepEqual(changed, [], [
    '这些文档章节的文字变了：',
    ...changed,
    '实质更新：改 src/i18n.js 里对应的文字（11 种语言），把 src/tutorial.js 里那种情况的 version 加 1（看过引导的人下次打开会补讲）。',
    '只是措辞：什么都不用改。',
    '然后运行 node test/tutorial-docs.test.js --update 刷新哈希。',
  ].join('\n'));
});
