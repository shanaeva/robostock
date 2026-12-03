'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { useResetPassword } from '../api';
import { getErrorMessage } from '../model';

type FormValues = {
  code: string;
  newPassword: string;
  confirmPassword: string;
};

export function ResetPasswordForm({ email }: { email: string }) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<FormValues>();

  const { mutate: reset, isPending, error, isSuccess } = useResetPassword();

  const errorMessage = getErrorMessage(error);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-slate-900">
          Пароль изменён
        </h1>
        <p className="text-sm text-slate-500">
          Все сессии завершены. Войдите с новым паролем.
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
        reset({ email, code: data.code, newPassword: data.newPassword }),
      )}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-slate-900">Новый пароль</h1>
        <p className="text-sm text-slate-500">
          Введите код из письма и придумайте новый пароль.
        </p>
      </div>

      {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Код из письма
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
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Новый пароль
        <input
          type="password"
          autoComplete="new-password"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
          {...register('newPassword', {
            required: 'Введите пароль',
            minLength: { value: 8, message: 'Пароль от 8 до 128 символов' },
            maxLength: { value: 128, message: 'Пароль от 8 до 128 символов' },
          })}
        />
        {errors.newPassword && (
          <span className="text-xs text-red-600">
            {errors.newPassword.message}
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
              v === getValues('newPassword') || 'Пароли не совпадают',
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
        {isPending ? 'Сохраняем…' : 'Сохранить пароль'}
      </button>

      <p className="text-sm text-center text-slate-500">
        <Link
          href={`/auth/forgot-password?email=${encodeURIComponent(email)}`}
          className="font-medium text-blue-600 hover:underline"
        >
          Запросить новый код
        </Link>
      </p>
    </form>
  );
}
