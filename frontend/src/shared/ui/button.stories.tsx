import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Plus } from 'lucide-react';
import { expect, fn } from 'storybook/test';
import { Button } from './button';

const meta = {
  title: 'Shared/Button',
  component: Button,
  args: { children: 'Сохранить', onClick: fn() },
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'outline', 'ghost', 'danger', 'destructive'],
    },
    size: { control: 'select', options: ['default', 'sm', 'icon'] },
    asChild: { control: false },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async (context) => {
    const { args, canvas } = context;
    const { userEvent } = demoPlayback(context);
    await userEvent.click(canvas.getByRole('button', { name: 'Сохранить' }));
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
export const Outline: Story = {
  args: { variant: 'outline', children: 'Отмена' },
};
export const Ghost: Story = {
  args: { variant: 'ghost', children: 'Подробнее' },
};
export const Danger: Story = {
  args: { variant: 'danger', children: 'Удалить' },
};
export const Destructive: Story = {
  args: { variant: 'destructive', children: 'Удалить склад' },
};
export const Small: Story = { args: { size: 'sm' } };
export const Disabled: Story = {
  args: { disabled: true },
  play: async (context) => {
    const { args, canvas } = context;
    const { userEvent } = demoPlayback(context);
    const button = canvas.getByRole('button', { name: 'Сохранить' });
    await expect(button).toBeDisabled();
    await userEvent.tab();
    await expect(button).not.toHaveFocus();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

export const Icon: Story = {
  args: {
    size: 'icon',
    'aria-label': 'Добавить склад',
    children: <Plus aria-hidden="true" />,
  },
};

export const AsLink: Story = {
  args: { children: 'К списку складов' },
  render: ({ children, ...args }) => (
    <Button {...args} asChild>
      <a href="/warehouses">{children}</a>
    </Button>
  ),
};
