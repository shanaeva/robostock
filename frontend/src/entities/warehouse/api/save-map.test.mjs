import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { saveWarehouseMap } from './save-map';
import { invalidateCsrf } from '@/shared/api/csrf';

vi.hoisted(() =>
  vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.example.test'),
);
const origin = 'https://api.example.test';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const changes = [{ type: 'delete', objectType: 'obstacle', objectId: id }];
afterEach(() => {
  vi.unstubAllGlobals();
  invalidateCsrf(origin);
});
afterAll(() => vi.unstubAllEnvs());

function transport(response) {
  const fetch = vi.fn(async (url) => {
    if (String(url).endsWith('/auth/csrf')) {
      return Response.json({ csrfToken: 'token' });
    }

    if (response instanceof Error) {
      throw response;
    }

    return response;
  });
  vi.stubGlobal('fetch', fetch);

  return fetch;
}

describe('save map transport', () => {
  it('sends a PATCH array with credentials and CSRF, accepting an empty 204', async () => {
    const fetch = transport(new Response(null, { status: 204 }));
    await expect(saveWarehouseMap(id, changes)).resolves.toBeUndefined();
    const [url, options] = fetch.mock.calls[1];
    expect(url).toBe(`${origin}/warehouses/${id}/objects`);
    expect(options.method).toBe('PATCH');
    expect(options.credentials).toBe('include');
    expect(options.headers.get('X-CSRF-Token')).toBe('token');
    expect(JSON.parse(options.body)).toEqual({ changes });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([422, 500])(
    'propagates HTTP %s without retrying the mutation',
    async (status) => {
      const fetch = transport(
        Response.json({ message: 'Rejected' }, { status }),
      );
      await expect(saveWarehouseMap(id, changes)).rejects.toMatchObject({
        status,
      });
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it('does not retry a network failure with an unknown server outcome', async () => {
    const error = new TypeError('Connection lost');
    const fetch = transport(error);
    await expect(saveWarehouseMap(id, changes)).rejects.toBe(error);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
