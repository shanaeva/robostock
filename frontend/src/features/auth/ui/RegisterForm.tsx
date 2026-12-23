'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { getErrorMessage, useRegister } from '../model';
import {
  AuthField,
  AuthFormError,
  authLink,
  emailPattern,
} from './auth-controls';

type FormValues = {
  name: string;
  email: string;
};

export function RegisterForm({
  defaultEmail,
  defaultName,
}: {
  defaultEmail?: string;
  defaultName?: string;
}) {
  const {
    register,
    handleSubmit,
    getValues,
    reset,
    control,
    formState: { errors },
  } = useForm<FormValues>();
  const email = useWatch({ control, name: 'email', defaultValue: '' });

  useEffect(() => {
    if (defaultEmail || defaultName) {
      reset({
        name: defaultName ?? '',
        email: defaultEmail ?? '',
      });
    }
  }, [defaultEmail, defaultName, reset]);

  const { mutate: registerUser, isPending, error, isSuccess } = useRegister();

  const errorMessage = getErrorMessage(error);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl leading-8 font-semibold">Проверьте почту</h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Мы отправили код подтверждения на{' '}
          <strong className="text-foreground">{getValues('email')}</strong>.
          Проверьте входящие и введите код на следующей странице.
        </p>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit((data) => registerUser(data))}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl leading-8 font-semibold">Регистрация</h1>
        <p className="text-sm leading-none font-medium text-muted-foreground">
          Создайте аккаунт, чтобы управлять складами
        </p>
      </div>

      <AuthFormError>{errorMessage}</AuthFormError>

      <AuthField id="name" label="Имя" error={errors.name?.message}>
        <Input
          id="name"
          type="text"
          autoComplete="name"
          placeholder="Иван Иванов"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? 'name-error' : undefined}
          {...register('name', {
            required: 'Введите имя',
            minLength: { value: 2, message: 'Имя от 2 до 80 символов' },
            maxLength: { value: 80, message: 'Имя от 2 до 80 символов' },
          })}
        />
      </AuthField>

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

      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? 'Создаём аккаунт…' : 'Зарегистрироваться'}
      </Button>

      <p className="text-center text-sm leading-none font-medium text-muted-foreground">
        Уже есть аккаунт?{' '}
        <Link
          href={
            email
              ? `/auth/login?email=${encodeURIComponent(email)}`
              : '/auth/login'
          }
          className={authLink}
        >
          Войти
        </Link>
      </p>
    </form>
  );
}
