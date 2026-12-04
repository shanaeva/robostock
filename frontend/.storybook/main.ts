import tailwindcss from '@tailwindcss/vite';
import type { StorybookConfig } from '@storybook/nextjs-vite';
import { mergeConfig } from 'vite';

const config: StorybookConfig = {
  framework: '@storybook/nextjs-vite',
  stories: ['../src/shared/**/*.stories.tsx'],
  addons: [
    '@storybook/addon-docs',
    '@storybook/addon-vitest',
    '@storybook/addon-a11y',
    '@chromatic-com/storybook',
  ],
  viteFinal: (config) =>
    mergeConfig(config, {
      plugins: [tailwindcss()],
      server: { watch: { ignored: ['**/coverage/storybook/**'] } },
    }),
};

export default config;
