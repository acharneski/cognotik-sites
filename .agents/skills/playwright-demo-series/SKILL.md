---
name: playwright-demo-series
description: Use this skill when creating or replicating an automated Playwright-driven narrated demo video, screenshot walkthrough report, or multi-episode demo series for a web app or subproject, following the git-untangle e2e/demo architecture.
---

# Playwright Narrated Demo Series

Replicate the `tools/git-untangle` demo creation pattern in any subproject:
Playwright E2E specs double as **narrated demo video recorders** (H.264 MP4 +
SRT/WebVTT subtitles + smooth animated cursor + themed intro/outro splash
cards) and **static HTML walkthrough reports** (clean screenshots, logged
commands, theme switcher, and a generated multi-episode series hub).

For concrete reference code in this repo, see `tools/git-untangle/e2e/` and
`tools/git-untangle/demo/`.

## Target Directory Layout

```text
<subproject>/
├── e2e/
│   ├── package.json              # Scripts for fast E2E, single episode, full series, index
│   ├── playwright.config.ts      # 1440x1000 viewport, DEMO_VIDEO toggle, workers: 1
│   ├── narrator.ts               # Multi-provider TTS + SHA-256 disk cache + ffmpeg muxer
│   ├── demoReport.ts             # HTML walkthrough report + clean screenshot capture
│   ├── buildSeriesIndex.ts       # Scans demo/series/*/index.html -> demo/series/index.html
│   ├── fixtures/
│   │   ├── demoHarness.ts        # Subproject-specific setupEpisode(), server/fixture lifecycle
│   │   ├── uiMotion.ts           # Visible SVG cursor glide, click ripple, paced typing
│   │   └── splash.ts             # Themed intro/outro splash cards + QR code generator
│   ├── demos/
│   │   ├── 01-<topic>.spec.ts    # Episode 1 spec
│   │   └── 02-<topic>.spec.ts    # Episode 2 spec ...
│   └── .tts-cache/               # Git-ignored SHA-256 WAV + JSON TTS cache
└── demo/
    ├── demo.css                  # Persistent stylesheet (never overwritten by scripts)
    ├── themes.css                # Optional synced ThemeCAD / OKLCH --color-* tokens
    ├── theme.js                  # Optional theme switcher persisted to localStorage
    ├── index.html                # Optional suite overview report (+ demo.mp4/.srt/.vtt)
    └── series/
        ├── index.html            # Generated episode hub (summary table + video cards)
        └── 01-<topic>/
            ├── index.html        # Episode walkthrough report
            ├── video.mp4         # Narrated H.264/AAC video with embedded mov_text subs
            ├── video.srt         # SubRip subtitles
            ├── video.vtt         # WebVTT subtitles (attached to <video><track>)
            └── screenshots/      # Numbered clean PNGs (cursor overlay auto-hidden)
```

## Prerequisites

Verify required system tools before recording video (`DEMO_VIDEO=1`):

- **Node.js 22.6+** (for `node --experimental-strip-types buildSeriesIndex.ts`)
- **Playwright** (`@playwright/test` installed or symlinked in `e2e/node_modules`)
- **ffmpeg** and **ffprobe** (audio mixing, H.264/AAC muxing, subtitle embedding)
- **qrencode** (optional; generates outro SVG QR code, falls back gracefully if missing)
- **One TTS provider** (auto-detected in priority order):
  1. `elevenlabs` (`ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID`)
  2. `edge-tts` (CLI on `PATH`)
  3. `piper` (CLI on `PATH` + `DEMO_PIPER_MODEL`)
  4. `openai` (`OPENAI_API_KEY`, when `OPENAI_BASE_URL` is unset)
  5. `say` (macOS built-in)
  6. `espeak-ng` or `espeak` (Linux CLI)
  7. `ffmpeg-flite` (zero-dependency fallback if ffmpeg has `libflite`)

## Replication Steps

### 1. Copy Reusable Templates

Copy the starter files from [`resources/`](./resources/) into the target subproject:

| Template                                                             | Destination                             | Notes                                                                                               |
| :------------------------------------------------------------------- | :-------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| [`resources/playwright.config.ts`](./resources/playwright.config.ts) | `<subproject>/e2e/playwright.config.ts` | Uses `1440x1000`, `workers: 1`, `DEMO_VIDEO=0` disables recording.                                  |
| [`resources/narrator.ts`](./resources/narrator.ts)                   | `<subproject>/e2e/narrator.ts`          | Drop-in; no subproject edits needed.                                                                |
| [`resources/uiMotion.ts`](./resources/uiMotion.ts)                   | `<subproject>/e2e/fixtures/uiMotion.ts` | Drop-in; provides `installDemoCursor`, `demoClick`, `demoType`, `demoSelect`.                       |
| [`resources/splash.ts`](./resources/splash.ts)                       | `<subproject>/e2e/fixtures/splash.ts`   | Configure via `createSplashHelpers({ brandLabel, repoUrl, installCmd, tokensCssPath })`.            |
| [`resources/demoReport.ts`](./resources/demoReport.ts)               | `<subproject>/e2e/demoReport.ts`        | Drop-in; configured via `new DemoReport({ demoDir, demoRoot, title, projectName, tokensCssPath })`. |
| [`resources/buildSeriesIndex.ts`](./resources/buildSeriesIndex.ts)   | `<subproject>/e2e/buildSeriesIndex.ts`  | Set `PROJECT_NAME` and optional `TOKENS_CSS_PATH` at the top.                                       |
| [`resources/demo.css`](./resources/demo.css)                         | `<subproject>/demo/demo.css`            | Persistent styling with fallback dark/light tokens.                                                 |
| [`resources/theme.js`](./resources/theme.js)                         | `<subproject>/demo/theme.js`            | Optional; omit if the subproject does not use ThemeCAD themes.                                      |

### 2. Configure `e2e/package.json` and `.gitignore`

Add `e2e/package.json` with `"type": "module"`, `@playwright/test`, `@types/node`, and standard scripts:

```json
{
  "name": "<subproject>-e2e",
  "private": true,
  "type": "module",
  "scripts": {
    "demo:series": "DEMO_VIDEO=1 playwright test --config ./playwright.config.ts demos/ && node --experimental-strip-types buildSeriesIndex.ts",
    "demo:series:fast": "DEMO_VIDEO=0 playwright test --config ./playwright.config.ts demos/ && node --experimental-strip-types buildSeriesIndex.ts",
    "demo:ep": "DEMO_VIDEO=1 playwright test --config ./playwright.config.ts",
    "demo:index": "node --experimental-strip-types buildSeriesIndex.ts"
  }
}
```

Ensure `e2e/.tts-cache/` and `e2e/test-results/` are in `.gitignore`.

### 3. Build the Subproject Harness (`e2e/fixtures/demoHarness.ts`)

Write a thin `setupEpisode()` helper tailored to the subproject's runtime. See
[`references/episode-patterns.md`](./references/episode-patterns.md) for the full
harness and episode spec skeleton. At minimum, `setupEpisode()` must:

1. Instantiate `DemoReport` (targeting `demo/series/<slug>`) and `DemoNarrator`.
2. Call `demo.init()` and `await narrator.prerender(options.narrationLines)` **before**
   the test opens a recorded page (so TTS synthesis latency never stalls video capture).
3. Start an isolated app server (e.g., Vite preview/dev, static HTTP server, or local
   backend on an ephemeral port) and any deterministic mock servers (e.g., mock LLM/API).
4. Return `stopAll(passed, rawVideoPath)` that calls `narrator.composeVideo(rawVideoPath, demo.demoDir, "video")`,
   attaches video metadata via `demo.setVideo(...)`, writes `demo.write()`, cleans up
   `narrator.cleanup()`, and stops servers.

### 4. Author Episode Specs (`e2e/demos/NN-<slug>.spec.ts`)

Design 3–8 focused episodes (30–90 seconds each). For each episode:

1. Declare all spoken lines in a top-level `const NARRATION = { ... } as const;` object
   and pass `Object.values(NARRATION)` to `setupEpisode()` for upfront prerendering.
2. In the test body:
   - Call `narrator.start()` and `await installDemoCursor(page, paced)` (`const paced = narrator.enabled`).
   - Show the intro card with `showIntroSplash(page, narrator, { badge, title, subtitle, commands })`.
   - Navigate to the app, assert readiness, and alternate:
     - `await narrator.say(page, NARRATION.intro)` — hold frame while speaking.
     - `await narrator.speakDuring(page, NARRATION.step, async () => { ... })` — perform paced UI actions (`demoClick`, `demoType`, `demoSelect`) in sync with narration.
     - `await demo.capture(page, "slug", "Caption...")` — capture clean screenshots (cursor overlay auto-hides).
   - End with `await showOutroSplash(page, narrator)`.
3. In `test.afterEach`, capture `rawVideoPath = await page.video()?.path()` and
   `demo.endSection(...)`; in `test.afterAll`, call `await ep?.stopAll(passed, rawVideoPath)`.

### 5. Run & Verify

1. **Fast validation (no video/TTS, seconds per episode):**
   ```bash
   cd <subproject>/e2e && npm run demo:series:fast
   ```
   Verify all specs pass and `demo/series/index.html` plus every episode's
   `index.html` and `screenshots/*.png` are generated cleanly.
2. **Single-episode recorded test:**
   ```bash
   cd <subproject>/e2e && npm run demo:ep -- demos/01-<slug>.spec.ts && npm run demo:index
   ```
   Verify `demo/series/01-<slug>/video.mp4`, `video.srt`, and `video.vtt` exist
   and probe cleanly with `ffprobe`.
3. **Full narrated series:**
   ```bash
   cd <subproject>/e2e && npm run demo:series
   ```
   Serve `<subproject>/demo/` over a local HTTP server (not `file://`, so `<track>`
   WebVTT subtitles load in browsers) and visually inspect `series/index.html` and
   one episode's playback.

## Environment Variables

| Variable              | Default          | Purpose                                                                                                    |
| :-------------------- | :--------------- | :--------------------------------------------------------------------------------------------------------- |
| `DEMO_VIDEO`          | `1`              | Set to `0` for fast headless E2E runs (skips video, TTS, cursor pacing, splashes).                         |
| `DEMO_TTS_PROVIDER`   | `auto`           | Force provider: `elevenlabs`, `edge-tts`, `piper`, `openai`, `say`, `espeak-ng`, `espeak`, `ffmpeg-flite`. |
| `DEMO_TTS_VOICE`      | provider default | Override TTS voice name or ElevenLabs voice ID.                                                            |
| `DEMO_TTS_MODEL`      | provider default | Override TTS model (`eleven_multilingual_v2`, `tts-1`, etc.).                                              |
| `DEMO_TTS_CACHE`      | `1`              | Set to `0` to bypass `.tts-cache/`.                                                                        |
| `DEMO_TTS_CACHE_DIR`  | `e2e/.tts-cache` | Custom disk cache directory (can be shared across subprojects).                                            |
| `DEMO_BURN_SUBTITLES` | `0`              | Set to `1` to burn styled subtitles into the video frames in addition to `mov_text`/SRT/VTT.               |
| `DEMO_THEME`          | `system`         | Default `data-theme` for splash cards and generated HTML reports.                                          |
