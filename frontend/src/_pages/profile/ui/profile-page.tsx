'use client';

import {
  CircleCheck,
  CircleAlert,
  LoaderCircle,
  LogOut,
  Mail,
  Pencil,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useGetMe } from '@/entities/user';
import { getErrorMessage, useLogout } from '@/features/auth';
import {
  AccountFeedback,
  AccountLayout,
  AccountLoadState,
} from '@/widgets/account-layout';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';

export function ProfilePage() {
  const { data, isLoading, isError } = useGetMe();
  const {
    mutate: logout,
    isPending: isLoggingOut,
    error: logoutError,
  } = useLogout();
  const user = data?.user;

  return (
    <AccountLayout page="profile">
      <AccountLoadState
        loading={isLoading}
        error={
          isError
            ? 'Не удалось загрузить профиль. Обновите страницу.'
            : undefined
        }
      />
      {user && (
        <>
          <section
            aria-labelledby="profile-details"
            className="overflow-hidden rounded-surface border border-border bg-card"
          >
            <div className="flex flex-col gap-4 bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="grid size-12 shrink-0 place-items-center rounded-surface border border-primary/15 bg-card text-primary sm:size-14">
                  <UserRound className="size-6" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="profile-details"
                    className="text-sm font-medium text-muted-foreground"
                  >
                    Данные аккаунта
                  </h2>
                  <p className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
                    {user.name}
                  </p>
                </div>
              </div>
              <Button asChild className="h-11 max-sm:w-full">
                <Link href="/settings">
                  <Pencil aria-hidden="true" />
                  Редактировать
                </Link>
              </Button>
            </div>
            <dl className="divide-y divide-border border-t border-border px-5 text-sm sm:px-6">
              <div className="grid gap-2 py-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <Mail className="size-4" aria-hidden="true" />
                  Электронная почта
                </dt>
                <dd className="flex flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere]">
                  <span className="min-w-0 font-medium">{user.email}</span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
                      user.emailVerified
                        ? 'bg-success-surface text-success'
                        : 'bg-warning-surface text-warning',
                    )}
                  >
                    {user.emailVerified ? (
                      <CircleCheck className="size-3.5" aria-hidden="true" />
                    ) : (
                      <CircleAlert className="size-3.5" aria-hidden="true" />
                    )}
                    {user.emailVerified ? 'Подтверждена' : 'Не подтверждена'}
                  </span>
                  {user.pendingEmail && (
                    <p className="w-full text-muted-foreground">
                      Ожидает подтверждения{' '}
                      <strong className="font-medium text-foreground">
                        {user.pendingEmail}
                      </strong>
                    </p>
                  )}
                </dd>
              </div>
              <div className="grid gap-2 py-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  Роль
                </dt>
                <dd className="font-medium">
                  {user.role === 'ADMIN' ? 'Администратор' : 'Пользователь'}
                </dd>
              </div>
            </dl>
          </section>
          <section
            aria-labelledby="profile-session"
            className="grid gap-4 rounded-surface border border-border bg-card p-5 sm:p-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="profile-session" className="font-semibold">
                  Сеанс
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Завершите текущий сеанс на этом устройстве.
                </p>
              </div>
              <Button
                variant="danger"
                className="h-11 border border-destructive/25"
                onClick={() => logout()}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? (
                  <LoaderCircle
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <LogOut aria-hidden="true" />
                )}
                {isLoggingOut ? 'Выходим…' : 'Выйти'}
              </Button>
            </div>
            <AccountFeedback>{getErrorMessage(logoutError)}</AccountFeedback>
          </section>
        </>
      )}
    </AccountLayout>
  );
}
