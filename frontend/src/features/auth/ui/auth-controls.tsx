'use client';

import { Check, Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { Button } from '@/shared/ui/button';
import { Field, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';

export const authLink =
  'font-medium text-primary underline underline-offset-2 hover:text-primary-hover';

export function PasswordInput(props: ComponentProps<'input'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <span className="relative block">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        className="pr-11"
      />
      <Button
        variant="ghost"
        size="icon"
        aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        onClick={() => setVisible((value) => !value)}
        className="absolute inset-y-0 right-0 text-muted-foreground"
      >
        <Icon aria-hidden="true" />
      </Button>
    </span>
  );
}

export function AuthField({
  id,
  label,
  error,
  aside,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Field>
      {aside ? (
        <div className="flex items-center justify-between">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {aside}
        </div>
      ) : (
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      )}
      {children}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

export function AuthFormError({ children }: { children?: string | null }) {
  if (!children) {
    return null;
  }

  return (
    <Alert variant="destructive">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export function AuthSuccessIcon() {
  return (
    <span className="grid size-12 place-items-center rounded-[22px] bg-success-surface text-success">
      <Check className="size-6" aria-hidden="true" />
    </span>
  );
}

export const emailPattern = {
  value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  message: 'Введите корректную почту',
};
