import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent } from 'storybook/test';
import { Field, FieldLabel } from './field';
import { NativeSelect, NativeSelectOption } from './native-select';

const meta = {
  title: 'Shared/NativeSelect',
  component: NativeSelect,
  decorators: [
    (Story) => (
      <div className="w-64">
        <Story />
      </div>
    ),
  ],
  render: (args) => (
    <Field>
      <FieldLabel htmlFor="story-select">Порядок</FieldLabel>
      <NativeSelect id="story-select" {...args}>
        <NativeSelectOption value="asc">По возрастанию</NativeSelectOption>
        <NativeSelectOption value="desc">По убыванию</NativeSelectOption>
      </NativeSelect>
    </Field>
  ),
} satisfies Meta<typeof NativeSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    const select = canvas.getByRole('combobox', { name: 'Порядок' });
    await userEvent.selectOptions(select, 'desc');
    await expect(select).toHaveValue('desc');
  },
};
export const Disabled: Story = { args: { disabled: true } };
export const Invalid: Story = { args: { 'aria-invalid': true } };
