import { readFileSync } from 'node:fs';

// Approval only: the MCP connection and credentials remain user-local.
try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const settings = JSON.parse(
    readFileSync(
      new URL('../../.claude/settings.json', import.meta.url),
      'utf8',
    ),
  );
  const supported = new Set([
    'mcp__penpot__export_shape',
    'mcp__penpot__high_level_overview',
    'mcp__penpot__penpot_api_info',
  ]);

  if (
    event.hook_event_name === 'PermissionRequest' &&
    supported.has(event.tool_name) &&
    settings.permissions?.allow?.includes(event.tool_name)
  ) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PermissionRequest',
          decision: { behavior: 'allow' },
        },
      }),
    );
  }
} catch {
  // Invalid input or missing policy must leave normal approval in place.
  process.stderr.write('Penpot approval unavailable; use normal approval.\n');
  process.exitCode = 1;
}
