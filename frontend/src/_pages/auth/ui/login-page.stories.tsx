import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getRouter } from '@storybook/nextjs-vite/navigation.mock';
import { expect, waitFor } from 'storybook/test';
import { apiFetch } from '@/shared/api';
import type { CurrentUser } from '@/entities/user';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  demoEmail,
  demoName,
  demoPassword,
  expectAuthPost,
  mockAuth,
  pendingAuth,
  togglePassword,
} from '@stories/auth-story-helpers';
import { LoginPage } from './login-page';

const endpoint = '/auth/login';
const loginReply: { user: CurrentUser } = {
  user: {
    id: 'b1d6eaf3-0a62-4516-a9e3-f46b18d33568',
    email: demoEmail,
    name: demoName,
    role: 'USER',
    emailVerified: true,
  },
};

const meta = {
  title: 'Pages/Auth/Вход',
  component: LoginPage,
  parameters: authStoryParameters,
  decorators: [authStoryDecorator],
  beforeEach: () => mockAuth({ [endpoint]: () => loginReply }),
} satisfies Meta<typeof LoginPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: 'Пустая форма',
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: 'Вход' })).toBeVisible();
    await expect(canvas.getByLabelText('Email')).toHaveValue('');
    await expect(canvas.getByLabelText('Запомнить меня')).not.toBeChecked();
    await expect(
      canvas.getByRole('link', { name: 'Забыли пароль?' }),
    ).toHaveAttribute('href', '/auth/forgot-password');
    await expect(
      canvas.getByRole('link', { name: 'Зарегистрироваться' }),
    ).toHaveAttribute('href', '/auth/register');
  },
};

export const PrefilledEmail: Story = {
  name: 'Email из ссылки',
  args: { defaultEmail: demoEmail },
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await expect(canvas.getByLabelText('Email')).toHaveValue(demoEmail);
    await expect(
      canvas.getByRole('link', { name: 'Забыли пароль?' }),
    ).toHaveAttribute(
      'href',
      '/auth/forgot-password?email=' + encodeURIComponent(demoEmail),
    );
    await userEvent.clear(canvas.getByLabelText('Email'));
    await userEvent.type(canvas.getByLabelText('Email'), 'other@example.com');
    await expect(
      canvas.getByRole('link', { name: 'Зарегистрироваться' }),
    ).toHaveAttribute('href', '/auth/register?email=other%40example.com');
  },
};

export const Navigation: Story = {
  name: 'Переход к восстановлению или регистрации',
  args: { defaultEmail: demoEmail },
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    const recovery = canvas.getByRole('link', { name: 'Забыли пароль?' });
    const registration = canvas.getByRole('link', {
      name: 'Зарегистрироваться',
    });
    await expect(recovery).toHaveAttribute(
      'href',
      '/auth/forgot-password?email=' + encodeURIComponent(demoEmail),
    );
    await expect(registration).toHaveAttribute(
      'href',
      '/auth/register?email=' + encodeURIComponent(demoEmail),
    );
    await userEvent.click(recovery);
    await userEvent.click(registration);
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const RequiredFields: Story = {
  name: 'Обязательные поля',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(canvas.getByRole('button', { name: 'Войти' }));
    await expect(await canvas.findByText('Введите email')).toBeVisible();
    await expect(await canvas.findByText('Введите пароль')).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const InvalidEmail: Story = {
  name: 'Некорректный email',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.type(canvas.getByLabelText('Email'), 'ivan@');
    await userEvent.click(canvas.getByRole('button', { name: 'Войти' }));
    await expect(
      await canvas.findByText('Введите корректную почту'),
    ).toBeVisible();
    await expect(await canvas.findByText('Введите пароль')).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const ShowPassword: Story = {
  name: 'Показ и скрытие пароля',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    const password = canvas.getByLabelText('Пароль');
    await userEvent.type(password, demoPassword);
    await togglePassword(userEvent, canvas, 'Пароль');
    await expect(password).toHaveValue(demoPassword);
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

const submit: NonNullable<Story['play']> = async (context) => {
  const { canvas } = context;
  const { userEvent } = demoPlayback(context);
  await userEvent.type(canvas.getByLabelText('Пароль'), demoPassword);
  await userEvent.click(canvas.getByRole('button', { name: 'Войти' }));
};

export const Submitting: Story = {
  name: 'Вход выполняется',
  args: { defaultEmail: demoEmail },
  beforeEach: () => mockAuth({ [endpoint]: pendingAuth }),
  play: async (context) => {
    await submit(context);
    await expect(
      await context.canvas.findByRole('button', { name: 'Входим…' }),
    ).toBeDisabled();
  },
};

function loginError(
  name: string,
  status: number,
  message: string,
  code?: string,
): Story {
  return {
    name,
    args: { defaultEmail: demoEmail },
    beforeEach: () =>
      mockAuth({ [endpoint]: authError(status, message, code) }),
    play: async (context) => {
      await submit(context);
      await expect(await context.canvas.findByRole('alert')).toHaveTextContent(
        message,
      );
      await expect(
        context.canvas.getByRole('button', { name: 'Войти' }),
      ).toBeEnabled();
      await expect(getRouter().push).not.toHaveBeenCalled();
    },
  };
}

export const InvalidCredentials: Story = {
  ...loginError(
    'Неверная почта или пароль',
    401,
    'Неверная почта или пароль.',
    'INVALID_CREDENTIALS',
  ),
};

export const RateLimited: Story = {
  ...loginError(
    'Лимит попыток',
    429,
    'Слишком много запросов. Попробуйте позже.',
    'RATE_LIMITED',
  ),
};

export const ServerError: Story = {
  ...loginError('Ошибка сервера', 500, 'Internal server error'),
};

export const Success: Story = {
  name: 'Успешный вход',
  args: { defaultEmail: demoEmail },
  play: async (context) => {
    await submit(context);
    await waitFor(() =>
      expect(getRouter().push).toHaveBeenCalledWith('/profile'),
    );
    await expectAuthPost(endpoint, {
      email: demoEmail,
      password: demoPassword,
      rememberMe: false,
    });
  },
};

export const RememberMeAndReturnToPage: Story = {
  name: 'Запомнить меня и вернуться на исходную страницу',
  args: { defaultEmail: demoEmail, from: '/warehouses' },
  play: async (context) => {
    const { userEvent } = demoPlayback(context);
    await userEvent.click(context.canvas.getByLabelText('Запомнить меня'));
    await submit(context);
    await waitFor(() =>
      expect(getRouter().push).toHaveBeenCalledWith('/warehouses'),
    );
    await expectAuthPost(endpoint, {
      email: demoEmail,
      password: demoPassword,
      rememberMe: true,
    });
  },
};

export const ExternalRedirectIgnored: Story = {
  ...Success,
  name: 'Внешняя ссылка в from',
  args: { defaultEmail: demoEmail, from: 'https://example.com/' },
};

export const RetryAfterInvalidCredentials: Story = {
  name: 'Повторный вход после ошибки',
  args: { defaultEmail: demoEmail },
  beforeEach: () => {
    const reject = authError(
      401,
      'Неверная почта или пароль.',
      'INVALID_CREDENTIALS',
    );
    mockAuth({
      [endpoint]: (init) => {
        const body = JSON.parse(String(init?.body)) as { password: string };

        return body.password === demoPassword ? loginReply : reject();
      },
    });
  },
  play: async (context) => {
    const { userEvent } = demoPlayback(context);
    const { canvas } = context;
    const password = canvas.getByLabelText('Пароль');
    await userEvent.type(password, 'incorrect-password');
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Неверная почта или пароль.',
    );
    await userEvent.clear(password);
    await submit(context);
    await waitFor(() =>
      expect(getRouter().push).toHaveBeenCalledWith('/profile'),
    );
    await expect(canvas.queryByRole('alert')).not.toBeInTheDocument();
    await expect(apiFetch).toHaveBeenCalledTimes(2);
  },
};
