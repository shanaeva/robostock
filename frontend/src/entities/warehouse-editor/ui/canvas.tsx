'use client';

import dynamic from 'next/dynamic';

// Keep Pixi out of server rendering and imports of the pure layout model.
export const GridCanvas = dynamic(
  () => import('./GridCanvas').then((module) => module.GridCanvas),
  { ssr: false },
);

export const ObjectPreviews = dynamic(
  () => import('./ObjectPreviews').then((module) => module.ObjectPreviews),
  { ssr: false },
);
