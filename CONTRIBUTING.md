# Contributing

[`AGENTS.md`](./AGENTS.md) is the guide for humans and coding agents alike: layout, commands, architecture,
conventions. Read it first; this file does not restate it.

- **Conventions** (Conventional Commits, no AI/tool attribution, ASCII hyphen): `AGENTS.md`, Conventions.
- **Branch and history** (R23, ADR-003): base every PR on `main`, update by rebase, land by squash-merge -
  `AGENTS.md`, Conventions.
- **Before a PR:** run the local checks and self-review with the `pre-pr-review` skill (`ddd-review` first for
  backend changes); fill in the PR template, including decision-record impact.
- **Hard stops** (remote-database writes, contradicting an Accepted record, secrets in the repo): `AGENTS.md`,
  Red flags; enforced by `.claude/settings.json` and the hooks in `.claude/hooks/`.
