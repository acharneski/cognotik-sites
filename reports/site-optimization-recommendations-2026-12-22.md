# Cognotik Sites — Site Optimization Recommendations (2026-12-22)

> **Source Data:** [`reports/site-map.json`](site-map.json) (generated `2026-12-22T15:41:38Z`, 480 s crawl via `sitedr` + Playwright)
> **Scope:** 24 audited sites (4 webring hubs, 18 `*.cognotik.com` linked subdomains, 2 owner-collapsed GitHub Pages hosts) · 733 crawled pages · 15,722 network assets
> **Previous Baseline:** [`reports/site-optimization-recommendations.md`](site-optimization-recommendations.md) (`2026-12-22T03:44:41Z`, 50 sites · 733 pages · 22,184 assets)

---

## 1. Executive Summary & Progress Delta

Major improvements have already landed since the earlier `03:44Z` crawl: P95 page load time dropped from **> 21 s down to 2.69 s**, total network assets fell by **29.1%** (22,184 → 15,722), console warnings dropped by **93.6%** (94 → 6), the `essays.cognotik.com` math-iframe storm and `video.html` autoplay stalls were resolved, `github.io` mirrors were consolidated under owner domains (28 → 2), `robots.txt` was deployed to 12+ subdomains, and `/llms.txt` was added to `games.cognotik.com` and `math.cognotik.com`.

However, the fresh crawl exposes **three newly isolated runtime defects** (including a **17-error render-loop crash** on `games.cognotik.com/games/bridges/`), persistent site-wide failures on **`cognotik.com`** (21/21 pages in error), **15–20 MB eager data/video downloads** on a few remaining pages, and **two shared templates** (`*/demo/series/*` and `*/argument-analysis/*`) responsible for **217 of the 401 warning pages**.

### Baseline vs. Current Scorecard

| Metric | Prior (`03:44Z`) | Current (`15:41Z`) | Delta | Primary Driver(s) Now |
| --- | ---: | ---: | ---: | --- |
| **Sites Audited** | 50 | **24** | -26 | GitHub Pages collapsed to 2 owner domains |
| **Pages Crawled / Snapshots** | 733 | **733** | 0 | Capped at 120 pages/site on the 4 largest hubs |
| **Healthy / Warning / Error Pages** | 347 / 361 / 25 | **304 / 401 / 28** | -43 / +40 / +3 | 21 errors on `cognotik.com`; 217 warnings in 2 templates |
| **HTTP Error Pages / Dead DNS** | 5 | **5** | 0 | 2 dead subdomains (`gitscope`, `hosted`), 3 HTTP 403s |
| **Uncaught Page Errors** | 0 | **17** (1 page) | +17 | **Regression:** `games.cognotik.com/games/bridges/` |
| **Console Errors** | 41 (23 pages) | **44** (25 pages) | +3 | `cognotik.com` (39), `math` (2), `tools` (2), `essays` (1) |
| **Console Warnings** | 94 (19 pages) | **6** (2 pages) | **-88** | `games.cognotik.com/` WebGL (4), `math` `primegen` (2) |
| **`sitedr` Errors / Warnings** | 9 / 761 | **9 / 843** | 0 / +82 | `tools` 49 bad sitemap URLs; `cognotik.com` 403; template meta |
| **Total Network Assets** | 22,184 | **15,722** | **-6,462** | `video.html` autoplay & essay math-iframe storm fixed |
| **P50 / P95 / Max Load Time** | — / >21 s / 24.9 s | **1.53 s / 2.69 s / 22.37 s** | **-87% P95** | Outliers: `games/` (22.4 s), `sitedr` demo (20.8 s), `rts/` (10.4 s) |
| **P50 / P95 / Max Payload** | — / — / 63.75 MB | **225 KB / 1.17 MB / 31.27 MB** | **-51% Max** | `acharneski.github.io` (31.3 MB); `games/` (19.7 MB); `aol/` (18.2 MB) |
| **Orphan Sitemap Pages** | 498 (5 sites) | **162** (3 sites) | **-336** | `games` (101), `tools` (57), `cognotik.com` (4) |
| **Linked Pages Missing from Sitemap** | 192 (5 sites) | **42** (4 sites) | **-150** | `games` (21), `tools` (11), `math` (7), `cognotik.com` (3) |

---

## 2. P0 — Critical Runtime Crashes, Availability & Broken Links

These 6 items account for **100% of error pages (28/28)**, **100% of uncaught page errors (17/17)**, **100% of console errors (44/44)**, and **100% of `sitedr` errors (9/9)**.

### 2.1 Fix Uncaught Render-Loop Crash in `games.cognotik.com/games/bridges/` (17 Page Errors)
- **Evidence:** `https://games.cognotik.com/games/bridges/` throws **17 uncaught `TypeError`s** on load:
  ```text
  TypeError: Cannot read properties of null (reading 'elapsedTime')
      at Renderer._loop (https://games.cognotik.com/games/bridges/src/render/Renderer.js:279:39)
  ```
- **Verified Root Cause:** In `Games/games/bridges/src/render/Renderer.js` (lines 275–279), the `THREE.Clock` → `THREE.Timer` migration updated `getDelta()` to check `this.timer`, leaving `this.clock` as `null`, but line 279 still dereferences `this.clock.elapsedTime`:
  ```js
  if (this.timer) this.timer.update();
  const dt = Math.min(this.timer ? this.timer.getDelta() : this.clock.getDelta(), 0.05);
  ...
  this.boardMesh?.update(this.clock.elapsedTime); // crashes every frame when this.clock === null
  ```
- **Recommendation:**
  1. Replace `this.clock.elapsedTime` on line 279 with `this.timer ? this.timer.getElapsed() : this.clock.elapsedTime`.
  2. Grep `Games/` and `Math/` for any other `.elapsedTime` references left over from the `THREE.Timer` migration.

### 2.2 Fix `math.cognotik.com/essays/primegen/` HTTP 403 (`marked.js`) & Duplicate Module Warning
- **Evidence:** `https://math.cognotik.com/essays/primegen/` logs **2 console errors** (HTTP 403 on `https://math.cognotik.com/essays/primegen/marked.js`) and **2 console warnings** (`Duplicate definition of module 'marked'`).
- **Verified Root Cause:** `Math/essays/primegen/js/experiments-primegen-index-3.js` (lines 111–136) loads `marked.min.js` and also invokes AMD `require(['marked'])`, which collides with the already-defined AMD module and triggers a fallback fetch to `./marked.js` (which does not exist in S3 → CloudFront 403).
- **Recommendation:** Load the vendored `js/marked.min.js` once directly (or check `window.marked` before invoking AMD `require`) and remove the broken `./marked.js` fallback path.

### 2.3 Strip Injected Chrome Extension Script from `essays.cognotik.com`
- **Evidence:** `https://essays.cognotik.com/articles/how-to-clean-your-room-like-a-champion/source.html` is the **only error page on `essays.cognotik.com`** (1 CSP console error + 1 failed network request).
- **Verified Root Cause:** Line 620 of `essays/articles/how-to-clean-your-room-like-a-champion/source.html` contains a hardcoded browser-extension tag left behind from saving a webpage:
  ```html
  <script src="chrome-extension://ajdpfmkffanmkhejnopjppegokpogffp/assets/prompt.js"></script></head>
  ```
- **Recommendation:** Delete that `<script>` tag from `source.html` and add a check in `essays` validation to reject `chrome-extension://` URLs in built HTML.

### 2.4 Repair `cognotik.com` Site-Wide Failures (21/21 Error Pages, 39 Console Errors, 21 Broken Favicons)
- **Evidence:** Every single crawled page on `cognotik.com` (21/21) is marked `error`:
  1. **GitHub API 404 (36+ console errors across 18+ pages):** `assets/scripts/github-api.js:18` fetches `https://api.github.com/repos/cognotik/cognotik/releases/latest`, which returns HTTP 404 and logs two `console.error` entries per page view.
  2. **Broken Favicon (21/21 pages):** `https://cognotik.com/favicon.ico` returns **HTTP 403** (`application/xml`, S3 `AccessDenied`), leaving all 21 pages with `brokenCount: 1` and no valid primary icon.
  3. **Broken Page (`https://cognotik.com/platform-architecture.html`):** Returns **HTTP 403** (S3 XML), triggering 4 `sitedr` errors (`Page returned HTTP 403`, `Missing <title>`, `Missing mobile viewport`, `1 broken internal link`) and `Missing lang attribute`.
- **Recommendation:**
  1. Update `github-api.js` to point at the active release repository (or ship a build-time static `release.json` to avoid GitHub API rate limits and 404s) and handle non-200 responses silently without `console.error`.
  2. Publish `favicon.svg` / `favicon.ico` at the root of `cognotik.com` and declare `<link rel="icon">` in the shared head template.
  3. Restore `platform-architecture.html` or redirect/repoint internal links to `architecture.html`, and add a CloudFront custom `403 → 404` HTML error page.

### 2.5 Resolve Dead DNS Subdomains (`gitscope.cognotik.com` & `hosted.cognotik.com`)
- **Evidence:** Both hosts fail with `net::ERR_NAME_NOT_RESOLVED` (4 failed requests). `siteEdges` shows:
  - `https://cognotik.com/` → `https://hosted.cognotik.com/` (**21 links** — site-wide header/footer).
  - `https://sitedr.cognotik.com/` → `https://gitscope.cognotik.com/` (**1 link**) and `https://hosted.cognotik.com/` (**1 link**).
- **Recommendation:** Either update/remove all 23 outbound links across `cognotik.com` and `sitedr.cognotik.com`, or provision Route 53 + CloudFront redirects (e.g., `gitscope.cognotik.com` → `https://git.cognotik.com/`).

### 2.6 Fix HTTP 403 Demo Directories & 49 Broken/Redirecting Sitemap URLs on `tools.cognotik.com`
- **Evidence:**
  - `https://tools.cognotik.com/tools/interview/demo/` and `https://tools.cognotik.com/tools/Temple8/demo/` return **HTTP 403** (6 `sitedr` errors + 2 console errors) because `demo/series/*` back-links point to `/demo/` directories that have no `index.html`.
  - `tools.cognotik.com` still has **49 sitemap URLs returning errors, redirects, or `noindex`** out of 91 total URLs in `Tools/sitemap.xml`.
- **Recommendation:**
  1. Generate an `index.html` (or CloudFront redirect to `demo/series/` or `/companion/<tool>/`) for `/tools/interview/demo/` and `/tools/Temple8/demo/`, and update `@cognotik/e2e-demo-kit` breadcrumb back-links so they never point to indexless parent directories.
  2. Audit `Tools/sitemap.xml` in `validate.sh` so only `200 OK`, canonical, trailing-slash, indexable URLs are emitted.

---

## 3. P1 — Performance, Payload & Network Bottlenecks

With `video.html` autoplay and `essays.cognotik.com` math-iframe storms resolved, the remaining performance outliers are sharply concentrated in a handful of specific pages and assets.

### 3.1 Fix `games.cognotik.com/` Homepage Stall (19.70 MB, 124 Requests, 22.37 s, 4 WebGL Warnings)
- **Evidence:** `https://games.cognotik.com/` is now the **slowest and heaviest `*.cognotik.com` page** (`22,373 ms`, `19.70 MB`, `124` requests):
  - Eagerly streams **`https://games.cognotik.com/games/aol/demo/demo.mp4` (15.32 MB, HTTP 206)** on initial homepage load.
  - Downloads `https://games.cognotik.com/lib/three/three.module.js` (**1.32 MB**) **twice** (2.64 MB total).
  - Loads **64 SVGs** and **16 WebPs** eagerly.
  - Emits **4 WebGL console warnings**: `GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels`.
- **Recommendation:**
  1. Do not autoplay/preload `demo.mp4` on the `games.cognotik.com/` catalog page; render a static WebP poster and load video only on hover/click or inside a modal.
  2. Deduplicate the `three.module.js` import (ensure consistent specifier/importmap across homepage scripts so the browser fetches it once).
  3. Add `loading="lazy"` to off-screen game cards and avoid synchronous WebGL `readPixels` calls during the homepage render loop.
- **Expected Impact:** Drops `games.cognotik.com/` from **19.70 MB / 22.4 s** to **< 2 MB / < 2.5 s** and eliminates 4 of the 6 remaining console warnings site-wide.

### 3.2 Lazy-Load or Split Massive Static Data Files (`aol`, `gravitic-portals`, `ecdc`)
- **Evidence:** Three interactive apps download **5–18 MB of static data** unconditionally on initial load:
  - `https://aol.cognotik.com/` (**18.21 MB**, 79 reqs, 2.77 s): eagerly fetches **`/src/patterns/lifewiki.generated.json` (17.84 MB)** plus 75 unbundled `.js` modules.
  - `https://math.cognotik.com/experiments/gravitic-portals/` (**14.77 MB**, 40 reqs, 3.14 s): eagerly fetches **`assets/field-table.bin` (14.71 MB, 1.18 s)** plus 36 unbundled `.js` modules.
  - `https://ecdc.cognotik.com/` (all 16 crawled pages, **5.70–5.72 MB**, 37 reqs, 2.5–4.1 s): even on non-wiki `/?codec=...` pages, eagerly fetches **`/wiki/data/index.json` (2.96 MB)**, **`/wiki/data/tree/tree.ltmap` (1.20 MB)**, and **`/wiki/data/redirects.json` (0.90 MB)** = **5.06 MB** of wiki data.
- **Recommendation:**
  1. **`aol.cognotik.com`:** Split `lifewiki.generated.json` into a tiny searchable metadata index (~200 KB) + on-demand per-category or per-pattern RLE chunks fetched only when the user opens the Pattern Zoo; bundle the 75 `.js` files with Vite/esbuild.
  2. **`gravitic-portals`:** Quantize `field-table.bin` (e.g., Float16/Int16 + gzip/brotli, typically 60–75% smaller) and load it asynchronously after the UI shell renders with a progress indicator.
  3. **`ecdc.cognotik.com`:** Gate `/wiki/data/*` fetches so they load **only** when the user navigates to `/wiki/` or activates the Wikipedia demo tab, cutting initial `ecdc.cognotik.com/` payload from **5.70 MB → ~650 KB**.

### 3.3 Eliminate 200-Request Waterfalls & Unbundled ESM Storms (`dihedral`, `slingshot-field`, `tartlet`, `rotor`)
- **Evidence:** Four `*.cognotik.com` pages hit **98–200 requests** on boot:
  - `https://math.cognotik.com/experiments/dihedral/` (**200 reqs**, 0.14 MB): pulls **191 `.mjs` files** from `esm.sh` (including Node polyfills like `esm.sh/node/string_decoder.mjs`).
  - `https://math.cognotik.com/experiments/slingshot-field/` (**200 reqs**, 0.35 MB): pulls **196 `.js` files** because multiple `encounterWorker.js` module workers each re-fetch the unbundled module graph.
  - `https://tartlet.cognotik.com/` (**200 reqs**, 1.40 MB, 3.33 s): eagerly fetches **156 `.tartlet` + 36 `.json`** files on boot.
  - `https://rotor.cognotik.com/` (**98 reqs**, 2.44 s): loads **35 `.mjs` + 15 `.css`** files from `esm.sh`/`jsdelivr` (Milkdown/ProseMirror) plus eager `apis.google.com/js/api.js` and `accounts.google.com/gsi/client`.
- **Recommendation:**
  1. Bundle `dihedral`, `slingshot-field` (including its worker entry point), and `rotor`'s Milkdown/ProseMirror dependencies at build time (Vite/esbuild), eliminating external `esm.sh` waterfalls and third-party CDN fragility.
  2. On `tartlet.cognotik.com/`, fetch only `albums/manifest.json` on boot and load `.tartlet` tracks lazily when an album or track is selected.
  3. On `rotor.cognotik.com/`, defer Google Drive/Identity SDK scripts until the user clicks "Sign in" or "Open from Drive".

### 3.4 Lazy-Load & Compress Heavy Media Pages (`sitedr` Demo & Essay PNGs)
- **Evidence:**
  - `https://sitedr.cognotik.com/demos/cognotik-crawl/` (**5.83 MB**, **135 reqs**, **20.80 s**): eagerly loads **68 `.jpg` thumbnails (5.08 MB)** + **59 SVGs** + duplicate `math.cognotik.com/icon.png` (340 KB × 2).
  - Three `essays.cognotik.com` articles still ship large uncompressed PNGs:
    - `on-the-secret-plans-and-motives-of-the-rich-classes-of-todays-world/`: **7.75 MB** (5 PNGs = **7.31 MB**, e.g. `2.17 MB`, `1.74 MB`, `1.58 MB`).
    - `corporate-ideation-antipatterns-and-the-generative-shift/`: **4.45 MB**.
    - `extended-quantum-groundhoggery-a-complete-field-theory/`: **3.73 MB**.
- **Recommendation:**
  1. Add `loading="lazy" decoding="async"` to all snapshot thumbnails in the `sitedr` crawl-map HTML generator (and convert thumbnails to WebP).
  2. Run a repo-wide PNG → WebP/AVIF conversion pass across `essays/articles/*/images/` (typically an **85–90% size reduction**) and enforce `loading="lazy"` + explicit `width`/`height` in the essay renderer.

### 3.5 Defer External API Boot Calls on `rts.cognotik.com/` (10.41 s) & Audit `companion/tartlet/` (16.49 s)
- **Evidence:**
  - `https://rts.cognotik.com/` dropped from **30.99 MB → 1.41 MB** (WebR boot fixed!), but still takes **10.41 s** because it eagerly queries `https://api.db.nomics.world/v22/series/FED/...` on boot (1,425 ms × 2 + 1,175 ms).
  - `https://tools.cognotik.com/companion/tartlet/` took **16.49 s** despite only 24 requests / 130 KB (all subresources < 200 ms), indicating a post-load script/audio/iframe timer holding `networkidle` open.
- **Recommendation:**
  1. On `rts.cognotik.com/`, bundle a lightweight cached fallback sample dataset (or defer `api.db.nomics.world` fetches until after first paint / user tab selection) and deduplicate the repeated `RIFSPFF_N.M` fetch.
  2. Inspect `tools.cognotik.com/companion/tartlet/` for long-polling or embedded `<tartlet-player>` startup loops that delay `load`/`networkidle`.

### 3.6 Enable CloudFront Brotli Compression & Audit `sitedr` Compression Detection
- **Evidence:** `sitedr` reports `HTML response served without gzip/brotli compression` on **21 of 24 sites (700 of 733 pages)**.
- **Recommendation:**
  1. Migrate CloudFront Terraform distributions (`essays`, `Tools`, `Games`, `Math`, and standalone tool subdomains) from legacy `forwarded_values` blocks to AWS Managed `CachingOptimized` (or a custom `aws_cloudfront_cache_policy` with `enable_accept_encoding_brotli = true` and `enable_accept_encoding_gzip = true`).
  2. Verify `Tools/tools/site-doctor/crates/sitedr-core/src/http.rs` sends `Accept-Encoding: br, gzip` and inspects the raw `Content-Encoding` header prior to automatic client decompression so `sitedr` accurately reflects live compression.

---

## 4. P2 — SEO, Social Metadata, Crawlability & Information Architecture

### 4.1 Fix Two Shared Templates to Eliminate 217+ Warning Pages in Two PRs
- **Evidence:** Over half of all 401 warning pages (and > 75% of `*.cognotik.com` warning pages) come from just **two shared templates** missing `<meta name="description">`, `<meta property="og:image">`, and `<link rel="canonical">`:
  1. **`@cognotik/e2e-demo-kit` `*/demo/series/*` pages (159 warning pages):** `tools.cognotik.com` (65), `math.cognotik.com` (52), `games.cognotik.com` (42).
  2. **`essays` companion analysis templates (58 warning pages):** `*/argument-analysis/*` (57 pages) and `*/rich-report/*` (1 page) on `essays.cognotik.com`.
  3. **Small remaining gaps (24 pages):** `cognotik.com` (18 pages missing `og:image`), `pcad.cognotik.com` (4 doc pages: `language.html`, `onboarding.html`, `pointcad-cli.html`, `pointcad-language.html`), `temple8.cognotik.com/` (1), `sitedr.cognotik.com/demos/cognotik-crawl/` (1).
- **Recommendation:**
  1. Update the `@cognotik/e2e-demo-kit` HTML generator (or hub `apply-seo.ts`) to inject `description`, `og:image` (episode hero screenshot or hub default), and `canonical` on every `demo/series/` index and episode page.
  2. Update the `essays` `argument-analysis` and `rich-report` HTML templates/build step to inherit each essay's `description`, `og:image`, and self-referencing `canonical`.
  3. Add default `og:image` tags to `cognotik.com`, the 4 `pcad` docs pages, `temple8`, and `sitedr`'s demo page.

### 4.2 Static Per-Item Landing Pages & Non-Dynamic Index Listings for `Tools` and `Math`
- **Evidence:**
  - **162 sitemap URLs still have zero inbound internal links (orphans):** `games.cognotik.com` (101), `tools.cognotik.com` (57), `cognotik.com` (4).
  - **42 indexable linked pages are missing from `sitemap.xml`:** `games.cognotik.com` (21), `tools.cognotik.com` (11), `math.cognotik.com` (7), `cognotik.com` (3).
  - As tracked in [`Tools/tools/site-doctor/notes.md`](../Tools/tools/site-doctor/notes.md), `Tools` and `Math` need static, independently linkable landing pages for each tool/experiment (mirroring `Games`'s `/companion/<slug>/` pattern) backed by a **non-dynamic HTML index listing page** so search engines and direct links work without JS catalog hydration.
- **Recommendation:**
  1. **Tools:** Generate an independent static landing page for every tool under `/companion/<slug>/` and pre-render a static, crawlable HTML index listing on `tools.cognotik.com/` (or `/directory/`) linking to every tool landing page.
  2. **Math:** Surface every experiment's static landing page via a non-dynamic HTML index listing on `math.cognotik.com/` (matching `Games`).
  3. **Games & Sitemap Sync:** Link the 101 orphaned `games.cognotik.com` sitemap pages from the static catalog / companion pages, and reconcile `generate-sitemap.js` across `Games`, `Tools`, `Math`, and `cognotik.com` so the sitemap and static link graph match 1:1.

### 4.3 Consolidate or Retire Stale GitHub Pages Mirrors (`acharneski.github.io` & `simiacryptus.github.io`)
- **Evidence:** The 2 GitHub Pages hosts account for **149 of the 401 warning pages (37.2%)**:
  - `https://acharneski.github.io/` (122 pages, 100% warning): still serves an **older, unoptimized copy of `essays.cognotik.com`** — including the **31.27 MB** `the-ox-a-modern-parable-of-self-discovery/` PNGs, **10+ pages hitting 200 requests** from the old `md2.cognotik.com/sandbox/math.html` iframe storm (taking up to 14.4 s), 77 truncated `<title>` tags, no CSP/HSTS, and `robots.txt` 404.
  - `https://simiacryptus.github.io/` (27 pages, 100% warning): missing CSP, `robots.txt` 404, and duplicate tool/math pages.
- **Recommendation:**
  1. For every GitHub Pages repo that has a canonical `*.cognotik.com` home, emit `<link rel="canonical" href="https://<canonical-host>/...">` and `<meta name="robots" content="noindex, follow">` (or a lightweight meta-refresh redirect stub) so search engines consolidate authority onto `*.cognotik.com`.
  2. Either re-sync `acharneski.github.io/essays/` from the current `essays` build or replace it with canonical redirects to `https://essays.cognotik.com/`.

### 4.4 Finish `robots.txt` & `/llms.txt` Rollout
- **Evidence:**
  - **Only 2 `*.cognotik.com` subdomains** still fail `robots.txt` (HTTP 403): `interview.cognotik.com` and `tartlet.cognotik.com`.
  - **4 sites** now publish `/llms.txt` (`essays`, `games`, `math`, `rts`), but `games.cognotik.com/llms.txt` and `rts.cognotik.com/llms.txt` have **formatting warnings**, and `tools.cognotik.com` + `cognotik.com` still lack `/llms.txt`.
- **Recommendation:**
  1. Deploy `robots.txt` to `interview.cognotik.com` and `tartlet.cognotik.com` (achieving **100% `robots.txt` coverage** across all live `*.cognotik.com` hosts).
  2. Fix the formatting warnings in `games.cognotik.com/llms.txt` and `rts.cognotik.com/llms.txt`, and generate `/llms.txt` for `tools.cognotik.com` and `cognotik.com`.

### 4.5 Title & Meta Description Length Hygiene
- **Evidence:**
  - **Truncated `<title>` (> ~60 chars):** `essays.cognotik.com` (37 pages; 77 on stale `acharneski.github.io`), `cognotik.com` (3), `math.cognotik.com` (2).
  - **Long meta description (> ~160 chars):** `pcad.cognotik.com` (1), `temple8.cognotik.com` (1), `simiacryptus.github.io` (1).
- **Recommendation:** Shorten title suffixes (e.g., `· Cognotik` instead of `· Cognotik Essays` when base title > 45 chars) in the `essays` build script and trim the 3 remaining descriptions to ≤ 155 characters.

---

## 5. P3 — Security Header Parity & CSP Hardening

### 5.1 Achieve 100% Security Header Parity on `*.cognotik.com`
- **Evidence:** Only **3 live `*.cognotik.com` sites** (43 pages total) are still missing `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`:
  - `git.cognotik.com` (**24 warning pages** — 100% of its warnings are missing CSP/HSTS)
  - `cognotik.com` (**18 pages**)
  - `aol.cognotik.com` (**1 warning page**)
- **Recommendation:** Attach the shared CloudFront `aws_cloudfront_response_headers_policy` (modeled on `essays/terraform/security_headers.tf`) to `git.cognotik.com`, `cognotik.com`, and `aol.cognotik.com`. This single Terraform change turns `git.cognotik.com` (24/24) and `aol.cognotik.com` (1/1) **100% healthy**.

### 5.2 Gradually Tighten CSP (`unsafe-inline` / `unsafe-eval`)
- **Evidence:** 17 `*.cognotik.com` sites (510 pages) are flagged at `info` severity for permitting `'unsafe-inline'` or `'unsafe-eval'` in CSP.
- **Recommendation:** Replace inline theme-init `<script>` blocks with external scripts or SHA-256 hashes where practical, and restrict `'wasm-unsafe-eval'` strictly to WASM-enabled apps (`ecdc`, `rts`).

---

## 6. Per-Site Health Matrix (All 24 Audited Sites)

| Site | Category | Status | Pages (H / W / E) | cErr / cWarn / pErr | `robots` / `llms` | Primary Action Needed |
| --- | --- | --- | ---: | ---: | --- | --- |
| `essays.cognotik.com` | webring | error | 120 (61 / 58 / 1) | 1 / 0 / 0 | 200 / yes | Strip `chrome-extension://` in `source.html`; add meta to 57 `argument-analysis` pages; WebP PNGs |
| `games.cognotik.com` | webring | error | 120 (76 / 43 / 1) | 0 / 4 / **17** | 200 / warn | Fix `bridges/Renderer.js:279`; stop `demo.mp4` on `/`; fix 42 `demo/series` meta & 101 orphans |
| `math.cognotik.com` | webring | error | 120 (65 / 54 / 1) | 2 / 2 / 0 | 200 / yes | Fix `primegen` `marked.js` 403; bundle `dihedral`/`slingshot`; fix 52 `demo/series` meta; static index |
| `tools.cognotik.com` | webring | error | 104 (36 / 66 / 2) | 2 / 0 / 0 | 200 / no | Fix 2 `/demo/` 403s & 49 bad sitemap URLs; fix 65 `demo/series` meta; static landing pages + `/llms.txt` |
| `cognotik.com` | linked | error | 21 (0 / 0 / **21**) | **39** / 0 / 0 | 200 / no | Fix `github-api.js` 404, `favicon.ico` 403, `platform-architecture.html` 403, 21 `hosted` links, headers, `og:image` |
| `gitscope.cognotik.com` | linked | error | 1 (0 / 0 / 1) | 0 / 0 / 0 | — / no | Dead DNS: redirect to `git.cognotik.com` or remove link on `sitedr.cognotik.com` |
| `hosted.cognotik.com` | linked | error | 1 (0 / 0 / 1) | 0 / 0 / 0 | — / no | Dead DNS: remove/update 21 links on `cognotik.com` + 1 on `sitedr.cognotik.com` |
| `git.cognotik.com` | linked | warning | 24 (0 / 24 / 0) | 0 / 0 / 0 | 200 / no | Attach CloudFront security headers policy (CSP + HSTS) → 100% healthy |
| `pcad.cognotik.com` | linked | warning | 15 (11 / 4 / 0) | 0 / 0 / 0 | 200 / no | Add `og:image` to 4 doc pages; trim 1 long meta description |
| `sitedr.cognotik.com` | linked | warning | 2 (1 / 1 / 0) | 0 / 0 / 0 | 200 / no | Lazy-load 68 thumbnails on `/demos/cognotik-crawl/`; add `og:image`; remove 2 dead links |
| `aol.cognotik.com` | linked | warning | 1 (0 / 1 / 0) | 0 / 0 / 0 | 200 / no | Attach CloudFront security headers; split/lazy-load 17.84 MB `lifewiki.generated.json` |
| `temple8.cognotik.com` | linked | warning | 1 (0 / 1 / 0) | 0 / 0 / 0 | 200 / no | Add `og:image` and shorten meta description |
| `ecdc.cognotik.com` | linked | healthy | 16 (16 / 0 / 0) | 0 / 0 / 0 | 200 / no | Perf: defer 5.06 MB `/wiki/data/*` on non-wiki pages |
| `tartlet.cognotik.com` | linked | healthy | 14 (14 / 0 / 0) | 0 / 0 / 0 | **403** / no | Deploy `robots.txt`; lazy-load 156 `.tartlet` tracks on demand |
| `calc.cognotik.com` | linked | healthy | 7 (7 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `interview.cognotik.com` | linked | healthy | 7 (7 / 0 / 0) | 0 / 0 / 0 | **403** / no | Deploy `robots.txt` |
| `md2.cognotik.com` | linked | healthy | 3 (3 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `img-pgp.cognotik.com` | linked | healthy | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `pw.cognotik.com` | linked | healthy | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `rotor.cognotik.com` | linked | healthy | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | Perf: bundle Milkdown/ProseMirror (98 reqs) & defer Google SDKs |
| `rts.cognotik.com` | linked | healthy | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / warn | Defer `api.db.nomics.world` boot fetches (10.4 s); fix `/llms.txt` warning |
| `vp.cognotik.com` | linked | healthy | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `acharneski.github.io` | gh-pages | warning | 122 (0 / 122 / 0) | 0 / 0 / 0 | 404 / no | Add cross-domain canonical/`noindex` or redirect to `essays.cognotik.com` |
| `simiacryptus.github.io` | gh-pages | warning | 27 (0 / 27 / 0) | 0 / 0 / 0 | 404 / no | Add cross-domain canonical/`noindex` pointing to `*.cognotik.com` |

---

## 7. Prioritized Implementation Roadmap

| Phase | Target | Concrete Actions | Expected Impact |
| --- | --- | --- | --- |
| **Phase 1: Immediate Bugfixes** *(1 day)* | Zero Errors & Crashes | 1. Fix `Games/games/bridges/src/render/Renderer.js:279` (`this.timer.getElapsed()`).<br>2. Fix `Math/essays/primegen/` `marked.js` 403 & duplicate module warning.<br>3. Remove `chrome-extension://` tag from `how-to-clean-your-room-like-a-champion/source.html`.<br>4. Fix `cognotik.com`: `github-api.js` 404, `favicon.ico` 403, `platform-architecture.html` 403, and 21 `hosted.cognotik.com` links.<br>5. Fix `/tools/interview/demo/` & `/tools/Temple8/demo/` 403s + 2 dead links on `sitedr.cognotik.com`. | **Error pages: 28 → 0**<br>**Page errors: 17 → 0**<br>**Console errors: 44 → 0**<br>**Broken favicons: 21 → 0** |
| **Phase 2: High-Leverage Templates & Perf** *(2–4 days)* | Eliminate 250+ Warnings & All > 5 s Loads | 1. Add `description`, `og:image`, `canonical` to `@cognotik/e2e-demo-kit` (`demo/series/*`) and `essays` (`argument-analysis/*`, `rich-report/*`) templates.<br>2. Stop eager `demo.mp4` + duplicate `three.module.js` + WebGL `ReadPixels` on `games.cognotik.com/`.<br>3. Lazy-load `sitedr` crawl thumbnails, `tartlet` tracks, `ecdc` `/wiki/data/*`, `aol` `lifewiki.generated.json`, and `rts` `db.nomics` fetches.<br>4. Attach CloudFront security headers to `git`, `cognotik.com`, `aol`; deploy `robots.txt` to `interview` & `tartlet`.<br>5. Convert remaining oversized essay PNGs to WebP. | **Warning pages (`*.cognotik.com`): 252 → < 15**<br>**Console warnings: 6 → 0**<br>**Max `*.cognotik.com` load time: 22.4 s → < 4 s**<br>**100% security headers & `robots.txt`** |
| **Phase 3: IA, Bundling & CDN** *(1–2 weeks)* | Crawlability, Bundling & Mirrors | 1. Build static per-item landing pages + non-dynamic index listings for `Tools` and `Math`; fix 49 bad `Tools` sitemap URLs and reconcile 162 orphans / 42 unindexed pages.<br>2. Bundle `dihedral`, `slingshot-field`, `rotor`, and `gravitic-portals` (quantize `field-table.bin`).<br>3. Migrate CloudFront distributions to Brotli+Gzip Cache Policies.<br>4. Add canonical/`noindex` or redirects on `acharneski.github.io` & `simiacryptus.github.io`.<br>5. Roll out `/llms.txt` to `tools` & `cognotik.com`; fix `games`/`rts` `/llms.txt` warnings; shorten long essay titles. | **Orphan pages: 162 → 0**<br>**Sitemap errors: 49 → 0**<br>**Brotli enabled site-wide**<br>**Eliminates duplicate `github.io` index bloat** |

### Verification Targets (Next `site-map.json` Crawl)
- `errorPages`: **28 → 0**
- `totalPageErrors`: **17 → 0**
- `totalConsoleErrors`: **44 → 0**
- `totalConsoleWarnings`: **6 → 0**
- `totalSitedrErrors`: **9 → 0**
- `warningPages` on `*.cognotik.com`: **252 → 0**
- Max load time on `*.cognotik.com`: **22.37 s → < 4.0 s** (P95 **< 2.0 s**)
