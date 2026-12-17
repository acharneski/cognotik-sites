# Cognotik Sites

Uberrepo and unified build, validation, and deployment orchestrator for the **Cognotik Web Ring** — four interconnected, local-first 3D web spaces hosted on `*.cognotik.com`.

## The Cognotik Web Ring

The four sites form a closed navigation loop:

```text
⚄ Games  →  ∑ Math  →  ⬡ Tools  →  § Essays  →  ⚄ Games
```

| Site | Glyph | Directory | Live URL | Description | Repository |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **Cognotik Games** | `⚄` | `Games/` | [games.cognotik.com](https://games.cognotik.com/) | Interactive 3D Browser Arcade | `SimiaCryptus/Games` |
| **Mathematical Explorations** | `∑` | `Math/` | [math.cognotik.com](https://math.cognotik.com/) | Living 3D Research Pinboard | `SimiaCryptus/Fun_With_Math` |
| **Cognotik Tools** | `⬡` | `Tools/` | [tools.cognotik.com](https://tools.cognotik.com/) | Local-First 3D Workbench | `SimiaCryptus/Tools` |
| **Cognotik Essays** | `§` | `essays/` | [essays.cognotik.com](https://essays.cognotik.com/) | 3D Library & Idea Constellation | `acharneski/essays` |

### Shared Web Ring Assets

Each site is deployed independently to its own S3 bucket and carries an identical copy of the shared ring widget:

- `css/cognotik-ring.css` — Theme-reactive styling using each site's `css/themes.css` semantic tokens (`--color-brand`, `--color-surface-1`, `--hud-glass`, `--hud-border`).
- `js/cognotik-ring.js` — Zero-dependency top-bar switcher (`‹ | ◎ Ring ▾ | ›`) with Previous/Next links, all-sites popover, and random sibling jumper.
- Static SEO companion/article pages (`companion/**` and `articles/**`) include a semantic `<nav class="cognotik-ring-footer">` bar in every footer and unified `Organization.sameAs` JSON-LD on each homepage.

Whenever you edit `css/cognotik-ring.css` or `js/cognotik-ring.js` in one site (default source: `Games/`), propagate it to all four sites with:

```bash
npm run sync-ring
# or specify a different source site:
node scripts/sites-cli.mjs sync-ring --from tools
```

## Quick Start

### Prerequisites

- **Node.js** `>= 20.11.0`
- Submodules initialized (`git submodule update --init --recursive`) and per-site dependencies installed (`npm install` in each site directory)
- **AWS credentials** and `aws` CLI configured for deployment (S3 sync + CloudFront invalidation)
- Optional: `CLOUDFRONT_DISTRIBUTION_ID_ESSAYS` env var (or applied `essays/terraform/`) for `essays` CloudFront invalidation

### Unified Commands

All commands run from the uberrepo root via `npm run ...`, `node scripts/sites-cli.mjs ...`, or the shell wrappers in `scripts/`:

| Command | Description |
| :--- | :--- |
| `npm run status` | Show git branch, dirty count, CloudFront target, and web-ring asset parity across all 4 sites |
| `npm run sync-ring` | Sync canonical `css/cognotik-ring.css` and `js/cognotik-ring.js` across all 4 sites |
| `npm run build` | Build manifests, apply SEO/game-bar tags, regenerate static companion/essay pages, feeds, and sitemaps |
| `npm run build:parallel` | Same as `build`, running all 4 sites concurrently |
| `npm run validate` | Check web-ring integrity (byte-for-byte parity, mounts, JSON-LD, footer links) + per-site checks & linters |
| `npm run validate:full` | Run web-ring integrity check plus each site's full `npm run validate` suite |
| `npm run deploy:dry` | Run `build` + `validate` and print the S3 sync & CloudFront invalidation plan without touching AWS |
| `npm run deploy` | Full production pipeline: `build` → `validate` → `s3-sync --prune` → CloudFront invalidation |

Per-site shortcuts are also available: `build:games`, `build:math`, `build:tools`, `build:essays`, `validate:games`, `deploy:essays`, etc.

### CLI Options & Shell Wrappers

```bash
# Target a subset of sites
node scripts/sites-cli.mjs build games tools
./scripts/validate-all.sh --sites math,essays --continue-on-error

# Deploy without pruning or without CloudFront invalidation
./scripts/deploy-all.sh essays --no-prune --no-invalidate

# Deploy already-built and validated sites
./scripts/deploy-all.sh --skip-build --skip-validate

# Show all flags
node scripts/sites-cli.mjs --help
```

## Repository Layout

```text
cognotik-sites/
├── package.json              # Root orchestrator npm scripts
├── scripts/
│   ├── sites.mjs             # Canonical 4-site registry (buckets, CloudFront IDs, build/validate steps)
│   ├── sites-cli.mjs         # Unified Node.js CLI (status, sync-ring, build, validate, deploy)
│   ├── build-all.sh          # Wrapper → sites-cli.mjs build
│   ├── validate-all.sh       # Wrapper → sites-cli.mjs validate
│   └── deploy-all.sh         # Wrapper → sites-cli.mjs deploy
├── Games/                    # games.cognotik.com (submodule)
├── Math/                     # math.cognotik.com (submodule)
├── Tools/                    # tools.cognotik.com (submodule)
├── essays/                   # essays.cognotik.com (submodule)
├── simiacrypt.us/            # Hub site (Next.js submodule)
├── blog.simiacryptus.com/    # Blog (Hugo submodule)
└── QQN/                      # QQN research submodules
```
