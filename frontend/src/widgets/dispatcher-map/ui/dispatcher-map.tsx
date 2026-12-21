'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Scan, Minus, Plus } from 'lucide-react';
import {
  GridCanvas,
  cellKey,
  type GridSize,
  type HitTest,
  type SceneObject,
} from '@/entities/warehouse-editor';
import { Button } from '@/shared/ui/button';
import {
  baseScale,
  fitScale,
  maxScale,
  zoom,
  type View,
} from '../model/viewport';

// Move the scene opposite to the direction the viewer looks.
const panOffsets = new Map([
  ['ArrowLeft', { x: 48, y: 0 }],
  ['ArrowRight', { x: -48, y: 0 }],
  ['ArrowUp', { x: 0, y: 48 }],
  ['ArrowDown', { x: 0, y: -48 }],
]);

export function DispatcherMap({
  columns,
  rows,
  objects,
  robots,
}: GridSize & { objects: SceneObject[]; robots: SceneObject[] }) {
  const surface = useRef<HTMLDivElement>(null);
  const hitTestRef = useRef<HitTest>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [fit, setFit] = useState(1);
  const [manual, setManual] = useState<View | null>(null);
  const view = manual ?? { scale: fit, x: 0, y: 0 };
  const scene = useMemo(
    () => new Map([...objects, ...robots].map((item) => [cellKey(item), item])),
    [objects, robots],
  );

  useEffect(() => {
    const node = surface.current;

    if (!node) {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (node.clientWidth && node.clientHeight) {
        const next = fitScale(
          { columns, rows },
          node.clientWidth,
          node.clientHeight,
        );
        setFit(next);
        setManual((previous) =>
          previous && previous.scale > next ? previous : null,
        );
      }
    });
    observer.observe(node);

    return () => observer.disconnect();
  }, [columns, rows]);

  useEffect(() => {
    const node = surface.current;

    if (!node) {
      return;
    }
    function wheel(event: WheelEvent) {
      if (!node || event.ctrlKey || !event.deltaY) {
        return;
      }
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const anchor = {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      };
      setManual((previous) =>
        zoom(
          previous ?? { scale: fit, x: 0, y: 0 },
          event.deltaY < 0 ? 1.2 : 1 / 1.2,
          fit,
          anchor,
        ),
      );
    }
    node.addEventListener('wheel', wheel, { passive: false });

    return () => node.removeEventListener('wheel', wheel);
  }, [fit]);

  return (
    <section
      aria-label="Карта склада"
      className="relative flex h-full min-h-0 flex-col items-center overflow-hidden bg-background"
    >
      <div
        ref={surface}
        role="group"
        aria-label="Перемещение карты стрелками"
        tabIndex={0}
        className="relative w-full min-h-0 flex-1 touch-none cursor-grab overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
        onKeyDown={(event) => {
          const offset = panOffsets.get(event.key);

          if (!offset || event.altKey || event.ctrlKey || event.metaKey) {
            return;
          }
          event.preventDefault();
          setManual({ ...view, x: view.x + offset.x, y: view.y + offset.y });
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            id: event.pointerId,
            x: event.clientX - view.x,
            y: event.clientY - view.y,
          };
        }}
        onPointerMove={(event) => {
          const start = drag.current;

          if (start?.id === event.pointerId) {
            setManual({
              scale: view.scale,
              x: event.clientX - start.x,
              y: event.clientY - start.y,
            });
          }
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <GridCanvas
          columns={columns}
          rows={rows}
          objects={scene}
          transform={{ ...view, scale: view.scale * baseScale }}
          preview={null}
          hitTestRef={hitTestRef}
        />
      </div>
      <div className="flex h-10 w-40 shrink-0 items-center justify-between rounded-control border border-border bg-card px-1.5 max-lg:my-2 lg:absolute lg:bottom-6 [&_button]:size-7 [&_button]:text-foreground">
        <Button
          size="icon"
          variant="ghost"
          aria-label="Уменьшить"
          disabled={view.scale <= fit}
          onClick={() => setManual(zoom(view, 1 / 1.25, fit))}
        >
          <Minus />
        </Button>
        <output className="w-11 text-center text-xs tabular-nums">
          {Math.round(view.scale * 100)}%
        </output>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Увеличить"
          disabled={view.scale >= maxScale}
          onClick={() => setManual(zoom(view, 1.25, fit))}
        >
          <Plus />
        </Button>
        <span className="mx-1 h-4 border-l border-border" />
        <Button
          size="icon"
          variant="ghost"
          aria-label="Вписать карту"
          title="Вписать карту"
          onClick={() => setManual(null)}
        >
          <Scan />
        </Button>
      </div>
    </section>
  );
}
