import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getRouter } from '@storybook/nextjs-vite/navigation.mock';
import { expect, waitFor } from 'storybook/test';
import { apiFetch } from '@/shared/api';
import {
  authError,
  authStoryDecorator,
  authStoryParameters,
  demoEmail,
  demoLoginUrl,
  demoName,
  expectAuthPost,
  mockAuth,
  pendingAuth,
} from '@stories/auth-story-helpers';
import { RegisterPage } from './register-page';

const endpoint = '/auth/register';
const prefilled = { defaultEmail: demoEmail, defaultName: demoName };

const meta = {
  title: 'Pages/Auth/Регистрация',
  component: RegisterPage,
  parameters: authStoryParameters,
  decorators: [authStoryDecorator],
  beforeEach: () =>
    mockAuth({ [endpoint]: () => ({ message: 'Код отправлен.' }) }),
} satisfies Meta<typeof RegisterPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: 'Пустая форма',
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: 'Регистрация' }),
    ).toBeVisible();
    await expect(canvas.getByLabelText('Имя')).toHaveValue('');
    await expect(canvas.getByLabelText('Email')).toHaveValue('');
    await expect(canvas.getByRole('link', { name: 'Войти' })).toHaveAttribute(
      'href',
      '/auth/login',
    );
  },
};

export const Prefilled: Story = {
  name: 'Имя и почта из ссылки',
  args: prefilled,
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await expect(canvas.getByLabelText('Имя')).toHaveValue(demoName);
    await expect(canvas.getByLabelText('Email')).toHaveValue(demoEmail);
    await expect(canvas.getByRole('link', { name: 'Войти' })).toHaveAttribute(
      'href',
      demoLoginUrl,
    );
    await userEvent.click(canvas.getByRole('link', { name: 'Войти' }));
  },
};

export const RequiredFields: Story = {
  name: 'Обязательные поля',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Зарегистрироваться' }),
    );
    await expect(await canvas.findByText('Введите имя')).toBeVisible();
    await expect(await canvas.findByText('Введите email')).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const InvalidFields: Story = {
  name: 'Короткое имя и неверный формат email',
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.type(canvas.getByLabelText('Имя'), 'И');
    await userEvent.type(canvas.getByLabelText('Email'), 'ivan@');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Зарегистрироваться' }),
    );
    await expect(
      await canvas.findByText('Имя от 2 до 80 символов'),
    ).toBeVisible();
    await expect(
      await canvas.findByText('Введите корректную почту'),
    ).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const LongName: Story = {
  name: 'Имя длиннее 80 символов',
  args: { defaultName: 'И'.repeat(81), defaultEmail: demoEmail },
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Зарегистрироваться' }),
    );
    await expect(
      await canvas.findByText('Имя от 2 до 80 символов'),
    ).toBeVisible();
    await expect(apiFetch).not.toHaveBeenCalled();
  },
};

export const Submitting: Story = {
  name: 'Регистрация выполняется',
  args: prefilled,
  beforeEach: () => mockAuth({ [endpoint]: pendingAuth }),
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Зарегистрироваться' }),
    );
    await expect(
      await canvas.findByRole('button', { name: 'Создаём аккаунт…' }),
    ).toBeDisabled();
  },
};

function registerError(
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
        canvas.getByRole('button', { name: 'Зарегистрироваться' }),
      );
      await expect(await canvas.findByRole('alert')).toHaveTextContent(message);
      await expect(
        canvas.getByRole('button', { name: 'Зарегистрироваться' }),
      ).toBeEnabled();
      await expect(getRouter().push).not.toHaveBeenCalled();
    },
  };
}

export const RejectedInput: Story = {
  ...registerError(
    'Сервер отклонил данные',
    400,
    'Некорректные данные.',
    'INVALID_INPUT',
  ),
};

export const RateLimited: Story = {
  ...registerError(
    'Лимит попыток',
    429,
    'Слишком много запросов. Попробуйте позже.',
    'RATE_LIMITED',
  ),
};

export const ServerError: Story = {
  ...registerError('Ошибка сервера', 500, 'Internal server error'),
};

export const Success: Story = {
  name: 'Код отправлен и открыт следующий шаг',
  args: prefilled,
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Зарегистрироваться' }),
    );
    await expect(
      await canvas.findByRole('heading', { name: 'Проверьте почту' }),
    ).toBeVisible();
    await expectAuthPost(endpoint, { name: demoName, email: demoEmail });
    await waitFor(() =>
      expect(getRouter().push).toHaveBeenCalledWith(
        '/auth/verify-email?email=' +
          encodeURIComponent(demoEmail) +
          '&name=' +
          encodeURIComponent(demoName),
      ),
    );
  },
};
