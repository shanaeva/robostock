import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiError } from '@/shared/api';
import { getWarehouseDetails } from './details';

vi.mock('@/shared/api', async (original) => ({
  ...(await original()),
  apiFetch: vi.fn(),
}));
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const warehouse = {
  id,
  name: 'Склад',
  width: 20,
  height: 10,
  obstacles: [],
  platforms: [],
  stations: [],
  robots: [],
};
afterEach(() => vi.clearAllMocks());

describe('warehouse details transport', () => {
  it('loads a validated map through the shared authorized client', async () => {
    apiFetch.mockResolvedValue(warehouse);
    const signal = new AbortController().signal;
    expect(await getWarehouseDetails(id, signal)).toEqual(warehouse);
    expect(apiFetch).toHaveBeenCalledWith(`/warehouses/${id}`, {
      signal,
      cache: 'no-store',
    });
  });
  it.each([401, 403, 404, 500])(
    'preserves status %s without exposing raw server details',
    async (status) => {
      apiFetch.mockRejectedValue(new ApiError(status, 'internal details'));
      await expect(getWarehouseDetails(id)).rejects.toMatchObject({ status });
      await expect(getWarehouseDetails(id)).rejects.not.toThrow(
        'internal details',
      );
    },
  );
  it.each([
    { ...warehouse, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
    { ...warehouse, robots: undefined },
    { ...warehouse, width: 0 },
    { ...warehouse, obstacles: [{ id, x: 1, y: 1 }] },
  ])('rejects an invalid or mismatched response (%#)', async (body) => {
    apiFetch.mockResolvedValue(body);
    await expect(getWarehouseDetails(id)).rejects.toThrow(
      'некорректные данные',
    );
  });
  it('does not request an invalid ID', async () => {
    await expect(getWarehouseDetails('../other')).rejects.toThrow();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
