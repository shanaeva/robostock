import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Reuse the repository's Claude deny patterns rather than maintaining a second policy.
export function deniedCommand(command, rules) {
  return rules.find((rule) => {
    if (!rule.startsWith('Bash(') || !rule.endsWith(')')) {
      return false;
    }

    const pattern = rule.slice(5, -1);
    const expression = pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^\\n]*');

    // Check each shell line/compound-command boundary as well as a plain command.
    return new RegExp(
      `(?:^|[;&|\\n]\\s*)${expression}(?:$|[;&|\\n])`,
      'm',
    ).test(command);
  });
}

export async function main() {
  let input = '';

  for await (const chunk of process.stdin) {
    input += chunk;
  }

  const event = JSON.parse(input);
  const command = event.tool_input?.command ?? event.tool_input?.cmd;

  if (typeof command !== 'string') {
    return;
  }

  const settings = JSON.parse(
    readFileSync(
      new URL('../../.claude/settings.json', import.meta.url),
      'utf8',
    ),
  );
  const rule = deniedCommand(command, settings.permissions?.deny ?? []);

  if (rule) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `Blocked by the shared repository rule: ${rule}`,
        },
      }),
    );
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(() => {
    process.stderr.write('Cannot validate repository command restrictions.\n');
    process.exitCode = 2;
  });
}
