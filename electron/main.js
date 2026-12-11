const { app, BrowserWindow, Menu, nativeTheme, screen } = require('electron');
const path = require('node:path');
const { defaultSize } = require('../src/layout.js');
const { registerIpc } = require('./ipc.js');
const { fitContent, centerWindow } = require('./window.js');

const MIN_WINDOW = { minWidth: 400, minHeight: 460 };
const WINDOW_TITLE = '超级井字棋';

let mainWindow = null;
let ipc = null;

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function createMainWindow() {
  const settings = ipc.getSettings();
  const workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const initial = defaultSize(settings.side, workArea);
  const win = new BrowserWindow({
    ...initial,
    ...MIN_WINDOW,
    useContentSize: true,
    show: false,
    autoHideMenuBar: true,
    title: WINDOW_TITLE,
    // 开发模式下启动时，窗口用的是 Electron 自带的图标，换成游戏自己的
    icon: path.join(__dirname, '..', 'src', 'icon-512.png'),
    backgroundColor: settings.theme === 'light' ? '#ffffff' : '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow = win;
  // 建窗时 Electron 还不知道真实的边框尺寸，按估算边框换算出的内容区偏大（125% 缩放下多出 5×7），按目标内容区重设
  fitContent(win, initial.width, initial.height);
  // BrowserWindow 的 x,y 是外框位置，而 initial 按内容区居中：连边框一起重新居中，底边才不会沉到任务栏下面
  centerWindow(win, workArea);
  // 移动窗口会改变像素取整的结果，内容区若因此偏离目标，在最终位置再校正一次
  fitContent(win, initial.width, initial.height);
  win.once('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  return win;
}

function start() {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    ipc = registerIpc({
      settingsFile: settingsFile(),
      getWindow: () => mainWindow,
      onSettingsChanged: (settings) => {
        nativeTheme.themeSource = settings.theme;
      },
    });
    nativeTheme.themeSource = ipc.getSettings().theme;
    createMainWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });
}

if (app.requestSingleInstanceLock()) {
  start();
} else {
  app.quit();
}
