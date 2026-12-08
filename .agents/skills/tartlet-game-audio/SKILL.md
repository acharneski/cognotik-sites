---
name: tartlet-game-audio
description: >-
  Use this skill when integrating Tartlet procedural audio (adaptive multi-track
  soundtracks and zero-asset Web Audio SFX) into a browser game project (new or
  existing). Covers vendoring the zero-dep Tartlet CLI and `<tartlet-player>`
  runtime, authoring and validating `.tartlet` soundtracks with `check` and
  `sanity`, building a batched/debounced `AudioManager` and voice-budgeted
  `SfxEngine`, wiring user-gesture unlock, Synth drawer, CSP, and ThemeCAD
  `--tt-*` styling, and verifying audio integration with Playwright.
---

# Tartlet Game Audio Integration

Integrate [Tartlet](https://tartlet.cognotik.com/onboarding.html) procedural
music and zero-asset Web Audio sound effects into any browser game project in
`Games/games/<game>/`, following the production architecture in
`Games/games/chromatic-breakout/`.

Supports two integration tiers:

- **Tier 1 — Adaptive Soundtrack + Procedural SFX (every game):** A validated
  multi-track `audio/soundtrack.tartlet` played via `<tartlet-player>` with 3–4
  live `param(...)` hooks (`cutoff`, `energy`, `space`, `tension`), a
  gesture-unlocked `AudioManager` with batched/delta-diffed `setParams()`, a
  voice-budgeted `SfxEngine` (direct voice synthesis + cached Tartlet stinger
  patterns), Mute toggle, and optional collapsible Synth drawer themed via
  `--tt-*` CSS variables.
- **Tier 2 — Deep Gameplay-Reactive Audio (optional, Chromatic Breakout
  pattern):** Dedicated foreground entity track on its own `orbit(1)` with
  real-time position panning, pitch/scale-degree tracking, rotating base
  timbres, powerup-driven DSP effects (`shape`, `ringmod`, `fshift`, `vib`,
  `trem`, `delay`), echo/multiplication layer on `orbit(2)`, sustained
  continuous voices via `player.noteOn()` / `updateVoice()` / `noteOff()`, and
  optional headphone spatialization (`azimuth`, `elevation`, `distance`).

## Target Directory Layout

```text
<game>/
├── .tartlet/
│   └── tartlet.mjs               # Standalone zero-dep Tartlet CLI (Node 22+)
├── vendor/
│   └── tartlet-player.mjs        # Standalone browser runtime (<tartlet-player> + core)
├── audio/
│   └── soundtrack.tartlet        # Adaptive multi-track Tartlet composition
├── src/
│   └── audio/
│       ├── audioManager.js       # Player lifecycle, gesture unlock, batched param steering
│       └── sfxEngine.js          # Zero-asset procedural SFX (direct voices + cached stingers)
├── index.html                    # CSP with blob: workers, Mute/Synth controls, <tartlet-player>
├── style.css                     # Bridges --tt-* vars to ThemeCAD --color-* tokens
└── package.json                  # Script: check:audio
```

## Reusable Templates

| Template | Destination | Notes |
| :------- | :---------- | :---- |
| [`resources/soundtrack-starter.tartlet`](./resources/soundtrack-starter.tartlet) | `<game>/audio/soundtrack.tartlet` | Validated 5-track D-minor starter with `cutoff`, `energy`, `space`, `tension` params. |
| [`resources/audioManager-starter.js`](./resources/audioManager-starter.js) | `<game>/src/audio/audioManager.js` | Drop-in `AudioManager` with gesture unlock, mute/music toggles, and debounced delta-diffed `setParams()`. |
| [`resources/sfxEngine-starter.js`](./resources/sfxEngine-starter.js) | `<game>/src/audio/sfxEngine.js` | Drop-in `SfxEngine` with cooldowns, sliding-window polyphony cap, direct voices, cached stingers, and sustained voices. |

## Integration Workflow

### 1. Audit the Game's Audio Needs

Before authoring `audio/soundtrack.tartlet` and `sfxEngine.js`, inspect the
game's state, mechanics, and UI to map out three layers:

1. **Adaptive Soundtrack Telemetry (`param(...)`):** Identify 3–4 continuous
   gameplay signals to steer the music smoothly — e.g. `combo` / momentum ->
   `cutoff` & `energy`, `danger` / low health / timer pressure -> `tension`,
   special zones / slow-mo / portals -> `space`. For Tier 2, also identify
   foreground entity telemetry (position, speed, active buffs, multipliers).
2. **One-Shot & Collision SFX:** Inventory rapid-fire hits (collisions, shots,
   footsteps, UI clicks) vs. rare priority stingers (powerups, explosions, level
   clear, game over). Assign a shared musical key/scale (e.g. D minor) so
   melodic hits and stingers harmonize with the soundtrack.
3. **Sustained / Continuous SFX (optional):** Identify continuous loops driven
   by proximity or charging (e.g. gravity well hum, engine throttle, laser
   charge, radar lock) to drive with `player.noteOn()` / `updateVoice()` /
   `noteOff()`.

### 2. Vendor the Tartlet CLI and Browser Runtime

Fetch both standalone zero-dependency ES modules directly into the game
directory (or copy from `Tools/tools/tartlet/` if working offline):

```bash
mkdir -p <game>/.tartlet <game>/vendor <game>/audio <game>/src/audio
curl -fsSL https://tartlet.cognotik.com/tartlet.mjs -o <game>/.tartlet/tartlet.mjs
curl -fsSL https://tartlet.cognotik.com/tartlet-player.mjs -o <game>/vendor/tartlet-player.mjs
```

Add the validation script to `<game>/package.json`:

```json
{
  "scripts": {
    "check:audio": "node .tartlet/tartlet.mjs check audio/soundtrack.tartlet --json && node .tartlet/tartlet.mjs sanity audio/soundtrack.tartlet --cycles 8"
  }
}
```

### 3. Author `audio/soundtrack.tartlet`

Start from [`resources/soundtrack-starter.tartlet`](./resources/soundtrack-starter.tartlet)
and consult [`references/composition-and-sfx.md`](./references/composition-and-sfx.md)
(plus the curated sample albums in
`Tools/tools/tartlet/apps/playground/albums/` — especially `binaural-games.json`,
`sound-effects.json`, and `biomes.json`) for language rules and musical recipes.

Follow these design rules:

1. **Layer distinct frequency bands and orbits:** Give drums, bass, chords/pad,
   and lead/texture their own registers and ADSR envelopes so they do not mask
   each other. Use `.orbit(0)` for the backing bed and `.orbit(1)` / `.orbit(2)`
   for foreground or echo layers so reverb/delay tails stay clean.
2. **Declare live `param(name, default, min, max)` hooks:** Expose musical
   controls that `AudioManager.update()` steers in real time without restarting
   playback. Never shadow built-in control names (`cutoff`, `space`, `room`,
   `gain`) as `const` binding names (`E-NAME-SHADOW`) — bind to e.g.
   `const filterHz = param('cutoff', ...)`.
3. **Default conditional DSP to `0`:** Any optional effect controlled by a
   param (`shape`, `ringmod`, `fshift`, `vib`, `trem`, or inactive crossfaded
   voice gains) should default to `0` and be snapped to `0` when inactive so
   Tartlet skips allocating unused Web Audio nodes.
4. **Avoid unintended `I-EXT-PULSE` advisories:** If using headphone modulation
   (`binaural`, `isochronic`, `irate`), keep rates outside `3–30 Hz` (e.g.
   `0.25–2 Hz`) unless you intentionally handle the `beforeplay` advisory.

### 4. Validate Strictly with `check` and `sanity`

```bash
cd <game> && npm run check:audio
```

Iterate on `audio/soundtrack.tartlet` until:

- `check` exits `0` with zero `error` diagnostics (and no unintended `warning`
  diagnostics such as `W-RANGE`, `W-REG-UNKNOWN`, or `W-RES-MISSING`).
- `sanity --cycles 8` exits `0` with `"ok": true`, `"silentOutputs": []`, and
  `"mutedOutputs": []`.
- Optionally inspect concrete scheduled events with
  `node .tartlet/tartlet.mjs events audio/soundtrack.tartlet 0 2` or print the
  authoritative registry cheatsheet with `node .tartlet/tartlet.mjs prompt`.

### 5. Wire `AudioManager`, `SfxEngine`, DOM, CSP, and ThemeCAD Bridge

See [`references/runtime-and-testing.md`](./references/runtime-and-testing.md)
for complete code snippets:

1. **CSP header in `index.html`:** Allow `blob:` workers and AudioWorklet
   scripts (never `unsafe-eval`):
   `default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'`
2. **Embed `<tartlet-player>` with stable identity:** Set stable `document-id`,
   `blob-index`, and optional `seed` attributes so seeded randomness never
   drifts across reloads. Place it inside a collapsible `#audio-drawer` (with a
   **Synth** toggle button) alongside a **Sound: On / Off** mute button.
3. **Bridge `--tt-*` CSS variables:** Map `--tt-accent`, `--tt-bg`, `--tt-fg`,
   `--tt-muted`, `--tt-border`, `--tt-error`, `--tt-warning`, `--tt-info` to
   ThemeCAD's `--color-*` tokens in `style.css`.
4. **Strict user-gesture unlock:** Preload `./audio/soundtrack.tartlet` into
   `player.source` on boot, but only call `audio.unlockAndStartMusic()` inside
   a user gesture (`click`, `pointerdown`, or `keydown`).
5. **Batch, debounce, quantize, and delta-diff `setParams()`:** Never call
   `player.setParam()` at 60 Hz. Smooth targets in `AudioManager.update()`,
   batch steady-state updates at ~5 Hz (`200 ms`) with a ~60 ms debounce floor
   for discrete state changes, quantize to audible steps, and send only changed
   keys via `player.setParams(delta)`.
6. **Protect frame rate in `SfxEngine`:**
   - Use lightweight oscillator + FM + `peak`/`peakfreq`/`peakq` filters for
     rapid-fire collision SFX — never per-hit `body`/`cavity` ConvolverNodes.
   - Normalize numeric MIDI notes to `{ kind: 'midi', value: midi }` when
     calling `AudioEngine.play(controls, time, dur)` directly.
   - Enforce per-category cooldowns and a sliding-window polyphony cap (e.g.
     max 10 voices per 250 ms), with a `priority` flag for major events.
   - Cache compiled Tartlet pattern stingers (`check()` + `compile()`) in a
     `Map` keyed by source string.

### 6. Verify with Playwright & Pre-Ship Checklist

Run automated checks (see [`references/runtime-and-testing.md`](./references/runtime-and-testing.md)
for test templates) and confirm:

- `npm run check:audio` exits `0` with zero diagnostics errors and `sanity`
  `"ok": true`.
- Booting and clicking Play produces zero `pageerror`, zero console errors,
  zero `Tartlet worker unavailable` fallback warnings, and zero 4xx/5xx asset
  responses.
- `<tartlet-player>` loads `audio/soundtrack.tartlet` with zero `error`
  diagnostics, starts playing after user gesture, and responds to Mute and
  Synth drawer toggles.
- Steady-state `AudioManager.update()` batches param flushes cleanly, discrete
  gameplay transitions update expected `param(...)` values, and rapid SFX bursts
  run without errors or frame drops.
- `audio/soundtrack.tartlet` opens cleanly in `https://tartlet.cognotik.com/`.
