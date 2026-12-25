// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DispatcherMap } from './dispatcher-map';

vi.mock('@/entities/warehouse-editor', () => ({
  CELL_SIZE: 32,
  WALL_OUTSET: 8,
  GridCanvas: ({ transform }) => JSON.stringify(transform),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('pans the zoomed map with arrows and restores the center on fit', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  render(
    createElement(DispatcherMap, {
      columns: 20,
      rows: 20,
      objects: [],
      robots: [],
    }),
  );
  const surface = screen.getByRole('group', { name: /Перемещение карты/ });
  const view = () => JSON.parse(surface.textContent);
  expect(surface.tabIndex).toBe(0);
  fireEvent.click(screen.getByLabelText('Увеличить'));
  surface.focus();
  fireEvent.keyDown(surface, { key: 'ArrowRight' });
  fireEvent.keyDown(surface, { key: 'ArrowDown' });
  expect(view()).toEqual({ x: -48, y: -48, scale: 1.25 });
  fireEvent.keyDown(surface, { key: 'ArrowLeft' });
  fireEvent.keyDown(surface, { key: 'ArrowUp' });
  expect(view()).toEqual({ x: 0, y: 0, scale: 1.25 });
  fireEvent.keyDown(surface, { key: 'ArrowUp' });
  fireEvent.click(screen.getByLabelText('Вписать карту'));
  expect(view()).toEqual({ x: 0, y: 0, scale: 1 });
});
