const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 有的文件只在浏览器或 Electron 里运行，测试不会加载它（例如 electron/main.js）。
// 这里只检查语法：写坏了的文件在启动时才会报错，太晚了。
test('src、electron 与 tools 里的每个脚本都能通过语法检查', () => {
  const files = [];
  for (const folder of ['src', 'electron', 'tools']) {
    const dir = path.join(__dirname, '..', folder);
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.endsWith('.js')) files.push(path.join(dir, name));
    }
  }
  assert.ok(files.length >= 8, `only found ${files.length} scripts`);
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotThrow(() => new vm.Script(source, { filename: file }), file);
    // 行尾一律 LF（.gitattributes 的要求），文件以换行结束
    assert.ok(!source.includes('\r'), `${file}: has CR characters`);
    assert.ok(source.endsWith('\n'), `${file}: no newline at the end`);
  }
});
