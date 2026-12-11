'use client';

import type { WarehouseMapChange } from '@/features/save-warehouse-map';
import type { WarehouseEditorProps } from '../model/types';
import {
  type WarehouseLayout,
  GridCanvas,
  resolveDimension,
} from '@/entities/warehouse-editor';

import { WarehouseObjectsSidebar } from './WarehouseObjectsSidebar';
import { useScenePlacement } from '../model/useScenePlacement';
import { ObjectContextMenu } from '@/features/delete-map-object';
import { Info } from 'lucide-react';
import { useRef } from 'react';

export function WarehouseEditor({
  columns: requestedColumns,
  rows: requestedRows,
  initialLayout,
  onCommit,
}: WarehouseEditorProps & {
  initialLayout: WarehouseLayout;
  onCommit: (commands: WarehouseMapChange[]) => void;
}) {
  const columns = resolveDimension(requestedColumns);
  const rows = resolveDimension(requestedRows);
  const canvasRef = useRef<HTMLDivElement>(null);
  const {
    handlers,
    objects,
    preview,
    hitTestRef,
    gridCursor,
    rotationBlocked,
    tool,
    contextMenu,
    canDelete,
  } = useScenePlacement({ columns, rows }, initialLayout, onCommit);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row lg:gap-6">
      <WarehouseObjectsSidebar
        start={handlers.startFromPalette}
        move={handlers.move}
        drop={handlers.drop}
        cancel={handlers.cancel}
        rotationBlocked={rotationBlocked}
        tool={tool}
        selectTool={handlers.selectTool}
      />
      <div
        ref={canvasRef}
        role="region"
        aria-label={`Холст редактора склада, ${columns} × ${rows}`}
        tabIndex={0}
        className="relative min-h-[max(18rem,50dvh)] min-w-0 flex-1 touch-none overflow-hidden rounded-field focus-visible:outline-2 focus-visible:outline-ring lg:min-h-0"
        style={{ cursor: gridCursor }}
        onPointerDown={handlers.startFromGrid}
        onPointerEnter={handlers.moveOverGrid}
        onPointerMove={handlers.moveOverGrid}
        onPointerLeave={handlers.leaveGrid}
        onPointerUp={handlers.drop}
        onPointerCancel={handlers.cancel}
        onLostPointerCapture={handlers.cancel}
        onContextMenu={handlers.openContextMenu}
      >
        <GridCanvas
          columns={columns}
          rows={rows}
          objects={objects}
          preview={preview}
          hitTestRef={hitTestRef}
          selectedCell={contextMenu ? objects.get(contextMenu.key) : undefined}
        />
        {objects.size === 0 && !preview && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
            <div className="flex w-full max-w-md gap-3 rounded-control border border-border bg-card px-4 py-3 text-sm">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-medium">Сцена пуста</p>
                <p className="mt-1 text-muted-foreground">
                  Перетащите элементы из панели на сцену.
                </p>
              </div>
            </div>
          </div>
        )}
        {contextMenu && (
          <ObjectContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            canDelete={canDelete}
            onDelete={handlers.deleteObject}
            onClose={handlers.closeContextMenu}
            restoreFocus={() =>
              canvasRef.current?.focus({ preventScroll: true })
            }
          />
        )}
      </div>
    </div>
  );
}
