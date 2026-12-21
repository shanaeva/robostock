import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { AppHeader } from '@/widgets/app-header';
import {
  authStoryDecorator,
  authStoryParameters,
  mockAuth,
  demoName,
} from '@stories/auth-story-helpers';
import { dispatcherWarehouse } from '../model/dispatcher-warehouse';
import { DispatcherContent } from './dispatcher-content';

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
  decorators: [
    function WithHeader(Story) {
      return (
        <div
          lang="ru"
          className="flex min-h-dvh flex-col bg-background text-foreground lg:h-dvh"
        >
          <AppHeader demoOwner />
          <Story />
        </div>
      );
    },
    authStoryDecorator,
  ],
} satisfies Meta<typeof DispatcherContent>;

export default meta;
type Story = StoryObj<typeof meta>;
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
