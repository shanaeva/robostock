import {
  getWarehouseErrorMessage,
  useWarehouseDetails,
} from '@/entities/warehouse';
import { dispatcherWarehouse } from '../model/dispatcher-warehouse';
import { DispatcherContent } from './dispatcher-content';
import { DispatcherSkeleton } from './dispatcher-skeleton';
import { Message } from './message';

export function Warehouse({ id }: { id: string }) {
  const query = useWarehouseDetails(id, dispatcherWarehouse);

  if (query.isPending) {
    return <DispatcherSkeleton />;
  }

  if (query.isError) {
    return (
      <Message
        text={getWarehouseErrorMessage(query.error)}
        retry={() => void query.refetch()}
      />
    );
  }

  return <DispatcherContent warehouse={query.data} />;
}
