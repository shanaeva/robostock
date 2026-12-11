'use client';

import { Check, Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentProps } from 'react';

export const authInput =
  'h-9 w-full rounded-field border border-input bg-card px-[11px] text-sm font-normal placeholder:text-placeholder focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-invalid:border-destructive';
export const authButton =
  'flex min-h-8 w-full items-center justify-center rounded-control border border-primary-border bg-primary px-4 py-1 text-center text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50';
export const authLink =
  'font-medium text-primary underline underline-offset-2 hover:text-primary-hover';

export function PasswordInput(props: ComponentProps<'input'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <span className="relative block">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={authInput + ' pr-11'}
      />
      <button
        type="button"
        aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        onClick={() => setVisible((value) => !value)}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-field text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Icon className="size-5" aria-hidden="true" />
      </button>
    </span>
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
