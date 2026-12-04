import type { composeStories } from '@storybook/nextjs-vite';
import '../src/app/styles/globals.css';

const preview = {
  tags: ['autodocs'],
  parameters: {
    layout: 'centered',
    a11y: { test: 'error' },
  },
} satisfies NonNullable<Parameters<typeof composeStories>[1]>;

export default preview;
