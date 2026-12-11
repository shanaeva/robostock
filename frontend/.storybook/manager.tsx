import React from 'react';
import { ToggleButton } from 'storybook/internal/components';
import { addons, types, useGlobals } from 'storybook/manager-api';
import { demoPauseMs } from './demo-playback';

function DemoPacingTool() {
  const [globals, updateGlobals] = useGlobals();
  const enabled = globals.demoPacing === 'on';

  return (
    <ToggleButton
      ariaLabel="Демопаузы"
      tooltip={`Паузы между действиями · ${demoPauseMs} мс`}
      pressed={enabled}
      variant="ghost"
      onClick={() => updateGlobals({ demoPacing: enabled ? 'off' : 'on' })}
    >
      Демопаузы
    </ToggleButton>
  );
}

addons.register('robostock/demo-pacing', () => {
  addons.add('robostock/demo-pacing/tool', {
    type: types.TOOL,
    title: 'Демопаузы',
    match: ({ viewMode }) => viewMode === 'story',
    render: DemoPacingTool,
  });
});
