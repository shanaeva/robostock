import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent } from 'storybook/test';
import { Checkbox } from './checkbox';
import { Field, FieldLabel } from './field';

const meta = {
  title: 'Shared/Checkbox',
  component: Checkbox,
  render: (args) => (
    <Field orientation="horizontal">
      <Checkbox id="story-checkbox" {...args} />
      <FieldLabel htmlFor="story-checkbox">Запомнить меня</FieldLabel>
    </Field>
  ),
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    const checkbox = canvas.getByRole('checkbox', { name: 'Запомнить меня' });
    await userEvent.click(checkbox);
    await expect(checkbox).toBeChecked();
  },
};
export const Disabled: Story = { args: { disabled: true } };
export const Invalid: Story = { args: { 'aria-invalid': true } };
