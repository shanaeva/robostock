import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
  copyFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { formatTargets, patchPaths } from './format-patch.mjs';

const patch = (...paths) =>
  `*** Begin Patch\n${paths.map((path) => `*** Update File: ${path}\n@@\n-old\n+new`).join('\n')}\n*** End Patch`;

test('real hook formats an edited file without touching unrelated files', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'robostock-hook-integration-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.codex/hooks'), { recursive: true });
  mkdirSync(join(root, 'node_modules'));
  mkdirSync(join(root, 'frontend'));
  const source = fileURLToPath(new URL('./format-patch.mjs', import.meta.url));
  const hook = join(root, '.codex/hooks/format-patch.mjs');
  copyFileSync(source, hook);
  symlinkSync(
    fileURLToPath(new URL('../../node_modules/prettier', import.meta.url)),
    join(root, 'node_modules/prettier'),
  );
  const unformatted = 'const value={hello:1}';
  writeFileSync(join(root, 'edited.js'), unformatted);
  writeFileSync(join(root, 'unrelated.js'), unformatted);
  execFileSync(process.execPath, [hook], {
    cwd: join(root, 'frontend'),
    input: JSON.stringify({
      tool_name: 'apply_patch',
      cwd: join(root, 'frontend'),
      tool_input: { command: patch('../edited.js') },
    }),
  });
  assert.equal(
    readFileSync(join(root, 'edited.js'), 'utf8'),
    'const value = { hello: 1 };\n',
  );
  assert.equal(readFileSync(join(root, 'unrelated.js'), 'utf8'), unformatted);
});

test('extracts edits/additions/moves, not deletions or text inside a diff', () => {
  assert.deepEqual(
    patchPaths(
      '*** Begin Patch\n*** Add File: a.js\n+*** Update File: fake.js\n*** Update File: b.js\n*** Move to: c.js\n*** Delete File: d.js\n*** End Patch',
    ),
    ['a.js', 'b.js', 'c.js'],
  );
  assert.deepEqual(patchPaths('echo hello'), []);
  assert.deepEqual(patchPaths(undefined), []);
});

test('formats only existing regular files inside the repository', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'robostock-format-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'frontend'));
  mkdirSync(join(root, 'backend/src/generated'), { recursive: true });
  for (const file of [
    'file with spaces.js',
    'unrelated.js',
    '.env.local',
    'pnpm-lock.yaml',
    'backend/src/generated/client.js',
  ]) {
    writeFileSync(join(root, file), 'fixture');
  }
  symlinkSync(join(root, 'unrelated.js'), join(root, 'link.js'));
  const command = patch(
    '../file with spaces.js',
    '../file with spaces.js',
    '../unavailable.js',
    '../../outside.js',
    '../.env.local',
    '../pnpm-lock.yaml',
    '../backend/src/generated/client.js',
    '../link.js',
    '.',
  );
  assert.deepEqual(formatTargets(command, join(root, 'frontend'), root), [
    join(root, 'file with spaces.js'),
  ]);
});

test('does not follow a symlinked directory outside the repository', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'robostock-format-link-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'actual'));
  writeFileSync(join(root, 'actual/file.js'), 'fixture');
  symlinkSync(join(root, 'actual'), join(root, 'alias'));
  assert.deepEqual(formatTargets(patch('alias/file.js'), root, root), []);
});
