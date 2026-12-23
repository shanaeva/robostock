'use client';

import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { useForgotPassword } from '../api';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { getErrorMessage } from '../model';
import {
  AuthField,
  AuthFormError,
  authLink,
  emailPattern,
} from './auth-controls';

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
        <Alert variant="success" role="status">
          <CircleCheck aria-hidden="true" />
          <AlertDescription>
            Если аккаунт с такой почтой существует, мы отправили на неё код.
          </AlertDescription>
        </Alert>
        <AuthField id="email-sent" label="Email">
          <Input
            id="email-sent"
            type="email"
            value={variables.email}
            readOnly
          />
        </AuthField>
        <Button asChild className="w-full">
          <Link
            href={`/auth/reset-password?email=${encodeURIComponent(variables.email)}`}
          >
            Ввести код
          </Link>
        </Button>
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

      <AuthFormError>{errorMessage}</AuthFormError>

      <AuthField id="email" label="Email" error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          autoFocus
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email', {
            required: 'Введите email',
            pattern: emailPattern,
          })}
        />
      </AuthField>

      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? 'Отправляем…' : 'Отправить код'}
      </Button>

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
