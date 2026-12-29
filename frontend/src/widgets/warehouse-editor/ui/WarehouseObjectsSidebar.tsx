import { WarehouseObjectsPalette } from '@/features/place-map-object';
import { RotationHint } from '@/features/rotate-map-object';
import { Move, RotateCw } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import type { ComponentProps } from 'react';
import type { EditorTool } from '../model/types';

type PaletteDragHandlers = ComponentProps<typeof WarehouseObjectsPalette>;

const TOOLS = [
  {
    id: 'move',
    label: 'Перемещение',
    icon: Move,
  },
  {
    id: 'rotate',
    label: 'Разворот',
    icon: RotateCw,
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
      className="shrink-0 rounded-control border border-border bg-card p-3 lg:w-64 lg:overflow-y-auto lg:px-5 lg:py-4"
    >
      <h2 className="mb-2 text-sm font-medium">Инструменты</h2>
      <div
        role="group"
        aria-label="Инструменты редактора"
        className="mb-2 flex gap-2"
      >
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            size="icon"
            variant="outline"
            aria-label={label}
            aria-pressed={tool === id}
            title={label}
            onClick={() => selectTool(id)}
            className="max-lg:size-11 aria-pressed:border-primary aria-pressed:bg-muted aria-pressed:text-primary"
          >
            <Icon aria-hidden="true" />
          </Button>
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
