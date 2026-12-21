// @vitest-environment jsdom
import { createElement } from 'react';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterEach, beforeAll, afterAll, expect, it, vi } from 'vitest';
import { DispatcherPage } from './dispatcher-page';

vi.hoisted(() =>
  vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://dispatcher.test'),
);
vi.mock('@/widgets/app-header', () => ({ AppHeader: () => null }));
vi.mock('@/widgets/dispatcher-map', () => ({
  DispatcherMap: ({ robots }) => robots[0].name,
}));

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const url = 'http://dispatcher.test/warehouses/' + id;
const warehouse = {
  id,
  name: 'Склад',
  width: 10,
  height: 10,
  obstacles: [],
  platforms: [],
  stations: [],
  robots: [],
};
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

function mount(warehouseId) {
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(DispatcherPage, { warehouseId }),
    ),
  );
}

it.each([undefined, 'broken', [id, id]])(
  'rejects invalid selection %#',
  (warehouseId) => {
    mount(warehouseId);
    expect(screen.getByRole('alert').textContent).toContain('Выберите склад');
  },
);

it('offers a retry instead of a pending skeleton when offline', async () => {
  onlineManager.setOnline(false);
  server.use(http.get(url, () => HttpResponse.error()));
  mount(id);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Проверьте соединение',
  );
  expect(
    screen.getByRole('button', { name: 'Повторить загрузку' }),
  ).toBeTruthy();
});

it('retries a missing warehouse and offers the editor for an empty fleet', async () => {
  server.use(
    http.get(
      url,
      () => HttpResponse.json({ message: 'missing' }, { status: 404 }),
      { once: true },
    ),
    http.get(url, () => HttpResponse.json(warehouse)),
  );
  mount(id);
  expect(screen.getByRole('status').textContent).toContain('Загружаем');
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Склад не найден',
  );
  fireEvent.click(screen.getByText('Повторить загрузку'));
  expect(
    (await screen.findByText('Открыть редактор')).getAttribute('href'),
  ).toBe('/warehouse-editor?warehouseId=' + id);
});

it('renders an independent robot and switches monitoring sections', async () => {
  server.use(
    http.get(url, () =>
      HttpResponse.json({
        ...warehouse,
        robots: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            x: 3,
            y: 7,
            name: 'R-1',
          },
        ],
      }),
    ),
  );
  mount(id);
  await screen.findByText('R-1');
  const start = screen.getByRole('button', { name: 'Запустить' });
  expect(start.disabled).toBe(true);
  expect(start.title).toBe('Запуск симуляции пока недоступен');
  const events = screen.getByText('Журнал событий');
  const monitoring = screen.getByLabelText('Мониторинг');
  monitoring.scrollIntoView = vi.fn();
  fireEvent.click(events);
  expect(monitoring.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(events.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByText('История запусков'));
  expect(events.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByLabelText('Свернуть мониторинг'));
  expect(screen.queryByLabelText('Развернуть мониторинг')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Развернуть мониторинг'));
  expect(monitoring.scrollIntoView).toHaveBeenCalledTimes(3);
});
