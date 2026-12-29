export interface Cell {
  x: number;
  y: number;
}

export const isSameCell = (a: Cell, b: Cell): boolean =>
  a.x === b.x && a.y === b.y;

export const isAdjacentCell = (a: Cell, b: Cell): boolean =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

export class Grid {
  private readonly blocked: Uint8Array;

  constructor(
    private readonly width: number,
    private readonly height: number,
    blockedCells: readonly Cell[] = [],
  ) {
    this.blocked = this.createMask(blockedCells);
  }

  get span(): number {
    return this.width + this.height;
  }

  indexOf({ x, y }: Cell): number {
    return y * this.width + x;
  }

  createMask(cells: readonly Cell[]): Uint8Array {
    const mask = new Uint8Array(this.width * this.height);

    for (const cell of cells) {
      mask[this.indexOf(cell)] = 1;
    }

    return mask;
  }

  isFree(cell: Cell): boolean {
    const { x, y } = cell;

    return (
      x >= 0 &&
      x < this.width &&
      y >= 0 &&
      y < this.height &&
      this.blocked[this.indexOf(cell)] === 0
    );
  }
}
