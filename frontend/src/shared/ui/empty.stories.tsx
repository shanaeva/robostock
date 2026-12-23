import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Search } from 'lucide-react';
import { Button } from './button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './empty';

const meta = {
  title: 'Shared/Empty',
  component: Empty,
} satisfies Meta<typeof Empty>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Empty {...args}>
      <EmptyHeader>
        <EmptyMedia className="text-muted-foreground">
          <Search aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>Ничего не найдено</EmptyTitle>
        <EmptyDescription>
          Измените условия поиска или вернитесь на первую страницу.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline">Сбросить фильтры</Button>
      </EmptyContent>
    </Empty>
  ),
};
