# Build & Deploy Scripts Compatibility Audit

- **Generated:** 2026-12-20T14:41:06.076Z
- **Specification:** [docs/build-scripts.md](../docs/build-scripts.md)
- **Repositories Audited:** 6 (6 parent repos, 0 leaf repos)
- **Average Compliance Score:** **100%**

## Summary

| Metric | Count | Share |
| :--- | ---: | ---: |
| ✅ Compliant | 6 | 100% |
| 🟠 Partial | 0 | 0% |
| ❌ Non-Compliant | 0 | 0% |
| ⚪ Uninitialized | 0 | 0% |
| Root `fixup.sh` present | 6 | 100% |
| Root `validate.sh` present | 6 | 100% |
| Root `deploy.sh` present | 6 | 100% |
| Repos with legacy/misplaced scripts | 4 | 67% |

## Compliance by Group

| Group | Repos | Compliant | Partial | Non-Compliant | Avg Score |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `blog.simiacryptus.com` | 1 | 1 | 0 | 0 | 100% |
| `Games` | 1 | 1 | 0 | 0 | 100% |
| `Math` | 1 | 1 | 0 | 0 | 100% |
| `root` | 1 | 1 | 0 | 0 | 98% |
| `Tools` | 2 | 2 | 0 | 0 | 100% |

## Parent Projects (Recursion & `--no-recurse` Required)

| Repository | Children | Status | Score | `fixup.sh` | `validate.sh` | `deploy.sh` | Legacy Scripts |
| :--- | ---: | :--- | ---: | :---: | :---: | :---: | :--- |
| `.` | 8 | compliant | 98% | ⚠️ | ⚠️ | ✅ | `scripts/deploy-all.sh`, `scripts/build-all.sh`, `scripts/validate-all.sh` |
| `blog.simiacryptus.com` | 1 | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games` | 26 | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Math` | 21 | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Tools` | 12 | compliant | 100% | ✅ | ✅ | ✅ | `deploy-all.sh`, `scripts/deploy.sh` |
| `Tools/tools/git-tools` | 4 | compliant | 100% | ✅ | ✅ | ✅ | — |

## All Repositories Matrix

| Repository | Role | Ecosystem | Status | Score | `fixup.sh` | `validate.sh` | `deploy.sh` | Legacy Scripts |
| :--- | :---: | :--- | :--- | ---: | :---: | :---: | :---: | :--- |
| `.` | parent (8) | node | compliant | 98% | ⚠️ | ⚠️ | ✅ | `scripts/deploy-all.sh`, `scripts/build-all.sh`, `scripts/validate-all.sh` |
| `blog.simiacryptus.com` | parent (1) | hugo | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games` | parent (26) | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Math` | parent (21) | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Tools` | parent (12) | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `deploy-all.sh`, `scripts/deploy.sh` |
| `Tools/tools/git-tools` | parent (4) | — | compliant | 100% | ✅ | ✅ | ✅ | — |

