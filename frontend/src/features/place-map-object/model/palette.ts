import type { ElementKind } from '@/entities/warehouse-editor';

type PaletteElement = { id: ElementKind; label: string };

export const PALETTE_ELEMENTS = [
  { id: 'rack', label: 'Стеллаж' },
  { id: 'robot', label: 'Робот' },
  { id: 'charger', label: 'Зарядная станция' },
  { id: 'receiving', label: 'Приёмка' },
  { id: 'shipping', label: 'Отгрузка' },
] as const satisfies readonly PaletteElement[];
