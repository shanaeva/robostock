import {
  createSceneElement,
  type ElementKind,
  type SceneObject,
} from '@/entities/warehouse-editor';

export function createPaletteObject(kind: ElementKind): SceneObject {
  return {
    ...createSceneElement(kind, { column: 0, row: 0 }),
    id: crypto.randomUUID(),
    ...(kind === 'robot' && { name: 'Робот' }),
    ...(kind === 'charger' && { name: 'Станция' }),
  };
}
