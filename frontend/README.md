# Frontend

## Требования

- Node.js 24.21+ (ветка 24 LTS, версия в `.nvmrc`)
- pnpm 12.18.0 (`npm install --global pnpm@12.18.0`)

## Установка

Установите зависимости из корня репозитория:

```bash
pnpm install --frozen-lockfile
```

## Окружение

Создайте `frontend/.env.local` из примера:

```bash
cp -n frontend/.env.example frontend/.env.local
```

`NEXT_PUBLIC_API_BASE_URL` должен указывать на бэкенд (по умолчанию порт 3001,
см. `backend/.env.example`). Сервер разработки фронтенда работает на порту 3000.

## Запуск

Запустите фронтенд из корня репозитория:

```bash
pnpm --filter frontend dev
```

Откройте [http://localhost:3000](http://localhost:3000).

Страница автоматически обновляется при изменении файлов в `src/`. Из `frontend/`
доступно сокращение `pnpm fe`.

Структура экрана складов и режимы работы с данными описаны в
[`src/_pages/warehouses/README.md`](src/_pages/warehouses/README.md).

## Проверки

Все команды выполняются из корня репозитория:

```bash
pnpm --filter frontend test
pnpm exec prettier --check frontend/src frontend/README.md frontend/vitest.config.mjs
pnpm --filter frontend fsd:check
pnpm --filter frontend lint
pnpm --filter frontend exec next typegen
pnpm --filter frontend exec tsc --noEmit --incremental false
pnpm --filter frontend build
```

Тесты фронтенда запускаются через собственную команду `test`, как и в CI.
Конфигурация `vitest.config.mjs` поддерживает тот же псевдоним `@/`, что и TypeScript.
Перед сборкой остановите сервер разработки фронтенда.

Steiger проверяет архитектуру FSD с рекомендуемыми правилами, включая ограничения
импортов и публичные API. FSD-проверка также выполняется перед коммитом и в CI.

В версии плагина 0.8.2 правило `fsd/typo-in-layer-name` ошибочно считает `_pages`
опечаткой. Оно отключено только для `src/_pages/**`; остальные правила для этого
слоя остаются включёнными.

`fsd/insignificant-slice` временно отключено на этапе разработки срезов.
Ограничения импортов и публичных API остаются ошибками. Каталог `src/app/**`
исключён из проверки Steiger, поэтому тонкость маршрутов проверяем на ревью.

## Storybook

Запустите `pnpm --filter frontend storybook` и откройте раздел **Pages → Auth**.
В нём собраны вход, регистрация, подтверждение почты, запрос сброса и установка
нового пароля.

Сторис рендерят те же экраны, что и маршруты `/auth/*`. Сценарии `play`
заполняют формы, проверяют валидацию, показывают загрузку, ошибки и успешные
состояния. Запросы используют ответы из сторис, а панель **Actions** показывает
вызовы API и переходы. Для запуска этих сценариев бэкенд и Mailpit не требуются.

Команда `pnpm --filter frontend test:storybook` запускает сценарии и проверки
доступности. Для них нужен Chromium Playwright
(`pnpm --filter frontend exec playwright install --only-shell chromium`).

## Структура проекта

Используем Next.js App Router и Feature-Sliced Design (FSD):

```text
src/
├── app/                 # Маршруты Next.js, layout и инициализация
│   ├── layout.tsx
│   ├── page.tsx         # Маршрут /, подключает HomePage
│   ├── auth/            # Маршруты авторизации
│   ├── dashboard/page.tsx
│   ├── warehouses/page.tsx
│   ├── providers.tsx    # Провайдеры приложения
│   └── styles/          # Глобальные стили
├── _pages/              # Сборка страниц
│   ├── auth/            # Экраны авторизации
│   ├── dashboard/       # Профиль пользователя
│   ├── home/            # Стартовый экран
│   └── warehouses/      # Страница складов
├── widgets/             # Крупные блоки интерфейса
│   └── warehouse-management/
├── features/            # Пользовательские действия
│   ├── auth/
│   └── manage-warehouse/
├── entities/            # Предметные данные, схемы и запросы
│   ├── user/
│   └── warehouse/
└── shared/              # Общие UI-компоненты, утилиты и HTTP-транспорт
```

`app` содержит файлы маршрутизации Next.js. Содержимое экранов находится в
`_pages`: префикс предотвращает конфликт с Pages Router. Маршрут подключает
экран через публичный API, например:

```tsx
export { HomePage as default } from '@/_pages/home';
```

В `app` остаются маршруты, метаданные, разбор параметров маршрута и `searchParams`,
общие макеты и инициализация приложения. Интерфейс и предметную логику размещаем
в FSD-слоях.
Провайдеры приложения находятся в `app/providers.tsx`; типы уровня приложения
при необходимости размещаем в `app/types`.
Предметные типы храним рядом с соответствующей логикой. Отдельный `_app`
и пустые папки заранее не создаём.

Внутри среза используем сегменты по назначению: `ui` для компонентов, `model`
для состояния и правил, `api` для запросов и адаптеров. Создаём только нужные
сегменты. Срез экспортирует доступные извне компоненты, функции и типы через
корневой `index.ts`; между срезами импортируем из этого публичного API,
например `@/entities/warehouse`, без обращения к внутренним файлам.

Направление зависимостей: `_pages` → `widgets` → `features` → `entities` →
`shared`. Можно пропускать промежуточные слои, но нельзя импортировать верхний
слой из нижнего или один срез из другого на том же слое. Внутри среза используем
относительные импорты. В `shared` размещаем общий код без логики конкретного
предметного сценария.

## Проверки

Все команды выполняются из корня репозитория:

```bash
pnpm --filter frontend test
pnpm exec prettier --check frontend/src frontend/README.md frontend/vitest.config.mjs
pnpm --filter frontend fsd:check
pnpm --filter frontend lint
pnpm --filter frontend exec next typegen
pnpm --filter frontend exec tsc --noEmit --incremental false
pnpm --filter frontend build
```

Тесты фронтенда запускаются через собственную команду `test`, как и в CI.
Конфигурация `vitest.config.mjs` поддерживает тот же псевдоним `@/`, что и TypeScript.
Перед сборкой остановите сервер разработки фронтенда.

Steiger проверяет архитектуру FSD с рекомендуемыми правилами, включая ограничения
импортов и публичные API. FSD-проверка также выполняется перед коммитом и в CI.

В версии плагина 0.8.2 правило `fsd/typo-in-layer-name` ошибочно считает `_pages`
опечаткой. Оно отключено только для `src/_pages/**`; остальные правила для этого
слоя остаются включёнными.

`fsd/insignificant-slice` временно отключено на этапе разработки срезов.
Ограничения импортов и публичных API остаются ошибками. Каталог `src/app/**`
исключён из проверки Steiger, поэтому тонкость маршрутов проверяем на ревью.

## Storybook

Каталог компонентов `frontend/src/shared/ui` запускается отдельно от приложения.
Команды выполняются из корня репозитория.

```sh
pnpm --filter frontend storybook        # http://localhost:6006
pnpm --filter frontend build-storybook  # frontend/build/storybook
```

### Тесты компонентов и доступности

```sh
pnpm --filter frontend exec playwright install chromium --only-shell
pnpm --filter frontend test:storybook
pnpm --filter frontend test:storybook:coverage
```

Vitest запускает истории в Chromium. Функции `play` проверяют взаимодействия,
а axe проверяет доступность и завершает тест ошибкой при нарушениях.
В интерфейсе Storybook результаты доступны в панелях **Interactions** и
**Accessibility**. HTML-отчёт о покрытии компонентов находится в
`frontend/coverage/storybook/index.html`.

### Публикация и визуальные тесты

CI проверяет истории для PR в `main` и после слияния и сохраняет сборку и отчёт как артефакты
`storybook` и `storybook-coverage`. Чтобы CI также публиковал превью и запускал
визуальные тесты, подключите репозиторий к проекту Chromatic и добавьте
`CHROMATIC_PROJECT_TOKEN` в секреты GitHub Actions. Ссылка на опубликованное
превью появится в сводке запуска CI. Первую эталонную сборку и
ожидаемые изменения проверяет команда в Chromatic.

Для ручного запуска визуальных тестов откройте вкладку **Visual Tests** в
локальном Storybook, войдите в Chromatic и выберите тот же проект.
