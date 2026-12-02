'use client';

import React from 'react';
import { Box, User, Settings, AlertCircle, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { useGetMe } from '@/entities/user';
import {
  getErrorMessage,
  useGetSettings,
  useUpdateName,
  useUpdateEmail,
  useUpdatePassword,
  useConfirmEmailChange,
} from '@/features/auth';

function FieldError({ message }: { message?: string | null }) {
  if (!message) {
    return null;
  }

  return (
    <p className="flex items-center gap-1.5 text-sm text-red-600">
      <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

function SuccessNotice({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return (
    <p className="flex items-center gap-1.5 text-sm text-green-700">
      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

function UpdateNameForm({ currentName }: { currentName: string }) {
  const queryClient = useQueryClient();
  const { mutate, isPending, error, isSuccess } = useUpdateName();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ name: string }>();

  function onSubmit(data: { name: string }) {
    mutate(data, {
      onSuccess: (result) => {
        queryClient.setQueryData(['me'], { user: result.user });
      },
    });
  }

  return (
    <section
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      aria-label="Смена имени"
    >
      <div className="border-b border-slate-200 px-6 py-4">
        <p className="font-semibold">
          Имя: <span className="font-normal text-slate-600">{currentName}</span>
        </p>
        <p className="text-sm text-slate-500">
          Отображается в интерфейсе и приглашениях
        </p>
      </div>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="flex flex-col gap-3 px-6 py-5">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Новое имя
            <input
              type="text"
              autoComplete="name"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
              {...register('name', { required: 'Введите имя' })}
            />
          </label>
          <FieldError message={errors.name?.message} />
          <FieldError message={getErrorMessage(error)} />
          <SuccessNotice message={isSuccess ? 'Имя обновлено.' : undefined} />
        </div>
        <div className="flex justify-end border-t border-slate-200 bg-slate-50/50 px-6 py-3.5">
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {isPending ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </section>
  );
}

function UpdateEmailForm({
  currentEmail,
  pendingEmail,
}: {
  currentEmail: string;
  pendingEmail?: string;
}) {
  const queryClient = useQueryClient();
  const { data: settings } = useGetSettings();
  const emailEnabled = settings?.emailEnabled ?? true;
  const { mutate, isPending, error, isSuccess } = useUpdateEmail();
  const {
    mutate: confirm,
    isPending: confirming,
    error: confirmError,
    isSuccess: confirmed,
  } = useConfirmEmailChange();
  const {
    register,
    handleSubmit,
    formState: { errors },
    getValues,
  } = useForm<{ email: string }>();
  const {
    register: regCode,
    handleSubmit: handleCode,
    formState: { errors: codeErrors },
  } = useForm<{ code: string }>();
  const {
    register: regPassword,
    handleSubmit: handlePassword,
    formState: { errors: passwordErrors },
  } = useForm<{ password: string }>();
  const [savedTargetEmail, setSavedTargetEmail] = React.useState<string>(
    pendingEmail ?? '',
  );
  const [resendCooldown, setResendCooldown] = React.useState(0);

  React.useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }
    const id = window.setInterval(() => {
      setResendCooldown((s) => s - 1);
    }, 1000);

    return () => window.clearInterval(id);
  }, [resendCooldown]);

  const showConfirmForm = (isSuccess || !!pendingEmail) && !confirmed;
  const targetEmail =
    savedTargetEmail || (isSuccess ? getValues('email') : pendingEmail);

  function onSubmit(data: { email: string }) {
    setSavedTargetEmail(data.email);
    mutate(data);
    setResendCooldown(30);
  }

  function onResend() {
    mutate({ email: savedTargetEmail });
    setResendCooldown(30);
  }

  function onConfirmCode(data: { code: string }) {
    confirm(data, {
      onSuccess: (result) => {
        queryClient.setQueryData(['me'], { user: result.user });
      },
    });
  }

  function onConfirmPassword(data: { password: string }) {
    confirm(data, {
      onSuccess: (result) => {
        queryClient.setQueryData(['me'], { user: result.user });
      },
    });
  }

  return (
    <section
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      aria-label="Смена email"
    >
      <div className="border-b border-slate-200 px-6 py-4">
        <p className="font-semibold">
          Email:{' '}
          <span className="font-normal text-slate-600">{currentEmail}</span>
        </p>
        <p className="text-sm text-slate-500">
          {emailEnabled
            ? 'После смены потребуется подтверждение нового адреса'
            : 'После смены потребуется подтверждение текущего пароля'}
        </p>
      </div>
      {confirmed && (
        <div className="flex flex-col gap-3 px-6 py-5">
          <SuccessNotice message={`Email изменён на ${targetEmail}.`} />
        </div>
      )}
      {!confirmed && showConfirmForm && emailEnabled && (
        <form onSubmit={handleCode(onConfirmCode)}>
          <div className="flex flex-col gap-3 px-6 py-5">
            <p className="text-sm text-slate-500">
              Код отправлен на{' '}
              <strong className="text-slate-700">{targetEmail}</strong>. Введите
              его для подтверждения.
            </p>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Код из письма
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 tracking-widest"
                {...regCode('code', { required: 'Введите код' })}
              />
            </label>
            <FieldError message={codeErrors.code?.message} />
            <FieldError message={getErrorMessage(confirmError)} />
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/50 px-6 py-3.5">
            <button
              type="button"
              disabled={isPending || resendCooldown > 0}
              onClick={onResend}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
            >
              {isPending ? 'Отправляем…' : 'Отправить повторно'}
              {resendCooldown > 0 && (
                <span className="text-xs tabular-nums text-slate-400">
                  {resendCooldown}с
                </span>
              )}
            </button>
            <button
              type="submit"
              disabled={confirming}
              className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {confirming ? 'Проверяем…' : 'Подтвердить'}
            </button>
          </div>
        </form>
      )}
      {!confirmed && showConfirmForm && !emailEnabled && (
        <form onSubmit={handlePassword(onConfirmPassword)}>
          <div className="flex flex-col gap-3 px-6 py-5">
            <p className="text-sm text-slate-500">
              Введите пароль для подтверждения смены email на{' '}
              <strong className="text-slate-700">{targetEmail}</strong>.
            </p>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Пароль
              <input
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                autoFocus
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
                {...regPassword('password', { required: 'Введите пароль' })}
              />
            </label>
            <FieldError message={passwordErrors.password?.message} />
            <FieldError message={getErrorMessage(confirmError)} />
          </div>
          <div className="flex justify-end border-t border-slate-200 bg-slate-50/50 px-6 py-3.5">
            <button
              type="submit"
              disabled={confirming}
              className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {confirming ? 'Проверяем…' : 'Подтвердить'}
            </button>
          </div>
        </form>
      )}
      {!confirmed && !showConfirmForm && (
        <form onSubmit={handleSubmit(onSubmit)}>
          <div className="flex flex-col gap-3 px-6 py-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Новый email
              <input
                type="email"
                autoComplete="email"
                placeholder="новый@example.com"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
                {...register('email', { required: 'Введите email' })}
              />
            </label>
            <FieldError message={errors.email?.message} />
            <FieldError message={getErrorMessage(error)} />
          </div>
          <div className="flex justify-end border-t border-slate-200 bg-slate-50/50 px-6 py-3.5">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {isPending ? 'Сохраняем…' : 'Сменить email'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function UpdatePasswordForm() {
  const { mutate, isPending, error, isSuccess } = useUpdatePassword();
  const {
    register,
    handleSubmit,
    formState: { errors },
    getValues: getPwValues,
  } = useForm<{
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }>();

  function onSubmit(data: { currentPassword: string; newPassword: string }) {
    mutate({
      currentPassword: data.currentPassword,
      newPassword: data.newPassword,
    });
  }

  return (
    <section
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      aria-label="Смена пароля"
    >
      <div className="border-b border-slate-200 px-6 py-4">
        <p className="font-semibold">Пароль</p>
        <p className="text-sm text-slate-500">
          Используйте надёжный пароль длиной от 8 символов
        </p>
      </div>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="flex flex-col gap-3 px-6 py-5">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Текущий пароль
            <input
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
              {...register('currentPassword', {
                required: 'Введите текущий пароль',
              })}
            />
          </label>
          <FieldError message={errors.currentPassword?.message} />

          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Новый пароль
            <input
              type="password"
              autoComplete="new-password"
              placeholder="••••••••"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
              {...register('newPassword', {
                required: 'Введите новый пароль',
                minLength: { value: 8, message: 'Минимум 8 символов' },
              })}
            />
          </label>
          <FieldError message={errors.newPassword?.message} />

          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Повторите новый пароль
            <input
              type="password"
              autoComplete="new-password"
              placeholder="••••••••"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15"
              {...register('confirmPassword', {
                required: 'Повторите пароль',
                validate: (v) =>
                  v === getPwValues('newPassword') || 'Пароли не совпадают',
              })}
            />
          </label>
          <FieldError message={errors.confirmPassword?.message} />
          <FieldError message={getErrorMessage(error)} />
          <SuccessNotice message={isSuccess ? 'Пароль изменён.' : undefined} />
        </div>
        <div className="flex justify-end border-t border-slate-200 bg-slate-50/50 px-6 py-3.5">
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {isPending ? 'Сохраняем…' : 'Изменить пароль'}
          </button>
        </div>
      </form>
    </section>
  );
}

export function SettingsPage() {
  const { data, isLoading, isError } = useGetMe();
  const user = data?.user;

  return (
    <div className="min-h-screen flex-1 bg-slate-50 font-sans text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-8">
          <Link
            href="/warehouses"
            className="flex items-center gap-3 hover:opacity-80 transition-opacity"
          >
            <span className="flex size-9 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Box className="size-5" aria-hidden="true" />
            </span>
            <span className="text-lg font-semibold tracking-tight">
              RoboStock
            </span>
          </Link>
          <Link
            href="/warehouses"
            className="ml-4 hidden border-l border-slate-200 pl-5 text-sm text-slate-500 hover:text-slate-900 transition-colors sm:inline"
          >
            Склады
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-9">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Настройки
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Изменение имени, email и пароля
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-[11rem_1fr] items-start">
          {/* Sidebar */}
          <nav
            className="flex flex-row gap-1 overflow-x-auto pb-0.5 md:flex-col"
            aria-label="Разделы кабинета"
          >
            <Link
              href="/profile"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <User className="size-4 shrink-0" aria-hidden="true" />
              Профиль
            </Link>
            <span className="flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700">
              <Settings className="size-4 shrink-0" aria-hidden="true" />
              Настройки
            </span>
          </nav>

          {/* Forms */}
          <div className="flex flex-col gap-4">
            {isLoading && (
              <div className="flex min-h-48 items-center justify-center rounded-xl border border-slate-200 bg-white shadow-sm">
                <p className="text-sm text-slate-500">Загрузка…</p>
              </div>
            )}
            {isError && (
              <div className="flex min-h-48 items-center justify-center rounded-xl border border-slate-200 bg-white shadow-sm">
                <p className="text-sm text-slate-500">
                  Не удалось загрузить данные. Обновите страницу.
                </p>
              </div>
            )}
            {user && (
              <>
                <UpdateNameForm currentName={user.name} />
                <UpdateEmailForm
                  currentEmail={user.email}
                  pendingEmail={user.pendingEmail}
                />
                <UpdatePasswordForm />
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
