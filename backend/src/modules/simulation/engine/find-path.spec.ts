import { describe, expect, it } from 'vitest';
import { at, createRandom, parseMap } from '../../../../test/engine-fixture.js';
import {
  findClosestCells,
  findNearest,
  findPath,
  measureDistances,
} from './find-path.js';
import { Grid, isAdjacentCell, type Cell } from './grid.js';

const findPathOn = (...rows: string[]) => {
  const { grid, find } = parseMap(...rows);

  return findPath(grid, find('S'), find('T'));
};

describe('Grid', () => {
  const grid = new Grid(3, 2, [at(1, 1)]);

  it.each([
    [0, 0],
    [2, 0],
    [0, 1],
    [2, 1],
  ])('treats (%i, %i) as free', (x, y) => {
    expect(grid.isFree(at(x, y))).toBe(true);
  });

  it.each([
    ['a blocked cell', 1, 1],
    ['a cell left of the map', -1, 0],
    ['a cell above the map', 0, -1],
    ['a cell right of the map', 3, 0],
    ['a cell below the map', 0, 2],
  ])('treats %s as not free', (_name, x, y) => {
    expect(grid.isFree(at(x, y))).toBe(false);
  });

  it('gives every cell its own index', () => {
    const indexes = [0, 1].flatMap((y) =>
      [0, 1, 2].map((x) => grid.indexOf(at(x, y))),
    );

    expect(new Set(indexes).size).toBe(6);
  });
});

describe('isAdjacentCell', () => {
  it.each([
    [at(5, 4), true],
    [at(6, 5), true],
    [at(5, 6), true],
    [at(4, 5), true],
    [at(5, 5), false],
    [at(6, 6), false],
    [at(4, 4), false],
    [at(6, 4), false],
    [at(7, 5), false],
    [at(5, 3), false],
  ])('compares (5, 5) with %o as %s', (cell, expected) => {
    expect(isAdjacentCell(at(5, 5), cell)).toBe(expected);
  });
});

describe('findPath', () => {
  it.each([
    ['right', 'S..T', [at(1, 0), at(2, 0), at(3, 0)]],
    ['left', 'T..S', [at(2, 0), at(1, 0), at(0, 0)]],
  ])('goes straight %s', (_name, row, path) => {
    expect(findPathOn(row)).toEqual(path);
  });

  it.each([
    ['down', ['S', '.', 'T'], [at(0, 1), at(0, 2)]],
    ['up', ['T', '.', 'S'], [at(0, 1), at(0, 0)]],
  ])('goes straight %s', (_name, rows, path) => {
    expect(findPathOn(...rows)).toEqual(path);
  });

  it('is one step long for a neighbouring cell', () => {
    expect(findPathOn('ST')).toEqual([at(1, 0)]);
  });

  it('is empty when the robot already stands on the target', () => {
    expect(findPath(new Grid(3, 3), at(1, 1), at(1, 1))).toEqual([]);
  });

  it('goes around an obstacle', () => {
    expect(findPathOn('...', 'S#T')).toEqual([
      at(0, 0),
      at(1, 0),
      at(2, 0),
      at(2, 1),
    ]);
  });

  it('prefers the shorter of two ways around a wall', () => {
    const path = findPathOn(
      '.......',
      '..#....',
      'S.#...T',
      '..#....',
      '..#....',
      '..#....',
      '.......',
    );

    expect(path).toHaveLength(10);
    expect(path).toContainEqual(at(2, 0));
  });

  it('follows a winding corridor to the end', () => {
    expect(
      findPathOn('S####', '...##', '##..#', '###..', '####T'),
    ).toHaveLength(8);
  });

  it('never moves diagonally', () => {
    expect(findPathOn('S#', '#T')).toBeNull();
  });

  it('never wraps around the edge of the map', () => {
    expect(findPathOn('.#S', 'T#.')).toBeNull();
  });

  it.each([
    ['up before right', ['..T', 'S..'], [at(0, 0), at(1, 0), at(2, 0)]],
    ['right before down', ['S..', '..T'], [at(1, 0), at(2, 0), at(2, 1)]],
    ['down before left', ['..S', 'T..'], [at(2, 1), at(1, 1), at(0, 1)]],
    ['up before left', ['T..', '..S'], [at(2, 0), at(1, 0), at(0, 0)]],
  ])('always prefers %s among equal routes', (_name, rows, path) => {
    expect(findPathOn(...rows)).toEqual(path);
  });

  it.each([
    ['walled in', ['T#.', '##.', '..S']],
    ['behind a full wall', ['S#T', '.#.', '.#.']],
  ])('finds nothing when the target is %s', (_name, rows) => {
    expect(findPathOn(...rows)).toBeNull();
  });

  it('finds nothing when the robot is walled in', () => {
    expect(findPathOn('S#.', '##.', '..T')).toBeNull();
  });

  describe('with invalid coordinates', () => {
    const grid = new Grid(3, 3, [at(1, 1)]);
    const invalid: [string, Cell][] = [
      ['left of the map', at(-1, 0)],
      ['above the map', at(0, -1)],
      ['right of the map', at(3, 0)],
      ['below the map', at(0, 3)],
      ['on an obstacle', at(1, 1)],
    ];

    it.each(invalid)('finds nothing to a target %s', (_name, target) => {
      expect(findPath(grid, at(0, 0), target)).toBeNull();
    });

    it.each(invalid)('finds nothing from a start %s', (_name, start) => {
      expect(findPath(grid, start, at(2, 2))).toBeNull();
    });
  });

  it.each([
    [at(0, 0), at(19, 19)],
    [at(19, 0), at(0, 19)],
    [at(0, 19), at(19, 0)],
    [at(19, 19), at(0, 0)],
  ])('connects the corners %o and %o', (from, to) => {
    expect(findPath(new Grid(20, 20), from, to)).toHaveLength(38);
  });

  describe('with cells to avoid', () => {
    it('goes around them', () => {
      const path = findPath(new Grid(3, 2), at(0, 1), at(2, 1), [at(1, 1)]);

      expect(path).toEqual([at(0, 0), at(1, 0), at(2, 0), at(2, 1)]);
    });

    it('finds nothing when they close the only way', () => {
      expect(
        findPath(new Grid(3, 1), at(0, 0), at(2, 0), [at(1, 0)]),
      ).toBeNull();
    });

    it('finds nothing when the target is one of them', () => {
      expect(
        findPath(new Grid(3, 3), at(0, 0), at(2, 2), [at(2, 2)]),
      ).toBeNull();
    });
  });

  it('matches exhaustive distances on random maps', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const random = createRandom(seed);
      const size = 8;
      const cells = Array.from({ length: size * size }, (_, index) =>
        at(index % size, Math.floor(index / size)),
      );
      const blocked = cells.filter(() => random(100) < 30);
      const grid = new Grid(size, size, blocked);
      const free = cells.filter((cell) => grid.isFree(cell));
      const start = free[random(free.length)] ?? at(0, 0);
      const distances = new Map<Cell, number>(
        free.map((cell) => [cell, cell === start ? 0 : Infinity]),
      );

      for (let round = 0; round < free.length; round += 1) {
        for (const cell of free) {
          const around = free.filter((other) => isAdjacentCell(cell, other));
          distances.set(
            cell,
            Math.min(
              distances.get(cell) ?? Infinity,
              ...around.map((other) => (distances.get(other) ?? Infinity) + 1),
            ),
          );
        }
      }

      for (const target of free) {
        const path = findPath(grid, start, target);
        const visited = [start, ...(path ?? [])];
        expect(path?.length ?? Infinity).toBe(distances.get(target));
        expect(path === null || path.every((cell) => grid.isFree(cell))).toBe(
          true,
        );
        expect(
          visited.every((cell, index) => {
            const next = visited[index + 1];

            return next === undefined || isAdjacentCell(cell, next);
          }),
        ).toBe(true);
      }
    }
  });
});

describe('findNearest', () => {
  const grid = new Grid(5, 1);

  it('finds the closest suitable cell', () => {
    expect(findNearest(grid, at(1, 0), ({ x }) => x === 0 || x === 4)).toEqual([
      at(0, 0),
    ]);
  });

  it('is empty when the start is suitable', () => {
    expect(findNearest(grid, at(1, 0), () => true)).toEqual([]);
  });

  it('does not pass through avoided cells', () => {
    expect(
      findNearest(grid, at(1, 0), ({ x }) => x > 2, [at(2, 0)]),
    ).toBeNull();
  });

  it('finds nothing without a suitable cell', () => {
    expect(findNearest(grid, at(1, 0), () => false)).toBeNull();
  });
});

describe('findClosestCells', () => {
  const grid = new Grid(5, 3);
  const isCorner = ({ x, y }: Cell) => x % 4 === 0 && y % 2 === 0;

  it('finds every suitable cell at the shortest distance', () => {
    expect(findClosestCells(grid, at(1, 1), isCorner)).toEqual([
      at(0, 0),
      at(0, 2),
    ]);
  });

  it('is the start alone when it is suitable', () => {
    expect(findClosestCells(grid, at(4, 2), isCorner)).toEqual([at(4, 2)]);
  });

  it('does not pass through avoided cells', () => {
    expect(
      findClosestCells(grid, at(1, 1), isCorner, [at(0, 1), at(1, 0)]),
    ).toEqual([at(0, 2)]);
  });

  it('finds nothing without a suitable cell', () => {
    expect(findClosestCells(grid, at(1, 1), () => false)).toEqual([]);
  });
});

describe('measureDistances', () => {
  it('counts the steps to every reachable cell', () => {
    const { grid } = parseMap('..#.', '.#..', '....');
    const distances = measureDistances(grid, at(0, 0));
    const cells = [at(0, 0), at(1, 0), at(0, 2), at(3, 0), at(3, 2)];

    expect(cells.map((cell) => distances.get(grid.indexOf(cell)))).toEqual([
      0, 1, 2, 7, 5,
    ]);
    expect(distances.size).toBe(10);
  });

  it('leaves out cells behind avoided ones', () => {
    const distances = measureDistances(new Grid(4, 1), at(0, 0), [at(2, 0)]);

    expect([...distances]).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('is empty from a blocked cell', () => {
    expect(measureDistances(new Grid(2, 1, [at(0, 0)]), at(0, 0)).size).toBe(0);
  });
});
