import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { apiFetch } from '@/shared/api';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  demoEmail,
  expectAuthPost,
  mockAuth,
  pendingAuth,
} from '@stories/auth-story-helpers';
import { ForgotPasswordPage } from './forgot-password-page';

const endpoint = '/auth/forgot-password';
const prefilled = { defaultEmail: demoEmail };

const meta = {
  title: 'Pages/Auth/Запрос сброса пароля',
  component: ForgotPasswordPage,
  parameters: authStoryParameters,
  decorators: [authStoryDecorator],
  beforeEach: () =>
    mockAuth({ [endpoint]: () => ({ message: 'Код отправлен.' }) }),
} satisfies Meta<typeof ForgotPasswordPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: 'Пустая форма',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await expect(canvas.getByLabelText('Email')).toHaveValue('');
    await expect(
      canvas.getByRole('link', { name: 'Вернуться ко входу' }),
    ).toHaveAttribute('href', '/auth/login');
    await userEvent.click(
      canvas.getByRole('link', { name: 'Вернуться ко входу' }),
    );
  },
};

export const Prefilled: Story = {
  name: 'Email передан из соседнего экрана',
  args: prefilled,
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText('Email')).toHaveValue(demoEmail);
  },
};

export const RequiredEmail: Story = {
  name: 'Обязательный email',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Отправить код' }),
    );
    await expect(await canvas.findByText('Введите email')).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const InvalidEmail: Story = {
  name: 'Некорректный email',
  args: { defaultEmail: 'ivan@' },
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Отправить код' }),
    );
    await expect(
      await canvas.findByText('Введите корректную почту'),
    ).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const Submitting: Story = {
  name: 'Код отправляется',
  args: prefilled,
  beforeEach: () => mockAuth({ [endpoint]: pendingAuth }),
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Отправить код' }),
    );
    await expect(
      await canvas.findByRole('button', { name: 'Отправляем…' }),
    ).toBeDisabled();
  },
};

function sendError(
  name: string,
  status: number,
  message: string,
  code?: string,
): Story {
  return {
    name,
    args: prefilled,
    beforeEach: () =>
      mockAuth({ [endpoint]: authError(status, message, code) }),
    play: async (context) => {
      const { canvas } = context;
      const { userEvent } = demoPlayback(context);
      await userEvent.click(
        canvas.getByRole('button', { name: 'Отправить код' }),
      );
      await expect(await canvas.findByRole('alert')).toHaveTextContent(message);
      await expect(
        canvas.getByRole('button', { name: 'Отправить код' }),
      ).toBeEnabled();
    },
  };
}

export const RateLimited: Story = {
  ...sendError(
    'Лимит запросов',
    429,
    'Слишком много запросов. Попробуйте позже.',
    'RATE_LIMITED',
  ),
};

export const ServerError: Story = {
  ...sendError('Ошибка сервера', 500, 'Internal server error'),
};

export const Sent: Story = {
  name: 'Код запрошен',
  args: prefilled,
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Отправить код' }),
    );
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'Если аккаунт с такой почтой существует',
    );
    await expect(canvas.getByLabelText('Email')).toHaveValue(demoEmail);
    await expect(canvas.getByLabelText('Email')).toHaveAttribute('readonly');
    await expect(
      canvas.getByRole('link', { name: 'Ввести код' }),
    ).toHaveAttribute(
      'href',
      '/auth/reset-password?email=' + encodeURIComponent(demoEmail),
    );
    await expect(
      canvas.getByRole('link', { name: 'Вернуться ко входу' }),
    ).toHaveAttribute('href', '/auth/login');
    await expectAuthPost(endpoint, { email: demoEmail });
    await userEvent.click(canvas.getByRole('link', { name: 'Ввести код' }));
  },
};
