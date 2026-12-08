# Runtime Integration & Playwright Verification Patterns

Code patterns for embedding `<tartlet-player>`, wiring `AudioManager` and
`SfxEngine` into a game loop, bridging ThemeCAD `--tt-*` CSS tokens, and
verifying everything with Playwright.

## 1. HTML, CSP & `<tartlet-player>` Drawer

Include `blob:` in `script-src` and `worker-src` in `index.html` (required for
Tartlet's AudioWorklet safety chain; never use `unsafe-eval`):

```html
<meta
  http-equiv="Content-Security-Policy"
  content="default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'"
/>
```

Add Mute + Synth drawer buttons in the HUD header and a collapsible drawer with
`<tartlet-player>` using stable `document-id` and `blob-index` attributes:

```html
<button id="btn-mute" type="button" class="btn-subtle" aria-pressed="false">
  Sound: On
</button>
<button id="btn-audio-drawer" type="button" class="btn-subtle" aria-expanded="false">
  Synth
</button>

<section id="audio-drawer" class="audio-drawer" hidden>
  <div class="drawer-header">
    <strong>Tartlet Adaptive Soundtrack</strong>
    <span class="drawer-hint">Parameters morph live with gameplay</span>
  </div>
  <tartlet-player
    id="soundtrack-player"
    document-id="<game-slug>"
    blob-index="soundtrack"
    seed="v1"
  ></tartlet-player>
</section>
```

## 2. ThemeCAD `--tt-*` CSS Bridge

In `style.css`, map `<tartlet-player>`'s custom properties directly to ThemeCAD
tokens so the drawer matches every dark, light, and high-contrast theme (and
tracks live Tier 2 color drift automatically):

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
  --tt-warning: var(--color-warning, var(--color-accent));
  --tt-info: var(--color-accent);
}
```

## 3. Wiring `AudioManager` in `src/main.js`

```js
import { AudioManager } from './audio/audioManager.js';

const tartletPlayer = document.getElementById('soundtrack-player');
const muteBtn = document.getElementById('btn-mute');
const audioDrawerBtn = document.getElementById('btn-audio-drawer');
const audioDrawer = document.getElementById('audio-drawer');

const audio = new AudioManager(tartletPlayer);

// 1. Preload soundtrack text without starting Web Audio
audio.loadSoundtrack('./audio/soundtrack.tartlet');

// 2. Unlock Web Audio ONLY inside a user gesture (click / pointerdown / keydown)
primaryBtn.addEventListener('click', async () => {
  await audio.unlockAndStartMusic();
  startGame();
});

canvas.addEventListener('pointerdown', async () => {
  await audio.unlockAndStartMusic();
});

// 3. Mute toggle
muteBtn.addEventListener('click', async () => {
  if (!audio.unlocked) {
    await audio.unlockAndStartMusic();
  }
  const muted = audio.toggleMute();
  muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
  muteBtn.setAttribute('aria-pressed', String(muted));
});

// 4. Collapsible Synth drawer
audioDrawerBtn.addEventListener('click', () => {
  const open = !audioDrawer.hidden;
  audioDrawer.hidden = open;
  audioDrawerBtn.setAttribute('aria-expanded', String(!open));
});

// 5. Inside the game loop (dt in seconds):
// audio.update(dt, { combo, danger, slowMo, activeZone });
```

## 4. `AudioEngine.play()` vs `<tartlet-player>.noteOn()` Gotchas

When building custom SFX methods in `src/audio/sfxEngine.js`:

1. **`AudioEngine.play(controls, time, dur)` (headless direct voice):**
   - Use `this.engine.ctx.currentTime + 0.006` for `time`.
   - Normalize numeric MIDI `note` values to `{ kind: 'midi', value: midi }`
     before calling `this.engine.play(...)`.
   - Clamp `gain` (e.g. `Math.min(0.65, rawGain * this.volume)`) even though
     Tartlet has a master limiter.
   - Do **not** call `audio.trigger(...)` — the method on `AudioEngine` is
     `play(controls, time, duration)`.
2. **Cached Tartlet pattern stingers (`_playPattern`):**
   - Compile each source string once via `check(source, OPTS)` + `compile(...)`,
     cache `{ program, cps }` in a `Map`, query cycle `[0, 1]`, skip split
     fragments where `!ev.whole || !eq(ev.whole.begin, ev.part.begin)`, and
     dispatch each event to `this.engine.play(val, at, dur)`.
3. **Sustained continuous voices (`player.noteOn` / `updateVoice` / `noteOff`):**
   - `<tartlet-player>` accepts plain numeric `note` values in `noteOn(id, controls)`
     and `updateVoice(id, controls, glideSec)`.
   - Throttle continuous `updateVoice()` calls to ~10 Hz (`0.1 s`) with a
     deadband so steady movement does not spam the audio graph.
   - Always call `noteOff(id)` when the game pauses, mutes, or the entity leaves
     the trigger zone.

## 5. Playwright E2E Verification Template

Add these tests to `<game>/tests/game.spec.js` (expose `window.__game = { game, audio }`
or similar debug handle if helpful for telemetry assertions):

```js
import { test, expect } from '@playwright/test';

function attachAudioErrorTrackers(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const failedResponses = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') {
      consoleErrors.push(text);
    } else if (msg.type() === 'warning' && text.includes('Tartlet worker unavailable')) {
      consoleErrors.push(text);
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedResponses.push(`${res.status()} ${res.url()}`);
    }
  });
  return { pageErrors, consoleErrors, failedResponses };
}

test('Tartlet soundtrack loads cleanly, Synth drawer and Mute toggle work', async ({ page }) => {
  const { pageErrors, consoleErrors, failedResponses } = attachAudioErrorTrackers(page);
  await page.goto('/');

  // User gesture unlocks Web Audio and starts soundtrack
  await page.locator('#btn-primary').click();

  // Open Synth drawer and verify <tartlet-player>
  await page.locator('#btn-audio-drawer').click();
  await expect(page.locator('#audio-drawer')).toBeVisible();
  await expect(page.locator('#soundtrack-player')).toBeVisible();

  await page.waitForFunction(() => {
    const p = document.getElementById('soundtrack-player');
    return p && p.source && p.source.includes('setcpm');
  });

  const diagErrors = await page.evaluate(() => {
    const p = document.getElementById('soundtrack-player');
    return (p.diagnostics || []).filter((d) => d.severity === 'error');
  });
  expect(diagErrors).toEqual([]);

  // Toggle Mute off and back on
  await page.locator('#btn-mute').click();
  await expect(page.locator('#btn-mute')).toHaveText('Sound: Off');
  await page.locator('#btn-mute').click();
  await expect(page.locator('#btn-mute')).toHaveText('Sound: On');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(failedResponses).toEqual([]);
});

test('AudioManager batches steady-state params and SfxEngine handles bursts cleanly', async ({ page }) => {
  const { pageErrors, consoleErrors, failedResponses } = attachAudioErrorTrackers(page);
  await page.goto('/');
  await page.locator('#btn-primary').click();

  await page.waitForFunction(() => {
    const p = document.getElementById('soundtrack-player');
    return p && p.playing;
  });

  const report = await page.evaluate(() => {
    const { audio } = window.__game;
    const before = audio.paramFlushCount;
    for (let i = 0; i < 12; i++) {
      audio.update(0.016, { combo: 0, danger: 0, slowMo: false });
    }
    const steadyFlushes = audio.paramFlushCount - before;

    // Escalate telemetry and verify params respond
    for (let i = 0; i < 8; i++) {
      audio.update(0.05, { combo: 8, danger: 0.85, slowMo: false });
    }
    const highParams = audio.getLastParams();

    // Smoke-test rapid SFX burst (voice cap + cooldowns must not throw)
    for (let i = 0; i < 16; i++) {
      audio.sfx.playHit({ combo: i + 1, xNorm: i / 15 });
    }
    audio.sfx.playPowerup();
    audio.sfx.playLevelClear();

    return { steadyFlushes, highParams };
  });

  expect(report.steadyFlushes).toBeLessThanOrEqual(2);
  expect(report.highParams.cutoff).toBeGreaterThan(2000);
  expect(report.highParams.tension).toBeGreaterThan(0.5);

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(failedResponses).toEqual([]);
});
```
