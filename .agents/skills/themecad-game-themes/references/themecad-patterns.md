# ThemeCAD Constraint Patterns for Games

Reference recipes for authoring `theme.themecad.js` in browser game projects.
Based on `Tools/tools/point-cad/theme-designer/onboarding.md`, `language.md`,
and `Games/games/chromatic-breakout/theme.themecad.js`.

## 1. Module Skeleton

A `.themecad.js` file is a standard ES module consumed by both the ThemeCAD CLI
and the web UI (`https://pcad.cognotik.com/`):

```js
export default {
  project: 'My Game',

  output: {
    css: 'tokens.css',
    manifest: 'themes.js',
    prefix: 'color-',
    format: 'oklch',
    scope: ':root',
    switchMode: ['attribute', 'class'],
    defaultTheme: 'synthwave',
    fallback: false,
  },

  pcad: `space oklab
units none deg
gamut srgb
...
solver gauss-newton iterations 250 tolerance 1e-6`,

  preview: {
    html: `...`,
    css: `...`,
  },
};
```

Notes:

- Token names in `pcad` are `camelCase`; emitted CSS custom properties are
  kebab-cased (`surface1` -> `--color-surface-1`, `textMuted` ->
  `--color-text-muted`, `brick1` -> `--color-brick-1`).
- Use `switchMode: ['attribute', 'class']` for games with an explicit theme
  picker (or include `'media'` if you want automatic `prefers-color-scheme`
  switching when no override is set).

## 2. Soft-Target Anchors vs Fixed Anchors

For static themes (Tier 1), `canvas` and `brand` can be `anchor` points.
For games with rich chromatic canvases or interpolated transitions (Tier 2),
declare `canvas` and `brand` as `derived` points driven by locked target
variables:

```pcad
var canvasL = 0.27 locked
var canvasC = 0.13 locked
var canvasH = 305  locked
var brandL  = 0.80 locked
var brandC  = 0.17 locked
var brandH  = 340  locked

point canvas at oklch(27% 0.13 305) derived
point brand  at oklch(80% 0.17 340) derived

# Soft in L so contrast + gamut always win; strong in C/H to stay vivid
L canvas = canvasL weight 0.6
C canvas = canvasC weight 6
H canvas = canvasH weight 5
L brand  = brandL  weight 0.6
C brand  = brandC  weight 4
H brand  = brandH  weight 5
```

This lets the solver nudge lightness slightly to keep every derived token inside
sRGB gamut and above WCAG contrast floors without washing out hue or chroma.

## 3. Core Constraint Families

### Strict sRGB Gamut Enforcement

Always declare `gamut srgb` in the header. For vivid game palettes, add
high-weight per-token gamut guards so high-chroma tokens never clip:

```pcad
gamut canvas   <= 0 weight 30
gamut brand    <= 0 weight 30
gamut surface1 <= 0 weight 30
# ... repeat for every exported token
```

### Chromatic Surface Ramp

Prevent panels, HUD bars, and overlays from collapsing into `canvas`:

```pcad
var stepL = 0.06 locked   # positive on dark themes, negative (e.g. -0.05) on light themes

dL canvas surface1   = stepL weight 2.5
dL surface1 surface2 = stepL weight 2.5
distance canvas surface1   >= 0.05 weight 5
distance surface1 surface2 >= 0.05 weight 5
dH canvas surface1   = 10 weight 0.6
dH surface1 surface2 = 10 weight 0.6
lock C canvas surface1 surface2 weight 1.2
```

### Reading Family & Chrome

Keep HUD text, badges, and borders readable across `canvas`, `surface1`, and
`surface2`:

```pcad
point readingGray at oklch(86% 0.04 315) orientation

lock H readingGray text textMuted
lock C readingGray text textMuted weight 1.5
L text      = textL  weight 0.3
L textMuted = mutedL weight 0.3
contrast text canvas        >= 7   weight 5
contrast text surface1      >= 5.5 weight 4
contrast text surface2      >= 4.5 weight 4
contrast textMuted canvas   >= 4.5 weight 4
contrast textMuted surface1 >= 4   weight 3
contrast textMuted surface2 >= 3.5 weight 3

lock H brand border weight 1.5
C border = 0.11 weight 1.5
L border = borderL weight 0.3
contrast border canvas >= 3 weight 3
```

### Focal Game Entities (Player, Projectile, Reticle)

Primary gameplay objects must pop against `canvas` at AAA contrast (`>= 7`):

```pcad
lock H brand player
L player = focalL weight 0.3
C player = 0.10 weight 1.5
contrast player canvas >= 7 weight 5

dH brand accent = 175
lock L brand accent weight 0.5
C accent = accentC weight 2
contrast accent canvas >= 4.5 weight 4

lock H accent projectile
L projectile = focalL weight 0.3
C projectile = 0.09 weight 1.5
contrast projectile canvas >= 7 weight 5
```

### Multi-Slot Entity Chord (Bricks, Tiles, Pieces, Factions)

Distribute `N` game-piece hues evenly around `brand` so slots stay harmonious
and mutually distinct in every theme:

```pcad
# 6-color hexagonal chord (60° spacing around brand)
dH brand slot1 = 30
dH brand slot2 = 90
dH brand slot3 = 150
dH brand slot4 = -150
dH brand slot5 = -90
dH brand slot6 = -30
```

Pair each slot with `lock L brand slotK weight 0.5`, `C slotK = slotC weight 2`,
and `contrast slotK canvas >= 4.5 weight 4`. For 4-slot or 5-slot games, use
`±45°, ±135°` or `0°, ±72°, ±144°`.

### Semantic Status & Mechanics Cues

Keep `danger` (red-orange) and `success` (green) anchored to fixed semantic
orientation hues while adapting lightness to the theme's polarity:

```pcad
point dangerRef  at oklch(78% 0.16 25)  orientation
point successRef at oklch(80% 0.15 148) orientation

lock H dangerRef danger
lock L brand danger weight 0.5
C danger = 0.16 weight 2
contrast danger canvas >= 4.5 weight 4

lock H successRef success
lock L brand success weight 0.5
C success = 0.15 weight 2
contrast success canvas >= 4.5 weight 4
```

## 4. Bold Theme Archetypes (Avoid Slate-and-Blue Clones)

Aim for 6–10 themes spanning distinct hue families, temperatures, and both
polarities:

| Theme ID       | Polarity | Canvas Seed (`L C H`) | Brand Seed (`L C H`) | Mood / Identity                         |
| :------------- | :------- | :-------------------- | :------------------- | :-------------------------------------- |
| `synthwave`    | dark     | `27% 0.13 305`        | `80% 0.17 340`       | Ultraviolet arcade, magenta-coral brand |
| `blueprint`    | dark     | `28% 0.135 262`       | `82% 0.16 78`        | Royal cobalt canvas, marigold brand     |
| `forest`       | dark     | `27% 0.075 165`       | `82% 0.16 128`       | Deep emerald canopy, electric lime      |
| `rosewood`     | dark     | `26% 0.105 18`        | `81% 0.16 34`        | Crimson velvet, peach-coral brand       |
| `amberCrt`     | dark     | `25% 0.065 62`        | `84% 0.15 88`        | Warm phosphor amber CRT, cyan accent    |
| `solstice`     | dark     | `26% 0.115 322`       | `81% 0.16 52`        | Twilight plum, tangerine gold           |
| `terracotta`   | light    | `92% 0.045 64`        | `48% 0.16 28`        | Sunbaked clay paper, vermilion ink      |
| `matcha`       | light    | `93% 0.042 132`       | `45% 0.14 152`       | Kyoto green tea paper, jade-teal ink    |
| `highContrast` | dark     | `10% 0.005 260`       | `90% 0.16 95`        | Near-black canvas, high-vis yellow      |

## 5. Troubleshooting Unmet Constraints

When `solve --strict --json` reports `unmetCount > 0`:

1. **Wrong polarity seed:** In a light theme, forgetting to override `text`,
   `textMuted`, `brand`, or `stepL` causes Gauss-Newton to get trapped on the
   bright side of `canvas`. Always override `var stepL = -0.05`, `var textL`,
   `var mutedL`, `var brandL`, `var focalL`, and derived point seeds inside
   every light `theme { ... }` block.
1. **Gamut vs chroma conflict:** Vivid blues/greens at very high or very low `L`
   have a narrow sRGB gamut. Lower the theme's `accentC`/`slotC` variable or
   keep `C` constraint weights (`1.5–2`) well below `gamut` weight (`30`) and
   `contrast` weights (`4–5`).
1. **Hue wrap-around (`±180°`):** Seed each `dH`-constrained token near
   `(brandH + offset) mod 360` so the solver takes the intended branch instead
   of crossing `±180°`.
1. **Iteration budget:** Large multi-theme sketches (15–25 tokens × 8+ themes)
   benefit from `solver gauss-newton iterations 300 tolerance 1e-6`.
