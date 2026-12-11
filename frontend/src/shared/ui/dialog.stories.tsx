import { demoPlayback } from '@stories/demo-playback';
import { Trigger } from '@radix-ui/react-dialog';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor, within } from 'storybook/test';
import { Button } from './button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog';

const meta = {
  title: 'Shared/Dialog',
  component: DialogContent,
  args: { closeDisabled: false },
} satisfies Meta<typeof DialogContent>;

export default meta;
type Story = StoryObj<typeof meta>;

function DialogExample({
  defaultOpen,
  ...args
}: React.ComponentProps<typeof DialogContent> & { defaultOpen?: boolean }) {
  return (
    <Dialog defaultOpen={defaultOpen}>
      <Trigger asChild>
        <Button>Удалить склад</Button>
      </Trigger>
      <DialogContent {...args}>
        <DialogHeader>
          <DialogTitle>Удалить склад?</DialogTitle>
          <DialogDescription>
            Карта и настройки склада будут удалены.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Отмена</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive">Удалить</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const Default: Story = {
  render: (args) => <DialogExample {...args} />,
  play: async (context) => {
    const { canvasElement } = context;
    const { userEvent } = demoPlayback(context);
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Удалить склад' }),
    );
    const dialog = await page.findByRole('dialog', { name: 'Удалить склад?' });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Отмена' }),
    );
    await expect(page.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        canvas.getByRole('button', { name: 'Удалить склад' }),
      ).toHaveFocus(),
    );
  },
};

export const Open: Story = {
  render: (args) => <DialogExample {...args} defaultOpen />,
};

export const CloseButtonDisabled: Story = {
  args: { closeDisabled: true },
  render: (args) => <DialogExample {...args} defaultOpen />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole('dialog', { name: 'Удалить склад?' });
    await expect(
      within(dialog).getByRole('button', { name: 'Закрыть диалог' }),
    ).toBeDisabled();
  },
};
