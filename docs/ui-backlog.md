# UI: что осталось после перехода на shadcn

Бэклог доработок после перевода фронтенда на общие компоненты `shared/ui`
(Field, Alert, Badge, Card, NativeSelect, Spinner, Empty, Checkbox, Sonner).
Файл временный: пункты переносятся в задачи YouTrack, выполненные удаляются.

## Требуют решения

- **`IconTile`.** В Penpot один локальный `Icon tile` (28px, белый, рамка
  `#d4d4d4`, иконка 16), в коде восемь разных плиток:
  - 36px, `bg-primary/10`: заголовки карточек в `settings-page.tsx` (3 места);
  - 48px, `bg-primary/10`, `rounded-surface`: заголовок страницы в
    `account-layout.tsx`;
  - 48/56px, рамка `primary/15`: аватар в `profile-page.tsx`;
  - 48px, `bg-success-surface`, `rounded-[22px]`: `AuthSuccessIcon` в
    `auth-controls.tsx`;
  - 36px и 32px, `bg-primary`: логотипы в `account-layout.tsx` и
    `warehouse-editor-content.tsx`.

  Варианты: (1) общий `IconTile` с `size` и `tone`, макет подтянуть к коду
  (рекомендуется); (2) одна плитка по макету, все места переделать; (3) не
  выносить.

- **Плашка статуса сохранения в редакторе** (`paused`,
  `warehouse-editor-content.tsx`): перевести на `Alert variant="warning"`?
- **Возврат фокуса после закрытия тоста.** Раньше «Скрыть уведомление» возвращало
  фокус на кнопку, открывшую действие. У `sonner` кнопка «Close toast» фокус не
  возвращает; проверка убрана из `warehouses-page.stories.tsx`. Решить, нужно ли
  вернуть поведение.

## Код

- `WarehouseObjectsSidebar.tsx`: панель вручную собрана из
  `rounded-control border bg-card`, заменить на `Card`.
- `warehouse-list-controls.tsx`: `<label className="sr-only">` для поиска заменить
  на `FieldLabel`.
- Кнопки в состоянии загрузки: сейчас текст с многоточием («Сохраняем…»,
  «Входим…»), в макете перед текстом спиннер (`Spinner` с
  `data-icon="inline-start"`). Найти все такие кнопки (`grep "…"` по
  `isPending`/`isSubmitting`) и перевести на `Spinner` + текст без многоточия.
- `RotationHint.tsx`, `ObjectContextMenu.tsx`: проверить, есть ли подходящие
  компоненты (Tooltip, DropdownMenu). Пока не смотрели.
- Подпись «Тестовый режим» и плашки в `warehouses-content.tsx`: проверить после
  перехода на `Badge` визуально.
- Бейдж в списке складов в приложении показывал старую разметку (`px-2.5 py-1`,
  26px): проверить на свежей сборке.

## Penpot

- Селекты панели фильтров: сверить с `NativeSelect` в коде (отступ стрелки, высота,
  радиус). Расхождение пока не подтверждено.
- `Badge / with icon`: высота приведена к 22px. Проверить экземпляры на других
  страницах: автолейаут родителей мог сдвинуться.
- Макеты `Card` (отступы 24 в библиотеке) и код (`p-5 sm:px-6`) расходятся.
  Решить, что менять.
- Карточка «Warehouse list card» и 5 диалогов «Create warehouse» остаются
  свободными досками. Это сознательное решение, при желании пересмотреть.

## Проверки и PR

- Визуально проверить в браузере: тост (крестик справа внутри, зелёная иконка
  20px в слоте sonner, заголовок и описание) и футер списка складов (селект
  «Строк: N» в одну строку с «Назад / Далее»).
- Пройтись глазами по всем экранам в браузере: сейчас проверены только `tsc`,
  `eslint`, `fsd:check`, `pnpm test` и `pnpm test:storybook`.
- В описании PR указать зависимости: добавлены `radix-ui` и `sonner`; удалены
  `@radix-ui/react-dialog`, `@radix-ui/react-slot` и `react-toastify`.
- Номер задачи `ROBO-<ID>` для коммитов и PR уточнить у владельца задачи.
