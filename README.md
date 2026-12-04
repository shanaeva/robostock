# Robostock

Платформа управления складом с симуляцией роботов.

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
cp -n frontend/.env.example frontend/.env.local
```

Корневой `.env` нужен только Docker Compose. В `backend/.env` замените заглушки
`change_me_...` секретами авторизации: как их сгенерировать и настроить E2E-тесты,
описано в [`backend/README.md`](backend/README.md#окружение).

## Запуск

Из корня репозитория.

Первый запуск: поднимите БД и примените миграции:

```bash
docker compose up -d --wait
pnpm --filter backend db:deploy
```

После каждого `git pull` с новыми миграциями повторяйте `pnpm --filter backend db:deploy`.

Затем запустите всё:

```bash
# Запустить всё (Docker + бэкенд + фронтенд)
pnpm start

# Остановить всё
pnpm end
```

Сервисы по отдельности:

```bash
docker compose up -d                  # PostgreSQL и Mailpit
pnpm --filter backend start:dev       # бэкенд
pnpm --filter frontend dev            # фронтенд
```

- Фронтенд: http://localhost:3000
- Бэкенд: http://localhost:3001
- Mailpit (просмотр писем): http://localhost:8025

## Проверки

Полные списки команд: [`backend/README.md`](backend/README.md#проверки) и
[`frontend/README.md`](frontend/README.md#проверки). CI запускает их при каждом PR.

Форматирование всего репозитория:

```bash
pnpm format:check
```

## Документация

- [`backend/README.md`](backend/README.md) — бэкенд, тесты, технологии
- [`frontend/README.md`](frontend/README.md) — фронтенд, архитектура FSD
- [`docs/API.md`](docs/API.md) — контракт API
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — правила работы с репозиторием
