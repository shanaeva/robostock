// @vitest-environment jsdom
import { createElement, useState } from 'react';
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getWarehouseDetails, WarehouseApiError } from '@/entities/warehouse';
import { WarehouseEditorContent } from './warehouse-editor-content';

vi.mock('@/entities/warehouse', async (original) => ({
  ...(await original()),
  getWarehouseDetails: vi.fn(),
}));
vi.mock('@/widgets/warehouse-editor', () => ({
  WarehouseEditor: function Editor({ columns, rows, initialLayout }) {
    const [local, setLocal] = useState(0);

    return createElement(
      'button',
      { onClick: () => setLocal(local + 1) },
      `Карта ${columns}×${rows}: ${initialLayout.size}, правки ${local}`,
    );
  },
}));
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const warehouse = {
  id,
  name: 'Склад A',
  width: 12,
  height: 8,
  obstacles: [],
  platforms: [],
  stations: [],
  robots: [],
};
function mount(client = new QueryClient()) {
  const tree = (warehouseId) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(WarehouseEditorContent, { warehouseId }),
    );

  return { ...render(tree(id)), tree, client };
}
afterEach(() => {
  cleanup();
  getWarehouseDetails.mockReset();
  focusManager.setFocused(undefined);
});

describe('warehouse editor loading', () => {
  it('waits for a fresh map when the dispatcher cached an empty warehouse', async () => {
    const client = new QueryClient();
    client.setQueryData(['warehouses', 'details', id], warehouse);
    const response = Promise.withResolvers();
    getWarehouseDetails.mockReturnValueOnce(response.promise);
    mount(client);

    expect(screen.queryByText(/Карта 12/)).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Загружаем');
    expect(getWarehouseDetails).toHaveBeenCalledTimes(1);

    response.resolve({
      ...warehouse,
      obstacles: [{ id: otherId, x: 1, y: 1, quarterTurns: 0 }],
    });
    await screen.findByRole('button', { name: 'Карта 12×8: 1, правки 0' });
  });

  it('loads dimensions and preserves local edits on window focus', async () => {
    getWarehouseDetails.mockResolvedValue(warehouse);
    mount();
    expect(screen.getByRole('status').textContent).toContain('Загружаем');
    const editor = await screen.findByRole('button', {
      name: 'Карта 12×8: 0, правки 0',
    });
    expect(screen.getByRole('heading').textContent).toBe('Склад A');
    expect(screen.getByText('12 × 8 клеток')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Все изменения сохранены',
    );
    fireEvent.click(editor);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(screen.getByRole('button').textContent).toContain('правки 1');
    expect(getWarehouseDetails).toHaveBeenCalledTimes(1);
  });

  it('shows an access error and retries only on request', async () => {
    getWarehouseDetails
      .mockRejectedValueOnce(new WarehouseApiError(404, 'Склад недоступен'))
      .mockResolvedValueOnce(warehouse);
    mount();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Склад недоступен',
    );
    expect(screen.queryByText(/Карта 12/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
    await screen.findByRole('button', { name: /Карта 12×8/ });
    expect(getWarehouseDetails).toHaveBeenCalledTimes(2);
  });

  it('does not show the previous map while switching warehouses', async () => {
    getWarehouseDetails.mockResolvedValueOnce(warehouse);
    const view = mount();
    await screen.findByRole('button', { name: /Карта 12×8/ });
    let resolve;
    getWarehouseDetails.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    view.rerender(view.tree(otherId));
    expect(screen.queryByText(/Карта 12/)).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Загружаем');
    await waitFor(() => expect(resolve).toBeTypeOf('function'));
    resolve({ ...warehouse, id: otherId, name: 'Склад B', width: 7 });
    await screen.findByRole('button', { name: /Карта 7×8/ });
    expect(screen.getByRole('heading').textContent).toBe('Склад B');
  });

  it('rejects an inconsistent map instead of displaying a partial scene', async () => {
    getWarehouseDetails.mockResolvedValue({
      ...warehouse,
      robots: [{ id: otherId, name: 'R', x: 1, y: 1 }],
    });
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'некорректное расположение',
    );
    expect(screen.queryByText(/Карта 12/)).toBeNull();
  });
});
