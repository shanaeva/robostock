import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';

import { AppHeader } from '@/widgets/app-header';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  mockAuth,
  demoName,
  pendingAuth,
} from '@stories/auth-story-helpers';
import { dispatcherWarehouse } from '../model/dispatcher-warehouse';
import { DispatcherContent } from './dispatcher-content';
import { DispatcherPage } from './dispatcher-page';

const warehouse = dispatcherWarehouse({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Центральный склад',
  width: 20,
  height: 20,
  obstacles: [4, 5, 9, 10].flatMap((x) =>
    [3, 4, 5, 12, 13].map((y) => ({
      id: 'rack-' + x + '-' + y,
      x,
      y,
      quarterTurns: 0,
    })),
  ),
  stations: [1, 2].map((x) => ({
    id: 'base-' + x,
    x,
    y: 18,
    direction: 'north',
    name: 'Зарядная станция ' + x,
  })),
  platforms: [3, 4, 14, 15].map((y) => ({
    id: 'platform-' + y,
    x: 17,
    y,
    kind: y < 10 ? 'shipping' : 'receiving',
    quarterTurns: 0,
  })),
  robots: [
    [2, 9],
    [12, 9],
    [8, 15],
  ].map(([x, y], i) => ({ id: 'robot-' + i, x, y, name: 'Робот ' + (i + 1) })),
});
const meta = {
  title: 'Pages/Dispatcher',
  component: DispatcherContent,
  parameters: authStoryParameters,
  args: { warehouse },
  beforeEach: () => {
    mockAuth({ '/auth/me': () => ({ user: { name: demoName } }) });
  },
  decorators: [authStoryDecorator],
  render: (args) => (
    <div
      lang="ru"
      className="flex min-h-dvh flex-col bg-background text-foreground lg:h-dvh"
    >
      <AppHeader demoOwner />
      <DispatcherContent {...args} />
    </div>
  ),
} satisfies Meta<typeof DispatcherContent>;

export default meta;
type Story = StoryObj<typeof meta>;

function pageWithResponse(reply: () => unknown) {
  return {
    beforeEach: () =>
      mockAuth({
        '/auth/me': () => ({ user: { name: demoName } }),
        [`/warehouses/${warehouse.id}`]: reply,
      }),
    render: () => <DispatcherPage warehouseId={warehouse.id} />,
  };
}

export const Loading: Story = {
  ...pageWithResponse(pendingAuth),
  play: async ({ canvas }) => {
    const status = canvas.getByRole('status');
    await expect(status).toHaveTextContent('Загружаем диспетчерскую');
    await expect(status).toBeVisible();
    await expect(status.getBoundingClientRect().width).toBeGreaterThan(100);
  },
};

export const InvalidWarehouseId: Story = {
  render: () => <DispatcherPage warehouseId="invalid" />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Выберите склад');
    await expect(
      canvas.getByRole('link', { name: 'Мои склады' }),
    ).toHaveAttribute('href', '/warehouses');
  },
};

export const WarehouseUnavailable: Story = {
  ...pageWithResponse(authError(404, 'Склад не найден')),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Склад не найден или больше недоступен',
    );
    await expect(
      canvas.getByRole('link', { name: 'Мои склады' }),
    ).toHaveAttribute('href', '/warehouses');
  },
};

export const LoadError: Story = {
  ...pageWithResponse(() => Promise.reject(new TypeError('Failed to fetch'))),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Проверьте соединение',
    );
    await expect(
      canvas.getByRole('button', { name: 'Повторить загрузку' }),
    ).toBeEnabled();
  },
};

export const Ready: Story = {};
export const Running: Story = {
  args: { simulation: { status: 'running', tick: 124 } },
};
export const Paused: Story = {
  args: { simulation: { status: 'paused', tick: 124 } },
};
export const Stopped: Story = { args: { simulation: { status: 'stopped' } } };
export const LostConnection: Story = {
  args: { ...Running.args, warning: 'connection' },
};
export const StartError: Story = {
  args: { warning: 'start' },
};
export const NoRobots: Story = {
  args: { warehouse: { ...warehouse, map: { ...warehouse.map, robots: [] } } },
};
