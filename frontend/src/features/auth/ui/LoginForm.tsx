'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Checkbox } from '@/shared/ui/checkbox';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

import { getErrorMessage, useLogin } from '../model';
import {
  AuthField,
  AuthFormError,
  authLink,
  emailPattern,
  PasswordInput,
} from './auth-controls';

type FormValues = {
  email: string;
  password: string;
  rememberMe: boolean;
};

export function LoginForm({
  defaultEmail,
  from,
}: {
  defaultEmail?: string;
  from?: string;
}) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: { rememberMe: false },
  });

  const email = useWatch({ control, name: 'email', defaultValue: '' });

  useEffect(() => {
    if (defaultEmail) {
      reset({ email: defaultEmail, rememberMe: false });
    }
  }, [defaultEmail, reset]);

  const { mutate: login, isPending, error } = useLogin(from);

  const errorMessage = getErrorMessage(error);

  return (
    <form
      noValidate
      onSubmit={handleSubmit((data) => login(data))}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl leading-8 font-semibold">Вход</h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Войдите в систему управления складами
        </p>
      </div>

      <AuthFormError>{errorMessage}</AuthFormError>

      <AuthField id="email" label="Email" error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email', {
            required: 'Введите email',
            pattern: emailPattern,
          })}
        />
      </AuthField>

      <AuthField
        id="login-password"
        label="Пароль"
        error={errors.password?.message}
      >
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          placeholder="••••••••"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={
            errors.password ? 'login-password-error' : undefined
          }
          {...register('password', { required: 'Введите пароль' })}
        />
      </AuthField>

      <Field orientation="horizontal">
        <Controller
          control={control}
          name="rememberMe"
          render={({ field }) => (
            <Checkbox
              id="remember-me"
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
              ref={field.ref}
            />
          )}
        />
        <FieldLabel htmlFor="remember-me" className="font-medium">
          Запомнить меня
        </FieldLabel>
      </Field>

      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? 'Входим…' : 'Войти'}
      </Button>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        <Link
          href={
            email
              ? `/auth/forgot-password?email=${encodeURIComponent(email)}`
              : '/auth/forgot-password'
          }
          className={authLink}
        >
          Забыли пароль?
        </Link>
      </p>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        Нет аккаунта?{' '}
        <Link
          href={
            email
              ? `/auth/register?email=${encodeURIComponent(email)}`
              : '/auth/register'
          }
          className={authLink}
        >
          Зарегистрироваться
        </Link>
      </p>
    </form>
  );
}
