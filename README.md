# 超级井字棋（Super Well Chess）

[![License: LGPL v3](https://img.shields.io/badge/License-LGPL%20v3-blue.svg)](LICENSE)

双人同屏的井字棋变体：9 个小九宫格拼成的大棋盘，外加一个“终极宫格”。你的落点决定对手下一手必须下在哪个宫格；一旦赢下一个宫格（优势宫格），终极宫格里就多出一枚终极子。所有格子占满后按连线计分，分数高的一方获胜。

**在线试玩：[GitHub Pages](https://iamfelix1111.github.io/Super_Well_Chess/) · [Netlify](https://super-well-chess.netlify.app/)**

![游戏截图](docs/screenshot.png)

规则与界面是分开的，文档和代码都各自独立：规则只决定哪里可以落子、怎样计分；界面决定这些怎样呈现，以及怎样替玩家省去不必点的落子。

| | 文档 | 代码 |
| --- | --- | --- |
| 规则 | [Super_Well_Chess.md](Super_Well_Chess.md)（游戏规则） | `src/game.js` |
| 界面 | [INTERFACE.md](INTERFACE.md)（界面说明） | `src/chain.js`、`src/layout.js`、`src/render.js`、`src/app.js` 等 |

## 规则

完整规则见 [Super_Well_Chess.md](Super_Well_Chess.md)。

- **棋盘**：9 个常规宫格（3×3 排列）加 1 个终极宫格，每个宫格都是 3×3，共 90 个位置。红方先手，轮流落子。
- **落子位置**：必须下在“对手上一手在宫内的位置”对应的宫格里——对手下在某宫的右上格，你就只能下在右上的宫格。目标宫格已满时，可以在任意未满的宫格里落子。
- **优势宫格**：一方已经连线，并且对方再也不可能在这个宫格里连线（宫格已下满，或者每一行、每一列都已有这一方的子），这个宫格就归这一方，不必等它下满。此时终极宫格的对应位置立即出现一枚这一方的终极子。
- **终极阶段**：常规宫格全部下满后，双方轮流在终极宫格剩下的空位里落子。
- **计分**：常规宫格每条连线 1 分，终极宫格每条连线 2 分；终极宫格成为优势宫格时，优势方再加 2 分。所有位置占满后结算，分高者胜。只算横线与竖线，不含对角线。

## 界面

完整说明见 [INTERFACE.md](INTERFACE.md)。

- **落子**：点击棋盘上的空位。
- **强制落子**：只剩一个合法位置时不必点，棋子闪烁三下（亮、灭、亮、灭、亮）后自动落下，它带来的连线、终极子也一起闪烁。
- **狭义连锁反应**：一手落下后又只剩一个合法位置，就会一连串自动落下去。不想等的时候，**点击任意位置**，这一串立即下完（这一下不算落子）。
- **预览**：鼠标悬停在一个可以落子的格子上时，这一手会引发的整条狭义连锁反应都用半透明显示——棋子、连线、宫格的优势边框、终极子、终极宫格的连线和边框。
- **工具栏**：重新开始（`N`）、旋转（`R`，切换终极宫格与信息区的位置：上 → 右 → 下 → 左）、主题（`T`，深色 / 浅色）。

### 画面上的标记

| 标记 | 含义 |
| --- | --- |
| 绿色框 | 当前允许落子的宫格，画在宫格外侧、贴着宫格边框。可以下任意宫格时框住整个 9×9 棋盘，终极阶段框住终极宫格；开局第一手之前和对局结束后不显示 |
| 红色 / 蓝色边框 | 这个宫格已是该方的优势宫格；边框压在宫格边框上 |
| 红圈 / 蓝圈 | 已落下的子；同色三连处画一条粗线 |
| 半透明的圈、线、边框 | 悬停预览（见上文） |
| 闪烁的棋子 | 即将自动落下的那一手 |
| 红: 00 / 蓝: 05 | 双方当前得分，始终显示两位 |
| 红方执子 / 蓝方执子 / 红胜 / 蓝胜 / 平局 | 当前执子方，或终局结果 |

## 运行

### 网页版

`src/` 目录就是一个完整的静态网站，不需要构建：

- 用浏览器直接打开 `src/index.html`；或者
- 把 `src/` 整个目录发布到任意静态托管服务（GitHub Pages、Netlify 等）。

网页版带有应用清单（PWA）：通过 http 或 https 访问时，在 Chrome / Edge 的地址栏菜单里选择“安装”，即可像桌面应用一样打开。主题和终极宫格的位置保存在浏览器本地。

### 桌面版（Electron）

需要 Node.js 22.12 或更高版本。

```bash
npm install
npm start
```

Electron 的运行时在首次启动时下载，需要联网。下载失败时可以指定镜像（PowerShell）：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
npm start
```

主题与终极宫格的位置会自动保存，下次启动时恢复。

### 测试

```bash
npm test
```

## 项目结构

规则与界面在代码里也是分开的：`game.js` 不依赖任何其他文件，也不知道界面的存在；界面的各个文件通过它导出的接口读取规则。

| 路径 | 归属 | 内容 |
| --- | --- | --- |
| `src/game.js` | 规则 | 局面分析、合法性、计分、推演（纯逻辑，不依赖界面） |
| `src/chain.js` | 界面 | 狭义连锁反应：一手落子之后一连串的强制落子 |
| `src/layout.js` | 界面 | 棋盘尺寸与窗口布局的计算 |
| `src/render.js` | 界面 | 把局面整理成要绘制的图形（棋子、连线、边框、绿框、预览） |
| `src/app.js` | 界面 | 页面逻辑：canvas 绘制、落子、悬停预览、闪烁与自动落子、设置 |
| `src/index.html`、`styles.css`、图标、`manifest.webmanifest` | 界面 | 页面与网页应用清单 |
| `electron/` | 界面 | 桌面版外壳：窗口、设置文件、重新开始的确认框 |
| `test/` | — | 单元测试（`node --test`），规则与界面各有各的测试文件 |
| `Super_Well_Chess.md` | 文档 | 游戏规则 |
| `INTERFACE.md` | 文档 | 界面说明 |
| `netlify.toml` | — | Netlify 的构建设置 |
| `.github/workflows/deploy-pages.yml` | — | 推送到 `master` 时发布到 GitHub Pages |

## 发布

- **GitHub Pages**：`.github/workflows/deploy-pages.yml` 在每次推送到 `master` 时把 `src/` 发布到 <https://iamfelix1111.github.io/Super_Well_Chess/>。首次使用需要在仓库的 Settings → Pages 里把 Build and deployment 的 Source 设为 GitHub Actions。
- **Netlify**：导入这个仓库即可，构建设置读自 `netlify.toml`（不构建，直接发布 `src/`）。地址：<https://super-well-chess.netlify.app/>。

---

## English

Super Well Chess is a two-player, same-screen tic-tac-toe variant. The board is a 3×3 arrangement of 3×3 blocks plus one extra *ultimate* block (90 cells in total). Your move's position inside its block selects the block your opponent must play in; as soon as a block is decided in your favour, one of your ultimate pieces appears in the matching cell of the ultimate block. When every cell is taken, the player with more points wins.

**Play online: [GitHub Pages](https://iamfelix1111.github.io/Super_Well_Chess/) · [Netlify](https://super-well-chess.netlify.app/)**

The rules and the interface are kept apart, in the code as well as in the documentation: the rules (`src/game.js`) only say where a move may be played and how points are scored; the interface (`src/chain.js`, `src/render.js`, `src/app.js`, …) decides how that is shown. Both documents are in Chinese: [rules](Super_Well_Chess.md), [interface](INTERFACE.md).

### Rules in short

- Red moves first. You must play in the block that matches the opponent's last move *inside* its block (top-right cell → top-right block). If that block is full, you may play in any block that still has an empty cell.
- A block belongs to a player (an **advantage block**) as soon as that player has a line in it and the opponent can no longer make one — the block is full, or every row and column already contains one of that player's pieces. The ultimate piece appears immediately; the remaining cells stay playable.
- Once all regular cells are filled, the players take turns in the empty cells of the ultimate block.
- Scoring: 1 point per line in a regular block, 2 points per line in the ultimate block, plus 2 points for the owner when the ultimate block is an advantage block. Rows and columns only; no diagonals.

### Interface

- Click a cell to place a piece.
- When only one legal move is left, the piece blinks three times and is placed automatically, together with whatever it creates. A sequence of such forced moves is a **chain reaction**; click anywhere to finish it at once (that click does not count as a move).
- Hovering over a legal cell previews the whole chain reaction — pieces, lines, block borders and ultimate pieces — at reduced opacity.
- The green frame marks the block you may play in (the whole 9×9 board when any block is allowed); a red or blue border marks an advantage block.
- Toolbar: new game (`N`), rotate (`R`, moves the ultimate block and the info panel: top → right → bottom → left), theme (`T`).
- The interface is in Chinese: 红 / 蓝 are the two scores (always two digits, e.g. 05), 红方执子 / 蓝方执子 means Red / Blue to move, 红胜 / 蓝胜 / 平局 means Red wins / Blue wins / Draw.

### Run it

The web version is the static `src/` folder: open `src/index.html` in a browser, or host the folder anywhere. It ships a web app manifest, so it can be installed as a PWA.

For the desktop version (Electron; Node.js 22.12 or later):

```bash
npm install
npm start
npm test
```

### Deploying

A GitHub Actions workflow publishes `src/` to GitHub Pages on every push to `master`; it needs **Settings → Pages → Source: GitHub Actions** to be set once. Netlify reads `netlify.toml`.

## 许可证 · License

[GNU 较宽松通用公共许可证第 3 版](LICENSE)（LGPL-3.0-only）— GNU Lesser General Public License, version 3 only.
