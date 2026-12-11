import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import type { WarehouseDetails } from '@/entities/warehouse';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  mockAuth,
  pendingAuth,
} from '@stories/auth-story-helpers';
import { demoPlayback } from '@stories/demo-playback';
import { WarehouseEditorPage } from './warehouse-editor-page';

const warehouseId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const path = `/warehouses/${warehouseId}`;
const empty: WarehouseDetails = {
  id: warehouseId,
  name: 'Склад видеокарт',
  width: 20,
  height: 20,
  obstacles: [],
  platforms: [],
  stations: [],
  robots: [],
};
const filled: WarehouseDetails = {
  ...empty,
  obstacles: [
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', x: 3, y: 3, quarterTurns: 0 },
    { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', x: 6, y: 5, quarterTurns: 0 },
  ],
  platforms: [
    {
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      x: 17,
      y: 3,
      quarterTurns: 0,
      kind: 'shipping',
    },
  ],
  stations: [
    {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      x: 5,
      y: 5,
      name: 'Станция 1',
      direction: 'north',
    },
  ],
  robots: [
    { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', x: 5, y: 4, name: 'Робот 1' },
  ],
};

const save = fn();

const meta = {
  title: 'Pages/Warehouse editor',
  component: WarehouseEditorPage,
  decorators: [authStoryDecorator],
  parameters: authStoryParameters,
  args: { warehouseId },
  beforeEach: () => {
    save.mockReset();
    mockAuth({ [path]: () => filled, [`${path}/objects`]: save });
  },
} satisfies Meta<typeof WarehouseEditorPage>;

export default meta;
type Story = StoryObj<typeof meta>;
type Canvas = ReturnType<typeof within>;

async function getMap(canvas: Canvas) {
  const map = await canvas.findByRole('region', { name: /Холст редактора/ });
  await waitFor(
    () => {
      const drawing = map.querySelector('canvas');
      expect(drawing?.getBoundingClientRect().width).toBe(map.clientWidth);
      expect(drawing?.getBoundingClientRect().height).toBe(map.clientHeight);
    },
    { timeout: 10000 },
  );

  return map;
}

function cellCoordinates(map: HTMLElement, column: number, row: number) {
  const rect = map.getBoundingClientRect();
  const cellSize = Math.min(40, (Math.min(rect.width, rect.height) * 40) / 836);

  return {
    clientX: rect.left + rect.width / 2 + (column - 9.5) * cellSize,
    clientY: rect.top + rect.height / 2 + (row - 9.5) * cellSize,
  };
}

function drag(
  source: HTMLElement,
  origin: MouseEventInit,
  target: MouseEventInit,
) {
  // Story events are synthetic, so there is no native pointer to capture.
  const capture = source.setPointerCapture;
  source.setPointerCapture = () => {};
  try {
    const pointer = {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      bubbles: true,
    };
    source.dispatchEvent(
      new PointerEvent('pointerdown', { ...pointer, ...origin }),
    );
    source.dispatchEvent(
      new PointerEvent('pointermove', { ...pointer, ...target }),
    );
    source.dispatchEvent(
      new PointerEvent('pointerup', { ...pointer, ...target }),
    );
  } finally {
    source.setPointerCapture = capture;
  }
}

function openActions(map: HTMLElement, column: number, row: number) {
  map.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      ...cellCoordinates(map, column, row),
    }),
  );
}

export const Empty: Story = {
  beforeEach: () => mockAuth({ [path]: () => empty }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Сцена пуста')).toBeVisible();
  },
};

export const WithObjects: Story = {
  play: async ({ canvas }) => {
    await getMap(canvas);
    await expect(canvas.queryByText('Сцена пуста')).not.toBeInTheDocument();
  },
};

export const Loading: Story = {
  beforeEach: () => mockAuth({ [path]: pendingAuth }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Загружаем карту',
    );
  },
};

export const LoadError: Story = {
  beforeEach: () => {
    mockAuth({
      [path]: fn<() => unknown>(() => filled).mockImplementationOnce(
        authError(503, 'Сервис недоступен'),
      ),
    });
  },
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await expect(await canvas.findByRole('alert')).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Повторить загрузку' }),
    );
    await expect(
      await canvas.findByRole('heading', { name: filled.name }),
    ).toBeVisible();
  },
};

export const MissingId: Story = {
  args: { warehouseId: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Выберите склад из списка',
    );
  },
};

export const InvalidId: Story = {
  args: { warehouseId: ['invalid', warehouseId] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Некорректный идентификатор',
    );
  },
};

export const PlaceMoveAndSave: Story = {
  beforeEach: () =>
    mockAuth({ [path]: () => empty, [`${path}/objects`]: save }),
  play: async (context) => {
    const { canvas } = context;
    const { pause } = demoPlayback(context);
    const map = await getMap(canvas);
    const first = cellCoordinates(map, 3, 3);
    const second = cellCoordinates(map, 4, 3);
    drag(canvas.getByText('Стеллаж'), {}, first);
    await waitFor(() =>
      expect(canvas.getByRole('status')).toHaveTextContent(
        'Сохраняем изменения',
      ),
    );
    await pause();
    drag(map, first, second);
    await waitFor(() => {
      const changes = save.mock.calls.flatMap(
        ([init]) => JSON.parse(String(init.body)).changes,
      );
      expect(changes).toEqual([
        expect.objectContaining({ type: 'create', x: 3, y: 3 }),
        expect.objectContaining({ type: 'move', x: 4, y: 3 }),
      ]);
    });
    await waitFor(() =>
      expect(canvas.getByRole('status')).toHaveTextContent(
        'Все изменения сохранены',
      ),
    );
  },
};

export const Rotate: Story = {
  play: async (context) => {
    const { canvas } = context;
    const { userEvent, pause } = demoPlayback(context);
    const map = await getMap(canvas);
    await userEvent.click(canvas.getByRole('button', { name: 'Разворот' }));
    const station = cellCoordinates(map, 5, 5);
    drag(map, station, station);
    await expect(
      await canvas.findByText(/Для поворота нужны свободные клетки/),
    ).toBeVisible();
    await pause();
    const rack = cellCoordinates(map, 3, 3);
    drag(map, rack, rack);
    await waitFor(() => expect(save).toHaveBeenCalled());
  },
};

export const Delete: Story = {
  play: async (context) => {
    const { canvas } = context;
    const { userEvent, pause } = demoPlayback(context);
    const map = await getMap(canvas);
    openActions(map, 5, 5);
    const blocked = await canvas.findByRole('menuitem', { name: 'Удалить' });
    await expect(blocked).toHaveAttribute('aria-disabled', 'true');
    await expect(blocked).toHaveFocus();
    await pause();
    await userEvent.keyboard('{Escape}');
    await expect(map).toHaveFocus();
    openActions(map, 3, 3);
    await canvas.findByRole('menuitem', { name: 'Удалить' });
    await userEvent.keyboard('{Enter}');
    await expect(map).toHaveFocus();
    await waitFor(() => expect(save).toHaveBeenCalled());
  },
};

export const SaveError: Story = {
  beforeEach: () =>
    mockAuth({
      [path]: () => empty,
      [`${path}/objects`]: authError(503, 'Сервис недоступен'),
    }),
  play: async (context) => {
    const { canvas } = context;
    const { pause } = demoPlayback(context);
    const map = await getMap(canvas);
    drag(canvas.getByText('Стеллаж'), {}, cellCoordinates(map, 3, 3));
    await pause();
    await waitFor(() =>
      expect(canvas.getByRole('status')).toHaveTextContent(
        'Отправка остановлена',
      ),
    );
  },
};
