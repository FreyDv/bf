# AGENTS.md - agent and contributor guide

The entry point for coding agents (Claude Code through the thin `CLAUDE.md` router, Cursor, Codex and others
directly) and for humans. Read it first. Conventions live here; other files link here instead of restating.

## Documentation hierarchy (altitude - highest wins)

```
docs/PRINCIPLES.md -> ADR / BDR (accepted decisions, docs/decision-records/)
  -> specs/<capability> (behavior) + docs/ARCHITECTURE.md (structure)
    -> conventions (this file, .claude/rules/, .claude/skills/)
      -> code
```

Behavior = the [capability specs](specs/). Why = [ADR / BDR](docs/decision-records/). Structure =
[ARCHITECTURE.md](docs/ARCHITECTURE.md). There is no TDR stream.

## Project

- What and for whom: [PRODUCT.md](docs/PRODUCT.md), [personas.md](docs/personas.md).
- State: clean slate since 2026-11-05 (ADR-001). Stack chosen (ADR-007..033). Two products (ADR-008): pastries -
  `malfe` and `malbe` at `malinina.ca` - and checkpoints - `cpfe` and `cpbe` at `cp.malinina.ca` (ADR-027), each
  backend with its own database (`mal`, `cp`, ADR-018) and Debezium CDC (ADR-021), in the `malinina` cluster; no
  business capability is specified or built yet (first spec: SPEC-1; checkpoints' business frame: CP-1, both in
  [`docs/backlog.md`](docs/backlog.md)).
- The old prototype is in the git history of `main` (last commit `7c7928a`); it is not a source of rules (ADR-001).
- This repo follows [repository-standards](https://repositorystandards.com): rules in [`SPEC.md`](SPEC.md),
  `.standards-version` is a bookmark (the target is always the latest), `node scripts/self-verify.mjs` checks it
  ([self-verify.md](docs/standards/vendor/repository-standards-core/method/self-verify.md)).

## Two bodies of binding rules

1. **Repository Standards** - how the repository is run (specs, decision records, backlog, discovery, guards, the
   spec loop): `SPEC.md`, summary in [`.claude/rules/repository-standards.md`](.claude/rules/repository-standards.md).
2. **Domain-Driven Hexagon** - how every backend is built:
   [`.claude/rules/architecture-rules.md`](.claude/rules/architecture-rules.md) and the session protocol
   [`.claude/rules/ai-protocol.md`](.claude/rules/ai-protocol.md), loaded in every session; every plan and
   implementation MUST follow them without deviation (ADR-002). Why: [rationale.md](docs/standards/domain-driven-hexagon/rationale.md);
   source -> rule IDs: [traceability.md](docs/standards/domain-driven-hexagon/traceability.md).

## Architecture protocol (binding, summary - the rules are in the two files above)

- Read `architecture-rules.md` and the module's capability spec before planning backend code (AIP-1).
- Every plan carries `## Architecture conformance` (AIP-2); without it the plan is not implemented.
- Inside-out, one slice at a time (AIP-3); cite rule IDs in plans, reviews and PRs.
- A conflict with a rule is a stop: name the rule, propose the ADR, wait (AIP-1, AIP-4). Never deviate silently.
- Boundary check (ENF-1, ADR-013): `pnpm deps`, config `.dependency-cruiser.mjs`, CI step `Architecture boundaries`.
  A violation is fixed in the code, never in the config.
- List queries with a filter: [`.claude/rules/query-filter-rules.md`](.claude/rules/query-filter-rules.md) (ADR-014).
- Skills: `ddd-plan-module` (plan), `ddd-new-use-case` (one slice), `ddd-review` (review).

## Repo map

| Path | Purpose |
|------|---------|
| `apps/malbe`, `apps/cpbe` | backends of the two products: NestJS modular monoliths (ADR-009), only business modules and an entry point; the shell is in the shell packages (ADR-008 item 7) |
| `apps/malfe`, `apps/cpfe` | frontends of the two products: Next.js (ADR-010), only pages and the thin files Next looks for in place; the shell is in the frontend shell packages (ADR-008 item 8) |
| `packages/migrate/migrations/`, `apps/<backend>/migrations/` | platform migrations every database applies first, then each backend's own: drizzle-kit journal, `*.nTx.sql`, `repeatable/`; `apps/<backend>/scripts/` hands the backend's directory to the runner of `@bf/migrate` (ADR-019) |
| `packages/` | `config`, `contracts` (ADR-012), `kernel` (ADR-013), `query-filter` (ADR-014), `test-db` (ADR-015), `db-utils` (ADR-018); the backend shell `nest-bootstrap`, `logging` (ADR-016), `health` (ADR-026), `database`, `command-bus` (ADR-020), `migrate` (ADR-019) (ADR-008 item 7); the frontend shell `next-csp` (ADR-011), `next-health` (ADR-026), `next-config` (ADR-008 item 8) |
| `database/schema/` | DDL of each persistence model with its `-- pair:`: `platform/`, `<backend>/` (R24, ADR-019) |
| `compose.yaml`, `deploy/local/` | local environment (ADR-029) |
| `deploy/` | `charts/app`, `apps/<app>`, `argocd/` Applications, `debezium/`, `nats-streams/`, `monitoring/`, `volumes/`, `sealed-secrets/` (ADR-026); `auth0/actions/` - the Auth0 Actions, deployed to the tenant through the Auth0 MCP (ADR-031) |
| `specs/` | capability specs and `capability-map.json` (R8-R11); empty until the first capability |
| `docs/` | product, personas, architecture, principles, records, backlog, discovery, ideas, runbooks, standards: [docs/README.md](docs/README.md) |
| `.claude/rules/` | always-loaded binding rules |
| `.claude/skills/`, `.claude/workflows/` | the standard's 21 lifecycle skills, `ddd-*` (3), `backlog-burndown` and its workflows |
| `.claude/hooks/`, `.claude/settings.json` | agent guards (remote-DB writes, force-push, CI secrets, elicitation) and permissions (ADR-005) |
| `package.json`, `turbo.json`, `lefthook.yml`, `.dependency-cruiser.mjs` | workspace, task graph, pre-commit, boundary check (ADR-008, ADR-024, ADR-013) |
| `scripts/` | the standard's guards (`*.mjs`), spec engine, repo scripts in TypeScript (`*.ts`) |
| `.github/workflows/` | `ci`, `spec-guard`, `gitleaks`, `standards-update-watch`, `cache-check`, `image-pins`, `ghcr-retention` |

## Commands

```bash
nvm use                                  # Node from .nvmrc (the guards need it)
node scripts/self-verify.mjs             # drift against the standard
node scripts/spec-structure.mjs --block && node scripts/spec-guard.mjs --audit --block
node scripts/decision-records-check.mjs --block
bash scripts/verifyAgentGuards.sh        # after any change under .claude/hooks/

pnpm install                             # exact pins, 7-day cooldown (ADR-006)
pnpm build | lint | typecheck | test     # turbo over all packages (ADR-008)
pnpm format | format:check               # prettier on apps/, packages/, root config and scripts/*.ts
pnpm deps | deps:test                    # boundary check; its rules on violating fixtures (run after editing the config)
pnpm contracts:generate | contracts:check   # packages/contracts/src/generated/<backend>/server.ts, one per backend (ADR-012); commit it; check after touching a router or DTO
pnpm contracts:typecheck                 # contracts and frontends after a DTO-only change (ADR-012 items 12, 13)

pnpm local:up | local:cdc | local:down | local:reset   # docker compose: Postgres, NATS + streams; Debezium with local:cdc (ADR-029)
pnpm test:e2e                            # against the test databases and NATS after `pnpm local:up`; one package at a time; first `pnpm db:migrate:test` migrates cp_test (ADR-015)
pnpm cdc:test:malbe | cdc:test:cpbe    # CDC delivery on mal_test / cp_test (ADR-021); after `pnpm local:up`

pnpm db:generate:<backend> --name=<name>   # malbe | cpbe | platform: migration from the persistence models; `--custom` for hand-written SQL; never edit a generated file
pnpm db:migrate:<backend>                # malbe | cpbe: platform migrations, then the backend's, against its own database (ADR-019); the cluster Job runs it on bfdb, never an agent (red flag 1)
pnpm db:schema                           # database/schema/{platform,<backend>}/*.sql; `node scripts/schema-pair.mjs --block` checks the pair
pnpm migrations:check | migrations:test  # migration rules and the runner on a clean Postgres; needs Docker (ADR-019)

pnpm charts | charts:test                # helm lint/template of every chart and Application, sealed-secret check; chart behaviour (ADR-026)
pnpm secrets:seal | secrets:seal:test    # each app's .env.production -> deploy/apps/<app>/secrets.yaml (ADR-028); kubeseal on PATH
pnpm image:check lint|secrets|vulns|affected   # hadolint, Trivy, which apps need an image; needs Docker (ADR-025)
pnpm image:pins check|bump [--dry-run]   # image digests (Dockerfiles, compose, values); node tag equals .nvmrc (ADR-025)
pnpm image:tag:test | pnpm:install:test | ghcr:retention:test | image:pins:test | contracts:typecheck:test   # script self-tests
pnpm auth0:actions:test                  # the Auth0 Actions of deploy/auth0/actions against a fake fetch (specs/customer-access)
```

- Database settings for e2e, CDC and migrations: the seven `DB_*` variables (ADR-018 item 10); locally `127.0.0.1`,
  `5432`, `mal_test` (`cp_test` for `cpbe`), `app`, `disable`, `doadmin`, `bf_local_only` (ADR-018 item 11,
  ADR-029); local databases `mal_dev`, `mal_test`, `cp_dev`, `cp_test`. CI sets them.
- Helm v4 is a local requirement for the chart commands. Toolchain for the guards:
  [prerequisites.md](docs/standards/vendor/repository-standards-core/method/prerequisites.md). Node and `jq` are
  required: without `jq` the `PreToolUse` guards deny every Bash command.

## Conventions

- **Commits:** Conventional Commits, `type(scope): imperative summary`; one commit = one logical change; small PRs;
  ASCII hyphen `-` only. **No AI or tool attribution** in commits or PR text (owner, 2026-11-05,
  [adoption-provenance](docs/adoption-provenance.md)). The `lefthook` pre-commit (`lefthook.yml`, ADR-024) runs on
  staged files; never bypass it (`--no-verify`); CI is the real gate.
- **Branch and history (R23, ADR-003):** branch off `main` and base every PR on `main`; update by rebase, never
  merge `main` in; land by **squash-merge**; never rewrite a branch someone else builds on.
- **Dependencies (R21, ADR-006):** exact versions, committed lockfile, 7-day cooldown; a new dependency needs an ADR.
- **Comments:** explain *why*, never *what*; match the file's density; delete a comment that restates the line.
  Session context goes to the plan or the spec, not the source.
- **Working language (ADR-004):** English - code, identifiers, file names, commits, PR text, CI and guard output, the
  agent instruction files (`AGENTS.md`, `CLAUDE.md`, `.claude/**`, `CONTRIBUTING.md`, `SECURITY.md`),
  `docs/standards/**`. Russian - specs, decision records, `PRODUCT.md`, personas, backlog, discovery, ideas,
  runbooks, principles, architecture. Syntax a guard reads stays English in a Russian document: the `[NEEDS ...]`
  markers, `## Clarifications`, `## Open questions`, `**Status:**`, `**Serves:**`, `**Spec tier:**`,
  `## Unreleased`, the required headings of this file, intent ids. The owner writes in Russian and is answered in
  Russian. User-facing copy is in the persona's language (the standard's default, [conventions.md](docs/conventions.md)).
- **A fact has one home (R4).** A count, version, path or command lives in one file; elsewhere link to it or declare
  the restatement in `docs/facts.json` (shape: `docs/facts.example.json`).
- **A bare record number is this repo's record** (`ADR-002` -> `docs/decision-records/`); the standard's records
  are cited as `standard ADR-014`.
- **Angle brackets** in prose mean *replace me*; inside code formatting they are notation.

## Red flags - STOP and ask the human

Agent rights and the order of decisions: ADR-005. Other records cite these flags by number - keep the numbering.

1. Writing to a remote database (DML/DDL/migrations) - deliver a `.sql` or migration file for a human to apply.
2. Contradicting an Accepted ADR **or BDR** - change the record first (an ADR in place, ADR-001 item 8; a BDR by a
   superseding record). Both streams bind.
3. Adding a new dependency, datastore, broker or paid service without an ADR.
4. A breaking schema or contract change.
5. Hardcoded secrets, committed `.env` files, keys in the repo.
6. Shipping without the decision record the change implies.
7. Force-pushing a branch someone else has pulled or based work on; deleting a remote branch.
8. Deviating from `architecture-rules.md` in any way (AIP-1).
9. Writing backend code before the stack ADR and the boundary check exist.
10. Editing a vendored standard file (anything the manifest lists as `copy`) or `docs/standards/vendor/**`.

## Workflows

- **Feature or decision:** raw discovery (meeting notes, mails, the owner's requests) -> `discovery-digest` into
  `docs/discovery/<topic>/`; never re-ask what a spec already settled (standard ADR-024). Then `/spec-specify` +
  `/spec-clarify` (one capability) -> `/spec-impact` (the ripple) -> `/spec-update` (every affected spec) -> for
  backend `ddd-plan-module` -> `/spec-plan` -> `/spec-tasks` -> `/spec-implement` (slice by slice with
  `ddd-new-use-case`) -> `/spec-reconcile` (spec == code == tests). Work comes from and returns to
  [`docs/backlog.md`](docs/backlog.md). Roles: [ways of working](docs/standards/vendor/repository-standards-core/method/ways-of-working.md);
  where things go: [taxonomy](docs/standards/vendor/repository-standards-core/method/taxonomy.md); decision forks:
  [checklist](docs/standards/vendor/repository-standards-core/method/checklist.md).
- **Stay current with the standard:** `update-to-latest`, then `node scripts/self-verify.mjs`; the snapshot under
  `docs/standards/vendor/` is refreshed in the same pass (provenance: `docs/standards/sources.md`).

## The loop runs itself (unprompted)

Do not wait to be asked: the standard's loop is **AI-led** (standard ADR-010; the clarify gate).

**First rule: check whether a skill in [`.claude/skills/`](.claude/skills/) owns the request before you act, and
check again when the work is done.** Each skill's description says which situation it is for. Three layers make
this hold, and only the last is certain - do not rely on it:

1. **A skill fires on its own** when the request matches its description.
2. **This file and `CLAUDE.md` tell you to look** - for what the descriptions miss.
3. **The guards catch the outcome regardless:** the coupling guard blocks a PR whose capability code moved without
   its spec, `pnpm deps` fails a boundary violation, the hooks refuse a remote write.

A user should never have to say "remember to use the skills"; if they must, the skill's description is the bug.

- **A feature, story or behavior change is described** -> start the loop: ask the clarify questions, record answers
  in the spec's `## Clarifications`. A deferral is an answer - record and route it, never drop it. Loop until zero
  open markers of the `[NEEDS ...` family.
- **Code changes** -> run `spec-impact`; if a capability's behavior changes, update its spec in the same PR (the
  coupling guard blocks otherwise). Backend code follows the architecture protocol above and passes the boundary
  check before it is called done.
- **Meeting notes, a transcript, a mail or a long request** -> `discovery-digest`: the essence with provenance into
  the topic's dossier under `docs/discovery/`, contradictions flagged, and whether the topic is ripe for
  `/spec-specify`. If a spec exists, route only entries newer than the dossier's `Last reconciled:` stamp through
  `/spec-clarify`.
- **A question about this repo** (what is true, why a decision went that way, whether something exists), or research
  or an explanation of how something works -> **answer from the corpus and name the file.** Corpus:
  `docs/decision-records/` (both streams bind), `specs/` (behavior), `docs/discovery/` (what was said),
  `docs/backlog.md` (what is owed), `docs/ideas/` (what was floated), `docs/standards/` (the two standards). Records
  first: an Accepted record outranks a dossier and the request (standard ADR-033); cite number and path. Search
  `docs/discovery/` in full, including entries older than the stamp (standard ADR-049). **When the corpus is silent,
  say "no record of this" and stop**, then offer the record that would close it (`add-to-backlog`, `idea-write`,
  `adr-write` / `bdr-write`).
- **Never take a spec to plan / tasks / the tracker** unless it passes the clarify gate (`Status: ready-to-develop`).
  If asked to skip ahead, show what is open instead.
- **Ask once, up front:** will the user author the technical detail, or should you propose it? Either way you propose
  and guide.
- **Work that is not this change** -> `add-to-backlog`: one row with its source, the role that must act and what
  done looks like.
- **What is the work state?** -> `show-backlog`; the state lives in the committed files.
- **A decision is made in conversation** -> `adr-write` (technical) or `bdr-write` (product) while it is fresh; who
  would overrule it decides which.
- **The repo cannot say who it is for or what it builds** -> `personas-write`, `product-write`; drafted with
  `[NEEDS REVIEW]`, confirmed by the owner.
- **The branch is ready for a PR** -> `ddd-review` (backend changes), then `pre-pr-review` before pushing: local
  checks (tests, boundary check, `node scripts/self-verify.mjs`), read the diff as if someone else wrote it, fix what
  it finds.
- **Move to a newer standard version** -> `update-to-latest`.
- **On request, explain simply** any ADR/BDR/spec in plain language, with examples anchored to `docs/personas.md` -
  the owner must never gate what they cannot read.

None of these skills waits to be invoked by name.

## Volunteer, don't wait to be asked

If a message mentions in passing (not as the main ask) something that sounds like a bug, a decision or scope creep,
and no skill clearly claims it, name it and ask: "that sounds like a bug - want me to `add-to-backlog` it, or are you
fixing it now?" Do not silently do the extra work and do not silently file nothing. A wrong guess costs one line;
silence costs the record.

## Say where you are, every minute or two

- While work runs, post **one or two sentences every 60-120 seconds**: what you are doing and what you are waiting
  on. Not a recap, not the plan again, not a menu. **Do not chain a long run of silent tool calls**: a line before
  each batch, not one per file.
- **Waiting is an update:** say what you wait on and for how long.
- **Never invent progress or report a result that has not come back** - including a subagent's findings before it
  returns. Silence is bad; fabricated progress is worse.
- A countable total earns a measured `Progress: N/M (Z%)`; otherwise `~Z% (estimate)`.
- It does not replace the answer and is not a ceremony: thirty seconds of work has nothing to report.

## What you must not do

- Never write to a remote database; never force-push or delete a remote branch; never rewrite shared history.
- Never commit a secret, a real `.env`, a private key or a token.
- Never edit a vendored standard file or `docs/standards/vendor/**`.
- Never write backend code that breaks a rule of `architecture-rules.md`; never loosen the boundary check to make a
  build pass.
- Never plan or implement against a spec with open `[NEEDS ...]` markers; never change a decision silently: an ADR
  is edited in place in the same PR as the code (ADR-001 item 8), a BDR is superseded.
- Never bump a version or add a version heading to `CHANGELOG.md`; the maintainer cuts releases (R18).
- Never claim a check passed that you did not run; "I could not verify that" is a real answer.
