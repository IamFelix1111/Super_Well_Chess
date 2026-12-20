const { dialog, ipcMain } = require('electron');
const { SIDES } = require('../src/layout.js');
const { AUTO, resolve, t } = require('../src/i18n.js');
const { THEMES, isLang, COMPUTERS, isLevel, isStep, isPlainObject, readSettings, writeSettings } = require('./settings.js');
const { rotateWindow } = require('./window.js');
const { cleanGame, cleanTutorial } = require('../src/tutorial.js');

// 视口与内容区在非 100% 缩放下可能相差 1 像素
const VIEWPORT_TOLERANCE = 2;
const VIEWPORT_TIMEOUT = 500;
const VIEWPORT_POLL = 50;

/**
 * 等渲染进程反映出窗口当前的内容区尺寸后，返回它此刻的视口尺寸。
 * 窗口刚调整过大小时渲染进程可能还没处理完，此刻读到的是过期的视口，
 * 按它换算会把窗口越转越小。窗口已销毁、读不到或一直对不上时返回 null。
 */
async function readViewport(win, { timeoutMs = VIEWPORT_TIMEOUT, pollMs = VIEWPORT_POLL } = {}) {
  if (!win || win.isDestroyed()) return null;
  const deadline = Date.now() + timeoutMs;
  try {
    for (;;) {
      const size = await win.webContents.executeJavaScript(
        '[document.documentElement.clientWidth, document.documentElement.clientHeight]',
        false,
      );
      const [width, height] = win.getContentSize();
      const fresh = Array.isArray(size) && size.length === 2 && size.every((n) => Number.isInteger(n) && n >= 0)
        && Math.abs(size[0] - width) <= VIEWPORT_TOLERANCE && Math.abs(size[1] - height) <= VIEWPORT_TOLERANCE;
      if (fresh) return { width: size[0], height: size[1] };
      if (Date.now() >= deadline) return null;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  } catch (error) {
    // 窗口已销毁或读不到视口：退回主进程量到的内容区
    return null;
  }
}

/**
 * 注册渲染进程可调用的 IPC。设置以主进程内存中的副本为准，
 * 每次调用都校验发送方确实是主窗口的顶层页面。
 */
function registerIpc({ settingsFile, getWindow, onSettingsChanged = () => {} }) {
  let settings = readSettings(settingsFile);

  function requireMainWindow(event) {
    const win = getWindow();
    const trusted = win && !win.isDestroyed()
      && event.sender === win.webContents
      && event.senderFrame === win.webContents.mainFrame;
    if (!trusted) throw new Error('Rejected IPC from an untrusted sender');
  }

  ipcMain.handle('settings:get', (event) => {
    requireMainWindow(event);
    return { ...settings };
  });

  ipcMain.handle('settings:set', async (event, patch) => {
    requireMainWindow(event);
    if (!isPlainObject(patch)) throw new TypeError('settings patch must be an object');
    if ('theme' in patch && !THEMES.includes(patch.theme)) throw new TypeError(`unknown theme: ${patch.theme}`);
    if ('side' in patch && !SIDES.includes(patch.side)) throw new TypeError(`unknown side: ${patch.side}`);
    if ('lang' in patch && !isLang(patch.lang)) throw new TypeError(`unknown language: ${patch.lang}`);
    if ('computer' in patch && !COMPUTERS.includes(patch.computer)) throw new TypeError(`unknown computer side: ${patch.computer}`);
    if ('level' in patch && !isLevel(patch.level)) throw new TypeError(`unknown level: ${patch.level}`);
    // 一局的着法、回顾到第几步与引导的进度由页面记下（每落一子、每翻一步、每讲一张卡片都会发来）：只校验形状
    if ('game' in patch && patch.game !== null && !cleanGame(patch.game)) throw new TypeError('game must be a list of cells');
    if ('review' in patch && !isStep(patch.review)) throw new TypeError('review must be null or a non-negative integer');
    if ('tutorial' in patch && !isPlainObject(patch.tutorial)) throw new TypeError('tutorial progress must be an object');

    const next = {
      theme: 'theme' in patch ? patch.theme : settings.theme,
      side: 'side' in patch ? patch.side : settings.side,
      lang: 'lang' in patch ? patch.lang : settings.lang,
      computer: 'computer' in patch ? patch.computer : settings.computer,
      level: 'level' in patch ? patch.level : settings.level,
      game: 'game' in patch ? cleanGame(patch.game) : settings.game,
      review: 'review' in patch ? patch.review : settings.review,
      tutorial: 'tutorial' in patch ? cleanTutorial(patch.tutorial) : settings.tutorial,
    };
    const win = getWindow();
    // 换边时格子大小以渲染进程的实际视口为准，与它的 layout() 口径一致；不换边就不必去问页面
    rotateWindow(win, settings.side, next.side, next.side === settings.side ? null : await readViewport(win));
    settings = next;
    try {
      writeSettings(settingsFile, settings);
    } catch (error) {
      console.error('Failed to save settings:', error);
    }
    onSettingsChanged(settings);
    return { ...settings };
  });

  ipcMain.handle('game:confirm-restart', async (event, lang) => {
    requireMainWindow(event);
    const win = getWindow();
    if (!win) return false;
    // 对话框用页面正在显示的语言，由页面随请求带来；不是语言代码时退回英语
    const language = resolve(typeof lang === 'string' ? lang : AUTO, []);
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: t(language, 'confirm-title'),
      message: t(language, 'confirm-message'),
      buttons: [t(language, 'confirm-ok'), t(language, 'confirm-cancel')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  });

  return { getSettings: () => ({ ...settings }) };
}

module.exports = { registerIpc, readViewport };
