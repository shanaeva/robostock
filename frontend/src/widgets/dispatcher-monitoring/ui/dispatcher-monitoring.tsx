'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronUp,
  History,
  List,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';

const tabs = [
  { key: 'alerts', label: 'Проблемы', icon: TriangleAlert },
  { key: 'events', label: 'Журнал событий', icon: List },
  { key: 'runs', label: 'История запусков', icon: History },
] as const;
type Tab = (typeof tabs)[number]['key'];

export function DispatcherMonitoring(panels: Partial<Record<Tab, ReactNode>>) {
  const [active, setActive] = useState<Tab>('alerts');
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronUp;
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open) {
      section.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [open, active]);

  return (
    <section ref={section} aria-label="Мониторинг" className="shrink-0 bg-card">
      <div className="flex h-10 items-center border-t border-border px-3 sm:px-6">
        <div className="flex h-full min-w-0 flex-1 items-center gap-8 overflow-x-auto">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-controls="monitoring-panel"
              aria-expanded={open && active === key}
              className={cn(
                'relative flex h-full shrink-0 items-center gap-1.5 border-b-2 border-transparent pr-2 text-sm text-neutral-600 hover:text-foreground sm:min-w-[9.375rem] sm:not-last:after:absolute sm:not-last:after:-right-4 sm:not-last:after:h-4 sm:not-last:after:border-r sm:not-last:after:border-border',
                open && active === key && 'border-foreground text-foreground',
              )}
              onClick={() => {
                setActive(key);
                setOpen(true);
              }}
            >
              <Icon
                className={cn('size-4', key === 'alerts' && 'text-amber-700')}
                aria-hidden="true"
              />
              {label}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-foreground"
          aria-label={open ? 'Свернуть мониторинг' : 'Развернуть мониторинг'}
          aria-expanded={open}
          aria-controls="monitoring-panel"
          onClick={() => setOpen(!open)}
        >
          <Chevron />
        </Button>
      </div>
      <div
        id="monitoring-panel"
        hidden={!open}
        className="h-[min(30dvh,13.5rem)] overflow-auto border-t border-border p-4"
      >
        {panels[active] ?? (
          <p className="text-sm text-muted-foreground">
            Данные пока недоступны
          </p>
        )}
      </div>
    </section>
  );
}
