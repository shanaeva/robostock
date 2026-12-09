import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Decorator } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, mocked, within } from 'storybook/test';
import { ApiError, apiFetch } from '@/shared/api';
import type { demoPlayback } from './demo-playback';

export const demoEmail = 'ivan@example.com';
export const demoName = 'Иван Иванов';
export const demoPassword = 'DemoPassword123';
export const demoCode = '123456';
export const demoLoginUrl = `/auth/login?email=${encodeURIComponent(demoEmail)}`;

export const authStoryParameters = {
  layout: 'fullscreen',
  nextjs: { appDirectory: true },
  docs: { story: { inline: false, iframeHeight: 680 } },
};

function AuthStoryProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

export const authStoryDecorator: Decorator = (Story) => (
  <AuthStoryProviders>
    <Story />
  </AuthStoryProviders>
);

type AuthReplies = Record<string, (init?: RequestInit) => unknown>;

export function mockAuth(replies: AuthReplies = {}) {
  const request = fn<(path: string, init?: RequestInit) => Promise<unknown>>(
    async (path, init) => {
      const reply = replies[path];

      if (!reply) {
        throw new ApiError(500, 'Для этого запроса нет ответа в сценарии.');
      }

      return reply(init);
    },
  ).mockName('Запрос к API аутентификации');

  mocked(apiFetch).mockImplementation(
    <T,>(path: string, init?: RequestInit) => request(path, init) as Promise<T>,
  );
}

export function authError(status: number, message: string, code?: string) {
  return () => Promise.reject(new ApiError(status, message, code));
}

export function pendingAuth() {
  return new Promise<never>(() => {});
}

export async function expectAuthPost(path: string, body: object) {
  const [actualPath, init] = mocked(apiFetch).mock.lastCall ?? [];
  await expect(actualPath).toBe(path);
  await expect(init?.method).toBe('POST');
  await expect(JSON.parse(String(init?.body))).toEqual(body);
}

type AuthCanvas = ReturnType<typeof within>;
type AuthUserEvent = ReturnType<typeof demoPlayback>['userEvent'];

export async function enterCodeAndPassword(
  userEvent: Pick<AuthUserEvent, 'type'>,
  canvas: AuthCanvas,
  passwordLabel: string,
  {
    code = demoCode,
    password = demoPassword,
    confirmation = password,
  }: { code?: string; password?: string; confirmation?: string } = {},
) {
  await userEvent.type(canvas.getByLabelText('Код из письма'), code);
  await userEvent.type(
    canvas.getByLabelText(passwordLabel, { exact: true }),
    password,
  );
  await userEvent.type(canvas.getByLabelText('Повторите пароль'), confirmation);
}

export async function togglePassword(
  userEvent: Pick<AuthUserEvent, 'click'>,
  canvas: AuthCanvas,
  label: string,
) {
  const input = canvas.getByLabelText(label, { exact: true });
  const field = within(input.parentElement!);
  await expect(input).toHaveAttribute('type', 'password');
  await userEvent.click(field.getByRole('button', { name: 'Показать пароль' }));
  await expect(input).toHaveAttribute('type', 'text');
  await userEvent.click(field.getByRole('button', { name: 'Скрыть пароль' }));
  await expect(input).toHaveAttribute('type', 'password');
}
