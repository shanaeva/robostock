import { WarehouseObjectsPalette } from '@/features/place-map-object';
import { ROTATE_ICON_PATH, RotationHint } from '@/features/rotate-map-object';
import type { ComponentProps } from 'react';
import type { EditorTool } from '../model/types';
type PaletteDragHandlers = ComponentProps<typeof WarehouseObjectsPalette>;

const TOOLS = [
  {
    id: 'move',
    label: 'Перемещение',
    path: 'M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3',
  },
  {
    id: 'rotate',
    label: 'Разворот',
    path: ROTATE_ICON_PATH,
  },
] as const;

export function WarehouseObjectsSidebar({
  start,
  move,
  drop,
  cancel,
  rotationBlocked,
  tool,
  selectTool,
}: PaletteDragHandlers & {
  rotationBlocked: boolean;
  tool: EditorTool;
  selectTool: (tool: EditorTool) => void;
}) {
  return (
    <aside
      aria-label="Элементы сцены"
      className="w-36 shrink-0 overflow-y-auto border-r border-zinc-200 bg-zinc-50 px-2 py-4 text-zinc-900 sm:w-60 sm:px-4"
    >
      <div
        role="group"
        aria-label="Инструменты редактора"
        className="mb-4 flex gap-1"
      >
        {TOOLS.map(({ id, label, path }) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            aria-pressed={tool === id}
            title={label}
            onClick={() => selectTool(id)}
            className="grid size-10 place-items-center rounded-md border border-zinc-300 bg-white hover:bg-zinc-100 aria-pressed:border-sky-600 aria-pressed:bg-sky-100 aria-pressed:text-sky-900"
          >
            <svg
              aria-hidden="true"
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={path} />
            </svg>
          </button>
        ))}
      </div>
      <WarehouseObjectsPalette
        start={start}
        move={move}
        drop={drop}
        cancel={cancel}
      />
      {tool === 'rotate' && <RotationHint blocked={rotationBlocked} />}
    </aside>
  );
}
