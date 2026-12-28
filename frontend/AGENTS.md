<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Frontend (`frontend/`)

Дополняет корневой [`AGENTS.md`](../AGENTS.md). Общие правила (Git, форматирование,
ESLint, язык текстов) здесь не повторяются. Подробности: [`README.md`](README.md).

## Стек (фактически в `package.json`)

Next.js 16 (App Router, Turbopack), React 19, TypeScript, TanStack Query 5,
React Hook Form + `@hookform/resolvers` + Zod 4, Tailwind CSS 4 (`@tailwindcss/turbopack`),
shadcn/ui (`components.json`, Radix через пакет `radix-ui`), `class-variance-authority`, `clsx`,
`tailwind-merge`, `lucide-react`, MSW 2, Vitest 5, Steiger.

**Не установлены, не используй как существующие:** Zustand (клиентского стора
нет), Axios, Redux, Cypress.
Playwright установлен для браузерных тестов Storybook.
Нужен новый инструмент — сначала согласуй с пользователем.

## Команды

Из корня репозитория (как в CI):

```bash
pnpm --filter frontend dev
pnpm --filter frontend lint
pnpm --filter frontend fsd:check
pnpm --filter frontend exec tsc --noEmit
pnpm --filter frontend test
pnpm --filter frontend build        # остановите dev-сервер перед сборкой
pnpm format:check
```

Для локальной проверки типов README рекомендует сначала `next typegen`.

## Feature-Sliced Design

Слои (сверху вниз): `app` → `_pages` → `widgets` → `features` → `entities` → `shared`.
Каталог `src/_pages` (а не `pages`) — чтобы не конфликтовать с Pages Router.

- Импорт только вниз по слоям. Срез не импортирует другой срез того же слоя.
- Между срезами — только через публичный API (`index.ts` среза), например
  `@/entities/warehouse`; в глубину (`@/entities/warehouse/api/...`) не лезь.
  Внутри среза — относительные импорты.
- Сегменты: `ui` (компоненты), `model` (схемы, хуки, правила), `api` (запросы).
  Создавай только нужные; пустые папки и `_app` не заводи.
- `src/app` — только маршруты, layout, метаданные, разбор `params`/`searchParams`,
  провайдеры (`app/providers.tsx`). Маршрут реэкспортирует экран:
  `export { ProfilePage as default } from '@/_pages/profile';`. Логику и UI сюда не клади.
  Исключение, которое уже есть: `app/warehouses/warehouses-route.tsx` и
  `app/mocks/browser.ts` (запуск MSW на границе маршрута).
- В `shared` — код без предметной логики: `shared/api` (HTTP-транспорт),
  `shared/lib` (`cn`), `shared/ui` (примитивы).
- Алиас `@/` → `src/`. `src/proxy.ts` — аналог middleware в Next 16: редирект на
  `/auth/login?from=…` без cookie `refresh_token`; новые публичные пути добавляй в
  `PUBLIC_PATHS`.
- После изменений структуры запускай `pnpm --filter frontend fsd:check` (он же в
  pre-commit). `src/app/**` Steiger не проверяет — тонкость маршрутов смотри сам.
  `fsd/insignificant-slice` выключен временно; не опирайся на это как на норму.

## React и Next.js

- Серверные компоненты по умолчанию; `'use client'` — только там, где нужны хуки,
  состояние или обработчики (все формы и хуки TanStack Query — клиентские).
- Перед использованием API Next.js (`proxy`, `searchParams`, кэширование,
  метаданные) сверься с `node_modules/next/dist/docs/` — версия новая.
- `type`, а не `interface` (правило ESLint). Пропсы — inline-тип или `type`.
- Именование файлов: в новых срезах kebab-case (`warehouse-list.tsx`); срез
  `features/auth` исторически использует PascalCase для форм (`LoginForm.tsx`) —
  в существующем срезе следуй его стилю.
- В формах авторизации значения читаются через `useWatch`, не `watch`.

## Данные и состояние

- Серверное состояние — только TanStack Query. `QueryClient` создаётся один раз на
  сессию в `app/providers.tsx`. Не копируй серверные данные в локальный state.
- Запросы (`useQuery`) — в `entities/<name>/api/queries.ts`; мутации и действия
  пользователя — в `features/<name>/model/*.ts` (`useMutation`). Ключи экспортируй
  константой (`warehousesQueryKey`), включай параметры запроса в ключ.
- При смене пользователя (login) кэш очищается `queryClient.clear()`; ключ профиля — `['me']`.
  Соблюдай это при новой работе с сессией.
- HTTP:
  - `apiFetch` из `@/shared/api` — JSON-запросы авторизации/профиля, бросает `ApiError`
    (`status`, `message`, `code`).
  - `createHttpClient` — для сущностей со своим контрактом и ошибками (склады:
    `entities/warehouse/api/http-api.ts`, `errors.ts`).
  - Оба идут через `authorizedFetch`: CSRF-заголовок, повтор при `CSRF_REJECTED`,
    refresh при 401. Не вызывай `fetch` к API напрямую и не обходи CSRF.
  - Cookies HttpOnly; токены не храни в `localStorage`.
- Ответы API валидируй Zod-схемами на границе (`entities/*/model/schemas.ts`,
  `api-contract.ts`). Контракт бэкенда — Zod-схемы в `backend/src/modules/*/*.schemas.ts`.
- Локальное UI-состояние — `useState`/React Hook Form. Глобального клиентского
  стора нет; не добавляй Zustand без согласования с пользователем.
- Склады: режим данных задаёт `NEXT_PUBLIC_WAREHOUSE_DATA_SOURCE` (`mock` по
  умолчанию, `http`). Mock — MSW только в development; в production `mock`
  даёт ошибку конфигурации. Детали — `src/_pages/warehouses/README.md`.
  Не меняй `public/mockServiceWorker.js` вручную.

## Стили и UI

- Tailwind CSS 4: утилитарные классы, глобальные стили и токены — в
  `app/styles/globals.css`. Классы собирай через `cn()` из `@/shared/lib`.
- Примитивы в `shared/ui` — shadcn/ui (стиль `new-york`, база Radix, `components.json`).
  Новые добавляй через CLI: `pnpm dlx shadcn@latest add <component>`; сначала
  `--dry-run` и `--diff`. Уже установленные компоненты не перезаписывай через
  `--overwrite`: в них правки под токены проекта (`rounded-control`, `bg-card`,
  `border-primary-border`, вариант `danger`) — переноси изменения upstream вручную.
  После `add` проверь импорт `cn` (должен быть `@/shared/lib/utils`) и замени
  дефолтные цвета и радиусы на токены из `globals.css`. Импортируй примитивы из их
  модулей, например `@/shared/ui/button`. Макеты Penpot строятся на тех же
  компонентах shadcn — сверяй состав и варианты с ними.
- Иконки — `lucide-react`. Экраны аутентификации используют семантические токены
  из `app/styles/globals.css`, например `bg-background`, `bg-card`, `bg-primary`
  и `text-destructive`.
- Доступность: у полей `label`, у кнопок-иконок `aria-label`, диалоги на Radix.
- Для нового UI и редизайна экранов в Claude Code используй скилл `frontend-design`
  (плагин `frontend-design@claude-plugins-official`, указан в `.claude/settings.json`;
  Claude Code предложит установить его после того, как ты доверишь проекту папку).
  В других агентах (Codex и т. п.) плагин недоступен — опирайся на правила этого
  раздела. Скилл не заменяет правила из этого раздела: токены из `globals.css`,
  примитивы из `shared/ui`, `cn()`.

## Формы и валидация

- React Hook Form; схема Zod — рядом с формой (`features/*/model/schemas.ts`) или в
  сущности, если переиспользуется (`warehouseCreateSchema`). Типы значений —
  `z.infer<typeof schema>`.
- `zodResolver` из `@hookform/resolvers/zod` используют формы `features/manage-warehouse`
  — это образец для новых форм. В `features/auth` правила полей задаются через
  `register` React Hook Form, клиентские ошибки отображаются рядом с полями
  через `formState.errors`. Бэкенд проверяет входные данные независимо.
- Сообщения валидации — на русском («Введите email»). Правила (длина имени 1–100,
  размеры 1–500) бери из констант `entities/warehouse/model/constants.ts`, а не
  дублируй числа.
- Ошибки API превращай в текст через `getErrorMessage` (`features/auth`) и
  `getWarehouseErrorMessage` (`entities/warehouse`); ветвись по `code`
  (`INVALID_CREDENTIALS`, `RATE_LIMITED`, `INVALID_CODE`, `INVALID_INPUT`), не по тексту.
- Редиректы по `from` пропускай через `getSafeRedirectPath` (защита от open redirect).

## Тестирование

- Vitest, окружение по умолчанию `node`; файлы `src/**/*.test.{ts,mjs}` рядом с кодом;
  алиас `@/` настроен в `vitest.config.mjs`. Запуск: `pnpm --filter frontend test`.
- Существующие тесты — логика и API-слой (`safe-redirect`, `client`, `http-api`,
  MSW-интеграция, хуки). Для HTTP используй MSW (`server.use(...)` для ошибок и
  пустых ответов, сброс обработчиков после каждого теста).
- Тесты формы входа в `features/auth/ui/login-form.test.ts` используют
  `@testing-library/react` и включают jsdom для этого файла через
  `@vitest-environment jsdom`. Для новых unit-тестов компонентов включай jsdom
  на уровне файла.
- Storybook проверяет компоненты и страницы, в том числе авторизацию, профиль и настройки.
  Общие помощники для сторис лежат в `.storybook/` и импортируются через `@stories/*`.
  Запуск — `pnpm --filter frontend test:storybook`, сборка — `pnpm --filter frontend build-storybook`.
- Новая логика (схемы, хуки, адаптеры, обработка ошибок) — с тестами. Чисто
  визуальные правки тестами не покрыты; проверь вручную в `pnpm --filter frontend dev`.

## Чего в проекте ещё нет (не придумывай)

i18n, тёмная тема переключателем (есть только `prefers-color-scheme` в
`globals.css`), глобальный error boundary / `error.tsx`, WebSocket-клиент.
