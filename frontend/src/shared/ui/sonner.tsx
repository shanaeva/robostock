'use client';

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

function Toaster(props: ToasterProps) {
  return (
    <Sonner
      className="toaster group"
      containerAriaLabel="Уведомления"
      toastOptions={{
        closeButtonAriaLabel: 'Закрыть уведомление',
        classNames: {
          closeButton:
            'top-4! right-4! left-auto! size-4 transform-none! border-0! bg-transparent! text-foreground',
        },
      }}
      icons={{
        success: <CircleCheckIcon className="size-5 text-success-icon" />,
        info: <InfoIcon className="size-5" />,
        warning: <TriangleAlertIcon className="size-5" />,
        error: <OctagonXIcon className="size-5 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--card)',
          '--normal-text': 'var(--foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius-control)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export { Toaster };
