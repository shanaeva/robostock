import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CircleAlert, CircleCheck, Crown, Eye } from 'lucide-react';
import { Badge } from './badge';

const meta = {
  title: 'Shared/Badge',
  component: Badge,
  args: { children: 'Бейдж' },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Secondary: Story = {
  args: {
    variant: 'secondary',
    children: (
      <>
        <Eye className="text-muted-foreground" aria-hidden="true" />
        Наблюдатель
      </>
    ),
  },
};
export const Outline: Story = {
  args: {
    variant: 'outline',
    children: (
      <>
        <Crown className="text-owner" aria-hidden="true" />
        Владелец
      </>
    ),
  },
};
export const Success: Story = {
  args: {
    variant: 'success',
    children: (
      <>
        <CircleCheck aria-hidden="true" />
        Подтверждена
      </>
    ),
  },
};
export const Warning: Story = {
  args: {
    variant: 'warning',
    children: (
      <>
        <CircleAlert aria-hidden="true" />
        Не подтверждена
      </>
    ),
  },
};
