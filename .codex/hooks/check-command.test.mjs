import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deniedCommand } from './check-command.mjs';

const rules = JSON.parse(
  readFileSync(new URL('../../.claude/settings.json', import.meta.url), 'utf8'),
).permissions.deny;

test('preserves Claude command denies including intervening arguments', () => {
  for (const command of [
    'git push origin main',
    'git -C frontend push origin HEAD',
    'git reset --hard HEAD',
    'docker compose down -v',
    'docker compose -f compose.yaml down --volumes',
    'git commit -m "message" --no-verify',
    'git commit -m "message" -n',
    'git status && git push origin main',
  ]) {
    assert.ok(deniedCommand(command, rules), command);
  }
});

test('allows normal checks and commits with hooks', () => {
  for (const command of [
    'git status --short',
    'pnpm --filter frontend test',
    'pnpm --filter backend typecheck',
    'git commit -m "fix(fe): [ROBO-46] align configuration"',
    'docker compose up -d --wait',
  ]) {
    assert.equal(deniedCommand(command, rules), undefined, command);
  }
});
