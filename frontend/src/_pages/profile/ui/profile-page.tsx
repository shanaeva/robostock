'use client';

import { Box, LoaderCircle, User, Settings, LogOut } from 'lucide-react';
import Link from 'next/link';

import { useGetMe } from '@/entities/user';
import { getErrorMessage, useLogout } from '@/features/auth';

export function ProfilePage() {
  const { data, isLoading, isError } = useGetMe();
  const {
    mutate: logout,
    isPending: isLoggingOut,
    error: logoutError,
  } = useLogout();
  const logoutErrorMessage = getErrorMessage(logoutError);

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
            Личный кабинет
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Управление аккаунтом и настройки
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-[11rem_1fr] items-start">
          {/* Sidebar */}
          <nav
            className="flex flex-row gap-1 overflow-x-auto pb-0.5 md:flex-col"
            aria-label="Разделы кабинета"
          >
            <span className="flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700">
              <User className="size-4 shrink-0" aria-hidden="true" />
              Профиль
            </span>
            <Link
              href="/settings"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <Settings className="size-4 shrink-0" aria-hidden="true" />
              Настройки
            </Link>
          </nav>

          {/* Content */}
          <div>
            {isLoading && (
              <div className="flex min-h-48 items-center justify-center rounded-xl border border-slate-200 bg-white shadow-sm">
                <LoaderCircle
                  className="size-5 animate-spin text-slate-400 motion-reduce:animate-none"
                  aria-hidden="true"
                />
              </div>
            )}

            {isError && (
              <div className="flex min-h-48 items-center justify-center rounded-xl border border-slate-200 bg-white shadow-sm">
                <p className="text-sm text-slate-500">
                  Не удалось загрузить профиль. Обновите страницу.
                </p>
              </div>
            )}

            {user && (
              <section
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                aria-label="Данные профиля"
              >
                <div className="border-b border-slate-200 px-6 py-4">
                  <p className="font-semibold">Данные аккаунта</p>
                  <p className="text-sm text-slate-500">
                    Имя, почта и сведения о роли
                  </p>
                </div>

                <table className="w-full border-collapse text-sm">
                  <tbody>
                    <tr className="border-b border-slate-100">
                      <td className="w-2/5 py-3.5 pl-6 pr-4 text-slate-500">
                        Имя
                      </td>
                      <td className="py-3.5 pr-6 font-medium">{user.name}</td>
                    </tr>
                    <tr className="border-b border-slate-100">
                      <td className="py-3.5 pl-6 pr-4 text-slate-500">Email</td>
                      <td className="py-3.5 pr-6">
                        <span className="font-medium">{user.email}</span>
                        {user.pendingEmail && (
                          <span className="ml-2 text-xs text-slate-400">
                            (новый: {user.pendingEmail} — ожидает подтверждения)
                          </span>
                        )}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-100">
                      <td className="py-3.5 pl-6 pr-4 text-slate-500">Роль</td>
                      <td className="py-3.5 pr-6">
                        <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                          {user.role === 'ADMIN'
                            ? 'Администратор'
                            : 'Пользователь'}
                        </span>
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3.5 pl-6 pr-4 text-slate-500">Почта</td>
                      <td className="py-3.5 pr-6">
                        {user.emailVerified ? (
                          <span className="inline-flex items-center rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-medium text-green-700">
                            Подтверждена
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-yellow-50 px-2.5 py-0.5 text-xs font-medium text-yellow-700">
                            Не подтверждена
                          </span>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/50 px-6 py-3.5">
                  {logoutErrorMessage && (
                    <p className="text-sm text-red-600">{logoutErrorMessage}</p>
                  )}
                  <div className="ml-auto flex items-center gap-3">
                    <Link
                      href="/settings"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Settings className="size-3.5" aria-hidden="true" />
                      Редактировать
                    </Link>
                    <button
                      onClick={() => logout()}
                      disabled={isLoggingOut}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-700 disabled:opacity-50 transition-colors"
                    >
                      <LogOut className="size-3.5" aria-hidden="true" />
                      {isLoggingOut ? 'Выходим…' : 'Выйти'}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
