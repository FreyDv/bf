# Security

**Reporting a vulnerability.** Open an issue titled `security contact` with no technical details; the owner replies
in the issue and agrees a private channel with you. Never put exploitable details in a public issue. Expect an
acknowledgment within 3 business days. GitHub private vulnerability reporting is not enabled (ADR-030 item 17).

**Scope.** This repository and whatever it deploys; third-party dependencies go to their own maintainers.

**No secrets in this repo.** Gated by gitleaks (`.github/workflows/gitleaks.yml`, `.gitleaks.toml`) and GitHub
secret scanning (ADR-030 item 2). A leaked secret is rotated, not just deleted from history.

**Baseline.** [ADR-030](docs/decision-records/adr/ADR-030-security-baseline.md) answers every axis of the standard's
security baseline. Agent writes to remote databases, force-pushes and CI secrets are blocked by
`.claude/settings.json` and the hooks in `.claude/hooks/` (ADR-005).

**Embargo.** A fix for an undisclosed vulnerability is developed in the temporary private fork of a GitHub security
advisory, never in a public branch, issue or PR. The owner lifts the embargo by publishing the advisory once the fixed
image is published (ADR-030 item 16).
