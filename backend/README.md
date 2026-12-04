# Backend

## Требования

- Node.js 24.21+ (ветка 24 LTS, версия в `.nvmrc`)
- pnpm 12.18.0 (`npm install --global pnpm@12.18.0`)
- Docker (для PostgreSQL и Mailpit)

## Установка

Установите зависимости из корня репозитория:

```bash
pnpm install --frozen-lockfile
```

## Окружение

Создайте файлы окружения из примеров:

```bash
cp -n .env.example .env
cp -n backend/.env.example backend/.env
```

Сгенерируйте секреты авторизации (`JWT_SECRET`, `AUTH_CODE_SECRET`, `CSRF_SECRET`)
и впишите их в `backend/.env` вместо заглушек `change_me_...`. Бэкенд стартует и с
заглушками, но авторизация с ними небезопасна.

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Бэкенд работает на порту 3001 (`PORT` в `backend/.env`).

Для E2E-тестов запустите PostgreSQL, скопируйте `backend/.env.test.example` в
`backend/.env.test` и укажите доступы к БД `postgres` с правом `CREATEDB`.
Тестовая БД создаётся и удаляется автоматически.

## Запуск

Из корня репозитория:

```bash
docker compose up -d --wait
pnpm --filter backend db:deploy
pnpm --filter backend start:dev
```

После каждого `git pull` с новыми миграциями повторяйте `db:deploy`.

Из `backend/` доступны сокращения: `pnpm dc` и `pnpm dc:d` (запуск и остановка
Docker-сервисов), `pnpm be` (дев-сервер).

## Проверки

Из корня репозитория:

```bash
pnpm format:check
pnpm --filter backend lint
pnpm --filter backend typecheck
pnpm --filter backend build
pnpm --filter backend test
pnpm --filter backend test:e2e
```

Те же проверки запускает CI при каждом PR.

**Unit-тесты** проверяют логику сервисов изолированно: обращения к БД заменены заглушками. Отдельно проверяют Zod-схемы. Запуск из `backend/`: `pnpm test`.

**E2E-тесты** проверяют контроллеры и сервисы вместе через HTTP: валидацию запросов, работу с реальной БД, ответы и ошибки API. Запуск: `pnpm run test:e2e`.

```text
Unit: Сервис → Заглушка Prisma
E2E:  HTTP → Zod → Контроллер → Сервис → Prisma → Тестовая БД
```

Настройка `.env.test` описана в разделе «Окружение».

## Технологии сейчас

| Технология             | Зачем нужна                                |
| ---------------------- | ------------------------------------------ |
| Node.js LTS            | Среда выполнения бэкенда.                  |
| NestJS                 | HTTP API, модули и внедрение зависимостей. |
| TypeScript             | Строгая типизация кода.                    |
| Zod                    | Валидация запросов и настроек.             |
| PostgreSQL             | Хранение данных.                           |
| Prisma                 | Типизированные запросы к БД и миграции.    |
| OpenAPI / Swagger      | Документация API.                          |
| Docker Compose         | Локальный запуск PostgreSQL и Mailpit.     |
| Vitest + Supertest     | Unit- и E2E-тесты.                         |
| ESLint + Prettier      | Проверка качества и форматирование кода.   |
| GitHub Actions         | Тесты, линтинг и сборка при PR.            |
| JWT + HttpOnly Cookies | Авторизация (JWT, CSRF, коды входа).       |

## Планируемые технологии

### Ближайшие этапы

| Технология             | Где пригодится                             |
| ---------------------- | ------------------------------------------ |
| pg_dump / pg_restore   | Бэкапы PostgreSQL и восстановление.        |
| Socket.IO              | Обновления склада в реальном времени.      |
| AsyncAPI               | Документация WebSocket-событий.            |
| Simulation Engine + A* | Движение роботов, маршруты и столкновения. |

### Мониторинг и Production

| Технология   | Где пригодится                    |
| ------------ | --------------------------------- |
| Caddy        | HTTPS и reverse proxy.            |
| Prometheus   | Метрики API, сервера и симуляции. |
| Grafana      | Графики и дашборды.               |
| GlitchTip    | Ошибки Frontend и Backend.        |
| Loki + Alloy | Сбор и поиск серверных логов.     |
| S3           | Бэкапы вне основного сервера.     |

### Дополнительная функциональность

| Технология       | Где пригодится                         |
| ---------------- | -------------------------------------- |
| OpenAI SDK       | ИИ-задания и анализ склада.            |
| Telegram Bot API | Уведомления о сбоях роботов и заданий. |

### При масштабировании

| Технология | Где пригодится                              |
| ---------- | ------------------------------------------- |
| Redis      | Координация экземпляров NestJS и симуляций. |
| BullMQ     | Очереди фоновых задач.                      |
| Cloudflare | Дополнительная защита от DDoS.              |

**Принцип:** внедряем по мере появления задач, без инфраструктуры заранее.
