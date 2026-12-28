'use client';

import React from 'react';
import { IdCard, Mail, LockKeyhole, ShieldCheck } from 'lucide-react';
import {
  AccountLayout,
  AccountFeedback,
  AccountLoadState,
} from '@/widgets/account-layout';
import { Button } from '@/shared/ui/button';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { Card, CardFooter, CardHeader } from '@/shared/ui/card';
import { Field, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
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

function SettingsField({
  label,
  error,
  ...props
}: React.ComponentProps<typeof Input> & { label: string; error?: string }) {
  const id = React.useId();
  const errorId = error ? id + '-error' : undefined;

  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        {...props}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={errorId}
      />
      <FieldError id={errorId}>{error}</FieldError>
    </Field>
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
    <Card
      role="region"
      aria-labelledby="settings-name"
      className="overflow-hidden"
    >
      <CardHeader className="flex items-start gap-3 border-b border-border">
        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
          <IdCard className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="settings-name" className="font-semibold">
            Имя
          </h3>
          <p className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">
            {currentName}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Отображается в интерфейсе и приглашениях
          </p>
        </div>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="grid gap-4 p-5 sm:px-6">
          <SettingsField
            label="Новое имя"
            error={errors.name?.message}
            type="text"
            autoComplete="name"

            {...register('name', { required: 'Введите имя' })}
          />
          <AccountFeedback>{getErrorMessage(error)}</AccountFeedback>
          <AccountFeedback kind="success">
            {isSuccess ? 'Имя обновлено.' : undefined}
          </AccountFeedback>
        </div>
        <CardFooter className="justify-end border-t border-border bg-muted/60 py-3">
          <Button
            type="submit"
            disabled={isPending}
            className="h-11 max-sm:w-full"
          >
            {isPending ? 'Сохраняем…' : 'Сохранить имя'}
          </Button>
        </CardFooter>
      </form>
    </Card>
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
    <Card
      role="region"
      aria-labelledby="settings-email"
      className="overflow-hidden"
    >
      <CardHeader className="flex items-start gap-3 border-b border-border">
        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
          <Mail className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="settings-email" className="font-semibold">
            Электронная почта
          </h3>
          <p className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">
            {currentEmail}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {emailEnabled
              ? 'После смены потребуется подтверждение нового адреса'
              : 'После смены потребуется подтверждение текущего пароля'}
          </p>
        </div>
      </CardHeader>
      {confirmed && (
        <div className="grid gap-4 p-5 sm:px-6">
          <AccountFeedback kind="success">{`Email изменён на ${targetEmail}.`}</AccountFeedback>
        </div>
      )}
      {!confirmed && showConfirmForm && emailEnabled && (
        <form onSubmit={handleCode(onConfirmCode)}>
          <div className="grid gap-4 p-5 sm:px-6">
            <Alert variant="info" role="status">
              <AlertDescription>
                <p>
                  Код отправлен на{' '}
                  <strong className="font-semibold">{targetEmail}</strong>.
                  Введите его для подтверждения.
                </p>
              </AlertDescription>
            </Alert>
            <SettingsField
              label="Код из письма"
              error={codeErrors.code?.message}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              className="tracking-widest"
              {...regCode('code', { required: 'Введите код' })}
            />
            <AccountFeedback>{getErrorMessage(confirmError)}</AccountFeedback>
          </div>
          <CardFooter className="flex-col items-stretch gap-2 sm:flex-row sm:justify-between border-t border-border bg-muted/60 py-3">
            <Button
              type="button"
              disabled={isPending || resendCooldown > 0}
              onClick={onResend}
              variant="outline"
              className="h-11 max-sm:w-full"
            >
              {isPending ? 'Отправляем…' : 'Отправить повторно'}
              {resendCooldown > 0 && (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {resendCooldown}с
                </span>
              )}
            </Button>
            <Button
              type="submit"
              disabled={confirming}
              className="h-11 max-sm:w-full"
            >
              {confirming ? 'Проверяем…' : 'Подтвердить'}
            </Button>
          </CardFooter>
        </form>
      )}
      {!confirmed && showConfirmForm && !emailEnabled && (
        <form onSubmit={handlePassword(onConfirmPassword)}>
          <div className="grid gap-4 p-5 sm:px-6">
            <Alert variant="info" role="status">
              <AlertDescription>
                <p>
                  Введите пароль для подтверждения смены email на{' '}
                  <strong className="font-semibold">{targetEmail}</strong>.
                </p>
              </AlertDescription>
            </Alert>
            <SettingsField
              label="Пароль"
              error={passwordErrors.password?.message}
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              autoFocus

              {...regPassword('password', { required: 'Введите пароль' })}
            />
            <AccountFeedback>{getErrorMessage(confirmError)}</AccountFeedback>
          </div>
          <CardFooter className="justify-end border-t border-border bg-muted/60 py-3">
            <Button
              type="submit"
              disabled={confirming}
              className="h-11 max-sm:w-full"
            >
              {confirming ? 'Проверяем…' : 'Подтвердить'}
            </Button>
          </CardFooter>
        </form>
      )}
      {!confirmed && !showConfirmForm && (
        <form onSubmit={handleSubmit(onSubmit)}>
          <div className="grid gap-4 p-5 sm:px-6">
            <SettingsField
              label="Новый email"
              error={errors.email?.message}
              type="email"
              autoComplete="email"
              placeholder="новый@example.com"

              {...register('email', { required: 'Введите email' })}
            />
            <AccountFeedback>{getErrorMessage(error)}</AccountFeedback>
          </div>
          <CardFooter className="justify-end border-t border-border bg-muted/60 py-3">
            <Button
              type="submit"
              disabled={isPending}
              className="h-11 max-sm:w-full"
            >
              {isPending ? 'Сохраняем…' : 'Сменить email'}
            </Button>
          </CardFooter>
        </form>
      )}
    </Card>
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
    <Card
      role="region"
      aria-labelledby="settings-password"
      className="overflow-hidden"
    >
      <CardHeader className="flex items-start gap-3 border-b border-border">
        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
          <LockKeyhole className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="settings-password" className="font-semibold">
            Пароль
          </h3>

          <p className="mt-1 text-sm text-muted-foreground">
            Используйте надёжный пароль длиной от 8 символов
          </p>
        </div>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="grid gap-4 p-5 sm:px-6">
          <SettingsField
            label="Текущий пароль"
            error={errors.currentPassword?.message}
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"

            {...register('currentPassword', {
              required: 'Введите текущий пароль',
            })}
          />

          <SettingsField
            label="Новый пароль"
            error={errors.newPassword?.message}
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"

            {...register('newPassword', {
              required: 'Введите новый пароль',
              minLength: { value: 8, message: 'Минимум 8 символов' },
            })}
          />

          <SettingsField
            label="Повторите новый пароль"
            error={errors.confirmPassword?.message}
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"

            {...register('confirmPassword', {
              required: 'Повторите пароль',
              validate: (v) =>
                v === getPwValues('newPassword') || 'Пароли не совпадают',
            })}
          />
          <AccountFeedback>{getErrorMessage(error)}</AccountFeedback>
          <AccountFeedback kind="success">
            {isSuccess ? 'Пароль изменён.' : undefined}
          </AccountFeedback>
        </div>
        <CardFooter className="justify-end border-t border-border bg-muted/60 py-3">
          <Button
            type="submit"
            disabled={isPending}
            className="h-11 max-sm:w-full"
          >
            {isPending ? 'Сохраняем…' : 'Изменить пароль'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

export function SettingsPage() {
  const { data, isLoading, isError } = useGetMe();
  const user = data?.user;

  return (
    <AccountLayout page="settings">
      <AccountLoadState
        loading={isLoading}
        error={
          isError
            ? 'Не удалось загрузить данные. Обновите страницу.'
            : undefined
        }
      />
      {user && (
        <>
          <section
            aria-labelledby="personal-data"
            className="grid min-w-0 gap-3"
          >
            <h2
              id="personal-data"
              className="text-lg font-semibold tracking-tight"
            >
              Личные данные
            </h2>
            <UpdateNameForm currentName={user.name} />
            <UpdateEmailForm
              currentEmail={user.email}
              pendingEmail={user.pendingEmail}
            />
          </section>
          <section
            aria-labelledby="security"
            className="mt-1 grid min-w-0 gap-3"
          >
            <h2
              id="security"
              className="flex items-center gap-2 text-lg font-semibold tracking-tight"
            >
              <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
              Безопасность
            </h2>
            <UpdatePasswordForm />
          </section>
        </>
      )}
    </AccountLayout>
  );
}
