import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('./approve-penpot.mjs', import.meta.url));
const hooks = JSON.parse(
  readFileSync(new URL('../hooks.json', import.meta.url), 'utf8'),
);
const matcher = new RegExp(hooks.hooks.PermissionRequest[0].matcher);

function run(toolName, eventName = 'PermissionRequest') {
  return spawnSync(process.execPath, [script], {
    input: JSON.stringify({ hook_event_name: eventName, tool_name: toolName }),
    encoding: 'utf8',
  });
}

test('approves exactly the three shared Penpot tools', () => {
  for (const name of [
    'export_shape',
    'high_level_overview',
    'penpot_api_info',
  ]) {
    const tool = `mcp__penpot__${name}`;
    assert.ok(matcher.test(tool));
    const result = run(tool);
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'allow' },
      },
    });
  }
});

test('leaves other tools and events to normal approval', () => {
  for (const tool of [
    'mcp__penpot__execute_code',
    'mcp__other__export_shape',
    'mcp__penpot__export_shape_extra',
    'Bash',
    '',
  ]) {
    assert.equal(matcher.test(tool), false);
    const result = run(tool);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  }
  assert.equal(run('mcp__penpot__export_shape', 'PreToolUse').stdout, '');
});

test('malformed input does not grant approval', () => {
  const result = spawnSync(process.execPath, [script], {
    input: '{',
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
});
