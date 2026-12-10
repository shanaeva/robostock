# API контракт

Пути указаны от корня API (глобального префикса нет; базовый адрес задаётся во фронтенде через `NEXT_PUBLIC_API_BASE_URL`). Тела запросов — JSON. Фронтенд отправляет cookies через `credentials: 'include'`. Все POST требуют CSRF-cookie и заголовка `X-CSRF-Token` (получить через `GET /auth/csrf`).

## Эндпоинты

| Метод и путь                     | Тело                              | Ответ                                          |
| -------------------------------- | --------------------------------- | ---------------------------------------------- |
| GET `/health`                    | —                                 | `{ status, database }`                         |
| GET `/auth/csrf`                 | —                                 | `{ csrfToken }` + устанавливает CSRF-cookie    |
| GET `/auth/settings`             | —                                 | `{ emailEnabled: boolean }`                    |
| POST `/auth/register`            | `{ name, email }`                 | 202, сообщение о принятии                      |
| POST `/auth/verify-email`        | `{ email, code, password }`       | 200, устанавливает пароль и подтверждает email |
| POST `/auth/resend-verification` | `{ email }`                       | 202, сообщение о принятии                      |
| POST `/auth/login`               | `{ email, password, rememberMe }` | 200, `{ user }` + HttpOnly cookies             |
| GET `/auth/me`                   | —                                 | 200, `{ user }` / 401 без сессии               |
| POST `/auth/refresh`             | —                                 | 200, `{ user }` + новая пара cookies           |
| POST `/auth/logout`              | —                                 | 200, отзывает текущую сессию                   |
| POST `/auth/logout-all`          | —                                 | 200, отзывает все сессии (требует auth)        |
| POST `/auth/forgot-password`     | `{ email }`                       | 202, сообщение о принятии                      |
| POST `/auth/reset-password`      | `{ email, code, newPassword }`    | 200, меняет пароль и отзывает все сессии       |

## Публичная модель пользователя

```ts
{
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'USER';
  emailVerified: boolean;
  createdAt: string;
}
```

## Симуляция

Все эндпоинты требуют сессии. Чужой и несуществующий склад или запуск дают
одинаковый `404`.

| Метод и путь                                          | Тело или параметры        | Ответ                            |
| ----------------------------------------------------- | ------------------------- | -------------------------------- |
| POST `/warehouses/:warehouseId/simulation-runs`       | `{ tickDurationMs? }`     | 201, `SimulationRun`             |
| GET `/warehouses/:warehouseId/simulation-runs`        | `?limit=1..200`, `cursor` | 200, `{ items, nextCursor }`     |
| GET `/warehouses/:warehouseId/simulation-runs/active` | —                         | 200, `SimulationRun` / 404       |
| GET `/simulation-runs/:runId`                         | —                         | 200, `SimulationRun`             |
| POST `/simulation-runs/:runId/pause`                  | —                         | 200, `SimulationRun` (`PAUSED`)  |
| POST `/simulation-runs/:runId/resume`                 | —                         | 200, `SimulationRun` (`RUNNING`) |
| POST `/simulation-runs/:runId/stop`                   | —                         | 200, `SimulationRun` (`STOPPED`) |
| GET `/simulation-runs/:runId/robots`                  | `?status=`                | 200, `{ items: RobotState[] }`   |
| GET `/simulation-runs/:runId/robots/:robotId`         | —                         | 200, `RobotState`                |
| GET `/simulation-runs/:runId/robots/:robotId/route`   | —                         | 200, `RobotRoute` / 404          |

```ts
{
  id: string;
  warehouseId: string;
  status: 'RUNNING' | 'PAUSED' | 'STOPPED';
  tickDurationMs: number;
  currentTick: number;
  startedAt: string;
  endedAt: string | null;
}
```

- `tickDurationMs` — от 50 до 5000, по умолчанию 500. Тело запроса можно не передавать.
- История отсортирована от новых запусков к старым. `limit` по умолчанию 50.
  `nextCursor` передаётся в `cursor` без изменений; на последней странице он `null`.
  Неизвестный `cursor` — `400`.
- На складе может быть один активный запуск (`RUNNING` или `PAUSED`), второй — `409`.
- `pause` допустим только из `RUNNING`, `resume` — только из `PAUSED`, `stop` — из обоих.
  Иначе `409`, в том числе при повторном `stop`.
- Запуск отклоняется с `422`, если на складе нет роботов, робот стоит вне склада или в
  одной клетке с другим объектом, либо точка незавершённого задания лежит вне склада
  или занята препятствием, станцией или платформой.
- `stop` сохраняет позиции роботов. Груз и незавершённые задания остаются за роботами.
  Следующий запуск получает новый `id`, начинается с `currentTick = 0` и продолжает
  задания с сохранённых позиций; уже взятый груз повторно не загружается.
- После перезапуска сервера активные запуски переходят в `STOPPED` с последними
  сохранёнными в базе позициями.

### Движение роботов

- Пока запуск в статусе `RUNNING`, сервер сам выполняет один тик каждые `tickDurationMs`.
  За тик робот проезжает не больше одной клетки по вертикали или горизонтали.
  В `PAUSED` и `STOPPED` тиков нет.
- Если тик не успевает за `tickDurationMs`, следующий начинается сразу после него.
  Тики не пропускаются: симуляция просто идёт медленнее.
- Препятствия, станции и платформы непроходимы. Два робота не занимают одну клетку,
  не меняются местами и не движутся по кругу. Уступает тот, кто ждёт меньше, а при
  равном ожидании — робот с большим `id`.
- Робот, которому нельзя сделать шаг, ждёт и сохраняет цель, задание и груз. Если он
  ждёт, то каждые 3 тика ищет объезд.
- Текущие позиции отдают только эндпоинты ниже. `GET /warehouses/:id` во время запуска
  показывает позиции, сохранённые до него.

### Состояние робота

```ts
{
  robotId: string;
  name: string;
  position: { x: number; y: number };
  mode: 'ACTIVE' | 'WAITING' | 'FAULTY';
  status: 'FREE' | 'BUSY' | 'WAITING' | 'FAULTY';
  phase: 'IDLE' | 'TO_PICKUP' | 'LOADING' | 'TO_DROPOFF' | 'UNLOADING';
  currentTaskId: string | null;
  carriedTaskId: string | null;
  hasCargo: boolean;
  target: { x: number; y: number } | null;
  waitReason:
    | 'CELL_OCCUPIED' // в клетке стоит другой робот
    | 'SWAP_CONFLICT' // два робота едут навстречу друг другу
    | 'CYCLE_REJECTED' // роботы ждут друг друга по кругу
    | 'LOWER_PRIORITY' // клетку занял робот с большим приоритетом
    | 'FAULTY_ROBOT_BLOCKING' // путь перекрыт неисправным роботом
    | 'NO_PATH' // пути к цели нет
    | null;
  waitingSinceTick: number | null;
  updatedTick: number;
}
```

- `status` выводится из `mode` и `phase`: `WAITING` и `FAULTY` совпадают с `mode`, иначе
  `FREE` для `IDLE` и `BUSY` для остальных этапов.
- `updatedTick` — тик, на котором состояние изменилось в последний раз.
- Для остановленного запуска возвращаются последние позиции этого запуска, а
  `currentTaskId` и `carriedTaskId` — текущие значения робота.
- `?status=` оставляет роботов с этим статусом. Список отсортирован по `robotId`.

### Маршрут робота

```ts
{
  id: string;
  robotId: string;
  assignmentId: string | null;
  target: {
    x: number;
    y: number;
  }
  currentStep: number;
  algorithm: 'BFS';
  status: 'ACTIVE';
  createdTick: number;
  steps: {
    stepNumber: number;
    x: number;
    y: number;
  }
  [];
}
```

- Шаг `0` — клетка, из которой построен маршрут. Робот стоит на шаге `currentStep`.
- Маршрут появляется на первом тике. `404` — маршрута нет: тиков ещё не было, задания
  нет, робот доехал, пути нет или запуск остановлен.

### Редактирование склада

- Пока запуск активен, `PATCH /warehouses/:warehouseId/objects` и
  `DELETE /warehouses/:id` возвращают `409`. Переименование разрешено.
- Новый робот должен стоять рядом со станцией. Сохранённого робота можно переместить
  в любую свободную клетку; его груз и задание сохраняются.
- Робота с незавершённым заданием или грузом удалить нельзя — `422`.

### Отличия от Dispatcher OpenAPI 1.6.0

| В спецификации                              | В реализации                              |
| ------------------------------------------- | ----------------------------------------- |
| Ошибка `{ code, message, details }`         | `{ statusCode, message, code? }`          |
| `403` для чужого склада                     | `404`; `403` означает только ошибку CSRF  |
| `nextCursor` необязателен                   | есть всегда, на последней странице `null` |
| Коды `400`, `429`, `503` указаны не везде   | возможны, см. «Ошибки»                    |
| Удаление склада во время запуска не описано | `409`                                     |
| Маршруты строятся при запуске               | строятся на первом тике                   |
| Погрузка и разгрузка занимают по тику       | пока нет: робот доезжает и остаётся       |

## Ошибки

Тело ошибки: `{ statusCode: number; message: string; code?: string }`. Поле `code` —
машинный признак, по которому ветвится клиент; оно присутствует только у 4xx и только
со значениями из списка ниже. У 5xx `code` и исходное сообщение не отдаются.

- `400` — невалидные или лишние поля
- `401` — нет активной сессии
- `403` — неверный CSRF-токен
- `404` — ресурс не найден или принадлежит другому пользователю
- `409` — операция противоречит текущему состоянию
- `422` — данные корректны по форме, но недопустимы
- `429` — rate limit
- `503` — склад занят другой операцией; ничего не сохранено, запрос можно повторить

Коды:

- `CSRF_REJECTED` (403) — устаревший или несовпадающий CSRF-токен; клиент перезапрашивает
  `GET /auth/csrf` и один раз повторяет запрос
- `RATE_LIMITED` (429) — превышен лимит попыток
- `INVALID_CREDENTIALS` (401) — неверный пароль, несуществующий email или неподтверждённый аккаунт (одинаковый ответ, без разделения)
- `INVALID_CODE` (400) — неверный или истёкший код из письма
- `INVALID_INPUT` (400) — не прошла валидация тела запроса
