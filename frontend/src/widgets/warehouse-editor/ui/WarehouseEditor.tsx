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
    <div className="flex min-h-0 flex-1">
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
        role="region"
        aria-label={`Холст редактора склада, ${columns} × ${rows}`}
        className="relative min-w-0 flex-1 touch-none overflow-hidden bg-white"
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
        />
        {contextMenu && (
          <ObjectContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            canDelete={canDelete}
            onDelete={handlers.deleteObject}
            onClose={handlers.closeContextMenu}
          />
        )}
      </div>
    </div>
  );
}
