const { dialog, ipcMain } = require('electron');
const { SIDES } = require('../src/layout.js');
const { THEMES, isPlainObject, readSettings, writeSettings } = require('./settings.js');
const { rotateWindow } = require('./window.js');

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

    const next = {
      theme: 'theme' in patch ? patch.theme : settings.theme,
      side: 'side' in patch ? patch.side : settings.side,
    };
    const win = getWindow();
    // 换边时格子大小以渲染进程的实际视口为准，与它的 layout() 口径一致
    rotateWindow(win, settings.side, next.side, await readViewport(win));
    settings = next;
    try {
      writeSettings(settingsFile, settings);
    } catch (error) {
      console.error('Failed to save settings:', error);
    }
    onSettingsChanged(settings);
    return { ...settings };
  });

  ipcMain.handle('game:confirm-restart', async (event) => {
    requireMainWindow(event);
    const win = getWindow();
    if (!win) return false;
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: '重新开始',
      message: '当前对局尚未结束，确定重新开始吗？',
      buttons: ['确定', '取消'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  });

  return { getSettings: () => ({ ...settings }) };
}

module.exports = { registerIpc, readViewport };
