'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { getErrorMessage, useLogin } from '../model';
import {
  authButton,
  authInput,
  authLink,
  emailPattern,
  PasswordInput,
} from './auth-controls';

type FormValues = {
  email: string;
  password: string;
  rememberMe: boolean;
};

export function LoginForm({
  defaultEmail,
  from,
}: {
  defaultEmail?: string;
  from?: string;
}) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: { rememberMe: false },
  });

  const email = useWatch({ control, name: 'email', defaultValue: '' });

  useEffect(() => {
    if (defaultEmail) {
      reset({ email: defaultEmail, rememberMe: false });
    }
  }, [defaultEmail, reset]);

  const { mutate: login, isPending, error } = useLogin(from);

  const errorMessage = getErrorMessage(error);

  return (
    <form
      noValidate
      onSubmit={handleSubmit((data) => login(data))}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl leading-8 font-semibold">Вход</h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Войдите в систему управления складами
        </p>
      </div>

      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      <label className="flex flex-col gap-2 text-sm leading-none font-medium">
        Email
        <input
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          className={authInput}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email', {
            required: 'Введите email',
            pattern: emailPattern,
          })}
        />
        {errors.email && (
          <span
            id="email-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {errors.email.message}
          </span>
        )}
      </label>

      <div className="flex flex-col gap-2 text-sm leading-none font-medium">
        <label htmlFor="login-password">Пароль</label>
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          placeholder="••••••••"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? 'password-error' : undefined}
          {...register('password', { required: 'Введите пароль' })}
        />
        {errors.password && (
          <span
            id="password-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {errors.password.message}
          </span>
        )}
      </div>

      <label className="flex items-center gap-2 text-sm leading-none font-medium">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          {...register('rememberMe')}
        />
        Запомнить меня
      </label>

      <button type="submit" disabled={isPending} className={authButton}>
        {isPending ? 'Входим…' : 'Войти'}
      </button>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        <Link
          href={
            email
              ? `/auth/forgot-password?email=${encodeURIComponent(email)}`
              : '/auth/forgot-password'
          }
          className={authLink}
        >
          Забыли пароль?
        </Link>
      </p>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        Нет аккаунта?{' '}
        <Link
          href={
            email
              ? `/auth/register?email=${encodeURIComponent(email)}`
              : '/auth/register'
          }
          className={authLink}
        >
          Зарегистрироваться
        </Link>
      </p>
    </form>
  );
}
