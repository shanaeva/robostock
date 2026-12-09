import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  mockAuth,
  pendingAuth,
} from '@stories/auth-story-helpers';
import { ProfilePage } from './profile-page';

const user = {
  id: 'profile-demo',
  name: 'Анна Соколова',
  email: 'anna@example.com',
  role: 'USER',
  emailVerified: true,
};

const meta = {
  title: 'Pages/Account/Профиль',
  component: ProfilePage,
  decorators: [authStoryDecorator],
  parameters: authStoryParameters,
  beforeEach: () => mockAuth({ '/auth/me': () => ({ user }) }),
} satisfies Meta<typeof ProfilePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(user.name)).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Профиль' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(
      canvas.getByRole('link', { name: 'Редактировать' }),
    ).toHaveAttribute('href', '/settings');
    await expect(
      canvas.getByRole('region', { name: 'Сеанс' }),
    ).toContainElement(canvas.getByRole('button', { name: 'Выйти' }));
  },
};

export const Loading: Story = {
  beforeEach: () => mockAuth({ '/auth/me': pendingAuth }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'Загрузка…',
    );
  },
};

export const LogoutError: Story = {
  beforeEach: () =>
    mockAuth({
      '/auth/me': () => ({ user }),
      '/auth/logout': authError(503, 'Не удалось завершить сеанс.'),
    }),
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(await canvas.findByRole('button', { name: 'Выйти' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Не удалось завершить сеанс.',
    );
    await expect(canvas.getByRole('button', { name: 'Выйти' })).toBeEnabled();
  },
};
