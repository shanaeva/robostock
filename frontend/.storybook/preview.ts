import type { composeStories } from '@storybook/nextjs-vite';
import { sb } from 'storybook/test';
import '../src/app/styles/globals.css';

sb.mock(import('../src/shared/api/client.ts'), { spy: true });

const preview = {
  tags: ['autodocs'],
  initialGlobals: { demoPacing: 'off' },
  globalTypes: {
    demoPacing: {
      description: 'Скорость воспроизведения интерактивных сценариев',
    },
  },
  parameters: {
    layout: 'centered',
    a11y: { test: 'error' },
  },
} satisfies NonNullable<Parameters<typeof composeStories>[1]>;

export default preview;
