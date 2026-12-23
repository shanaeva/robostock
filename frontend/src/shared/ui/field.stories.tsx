import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { Field, FieldDescription, FieldError, FieldLabel } from './field';
import { Input } from './input';

const meta = {
  title: 'Shared/Field',
  component: Field,
  decorators: [
    (Story) => (
      <div className="w-72">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Field>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Field>
      <FieldLabel htmlFor="field-name">Название склада</FieldLabel>
      <Input id="field-name" placeholder="Например, Основной склад" />
    </Field>
  ),
};

export const WithHint: Story = {
  render: () => (
    <Field>
      <FieldLabel htmlFor="field-width">Ширина, клеток</FieldLabel>
      <Input
        id="field-width"
        type="number"
        defaultValue={20}
        aria-describedby="field-width-hint"
      />
      <FieldDescription id="field-width-hint">От 1 до 500</FieldDescription>
    </Field>
  ),
};

export const Invalid: Story = {
  render: () => (
    <Field>
      <FieldLabel htmlFor="field-invalid">Название склада</FieldLabel>
      <Input
        id="field-invalid"
        aria-invalid
        aria-describedby="field-invalid-error"
      />
      <FieldError id="field-invalid-error">Введите название склада</FieldError>
    </Field>
  ),
  play: async ({ canvas }) => {
    const input = canvas.getByRole('textbox', { name: 'Название склада' });
    await expect(input).toBeInvalid();
    await expect(input).toHaveAccessibleDescription('Введите название склада');
  },
};
