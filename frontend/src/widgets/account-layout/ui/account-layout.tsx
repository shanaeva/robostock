import {
  Box,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Settings,
  UserRound,
  Warehouse,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Spinner } from '@/shared/ui/spinner';
import { cn } from '@/shared/lib/utils';

const sections = {
  profile: {
    title: 'Профиль',
    description: 'Личные данные и статус аккаунта',
    icon: UserRound,
  },
  settings: {
    title: 'Настройки',
    description: 'Личные данные и безопасность аккаунта',
    icon: Settings,
  },
} as const;

export function AccountLayout({
  page,
  children,
}: {
  page: keyof typeof sections;
  children: ReactNode;
}) {
  const { title, description, icon: Icon } = sections[page];

  return (
    <div lang="ru" className="min-h-dvh flex-1 bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
          <Link
            href="/warehouses"
            className="flex items-center gap-2.5 rounded-control font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <span className="grid size-9 place-items-center rounded-control bg-primary text-primary-foreground">
              <Box className="size-5" aria-hidden="true" />
            </span>
            RoboStock
          </Link>
          <Button asChild variant="ghost" className="h-11">
            <Link href="/warehouses">
              <Warehouse aria-hidden="true" />
              Склады
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-7 pb-12 sm:px-8 sm:pt-10">
        <div className="mb-6 flex items-center gap-3.5 sm:mb-8">
          <span className="grid size-12 shrink-0 place-items-center rounded-surface bg-primary/10 text-primary">
            <Icon className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
          <Card className="p-1.5">
            <nav
              aria-label="Разделы аккаунта"
              className="grid grid-cols-2 gap-1 md:grid-cols-1"
            >
              {Object.entries(sections).map(([key, item]) => {
                const NavIcon = item.icon;
                const active = page === key;

                return (
                  <Button
                    key={key}
                    asChild
                    variant="ghost"
                    className={cn(
                      'h-11 min-w-0 justify-start px-3',
                      active &&
                        'bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary',
                    )}
                  >
                    <Link
                      href={`/${key}`}
                      aria-current={active ? 'page' : undefined}
                    >
                      <NavIcon aria-hidden="true" />
                      {item.title}
                      {active && (
                        <ChevronRight
                          className="ml-auto hidden md:block"
                          aria-hidden="true"
                        />
                      )}
                    </Link>
                  </Button>
                );
              })}
            </nav>
          </Card>
          <div className="grid min-w-0 gap-5">{children}</div>
        </div>
      </main>
    </div>
  );
}

export function AccountFeedback({
  children,
  kind = 'error',
}: {
  children?: ReactNode;
  kind?: 'error' | 'success';
}) {
  if (!children) {
    return null;
  }

  const Icon = kind === 'error' ? CircleAlert : CircleCheck;

  return (
    <Alert
      variant={kind === 'error' ? 'destructive' : 'success'}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <Icon aria-hidden="true" />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export function AccountLoadState({
  loading,
  error,
}: {
  loading: boolean;
  error?: string;
}) {
  if (!loading && !error) {
    return null;
  }

  return (
    <Card className="grid min-h-36 place-items-center p-5">
      {loading ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Spinner className="text-primary" />
          Загрузка…
        </p>
      ) : (
        <AccountFeedback>{error}</AccountFeedback>
      )}
    </Card>
  );
}
