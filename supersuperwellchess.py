# module supersuperwellchess
import sys
from typing import Callable, Literal

import pygame as pg

# 棋盘布局
GAP: int = 30
BLOCK_GAP: int = 40
CELL: int = 50
BLOCK_SIZE: int = CELL * 3
WIDTH: int = GAP * 2 + BLOCK_SIZE * 3 + BLOCK_GAP * 2
HEIGHT: int = GAP * 2 + BLOCK_SIZE * 4 + BLOCK_GAP * 3

blocks: list[tuple[int, int, int]] = [
    (GAP, BLOCK_SIZE + GAP + BLOCK_GAP, 0),
    (BLOCK_SIZE + GAP + BLOCK_GAP, BLOCK_SIZE + GAP + BLOCK_GAP, 9),
    (BLOCK_SIZE * 2 + GAP + BLOCK_GAP * 2, BLOCK_SIZE + GAP + BLOCK_GAP, 18),
    (GAP, BLOCK_SIZE * 2 + GAP + BLOCK_GAP * 2, 27),
    (BLOCK_SIZE + GAP + BLOCK_GAP, BLOCK_SIZE * 2 + GAP + BLOCK_GAP * 2, 36),
    (BLOCK_SIZE * 2 + GAP + BLOCK_GAP * 2, BLOCK_SIZE * 2 + GAP + BLOCK_GAP * 2, 45),
    (GAP, BLOCK_SIZE * 3 + GAP + BLOCK_GAP * 3, 54),
    (BLOCK_SIZE + GAP + BLOCK_GAP, BLOCK_SIZE * 3 + GAP + BLOCK_GAP * 3, 63),
    (BLOCK_SIZE * 2 + GAP + BLOCK_GAP * 2, BLOCK_SIZE * 3 + GAP + BLOCK_GAP * 3, 72),
    (WIDTH // 2 - BLOCK_SIZE // 2, GAP, 81)
]

TOTAL_CELLS = 90

# 颜色
WHITE: pg.Color = pg.Color(255, 255, 255)
GREEN: pg.Color = pg.Color(0, 220, 80)
BLUE: pg.Color = pg.Color(0, 100, 255)
RED: pg.Color = pg.Color(255, 0, 0)
BLACK: pg.Color = pg.Color(0, 0, 0)

send_click_to_server: Callable[[int], None] = lambda _: None
turn_must: int = -2


class State:
    """
    游戏状态
    """

    def __init__(self, s: str | None = None) -> None:
        self.red: set[int] = set()
        self.blue: set[int] = set()
        self.last_pos: int = -1

        if s is not None:
            self.load(s)

    def load(self, s: str) -> None:
        """
        从字符串加载状态
        :param s: 字符串
        :type s: str
        :rtype: None
        """
        if not s or "|" not in s:
            return

        last_str, board_str = s.split("|", 1)
        # 加载last_pos
        self.last_pos = int(last_str) if last_str.strip() else -1

        # 清空原有数据
        self.red.clear()
        self.blue.clear()

        # 解析棋盘字符串
        board_str = board_str.strip()
        for idx in range(min(len(board_str), TOTAL_CELLS)):
            c = board_str[idx]
            if c == 'r':
                self.red.add(idx)
            elif c == 'b':
                self.blue.add(idx)

    def __str__(self) -> str:
        """
        状态序列化
        :return: 序列化的状态
        :rtype: str
        """
        board = []
        for i in range(TOTAL_CELLS):
            if i in self.red | self.red_last:
                board.append('r')
            elif i in self.blue | self.blue_last:
                board.append('b')
            else:
                board.append('0')
        board_str = ''.join(board)
        return f"{self.last_pos}|{board_str}"

    def copy(self, to: "State | None" = None) -> "State":
        """
        复制状态
        :param to: 状态复制目标
        :return: 复制的状态
        :rtype: State
        """
        if to is None:
            to = State()
        to.red.clear()
        for i in self.red:
            to.red.add(i)
        to.blue.clear()
        for i in self.blue:
            to.blue.add(i)
        to.last_pos = self.last_pos
        return to

    @property
    def turn(self) -> int:
        """当前回合"""
        return (len(self.red) + len(self.blue)) % 2

    @property
    def at_last(self) -> bool:
        """是否进入最终大棋盘阶段"""
        return len(self.red) + len(self.blue) >= 81

    @property
    def game_over(self) -> bool:
        """游戏是否结束"""
        return (len(self.red) + len(self.blue) +
                len(self.red_last) + len(self.blue_last) >= 90)

    @property
    def r_score(self) -> int:
        """红方得分"""
        return self._calc_score(True)

    @property
    def b_score(self) -> int:
        """蓝方得分"""
        return self._calc_score(False)

    def _calc_score(self, is_red: bool) -> int:
        """计算得分"""
        score = 0
        pieces = self.red | self.red_last if is_red else self.blue | self.blue_last

        for bid in range(10):
            base = bid * 9
            for line in getlines(base):
                a, b, c = line
                if a in pieces and b in pieces and c in pieces:
                    score += 1
        if 91 in self.red_last and is_red:
            score += 1
        if 91 in self.blue_last and not is_red:
            score += 1
        return score

    @property
    def red_last(self) -> set[int]:
        """红方优势格"""
        return self._get_advantage_blocks(True)

    @property
    def blue_last(self) -> set[int]:
        """蓝方优势格"""
        return self._get_advantage_blocks(False)

    def _get_advantage_blocks(self, is_red: bool) -> set[int]:
        """获取优势格编号"""
        res = set()
        my_pieces = self.red if is_red else self.blue
        enemy_pieces = self.blue if is_red else self.red

        for bid in range(10):
            if not is_block_full(bid, self):
                continue

            has_my_line = False
            has_enemy_line = False
            base = bid * 9

            for line in getlines(base):
                a, b, c = line
                if a in my_pieces and b in my_pieces and c in my_pieces:
                    has_my_line = True
                if a in enemy_pieces and b in enemy_pieces and c in enemy_pieces:
                    has_enemy_line = True

            if has_my_line and not has_enemy_line:
                res.add(81 + bid)
        return res


# 全局游戏状态
game: State = State()


def set_send_click_to_server(func: Callable[[int], None]) -> None:
    """
    设置 send_click_to_server
    :param func: 设置 send_click_to_server 的值
    :rtype: None
    """
    global send_click_to_server
    send_click_to_server = func


def set_turn_must(value: int) -> None:
    """
    设置 turn_must
    :param value: 设置 turn_must 的值
    :rtype: None
    """
    global turn_must
    turn_must = value


def getlines(base: int) -> list[tuple[int, int, int]]:
    """
    获取一个小九宫格内所有8条连线
    :param base: 小九宫格起始编号
    :return: 所有连线三元组
    :rtype: list[tuple[int, int, int]]
    """
    return [
        (base + 0, base + 1, base + 2),
        (base + 3, base + 4, base + 5),
        (base + 6, base + 7, base + 8),
        (base + 0, base + 3, base + 6),
        (base + 1, base + 4, base + 7),
        (base + 2, base + 5, base + 8)
    ]


def get_line_coords(bid: int, line_idx: int) -> tuple[tuple[int, int], tuple[int, int]]:
    """
    获取指定小棋盘与连线的屏幕坐标
    :param bid: 小棋盘编号
    :param line_idx: 连线索引(0-7)
    :return: 连线的起止坐标
    :rtype: tuple[tuple[int, int], tuple[int, int]]
    """
    x0, y0, _ = blocks[bid]
    x1 = x0 + BLOCK_SIZE
    y1 = y0 + BLOCK_SIZE
    lines = [
        ((x0, y0 + 25), (x1, y0 + 25)),
        ((x0, y0 + 75), (x1, y0 + 75)),
        ((x0, y0 + 125), (x1, y0 + 125)),
        ((x0 + 25, y0), (x0 + 25, y1)),
        ((x0 + 75, y0), (x0 + 75, y1)),
        ((x0 + 125, y0), (x0 + 125, y1)),
    ]
    return lines[line_idx]


def is_block_full(bid: int, game_: State = game) -> bool:
    """
    判断指定小棋盘是否已下满9子
    :param bid: 小棋盘编号
    :param game_: 游戏状态
    :return: 已满返回True，否则False
    :rtype: bool
    """
    cnt = 0
    for p in game_.red | game_.blue:
        if p // 9 == bid:
            cnt += 1
    return cnt >= 9


def get_allowed_block(game_: State = game) -> int:
    """
    获取当前允许落子的小棋盘
    :param game_: 游戏状态
    :return: 允许落子的棋盘编号，-1表示可任意落子
    :rtype: int
    """
    if game_.at_last:
        return 9
    if game_.last_pos == -1:
        return -1
    target = game_.last_pos % 9
    if is_block_full(target, game_):
        return -1
    return target


def is_legal(pos: int, game_: State = game) -> bool:
    """
    判断某位置是否可以落子
    :param pos: 全局落子位置
    :param game_: 游戏状态
    :return: 合法返回True，否则False
    :rtype: bool
    """
    b = get_allowed_block(game_)
    if game_.game_over:
        return False
    if pos // 9 == 9 and not game_.at_last:
        return False
    if b == -1:
        return True
    return pos // 9 == b


def draw_board(screen: pg.surface.Surface) -> None:
    """
    绘制整个九宫棋盘的网格线
    :param screen: 游戏显示窗口
    :rtype: None
    """
    for x, y, _ in blocks:
        for i in range(4):
            pg.draw.line(screen, WHITE, (x, y + i * CELL),
                         (x + BLOCK_SIZE, y + i * CELL), 1)
            pg.draw.line(screen, WHITE, (x + i * CELL, y),
                         (x + i * CELL, y + BLOCK_SIZE), 1)


def draw_all_pieces(screen: pg.surface.Surface, game_: State = game) -> None:
    """
    绘制所有红蓝棋子与胜利连线
    :param screen: 游戏显示窗口
    :param game_: 游戏状态
    :rtype: None
    """
    for pos in game_.red | game_.red_last:
        bix, biy, _ = blocks[pos // 9]
        px = bix + (pos % 3) * CELL + 25
        py = biy + (pos // 3 % 3) * CELL + 25
        pg.draw.circle(screen, RED, (px, py), 15, 2)

    for pos in game_.blue | game_.blue_last:
        bix, biy, _ = blocks[pos // 9]
        px = bix + (pos % 3) * CELL + 25
        py = biy + (pos // 3 % 3) * CELL + 25
        pg.draw.circle(screen, BLUE, (px, py), 15, 2)

    for bid in range(10):
        for line_idx in range(6):
            base = bid * 9
            a, b, c = getlines(base)[line_idx]
            if a in game_.red | game_.red_last and \
                    b in game_.red | game_.red_last and \
                    c in game_.red | game_.red_last:
                line = get_line_coords(bid, line_idx)
                pg.draw.line(screen, RED, line[0], line[1], 3)
            if a in game_.blue | game_.blue_last and \
                    b in game_.blue | game_.blue_last and \
                    c in game_.blue | game_.blue_last:
                line = get_line_coords(bid, line_idx)
                pg.draw.line(screen, BLUE, line[0], line[1], 3)


def draw_special_border(screen: pg.surface.Surface, game_: State = game) -> None:
    """
    绘制格子提示框
    :param screen: 游戏显示窗口
    :param game_: 游戏状态
    :rtype: None
    """
    for bid in range(10):
        x, y, _ = blocks[bid]
        if 81 + bid in game_.red_last:
            pg.draw.rect(screen, RED, (x - 1, y - 1, BLOCK_SIZE + 2, BLOCK_SIZE + 2), 2)
        elif 81 + bid in game_.blue_last:
            pg.draw.rect(screen, BLUE, (x - 1, y - 1, BLOCK_SIZE + 2, BLOCK_SIZE + 2), 2)
    bid = get_allowed_block(game_)
    if bid != -1:
        x, y, _ = blocks[bid]
        pg.draw.rect(screen, GREEN, (x - 2, y - 2, BLOCK_SIZE + 4, BLOCK_SIZE + 4), 3)


def handle_click_client(mx: int, my: int, game_: State = game) -> None:
    """
    处理鼠标点击落子
    :param mx: 鼠标点击x坐标
    :param my: 鼠标点击y坐标
    :param game_: 游戏状态
    :rtype: None
    """
    if turn_must != -1 and turn_must != game_.turn:
        return
    pos = -1
    for (bx, by, bid) in blocks:
        if bx <= mx < bx + BLOCK_SIZE and by <= my < by + BLOCK_SIZE:
            dx = (mx - bx) // CELL
            dy = (my - by) // CELL
            pos = bid + dy * 3 + dx
            break
    if pos != -1 and \
            pos not in game_.red and pos not in game_.red_last and \
            pos not in game_.blue and pos not in game_.blue_last and \
            is_legal(pos, game_):
        send_click_to_server(pos)


def handle_click_server(pos: int, _turn_must: int = -1, game_: State = game) -> None:
    """
    处理鼠标点击落子
    :param pos: 落子位置
    :param _turn_must: 落子方
    :param game_: 游戏状态
    :rtype: None
    """
    if _turn_must != -1 and _turn_must != game_.turn:
        return
    if pos == -1 or\
            pos in game_.red or pos in game_.red_last or\
            pos in game_.blue or pos in game_.blue_last or\
            not is_legal(pos, game_):
        return
    bid = pos // 9
    if not is_block_full(bid, game_):
        if game_.turn == 0:
            game_.red.add(pos)
        else:
            game_.blue.add(pos)
        game_.last_pos = pos


def process(game_: State = game) -> None:
    if game_.at_last:
        for i in game_.red_last:
            game_.red.add(i)
        for i in game_.blue_last:
            game_.blue.add(i)


def display_turn_tip(
        screen: pg.surface.Surface,
        font: pg.font.Font,
        current: pg.Color = WHITE,
        game_: State = game) -> None:
    """
    显示分数和回合提示
    :param screen: 游戏显示窗口
    :param font: 字体
    :param current: 当前方颜色
    :param game_: 游戏状态
    :rtype: None
    """
    screen.blit(font.render(f'红: {game_.r_score}', True, RED),
                (GAP + BLOCK_SIZE / 2 - 40, GAP + BLOCK_SIZE / 2 - 40))
    screen.blit(font.render(f'蓝: {game_.b_score}', True, BLUE),
                (GAP + BLOCK_SIZE / 2 - 40, GAP + BLOCK_SIZE / 2))
    if not game_.game_over:
        if turn_must == -2:
            t1 = font.render("不可", True, current)
            t2 = font.render("落子", True, current)
        elif game_.turn == 0:
            t1 = font.render("红方", True, RED)
            t2 = font.render("执子", True, RED)
        else:
            t1 = font.render("蓝方", True, BLUE)
            t2 = font.render("执子", True, BLUE)
        screen.blit(t1, (WIDTH - GAP - BLOCK_SIZE / 2 - 40, GAP + BLOCK_SIZE / 2 - 40))
        screen.blit(t2, (WIDTH - GAP - BLOCK_SIZE / 2 - 40, GAP + BLOCK_SIZE / 2))


def display_end(screen: pg.surface.Surface, font: pg.font.Font, game_: State = game) -> None:
    """
    显示结束
    :param screen: 游戏显示窗口
    :param font: 字体
    :param game_: 游戏状态
    :rtype: None
    """
    if game_.game_over:
        txt = font.render('平局', True, WHITE)
        if game_.r_score > game_.b_score:
            txt = font.render('红胜', True, RED)
        elif game_.b_score > game_.r_score:
            txt = font.render('蓝胜', True, BLUE)
        screen.blit(txt, (WIDTH - GAP - BLOCK_SIZE / 2 - 40, GAP + BLOCK_SIZE / 2 - 20))


def render(
        screen: pg.surface.Surface,
        font: pg.font.Font,
        current: pg.Color = WHITE,
        game_: State = game):
    """
    渲染
    :param screen: 游戏显示窗口
    :param font: 字体
    :param current: 当前方颜色
    :param game_: 游戏状态
    :rtype: None
    """
    screen.fill(BLACK)
    draw_board(screen)
    draw_all_pieces(screen, game_)
    draw_special_border(screen, game_)
    display_turn_tip(screen, font, current, game_)
    display_end(screen, font, game_)


def print_err(*values: object, sep: str | None = " ",
              end: str | None = "\n", flush: Literal[False] = False) -> None:
    """
    Prints the values to sys.stderr.
    :param values: values to print.
    :param sep: string inserted between values, default a space.
    :param end: string appended after the last value, default a newline.
    :param flush: whether to forcibly flush the stream.
    :rtype: None
    """
    print(*values, sep=sep, end=end, file=sys.stderr, flush=flush)
