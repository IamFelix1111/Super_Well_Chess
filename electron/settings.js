const fs = require('node:fs');
const path = require('node:path');
// 设置里有哪几项、哪些值算对：与网页版共用一份
const { THEMES, isLang, COMPUTERS, isLevel, isStep, DEFAULT_SETTINGS, isPlainObject, normalizeSettings } = require('../src/settings.js');

function readSettings(file) {
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return normalizeSettings(DEFAULT_SETTINGS);
  }
}

function writeSettings(file, settings) {
  const normalized = normalizeSettings(settings);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return normalized;
}

module.exports = { THEMES, isLang, COMPUTERS, isLevel, isStep, DEFAULT_SETTINGS, isPlainObject, normalizeSettings, readSettings, writeSettings };
