import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export function patchPaths(command) {
  if (typeof command !== 'string' || !command.startsWith('*** Begin Patch\n')) {
    return [];
  }

  return [
    ...command.matchAll(/^\*\*\* (?:Add File|Update File|Move to): (.+)$/gm),
  ].map((match) => match[1]);
}

export function formatTargets(command, cwd, root) {
  return [
    ...new Set(patchPaths(command).map((path) => resolve(cwd, path))),
  ].filter((path) => {
    const local = relative(root, path);
    const segments = local.split(sep);

    if (isAbsolute(local) || segments[0] === '..' || !local) {
      return false;
    }

    if (
      segments.some(
        (part) =>
          part.startsWith('.env') || ['.git', 'node_modules'].includes(part),
      ) ||
      local === 'pnpm-lock.yaml' ||
      local === 'frontend/public/mockServiceWorker.js' ||
      local.startsWith(`backend/src/generated${sep}`)
    ) {
      return false;
    }

    return (
      existsSync(path) &&
      lstatSync(path).isFile() &&
      realpathSync(path) === path
    );
  });
}

export async function main() {
  let input = '';

  for await (const chunk of process.stdin) {
    input += chunk;
  }

  const event = JSON.parse(input);

  if (event.tool_name !== 'apply_patch') {
    return;
  }

  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const targets = formatTargets(
    event.tool_input?.command,
    event.cwd ?? root,
    root,
  );

  if (!targets.length) {
    return;
  }

  execFileSync(
    process.execPath,
    [
      resolve(root, 'node_modules/prettier/bin/prettier.cjs'),
      '--write',
      '--ignore-unknown',
      '--',
      ...targets,
    ],
    {
      cwd: root,
      timeout: 25000,
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(() => {
    // Avoid echoing file contents or tool payloads in formatter diagnostics.
    process.stderr.write(
      'RoboStock formatter failed; run Prettier on the edited files.\n',
    );
    process.exitCode = 1;
  });
}
