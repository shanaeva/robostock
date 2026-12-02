import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ComponentProps, useId } from 'react';
import { Input } from './input';
import { Label } from './label';

function InputExample({
  error,
  ...args
}: ComponentProps<typeof Input> & { error?: string }) {
  const generatedId = useId();
  const fieldId = args.id ?? generatedId;
  const errorId = error ? `${fieldId}-error` : args['aria-describedby'];

  return (
    <div className="grid w-64 gap-2">
      <Label htmlFor={fieldId}>Название склада</Label>
      <Input {...args} id={fieldId} aria-describedby={errorId} />
      {error && (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const meta = {
  title: 'Shared/Input',
  component: Input,
  args: { placeholder: 'Например, Центральный' },
  render: (args) => <InputExample {...args} />,
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Filled: Story = { args: { defaultValue: 'Центральный' } };
export const Disabled: Story = { args: { disabled: true } };

export const Invalid: Story = {
  args: { 'aria-invalid': true },
  render: (args) => <InputExample {...args} error="Введите название склада" />,
};
