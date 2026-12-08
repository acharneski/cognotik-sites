---
name: themecad-game-themes
description: >-
  Use this skill when integrating ThemeCAD perceptual OKLab/OKLCH color themes
  into a browser game project (new or existing). Covers fetching the zero-dep
  ThemeCAD CLI, authoring constraint-solved `.themecad.js` palettes, generating
  `tokens.css` / `themes.js` / optional `theme-paths.js`, wiring DOM + Canvas
  rendering and a dynamic swatch theme picker, optionally driving live
  gameplay-reactive color interpolation, and verifying contrast and theming with
  Playwright.
---

# ThemeCAD Game Themes Integration

Integrate [ThemeCAD](https://pcad.cognotik.com/onboarding.html) perceptual
OKLab/OKLCH color themes into any browser game project in `Games/games/<game>/`,
following the production architecture in `games/chromatic-breakout/`.

Supports two integration tiers:

- **Tier 1 — Static Extensible Theme Collection (every game):** Constraint-solved
  `tokens.css` + `themes.js`, zero stray color literals across DOM/CSS/Canvas,
  and an extensible swatch-chip theme switcher persisted in `localStorage`.
- **Tier 2 — Live Gameplay-Reactive Color Graph (optional, Chromatic Breakout
  pattern):** Continuous polar-OKLCH interpolation between same-polarity solved
  themes driven by level biomes, combos, danger proximity, and game events, with
  ~20 Hz `:root` CSS sync and a **Lock Theme** accessibility toggle.

## Target Directory Layout

```text
<game>/
├── .themecad/
│   └── themecad.mjs              # Standalone zero-dep ThemeCAD CLI (Node 18+)
├── theme.themecad.js             # Declarative OKLab constraint source (edit this)
├── tokens.css                    # Generated CSS custom properties (never hand-edit)
├── themes.js                     # Generated ES module manifest + applyTheme()
├── theme-paths.js                # Optional: generated interpolate keyframes (Tier 2)
├── scripts/
│   └── build-theme-paths.mjs     # Optional: keyframe generator + contrast filter (Tier 2)
├── src/
│   └── color/
│       ├── oklab.js              # OKLCH/OKLab parsing, lerpOklch, tweakOklab, CSS fmt
│       └── colorGraph.js         # Optional: live reactive theme graph (Tier 2)
├── index.html                    # Loads ./tokens.css FIRST before ./style.css
├── style.css                     # Consumes var(--color-*) tokens exclusively
└── package.json                  # Scripts: solve:theme (and optional solve:paths)
```

## Reusable Templates

| Template                                                                       | Destination                            | Notes                                                                     |
| :----------------------------------------------------------------------------- | :------------------------------------- | :------------------------------------------------------------------------ |
| [`resources/theme-starter.themecad.js`](./resources/theme-starter.themecad.js) | `<game>/theme.themecad.js`             | Verified 6-theme starter (dark, light, high-contrast); add game tokens.   |
| [`resources/oklab.js`](./resources/oklab.js)                                   | `<game>/src/color/oklab.js`            | Drop-in OKLCH/OKLab parser, `lerpOklch`, `tweakOklab`, `oklabToCss`.      |
| [`resources/build-theme-paths.mjs`](./resources/build-theme-paths.mjs)         | `<game>/scripts/build-theme-paths.mjs` | Optional (Tier 2): generates `theme-paths.js` via `themecad interpolate`. |

## Integration Workflow

### 1. Audit the Game's Color Needs

Before authoring `theme.themecad.js`, inspect `<game>/index.html`, stylesheets,
and canvas/SVG/WebGL renderers to inventory every color role:

1. **UI Surfaces & Chrome:** `canvas` (arena/page background), `surface1`,
   `surface2`, `text`, `textMuted`, `border`, `link`.
1. **Focal Game Entities:** `brand`, `accent`, plus high-contrast player/hero
   tokens (e.g. `player`/`paddle`, `projectile`/`ball`, `cursor`) that require
   `contrast >= 7` against `canvas`.
1. **Entity Palettes / Chords:** Multi-slot tokens (e.g. `brick1`–`brick6`,
   `tile1`–`tile6`, `piece1`–`piece7`, team/faction colors) spaced evenly in hue
   around `brand` via `dH` constraints so every slot stays distinguishable and
   `contrast >= 4.5` against `canvas`.
1. **Rule & Status Indicators:** Mechanics-specific cues (e.g. `gravity`,
   `portal`, `shield`, `danger`, `warning`, `success`).
1. **Existing Color Literals:** List all `#hex`, `rgb()`, `hsl()`, and `rgba()`
   literals in CSS and JS renderers so none remain after wiring. Leave
   `transparent`, `currentColor`, and pure black/white shadows/scrims literal.

### 2. Vendor the ThemeCAD CLI and Add Scripts

Fetch the standalone CLI directly into the game directory (or copy from
`Tools/tools/point-cad/theme-designer/themecad.mjs` if working offline):

```bash
mkdir -p <game>/.themecad
curl -fsSL https://pcad.cognotik.com/themecad.mjs -o <game>/.themecad/themecad.mjs
```

Add scripts to `<game>/package.json`:

```json
{
  "scripts": {
    "solve:theme": "node .themecad/themecad.mjs solve theme.themecad.js --strict --json",
    "solve:paths": "node scripts/build-theme-paths.mjs"
  }
}
```

### 3. Author `theme.themecad.js`

Start from [`resources/theme-starter.themecad.js`](./resources/theme-starter.themecad.js)
and consult [`references/themecad-patterns.md`](./references/themecad-patterns.md)
for constraint recipes. Follow these design rules:

1. **Enforce perceptual safety:** Include `space oklab`, `units none deg`,
   `gamut srgb`, and explicit `gamut <token> <= 0 weight 30` on all exported
   tokens.
1. **Enforce WCAG contrast floors:**
   - `text` vs `canvas` `>= 7` (AAA), `text` vs `surface1` `>= 5.5`, `text` vs
     `surface2` `>= 4.5`
   - `textMuted` vs `canvas` `>= 4.5` (AA)
   - `border` vs `canvas` `>= 3`
   - Focal entities (`player`, `ball`, etc.) vs `canvas` `>= 7`
   - Interactive/collectible entities & status cues vs `canvas` `>= 4.5`
1. **Design bold, distinct themes (6–10 themes):** Avoid timid gray-and-blue
   clones. Ship a genuinely diverse palette spanning chromatic dark canvases
   (`synthwave`, `blueprint`, `forest`, `rosewood`, `amberCrt`, `solstice`),
   expressive light canvases (`terracotta`, `matcha`), and an accessible
   `highContrast` theme. Express real color-theory harmonies (`dH`
   complementary, split-complementary, triadic, or hexagonal chords).
1. **Seed derived tokens on the right polarity side:** For dark themes, seed
   `text`, `textMuted`, and entity tokens at high `L` (`75%–95%`); for light
   themes, seed them at low `L` (`15%–45%`) and invert `stepL` (negative for
   light canvases, positive for dark canvases).

### 4. Solve Strictly Until `unmetCount === 0`

```bash
cd <game> && npm run solve:theme
```

Inspect the JSON output:

- Verify `"ok": true`, `"converged": true`, and `"unmetCount": 0`.
- If any constraint is unmet, check `themes.<name>.unmet` for `{ id, type,
points, measure, target, residual }`, adjust seeds/weights/bounds in
  `theme.themecad.js`, and re-run until `unmetCount === 0`.
- Audit `swatches` in generated `themes.js` to confirm every theme has an
  unmistakable visual identity.
- Never hand-edit `tokens.css` or `themes.js`.

### 5. Wire CSS, Theme Picker, and Canvas Rendering

See [`references/runtime-and-testing.md`](./references/runtime-and-testing.md)
for complete code snippets:

1. **Load `tokens.css` first** in `<game>/index.html`, before `./style.css`.
1. **Replace CSS color literals** with `var(--color-<kebab-token>)` and use
   `color-mix(in oklab, var(--color-X) 35%, transparent)` for translucent fills,
   glows, and borders.
1. **Build an extensible theme picker** dynamically from `themes` in
   `./themes.js` (rendering `canvas`/`brand`/`accent` swatch dots, calling
   `applyTheme(id)`, and persisting the selection in `localStorage`). Never
   hardcode theme names in app UI code.
1. **Read tokens in Canvas 2D / WebGL renderers:**
   - **Tier 1 (static):** Parse the active theme's `t.tokens['--color-...']`
     via `src/color/oklab.js` into cached OKLab objects on theme change, and
     render with `oklabToCss(c, alpha)` (or `getComputedStyle` for simple CSS
     strings).
   - **Tier 2 (live reactive graph):** Implement a `ColorGraph` class (modeled
     on `games/chromatic-breakout/src/color/chromaticGraph.js`) that interpolates
     along same-polarity edges using `lerpOklch`, optionally uses `theme-paths.js`,
     throttles `:root` CSS sync to ~20 Hz (`50 ms`), respects
     `prefers-reduced-motion`, and supports a **Lock Theme** checkbox that clears
     inline `:root` overrides and hands control back to static `[data-theme]`
     rules.
1. **Bridge third-party / Tartlet widgets (if present):** Map widget CSS custom
   properties (e.g. `tartlet-player`'s `--tt-*` variables) directly to
   `var(--color-*)` in `style.css`.

### 6. Verify with Playwright & Pre-Ship Checklist

Run automated checks (see [`references/runtime-and-testing.md`](./references/runtime-and-testing.md)
for test templates) and confirm:

- `npm run solve:theme` exits `0` with `unmetCount: 0`.
- `tokens.css` is loaded first; no stray hardcoded color literals remain in
  game CSS or Canvas drawing code.
- Every theme in `themes.js` appears in the theme switcher, switches cleanly,
  and persists across reloads.
- Canvas renders non-blank pixels in both dark and light themes with legible
  contrast (and `Lock Theme` works if Tier 2 is used).
- `theme.themecad.js` opens cleanly in `https://pcad.cognotik.com/` for visual
  inspection.
