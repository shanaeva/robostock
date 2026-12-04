'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { getErrorMessage, useLogin } from '../model';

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
  const { register, handleSubmit, reset, control } = useForm<FormValues>({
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
      onSubmit={handleSubmit((data) => login(data))}
      className="flex flex-col gap-5"
    >
      <h1 className="text-2xl font-semibold text-slate-900">Вход</h1>

      {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Email
        <input
          type="email"
          autoComplete="email"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('email', { required: true })}
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Пароль
        <input
          type="password"
          autoComplete="current-password"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('password', { required: true })}
        />
      </label>

      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input
          type="checkbox"
          className="rounded border-slate-300"
          {...register('rememberMe')}
        />
        Запомнить меня
      </label>

      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
      >
        {isPending ? 'Входим…' : 'Войти'}
      </button>

      <p className="text-sm text-center text-slate-500">
        <Link
          href={
            email
              ? `/auth/forgot-password?email=${encodeURIComponent(email)}`
              : '/auth/forgot-password'
          }
          className="font-medium text-blue-600 hover:underline"
        >
          Забыли пароль?
        </Link>
      </p>

      <p className="text-sm text-center text-slate-500">
        Нет аккаунта?{' '}
        <Link
          href={
            email
              ? `/auth/register?email=${encodeURIComponent(email)}`
              : '/auth/register'
          }
          className="font-medium text-blue-600 hover:underline"
        >
          Зарегистрироваться
        </Link>
      </p>
    </form>
  );
}
