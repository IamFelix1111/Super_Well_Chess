/*
 * 主题：一套完整的渲染配置（界面说明的“六、主题与设置”）。
 * 每套主题描述这个界面画出来的所有样子：颜色（页面、工具栏、按钮、棋盘上的各种图形）、
 * 透明度（预览、必然的结果、琥珀色底色）、线宽与大小（都以一格的边长为单位：一格 = 50）、
 * 字体（界面文字与数字）、布局的比例（宫格间距、终极宫格的大小与间距、舞台四周的留白）。
 *
 * 页面由 apply() 把配置写成 CSS 变量（styles.css 只引用变量，不再自带主题色），
 * 画布由 app.js 把 colors 与 metrics 直接传给 Render.draw；
 * 桌面版主进程用 colors.bg 建窗。加一套主题就是在这里加一项。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SuperWellTheme = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const THEMES = ['dark', 'light'];

  // 与主题无关的公共部分：字体、线宽与大小（单位：一格 = 50，见 render.js 的换算）、布局比例
  const SHARED = {
    fonts: {
      ui: '"DengXian", "等线", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif',
      mono: '"Cascadia Mono", "Cascadia Code", Consolas, "SF Mono", Menlo, "DejaVu Sans Mono", monospace',
      // 工具栏、菜单、引导面板等界面文字的基本字号（窄窗口的各档缩小值写在样式表里）；信息区的字号按格子大小折算
      uiSize: 14,
      info: 0.8,
      infoResult: 0.9,
    },
    opacities: {
      // 悬停与悔棋的预览、必然的结果（界面说明的“十一”）
      preview: 0.55,
      certain: 0.4,
    },
    metrics: {
      grid: 1,          // 宫格网格线的粗细
      ring: 2,          // 棋子（环）的粗细；内环（双环）同粗
      ringRadius: 15,   // 棋子的半径（直径 0.6 格）
      innerRadius: 9,   // 双环内环的半径（直径 0.36 格）
      line: 3,          // 三连的连线、绿框、引导粗框的粗细
      borderReach: 1,   // 优势格边框向里外各伸的距离（边框共 2，压在宫格边框上）
      frame: 3,         // 绿框的粗细（画在宫格外侧）
      margin: 4,        // 画布在宫格区域外的留白（放得下伸出宫格的边框）
    },
    layout: {
      gapRatio: 0.8,              // 宫格之间的间距（占一格的多少）
      marginRatio: 0.6,           // 舞台四周的留白（占一格的多少）
      ultimate: { scale: 1, gapRatio: 0.8 },   // 终极宫格：与普通宫格之比；与棋盘的间距之比
    },
  };

  // 每套主题的颜色与它自己的透明度（琥珀色底色在深色里要更浓一点才看得清）
  const PALETTES = {
    dark: {
      colorScheme: 'dark',
      colors: {
        bg: '#000000',
        fg: '#ffffff',
        grid: '#ffffff',
        red: '#ff5545',
        blue: '#3d7bff',
        green: '#00dc50',
        // 规则引导的高亮与连标的底色：琥珀色，与红、蓝、绿都分得开
        guide: '#ffc400',
        toolbarBg: '#111111',
        toolbarBorder: '#2c2c2c',
        buttonBg: '#1f1f1f',
        buttonBorder: '#444444',
        buttonFg: '#f2f2f2',
        buttonHover: '#2c2c2c',
        focus: '#00dc50',
      },
      opacities: { guide: 0.3 },
    },
    light: {
      colorScheme: 'light',
      colors: {
        bg: '#ffffff',
        fg: '#1a1a1a',
        grid: '#1a1a1a',
        red: '#e00000',
        blue: '#0050e0',
        green: '#009a3a',
        guide: '#e08a00',
        toolbarBg: '#f3f3f3',
        toolbarBorder: '#d9d9d9',
        buttonBg: '#ffffff',
        buttonBorder: '#bfbfbf',
        buttonFg: '#1a1a1a',
        buttonHover: '#ececec',
        focus: '#0050e0',
      },
      opacities: { guide: 0.24 },
    },
  };

  /** 一套主题的完整配置（公共部分 + 这套主题自己的部分） */
  function themeConfig(id) {
    const own = PALETTES[id];
    if (!own) throw new RangeError(`unknown theme: ${id}`);
    return {
      id,
      colorScheme: own.colorScheme,
      colors: { ...own.colors },
      fonts: { ...SHARED.fonts },
      opacities: { ...SHARED.opacities, ...own.opacities },
      metrics: { ...SHARED.metrics },
      layout: { ...SHARED.layout, ultimate: { ...SHARED.layout.ultimate } },
    };
  }

  /** 把一套主题写进文档根元素的 CSS 变量；data-theme 照旧标在根元素上（脚本与测试都读它） */
  function apply(documentRoot, id) {
    const theme = themeConfig(id);
    documentRoot.dataset.theme = id;
    const vars = {
      '--bg': theme.colors.bg,
      '--fg': theme.colors.fg,
      '--grid': theme.colors.grid,
      '--red': theme.colors.red,
      '--blue': theme.colors.blue,
      '--green': theme.colors.green,
      '--guide': theme.colors.guide,
      '--toolbar-bg': theme.colors.toolbarBg,
      '--toolbar-border': theme.colors.toolbarBorder,
      '--button-bg': theme.colors.buttonBg,
      '--button-border': theme.colors.buttonBorder,
      '--button-fg': theme.colors.buttonFg,
      '--button-hover': theme.colors.buttonHover,
      '--focus': theme.colors.focus,
      '--font-ui': theme.fonts.ui,
      '--font-mono': theme.fonts.mono,
      '--size-ui': `${theme.fonts.uiSize}px`,
      '--size-info': String(theme.fonts.info),
      '--size-info-result': String(theme.fonts.infoResult),
      '--opacity-preview': String(theme.opacities.preview),
      '--opacity-certain': String(theme.opacities.certain),
      '--opacity-guide': String(theme.opacities.guide),
    };
    for (const [name, value] of Object.entries(vars)) documentRoot.style.setProperty(name, value);
    documentRoot.style.colorScheme = theme.colorScheme;
    return theme;
  }

  return { THEMES, themeConfig, apply };
});
