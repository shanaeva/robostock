import type { PointerEvent } from 'react';
import { ObjectPreviews, type ElementKind } from '@/entities/warehouse-editor';
import {
  PALETTE_ELEMENTS,
  PALETTE_ROW_HEIGHT,
  PREVIEW_WIDTH,
} from '../model/palette';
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
      <h2 className="mb-3 text-sm font-semibold">Элементы сцены</h2>
      <div className="relative">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0"
        >
          <ObjectPreviews
            elements={PALETTE_ELEMENTS}
            width={PREVIEW_WIDTH}
            rowHeight={PALETTE_ROW_HEIGHT}
          />
        </div>
        <ul>
          {PALETTE_ELEMENTS.map(({ id, label }) => (
            <li
              key={id}
              onPointerDown={(event) => start(event, id)}
              onPointerMove={move}
              onPointerUp={drop}
              onPointerCancel={cancel}
              onLostPointerCapture={cancel}
              className="flex touch-none select-none cursor-grab items-center border-b border-zinc-200 text-xs hover:bg-zinc-100 active:cursor-grabbing sm:text-sm"
              style={{
                height: PALETTE_ROW_HEIGHT,
                paddingLeft: PREVIEW_WIDTH + 8,
              }}
            >
              {label}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
