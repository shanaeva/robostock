'use client';

import { Trash2 } from 'lucide-react';
import {
  getWarehouseErrorMessage,
  type WarehouseDataSource,
} from '@/entities/warehouse';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import {
  useWarehouseCommand,
  type WarehouseAction,
} from '../model/use-warehouse-command';
import { WarehouseNameForm } from './warehouse-name-form';
import { WarehouseCreateForm } from './warehouse-create-form';
import { WarehouseInviteForm } from './warehouse-invite-form';

type Props = {
  action: WarehouseAction;
  api: WarehouseDataSource;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onRestoreFocus: () => void;
};

const titles = {
  create: 'Создать склад',
  rename: 'Переименовать склад',
  delete: 'Удалить склад?',
  invite: 'Пригласить пользователя',
};

export function WarehouseActionDialog({
  action,
  api,
  onClose,
  onSuccess,
  onRestoreFocus,
}: Props) {
  const mutation = useWarehouseCommand(api);

  async function removeWarehouse() {
    if (action.type !== 'delete' || mutation.isPending) {
      return;
    }
    try {
      await mutation.mutateAsync({ type: 'delete', id: action.warehouse.id });
      onSuccess('Склад удалён.');
      onClose();
    } catch {
      // The mutation error is rendered below. Keep the confirmation open.
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="grid-cols-[minmax(0,1fr)]"
        closeDisabled={mutation.isPending}
        onEscapeKeyDown={(event) => {
          if (mutation.isPending) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (mutation.isPending) {
            event.preventDefault();
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {action.type === 'delete' && (
              <Trash2
                className="size-5 shrink-0 text-destructive"
                aria-hidden="true"
              />
            )}
            {titles[action.type]}
          </DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            {action.type === 'create' &&
              'Укажите название и размеры нового склада.'}
            {action.type === 'rename' &&
              'Новое название будет отображаться в списке складов.'}
            {action.type === 'delete' && (
              <>
                Склад «{action.warehouse.name}» будет удалён из списка.{' '}
                <strong className="font-medium text-destructive">
                  Это действие нельзя отменить.
                </strong>
              </>
            )}
            {action.type === 'invite' && (
              <>
                Приглашение в склад «{action.warehouse.name}» с ролью
                наблюдателя.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {action.type === 'create' && (
          <WarehouseCreateForm
            onCancel={onClose}
            onSubmit={async (values) => {
              await mutation.mutateAsync({ type: 'create', ...values });
              onSuccess(
                api.mode === 'mock'
                  ? 'Склад создан. Вы — его владелец.'
                  : 'Склад создан.',
              );
              onClose();
            }}
          />
        )}

        {action.type === 'rename' && (
          <WarehouseNameForm
            initialName={action.warehouse.name}
            onCancel={onClose}
            onSubmit={async ({ name }) => {
              await mutation.mutateAsync({
                type: 'rename',
                id: action.warehouse.id,
                name,
              });
              onSuccess('Название склада обновлено.');
              onClose();
            }}
          />
        )}

        {action.type === 'invite' && (
          <WarehouseInviteForm
            onCancel={onClose}
            onSubmit={async ({ email }) => {
              await mutation.mutateAsync({
                type: 'invite',
                id: action.warehouse.id,
                email,
              });
              onSuccess(
                `Демо-приглашение для ${email} подготовлено. Письмо не отправлялось.`,
              );
              onClose();
            }}
          />
        )}

        {action.type === 'delete' && (
          <>
            {mutation.isError && (
              <p
                role="alert"
                className="rounded-field bg-destructive-muted px-3 py-2 text-sm text-destructive"
              >
                {getWarehouseErrorMessage(mutation.error)}
              </p>
            )}
            <DialogFooter>
              <Button
                autoFocus
                variant="outline"
                disabled={mutation.isPending}
                onClick={onClose}
              >
                Отмена
              </Button>
              <Button
                variant="destructive"
                disabled={mutation.isPending}
                onClick={removeWarehouse}
              >
                {mutation.isPending ? 'Удаляем…' : 'Удалить склад'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
