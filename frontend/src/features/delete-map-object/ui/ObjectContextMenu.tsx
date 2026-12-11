import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/shared/ui/button';

type ObjectContextMenuProps = {
  x: number;
  y: number;
  canDelete: boolean;
  onDelete: () => void;
  onClose: () => void;
  restoreFocus: () => void;
};

export function ObjectContextMenu({
  x,
  y,
  canDelete,
  onDelete,
  onClose,
  restoreFocus,
}: ObjectContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const blockedMessageId = useId();

  useLayoutEffect(() => {
    const menu = menuRef.current;

    if (!menu) {
      return;
    }

    const margin = 8;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - width - margin))}px`;
    menu.style.top = `${Math.max(margin, Math.min(y, window.innerHeight - height - margin))}px`;
    actionRef.current?.focus({ preventScroll: true });
  }, [x, y, canDelete]);

  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !menuRef.current?.contains(event.target)
      ) {
        onClose();
      }
    }

    document.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('resize', onClose);

    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Действия с объектом"
      className="fixed z-20 min-w-32 max-w-52 cursor-auto rounded-control border border-border bg-card p-1 text-sm text-foreground shadow-sm"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          restoreFocus();
          onClose();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          onClose();
        }
      }}
    >
      <Button
        ref={actionRef}
        variant="danger"
        role="menuitem"
        aria-disabled={!canDelete}
        aria-describedby={canDelete ? undefined : blockedMessageId}
        className="w-full justify-start px-2 aria-disabled:cursor-default aria-disabled:text-muted-foreground aria-disabled:hover:bg-transparent"
        onClick={() => {
          if (canDelete) {
            onDelete();
            restoreFocus();
          }
        }}
      >
        <Trash2 aria-hidden="true" /> Удалить
      </Button>
      {!canDelete && (
        <p
          id={blockedMessageId}
          className="px-2 pb-1 text-xs text-muted-foreground"
        >
          Сначала удалите привязанных роботов.
        </p>
      )}
    </div>
  );
}
