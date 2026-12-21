import { AppHeader } from '@/widgets/app-header';
import { warehouseMocksEnabled } from '@/entities/warehouse';
import {
  WarehouseManagement,
  isWarehouseDemoOwner,
} from '@/widgets/warehouse-management';

export function WarehousesPage() {
  return (
    <WarehouseManagement
      header={
        <AppHeader
          demoOwner={!warehouseMocksEnabled && isWarehouseDemoOwner('http')}
        />
      }
    />
  );
}
