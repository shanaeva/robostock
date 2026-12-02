import type { composeStories } from '@storybook/nextjs-vite';
import '../src/app/styles/globals.css';

const preview = {
  tags: ['autodocs'],
  parameters: { layout: 'centered' },
} satisfies NonNullable<Parameters<typeof composeStories>[1]>;

export default preview;
