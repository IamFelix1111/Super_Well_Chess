const fs = require('node:fs');
const path = require('node:path');
const { SIDES } = require('../src/layout.js');

const THEMES = ['dark', 'light'];
const DEFAULT_SETTINGS = Object.freeze({ theme: 'dark', side: 'top' });

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 丢弃未知字段，非法值回落到默认值 */
function normalizeSettings(input) {
  const source = isPlainObject(input) ? input : {};
  return {
    theme: THEMES.includes(source.theme) ? source.theme : DEFAULT_SETTINGS.theme,
    side: SIDES.includes(source.side) ? source.side : DEFAULT_SETTINGS.side,
  };
}

function readSettings(file) {
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(file, settings) {
  const normalized = normalizeSettings(settings);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return normalized;
}

module.exports = { THEMES, DEFAULT_SETTINGS, isPlainObject, normalizeSettings, readSettings, writeSettings };
