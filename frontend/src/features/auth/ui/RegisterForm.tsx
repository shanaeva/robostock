'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { getErrorMessage, useRegister } from '../model';

type FormValues = {
  name: string;
  email: string;
};

export function RegisterForm({
  defaultEmail,
  defaultName,
}: {
  defaultEmail?: string;
  defaultName?: string;
}) {
  const {
    register,
    handleSubmit,
    getValues,
    reset,
    control,
    formState: { errors },
  } = useForm<FormValues>();
  const email = useWatch({ control, name: 'email', defaultValue: '' });

  useEffect(() => {
    if (defaultEmail || defaultName) {
      reset({
        name: defaultName ?? '',
        email: defaultEmail ?? '',
      });
    }
  }, [defaultEmail, defaultName, reset]);

  const { mutate: registerUser, isPending, error, isSuccess } = useRegister();

  const errorMessage = getErrorMessage(error);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-slate-900">
          Проверьте почту
        </h1>
        <p className="text-sm text-slate-500">
          Мы отправили код подтверждения на{' '}
          <strong className="text-slate-700">{getValues('email')}</strong>.
          Проверьте входящие и введите код на следующей странице.
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((data) => registerUser(data))}
      className="flex flex-col gap-5"
    >
      <h1 className="text-2xl font-semibold text-slate-900">Регистрация</h1>

      {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Имя
        <input
          type="text"
          autoComplete="name"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('name', {
            required: 'Введите имя',
            minLength: { value: 2, message: 'Имя от 2 до 80 символов' },
            maxLength: { value: 80, message: 'Имя от 2 до 80 символов' },
          })}
        />
        {errors.name && (
          <span className="text-xs text-red-600">{errors.name.message}</span>
        )}
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Email
        <input
          type="email"
          autoComplete="email"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('email', { required: 'Введите email' })}
        />
        {errors.email && (
          <span className="text-xs text-red-600">{errors.email.message}</span>
        )}
      </label>

      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
      >
        {isPending ? 'Создаём аккаунт…' : 'Зарегистрироваться'}
      </button>

      <p className="text-sm text-center text-slate-500">
        Уже есть аккаунт?{' '}
        <Link
          href={
            email
              ? `/auth/login?email=${encodeURIComponent(email)}`
              : '/auth/login'
          }
          className="font-medium text-blue-600 hover:underline"
        >
          Войти
        </Link>
      </p>
    </form>
  );
}
