import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { toast } from 'sonner';
import { Button } from './button';

const meta = {
  title: 'Shared/Toast',
  component: Button,
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {
  render: () => (
    <Button onClick={() => toast.success('Склад создан.')}>Показать</Button>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Показать' }));
    await waitFor(async () =>
      expect(await canvas.findByText('Склад создан.')).toBeVisible(),
    );
  },
};

export const Error: Story = {
  render: () => (
    <Button onClick={() => toast.error('Не удалось сохранить.')}>
      Показать
    </Button>
  ),
};
