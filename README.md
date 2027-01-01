# 超级井字棋（Super Well Chess）

[![License: LGPL v3](https://img.shields.io/badge/License-LGPL%20v3-blue.svg)](LICENSE)

双人同屏（也可以和电脑下）的井字棋变体：9 个小九宫格拼成的大棋盘，外加一个“终极宫格”。你的落点决定对手下一手必须下在哪个宫格；一旦赢下一个宫格（优势宫格），终极宫格里就多出一枚终极子。所有格子占满后按连线计分，分数高的一方获胜。

**在线试玩：[GitHub Pages](https://iamfelix1111.github.io/Super_Well_Chess/) · [Netlify](https://super-well-chess.netlify.app/)**

![游戏截图](docs/screenshot.png)

规则与界面是分开的，文档和代码都各自独立：规则只决定哪里可以落子、怎样计分；界面决定这些怎样呈现，以及怎样替玩家省去不必点的落子；电脑只读取规则的答案，决定自己下一手落在哪里。哪些结果已经必然（胜负、哪一格最后是谁的子、哪个宫格是谁的优势宫格、至少还能再得几分）是从规则算出来的，算它的模块同样只读规则。

| | 文档 | 代码 |
| --- | --- | --- |
| 规则 | [Super_Well_Chess.md](Super_Well_Chess.md)（游戏规则） | `src/game.js` |
| 界面 | [INTERFACE.md](INTERFACE.md)（界面说明） | `src/chain.js`、`src/layout.js`、`src/render.js`、`src/i18n.js`、`src/tutorial.js`、`src/app.js` 等 |
| 电脑 | [INTERFACE.md](INTERFACE.md) 九（人机对弈） | `src/ai.js` |
| 必然的结果 | [Super_Well_Chess.md](Super_Well_Chess.md) 七、[INTERFACE.md](INTERFACE.md) 十一 | `src/certainty.js` |

## 规则

完整规则见 [Super_Well_Chess.md](Super_Well_Chess.md)。

- **棋盘**：9 个常规宫格（3×3 排列）加 1 个终极宫格，每个宫格都是 3×3，共 90 个位置。红方先手，轮流落子。
- **落子位置**：必须下在“对手上一手在宫内的位置”对应的宫格里——对手下在某宫的右上格，你就只能下在右上的宫格。目标宫格已满时，可以在任意未满的宫格里落子。
- **优势宫格**：宫格下满时只有一方有连线，这个宫格就是这一方的优势宫格。一方已经连线，并且对方再也不可能在这个宫格里连线（宫格已下满，或者每一行、每一列都已有这一方的子）时，它就必然是这一方的优势宫格（必然优势宫格），不必等它下满：终极宫格的对应位置立即出现一枚这一方的终极子。
- **必然的结果**：无论双方接下来怎么下都不会变的结果——胜负、某一格最后是谁的子、哪个宫格是谁的优势宫格、某一方至少还能再得几分。规则直接看得出的有必然优势宫格和它的终极子；其余的要把之后所有可能的走法都算一遍才知道（见规则的“七、必然的结果”）。
- **终极阶段**：常规宫格全部下满后，双方轮流在终极宫格剩下的空位里落子。
- **计分**：常规宫格每条连线 1 分，终极宫格每条连线 2 分；终极宫格成为优势宫格时，优势方再加 2 分。所有位置占满后结算，分高者胜。只算横线与竖线，不含对角线。

## 界面

完整说明见 [INTERFACE.md](INTERFACE.md)。

- **落子**：点击棋盘上的空位。
- **强制落子**：只剩一个合法位置时不必点，棋子闪烁三下（亮、灭、亮、灭、亮）后自动落下，它带来的连线、终极子也一起闪烁。
- **狭义连锁反应**：一手落下后又只剩一个合法位置，就会一连串自动落下去。不想等的时候，**点击任意位置**，这一串立即下完（这一下不算落子）。
- **预览**：鼠标悬停在一个可以落子的格子上时，这一手会引发的整条狭义连锁反应都用半透明显示——棋子、连线、宫格的优势边框、终极子、终极宫格的连线和边框。这一手连同连锁反应落完之后允许落子的宫格另画一个半透明的绿框（现在的绿框照旧），信息区执子方旁边半透明地显示接下来轮到的一方（“→ 蓝方”）。
- **必然的结果**：还没有发生、但无论双方怎么下都不会变的结果，都半透明地显示（不透明度 40%，与预览的 55% 分得开）：必然的子（还没下、但最后一定是这一方的）、它们连成的线、必然的优势宫格的边框和终极子（宫格下满才不透明）；信息区的得分只算已经落实的，必然还能再得的分写成半透明的“+n”，胜负已定时执子方旁边半透明地显示结果。剩余的常规空格不超过 20 格时才算（更早的局面只显示规则直接看得出的那部分），分片计算，不卡界面。
- **工具栏**：重新开始（`N`）、旋转（`R`，切换终极宫格与信息区的位置：上 → 右 → 下 → 左）、悔棋、主题菜单（深色 / 浅色，`T` 在两者间快速切换）、语言菜单、对局方式菜单。
- **悔棋**：撤掉最近一手自己选的着（连同它引起的连锁反应），以及之后的一切——人机对弈里电脑刚下的那一手也在内，电脑正在想时悔棋它就停下；对局接着下。点击后将失效的子、连线、优势边框先一起闪烁；闪烁期间点击任意位置可以跳过，立刻滚回（这一下不算落子）；不跳过的话，闪烁结束后滚回，其余的变化一次画出。鼠标悬停在「悔棋」按钮上时先预览：将失效的子、连线、边框与底色变淡，半透明地显示悔棋之后的绿框、最后一颗子（连锁反应的最后一颗强制落子）的双环、得分后面的“−n”和执子方旁边的“→ 某一方”；没有可悔的着时按钮置灰。
- **人机对弈**：在对局方式菜单里选“电脑执蓝”或“电脑执红”，棋力有入门、普通、较强三档；也可以两个人下（默认）。规则完全一样：强制落子照常自动落下，终局阶段双方照常在终极宫格里落子。轮到电脑时信息区显示“思考中”，这时你不能落子；电脑从轮到它到落子至少 1 秒，它连着下两手时每一手都看得清。对局中途可以随时换对局方式或棋力。
- **规则引导**：第一次打开时自动开始，带着你下完一整局，边下边讲规则；点在不该落子的地方会说明原因，这一局没遇到的情况最后用摆好的局面补上。看过一次（中途点“退出引导”也算）之后不再自动开始，之后可以随时从对局结果下方的「规则引导」再引导一遍。
- **回顾棋局**：对局结束后，结果下方有「回顾棋局」和「规则引导」两个小按钮。点「回顾棋局」可以一步一步重看这一局：一次自己选的着连同它引起的连锁反应是一步，翻到哪一步，棋盘上就是那一步之后的局面，这一步自己选的着是双环、它的连锁反应铺琥珀色底色（它前面同一方连着选的每一步也这样标着）；回顾栏上有「‹ 上一手」「下一手 ›」「回到结局」，键盘 ← → 翻看，Home / End 到开头、结尾，Esc 回到结局。下完的一局不删除，下次打开还是终局，可以接着回顾。
- **接着下**：没下完的一局会自动保存，下次打开接着下。
- **多语言**：界面有 11 种语言（德语、英语、西班牙语、法语、意大利语、日语、韩语、葡萄牙语、俄语、简体中文、繁體中文），默认跟随浏览器（桌面版跟随系统）的语言，可在工具栏的语言菜单里切换，选择会被记住。

### 画面上的标记

| 标记 | 含义 |
| --- | --- |
| 绿色框 | 当前允许落子的宫格，画在宫格外侧、贴着宫格边框。可以下任意宫格时框住整个 9×9 棋盘，终极阶段框住终极宫格；开局第一手之前和对局结束后不显示。鼠标悬停时，这一步落完之后允许落子的宫格另画一个半透明的绿框 |
| 红色 / 蓝色边框 | 这个宫格最后一定是该方的优势宫格；宫格下满之前是半透明的。边框压在宫格边框上 |
| 红圈 / 蓝圈 | 已落下的子；同色三连处画一条粗线。半透明的圈是必然的子，半透明的粗线是必然的线 |
| 里外两圈的红环 / 蓝环 | 自己选的着（不是自动落下的强制落子，电脑下的也算）：最近这一手；同一方连着下时，它连着下的每一手都是。这些手和它们引起的连锁反应所在的格子铺琥珀色底色 |
| 半透明的圈、线、边框、绿框 | 悬停预览（不透明度 55%，见上文）。其中圈、线、边框也有必然的结果（40%，见上文） |
| 闪烁的棋子 | 即将自动落下的那一手 |
| 琥珀色的底色与粗框 | 规则引导指出的宫格与格子 |
| 红: 00 / 蓝: 05 | 双方当前的得分（只算已经落实的），始终显示两位（文字随界面语言变化，下同） |
| 红: 03 +2 | “+2”是必然还能再得的分，半透明 |
| 红方执子 / 蓝方执子 / 红胜 / 蓝胜 / 平局 | 当前执子方，或终局结果 |
| 红方执子 红胜 | 执子方后面半透明的是必然的结果：胜负已经不会变，对局还没有结束 |
| 红方执子 → 蓝方 | 鼠标悬停在一个可以落的格子上时，执子方旁边半透明的是这一步连同连锁反应落完之后轮到的一方；悬停在「悔棋」按钮上时是悔棋之后轮到的一方 |
| 电脑执红 思考中… / 电脑执蓝 思考中… | 人机对弈：轮到电脑，它正在想 |
| 半透明的子、连线、边框、底色、绿框、双环 | 悔棋的预览：悬停在「悔棋」按钮上时，将失效的内容变淡，并预览悔棋之后的绿框、最后一颗子的双环和“−n” |

## 运行

### 网页版

`src/` 目录就是一个完整的静态网站，不需要构建：

- 用浏览器直接打开 `src/index.html`；或者
- 把 `src/` 整个目录发布到任意静态托管服务（GitHub Pages、Netlify 等）。

网页版带有应用清单（PWA）：通过 http 或 https 访问时，在 Chrome / Edge 的地址栏菜单里选择“安装”，即可像桌面应用一样打开。主题、终极宫格的位置、界面语言、对局方式、没下完的一局和规则引导的进度保存在浏览器本地。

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

主题、终极宫格的位置、界面语言、对局方式、没下完的一局和规则引导的进度会自动保存，下次启动时恢复。

### 测试

```bash
npm test
```

## 项目结构

规则与界面在代码里也是分开的：`game.js` 不依赖任何其他文件，也不知道界面的存在；界面的各个文件、电脑（`ai.js`）和必然的结果（`certainty.js`）通过它导出的接口读取规则。

| 路径 | 归属 | 内容 |
| --- | --- | --- |
| `src/game.js` | 规则 | 局面分析、合法性、计分、推演（纯逻辑，不依赖界面） |
| `src/chain.js` | 界面 | 狭义连锁反应：一手落子之后一连串的强制落子，以及这一串落完之后的局面（悬停预览的绿框、接下来轮到谁）；把一局分成每一步，认出同一方连着选的几步，悔棋撤到哪一手 |
| `src/layout.js` | 界面 | 棋盘尺寸与窗口布局的计算 |
| `src/render.js` | 界面 | 把局面整理成要绘制的图形（棋子、连线、边框、绿框、预览与预览的绿框、悔棋的预览、标出的几步的标记、必然的结果、引导的高亮） |
| `src/i18n.js` | 界面 | 界面文字的 11 种语言版本，以及按浏览器语言挑选语言、取文字的函数 |
| `src/tutorial.js` | 界面 | 规则引导的逻辑：讲哪些情况、摆好的局面、引导的进度与保存（纯逻辑，不碰页面） |
| `src/ai.js` | 电脑 | 人机对弈：三档棋力，往前推演选下一手，残局算到底（纯逻辑，不依赖界面） |
| `src/certainty.js` | 必然的结果 | 把一个局面之后所有可能的走法都走一遍，得出哪些结果是必然的；把规则上的得分分成已经落实的和必然还能再得的（纯逻辑，不依赖界面） |
| `src/settings.js` | 界面 | 设置的校验：有哪几项、默认值是什么、哪些值算对、不对的回落成什么；桌面版与网页版共用这一份（纯逻辑，不碰页面） |
| `src/app.js` | 界面 | 页面逻辑：canvas 绘制、落子、悬停预览（连锁反应、这一步落完之后的绿框与执子方）、闪烁与自动落子、悔棋（按钮、悬停预览、撤掉最近一手自己选的着、闪烁期间点击跳过）、设置、规则引导、人机对弈、回顾棋局与必然的结果的接线 |
| `src/index.html`、`styles.css`、`src/theme.js`、图标、`manifest.*.webmanifest` | 界面 | 页面、样式、两套主题的渲染配置与网页应用清单（每种界面语言一份） |
| `electron/` | 界面 | 桌面版外壳：窗口、设置文件（含没下完的一局与引导的进度）、重新开始的确认框 |
| `tools/find-positions.js` | — | 给规则引导搜索摆好的局面（开发时用） |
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

Super Well Chess is a same-screen tic-tac-toe variant for two players — or for one player against the computer. The board is a 3×3 arrangement of 3×3 blocks plus one extra *ultimate* block (90 cells in total). Your move's position inside its block selects the block your opponent must play in; as soon as a block is decided in your favour, one of your ultimate pieces appears in the matching cell of the ultimate block. When every cell is taken, the player with more points wins.

**Play online: [GitHub Pages](https://iamfelix1111.github.io/Super_Well_Chess/) · [Netlify](https://super-well-chess.netlify.app/)**

The rules and the interface are kept apart, in the code as well as in the documentation: the rules (`src/game.js`) only say where a move may be played and how points are scored; the interface (`src/chain.js`, `src/render.js`, `src/app.js`, …) decides how that is shown; the computer player (`src/ai.js`) only reads the rules' answers to pick its next move. Which results are already inevitable — who wins, which cells end up holding whose pieces, which blocks are bound to become advantage blocks, how many more points a side is sure to score — is worked out from the rules by a module of its own (`src/certainty.js`) that, like the computer, only reads them. Both documents are in Chinese: [rules](Super_Well_Chess.md), [interface](INTERFACE.md).

### Rules in short

- Red moves first. You must play in the block that matches the opponent's last move *inside* its block (top-right cell → top-right block). If that block is full, you may play in any block that still has an empty cell.
- A block is a player's **advantage block** when it is full and only that player has a line in it. As soon as that player has a line in it and the opponent can no longer make one — the block is full, or every row and column already contains one of that player's pieces — the block is *bound* to be that player's advantage block, so it counts at once: the ultimate piece appears immediately, and the remaining cells stay playable.
- **Inevitable results**: whatever both players do from here on, some things cannot change any more — who wins, which cells end up holding whose pieces, which blocks become whose advantage blocks, how many more points a side scores at least. Certain advantage blocks and their ultimate pieces can be read straight off the rules; for the rest every possible continuation has to be worked out.
- Once all regular cells are filled, the players take turns in the empty cells of the ultimate block.
- Scoring: 1 point per line in a regular block, 2 points per line in the ultimate block, plus 2 points for the owner when the ultimate block is an advantage block. Rows and columns only; no diagonals.

### Interface

- Click a cell to place a piece.
- When only one legal move is left, the piece blinks three times and is placed automatically, together with whatever it creates. A sequence of such forced moves is a **chain reaction**; click anywhere to finish it at once (that click does not count as a move).
- Hovering over a legal cell previews the whole chain reaction — pieces, lines, block borders and ultimate pieces — at reduced opacity. The block where the next move must then be made gets a translucent green frame (the current frame stays), and a translucent “→ Blue” or “→ Red” beside the side to move says whose turn it is then.
- The green frame marks the block you may play in (the whole 9×9 board when any block is allowed); a red or blue border marks a block that is bound to be an advantage block.
- **Inevitable results** are drawn translucent (40% opacity, apart from the 55% of the preview): pieces that are bound to be placed in a cell, the lines they are bound to complete, and the borders and ultimate pieces of blocks that are bound to be advantage blocks (opaque once the block is full). The info panel counts only points that have really been scored; points a side is bound to score are shown as a translucent “+n” after the score, and once the result cannot change any more it is shown translucent next to whose turn it is. The continuation is only worked out while at most 20 regular cells are free (earlier in the game only what the rules show directly is displayed), in short slices, so the interface never stalls.
- The moves a player chose — forced moves placed automatically do not count — are drawn as a double ring (one ring inside the other), and their cells and the cells of the chain reactions they caused have an amber tint. Usually that is only the last move. When the same side moves several times in a row (it moves, the chain reaction follows, and it is its turn again), every one of those moves stays marked until the other side moves. All the other pieces are single hollow rings.
- Toolbar: new game (`N`), rotate (`R`, moves the ultimate block and the info panel: top → right → bottom → left), undo, the theme menu (dark / light; `T` switches between the two), language menu, game mode menu.
- **Undo** takes back the last move a player chose, together with its chain reaction and everything after it — against the computer, the computer's reply is taken back too, and undoing while it is thinking stops that move; the game continues. The doomed pieces, lines and advantage borders blink together first — click anywhere during the blinking to skip it and take the move back at once (that click does not count as a move); otherwise the rest of the change (tints, the green frame, the last piece's double ring, the score and whose turn it is) appears once when the blinking ends. Hovering the button previews it: the doomed pieces, lines, borders and tints fade, and the green frame, the double ring on the last piece (the last forced move of the chain reaction), a translucent “−n” after the score and a translucent “→ Blue” / “→ Red” beside the side to move show what it will be. The button is grey when there is nothing to take back.
- **Against the computer**: in the game mode menu choose “Computer plays Blue” or “Computer plays Red”, with three levels of strength (Easy, Normal, Hard); by default two people play. The rules are exactly the same: forced moves still drop in by themselves, and in the final phase both sides play in the ultimate block as usual. While the computer is thinking the info panel says so and you cannot move; it takes at least one second over each move, so you can follow it even when it moves several times in a row. You can change the mode or the level at any point in a game.
- **Rules tutorial**: it starts by itself the first time you open the game and walks you through a whole game, explaining each rule as it comes up and saying why a click was not allowed. Situations that game does not produce are shown afterwards from prepared positions. Once you have seen it (clicking “Exit tutorial” midway counts), it no longer starts by itself; the small “Rules tutorial” button under the result starts it again.
- **Reviewing a game**: after a game is over, two small buttons sit under the result: “Review game” and “Rules tutorial”. “Review game” steps through the game: one step is one move a player chose together with the chain reaction it caused; at each step the board shows the position after that step, marked as it was at that moment: the move of that step drawn as a double ring with its chain reaction tinted amber, together with the same side's earlier moves in a row. The review bar has “‹ Previous”, “Next ›” and “Back to the end”; the arrow keys step, Home / End jump to the start or the end, and Esc returns to the end. A finished game is not deleted: the next time you open the game it is still there, and you can review it again.
- **Unfinished games are saved**: the next time you open the game, you continue where you left off.
- The interface speaks 11 languages (German, English, Spanish, French, Italian, Japanese, Korean, Portuguese, Russian, Simplified Chinese, Traditional Chinese). It follows your browser's preferred languages — the system language in the desktop version — until you pick a language from the toolbar; the choice is remembered. In English the info panel shows `Red: 00` / `Blue: 05` for the scores, `Red to move` / `Blue to move`, `Red wins` / `Blue wins` / `Draw` as the result, and `→ Blue` / `→ Red` beside the side to move while the mouse hovers over a legal cell.

### Run it

The web version is the static `src/` folder: open `src/index.html` in a browser, or host the folder anywhere. It ships a web app manifest (once per interface language), so it can be installed as a PWA. Settings (including the game mode), unfinished games and the tutorial's progress are kept in the browser.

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
