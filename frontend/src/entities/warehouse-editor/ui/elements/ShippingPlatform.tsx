import type { GridCell } from '../../model/types';
import { RollerPlatform } from './RollerPlatform';

export function ShippingPlatform({ column, row }: GridCell) {
  return <RollerPlatform column={column} row={row} kind="shipping" />;
}
