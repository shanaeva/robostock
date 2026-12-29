import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from './alert';

const meta = {
  title: 'Shared/Alert',
  component: Alert,
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Info_: Story = {
  name: 'Info',
  args: { variant: 'info', role: 'status' },
  render: (args) => (
    <Alert {...args}>
      <Info aria-hidden="true" />
      <AlertTitle>Код отправлен</AlertTitle>
      <AlertDescription>Введите его для подтверждения.</AlertDescription>
    </Alert>
  ),
};

export const Success: Story = {
  args: { variant: 'success', role: 'status' },
  render: (args) => (
    <Alert {...args}>
      <CircleCheck aria-hidden="true" />
      <AlertDescription>
        Если аккаунт с такой почтой существует, мы отправили на неё код.
      </AlertDescription>
    </Alert>
  ),
};

export const Warning: Story = {
  args: { variant: 'warning', role: 'status' },
  render: (args) => (
    <Alert {...args}>
      <TriangleAlert aria-hidden="true" />
      <AlertDescription>Автосохранение приостановлено.</AlertDescription>
    </Alert>
  ),
};

export const Destructive: Story = {
  args: { variant: 'destructive' },
  render: (args) => (
    <Alert {...args}>
      <CircleAlert aria-hidden="true" />
      <AlertDescription>Не удалось выполнить запрос.</AlertDescription>
    </Alert>
  ),
};
