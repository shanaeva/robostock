import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, waitFor, within } from 'storybook/test';
import { useState } from 'react';
import {
  WarehouseApiError,
  type Warehouse,
  type WarehouseDataSource,
} from '@/entities/warehouse';
import { AppHeader } from '@/widgets/app-header';
import { WarehousesContent } from '@/widgets/warehouse-management';
import { demoPlayback } from '@stories/demo-playback';
import {
  authStoryParameters,
  demoEmail,
  demoName,
  mockAuth,
} from '@stories/auth-story-helpers';

const owner: Warehouse = {
  id: 'owner-warehouse',
  name: 'Центральный склад',
  width: 40,
  height: 25,
  currentUserRole: 'Owner',
};

const longName = 'Склад' + 'Комплектующих'.repeat(7);
const warehouses: Warehouse[] = [
  owner,
  {
    ...owner,
    id: 'observer-warehouse',
    name: longName,
    currentUserRole: 'Observer',
  },
  {
    ...owner,
    id: 'unknown-role-warehouse',
    name: 'Резервный склад',
    currentUserRole: undefined,
  },
];

function listResult(list = warehouses) {
  return { list, total: list.length, page: 1, limit: 20 };
}

function pending() {
  return new Promise<never>(() => {});
}

function unavailable() {
  return Promise.reject(
    new WarehouseApiError(503, 'Сервис временно недоступен.'),
  );
}

const api: WarehouseDataSource = {
  mode: 'mock',
  list: async ({ search }) => listResult(search ? [] : warehouses),
  create: async () => ({ warehouseId: 'new-warehouse' }),
  rename: async () => {},
  remove: async () => {},
  invite: async (_id, email) => ({ email, role: 'Observer' }),
};

const meta = {
  title: 'Pages/Warehouses',
  component: WarehousesContent,
  decorators: [
    function WithQueryClient(Story) {
      const [queryClient] = useState(
        () =>
          new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      );

      return (
        <QueryClientProvider client={queryClient}>
          <Story />
        </QueryClientProvider>
      );
    },
  ],
  parameters: authStoryParameters,
  args: { api, header: <AppHeader /> },
  beforeEach: () => {
    mockAuth({ '/auth/me': () => ({ user: { name: demoName } }) });
  },
} satisfies Meta<typeof WarehousesContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    const ownerActions = await canvas.findByRole('button', {
      name: `Удалить склад «${owner.name}»`,
    });
    await expect(ownerActions).toBeEnabled();
    await expect(
      canvas.queryByRole('button', { name: `Удалить склад «${longName}»` }),
    ).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: 'Удалить склад «Резервный склад»' }),
    ).toBeNull();
    await expect(
      canvas.getAllByRole('button', { name: 'Открыть' })[0],
    ).toBeDisabled();
  },
};

export const LongName: Story = {
  play: async ({ canvas, canvasElement }) => {
    await waitFor(() =>
      expect(
        canvas.queryByRole('heading', { name: longName }) ??
          canvas.getByRole('rowheader', { name: longName }),
      ).toBeVisible(),
    );
    const { documentElement } = canvasElement.ownerDocument;
    await expect(documentElement.scrollWidth).toBeLessThanOrEqual(
      documentElement.clientWidth,
    );
  },
};

export const HttpEditorLink: Story = {
  args: {
    api: { ...api, mode: 'http', list: async () => listResult([owner]) },
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('link', { name: 'Открыть' }),
    ).toHaveAttribute('href', `/warehouse-editor?warehouseId=${owner.id}`);
    await expect(
      canvas.getByRole('link', { name: 'Диспетчерская' }),
    ).toHaveAttribute('href', `/dispatcher?warehouseId=${owner.id}`);
  },
};

export const Loading: Story = {
  args: { api: { ...api, list: pending } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Загружаем склады…')).toBeVisible();
  },
};

export const Empty: Story = {
  args: { api: { ...api, list: async () => listResult([]) } },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('heading', { name: 'У вас пока нет складов' }),
    ).toBeVisible();
  },
};

export const NoResults: Story = {
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.type(canvas.getByRole('searchbox'), 'Несуществующий склад');
    await expect(
      await canvas.findByRole('heading', { name: 'Ничего не найдено' }),
    ).toBeVisible();
  },
};

export const ListError: Story = {
  args: { api: { ...api, list: unavailable } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Сервис временно недоступен.',
    );
    await expect(
      canvas.getByRole('button', { name: 'Повторить' }),
    ).toBeEnabled();
  },
};

export const RetryList: Story = {
  render: function Render(args) {
    const [list] = useState(() =>
      fn<WarehouseDataSource['list']>()
        .mockImplementationOnce(unavailable)
        .mockResolvedValue(listResult()),
    );

    return <WarehousesContent {...args} api={{ ...api, list }} />;
  },
  play: async (context) => {
    const { canvas } = context;
    const { userEvent } = demoPlayback(context);
    await expect(canvas.getByRole('banner')).toBeVisible();
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Повторить' }),
    );
    await expect(
      await canvas.findByRole('button', {
        name: `Удалить склад «${owner.name}»`,
      }),
    ).toBeVisible();
  },
};

type Action = 'create' | 'rename' | 'delete' | 'invite';
type State = 'open' | 'pending' | 'invalid' | 'error' | 'success';

const labels = {
  create: {
    trigger: 'Создать склад',
    submit: 'Создать склад',
    pending: 'Сохраняем…',
    success: 'Склад создан',
  },
  rename: {
    trigger: `Переименовать склад «${owner.name}»`,
    submit: 'Сохранить',
    pending: 'Сохраняем…',
    success: 'Название обновлено',
  },
  delete: {
    trigger: `Удалить склад «${owner.name}»`,
    submit: 'Удалить склад',
    pending: 'Удаляем…',
    success: 'Склад удалён',
  },
  invite: {
    trigger: `Пригласить пользователя в склад «${owner.name}»`,
    submit: 'Подготовить приглашение',
    pending: 'Подготавливаем…',
    success: 'Демо-приглашение',
  },
};

function actionStory(action: Action, state: State = 'open'): Story {
  const command = action === 'delete' ? 'remove' : action;

  return {
    ...(state === 'pending' && {
      args: { api: { ...api, [command]: pending } },
    }),
    ...(state === 'error' && {
      args: { api: { ...api, [command]: unavailable } },
    }),
    play: async (context) => {
      const { canvas, canvasElement } = context;
      const { userEvent, pause } = demoPlayback(context, {
        pauseAfterActions: false,
      });
      const {
        trigger,
        submit,
        pending: pendingLabel,
        success,
      } = labels[action];
      const page = within(canvasElement.ownerDocument.body);
      await expect(canvas.getByRole('banner')).toBeVisible();
      const opener = await canvas.findByRole('button', {
        name: trigger,
      });
      await userEvent.click(opener);
      const dialogElement = await page.findByRole('dialog');
      const dialog = within(dialogElement);

      if (state === 'open') {
        await expect(dialogElement).toBeVisible();

        if (action === 'delete') {
          await expect(
            dialog.getByRole('button', { name: 'Отмена' }),
          ).toHaveFocus();
        }

        return;
      }

      await pause();

      if (action === 'create' || action === 'rename') {
        const name = dialog.getByRole('textbox', { name: 'Название склада' });
        await userEvent.clear(name);

        if (state !== 'invalid') {
          await userEvent.type(name, 'Новый склад');
        }
      }

      if (action === 'invite' && state !== 'invalid') {
        await userEvent.type(
          dialog.getByRole('textbox', { name: 'Email пользователя' }),
          demoEmail,
        );
      }

      if (action !== 'delete') {
        await pause();
      }

      await userEvent.click(dialog.getByRole('button', { name: submit }));

      if (state === 'pending') {
        await expect(
          await dialog.findByRole('button', { name: pendingLabel }),
        ).toBeDisabled();
        await pause();
        await userEvent.keyboard('{Escape}');
        await expect(dialogElement).toBeVisible();
      } else if (state === 'invalid' || state === 'error') {
        const alert = await dialog.findByRole('alert');
        await expect(alert).toBeVisible();

        if (state === 'error') {
          await expect(alert).toHaveTextContent('Сервис временно недоступен.');
        }
      } else {
        await waitFor(() => expect(page.queryByRole('dialog')).toBeNull());
        await waitFor(async () =>
          expect(
            await canvas.findByText(success, { exact: false }),
          ).toBeVisible(),
        );
        const expectedFocus =
          action === 'delete'
            ? canvas.getByRole('button', { name: 'Создать склад' })
            : opener;

        if (action === 'delete') {
          await expect(opener).not.toBeInTheDocument();
        }

        await waitFor(() => expect(expectedFocus).toHaveFocus());
        await pause();
        const dismiss = canvas.getByRole('button', {
          name: 'Закрыть уведомление',
        });
        dismiss.focus();
        await userEvent.keyboard('{Enter}');
        await waitFor(() => expect(dismiss).not.toBeInTheDocument());
        await waitFor(() => expect(expectedFocus).toHaveFocus());
      }
    },
  };
}

export const Create = actionStory('create');
export const CreateSaving = actionStory('create', 'pending');
export const CreateInvalid = actionStory('create', 'invalid');
export const CreateError = actionStory('create', 'error');
export const CreateSuccess = actionStory('create', 'success');

export const Rename = actionStory('rename');
export const RenameSaving = actionStory('rename', 'pending');
export const RenameInvalid = actionStory('rename', 'invalid');
export const RenameError = actionStory('rename', 'error');
export const RenameSuccess = actionStory('rename', 'success');

export const Delete = actionStory('delete');
export const DeleteLongName: Story = {
  args: {
    api: {
      ...api,
      list: async () => listResult([{ ...owner, name: longName }]),
    },
  },
  play: async (context) => {
    const { canvas, canvasElement } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: `Удалить склад «${longName}»`,
      }),
    );
    const dialog = await within(canvasElement.ownerDocument.body).findByRole(
      'dialog',
    );
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
    await expect(within(dialog).getByRole('heading')).toBeVisible();
  },
};
export const DeletePending = actionStory('delete', 'pending');
export const DeleteError = actionStory('delete', 'error');
export const DeleteSuccess: Story = {
  ...actionStory('delete', 'success'),
  render: function Render(args) {
    const [deleteApi] = useState<WarehouseDataSource>(() => {
      const list =
        fn<WarehouseDataSource['list']>().mockResolvedValue(listResult());

      return {
        ...api,
        list,
        remove: async (id) => {
          list.mockResolvedValue(
            listResult(warehouses.filter((warehouse) => warehouse.id !== id)),
          );
        },
      };
    });

    return <WarehousesContent {...args} api={deleteApi} />;
  },
};

export const Invite = actionStory('invite');
export const InvitePending = actionStory('invite', 'pending');
export const InviteInvalid = actionStory('invite', 'invalid');
export const InviteError = actionStory('invite', 'error');
export const InviteSuccess = actionStory('invite', 'success');
