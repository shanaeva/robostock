// PATCH /warehouses/:id/objects. Keep this wire contract independent of Pixi
// and editor state; compatibility is checked against backend schemas in tests.
export type MapObjectType =
  'obstacle' | 'station' | 'robot' | 'receiving' | 'shipping';
export type MapDirection = 'north' | 'east' | 'south' | 'west';
type ObjectReference = { objectId: string; objectType: MapObjectType };
type Position = { x: number; y: number };

export type MapObjectCreate = { type: 'create'; objectId: string } & Position &
  (
    | {
        objectType: 'obstacle' | 'receiving' | 'shipping';
        quarterTurns: number;
      }
    | { objectType: 'station'; name: string; direction: MapDirection }
    | { objectType: 'robot'; name: string }
  );
export type MapObjectMove = ObjectReference & Position;
export type MapObjectRotation = { type: 'rotate'; objectId: string } & (
  | { objectType: 'station'; direction: MapDirection }
  | { objectType: 'obstacle' | 'receiving' | 'shipping'; quarterTurns: number }
);
export type WarehouseMapChange =
  | MapObjectCreate
  | ({ type: 'delete' } & ObjectReference)
  | ({ type: 'move' } & MapObjectMove)
  | { type: 'moveGroup'; moves: MapObjectMove[] }
  | MapObjectRotation;
