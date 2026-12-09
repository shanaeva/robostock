import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getRouter } from '@storybook/nextjs-vite/navigation.mock';
import { expect } from 'storybook/test';
import { apiFetch } from '@/shared/api';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  demoCode,
  demoEmail,
  demoLoginUrl,
  demoPassword,
  enterCodeAndPassword,
  expectAuthPost,
  mockAuth,
  pendingAuth,
  togglePassword,
} from '@stories/auth-story-helpers';
import { ResetPasswordPage } from './reset-password-page';

const endpoint = '/auth/reset-password';
const passwordLabel = 'Новый пароль';

const meta = {
  title: 'Pages/Auth/Новый пароль',
  component: ResetPasswordPage,
  args: { email: demoEmail },
  parameters: authStoryParameters,
  decorators: [authStoryDecorator],
  beforeEach: () =>
    mockAuth({ [endpoint]: () => ({ message: 'Пароль изменён.' }) }),
} satisfies Meta<typeof ResetPasswordPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: 'Пустая форма',
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: passwordLabel }),
    ).toBeVisible();
    await expect(canvas.getByLabelText('Код из письма')).toHaveValue('');
    await expect(
      canvas.getByRole('link', { name: 'Запросить новый код' }),
    ).toHaveAttribute(
      'href',
      '/auth/forgot-password?email=' + encodeURIComponent(demoEmail),
    );
    await expect(
      canvas.getByRole('link', { name: 'Вернуться ко входу' }),
    ).toHaveAttribute('href', demoLoginUrl);
  },
};

export const RequiredFields: Story = {
  name: 'Обязательные поля',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Сменить пароль' }),
    );
    await expect(await canvas.findByText('Введите код')).toBeVisible();
    await expect(await canvas.findByText('Введите пароль')).toBeVisible();
    await expect(
      await canvas.findByText('Повторите пароль', {
        selector: '[role="alert"]',
      }),
    ).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const Navigation: Story = {
  name: 'Запросить новый код или вернуться ко входу',
  play: async (context) => {
    const { userEvent } = demoPlayback(context);
    await Default.play?.(context);
    await userEvent.click(
      context.canvas.getByRole('link', { name: 'Запросить новый код' }),
    );
    await userEvent.click(
      context.canvas.getByRole('link', { name: 'Вернуться ко входу' }),
    );
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const InvalidCodeAndShortPassword: Story = {
  name: 'Неверный формат кода и короткий пароль',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await enterCodeAndPassword(userEvent, canvas, passwordLabel, {
      code: '12345',
      password: 'short',
    });
    await userEvent.click(
      canvas.getByRole('button', { name: 'Сменить пароль' }),
    );
    await expect(
      await canvas.findByText('Введите шестизначный код'),
    ).toBeVisible();
    await expect(
      await canvas.findByText('Пароль от 8 до 128 символов'),
    ).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const PasswordMismatch: Story = {
  name: 'Пароли не совпадают',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await enterCodeAndPassword(userEvent, canvas, passwordLabel, {
      confirmation: 'AnotherPassword123',
    });
    await userEvent.click(
      canvas.getByRole('button', { name: 'Сменить пароль' }),
    );
    await expect(await canvas.findByText('Пароли не совпадают')).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const ShowPasswords: Story = {
  name: 'Показ и скрытие обоих паролей',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await enterCodeAndPassword(userEvent, canvas, passwordLabel);
    await togglePassword(userEvent, canvas, passwordLabel);
    await togglePassword(userEvent, canvas, 'Повторите пароль');
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

const submit: NonNullable<Story['play']> = async (context) => {
  const { canvas } = context;
  const { userEvent } = demoPlayback(context);
  await enterCodeAndPassword(userEvent, canvas, passwordLabel);
  await userEvent.click(canvas.getByRole('button', { name: 'Сменить пароль' }));
};

export const Submitting: Story = {
  name: 'Пароль сохраняется',
  beforeEach: () => mockAuth({ [endpoint]: pendingAuth }),
  play: async (context) => {
    await submit(context);
    await expect(
      await context.canvas.findByRole('button', { name: 'Сохраняем…' }),
    ).toBeDisabled();
  },
};

function resetError(
  name: string,
  status: number,
  message: string,
  code?: string,
): Story {
  return {
    name,
    beforeEach: () =>
      mockAuth({ [endpoint]: authError(status, message, code) }),
    play: async (context) => {
      await submit(context);
      await expect(await context.canvas.findByRole('alert')).toHaveTextContent(
        message,
      );
      await expect(
        context.canvas.getByRole('button', { name: 'Сменить пароль' }),
      ).toBeEnabled();
    },
  };
}

export const RejectedCode: Story = {
  ...resetError(
    'Неверный или просроченный код',
    400,
    'Код недействителен или истёк.',
    'INVALID_CODE',
  ),
};

export const RateLimited: Story = {
  ...resetError(
    'Лимит попыток',
    429,
    'Слишком много запросов. Попробуйте позже.',
    'RATE_LIMITED',
  ),
};

export const ServerError: Story = {
  ...resetError('Ошибка сервера', 500, 'Internal server error'),
};

export const Success: Story = {
  name: 'Пароль изменён, переход ко входу',
  play: async (context) => {
    const { userEvent } = demoPlayback(context);
    await submit(context);
    await expect(
      await context.canvas.findByRole('heading', { name: 'Пароль изменён' }),
    ).toBeVisible();
    await expectAuthPost(endpoint, {
      email: demoEmail,
      code: demoCode,
      newPassword: demoPassword,
    });
    await userEvent.click(
      context.canvas.getByRole('button', { name: 'Войти' }),
    );
    await expect(getRouter().push).toHaveBeenCalledWith(demoLoginUrl);
  },
};
