import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import {
  authStoryDecorator,
  authStoryParameters,
  expectAuthPost,
  mockAuth,
} from '@stories/auth-story-helpers';
import { SettingsPage } from './settings-page';

const user = {
  id: 'settings-demo',
  name: 'Анна Соколова',
  email: 'anna@example.com',
  role: 'USER',
  emailVerified: true,
};
const pendingEmail = 'anna.new@example.com';

const meta = {
  title: 'Pages/Account/Настройки',
  component: SettingsPage,
  decorators: [authStoryDecorator],
  parameters: authStoryParameters,
  beforeEach: () =>
    mockAuth({
      '/auth/me': () => ({ user }),
      '/auth/settings': () => ({ emailEnabled: true }),
    }),
} satisfies Meta<typeof SettingsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('region', { name: 'Личные данные' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('region', { name: 'Безопасность' }),
    ).toContainElement(canvas.getByLabelText('Текущий пароль'));
    await expect(
      canvas.getByRole('link', { name: 'Настройки' }),
    ).toHaveAttribute('aria-current', 'page');
  },
};

export const RequiredName: Story = {
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    const field = await canvas.findByRole('textbox', { name: 'Новое имя' });
    field.focus();
    await userEvent.keyboard('{Enter}');
    await expect(field).toHaveAccessibleDescription('Введите имя');
    await expect(field).toBeInvalid();
    await expect(field).toHaveFocus();
  },
};

export const PendingEmail: Story = {
  beforeEach: () =>
    mockAuth({
      '/auth/me': () => ({ user: { ...user, pendingEmail } }),
      '/auth/settings': () => ({ emailEnabled: true }),
      '/auth/confirm-email': () => ({ user: { ...user, email: pendingEmail } }),
    }),
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    const field = await canvas.findByLabelText('Код из письма');
    await expect(field).toHaveFocus();
    await userEvent.type(field, '123456');
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      `Email изменён на ${pendingEmail}.`,
    );
    await expectAuthPost('/auth/confirm-email', { code: '123456' });
  },
};
