// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { LoginForm } from './LoginForm';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const { login } = vi.hoisted(() => ({ login: vi.fn() }));

vi.mock('../model', () => ({
  getErrorMessage: () => undefined,
  useLogin: () => ({ mutate: login, isPending: false }),
}));

afterEach(() => {
  cleanup();
  login.mockClear();
});

describe('LoginForm', () => {
  it('shows invalid email and missing password next to their fields', async () => {
    render(createElement(LoginForm));
    const email = screen.getByLabelText('Email');
    const password = screen.getByLabelText('Пароль');

    fireEvent.change(email, { target: { value: 'ivan@' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));

    await screen.findByText('Введите корректную почту');
    await screen.findByText('Введите пароль');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(login).not.toHaveBeenCalled();
  });

  it('toggles password visibility without clearing the field or submitting', () => {
    render(createElement(LoginForm));
    const password = screen.getByLabelText<HTMLInputElement>('Пароль');
    fireEvent.change(password, { target: { value: 'example-value' } });

    fireEvent.click(screen.getByRole('button', { name: 'Показать пароль' }));
    expect(password.type).toBe('text');
    expect(password.value).toBe('example-value');

    fireEvent.click(screen.getByRole('button', { name: 'Скрыть пароль' }));
    expect(password.type).toBe('password');
    expect(login).not.toHaveBeenCalled();
  });
});
