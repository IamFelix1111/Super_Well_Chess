const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { THEMES, DEFAULT_SETTINGS, normalizeSettings, readSettings, writeSettings } = require('../electron/settings.js');

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'super-well-chess-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'user-data', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

test('提供深色与浅色两套主题', () => {
  assert.deepEqual(THEMES, ['dark', 'light']);
  assert.deepEqual(DEFAULT_SETTINGS, { theme: 'dark', side: 'top' });
});

test('normalizeSettings 丢弃未知字段并修正非法值', () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings('junk'), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings([['theme', 'light']]), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ theme: 'light', side: 'left', extra: 1 }), { theme: 'light', side: 'left' });
  assert.deepEqual(normalizeSettings({ theme: 'light' }), { theme: 'light', side: 'top' });
  assert.deepEqual(normalizeSettings({ theme: 'solarized', side: 'middle' }), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
});

test('设置文件读写往返，写入时规范化并保留缩进', (t) => {
  const file = tempFile(t);
  assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);

  assert.deepEqual(writeSettings(file, { theme: 'light', side: 'right', junk: true }), { theme: 'light', side: 'right' });
  assert.deepEqual(readSettings(file), { theme: 'light', side: 'right' });
  assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "theme": "light",\n  "side": "right"\n}\n');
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
