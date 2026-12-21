import type { RefObject } from 'react';

export type GridCell = { column: number; row: number };
export type GridSide = 'north' | 'east' | 'south' | 'west';
export type RobotState = 'idle' | 'charging' | 'carrying';
export type RobotProps = GridCell & {
  state: RobotState;
  contactSide?: GridSide;
};
export type ChargingStationProps = GridCell & {
  contactSides?: readonly GridSide[];
  facing?: GridSide;
};
export type RollerPlatformProps = GridCell & { kind: 'receiving' | 'shipping' };
export type GridSize = { columns: number; rows: number };
export type ElementKind =
  'rack' | 'robot' | 'charger' | 'receiving' | 'shipping';
export type FloorElement = GridCell & {
  kind: Exclude<ElementKind, 'robot' | 'charger'>;
  quarterTurns?: number;
};
export type ObjectIdentity = { id: string; name?: string };
export type SceneElementProps =
  | (RobotProps & { kind: 'robot' })
  | (ChargingStationProps & { kind: 'charger' })
  | FloorElement;
export type SceneObject = SceneElementProps & ObjectIdentity;
export type PlacementDrag = {
  element: SceneObject;
  originKey: string | null;
};
export type ScenePreview = {
  elements: SceneElementProps[];
  hiddenKeys: string[];
  blocked: boolean;
  stationPreviews?: ReadonlyMap<string, SceneElementProps>;
};
export type HitTest = (clientX: number, clientY: number) => GridCell | null;
export type SceneProps = GridSize & {
  transform?: { scale: number; x: number; y: number };
  hitTestRef: RefObject<HitTest | null>;
  objects: ReadonlyMap<string, SceneObject>;
  preview: ScenePreview | null;
};
