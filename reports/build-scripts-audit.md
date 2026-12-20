# Build & Deploy Scripts Compatibility Audit

- **Generated:** 2026-12-20T12:40:52.264Z
- **Specification:** [docs/build-scripts.md](../docs/build-scripts.md)
- **Repositories Audited:** 79 (7 parent repos, 72 leaf repos)
- **Average Compliance Score:** **100%**

## Summary

| Metric | Count | Share |
| :--- | ---: | ---: |
| ✅ Compliant | 79 | 100% |
| 🟠 Partial | 0 | 0% |
| ❌ Non-Compliant | 0 | 0% |
| ⚪ Uninitialized | 0 | 0% |
| Root `fixup.sh` present | 79 | 100% |
| Root `validate.sh` present | 79 | 100% |
| Root `deploy.sh` present | 79 | 100% |
| Repos with legacy/misplaced scripts | 10 | 13% |

## Compliance by Group

| Group | Repos | Compliant | Partial | Non-Compliant | Avg Score |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `acharneski` | 1 | 1 | 0 | 0 | 100% |
| `blog.simiacryptus.com` | 2 | 2 | 0 | 0 | 99% |
| `essays` | 1 | 1 | 0 | 0 | 100% |
| `Games` | 27 | 27 | 0 | 0 | 100% |
| `Math` | 22 | 22 | 0 | 0 | 100% |
| `QQN` | 6 | 6 | 0 | 0 | 100% |
| `root` | 1 | 1 | 0 | 0 | 98% |
| `simiacrypt.us` | 1 | 1 | 0 | 0 | 100% |
| `simiacryptus.github` | 1 | 1 | 0 | 0 | 100% |
| `Tools` | 17 | 17 | 0 | 0 | 100% |

## Parent Projects (Recursion & `--no-recurse` Required)

| Repository | Children | Status | Score | `fixup.sh` | `validate.sh` | `deploy.sh` | Legacy Scripts |
| :--- | ---: | :--- | ---: | :---: | :---: | :---: | :--- |
| `.` | 13 | compliant | 98% | ✅ | ⚠️ | ✅ | `scripts/deploy-all.sh`, `scripts/build-all.sh`, `scripts/validate-all.sh` |
| `blog.simiacryptus.com` | 1 | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games` | 26 | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Math` | 21 | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `QQN/qqn-llm` | 1 | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools` | 12 | compliant | 100% | ✅ | ✅ | ✅ | `deploy-all.sh`, `scripts/deploy.sh` |
| `Tools/tools/git-tools` | 4 | compliant | 100% | ✅ | ✅ | ✅ | — |

## All Repositories Matrix

| Repository | Role | Ecosystem | Status | Score | `fixup.sh` | `validate.sh` | `deploy.sh` | Legacy Scripts |
| :--- | :---: | :--- | :--- | ---: | :---: | :---: | :---: | :--- |
| `.` | parent (13) | node | compliant | 98% | ✅ | ⚠️ | ✅ | `scripts/deploy-all.sh`, `scripts/build-all.sh`, `scripts/validate-all.sh` |
| `acharneski` | leaf | — | compliant | 100% | ✅ | ✅ | ✅ | — |
| `blog.simiacryptus.com` | parent (1) | hugo | compliant | 100% | ✅ | ✅ | ✅ | — |
| `blog.simiacryptus.com/themes/mainroad` | leaf | node | compliant | 97% | ✅ | ⚠️ | ✅ | — |
| `essays` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Games` | parent (26) | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Games/games/0x800` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/3d-checkers` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/angry-cannons` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/aol` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/arithmatic-dynamics` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/bridges` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/chromatic-balls` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/chromatic-breakout` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/chromatic-dash` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/chromatic-invaders` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/chromatic-tetris` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/gemdoku` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/iso-match` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/marching-orders` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/mineminer` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/number-crush` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/spacelike-knots` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/squirrely` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/stereo-arcade` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/tic-tac-mole` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/tomb-crawler` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/troggle` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/vocal_parkour` | leaf | node | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/wheres-wordy` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/wordsearch` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Games/games/xmas-cookies` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math` | parent (21) | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `Math/essays/NAM` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/nam-calculator` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/optimization-mechanics` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/PI_RCC` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/primegen` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/QQN-Visuals` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/RCC` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/essays/TEL` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/dihedral` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/geometric-entropy` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/gravitic-portals` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/gravity` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/irrational_lattice` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/layered_ca` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/magnet-lattice` | leaf | node, pnpm, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/mesh` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/number-circuits` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/penrose-demo` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/pentagon` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/pid-ca` | leaf | static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Math/experiments/slingshot-field` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `QQN/qqn-jax` | leaf | python | compliant | 100% | ✅ | ✅ | ✅ | `build.sh` |
| `QQN/qqn-llm` | parent (1) | node, python | compliant | 100% | ✅ | ✅ | ✅ | — |
| `QQN/qqn-llm/qqn-jax` | leaf | python | compliant | 100% | ✅ | ✅ | ✅ | `build.sh` |
| `QQN/qqn-optimizer` | leaf | rust | compliant | 100% | ✅ | ✅ | ✅ | — |
| `QQN/qqn-tf` | leaf | python | compliant | 100% | ✅ | ✅ | ✅ | `build.sh` |
| `QQN/qqn-torch` | leaf | python | compliant | 100% | ✅ | ✅ | ✅ | `build.sh` |
| `simiacrypt.us` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `scripts/deploy.sh` |
| `simiacryptus.github` | leaf | — | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools` | parent (12) | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | `deploy-all.sh`, `scripts/deploy.sh` |
| `Tools/tools/DataCalculator` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/entropy-codec` | leaf | rust | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/git-tools` | parent (4) | — | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/git-tools/git-fs-watcher` | leaf | rust | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/git-tools/git-untangle` | leaf | rust | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/git-tools/gitscope` | leaf | node, rust, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/git-tools/pgit` | leaf | rust | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/img-pgp` | leaf | rust | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/interview` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/Markdown2` | leaf | node | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/password-entropy` | leaf | node, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/point-cad` | leaf | node | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/Rotor` | leaf | node | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/RTS` | leaf | node | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/site-doctor` | leaf | node, rust, static-web | compliant | 100% | ✅ | ✅ | ✅ | — |
| `Tools/tools/tartlet` | leaf | node, pnpm | compliant | 100% | ✅ | ✅ | ✅ | — |

