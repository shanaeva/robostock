import { Crown, Eye } from 'lucide-react';
import { warehouseRoleLabels, type Warehouse } from '@/entities/warehouse';
import { cn } from '@/shared/lib/utils';

export function WarehouseRoleBadge({
  role,
}: {
  role: Warehouse['currentUserRole'];
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium',
        role === 'Owner'
          ? 'border-primary/25 bg-primary/5 text-primary'
          : 'border-border bg-muted text-muted-foreground',
      )}
    >
      {role === 'Owner' && <Crown className="size-3" aria-hidden="true" />}
      {role === 'Observer' && <Eye className="size-3" aria-hidden="true" />}
      {role ? warehouseRoleLabels[role] : 'Роль не указана'}
    </span>
  );
}
