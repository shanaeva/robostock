---
description: Draft a PR title and description from the current branch using the repo template
argument-hint: [ROBO-ID]
allowed-tools: Bash(git log:*), Bash(git diff:*), Bash(git branch:*), Bash(git status:*), Bash(git show:*), Read
---

Draft a pull request title and description for the current branch. Do not push, commit, or create the PR.

## Context

- Branch: !`git branch --show-current`
- Commits vs origin/main: !`git log origin/main..HEAD --format='%h %s'`
- Changed files: !`git diff origin/main...HEAD --stat`
- Template: !`git show HEAD:.github/pull_request_template.md`

## Rules

0. The base is `origin/main` as last fetched. If the commit list contains commits unrelated to this branch (for example already merged work), stop and ask the user to run `git fetch origin main`, then rerun the command.
1. Fill the template above exactly: keep its section order and headings. Write in English.
2. Task ID: use `$ARGUMENTS` if given; otherwise take `ROBO-<ID>` from the branch name or commit messages. If none found, ask the user. Never invent one.
3. Title format: `[FE] ROBO-<ID> <description>` or `[BE] ROBO-<ID> <description>`. Choose by changed paths (`frontend/` → FE, `backend/` → BE). If both or neither, pick the closest and say so.
4. YouTrack link: `https://robostock.youtrack.cloud/issue/ROBO-<ID>`.
5. Description: what was done and why, 1-3 sentences. Base it on the diff, not only on commit messages. Read changed files if the diff stat is not enough.
6. Changes: one bullet per meaningful change. No file-by-file dump.
7. Testing: tick a box only if the check was actually run in this session. Otherwise leave it unticked and tell the user which ones to verify.
8. Screenshots: keep the section; write `N/A` unless the change is UI.
9. Mention any dependency added in `package.json`.
10. Output the title and the body in separate fenced markdown blocks, ready to paste.
