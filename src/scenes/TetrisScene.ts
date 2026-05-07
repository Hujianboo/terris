import Phaser from "phaser";

type Cell = number;
type Matrix = Cell[][];
type PieceType = "I" | "J" | "L" | "O" | "S" | "T" | "Z";

interface Piece {
  type: PieceType;
  matrix: Matrix;
  x: number;
  y: number;
}

interface TouchState {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
}

const COLS = 10;
const ROWS = 20;
const CELL = 28;
const BOARD_X = 340;
const BOARD_Y = 86;
const PANEL_RADIUS = 8;
const DROP_START_MS = 850;
const SOFT_DROP_MS = 45;
const LOCK_DELAY_MS = 420;
const LINE_CLEAR_LOCK_DELAY_MS = 90;
const CLEAR_ANIMATION_MS = 280;
const HIGH_SCORE_KEY = "phaser-tetris-high-score";

const COLORS: Record<PieceType, number> = {
  I: 0x36c9f4,
  J: 0x4f7cff,
  L: 0xffa834,
  O: 0xffd84d,
  S: 0x44d17a,
  T: 0xb26cff,
  Z: 0xff5a6d,
};

const SHAPES: Record<PieceType, Matrix> = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
};

const KICK_TESTS = [0, -1, 1, -2, 2];

export class TetrisScene extends Phaser.Scene {
  private board: Matrix = [];
  private current: Piece | null = null;
  private ghost: Piece | null = null;
  private holdType: PieceType | null = null;
  private canHold = true;
  private bag: PieceType[] = [];
  private nextQueue: PieceType[] = [];
  private score = 0;
  private lines = 0;
  private level = 1;
  private highScore = 0;
  private dropTimer = 0;
  private lockTimer = 0;
  private isSoftDropping = false;
  private isPaused = false;
  private isGameOver = false;
  private isClearing = false;
  private clearingRows = new Set<number>();
  private touchState: TouchState | null = null;

  private boardLayer!: Phaser.GameObjects.Container;
  private ghostLayer!: Phaser.GameObjects.Container;
  private pieceLayer!: Phaser.GameObjects.Container;
  private gridLayer!: Phaser.GameObjects.Container;
  private uiLayer!: Phaser.GameObjects.Container;
  private scoreText!: Phaser.GameObjects.Text;
  private linesText!: Phaser.GameObjects.Text;
  private levelText!: Phaser.GameObjects.Text;
  private highScoreText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private nextPanel!: Phaser.GameObjects.Container;
  private holdPanel!: Phaser.GameObjects.Container;

  constructor() {
    super("TetrisScene");
  }

  create(): void {
    this.highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) ?? 0);
    this.board = this.createEmptyBoard();
    this.createBackground();
    this.createBoardFrame();
    this.createPanels();
    this.createControls();
    this.createInput();
    this.resetGame();
  }

  update(_time: number, delta: number): void {
    if (this.isPaused || this.isGameOver || this.isClearing || !this.current) {
      return;
    }

    const isGrounded = this.collides(this.current, 0, 1);
    if (isGrounded) {
      const lockDelay = this.wouldCurrentPieceCompleteLine()
        ? LINE_CLEAR_LOCK_DELAY_MS
        : LOCK_DELAY_MS;
      this.lockTimer += delta;
      if (this.lockTimer >= lockDelay) {
        this.lockPiece();
        return;
      }
    }

    const dropInterval = this.isSoftDropping
      ? SOFT_DROP_MS
      : Math.max(110, DROP_START_MS - (this.level - 1) * 70);

    this.dropTimer += delta;
    if (this.dropTimer >= dropInterval) {
      this.dropTimer = 0;
      if (!this.tryMove(0, 1)) {
        return;
      } else {
        if (this.isSoftDropping) {
          this.addScore(1);
        }
      }
    }
  }

  private createBackground(): void {
    this.add.rectangle(480, 360, 960, 720, 0x121418);

    const title = this.add
      .text(64, 42, "TETRIS", {
        fontFamily: "Inter, Arial, sans-serif",
        fontSize: "38px",
        color: "#f4f7fb",
        fontStyle: "700",
      })
      .setOrigin(0, 0);

    this.add
      .text(title.x, title.y + 46, "Phaser Edition", {
        fontFamily: "Inter, Arial, sans-serif",
        fontSize: "15px",
        color: "#aeb7c5",
      })
      .setOrigin(0, 0);
  }

  private createBoardFrame(): void {
    this.add
      .rectangle(
        BOARD_X + (COLS * CELL) / 2,
        BOARD_Y + (ROWS * CELL) / 2,
        COLS * CELL + 24,
        ROWS * CELL + 24,
        0x202631,
      )
      .setStrokeStyle(2, 0x3a4353);

    this.add.rectangle(
      BOARD_X + (COLS * CELL) / 2,
      BOARD_Y + (ROWS * CELL) / 2,
      COLS * CELL,
      ROWS * CELL,
      0x0e1117,
    );

    this.gridLayer = this.add.container(BOARD_X, BOARD_Y);
    for (let x = 0; x <= COLS; x += 1) {
      this.gridLayer.add(
        this.add.line(0, 0, x * CELL, 0, x * CELL, ROWS * CELL, 0x222a36, 0.65).setOrigin(0, 0),
      );
    }
    for (let y = 0; y <= ROWS; y += 1) {
      this.gridLayer.add(
        this.add.line(0, 0, 0, y * CELL, COLS * CELL, y * CELL, 0x222a36, 0.65).setOrigin(0, 0),
      );
    }

    this.boardLayer = this.add.container(BOARD_X, BOARD_Y);
    this.ghostLayer = this.add.container(BOARD_X, BOARD_Y);
    this.pieceLayer = this.add.container(BOARD_X, BOARD_Y);
  }

  private createPanels(): void {
    this.uiLayer = this.add.container(0, 0);
    this.nextPanel = this.add.container(664, 92);
    this.holdPanel = this.add.container(64, 140);

    this.drawPanel(this.nextPanel, 210, 250, "NEXT");
    this.drawPanel(this.holdPanel, 210, 142, "HOLD");

    const stats = this.add.container(64, 314);
    this.drawPanel(stats, 210, 218, "STATS");

    this.scoreText = this.statText(stats, 24, 46, "Score", "0");
    this.linesText = this.statText(stats, 24, 92, "Lines", "0");
    this.levelText = this.statText(stats, 24, 138, "Level", "1");
    this.highScoreText = this.statText(stats, 24, 184, "Best", String(this.highScore));

    const help = this.add.container(664, 384);
    this.drawPanel(help, 210, 214, "CONTROLS");
    const controls = [
      "Move: Arrow / A D",
      "Rotate: Up / W / Q E",
      "Drop: Space",
      "Hold: Shift / C",
      "Pause: P",
      "Restart: R",
    ];
    controls.forEach((line, index) => {
      help.add(
        this.add.text(22, 44 + index * 26, line, {
          fontFamily: "Inter, Arial, sans-serif",
          fontSize: "14px",
          color: "#c9d2df",
        }),
      );
    });

    this.statusText = this.add
      .text(480, 660, "", {
        fontFamily: "Inter, Arial, sans-serif",
        fontSize: "18px",
        color: "#f4f7fb",
        align: "center",
      })
      .setOrigin(0.5);

    this.uiLayer.add([this.nextPanel, this.holdPanel, stats, help, this.statusText]);
  }

  private createControls(): void {
    const buttons = [
      { x: 112, y: 604, label: "Hold", action: () => this.holdCurrentPiece() },
      { x: 212, y: 604, label: "Pause", action: () => this.togglePause() },
      { x: 742, y: 626, label: "Left", action: () => this.tryMove(-1, 0) },
      { x: 848, y: 626, label: "Right", action: () => this.tryMove(1, 0) },
      { x: 795, y: 574, label: "Rotate", action: () => this.rotateCurrent(1) },
      { x: 795, y: 678, label: "Drop", action: () => this.hardDrop() },
    ];

    buttons.forEach((button) => {
      const rect = this.add
        .rectangle(button.x, button.y, 82, 38, 0x2b3341, 0.92)
        .setStrokeStyle(1, 0x536074)
        .setInteractive({ useHandCursor: true })
        .on("pointerdown", button.action);
      const text = this.add
        .text(button.x, button.y, button.label, {
          fontFamily: "Inter, Arial, sans-serif",
          fontSize: "13px",
          color: "#eef3fa",
        })
        .setOrigin(0.5);
      this.uiLayer.add([rect, text]);
    });
  }

  private createInput(): void {
    if (!this.input.keyboard) {
      return;
    }

    this.input.keyboard.on("keydown-LEFT", () => this.tryMove(-1, 0));
    this.input.keyboard.on("keydown-RIGHT", () => this.tryMove(1, 0));
    this.input.keyboard.on("keydown-A", () => this.tryMove(-1, 0));
    this.input.keyboard.on("keydown-D", () => this.tryMove(1, 0));
    this.input.keyboard.on("keydown-UP", () => this.rotateCurrent(1));
    this.input.keyboard.on("keydown-W", () => this.rotateCurrent(1));
    this.input.keyboard.on("keydown-E", () => this.rotateCurrent(1));
    this.input.keyboard.on("keydown-Q", () => this.rotateCurrent(-1));
    this.input.keyboard.on("keydown-SPACE", () => this.hardDrop());
    this.input.keyboard.on("keydown-SHIFT", () => this.holdCurrentPiece());
    this.input.keyboard.on("keydown-C", () => this.holdCurrentPiece());
    this.input.keyboard.on("keydown-P", () => this.togglePause());
    this.input.keyboard.on("keydown-R", () => this.resetGame());
    this.input.keyboard.on("keydown-S", () => {
      this.isSoftDropping = true;
    });
    this.input.keyboard.on("keyup-S", () => {
      this.isSoftDropping = false;
    });
    this.input.keyboard.on("keydown-DOWN", () => {
      this.isSoftDropping = true;
    });
    this.input.keyboard.on("keyup-DOWN", () => {
      this.isSoftDropping = false;
    });

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      this.touchState = {
        pointerId: pointer.id,
        startX: pointer.x,
        startY: pointer.y,
        lastX: pointer.x,
        lastY: pointer.y,
        moved: false,
      };
    });

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (!this.touchState || this.touchState.pointerId !== pointer.id) {
        return;
      }
      const dx = pointer.x - this.touchState.lastX;
      const dy = pointer.y - this.touchState.lastY;
      if (Math.abs(dx) >= 34) {
        this.tryMove(dx > 0 ? 1 : -1, 0);
        this.touchState.lastX = pointer.x;
        this.touchState.moved = true;
      }
      if (dy >= 34) {
        this.tryMove(0, 1);
        this.touchState.lastY = pointer.y;
        this.touchState.moved = true;
      }
    });

    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => {
      if (!this.touchState || this.touchState.pointerId !== pointer.id) {
        return;
      }
      const totalDy = pointer.y - this.touchState.startY;
      if (!this.touchState.moved) {
        this.rotateCurrent(1);
      } else if (totalDy > 120) {
        this.hardDrop();
      }
      this.touchState = null;
    });
  }

  private resetGame(): void {
    this.board = this.createEmptyBoard();
    this.current = null;
    this.ghost = null;
    this.holdType = null;
    this.canHold = true;
    this.bag = [];
    this.nextQueue = [];
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.dropTimer = 0;
    this.lockTimer = 0;
    this.isSoftDropping = false;
    this.isPaused = false;
    this.isGameOver = false;
    this.isClearing = false;
    this.clearingRows.clear();
    this.statusText.setText("");

    while (this.nextQueue.length < 5) {
      this.nextQueue.push(this.takeFromBag());
    }
    this.spawnPiece();
    this.renderAll();
  }

  private createEmptyBoard(): Matrix {
    return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(0));
  }

  private drawPanel(
    target: Phaser.GameObjects.Container,
    width: number,
    height: number,
    title: string,
  ): void {
    const bg = this.add
      .rectangle(0, 0, width, height, 0x1b2029, 0.96)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x384252);
    bg.setData("radius", PANEL_RADIUS);
    target.add(bg);
    target.add(
      this.add.text(18, 16, title, {
        fontFamily: "Inter, Arial, sans-serif",
        fontSize: "13px",
        color: "#8794a8",
        fontStyle: "700",
      }),
    );
  }

  private statText(
    target: Phaser.GameObjects.Container,
    x: number,
    y: number,
    label: string,
    value: string,
  ): Phaser.GameObjects.Text {
    target.add(
      this.add.text(x, y, label, {
        fontFamily: "Inter, Arial, sans-serif",
        fontSize: "13px",
        color: "#8794a8",
      }),
    );
    const text = this.add.text(x + 88, y - 3, value, {
      fontFamily: "Inter, Arial, sans-serif",
      fontSize: "22px",
      color: "#f4f7fb",
      fontStyle: "700",
    });
    target.add(text);
    return text;
  }

  private spawnPiece(type = this.nextQueue.shift() ?? this.takeFromBag()): void {
    while (this.nextQueue.length < 5) {
      this.nextQueue.push(this.takeFromBag());
    }

    this.current = {
      type,
      matrix: this.cloneMatrix(SHAPES[type]),
      x: Math.floor(COLS / 2) - Math.ceil(SHAPES[type][0].length / 2),
      y: type === "I" ? -1 : 0,
    };
    this.canHold = true;
    this.lockTimer = 0;
    this.dropTimer = 0;

    if (this.collides(this.current, 0, 0)) {
      this.finishGame();
      return;
    }

    this.updateGhost();
    this.renderAll();
  }

  private takeFromBag(): PieceType {
    if (this.bag.length === 0) {
      this.bag = Phaser.Utils.Array.Shuffle<PieceType>(["I", "J", "L", "O", "S", "T", "Z"]);
    }
    return this.bag.pop() ?? "T";
  }

  private tryMove(dx: number, dy: number): boolean {
    if (!this.current || this.isPaused || this.isGameOver || this.isClearing) {
      return false;
    }
    if (this.collides(this.current, dx, dy)) {
      return false;
    }
    this.current.x += dx;
    this.current.y += dy;
    if (dx !== 0 || dy < 0) {
      this.lockTimer = 0;
    }
    this.updateGhost();
    this.renderAll();
    return true;
  }

  private rotateCurrent(direction: 1 | -1): void {
    if (!this.current || this.isPaused || this.isGameOver || this.isClearing) {
      return;
    }
    if (this.current.type === "O") {
      return;
    }

    const rotated = this.rotateMatrix(this.current.matrix, direction);
    for (const kick of KICK_TESTS) {
      const candidate: Piece = {
        ...this.current,
        matrix: rotated,
        x: this.current.x + kick,
      };
      if (!this.collides(candidate, 0, 0)) {
        this.current.matrix = rotated;
        this.current.x += kick;
        this.lockTimer = 0;
        this.updateGhost();
        this.renderAll();
        return;
      }
    }
  }

  private hardDrop(): void {
    if (!this.current || this.isPaused || this.isGameOver || this.isClearing || !this.ghost) {
      return;
    }
    const distance = this.ghost.y - this.current.y;
    this.current.y = this.ghost.y;
    this.addScore(distance * 2);
    this.lockPiece();
  }

  private holdCurrentPiece(): void {
    if (!this.current || !this.canHold || this.isPaused || this.isGameOver || this.isClearing) {
      return;
    }

    const held = this.holdType;
    this.holdType = this.current.type;
    this.current = null;
    this.canHold = false;

    if (held) {
      this.spawnPiece(held);
    } else {
      this.spawnPiece();
    }
    this.renderAll();
  }

  private togglePause(): void {
    if (this.isGameOver || this.isClearing) {
      return;
    }
    this.isPaused = !this.isPaused;
    this.statusText.setText(this.isPaused ? "Paused" : "");
  }

  private lockPiece(): void {
    if (!this.current) {
      return;
    }

    this.forEachCell(this.current, (boardX, boardY) => {
      if (boardY >= 0) {
        this.board[boardY][boardX] = COLORS[this.current!.type];
      }
    });

    this.current = null;
    this.ghost = null;
    this.renderAll();

    const completedRows = this.findCompletedRows();
    if (completedRows.length > 0) {
      this.playLineClearAnimation(completedRows);
      return;
    }

    this.spawnPiece();
  }

  private findCompletedRows(): number[] {
    const rows: number[] = [];
    for (let y = ROWS - 1; y >= 0; y -= 1) {
      if (this.board[y].every(Boolean)) {
        rows.push(y);
      }
    }
    return rows;
  }

  private clearCompletedRows(rows: number[]): void {
    const rowSet = new Set(rows);
    this.board = this.board.filter((_row, y) => !rowSet.has(y));
    while (this.board.length < ROWS) {
      this.board.unshift(Array<Cell>(COLS).fill(0));
    }
  }

  private wouldCurrentPieceCompleteLine(): boolean {
    if (!this.current) {
      return false;
    }

    const occupiedCounts = this.board.map((row) => row.filter(Boolean).length);
    this.forEachCell(this.current, (boardX, boardY) => {
      if (boardY >= 0 && boardX >= 0 && boardX < COLS) {
        occupiedCounts[boardY] += 1;
      }
    });

    return occupiedCounts.some((count) => count >= COLS);
  }

  private playLineClearAnimation(rows: number[]): void {
    this.isClearing = true;
    this.clearingRows = new Set(rows);
    this.statusText.setText("");
    this.renderBoard();

    rows.forEach((rowY, rowIndex) => {
      this.board[rowY].forEach((color, x) => {
        const blockX = BOARD_X + x * CELL;
        const blockY = BOARD_Y + rowY * CELL;
        this.addBlockExplosion(blockX, blockY, color || 0xffffff, rowIndex * 35);
      });
    });

    this.time.delayedCall(CLEAR_ANIMATION_MS, () => {
      const cleared = rows.length;
      const lineScores = [0, 100, 300, 500, 800];

      this.clearCompletedRows(rows);
      this.clearingRows.clear();
      this.lines += cleared;
      this.level = Math.floor(this.lines / 10) + 1;
      this.addScore(lineScores[cleared] * this.level);
      this.isClearing = false;
      this.spawnPiece();
    });
  }

  private addBlockExplosion(x: number, y: number, color: number, delay: number): void {
    const centerX = x + CELL / 2;
    const centerY = y + CELL / 2;
    const shardGrid = 4;
    const shardStep = (CELL - 6) / shardGrid;

    for (let row = 0; row < shardGrid; row += 1) {
      for (let col = 0; col < shardGrid; col += 1) {
        const startX = x + 3 + col * shardStep + shardStep / 2;
        const startY = y + 3 + row * shardStep + shardStep / 2;
        const localX = startX - centerX;
        const localY = startY - centerY;
        const angle = Math.atan2(localY, localX) + Phaser.Math.FloatBetween(-0.42, 0.42);
        const distance = Phaser.Math.Between(18, 42) + Math.hypot(localX, localY) * 0.7;
        const shardColor = row === 0 && col % 2 === 0 ? 0xffffff : color;
        const shardAlpha = shardColor === 0xffffff ? 0.35 : 0.96;
        const shard = this.add
          .rectangle(
            startX,
            startY,
            Phaser.Math.Between(4, 7),
            Phaser.Math.Between(4, 7),
            shardColor,
            shardAlpha,
          )
          .setDepth(22)
          .setStrokeStyle(1, 0xffffff, shardColor === 0xffffff ? 0.08 : 0.14);

        this.tweens.add({
          targets: shard,
          x: startX + Math.cos(angle) * distance,
          y: startY + Math.sin(angle) * distance,
          angle: Phaser.Math.Between(-160, 160),
          alpha: 0,
          scale: 0.2,
          duration: Phaser.Math.Between(210, 290),
          delay,
          ease: "Cubic.easeOut",
          onComplete: () => shard.destroy(),
        });
      }
    }
  }

  private finishGame(): void {
    this.isGameOver = true;
    this.current = null;
    this.ghost = null;
    this.statusText.setText("Game Over - Press R");
    this.renderAll();
  }

  private addScore(points: number): void {
    this.score += points;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
    }
    this.updateText();
  }

  private updateGhost(): void {
    if (!this.current) {
      this.ghost = null;
      return;
    }
    const ghost = {
      ...this.current,
      matrix: this.cloneMatrix(this.current.matrix),
    };
    while (!this.collides(ghost, 0, 1)) {
      ghost.y += 1;
    }
    this.ghost = ghost;
  }

  private collides(piece: Piece, dx: number, dy: number): boolean {
    let collided = false;
    this.forEachCell(
      piece,
      (boardX, boardY) => {
        if (boardX < 0 || boardX >= COLS || boardY >= ROWS) {
          collided = true;
          return;
        }
        if (boardY >= 0 && this.board[boardY][boardX]) {
          collided = true;
        }
      },
      dx,
      dy,
    );
    return collided;
  }

  private forEachCell(
    piece: Piece,
    callback: (boardX: number, boardY: number) => void,
    dx = 0,
    dy = 0,
  ): void {
    piece.matrix.forEach((row, y) => {
      row.forEach((value, x) => {
        if (!value) {
          return;
        }
        callback(piece.x + x + dx, piece.y + y + dy);
      });
    });
  }

  private renderAll(): void {
    this.renderBoard();
    this.renderGhost();
    this.renderCurrentPiece();
    this.renderSidePanels();
    this.updateText();
  }

  private renderBoard(): void {
    this.boardLayer.removeAll(true);
    this.board.forEach((row, y) => {
      if (this.clearingRows.has(y)) {
        return;
      }
      row.forEach((value, x) => {
        if (value) {
          this.boardLayer.add(this.createBlock(x, y, value));
        }
      });
    });
  }

  private renderGhost(): void {
    this.ghostLayer.removeAll(true);
    if (!this.ghost || this.isGameOver) {
      return;
    }
    this.forEachCell(this.ghost, (x, y) => {
      if (y >= 0) {
        this.ghostLayer.add(this.createBlock(x, y, 0xffffff, 0.13));
      }
    });
  }

  private renderCurrentPiece(): void {
    this.pieceLayer.removeAll(true);
    if (!this.current) {
      return;
    }
    this.forEachCell(this.current, (x, y) => {
      if (y >= 0) {
        this.pieceLayer.add(this.createBlock(x, y, COLORS[this.current!.type]));
      }
    });
  }

  private renderSidePanels(): void {
    this.nextPanel.removeBetween(2, this.nextPanel.length, true);
    this.holdPanel.removeBetween(2, this.holdPanel.length, true);

    this.nextQueue.slice(0, 4).forEach((type, index) => {
      this.drawMiniPiece(this.nextPanel, type, 72, 58 + index * 45, 16);
    });

    if (this.holdType) {
      this.drawMiniPiece(this.holdPanel, this.holdType, 72, 70, 18);
    }
  }

  private updateText(): void {
    this.scoreText.setText(String(this.score));
    this.linesText.setText(String(this.lines));
    this.levelText.setText(String(this.level));
    this.highScoreText.setText(String(this.highScore));
  }

  private createBlock(
    x: number,
    y: number,
    color: number,
    alpha = 1,
  ): Phaser.GameObjects.Container {
    const block = this.add.container(x * CELL, y * CELL);
    const body = this.add
      .rectangle(2, 2, CELL - 4, CELL - 4, color, alpha)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0xffffff, alpha * 0.18);
    const shine = this.add.rectangle(4, 4, CELL - 8, 6, 0xffffff, alpha * 0.18).setOrigin(0, 0);
    block.add([body, shine]);
    return block;
  }

  private drawMiniPiece(
    target: Phaser.GameObjects.Container,
    type: PieceType,
    originX: number,
    originY: number,
    size: number,
  ): void {
    const matrix = SHAPES[type];
    const width = matrix[0].length * size;
    const height = matrix.length * size;
    const offsetX = originX - width / 2;
    const offsetY = originY - height / 2;

    matrix.forEach((row, y) => {
      row.forEach((value, x) => {
        if (!value) {
          return;
        }
        target.add(
          this.add
            .rectangle(
              offsetX + x * size,
              offsetY + y * size,
              size - 3,
              size - 3,
              COLORS[type],
              1,
            )
            .setOrigin(0, 0)
            .setStrokeStyle(1, 0xffffff, 0.16),
        );
      });
    });
  }

  private cloneMatrix(matrix: Matrix): Matrix {
    return matrix.map((row) => [...row]);
  }

  private rotateMatrix(matrix: Matrix, direction: 1 | -1): Matrix {
    const size = matrix.length;
    const rotated = Array.from({ length: size }, () => Array<Cell>(size).fill(0));
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (direction === 1) {
          rotated[x][size - 1 - y] = matrix[y][x];
        } else {
          rotated[size - 1 - x][y] = matrix[y][x];
        }
      }
    }
    return rotated;
  }
}
