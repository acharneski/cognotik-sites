# Episode Harness & Authoring Patterns

Reference patterns distilled from `tools/git-untangle/e2e/` for building
reliable, well-paced Playwright demo series in any subproject.

## 1. Subproject Harness Skeleton (`e2e/fixtures/demoHarness.ts`)

Keep all subproject-specific bootstrapping (starting the dev/preview server,
creating sample workspace data, wiring mock APIs, resolving theme config) in
`demoHarness.ts` so individual episode specs stay short and readable.

```ts
import path from 'node:path';
import { DemoReport } from '../demoReport';
import { DemoNarrator } from '../narrator';
import { createSplashHelpers } from './splash';
import { demoClick, demoSelect, demoType, installDemoCursor } from './uiMotion';

export { demoClick, demoSelect, demoType, installDemoCursor };

const PROJECT_NAME = 'my-project';
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const DEMO_ROOT = path.join(REPO_ROOT, 'demo');
export const SERIES_DIR = path.join(DEMO_ROOT, 'series');
// Optional: point to your subproject's ThemeCAD / OKLCH tokens.css
const TOKENS_CSS_PATH: string | undefined = undefined;

const splash = createSplashHelpers({
  brandLabel: PROJECT_NAME,
  repoUrl: 'https://github.com/<org>/<repo>',
  installCmd: 'npm install && npm run dev',
  tokensCssPath: TOKENS_CSS_PATH,
});

export const { showIntroSplash, showOutroSplash } = splash;

export interface EpisodeContext {
  slug: string;
  title: string;
  appUrl: string;
  demo: DemoReport;
  narrator: DemoNarrator;
  stopAll: (passed: boolean, rawVideoPath?: string) => Promise<void>;
}

export async function setupEpisode(options: {
  slug: string;
  title: string;
  narrationLines: readonly string[];
}): Promise<EpisodeContext> {
  const episodeDir = path.join(SERIES_DIR, options.slug);
  const demo = new DemoReport({
    demoDir: episodeDir,
    demoRoot: DEMO_ROOT,
    title: options.title,
    projectName: PROJECT_NAME,
    tokensCssPath: TOKENS_CSS_PATH,
  });
  const narrator = new DemoNarrator();

  demo.init();
  // Prerender all TTS clips BEFORE Playwright starts recording video
  await narrator.prerender(options.narrationLines);

  if (process.env.DEMO_THEME?.trim()) {
    demo.setTheme(process.env.DEMO_THEME.trim());
  }

  // Start your subproject's local server on an ephemeral port (port 0)
  // e.g. Vite preview, static Node HTTP server, or local CLI backend
  const server = await startLocalAppServer();

  return {
    slug: options.slug,
    title: options.title,
    appUrl: server.url,
    demo,
    narrator,
    stopAll: async (passed: boolean, rawVideoPath?: string) => {
      try {
        if (passed && narrator.enabled && rawVideoPath) {
          const composed = narrator.composeVideo(rawVideoPath, demo.demoDir, 'video');
          demo.setVideo({
            videoRelPath: path.basename(composed.videoPath),
            srtRelPath: path.basename(composed.srtPath),
            vttRelPath: path.basename(composed.vttPath),
            ttsProvider: composed.provider,
            durationSec: composed.durationSec,
            cueCount: composed.cueCount,
          });
        }
      } finally {
        narrator.cleanup();
        demo.write();
        await server.stop();
      }
    },
  };
}
```

## 2. Episode Spec Skeleton (`e2e/demos/01-overview.spec.ts`)

```ts
import { test, expect } from '@playwright/test';
import {
  demoClick,
  demoType,
  installDemoCursor,
  setupEpisode,
  showIntroSplash,
  showOutroSplash,
  type EpisodeContext,
} from '../fixtures/demoHarness';

const NARRATION = {
  intro: 'Welcome to MyProject. Here is the main workspace loaded with a sample dataset.',
  action: 'Click New Item and enter a formula to see live updates render immediately.',
  closing: 'Export the finished view in one click to share with your team.',
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: '01-overview',
    title: 'Episode 1 — Workspace Overview',
    narrationLines: Object.values(NARRATION),
  });
});

test.beforeEach(({}, testInfo) => {
  ep?.demo.startSection(testInfo.title);
});

test.afterEach(async ({ page }, testInfo) => {
  const video = page.video();
  if (video) {
    rawVideoPath = await video.path();
  }
  passed = testInfo.status === 'passed';
  ep?.demo.endSection(passed ? 'passed' : 'failed', testInfo.duration);
});

test.afterAll(async () => {
  await ep?.stopAll(passed, rawVideoPath);
});

test('Episode 1: Workspace overview and core workflow', async ({ page }) => {
  if (!ep) throw new Error('Episode context not initialized');
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  narrator.start();
  await installDemoCursor(page, paced);

  await showIntroSplash(page, narrator, {
    badge: 'Episode 1',
    title: 'Workspace Overview',
    subtitle: 'Explore the core interface, live editing, and export workflow.',
    commands: ['Overview', 'Live Edit', 'Export'],
  });

  await page.goto(appUrl);
  await expect(page.locator('#app')).toBeVisible();

  await narrator.say(page, NARRATION.intro);
  await demo.capture(page, 'workspace-overview', 'Initial workspace view.');

  await narrator.speakDuring(page, NARRATION.action, async () => {
    await demoClick(page, page.getByRole('button', { name: 'New Item' }), paced, 450);
    await demoType(page, page.getByRole('textbox', { name: 'Formula' }), 'sin(x) * 2', paced, 400);
  });
  await demo.capture(page, 'live-update', 'Live output after entering a formula.');

  await narrator.say(page, NARRATION.closing);
  await showOutroSplash(page, narrator);
});
```

## 3. Pacing & Narration Best Practices

- **Keep cues concise (1–2 sentences, 15–30 words).** Long paragraphs force the
  viewer to stare at a static frame or rush too many UI clicks into one beat.
- **Use `say()` for orientation, `speakDuring()` for action.**
  - `narrator.say(page, text)` holds the current frame for the audio duration +
    450 ms breathing room. Ideal right after a view loads.
  - `narrator.speakDuring(page, text, fn)` starts the audio cue at the same
    instant `fn()` begins, and if `fn()` finishes early, waits for the audio to
    finish so the next cue never overlaps.
- **Always prerender in `beforeAll`.** `narrator.prerender(Object.values(NARRATION))`
  populates `.tts-cache/` before Playwright starts recording the browser video.
  Without prerendering, network TTS latency creates awkward frozen gaps in the video.
- **Dual-mode fast E2E (`DEMO_VIDEO=0`).** When `narrator.enabled` is `false`:
  - `demoClick`, `demoType`, and `demoSelect` fall back to instant `.click()`,
    `.fill()`, and `.selectOption()`.
  - `narrator.say()` and `narrator.pause()` become no-ops; `speakDuring()` runs
    the action immediately.
  - `showIntroSplash()` and `showOutroSplash()` return immediately.
  - This keeps `npm run demo:series:fast` fast enough for CI and rapid iteration.

## 4. Determinism & Isolation

- **Ephemeral ports:** Bind local app servers and mock APIs to port `0` so
  episodes never collide with a developer's running dev server.
- **Mock external APIs / LLMs:** Follow `tools/git-untangle/e2e/fixtures/mockLlm.ts`
  when an app talks to an LLM or external service — default to a deterministic
  local HTTP mock, with an optional env override (e.g. `DEMO_LIVE_API=1`) for
  live runs.
- **Seed deterministic data:** Pre-populate localStorage, IndexedDB, URL hash
  state, or temporary project files before `page.goto()` so every recording is
  reproducible.

## 5. Theme Alignment

- If the subproject uses ThemeCAD / OKLCH `--color-*` tokens (like `gitscope/src/tokens.css`
  or `theme.themecad.js`), pass `tokensCssPath` to both `DemoReport`,
  `createSplashHelpers`, and `buildSeriesIndex.ts`.
- `DemoReport.write()` copies `tokensCssPath` to `demo/themes.css` automatically,
  while `demo/demo.css` is **never overwritten** so hand-tuned styles persist
  across regenerations.
- `showOutroSplash()` reads `document.documentElement.getAttribute("data-theme")`
  from the live app page before replacing the DOM, so the outro matches any
  theme switch performed during the episode.

## 6. Troubleshooting

- **`rawVideoPath` is undefined or missing:** Playwright only finalizes the
  recorded `.webm` file after the `page` / `context` closes. `page.video().path()`
  can be captured in `afterEach`, and `composeVideo()` runs in `afterAll` (after
  Playwright has closed the test's browser context).
- **Subtitles don't appear in Chrome when opening `index.html` directly:**
  Browsers block `<track src="video.vtt">` over `file://` due to CORS. Serve
  `demo/` over HTTP (e.g. `npx serve demo` or `python3 -m http.server -d demo`).
- **Audio cuts off at the very end:** `narrator.composeVideo()` automatically
  computes `tailPadSec` and applies `tpad=stop_mode=clone` so the final frame
  holds until 0.5 s after the last cue finishes.
- **Cursor appears in static screenshots:** `demoReport.capture()` temporarily
  sets `#demo-cursor-layer { display: none }` around `page.screenshot()`.
