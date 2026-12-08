# Runtime Integration & Verification Patterns

Code patterns for wiring ThemeCAD's generated `tokens.css`, `themes.js`, and
optional `theme-paths.js` into a browser game's DOM, Canvas/WebGL renderer,
controls, and Playwright E2E suite.

## 1. HTML & CSS Wiring

Load `tokens.css` **before** the game's main stylesheet in `index.html`:

```html
<link rel="stylesheet" href="./tokens.css" /> <link rel="stylesheet" href="./style.css" />
```

In `style.css`:

- Reference only `var(--color-*)` tokens for backgrounds, text, borders,
  buttons, badges, and focus rings.
- Use `color-mix(in oklab, ...)` for translucent layers, hover tints, and glows:

```css
.panel {
  background: color-mix(in oklab, var(--color-surface-1) 92%, transparent);
  border: 1px solid color-mix(in oklab, var(--color-border) 55%, transparent);
  color: var(--color-text);
}
```

- If the game embeds a `<tartlet-player>` synth drawer, bridge its `--tt-*`
  variables to ThemeCAD tokens so the drawer updates automatically with every
  theme change or live color drift:

```css
tartlet-player {
  display: block;
  --tt-accent: var(--color-brand);
  --tt-accent-2: var(--color-accent);
  --tt-bg: var(--color-surface-2);
  --tt-fg: var(--color-text);
  --tt-muted: var(--color-text-muted);
  --tt-border: var(--color-border);
  --tt-error: var(--color-danger);
  --tt-warning: var(--color-warning);
  --tt-info: var(--color-accent);
}
```

## 2. Dynamic Theme Picker (`themes.js`)

Build the theme menu from `themes` so adding a new `theme` block to
`theme.themecad.js` and re-running `npm run solve:theme` surfaces it in the UI
with zero JS edits:

```js
import { themes, defaultTheme, applyTheme } from '../themes.js';

const STORAGE_KEY = '<game-slug>-theme';

export function initThemePicker({ listEl, onSelect }) {
  const saved = localStorage.getItem(STORAGE_KEY) || defaultTheme;
  const activeId = themes.some((t) => t.id === saved) ? saved : defaultTheme;
  applyTheme(activeId);
  onSelect?.(activeId);

  listEl.innerHTML = '';
  for (const t of themes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-option';
    btn.dataset.themeId = t.id;
    if (t.id === activeId) btn.classList.add('active');

    const chips = document.createElement('span');
    chips.className = 'theme-chips';
    for (const key of ['canvas', 'brand', 'accent']) {
      const dot = document.createElement('i');
      dot.style.background = t.swatches[key];
      chips.append(dot);
    }

    const label = document.createElement('span');
    label.textContent = t.label;
    btn.append(chips, label);

    btn.addEventListener('click', () => {
      localStorage.setItem(STORAGE_KEY, t.id);
      applyTheme(t.id);
      onSelect?.(t.id);
      for (const el of listEl.querySelectorAll('.theme-option')) {
        el.classList.toggle('active', el.dataset.themeId === t.id);
      }
    });
    listEl.append(btn);
  }
}
```

## 3. Tier 1: Static Palette Provider for Canvas 2D / WebGL

For games that switch themes discretely without continuous drift, parse the
active theme's tokens once per selection into a fast lookup object:

```js
import { getTheme, defaultTheme } from '../themes.js';
import { parseOklchToOklab, tweakOklab, oklabToCss } from './oklab.js';

export class ThemePalette {
  constructor(tokenMap) {
    this.tokenMap = tokenMap; // e.g. { canvas: '--color-canvas', brand: '--color-brand', ... }
    this.current = {};
    this.css = {};
    this.isLight = false;
    this.setTheme(defaultTheme);
  }

  setTheme(id) {
    const t = getTheme(id) || getTheme(defaultTheme);
    this.id = t.id;
    this.isLight = t.colorScheme === 'light';
    for (const [key, prop] of Object.entries(this.tokenMap)) {
      this.current[key] = parseOklchToOklab(t.tokens[prop]);
      this.css[key] = oklabToCss(this.current[key]);
    }
  }

  get(key, alpha = 1) {
    const c = this.current[key] || this.current.brand;
    if (alpha >= 0.999) return this.css[key] || oklabToCss(c);
    return oklabToCss(c, alpha);
  }

  tinted(key, { dL = 0, chromaScale = 1, hueShiftDeg = 0, alpha = 1 } = {}) {
    const base = this.current[key] || this.current.brand;
    return oklabToCss(tweakOklab(base, dL, chromaScale, hueShiftDeg), alpha);
  }
}
```

Modern Canvas 2D accepts `oklab(...)` and `oklch(...)` strings directly in
`ctx.fillStyle`, `ctx.strokeStyle`, `ctx.shadowColor`, and gradient stops.

## 4. Tier 2: Live Gameplay-Reactive Color Graph

When a game shifts themes continuously during play (like
`Games/games/chromatic-breakout/src/color/chromaticGraph.js`), follow these
invariants:

1. **Same-polarity adjacency only for continuous drift:** Connect dark themes
   to dark themes and light themes to light themes. Never continuously blend
   dark <-> light during gameplay: the WCAG contrast manifold is topologically
   disconnected across mid-gray (`L ~ 0.5`).
1. **Use polar `lerpOklch` instead of Cartesian `lerpOklab`:** Shortest-arc
   polar interpolation preserves chroma when traversing distant hues instead of
   cutting through muddy gray.
1. **Match reactive targets to current polarity:** When blending toward a danger
   or high-energy theme, pick a light target (`terracotta` / `matcha`) when
   `basePalette.canvas.L > 0.55` and a dark target (`rosewood` / `synthwave`)
   otherwise.
1. **Throttle `:root` CSS updates to ~20 Hz (`50 ms`):** Update Canvas every
   frame from in-memory `this.current`, but write `document.documentElement.style`
   every `0.05 s` along with `rootStyle.colorScheme = L > 0.55 ? 'light' : 'dark'`.
1. **Support `Lock Theme` + `prefers-reduced-motion`:**
   - Locking clears inline `--color-*` overrides on `document.documentElement.style`
     and calls `applyTheme(lockedThemeId)` so static `[data-theme]` rules in
     `tokens.css` take over cleanly.
   - Respect `window.matchMedia('(prefers-reduced-motion: reduce)')` by slowing
     ambient drift and damping flash/impulse boosts.
1. **Optional `theme-paths.js`:** If you need pre-solved keyframe paths for
   specific edges, adapt `resources/build-theme-paths.mjs` and run
   `npm run solve:paths` whenever `theme.themecad.js` changes.

## 5. Playwright Verification Tests

Add focused theme assertions to `<game>/tests/*.spec.js`:

```js
test('ThemeCAD tokens load and theme picker switches all themes cleanly', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.goto('/');

  // 1. Verify tokens.css applied --color-canvas on :root
  const canvasVar = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-canvas').trim()
  );
  expect(canvasVar.length).toBeGreaterThan(0);

  // 2. Verify theme picker renders every theme from themes.js
  await page.locator('.theme-dropdown summary').click();
  const options = page.locator('#theme-list .theme-option');
  const count = await options.count();
  expect(count).toBeGreaterThanOrEqual(6);

  // 3. Switch to a light theme and verify data-theme + colorScheme update
  await page.locator('.theme-option[data-theme-id="terracotta"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'terracotta');

  // 4. Verify canvas painted non-blank pixels
  const hasPixels = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const data = c.getContext('2d').getImageData(0, 0, 100, 100).data;
    return data.some((v, idx) => idx % 4 !== 3 && v > 0);
  });
  expect(hasPixels).toBe(true);
  expect(pageErrors).toEqual([]);
});
```
