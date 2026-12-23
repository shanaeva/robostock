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
  demoName,
  demoPassword,
  enterCodeAndPassword,
  expectAuthPost,
  mockAuth,
  pendingAuth,
  togglePassword,
} from '@stories/auth-story-helpers';
import { VerifyEmailPage } from './verify-email-page';

const endpoint = '/auth/verify-email';
const resendEndpoint = '/auth/resend-verification';
const confirmed = () => ({ message: 'Почта подтверждена.' });
const sent = () => ({ message: 'Письмо отправлено.' });
const resendButton = 'Отправить ещё раз';
const resendErrorMessage = 'Слишком много запросов. Попробуйте позже.';

const meta = {
  title: 'Pages/Auth/Подтверждение почты',
  component: VerifyEmailPage,
  args: { email: demoEmail, name: demoName },
  parameters: authStoryParameters,
  decorators: [authStoryDecorator],
  beforeEach: () => mockAuth({ [endpoint]: confirmed, [resendEndpoint]: sent }),
} satisfies Meta<typeof VerifyEmailPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: 'Пустая форма и таймер повторной отправки',
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: 'Подтверждение почты' }),
    ).toBeVisible();
    await expect(canvas.getByText(demoEmail)).toBeVisible();
    await expect(canvas.getByLabelText('Код из письма')).toHaveValue('');
    await expect(
      canvas.getByRole('button', { name: /Повторная отправка через/ }),
    ).toBeDisabled();
  },
};

export const Navigation: Story = {
  name: 'Сменить email или вернуться ко входу',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await expect(
      canvas.getByRole('link', { name: 'Указать другую почту' }),
    ).toHaveAttribute(
      'href',
      '/auth/register?email=' +
        encodeURIComponent(demoEmail) +
        '&name=' +
        encodeURIComponent(demoName),
    );
    await expect(canvas.getByRole('link', { name: 'Войти' })).toHaveAttribute(
      'href',
      demoLoginUrl,
    );
    await userEvent.click(
      canvas.getByRole('link', { name: 'Указать другую почту' }),
    );
    await userEvent.click(canvas.getByRole('link', { name: 'Войти' }));
  },
};

export const RequiredFields: Story = {
  name: 'Обязательные поля',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(canvas.getByRole('button', { name: 'Подтвердить' }));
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

export const InvalidCodeAndShortPassword: Story = {
  name: 'Неверный формат кода и короткий пароль',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await enterCodeAndPassword(userEvent, canvas, 'Пароль', {
      code: '12345x',
      password: 'short',
    });
    await userEvent.click(canvas.getByRole('button', { name: 'Подтвердить' }));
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
    await enterCodeAndPassword(userEvent, canvas, 'Пароль', {
      confirmation: 'AnotherPassword123',
    });
    await userEvent.click(canvas.getByRole('button', { name: 'Подтвердить' }));
    await expect(await canvas.findByText('Пароли не совпадают')).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const ShowPasswords: Story = {
  name: 'Показ и скрытие обоих паролей',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await enterCodeAndPassword(userEvent, canvas, 'Пароль');
    await togglePassword(userEvent, canvas, 'Пароль');
    await togglePassword(userEvent, canvas, 'Повторите пароль');
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

const submit: NonNullable<Story['play']> = async (context) => {
  const { canvas } = context;
  const { userEvent } = demoPlayback(context);
  await enterCodeAndPassword(userEvent, canvas, 'Пароль');
  await userEvent.click(canvas.getByRole('button', { name: 'Подтвердить' }));
};

export const Submitting: Story = {
  name: 'Код проверяется',
  beforeEach: () =>
    mockAuth({ [endpoint]: pendingAuth, [resendEndpoint]: sent }),
  play: async (context) => {
    await submit(context);
    await expect(
      await context.canvas.findByRole('button', { name: 'Проверяем…' }),
    ).toBeDisabled();
  },
};

function verifyError(
  name: string,
  status: number,
  message: string,
  code?: string,
): Story {
  return {
    name,
    beforeEach: () =>
      mockAuth({
        [endpoint]: authError(status, message, code),
        [resendEndpoint]: sent,
      }),
    play: async (context) => {
      await submit(context);
      await expect(await context.canvas.findByRole('alert')).toHaveTextContent(
        message,
      );
      await expect(
        context.canvas.getByRole('button', { name: 'Подтвердить' }),
      ).toBeEnabled();
    },
  };
}

export const RejectedCode: Story = {
  ...verifyError(
    'Неверный или просроченный код',
    400,
    'Код недействителен или истёк.',
    'INVALID_CODE',
  ),
};

export const RateLimited: Story = {
  ...verifyError(
    'Лимит попыток',
    429,
    'Слишком много запросов. Попробуйте позже.',
    'RATE_LIMITED',
  ),
};

export const ServerError: Story = {
  ...verifyError('Ошибка сервера', 500, 'Internal server error'),
};

export const Success: Story = {
  name: 'Почта подтверждена, переход ко входу',
  play: async (context) => {
    const { userEvent } = demoPlayback(context);
    await submit(context);
    await expect(
      await context.canvas.findByRole('heading', {
        name: 'Почта подтверждена',
      }),
    ).toBeVisible();
    await expectAuthPost(endpoint, {
      email: demoEmail,
      code: demoCode,
      password: demoPassword,
    });
    await userEvent.click(
      context.canvas.getByRole('button', { name: 'Войти' }),
    );
    await expect(getRouter().push).toHaveBeenCalledWith(demoLoginUrl);
  },
};

export const ResendAvailable: Story = {
  name: 'Таймер истёк, код можно отправить повторно',
  args: { initialResendCooldown: 1 },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole(
        'button',
        { name: resendButton },
        { timeout: 3000 },
      ),
    ).toBeEnabled();
  },
};

const resend: NonNullable<Story['play']> = async (context) => {
  const { userEvent } = demoPlayback(context);
  await userEvent.click(
    context.canvas.getByRole('button', { name: resendButton }),
  );
  await expectAuthPost(resendEndpoint, { email: demoEmail });
  await expect(
    context.canvas.getByRole('button', { name: /Повторная отправка через/ }),
  ).toBeDisabled();
};

export const Resending: Story = {
  name: 'Повторный запрос в процессе',
  args: { initialResendCooldown: 0 },
  beforeEach: () =>
    mockAuth({ [endpoint]: confirmed, [resendEndpoint]: pendingAuth }),
  play: resend,
};

export const Resent: Story = {
  name: 'Письмо отправлено повторно',
  args: { initialResendCooldown: 0 },
  play: async (context) => {
    await resend(context);
    await expect(
      await context.canvas.findByText('Письмо отправлено.'),
    ).toBeVisible();
  },
};

export const ResendFailed: Story = {
  name: 'Повторная отправка отклонена, таймер запущен',
  args: { initialResendCooldown: 0 },
  beforeEach: () =>
    mockAuth({
      [endpoint]: confirmed,
      [resendEndpoint]: authError(429, resendErrorMessage, 'RATE_LIMITED'),
    }),
  play: async (context) => {
    await resend(context);
    await expect(await context.canvas.findByRole('alert')).toHaveTextContent(
      resendErrorMessage,
    );
    await expect(
      context.canvas.queryByText('Письмо отправлено.'),
    ).not.toBeInTheDocument();
  },
};
