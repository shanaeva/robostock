import type { StoryObj } from '@storybook/nextjs-vite';

type PlayContext = Parameters<NonNullable<StoryObj['play']>>[0];
type StoryUserEvent = PlayContext['userEvent'];

export const demoPauseMs = 600;

export function demoPlayback(
  { globals, userEvent }: Pick<PlayContext, 'globals' | 'userEvent'>,
  { pauseAfterActions = true } = {},
) {
  const enabled = globals.demoPacing === 'on';

  async function pause() {
    if (enabled) {
      await new Promise<void>((resolve) => setTimeout(resolve, demoPauseMs));
    }
  }

  if (!enabled) {
    return { userEvent, pause };
  }

  const typing = userEvent.setup({ delay: 100 });

  if (!pauseAfterActions) {
    return { userEvent: { ...userEvent, type: typing.type }, pause };
  }

  function pauseAfter<Args extends unknown[], Result>(
    action: (...args: Args) => Promise<Result>,
  ) {
    return async (...args: Args) => {
      const result = await action(...args);
      await pause();

      return result;
    };
  }

  return {
    userEvent: {
      ...userEvent,
      type: pauseAfter(typing.type),
      click: pauseAfter(userEvent.click),
      keyboard: pauseAfter(userEvent.keyboard),
      tab: pauseAfter(userEvent.tab),
    } satisfies StoryUserEvent,
    pause,
  };
}
