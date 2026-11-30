import type { PointerEvent } from 'react';
import type {
  ElementKind,
  GridSize,
  PlacementDrag,
} from '@/entities/warehouse-editor';

export type EditorTool = 'move' | 'rotate';
export type PaletteElement = { id: ElementKind; label: string };
export type SceneDrop = PlacementDrag & { rotateOnRelease: boolean };
export type ActiveDrag = SceneDrop & {
  pointerId: number;
  source: Element;
};
export type PaletteDragHandlers = {
  start: (event: PointerEvent, kind: ElementKind) => void;
  move: (event: PointerEvent) => void;
  drop: (event: PointerEvent) => void;
  cancel: (event: PointerEvent) => void;
};
export type WarehouseEditorProps = Partial<GridSize>;
