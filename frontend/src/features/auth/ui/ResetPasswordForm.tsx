'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { useResetPassword } from '../api';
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
        <AuthSuccessIcon />
        <h1 className="text-2xl leading-8 font-semibold">Пароль изменён</h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Все сессии завершены. Войдите с новым паролем.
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
        reset({ email, code: data.code, newPassword: data.newPassword }),
      )}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl leading-8 font-semibold">Новый пароль</h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Введите код из письма и придумайте новый пароль.
        </p>
      </div>

      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      <label className="flex flex-col gap-2 text-sm leading-none font-medium">
        Код из письма
        <input
          type="text"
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
      </label>

      <div className="flex flex-col gap-2 text-sm leading-none font-medium">
        <label htmlFor="resetpassword-newPassword">Новый пароль</label>
        <PasswordInput
          id="resetpassword-newPassword"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          aria-invalid={Boolean(errors.newPassword)}
          aria-describedby={
            errors.newPassword ? 'newPassword-error' : undefined
          }
          {...register('newPassword', {
            required: 'Введите пароль',
            minLength: { value: 8, message: 'Пароль от 8 до 128 символов' },
            maxLength: { value: 128, message: 'Пароль от 8 до 128 символов' },
          })}
        />
        {errors.newPassword && (
          <span
            id="newPassword-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.newPassword.message}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 text-sm leading-none font-medium">
        <label htmlFor="resetpassword-confirmPassword">Повторите пароль</label>
        <PasswordInput
          id="resetpassword-confirmPassword"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          aria-invalid={Boolean(errors.confirmPassword)}
          aria-describedby={
            errors.confirmPassword ? 'confirmPassword-error' : undefined
          }
          {...register('confirmPassword', {
            required: 'Повторите пароль',
            validate: (v) =>
              v === getValues('newPassword') || 'Пароли не совпадают',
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
        {isPending ? 'Сохраняем…' : 'Сменить пароль'}
      </button>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        <Link
          href={`/auth/forgot-password?email=${encodeURIComponent(email)}`}
          className={authLink}
        >
          Запросить новый код
        </Link>
      </p>
      <p className="text-center text-sm leading-none">
        <Link
          href={`/auth/login?email=${encodeURIComponent(email)}`}
          className={authLink}
        >
          Вернуться ко входу
        </Link>
      </p>
    </form>
  );
}
