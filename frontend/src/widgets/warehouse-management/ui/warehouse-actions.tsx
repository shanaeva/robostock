import type { MouseEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Pencil, Trash2, UserPlus } from 'lucide-react';
import type { Warehouse } from '@/entities/warehouse';
import type { WarehouseAction } from '@/features/manage-warehouse';
import { Button } from '@/shared/ui/button';

export type OpenAction = (
  action: WarehouseAction,
  event: MouseEvent<HTMLButtonElement>,
) => void;

export function WarehouseActions({
  warehouse,
  canOpenEditor,
  allowInvitations,
  demoOwner,
  onAction,
}: {
  warehouse: Warehouse;
  canOpenEditor: boolean;
  allowInvitations: boolean;
  demoOwner: boolean;
  onAction: OpenAction;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1 lg:flex-nowrap lg:justify-start">
      {canOpenEditor ? (
        <Button
          variant="outline"
          size="sm"
          className="border-primary text-primary"
          asChild
        >
          <Link
            href={`/warehouse-editor?warehouseId=${encodeURIComponent(warehouse.id)}`}
          >
            Открыть <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled
          aria-describedby="warehouse-screen-note"
          title="Открытие редактора доступно для складов с сервера"
        >
          Открыть <ArrowUpRight aria-hidden="true" />
        </Button>
      )}
      {canOpenEditor ? (
        <Button size="sm" asChild>
          <Link
            href={`/dispatcher?warehouseId=${encodeURIComponent(warehouse.id)}`}
          >
            Диспетчерская
          </Link>
        </Button>
      ) : (
        <Button size="sm" disabled aria-describedby="warehouse-screen-note">
          Диспетчерская
        </Button>
      )}
      {(warehouse.currentUserRole === 'Owner' || demoOwner) && (
        <>
          <Button
            variant="ghost"
            size="icon"
            className="text-info hover:text-info"
            aria-label={`Переименовать склад «${warehouse.name}»`}
            title="Переименовать"
            onClick={(event) => onAction({ type: 'rename', warehouse }, event)}
          >
            <Pencil aria-hidden="true" />
          </Button>
          {(allowInvitations || demoOwner) && (
            <span
              tabIndex={demoOwner ? 0 : undefined}
              aria-label={demoOwner ? 'Пригласить пользователя' : undefined}
              aria-describedby={
                demoOwner ? 'warehouse-invitations-note' : undefined
              }
              className="group relative inline-flex rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Button
                variant="ghost"
                size="icon"
                className="text-success hover:text-success"
                disabled={demoOwner}
                aria-describedby={
                  demoOwner ? 'warehouse-invitations-note' : undefined
                }
                aria-label={`Пригласить пользователя в склад «${warehouse.name}»`}
                title="Пригласить пользователя"
                onClick={(event) =>
                  !demoOwner && onAction({ type: 'invite', warehouse }, event)
                }
              >
                <UserPlus aria-hidden="true" />
              </Button>
              {demoOwner && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-inverse px-2 py-1 text-xs text-inverse-foreground shadow-lg group-hover:block group-focus:block"
                >
                  Скоро
                </span>
              )}
            </span>
          )}
          <Button
            variant="danger"
            size="icon"
            aria-label={`Удалить склад «${warehouse.name}»`}
            title="Удалить"
            onClick={(event) => onAction({ type: 'delete', warehouse }, event)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </>
      )}
    </div>
  );
}
