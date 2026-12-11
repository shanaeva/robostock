'use client';

import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { useForgotPassword } from '../api';
import { getErrorMessage } from '../model';
import { authButton, authInput, authLink, emailPattern } from './auth-controls';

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
    formState: { errors },
  } = useForm<FormValues>({ defaultValues: { email: defaultEmail ?? '' } });

  const {
    mutate: forgot,
    isPending,
    error,
    isSuccess,
    variables,
  } = useForgotPassword();

  const errorMessage = getErrorMessage(error);

  if (isSuccess && variables) {
    return (
      <div className="flex flex-col gap-4">
        <ForgotPasswordHeading />
        <div
          className="flex items-start gap-2 rounded-field border border-success-border bg-success-surface p-[11px] text-sm leading-none font-medium text-success"
          role="status"
        >
          <CircleCheck className="size-6 shrink-0" aria-hidden="true" />
          <p>
            Если аккаунт с такой почтой существует, мы отправили на неё код.
          </p>
        </div>
        <label className="flex flex-col gap-2 text-sm leading-none font-medium">
          Email
          <input
            type="email"
            value={variables.email}
            readOnly
            className={authInput}
          />
        </label>
        <Link
          href={`/auth/reset-password?email=${encodeURIComponent(variables.email)}`}
          className={authButton}
        >
          Ввести код
        </Link>
        <BackToLogin />
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit((data) => forgot(data))}
      className="flex flex-col gap-4"
    >
      <ForgotPasswordHeading />

      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      <label className="flex flex-col gap-2 text-sm leading-none font-medium">
        Email
        <input
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          autoFocus
          className={authInput}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email', {
            required: 'Введите email',
            pattern: emailPattern,
          })}
        />
        {errors.email && (
          <span
            id="email-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.email.message}
          </span>
        )}
      </label>

      <button type="submit" disabled={isPending} className={authButton}>
        {isPending ? 'Отправляем…' : 'Отправить код'}
      </button>

      <BackToLogin />
    </form>
  );
}

function ForgotPasswordHeading() {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl leading-8 font-semibold">
        Восстановление пароля
      </h1>
      <p className="text-sm leading-none font-medium text-muted-foreground">
        Укажите почту, мы отправим код для сброса пароля
      </p>
    </div>
  );
}

function BackToLogin() {
  return (
    <p className="text-center text-sm leading-none">
      <Link href="/auth/login" className={authLink}>
        Вернуться ко входу
      </Link>
    </p>
  );
}
