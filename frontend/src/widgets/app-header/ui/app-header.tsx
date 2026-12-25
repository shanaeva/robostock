'use client';
import { Box, User } from 'lucide-react';
import Link from 'next/link';
import { useGetMe } from '@/entities/user';
import { Button } from '@/shared/ui/button';
export function AppHeader({ demoOwner = false }: { demoOwner?: boolean }) {
  const { data: meData } = useGetMe();

  return (
    <header className="h-14 shrink-0 border-b border-border bg-card">
      <div className="mx-auto flex h-full items-center gap-2 px-4 sm:px-6">
        <Link
          href="/warehouses"
          className="flex items-center gap-2 rounded-control text-primary transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex size-8 items-center justify-center rounded-field bg-primary text-primary-foreground">
            <Box className="size-5" aria-hidden="true" />
          </span>
          <span className="text-xl font-semibold sm:text-2xl">RoboStock</span>
        </Link>
        <Link
          href="/warehouses"
          className="hidden h-6 items-center border-l border-border pl-4 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:inline-flex"
        >
          Управление складами
        </Link>
        <div className="ml-auto flex items-center gap-3">
          {demoOwner && (
            <span
              tabIndex={0}
              aria-describedby="warehouse-test-mode-note"
              className="group relative rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Тестовый режим
              <span
                id="warehouse-test-mode-note"
                role="tooltip"
                className="pointer-events-none absolute right-0 top-full z-20 mt-2 hidden w-52 rounded-md bg-inverse px-3 py-2 text-left text-xs font-normal leading-5 text-inverse-foreground shadow-lg group-hover:block group-focus:block"
              >
                Реальные права пока не подключены
              </span>
            </span>
          )}
          {meData?.user && (
            <Button variant="outline" size="sm" asChild>
              <Link
                href="/profile"
                aria-label={`Профиль — ${meData.user.name}`}
              >
                <User aria-hidden="true" />
                <span className="hidden max-w-32 truncate sm:inline">
                  {meData.user.name}
                </span>
              </Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
