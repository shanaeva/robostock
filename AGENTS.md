# AGENTS.md — RoboStock

Общие правила для AI-агентов (Codex, Claude Code и др.). Правила частей проекта:
[`frontend/AGENTS.md`](frontend/AGENTS.md), [`backend/AGENTS.md`](backend/AGENTS.md).
Они дополняют этот файл, а не повторяют его.

## Проект

RoboStock — платформа управления складом с симуляцией роботов. Сейчас реализованы:
авторизация (регистрация с кодом из письма, вход, refresh, сброс пароля), профиль
пользователя и настройки аккаунта, CRUD складов и редактор карты склада
(роботы, препятствия, станции).
Симуляция роботов, WebSocket, Redis, очереди и мониторинг из `backend/README.md`
(«Планируемые технологии») **ещё не внедрены**: не используй их как существующие.

## Структура

pnpm-монорепозиторий (`pnpm-workspace.yaml`):

| Путь           | Что                                              |
| -------------- | ------------------------------------------------ |
| `frontend/`    | Next.js (App Router), порт 3000                  |
| `backend/`     | NestJS + Prisma + PostgreSQL, порт 3001          |
| `docs/API.md`  | Контракт API (см. «Документация»)                |
| `compose.yaml` | PostgreSQL 17 и Mailpit для локальной разработки |
| `.github/`     | CI (`ci.yml`) и шаблон PR                        |
| `.husky/`      | Git-хуки: commitlint, lint-staged, `fsd:check`   |

Фронтенд общается с бэкендом по HTTP/JSON с cookies (`credentials: 'include'`) и
CSRF-токеном. Общего пакета с типами нет: контракты синхронизируются вручную.

## Стек

- Node.js 24 (`.nvmrc`), pnpm 12.18.0 — других менеджеров пакетов не используй.
- TypeScript везде. Zod 4 — и на фронтенде, и на бэкенде.
- Frontend: Next.js 16, React 19, TanStack Query, React Hook Form, Tailwind CSS 4,
  Vitest, MSW.
- Backend: NestJS 12, Prisma 7, PostgreSQL 17, Vitest + Supertest, Swagger.
- Качество: ESLint, Prettier, Steiger (FSD), commitlint, husky, lint-staged.

Версии — в `package.json` соответствующей части. Не добавляй зависимости без
необходимости задачи; если добавил — укажи это в описании PR.

## Команды

Всё запускается из корня репозитория.

```bash
pnpm install --frozen-lockfile
docker compose up -d --wait                 # PostgreSQL + Mailpit
pnpm --filter backend db:deploy             # применить миграции
pnpm start                                  # Docker + backend + frontend
pnpm format:check                           # Prettier по всему репозиторию
```

Проверки frontend и backend перечислены в их `AGENTS.md` и README. CI
(`.github/workflows/ci.yml`) запускает их при каждом PR в `main`.

## Соглашения по коду

- Форматирование задаёт Prettier (`.prettierrc.json`): точки с запятой, одинарные
  кавычки, trailing commas, 2 пробела; `.editorconfig`: LF, UTF-8. Не форматируй
  вручную — запускай `pnpm format`.
- ESLint (общие правила обеих частей): `curly` всегда, пустая строка перед `if` и
  `return` и после блока импортов, стрелочные функции без лишнего `{ return … }`
  (`arrow-body-style`), `===`, `const` вместо `let`, без `var`/`debugger`; `console.log`
  запрещён (допустимы `console.warn`/`console.error`).
- Строгий TypeScript. Не используй `any`, `@ts-ignore`, `eslint-disable` ради
  прохождения проверок; сначала исправь причину.
- Тексты для пользователя и сообщения API на русском (как в существующем коде).
  Идентификаторы, имена файлов, коммиты — на английском.
- Комментарии пиши только там, где причина решения неочевидна. Существующие
  комментарии, которые не относятся к задаче, не удаляй.
- Секреты, `.env`, `.env.local`, `.env.test` не читай в выводе, не коммить и не
  копируй в код/доки. Образцы — `.env.example`.
- Не правь сгенерированное: `backend/src/generated/**`,
  `frontend/public/mockServiceWorker.js`, `pnpm-lock.yaml` (только через pnpm).

## Git

Источник правил — [`CONTRIBUTING.md`](CONTRIBUTING.md); хуки проверяют их автоматически.

- Ветки от `main`: `feature/fe-ROBO-<ID>-<description>`, `feature/be-ROBO-<ID>-<description>`,
  `fix/fe-…`, `fix/be-…`.
- Коммиты (commitlint): `<type>(<scope>): [ROBO-<ID>] <description>`.
  - `type`: `feat`, `fix`, `refactor`, `style`, `test`, `docs`, `chore`.
  - `scope`: только `fe` или `be`. Для правок, затрагивающих обе части или корень,
    допустимого общего scope нет — разбей на коммиты по частям или выбери ближайший.
  - Пример: `feat(be): [ROBO-12] implement login endpoint`.
- PR только в `main`, заголовок `[FE] ROBO-12 Login page` / `[BE] ROBO-12 …`,
  тело по `.github/pull_request_template.md` (ссылка на YouTrack, описание,
  изменения, тестирование). Нужны 2 approve, merge — Squash and merge.
- Не пушь в `main`, не делай `--no-verify`, не переписывай историю опубликованных
  веток. Коммить и пушь только по явной просьбе пользователя.
- Номер задачи `ROBO-<ID>` неизвестен — спроси пользователя, не выдумывай.

## Правила работы

1. Сначала прочитай код и документацию области, потом меняй. Следуй соседним
   файлам, а не общим привычкам.
2. Делай минимально необходимое изменение; не рефакторь и не переименовывай
   посторонний код.
3. Изменил поведение — добавь или обнови тесты. Изменил контракт API — обнови
   `docs/API.md` и обе стороны (backend и frontend).
4. Перед завершением прогони проверки затронутой части (см. её `AGENTS.md`).
   Не заявляй «работает», если проверки не запускались; скажи, что не запущено.
5. Не вызывай деструктивные команды (`db reset`, `docker compose down -v`,
   `git reset --hard`, удаление миграций) без явного разрешения.
6. Миграции Prisma, уже применённые другими, не редактируй — добавляй новые.

## Макеты (Penpot)

Макеты лежат в файле Penpot «Main» (страницы Components, Auth, Warehouses,
Warehouse editor). Подключены библиотеки: shadcn/ui for Penpot, Lucide-icons,
tailwind-kit, Color palette kit. Работа с Penpot MCP — скилл `penpot-design`
Подключение Penpot MCP — по [инструкции Penpot](https://help.penpot.app/mcp/).
Токен Penpot личный: храни его только в локальной конфигурации, не коммить в
репозиторий.

- Сначала ищи готовый компонент в shadcn, затем в локальных (страница Components:
  `Field`, `Badge / with icon`, `Icon tile`, `Top navigation`). Кнопки, поля,
  диалоги, тосты, селекты и бейджи свободными досками не рисуй.
- Цвета и типографику бери из библиотек (tailwind-kit, Color palette kit), а не
  вводи hex вручную. Исключения согласуй с пользователем.
- Состояния (ошибка, загрузка, disabled) задавай вариантами компонента
  (`invalid`, `inline-start` + `Spinner`), а не перекраской.
- Если подходящего shadcn-компонента нет, сделай локальный на странице Components
  и добавь аннотацию «Код: …» с тем, что брать в коде.
- Имена слоёв осмысленные: без `Text`, `Rectangle`, `Board` по умолчанию.
- Перед массовой заменой сделай резервную копию файла.
- Ограничения API плагина: в экземпляр компонента нельзя добавить слой (можно
  скрыть, заменить через `swapComponent` или положить рядом); слои между
  страницами не переносятся; `waitForLayoutUpdate` уходит в таймаут;
  `export_shape` вызывай по одному; для MCP нужен `sessionId` сессии с файлом «Main».

## Скилы и агенты

Скилы лежат в `.claude/skills/` и в `.agents/skills/`

- `shadcn` — компоненты UI; `penpot-design` — макеты (см. раздел выше).
- Агент `api-contract-checker` (`.claude/agents/`) только читает: проверяет
  синхронность контракта в backend Zod-схемах, frontend и `docs/API.md`. Запускай
  после изменения эндпоинта, схемы, кода ошибки или статуса.

## Документация и известные пробелы

- [`README.md`](README.md) — запуск; [`backend/README.md`](backend/README.md);
  [`frontend/README.md`](frontend/README.md); [`CONTRIBUTING.md`](CONTRIBUTING.md);
  [`frontend/src/_pages/warehouses/README.md`](frontend/src/_pages/warehouses/README.md).
- [`docs/API.md`](docs/API.md) описывает `/health`, авторизацию, настройки аккаунта,
  склады и карту. Полные схемы см. в `backend/src/modules/*/*.schemas.ts`
  и Swagger (`/docs`, `/docs-json`).
- В коде остались следы стартового шаблона (название «NestJS Starter Kit» в
  Swagger, пакет `@starter/backend`, `name: nest-starter` в `compose.yaml`).
  Не считай их частью продукта и не переименовывай без задачи.
- Корневого `CLAUDE.md` нет; Claude Code читает `AGENTS.md` только если он
  подключён через `CLAUDE.md`. При необходимости добавь `CLAUDE.md` с `@AGENTS.md`.
