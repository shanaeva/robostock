import { Crown, Eye } from 'lucide-react';
import { warehouseRoleLabels, type Warehouse } from '@/entities/warehouse';
import { Badge } from '@/shared/ui/badge';

export function WarehouseRoleBadge({
  role,
}: {
  role: Warehouse['currentUserRole'];
}) {
  return (
    <Badge variant={role === 'Owner' ? 'outline' : 'secondary'}>
      {role === 'Owner' && <Crown className="text-owner" aria-hidden="true" />}
      {role === 'Observer' && (
        <Eye className="text-muted-foreground" aria-hidden="true" />
      )}
      {role ? warehouseRoleLabels[role] : 'Роль не указана'}
    </Badge>
  );
}
