import { demoPlayback } from '@stories/demo-playback';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useId } from 'react';
import { expect, within } from 'storybook/test';
import { Input } from './input';
import { Label } from './label';

const meta = {
  title: 'Shared/Label',
  component: Label,
  args: { children: 'Название склада' },
  render: function LabelExample(args) {
    const generatedId = useId();
    const fieldId = args.htmlFor ?? generatedId;

    return (
      <div className="grid w-64 gap-2">
        <Label {...args} htmlFor={fieldId} />
        <Input id={fieldId} />
      </div>
    );
  },
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async (context) => {
    const { canvasElement } = context;
    const { userEvent } = demoPlayback(context);
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('Название склада'));
    await expect(
      canvas.getByRole('textbox', { name: 'Название склада' }),
    ).toHaveFocus();
  },
};
