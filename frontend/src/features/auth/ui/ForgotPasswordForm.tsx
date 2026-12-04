'use client';

import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { useForgotPassword } from '../api';
import { getErrorMessage } from '../model';

type FormValues = {
  email: string;
};

export function ForgotPasswordForm({
  defaultEmail,
}: {
  defaultEmail?: string;
}) {
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({ defaultValues: { email: defaultEmail ?? '' } });

  const { mutate: forgot, isPending, error, isSuccess } = useForgotPassword();

  const errorMessage = getErrorMessage(error);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-slate-900">
          Проверьте почту
        </h1>
        <p className="text-sm text-slate-500">
          Если аккаунт с адресом{' '}
          <strong className="text-slate-700">{getValues('email')}</strong>{' '}
          существует, мы отправили код для сброса пароля.
        </p>
        <Link
          href={`/auth/reset-password?email=${encodeURIComponent(getValues('email'))}`}
          className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white text-center hover:bg-blue-700 transition-colors"
        >
          Ввести код
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((data) => forgot(data))}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-slate-900">
          Восстановление пароля
        </h1>
        <p className="text-sm text-slate-500">
          Введите email, на который зарегистрирован аккаунт.
        </p>
      </div>

      {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Email
        <input
          type="email"
          autoComplete="email"
          autoFocus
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
        {isPending ? 'Отправляем…' : 'Отправить код'}
      </button>

      <p className="text-sm text-center text-slate-500">
        Вспомнили пароль?{' '}
        <Link
          href="/auth/login"
          className="font-medium text-blue-600 hover:underline"
        >
          Войти
        </Link>
      </p>
    </form>
  );
}
