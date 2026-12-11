import type { PointerEvent } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Server,
  Zap,
} from 'lucide-react';
import type { ElementKind } from '@/entities/warehouse-editor';
import { PALETTE_ELEMENTS } from '../model/palette';

const ICONS = {
  rack: { icon: Server, color: 'text-amber-700' },
  robot: { icon: Bot, color: 'text-slate-900' },
  charger: { icon: Zap, color: 'text-success' },
  receiving: { icon: ArrowDownToLine, color: 'text-sky-700' },
  shipping: { icon: ArrowUpFromLine, color: 'text-violet-700' },
};
type PaletteDragHandlers = {
  start: (event: PointerEvent, kind: ElementKind) => void;
  move: (event: PointerEvent) => void;
  drop: (event: PointerEvent) => void;
  cancel: (event: PointerEvent) => void;
};
export function WarehouseObjectsPalette({
  start,
  move,
  drop,
  cancel,
}: PaletteDragHandlers) {
  return (
    <>
      <h2 className="mb-2 text-sm font-medium">Элементы сцены</h2>
      <p className="mb-2 text-sm text-muted-foreground">
        Перетащите элемент на сцену
      </p>
      <ul className="flex flex-wrap gap-1 lg:block">
        {PALETTE_ELEMENTS.map(({ id, label }) => {
          const { icon: Icon, color } = ICONS[id];

          return (
            <li
              key={id}
              onPointerDown={(event) => start(event, id)}
              onPointerMove={move}
              onPointerUp={drop}
              onPointerCancel={cancel}
              onLostPointerCapture={cancel}
              className="flex min-h-11 cursor-grab touch-none items-center gap-2 rounded-field bg-muted px-2 text-xs font-medium select-none hover:bg-border active:cursor-grabbing lg:min-h-9 lg:bg-transparent lg:text-sm"
            >
              <Icon size={16} className={color} aria-hidden="true" />
              {label}
            </li>
          );
        })}
      </ul>
    </>
  );
}
