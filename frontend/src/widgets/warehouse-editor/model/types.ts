import type { GridSize, PlacementDrag } from '@/entities/warehouse-editor';

export type EditorTool = 'move' | 'rotate';
export type SceneDrop = PlacementDrag & { rotateOnRelease: boolean };
export type ActiveDrag = SceneDrop & {
  pointerId: number;
  source: Element;
};
export type WarehouseEditorProps = Partial<GridSize>;
