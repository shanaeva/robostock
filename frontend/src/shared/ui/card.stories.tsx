import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from './button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from './card';

const meta = {
  title: 'Shared/Card',
  component: Card,
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader className="border-b border-border">
        <CardTitle>Имя</CardTitle>
        <CardDescription>
          Отображается в интерфейсе и приглашениях
        </CardDescription>
      </CardHeader>
      <CardContent>Иван Иванов</CardContent>
      <CardFooter className="justify-end border-t border-border">
        <Button>Сохранить</Button>
      </CardFooter>
    </Card>
  ),
};
