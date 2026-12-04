# Backend (`backend/`)

Дополняет корневой [`AGENTS.md`](../AGENTS.md). Общие правила (Git, форматирование,
ESLint, язык текстов) здесь не повторяются. Подробности: [`README.md`](README.md).

## Стек (фактически в `package.json`)

NestJS 12 (Express), TypeScript 6 (ESM, `module: NodeNext`), Prisma 7
(`@prisma/adapter-pg`) + PostgreSQL 17, Zod 4, `@nestjs/swagger`, `@nestjs/config`,
`jose` (JWT), `nodemailer` (SMTP, локально Mailpit), `helmet`, Vitest 5 + Supertest.

**Ещё нет, не используй как существующие:** Socket.IO/WebSocket, движок симуляции,
Redis, BullMQ, `class-validator`/`class-transformer`, Passport, Prometheus и прочее
из раздела «Планируемые технологии» в `README.md`. Пакет называется
`@starter/backend` (след шаблона).

## Команды

Из корня репозитория (как в CI):

```bash
pnpm --filter backend lint            # eslint --max-warnings=0
pnpm --filter backend typecheck
pnpm --filter backend build
pnpm --filter backend test            # unit
pnpm --filter backend test:e2e        # нужен PostgreSQL и backend/.env.test
pnpm --filter backend db:migrate      # prisma migrate dev (создать миграцию)
pnpm --filter backend db:deploy       # применить миграции
```

`lint`, `test`, `build` сами запускают `prisma generate`. Клиент генерируется в
`src/generated/prisma` (в `.gitignore`) — не правь и не коммить.

## Архитектура и структура

```text
src/
├── main.ts, configure-app.ts   # bootstrap; helmet, CORS (FRONTEND_ORIGIN), Swagger на /docs
├── app.module.ts               # глобально: ConfigModule, APP_FILTER, APP_PIPE
├── config/environment.ts       # Zod-схема переменных окружения
├── common/                     # HttpExceptionFilter, ApiError, пагинация, декораторы, cookies
├── prisma/                     # PrismaModule / PrismaService
└── modules/<name>/             # auth, users, mail, warehouses, warehouse-map
    ├── <name>.module.ts
    ├── <name>.controller.ts
    ├── <name>.service.ts
    ├── <name>.schemas.ts       # Zod-схемы входа/выхода
    └── *.spec.ts               # unit-тесты рядом с кодом
```

- Одна доменная область — один модуль в `modules/`, подключается в `AppModule`.
  Общие вещи без домена — в `common/`.
- Контроллер тонкий: разбор входа через схему, вызов сервиса, Swagger-декораторы.
  Логика и обращения к Prisma — в сервисе. Отдельный `*.repository.ts` есть только
  в `auth`; в остальных модулях сервис работает с `PrismaService` напрямую —
  не вводи репозиторий без причины.
- DI: зависимости внедряй явно через `@Inject(Class)` в конструкторе (так
  сделано во всех существующих классах).
- Импорты внутри `src` — относительные с расширением `.js` (ESM), типы —
  `import type`. Без алиасов путей.
- Файл `main.ts` не импортируется в тестах; приложение собирай через
  `AppModule` + `configureApp(app)`.

## API

- Глобального префикса нет. Роуты — по `@Controller('warehouses')` и т. п.
  Контракт API: [`docs/API.md`](../docs/API.md) (покрывает только `/health` и
  `/auth/*`) и Swagger `/docs`, `/docs-json`.
- Новый эндпоинт: Zod-схема → контроллер → сервис → `operationId` и ответы в
  Swagger (`@ApiOperation({ operationId })`, `@ApiOkResponse({ standardSchema })`,
  `@ApiBadRequestResponse({ standardSchema: apiErrorSchema })` и т. д.) →
  тесты → `docs/API.md`, если контракт публичный для фронтенда.
- Защита: `@UseGuards(AuthGuard)` на контроллере; для изменяющих запросов
  (POST/PATCH/DELETE) — `SecurityGuard` (проверка CSRF: cookie `csrf_token` +
  заголовок `X-CSRF-Token`, плюс rate limit) и `@ApiHeader('X-CSRF-Token')`.
  См. `ProtectWarehouseWrite` в `warehouses.controller.ts`. Владельца берёт
  `@CurrentOwnerId()`; **все запросы к данным склада фильтруй по `ownerId`**.
- Сессии: JWT в HttpOnly cookies, refresh-токены хранятся хешем (`digest`).
  Не меняй `auth.*` без необходимости и без тестов; секреты не логируй.
- Коды ответов: `201` для создания, `204` для PATCH/DELETE без тела
  (`@HttpCode(204)`), `409` при конфликте уникальности, `404` для чужого или
  несуществующего ресурса.

## Валидация

- Zod 4 + `StandardSchemaValidationPipe` (глобально в `AppModule`). Схему передавай
  в декоратор: `@Body({ schema })`, `@Query({ schema })`, `@Param('id', { schema })`.
  `class-validator` и DTO-классы не используй.
- Входные объекты — `z.strictObject` (лишние поля → 400). Query-числа —
  `z.coerce`. Идентификаторы — `z.uuid()`. Схемы получают `.meta({ id, examples })`
  для Swagger; переиспользуй поля через `schema.shape.field`.
- Типы входа — `z.infer<typeof schema>`, экспортируются из `*.schemas.ts`.
- Переменные окружения — только через `environmentSchema` (`config/environment.ts`);
  новая переменная = поле схемы + `backend/.env.example` (+ `README`, если обязательна).
  Читай через `ConfigService<Environment, true>`, не через `process.env`.
- Бизнес-инварианты, которые схема не выразит (занятость клетки карты, границы
  склада), проверяет сервис/валидатор (`warehouse-map.validator.ts`).

## Ошибки

- Бросай стандартные `HttpException` Nest (`NotFoundException`,
  `ConflictException`, …) с русским сообщением; глобальный `HttpExceptionFilter`
  приводит всё к `{ statusCode, message, code? }` (`ApiError`).
- 5xx наружу отдают только `Internal server error`/`Service unavailable`, без
  деталей и SQL — не обходи фильтр и не возвращай тексты ошибок БД.
- `code` — только из белого списка `API_ERROR_CODES` в `common/api-error.schema.ts`
  (`CSRF_REJECTED`, `RATE_LIMITED`, `INVALID_CREDENTIALS`, `INVALID_CODE`,
  `INVALID_INPUT`). Фронтенд ветвится по ним: новый код — это изменение контракта,
  обнови схему, `docs/API.md` и фронтенд.
- Ошибки Prisma (уникальность `P2002` и др.) переводи в HTTP-исключения в сервисе,
  как `rethrowWriteError` в `WarehousesService`.
- Логи — `Logger` Nest, без `console.log`, без паролей, кодов, токенов, email-кодов.

## База данных

- Схема — `prisma/schema.prisma`; конфигурация — `prisma.config.ts`; сид —
  `prisma/seed.ts` (`db:seed`, `db:seed:reset-admin-password`).
- Соглашения схемы: таблицы через `@@map("snake_case_plural")`, `id` — `uuid`
  (`@db.Uuid`), время — `@db.Timestamptz(3)`, `onDelete: Cascade` для дочерних
  сущностей, уникальные индексы для инвариантов (`@@unique([ownerId, name])`).
- Изменение схемы: правь `schema.prisma` → `pnpm --filter backend db:migrate`
  (создаёт каталог в `prisma/migrations/`, формат `YYYYMMDDHHMMSS_name`) → закоммить
  миграцию вместе со схемой. Применённые миграции не редактируй. После `git pull`
  с новыми миграциями — `db:deploy`.
- Выбирай поля через `select` (не отдавай `passwordHash` и прочее лишнее);
  списки сортируй детерминированно (`orderBy` + `id` как tie-breaker), пагинация —
  `page`/`limit`, ответ `{ list, total, page, limit }`.
- Составные записи — `$transaction`. Занятость клеток карты склада гарантирует
  сервис под блокировкой строки `Warehouse` (комментарий в `schema.prisma`) —
  сохраняй этот порядок при правках `warehouse-map`.

## Тестирование

- Vitest. Unit: `src/**/*.spec.ts` рядом с кодом, окружение `node`, Prisma
  заменяется моком (`createPrismaMock()` с `vi.fn()` — образец
  `warehouses.service.spec.ts`), без реальной БД. Zod-схемы тестируются отдельно
  (`*.schemas.spec.ts`).
- E2E: `test/*.e2e-spec.ts`, поднимают `AppModule` + `configureApp`, ходят через
  Supertest в **отдельную временную БД** (создаётся и удаляется
  `test/global-setup.ts`, нужен `TEST_DATABASE_ADMIN_URL` в `backend/.env.test` на
  локальный PostgreSQL). Файлы выполняются последовательно.
- Для e2e CI задаёт `AUTH_RATE_LIMIT_ENABLED=false`, `AUTH_EMAIL_ENABLED=false`;
  локально — через `backend/.env.test`.
- Новый эндпоинт/сервис — unit-тест сервиса и схем + e2e на успех, 400, 401/403,
  404/409 и изоляцию по владельцу. Баг-фикс — сначала тест, воспроизводящий баг.
- Покрытие: `pnpm --filter backend test:coverage` (порога нет).

## Строгость TypeScript

`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
`verbatimModuleSyntax`, ESLint `strictTypeChecked` с `--max-warnings=0`.
Обрабатывай `undefined` при индексации, не подавляй правила комментариями.

## Неясно / нет информации

- Версионирования API, глобального префикса, rate limit вне `SecurityGuard`,
  ролевой модели за пределами `USER`/`ADMIN` в коде нет — не придумывай.
- `docs/API.md` не описывает `/warehouses` и карту склада; источник правды для
  них — схемы и контроллеры. При изменении этих эндпоинтов предложи пользователю
  дописать `docs/API.md`.
