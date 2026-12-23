'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useResendVerification, useVerifyEmail } from '../api';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { getErrorMessage } from '../model';
import {
  AuthField,
  AuthFormError,
  authLink,
  AuthSuccessIcon,
  PasswordInput,
} from './auth-controls';

type FormValues = {
  code: string;
  password: string;
  confirmPassword: string;
};

const resendCooldownSeconds = 60;

export function VerifyEmailForm({
  email,
  name,
  initialResendCooldown = resendCooldownSeconds,
}: {
  email: string;
  name: string;
  initialResendCooldown?: number;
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
    error: resendError,
  } = useResendVerification();

  const [cooldown, setCooldown] = useState(initialResendCooldown);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }

    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);

    return () => clearTimeout(id);
  }, [cooldown]);

  const handleResend = () => {
    resend({ email });
    setCooldown(resendCooldownSeconds);
  };

  const errorMessage = getErrorMessage(error);
  const resendErrorMessage = getErrorMessage(resendError);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <AuthSuccessIcon />
        <h1 className="text-2xl leading-8 font-semibold">Почта подтверждена</h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Пароль установлен. Теперь можно войти.
        </p>
        <Button
          onClick={() =>
            router.push(`/auth/login?email=${encodeURIComponent(email)}`)
          }
          className="w-full"
        >
          Войти
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((data) =>
        verify({ email, code: data.code, password: data.password }),
      )}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl leading-8 font-semibold">
          Подтверждение почты
        </h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Мы отправили 6-значный код на{' '}
          <strong className="break-words">{email}</strong>
        </p>
      </div>

      <AuthFormError>{errorMessage}</AuthFormError>

      <AuthField
        id="verification-code"
        label="Код из письма"
        error={errors.code?.message}
        aside={
          resent && cooldown > 0 ? (
            <span className="text-xs text-success">Письмо отправлено.</span>
          ) : undefined
        }
      >
        <Input
          id="verification-code"
          type="text"
          inputMode="numeric"
          placeholder="000000"
          autoComplete="one-time-code"
          autoFocus
          aria-invalid={Boolean(errors.code)}
          aria-describedby={errors.code ? 'verification-code-error' : undefined}
          {...register('code', {
            required: 'Введите код',
            pattern: { value: /^\d{6}$/, message: 'Введите шестизначный код' },
          })}
        />
      </AuthField>

      <AuthField
        id="verifyemail-password"
        label="Пароль"
        error={errors.password?.message}
      >
        <PasswordInput
          id="verifyemail-password"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={
            errors.password ? 'verifyemail-password-error' : undefined
          }
          {...register('password', {
            required: 'Введите пароль',
            minLength: { value: 8, message: 'Пароль от 8 до 128 символов' },
            maxLength: { value: 128, message: 'Пароль от 8 до 128 символов' },
          })}
        />
      </AuthField>

      <AuthField
        id="verifyemail-confirmPassword"
        label="Повторите пароль"
        error={errors.confirmPassword?.message}
      >
        <PasswordInput
          id="verifyemail-confirmPassword"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          aria-invalid={Boolean(errors.confirmPassword)}
          aria-describedby={
            errors.confirmPassword
              ? 'verifyemail-confirmPassword-error'
              : undefined
          }
          {...register('confirmPassword', {
            required: 'Повторите пароль',
            validate: (v) =>
              v === getValues('password') || 'Пароли не совпадают',
          })}
        />
      </AuthField>

      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? 'Проверяем…' : 'Подтвердить'}
      </Button>

      <div className="flex flex-wrap justify-center gap-x-1 text-sm text-muted-foreground">
        <span>Не пришёл код?</span>
        <Button
          variant="link"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className="h-auto p-0"
        >
          {cooldown > 0
            ? `Повторная отправка через ${cooldown} с.`
            : 'Отправить ещё раз'}
        </Button>
      </div>

      <AuthFormError>{resendErrorMessage}</AuthFormError>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        <Link
          href={`/auth/register?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`}
          className={authLink}
        >
          Указать другую почту
        </Link>
      </p>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        Уже есть аккаунт?{' '}
        <Link
          href={`/auth/login?email=${encodeURIComponent(email)}`}
          className={authLink}
        >
          Войти
        </Link>
      </p>
    </form>
  );
}
