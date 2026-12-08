'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useResendVerification, useVerifyEmail } from '../api';
import { getErrorMessage } from '../model';
import {
  authButton,
  authInput,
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
        <button
          type="button"
          onClick={() =>
            router.push(`/auth/login?email=${encodeURIComponent(email)}`)
          }
          className={authButton}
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

      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      <div className="flex flex-col gap-2 text-sm leading-none font-medium">
        <div className="flex items-center justify-between">
          <label htmlFor="verification-code">Код из письма</label>
          {resent && cooldown > 0 && (
            <span className="text-xs text-success">Письмо отправлено.</span>
          )}
        </div>
        <input
          type="text"
          id="verification-code"
          inputMode="numeric"
          placeholder="000000"
          autoComplete="one-time-code"
          autoFocus
          className={authInput}
          aria-invalid={Boolean(errors.code)}
          aria-describedby={errors.code ? 'code-error' : undefined}
          {...register('code', {
            required: 'Введите код',
            pattern: { value: /^\d{6}$/, message: 'Введите шестизначный код' },
          })}
        />
        {errors.code && (
          <span
            id="code-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.code.message}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 text-sm leading-none font-medium">
        <label htmlFor="verifyemail-password">Пароль</label>
        <PasswordInput
          id="verifyemail-password"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? 'password-error' : undefined}
          {...register('password', {
            required: 'Введите пароль',
            minLength: { value: 8, message: 'Пароль от 8 до 128 символов' },
            maxLength: { value: 128, message: 'Пароль от 8 до 128 символов' },
          })}
        />
        {errors.password && (
          <span
            id="password-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.password.message}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 text-sm leading-none font-medium">
        <label htmlFor="verifyemail-confirmPassword">Повторите пароль</label>
        <PasswordInput
          id="verifyemail-confirmPassword"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          aria-invalid={Boolean(errors.confirmPassword)}
          aria-describedby={
            errors.confirmPassword ? 'confirmPassword-error' : undefined
          }
          {...register('confirmPassword', {
            required: 'Повторите пароль',
            validate: (v) =>
              v === getValues('password') || 'Пароли не совпадают',
          })}
        />
        {errors.confirmPassword && (
          <span
            id="confirmPassword-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.confirmPassword.message}
          </span>
        )}
      </div>

      <button type="submit" disabled={isPending} className={authButton}>
        {isPending ? 'Проверяем…' : 'Подтвердить'}
      </button>

      <div className="flex flex-wrap justify-center gap-x-1 text-sm text-muted-foreground">
        <span>Не пришёл код?</span>
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className="text-primary underline disabled:text-neutral-500 disabled:no-underline"
        >
          {cooldown > 0
            ? `Повторная отправка через ${cooldown} с.`
            : 'Отправить ещё раз'}
        </button>
      </div>

      {resendErrorMessage && (
        <p role="alert" className="text-center text-sm text-destructive">
          {resendErrorMessage}
        </p>
      )}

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
