import { describe, expect, it } from 'vitest';
import { at, parseMap } from '../../../test/engine-fixture.js';
import { Grid, type Cell } from '../simulation/engine/grid.js';
import { chooseApproachCells } from './approach-cells.js';

function choose(...rows: string[]) {
  const { find } = parseMap(...rows);
  const blocked = rows.flatMap((row, y) =>
    row
      .split('')
      .flatMap((symbol, x) => ('#RS'.includes(symbol) ? [at(x, y)] : [])),
  );
  const grid = new Grid(rows[0]?.length ?? 0, rows.length, blocked);

  return chooseApproachCells(grid, find('R'), find('S'));
}

describe('chooseApproachCells', () => {
  it.each<[string, string[], Cell, Cell]>([
    ['in a row', ['R....S'], at(1, 0), at(4, 0)],
    ['in a column', ['R', '.', '.', 'S'], at(0, 1), at(0, 2)],
    ['on an open floor', ['.......', '.R...S.', '.......'], at(2, 1), at(4, 1)],
    ['next to each other', ['....', '.RS.', '....'], at(1, 0), at(2, 0)],
    [
      'when the direct way is blocked',
      ['......', '######', '.R..S.', '.#..#.', '......'],
      at(2, 2),
      at(3, 2),
    ],
  ])('takes the closest pair %s', (_name, rows, pickup, dropoff) => {
    expect(choose(...rows)).toEqual({ pickup, dropoff });
  });

  it.each<[string, string[], Cell, Cell]>([
    ['up first', ['.....', 'R.#.S', '..#..', '.....'], at(0, 0), at(4, 0)],
    [
      'right before down, up before left',
      ['R..', '...', '..S'],
      at(1, 0),
      at(2, 1),
    ],
    [
      'down before left, up before right',
      ['..R', '...', 'S..'],
      at(2, 1),
      at(0, 1),
    ],
  ])('breaks ties %s', (_name, rows, pickup, dropoff) => {
    expect(choose(...rows)).toEqual({ pickup, dropoff });
  });

  it('never uses one cell for both platforms', () => {
    expect(choose('...', 'R.S', '...')).toEqual({
      pickup: at(0, 0),
      dropoff: at(2, 0),
    });
  });

  it.each([
    ['the only free cell is shared', ['R.S']],
    ['the receiving platform is walled in', ['#R#.', '.#..', '...S']],
    ['the shipping platform is walled in', ['R..#', '..#S', '...#']],
    ['there is a wall between them', ['R.#.S', '..#..']],
    ['they only touch each other', ['RS']],
  ])('finds nothing when %s', (_name, rows) => {
    expect(choose(...rows)).toBeNull();
  });

  it('never leaves the map', () => {
    const grid = new Grid(3, 1, [at(0, 0), at(2, 0)]);

    expect(chooseApproachCells(grid, at(0, 0), at(2, 0))).toBeNull();
  });
});
