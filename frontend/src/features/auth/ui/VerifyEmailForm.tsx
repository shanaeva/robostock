'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useResendVerification, useVerifyEmail } from '../api';
import { getErrorMessage } from '../model';

type FormValues = {
  code: string;
  password: string;
  confirmPassword: string;
};

export function VerifyEmailForm({
  email,
  name,
}: {
  email: string;
  name: string;
}) {
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<FormValues>();
  const router = useRouter();
  const { mutate: verify, isPending, error, isSuccess } = useVerifyEmail();
  const {
    mutate: resend,
    isPending: resending,
    isSuccess: resent,
  } = useResendVerification();

  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }

    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);

    return () => clearTimeout(id);
  }, [cooldown]);

  const handleResend = () => {
    resend({ email });
    setCooldown(60);
  };

  const errorMessage = getErrorMessage(error);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-slate-900">
          Почта подтверждена
        </h1>
        <p className="text-sm text-slate-500">
          Пароль установлен. Теперь можно войти.
        </p>
        <button
          type="button"
          onClick={() =>
            router.push(`/auth/login?email=${encodeURIComponent(email)}`)
          }
          className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          Войти
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((data) =>
        verify({ email, code: data.code, password: data.password }),
      )}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-slate-900">
          Подтверждение email
        </h1>
        <p className="text-sm text-slate-500">
          На почту <strong className="text-slate-700">{email}</strong> отправлен
          код подтверждения. Введите его и придумайте пароль.
        </p>
      </div>

      {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

      <div className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        <div className="flex items-center justify-between">
          <span>Код из письма</span>
          {resent && cooldown > 0 && (
            <span className="text-xs text-green-600">Письмо отправлено.</span>
          )}
        </div>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 tracking-widest"
          {...register('code', {
            required: 'Введите код',
            minLength: { value: 6, message: 'Код — 6 цифр' },
            maxLength: { value: 6, message: 'Код — 6 цифр' },
          })}
        />
        {errors.code && (
          <span className="text-xs text-red-600">{errors.code.message}</span>
        )}
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className="self-start text-sm text-slate-500 hover:text-slate-800 disabled:cursor-default disabled:opacity-60 transition-colors"
        >
          {cooldown > 0
            ? `Повторная отправка через ${cooldown} с.`
            : 'Отправить повторно'}
        </button>
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Придумайте пароль
        <input
          type="password"
          autoComplete="new-password"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('password', {
            required: 'Введите пароль',
            minLength: { value: 8, message: 'Пароль от 8 до 128 символов' },
            maxLength: { value: 128, message: 'Пароль от 8 до 128 символов' },
          })}
        />
        {errors.password && (
          <span className="text-xs text-red-600">
            {errors.password.message}
          </span>
        )}
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Повторите пароль
        <input
          type="password"
          autoComplete="new-password"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('confirmPassword', {
            required: 'Повторите пароль',
            validate: (v) =>
              v === getValues('password') || 'Пароли не совпадают',
          })}
        />
        {errors.confirmPassword && (
          <span className="text-xs text-red-600">
            {errors.confirmPassword.message}
          </span>
        )}
      </label>

      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
      >
        {isPending ? 'Проверяем…' : 'Подтвердить и войти'}
      </button>

      <p className="text-sm text-center text-slate-500">
        <Link
          href={`/auth/register?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`}
          className="font-medium text-blue-600 hover:underline"
        >
          Указать другую почту
        </Link>
      </p>

      <p className="text-sm text-center text-slate-500">
        Уже есть аккаунт?{' '}
        <Link
          href={`/auth/login?email=${encodeURIComponent(email)}`}
          className="font-medium text-blue-600 hover:underline"
        >
          Войти
        </Link>
      </p>
    </form>
  );
}
