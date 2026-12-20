/*
 * 设置的校验（纯函数）：设置里有哪几项、哪些值算对、不对的回落成什么。
 * 浏览器中挂到 window.SuperWellSettings，Node 中通过 module.exports 使用。
 * 桌面版的主进程（读写设置文件）与网页版（读浏览器本地保存的设置）共用这一份，单元测试同时覆盖两者。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./layout.js'), require('./i18n.js'), require('./ai.js'), require('./tutorial.js'));
  } else {
    root.SuperWellSettings = factory(root.SuperWellLayout, root.SuperWellI18n, root.SuperWellAI, root.SuperWellTutorial);
  }
})(typeof self !== 'undefined' ? self : this, function (Layout, I18n, AI, Tutorial) {
  'use strict';

  const THEMES = ['dark', 'light'];
  // AUTO 表示跟随系统语言，其余是 i18n.js 里的语言代码
  const isLang = (value) => value === I18n.AUTO || I18n.LANGS.some((lang) => lang.code === value);
  // 人机对弈时电脑执哪一方：none 是双人对弈
  const COMPUTERS = ['none', 'red', 'blue'];
  // 电脑的棋力：ai.js 里的档位
  const isLevel = (value) => Object.keys(AI.LEVELS).includes(value);
  // 回顾棋局翻到第几步：null 是不在回顾；0 是刚开始回顾（还没落子的空棋盘），其余是步数
  const isStep = (value) => value === null || (Number.isInteger(value) && value >= 0);
  const DEFAULT_SETTINGS = Object.freeze({
    theme: 'dark',
    side: 'top',
    lang: I18n.AUTO,
    // 人机对弈：电脑执哪一方（red、blue）；none 是双人对弈
    computer: 'none',
    level: AI.DEFAULT_LEVEL,
    // 上一局：按落子先后记下每颗子的位置；没有就是 null。没下完的留着接着下，下完的留着回顾
    game: null,
    // 回顾棋局翻到第几步（见 isStep）
    review: null,
    // 引导的进度：看过没有、讲过的每种情况的版本、探索到一半的那一局
    tutorial: Object.freeze({ seen: false, topics: Object.freeze({}), explore: null }),
  });

  function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  /** 丢弃未知字段，非法值回落到默认值；一局的着法与引导的进度由 tutorial.js 辨认 */
  function normalizeSettings(input) {
    const source = isPlainObject(input) ? input : {};
    return {
      theme: THEMES.includes(source.theme) ? source.theme : DEFAULT_SETTINGS.theme,
      side: Layout.SIDES.includes(source.side) ? source.side : DEFAULT_SETTINGS.side,
      lang: isLang(source.lang) ? source.lang : DEFAULT_SETTINGS.lang,
      computer: COMPUTERS.includes(source.computer) ? source.computer : DEFAULT_SETTINGS.computer,
      level: isLevel(source.level) ? source.level : DEFAULT_SETTINGS.level,
      game: Tutorial.cleanGame(source.game),
      review: isStep(source.review) ? source.review : DEFAULT_SETTINGS.review,
      tutorial: Tutorial.cleanTutorial(source.tutorial),
    };
  }

  return {
    THEMES,
    isLang,
    COMPUTERS,
    isLevel,
    isStep,
    DEFAULT_SETTINGS,
    isPlainObject,
    normalizeSettings,
  };
});
