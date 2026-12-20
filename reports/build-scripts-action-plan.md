# Build & Deploy Scripts — Actionable Remediation Plan

> Distilled from `reports/build-scripts-audit.json` (2026-12-20T12:40:52.264Z) · Scope: all repositories · Spec: [docs/build-scripts.md](../docs/build-scripts.md)

## At a Glance

- **79/79** repositories compliant (**0** need action).
- **P1 — 0 parent repo(s)** need recursive `fixup.sh`, `validate.sh`, `deploy.sh` with `--no-recurse`.
- **P2 — 0 leaf repo(s)** already have a root `deploy.sh` that needs spec fixes + `fixup.sh`/`validate.sh`.
- **P3 — 0 leaf repo(s)** have legacy scripts (`scripts/deploy.sh`, `build.sh`) ready to migrate to root.
- **P4 — 0 leaf repo(s)** have no build scripts yet (batch-fixable by ecosystem template).

All repositories in scope are fully compliant.
