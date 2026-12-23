# Cognotik Sites — Site Optimization Recommendations (2026-12-23 · 01:58Z)

> **Source Data:** [`reports/site-map.json`](site-map.json) (generated `2026-12-23T01:58:21.841Z`, 361 s crawl via `sitedr` + Playwright)
> **Scope:** 23 audited sites (4 webring hubs, 17 `*.cognotik.com` linked subdomains, 2 GitHub Pages hosts) · 628 crawled pages · 8,797 network assets
> **Previous Baseline:** [`reports/site-optimization-recommendations-2026-12-22-1645z.md`](site-optimization-recommendations-2026-12-22-1645z.md) (`2026-12-22T16:45:18Z`, 23 sites · 732 pages · 15,085 assets)

---

## 1. Executive Summary & Progress Delta

A landmark set of fixes and URL-path migrations landed between the `16:45Z` and `01:58Z` crawls: **90.9% of all crawled pages (571/628) are now `healthy`**, **`*.cognotik.com` warning pages plunged by 97.9% (`96 → 2`)**, **max payload across the entire network fell from `31.27 MB` (5.72 MB on `*.cognotik.com`) to `2.57 MB`**, **total network assets dropped by 41.7% (`15,085 → 8,797`)**, and **20 of 20 live `*.cognotik.com` sites now serve `robots.txt` (`200 OK`)**.

Specifically, the following items from the `16:45Z` report are **verified resolved**:
- **`tools.cognotik.com` reached 99/99 healthy pages (0 console errors):** All 66 `demo/series/*` metadata warnings, both `/demo/` 403 errors, all 57 sitemap orphans, and 40 of 49 broken sitemap URLs are resolved; `/llms.txt` is now live.
- **`pcad.cognotik.com` reached 15/15 healthy:** All 4 doc-page `og:image` / `canonical` warnings are resolved.
- **`git.cognotik.com` security headers deployed:** All 24 missing-CSP/HSTS warning pages are cleared (with one small CSP `img-src` follow-up on `/git-untangle/`).
- **Major payload & request-count cuts verified:** `ecdc.cognotik.com/` dropped from `5.72 MB` → **`0.46 MB`**; `tartlet.cognotik.com/` dropped from `200 reqs` → **`12 reqs`**; `sitedr.cognotik.com/demos/cognotik-crawl/` dropped from `3.08 MB / 70 reqs` → **`26 KB / 3 reqs`**; `rts.cognotik.com/` replaced its blocking `api.db.nomics.world` calls with `/snapshots/us_treasury_yield_curve.json` (97 ms); `calc.cognotik.com/docs.html?doc=*` 20.6 s stalls are gone.
- **100% `robots.txt` on live `*.cognotik.com`:** `interview.cognotik.com` and `tartlet.cognotik.com` now return `200 OK`.
- **GitHub Pages footprint sharply reduced:** `acharneski.github.io` shrank from `122 pages (31.27 MB max)` → **`3 pages (0.77 MB max)`**, and `simiacryptus.github.io/wordsearch/` dropped from `8` → **`0` console warnings**.
- **Sitemap orphans cut by 93.9% (`66 → 4`):** `tools` (`57 → 0`) and `math` (`5 → 0`) now have zero orphan sitemap URLs.

**What remains is small, crisp, and heavily concentrated in two buckets — unpatched `cognotik.com` and minor fallout from the clean-URL migration:**
1. **Error pages (25 total):** `cognotik.com` (21) + `hosted.cognotik.com` (1, linked 21× from `cognotik.com`), plus **3 tiny regressions** from the recent URL-path and CSP rollouts: `math.cognotik.com/primegen/{explore,theory}/` (2 pages, 12 console errors from relative asset paths after URL rewrite) and `git.cognotik.com/git-untangle/` (1 page, 6 CSP `img-src` blocks on GitHub/Shields badges).
2. **`*.cognotik.com` warning pages (only 2 left!):** `games.cognotik.com/` (WebGL `ReadPixels` warning) and `aol.cognotik.com/` (missing CSP/HSTS).
3. **Post-migration URL & icon hygiene:** **113 HTTP 301 redirects** across 58 pages (legacy `/experiments/*`, `/games/*`, `/tools/*/demo/series/`, and `/docs.html?doc=*` links) and **37 broken relative favicons** on `calc`, `ecdc`, and `interview` `/docs/<slug>/` pages (plus 21 on `cognotik.com`).

### Baseline vs. Current Scorecard

| Metric | Prior (`16:45Z`) | Current (`01:58Z`) | Delta | Primary Driver(s) Now |
| --- | ---: | ---: | ---: | --- |
| **Sites Audited** | 23 | **23** | 0 | 4 webring, 17 `*.cognotik.com` linked, 2 GitHub Pages |
| **Pages Crawled / Snapshots** | 732 | **628** | -104 | `acharneski.github.io` pruned `122 → 3` |
| **Healthy / Warning / Error Pages** | 463 / 245 / 24 | **571 / 32 / 25** | **+108 / -213 / +1** | **90.9% healthy**; 16 of 21 `*.cognotik.com` sites healthy |
| **`*.cognotik.com` Warning Pages** | 96 | **2** | **-94 (-98%)** | Only `games.cognotik.com/` (1) & `aol.cognotik.com/` (1) |
| **HTTP Error Pages / Dead DNS** | 4 | **2** | **-2 (-50%)** | `cognotik.com/platform-architecture.html` (403) & `hosted.cognotik.com` (DNS) |
| **Uncaught Page Errors** | 0 | **0** | 0 | Zero uncaught exceptions across all 628 pages |
| **Console Errors** | 41 (23 pages) | **57** (24 pages) | +16 | `cognotik.com` (39), `math/primegen` (+12), `git/git-untangle` (+6) |
| **Console Warnings** | 12 (2 pages) | **4** (1 page) | **-8 (-67%)** | `games.cognotik.com/` WebGL `ReadPixels` (4) only |
| **`sitedr` Errors / Warnings** | 9 / 532 | **3 / 104** | **-6 / -428 (-80%)** | `tools` 9 redirecting sitemap URLs; `cognotik.com` & GH Pages headers/403/404 |
| **Total Network Assets** | 15,085 | **8,797** | **-6,288 (-42%)** | `tartlet`, `ecdc`, `sitedr` demo, and `acharneski.github.io` trimmed |
| **P50 / P95 / Max Load (`*.cognotik.com`)** | 1.44 s / 2.63 s / 20.65 s | **1.32 s / 2.40 s / 20.79 s** | **-0.12 s / -0.23 s** | 2 `tools` 20.6–20.8 s stalls; `rts` 9.97 s CPU boot; `math`/`games` 301s |
| **P50 / P95 / Max Payload (`*.cognotik.com`)** | 138 KB / 762 KB / 5.72 MB | **162 KB / 706 KB / 2.57 MB** | **-55% Max** | `temple8` (2.57 MB), `math/` (1.41 MB), `irrational-lattice` demos (1.35 MB) |
| **Max Requests (`*.cognotik.com`)** | 200 | **99** | **-101 (-51%)** | `bridges/play/` (99), `rotor/` (96), `aol/` (78), `games/` (75) |
| **Orphan Sitemap Pages** | 66 (3 sites) | **4** (1 site) | **-62 (-94%)** | `cognotik.com` (4) only; `tools` & `math` now **0** |
| **Linked Pages Missing from Sitemap** | 17 (4 sites) | **10** (4 sites) | **-7 (-41%)** | `math` (5), `cognotik.com` (3), `tools` (1), `vp` (1) |
| **Broken Favicons (Pages)** | 21 (1 site) | **58** (4 sites) | +37 | `cognotik.com` (21) + relative `/docs/` icons on `calc` (15), `ecdc` (11), `interview` (11) |
| **Subresource/Nav 3xx Redirects** | — | **113** (58 pages) | — | Legacy URL refs on `math` (51), `tools` (18), `games` (14), `calc`/`interview`/`ecdc` (30) |

---

## 2. P0 — Critical Errors, Regressions & Broken Endpoints

Fixing these **4 targeted items** takes `errorPages` from **25 → 0**, `totalConsoleErrors` from **57 → 0**, `totalFailedRequests` from **8 → 0**, and `totalSitedrErrors` on `*.cognotik.com` to **0**.

### 2.1 Fix `math.cognotik.com/primegen/` Broken Relative Asset Paths (2 Error Pages, 12 Console Errors)
- **Evidence:** `https://math.cognotik.com/primegen/explore/` and `https://math.cognotik.com/primegen/theory/` are the **only 2 non-healthy pages on `math.cognotik.com`** (118/120 healthy). Both emit the same 6 console errors (`Refused to apply style/execute script ... because its MIME type ('application/xml') is not executable`) and 3 HTTP 403 subresource errors:
  - `https://math.cognotik.com/primegen/theory/css/theory_browser.css` (403)
  - `https://math.cognotik.com/primegen/theory/js/main.js` (403)
  - `https://math.cognotik.com/primegen/js/marked.min.js` (403)
  - `https://math.cognotik.com/primegen/js/tex-mml-chtml.js` (403)
- **Verified Root Cause:** In `Math/essays/primegen/analysis/theory_browser.html` (lines 22 & 59), `./css/theory_browser.css`, `./js/main.js`, and `../js/marked.min.js` assume the page is served from `/essays/primegen/analysis/`. When served via the clean-URL rewrite at `/primegen/theory/` (and embedded by `/primegen/explore/`), relative `./` and `../` paths resolve to non-existent S3 keys under `/primegen/theory/` and `/primegen/js/` (while `/primegen/explore/js/marked.min.js` returns `200 OK`).
- **Recommendation:**
  1. Update `Math/essays/primegen/analysis/theory_browser.html` to reference root-absolute or rewrite-matched asset paths (e.g., `/essays/primegen/analysis/css/theory_browser.css`, `/essays/primegen/analysis/js/main.js`, `/lib/marked.min.js` or `/primegen/explore/js/marked.min.js`), or extend the CloudFront rewrite rule for `/primegen/theory/*` → `/essays/primegen/analysis/*`.
- **Expected Impact:** Immediately restores `math.cognotik.com` to **120/120 (100%) healthy** and eliminates **12 console errors** and **6 subresource 403s**.

### 2.2 Fix `git.cognotik.com/git-untangle/` CSP `img-src` Violations (1 Error Page, 6 Console Errors, 6 Failed Requests)
- **Evidence:** Deploying CloudFront CSP + HSTS on `git.cognotik.com` resolved all 24 previous warning pages (23/24 are now healthy!), leaving only `https://git.cognotik.com/git-untangle/` in `error` state with 6 CSP violations and 6 failed image requests (3 badges requested twice):
  - `https://github.com/SimiaCryptus/git-untangle/actions/workflows/ci.yml/badge.svg`
  - `https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg`
  - `https://img.shields.io/badge/app-git.cognotik.com%2Fscope-0ea5e9.svg`
- **Recommendation:**
  1. **Preferred:** Replace the 3 external badge `<img>` tags on `/git-untangle/` with lightweight local/inline SVG badges (eliminates third-party tracking/latency and keeps CSP `img-src` strict).
  2. **Alternative:** Add `https://github.com https://img.shields.io` to `img-src` in `git.cognotik.com`'s CloudFront `aws_cloudfront_response_headers_policy`.
- **Expected Impact:** Turns `git.cognotik.com` **24/24 (100%) healthy**, eliminating **6 console errors** and **6 of 8 total failed requests**.

### 2.3 Clear the Final 9 Redirecting Sitemap URLs on `tools.cognotik.com` (1 `sitedr` Error)
- **Evidence:** `tools.cognotik.com` is now **99/99 healthy** with 0 console errors, and bad sitemap URLs dropped from `49 → 9`. The exact 9 legacy URLs still redirecting (`301`) in the crawl are:
  - `/tools/entropy-codec/demo/series/` → `/entropy-codec/demos/`
  - `/tools/interview/demo/series/` → `/interview/demos/`
  - `/tools/Markdown2/demo/series/` → `/markdown2/demos/`
  - `/tools/RTS/demo/series/` → `/observatory/demos/`
  - `/tools/password-entropy/demo/series/` → `/password-entropy/demos/`
  - `/tools/point-cad/demo/series/` → `/point-cad/demos/`
  - `/tools/Rotor/demo/series/` → `/rotor/demos/`
  - `/tools/tartlet/demo/series/` → `/tartlet/demos/`
  - `/companion/tartlet/` → `/tartlet/`
- **Recommendation:**
  1. Note that local `Tools/sitemap.xml` already uses clean `/<tool>/demos/` paths — re-deploy `Tools/sitemap.xml` (and invalidate CloudFront `/sitemap.xml`) and update any remaining internal `<a href>` links pointing to `/tools/*/demo/series/` or `/companion/tartlet/` so neither the sitemap nor internal navigation hits a `301` hop.
  2. Also add the 1 missing indexable linked page to `Tools/sitemap.xml`.
- **Expected Impact:** Eliminates the last `sitedr` error on `tools.cognotik.com` and removes **18 internal 301 redirects**.

### 2.4 Repair `cognotik.com` Site-Wide Failures & Dead `hosted.cognotik.com` Links (22 Error Pages, 39 Console Errors)
- **Evidence:** Unchanged from `16:45Z` — `cognotik.com` accounts for **21 of 25 error pages**, **39 of 57 console errors**, **21 broken favicons**, and **all 21 inbound links** to dead DNS `https://hosted.cognotik.com/` (`net::ERR_NAME_NOT_RESOLVED`, 2 failed requests):
  1. `assets/scripts/github-api.js` fetches `https://api.github.com/repos/cognotik/cognotik/releases/latest` (HTTP 404) on 18 pages (36 console errors).
  2. `https://cognotik.com/platform-architecture.html` returns HTTP 403 (raw S3 XML → 4 `sitedr` errors: HTTP 403, missing `<title>`, missing viewport, 1 broken internal link).
  3. `https://cognotik.com/tours/index.html` redirects to `/tours/` which returns HTTP 403 (1 console error).
  4. `https://cognotik.com/favicon.ico` returns HTTP 403 on all 21 pages.
  5. Missing CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and `og:image` across 18 pages; 4 sitemap orphans and 3 missing sitemap pages.
- **Recommendation:**
  1. Point `github-api.js` to the active release repo (or a static build-time `release.json`) with silent fallback.
  2. Publish root `favicon.svg` + `favicon.ico`, restore or repoint `platform-architecture.html`, add CloudFront directory-index rewrite for `/tours/` and `/docs/`, and remove/repoint the 21 `hosted.cognotik.com` header/footer links.
  3. Attach the shared CloudFront security-headers policy and add `og:image` to the shared layout.

---

## 3. P1 — Post-Migration Hygiene, Performance & Runtime Stalls

With `*.cognotik.com` now down to a **162 KB median payload, 706 KB P95, and 2.57 MB max** (zero pages over 2.6 MB!), the remaining performance and polish wins are sharply defined:

### 3.1 Fix 37 Broken Relative Favicons on `calc`, `ecdc`, and `interview` `/docs/*` Pages
- **Evidence:** After migrating `/docs.html?doc=<slug>` → `/docs/<slug>/`, **37 pages** across 3 tool subdomains now fail favicon checks (`icon.brokenCount > 0`):
  - **`calc.cognotik.com` (15 of 16 pages):** `Tools/tools/DataCalculator/docs.html` (line 30) declares `href="./favicon.svg"`, `./favicon-32.png`, `./apple-touch-icon.png`, which now resolve to `/docs/favicon.svg` (HTTP 404 HTML fallback) alongside missing `/favicon.ico` (404).
  - **`ecdc.cognotik.com` (11 of 21 pages):** `Tools/tools/entropy-codec/web/docs.html` resolves `./favicon.svg` to `/docs/favicon.svg` (404) alongside missing `/favicon.ico` (404).
  - **`interview.cognotik.com` (11 of 13 pages):** `Tools/tools/interview/docs.html` (lines 36 & 46) declares `./public/favicon.svg` and `./public/favicon-32.png`, which resolve to `/docs/<slug>/public/favicon.svg` (HTTP 403 S3 XML; root `/favicon.ico` works as fallback).
- **Recommendation:**
  1. Change all `<link rel="icon">` / `<link rel="apple-touch-icon">` / emblem `<img>` paths in `DataCalculator/docs.html`, `entropy-codec/web/docs.html`, and `interview/docs.html` to root-relative paths (`/favicon.svg`, `/favicon-32.png`, `/apple-touch-icon.png`).
  2. Deploy root `/favicon.ico` on `calc.cognotik.com` and `ecdc.cognotik.com` so default browser fallbacks return `200 OK`.
  3. Update internal doc links on all three subdomains from `/docs.html?doc=<slug>` to `/docs/<slug>/` (eliminating **30 internal 301 redirects**).

### 3.2 Eliminate the 113 Post-Migration HTTP 301 Redirects on `math` & `games` Hubs
- **Evidence:** Scanning all 628 sidecar network waterfalls reveals **113 HTTP 3xx redirects across 58 pages**, directly inflating hub load times:
  - **`math.cognotik.com/` (13× 301s, 4.07 s load):** `Math/manifest.json` still stores `"dir": "experiments/<slug>"`, so the homepage requests `/experiments/<slug>/demo/demo.mp4` — triggering 13 redirects taking **800–1,050 ms each**. Five lab overview pages (`irrational-lattice` 12×, `slingshot-field` 8×, `pid-ca` 7×, `magnet-lattice` 6×, `pentagon-lattice-geometry` 3×) also fire **36× 301s** for `/experiments/<slug>/results/...` figures, plus 7 internal links still point to `/experiments/.../report.html`.
  - **`games.cognotik.com/` (11× 301s, 4.10 s load) & `/arcade-of-life/` (3× 301s):** `Games/manifest.json` still stores `"dir": "games/<slug>"`, firing 301s for `/games/tic-tac-mole/logo.svg`, `/games/aol/logo.svg`, `/games/vocal_parkour/web/public/images/hero.webp`, and `/games/*/demo/series/.../screenshots/*.webp` (**160–234 ms** wasted per redirect).
- **Recommendation:**
  1. Update `Math` and `Games` manifest generators / hub URL resolvers to emit canonical clean URLs directly for `thumbnail`, `video`, `screenshots`, `demoSeries`, and `results` figure paths instead of legacy `/experiments/*` and `/games/*` prefixes.
  2. Update internal markdown/companion links on `Math` from `/experiments/<slug>/results/.../report.html` to `/<slug>/research/`.
- **Expected Impact:** Eliminates **65 subresource 301s** on `math` and `games`, cutting ~0.8–1.2 s off both hub homepages.

### 3.3 Resolve the Last `games.cognotik.com/` Warning (WebGL `ReadPixels`) & Hub Bottlenecks
- **Evidence:** `https://games.cognotik.com/` is now the **only non-healthy page on `games.cognotik.com`** (119/120 healthy), taking **4.10 s** (75 reqs, 0.93 MB) and emitting **4 WebGL console warnings** (`GPU stall due to ReadPixels`).
- **Verified Root Cause:** `Games/js/arcade-3d.js` already passes `{ willReadFrequently: true }` on lines 175, 222, 276, and 295 — meaning either (a) the live CloudFront bundle has not yet picked up the `arcade-3d.js` update, or (b) Chromium/ANGLE still triggers a `ReadPixels` stall when `new THREE.CanvasTexture(canvas)` uploads a 2D canvas that had a decoded `HTMLImageElement` drawn onto it via `ctx.drawImage()`.
- **Recommendation:**
  1. Verify the deployed `games.cognotik.com/js/arcade-3d.js` matches the workspace; if the warning persists after deploy, bypass the 2D `<canvas>` round-trip for game screenshots by loading textures directly via `THREE.TextureLoader` or `createImageBitmap(blob)` → `new THREE.Texture(bitmap)`.
  2. Add `loading="lazy"` to off-screen game card logos/thumbnails (cutting initial requests from 75 → ~25).
- **Expected Impact:** Turns `games.cognotik.com` **120/120 (100%) healthy** and trims homepage load time from `4.10 s` → **< 2.0 s**.

### 3.4 Diagnose the Remaining Long Load-Time Outliers (`tools` 20.7 s, `rts` 9.97 s, `spacelike-knots` 4.54 s, `math/` 4.07 s)
- **Evidence:** Only **6 `*.cognotik.com` pages** still exceed 3.5 s:
  1. **`tools.cognotik.com/tools/interview/examples/embed.html` (`20,788 ms`, 60 KB, 22 reqs)** & **`tools.cognotik.com/entropy-codec/demos/06-tree-classification-multicodec-and-ecar/` (`20,637 ms`, 300 KB, 6 reqs):** Both sidecar waterfalls show the document re-requested at **`start = 20,004–20,006 ms`** — a 20 s Playwright navigation retry/timeout, identical to the pattern previously seen on `calc/docs.html`.
  2. **`rts.cognotik.com/` (`9,969 ms`, 1.24 MB, 12 reqs):** External `api.db.nomics.world` calls are now gone (replaced by a 97 ms `/snapshots/us_treasury_yield_curve.json` fetch), yet **`manifest.webmanifest` does not start until `t = 9,558 ms`** — indicating an **~8.8 s main-thread CPU block** during initial script evaluation (`assets/main-DCziN3H5.js`, 1.05 MB) or synchronous startup simulation.
  3. **`games.cognotik.com/spacelike-knots/play/` (`4,541 ms`, 495 KB, 31 reqs):** Eagerly pulls `@tensorflow/tfjs@4.15.0` (291 KB from `cdn.jsdelivr.net`) and `three@0.160.0` from `unpkg.com` (instead of local `/lib/three/three.module.js`), followed by a ~3.4 s main-thread stall (`t = 465 ms → 3,943 ms`) before `app.webmanifest` fetches.
  4. **`math.cognotik.com/` (`4,068 ms`, 1.41 MB, 33 reqs):** In addition to 13× `demo.mp4` 301s, eagerly loads `mermaid.min.js` (**758 KB**) + `mathjax` (**205 KB**) + `three.module.js` (**280 KB**) = **1.24 MB** on the hub landing page.
- **Recommendation:**
  1. **`tools` 20 s stalls:** Inspect `interview/examples/embed.html` (likely iframe/postMessage wait or reload) and `entropy-codec/demos/06-...` (`<video preload="none">` check) to ensure the initial `load` event fires cleanly within 1 s.
  2. **`rts.cognotik.com`:** Profile `main-*.js` boot and move initial model/series computation or Monaco initialization out of the synchronous startup path (defer via `requestIdleCallback` or Web Worker) and code-split Monaco/heavy charts.
  3. **`spacelike-knots/play/`:** Switch `three.module.js` to the local `/lib/three/three.module.js` copy and lazy-load `@tensorflow/tfjs` only when ML inference is invoked.
  4. **`math.cognotik.com/`:** Lazy-load `mermaid.min.js` (758 KB) and `mathjax` (205 KB) only when a modal/drawer containing Mermaid or LaTeX opens (cuts `/` payload from `1.41 MB` → **`~450 KB`**).

### 3.5 Bundle Remaining Unbundled Module Waterfalls & Enable CloudFront Brotli
- **Evidence:**
  - **Highest request counts across `*.cognotik.com`:** `games.cognotik.com/bridges/play/` (**99 reqs**, 0.57 MB — unbundled ES modules + local Three.js), `rotor.cognotik.com/` (**96 reqs**, 3.39 s — ~50 `esm.sh` Milkdown/ProseMirror `.mjs` + `cdn.jsdelivr.net` CSS), `aol.cognotik.com/` (**78 reqs**, 0.38 MB), `essays.cognotik.com/least-entropy-morality/rich-report/` (**76 reqs**, 2.36 s), and `pcad.cognotik.com/` (**56–58 reqs**, 0.21 MB).
  - **Brotli/Gzip compression:** `sitedr` still flags `HTML response served without gzip/brotli compression` on **21 of 23 sites (578 pages)** at `info` severity. Enabling Brotli is also the single biggest win for `temple8.cognotik.com/` (2.57 MB: `temple8.wasm` 1.51 MB + `index-*.js` 965 KB) and `rts.cognotik.com/` (`main-*.js` 1.05 MB).
- **Recommendation:**
  1. Bundle `rotor` (eliminating `esm.sh` + `cdn.jsdelivr.net` waterfalls), `bridges`, `aol`, and `pcad` ES module graphs with Vite/esbuild.
  2. Migrate CloudFront distributions to AWS Managed `CachingOptimized` (or custom `aws_cloudfront_cache_policy` with `enable_accept_encoding_brotli = true` and `enable_accept_encoding_gzip = true`) and verify `sitedr` sends `Accept-Encoding: br, gzip` and inspects raw `Content-Encoding`.

---

## 4. P2 — Security Header Parity, SEO, `/llms.txt` & GitHub Pages Mirrors

### 4.1 Attach CloudFront Security Headers to the Last 2 `*.cognotik.com` Hosts (`aol` & `cognotik.com`)
- **Evidence:** With `git.cognotik.com` now covered, only **2 live `*.cognotik.com` hosts** still lack `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`:
  - **`aol.cognotik.com`** (1 warning page — **100% of its warnings**)
  - **`cognotik.com`** (18 pages)
- **Recommendation:** Attach the shared CloudFront `aws_cloudfront_response_headers_policy` to `aol.cognotik.com` and `cognotik.com`. This single Terraform change turns `aol.cognotik.com` **1/1 (100%) healthy**, leaving **zero security-header warnings across all `*.cognotik.com` sites**.
- **Longer-Term CSP Tightening:** 19 sites (530 pages) are flagged at `info` severity for `'unsafe-inline'` / `'unsafe-eval'`; gradually replace inline theme-init `<script>` tags with external scripts or SHA-256 hashes and restrict `'wasm-unsafe-eval'` strictly to WASM apps (`ecdc`, `rts`, `temple8`).

### 4.2 Close the Last Small Sitemap & `/llms.txt` Gaps
- **Evidence:**
  - **Linked pages missing from `sitemap.xml` (only 10 total):** `math.cognotik.com` (5), `cognotik.com` (3), `tools.cognotik.com` (1), `vp.cognotik.com` (1).
  - **Orphan sitemap pages (only 4 total):** `cognotik.com` (4) only.
  - **`/llms.txt`:** All **4 webring hubs** (`essays`, `games`, `math`, `tools`) plus `rts.cognotik.com` now publish `/llms.txt`. Only `rts.cognotik.com/llms.txt` still has a formatting warning; `cognotik.com` does not yet publish `/llms.txt`.
- **Recommendation:**
  1. Add the 5 missing linked pages to `Math/sitemap.xml` and 1 each to `Tools/sitemap.xml` and `vp.cognotik.com/sitemap.xml`.
  2. Fix the formatting warning in `rts.cognotik.com/llms.txt` (making `rts.cognotik.com` zero-warning in `sitedr`) and publish `/llms.txt` on `cognotik.com`.

### 4.3 Finish Retiring GitHub Pages Mirrors (`acharneski.github.io` & `simiacryptus.github.io`)
- **Evidence:** The 2 GitHub Pages hosts now account for **30 of 32 total warning pages (93.8%)** and **37 of 104 `sitedr` warnings** (mostly GitHub Pages' lack of custom `CSP` headers and `robots.txt` 404):
  - `acharneski.github.io` (3 pages, down from 122!): still has 1 `HTTP 404` / broken internal link (`sitedr` error), missing `og:image` & `meta description` on `chromatic-breakout/docs/tartlet-and-themecad.html`, and missing CSP/HSTS.
  - `simiacryptus.github.io` (27 pages, 0 console warnings): missing CSP (28), `robots.txt` 404, 1 page missing `description` & `og:image`.
- **Recommendation:**
  1. Fix the 1 broken internal link / 404 on `acharneski.github.io` and add `<link rel="canonical" href="https://<canonical-host>/...">` + `<meta name="robots" content="noindex, follow">` (or redirect stubs) to all remaining mirrored repos under `acharneski.github.io` and `simiacryptus.github.io`.

---

## 5. Per-Site Health Matrix (All 23 Audited Sites)

| Site | Category | Status | Pages (H / W / E) | cErr / cWarn / failReq | `robots` / `llms` | Primary Action Needed |
| --- | --- | --- | ---: | ---: | --- | --- |
| `essays.cognotik.com` | webring | **healthy** | 120 (120 / 0 / 0) | 0 / 0 / 0 | 200 / yes | CloudFront Brotli policy; bundle `least-entropy-morality/rich-report/` (76 reqs) |
| `tools.cognotik.com` | webring | **healthy** | 99 (99 / 0 / 0) | 0 / 0 / 0 | 200 / yes | Re-deploy clean `sitemap.xml` (9 301 URLs + 1 missing); check 2× 20.7 s stalls |
| `games.cognotik.com` | webring | warning | 120 (119 / 1 / 0) | 0 / 4 / 0 | 200 / yes | Fix `/` WebGL `ReadPixels` & 11× 301s → **120/120 healthy**; lazy-load `spacelike-knots` TF.js; bundle `bridges` (99 reqs) |
| `math.cognotik.com` | webring | error | 120 (118 / 0 / 2) | 12 / 0 / 0 | 200 / yes | Fix `/primegen/{explore,theory}/` relative paths → **120/120 healthy**; clear 51× 301s; lazy-load Mermaid/MathJax on `/` |
| `cognotik.com` | linked | error | 21 (0 / 0 / **21**) | **39** / 0 / 0 | 200 / no | Fix `github-api.js` 404, `favicon.ico` 403, `platform-architecture.html` & `/tours/` 403s, 21 `hosted` links, CSP/HSTS, `og:image`, `/llms.txt` |
| `hosted.cognotik.com` | linked | error | 1 (0 / 0 / 1) | 0 / 0 / 2 | — / no | Dead DNS: remove/update 21 links on `cognotik.com` |
| `git.cognotik.com` | linked | error | 24 (23 / 0 / 1) | 6 / 0 / 6 | 200 / no | Replace or CSP-allow 3 external badges on `/git-untangle/` → **24/24 healthy** |
| `aol.cognotik.com` | linked | warning | 1 (0 / 1 / 0) | 0 / 0 / 0 | 200 / no | Attach CloudFront CSP + HSTS → **1/1 healthy**; bundle 78 JS modules |
| `ecdc.cognotik.com` | linked | **healthy** | 21 (21 / 0 / 0) | 0 / 0 / 0 | 200 / no | Fix root-relative `/favicon.svg` + `/favicon.ico` (11 pages) & 8× `/docs.html` 301s |
| `calc.cognotik.com` | linked | **healthy** | 16 (16 / 0 / 0) | 0 / 0 / 0 | 200 / no | Fix root-relative `/favicon.svg` + `/favicon.ico` (15 pages) & 12× `/docs.html` 301s |
| `pcad.cognotik.com` | linked | **healthy** | 15 (15 / 0 / 0) | 0 / 0 / 0 | 200 / no | Bundle 56–58 unbundled JS modules; CloudFront Brotli |
| `tartlet.cognotik.com` | linked | **healthy** | 14 (14 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only (already down to 12 reqs!) |
| `interview.cognotik.com` | linked | **healthy** | 13 (13 / 0 / 0) | 0 / 0 / 0 | 200 / no | Fix root-relative `/favicon.svg` in `docs.html` (11 pages) & 10× `/docs.html` 301s |
| `md2.cognotik.com` | linked | **healthy** | 3 (3 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `img-pgp.cognotik.com` | linked | **healthy** | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `pw.cognotik.com` | linked | **healthy** | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `sitedr.cognotik.com` | linked | **healthy** | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only (demo now 26 KB / 3 reqs!) |
| `rotor.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | Bundle Milkdown/ProseMirror (96 reqs, 3.39 s) |
| `rts.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / warn | Defer ~8.8 s CPU boot block (`9.97 s` load); fix `/llms.txt` formatting warning |
| `temple8.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli for 1.51 MB `temple8.wasm` + 965 KB JS (2.57 MB total) |
| `vp.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | Add 1 missing linked page to `sitemap.xml` |
| `acharneski.github.io` | gh-pages | warning | 3 (0 / 3 / 0) | 0 / 0 / 0 | 404 / no | Fix 1 internal 404; add canonical/`noindex` or redirect remaining 3 pages |
| `simiacryptus.github.io` | gh-pages | warning | 27 (0 / 27 / 0) | 0 / 0 / 0 | 404 / no | Add cross-domain `canonical` + `noindex` pointing to `*.cognotik.com` |

---

## 6. Prioritized Implementation Roadmap

| Phase | Target | Concrete Actions | Expected Impact |
| --- | --- | --- | --- |
| **Phase 1: Quick Wins — 100% Hub & Linked Subdomain Health** *(1 day)* | Clear all 3 workspace regressions, last 2 `*.cognotik.com` warnings & 37 broken doc icons | 1. Fix `Math/essays/primegen/analysis/theory_browser.html` relative asset paths.<br>2. Replace (or CSP-allow) the 3 external badges on `git.cognotik.com/git-untangle/`.<br>3. Attach CloudFront CSP + HSTS policy to `aol.cognotik.com`.<br>4. Re-deploy clean `Tools/sitemap.xml` (clearing the 9 redirecting sitemap URLs) and fix `rts.cognotik.com/llms.txt` formatting.<br>5. Fix `games.cognotik.com/` WebGL `ReadPixels` (verify deploy or switch to `TextureLoader`/`ImageBitmap`).<br>6. Switch `docs.html` icons to root-relative `/favicon.svg` + deploy `/favicon.ico` on `calc`, `ecdc`, and `interview`. | **All 4 webring hubs 100% healthy**<br>**`*.cognotik.com` warning pages: 2 → 0**<br>**Workspace error pages: 3 → 0**<br>**Broken favicons on tool sites: 37 → 0** |
| **Phase 2: `cognotik.com` Repair & 301 Redirect Cleanup** *(1–2 days)* | Zero error pages network-wide & sub-2.5 s hub loads | 1. Fix `cognotik.com`: `github-api.js` 404, `favicon.ico` 403, `platform-architecture.html` & `/tours/` 403s, 21 `hosted.cognotik.com` links, CSP/HSTS, `og:image`, `/llms.txt`.<br>2. Update `Math/manifest.json` & `Games/manifest.json` resolvers + internal `/docs.html?doc=*` links to emit canonical clean URLs directly (clearing all 113 HTTP 301 redirects).<br>3. Add the 10 missing linked pages across `math`, `cognotik.com`, `tools`, and `vp` sitemaps. | **Total error pages: 25 → 0**<br>**Total console errors: 57 → 0**<br>**Subresource 301 redirects: 113 → 0**<br>**20/20 live `*.cognotik.com` sites healthy** |
| **Phase 3: Boot CPU, Bundling & CloudFront Brotli** *(3–5 days)* | Sub-3 s max load & < 1.5 MB max payload | 1. Defer ~8.8 s startup CPU work on `rts.cognotik.com/` (`9.97 s → < 2.5 s`).<br>2. Diagnose the 2× 20.7 s stalls on `tools.cognotik.com` (`interview/examples/embed.html` & `entropy-codec/demos/06-...`).<br>3. Lazy-load `mermaid.min.js` + `mathjax` on `math.cognotik.com/` and `@tensorflow/tfjs` on `spacelike-knots/play/`.<br>4. Bundle `bridges` (99 reqs), `rotor` (96 reqs), `aol` (78 reqs), and `pcad` (58 reqs).<br>5. Enable CloudFront Brotli + Gzip Cache Policies across distributions; add `canonical`/`noindex` on GitHub Pages mirrors. | **Max `*.cognotik.com` load: 20.79 s → < 3.0 s**<br>**Max `*.cognotik.com` payload: 2.57 MB → < 1.5 MB**<br>**Max requests: 99 → < 35** |

### Verification Targets (Next `site-map.json` Crawl)
- `errorPages`: **25 → 0**
- `totalConsoleErrors`: **57 → 0**
- `totalFailedRequests`: **8 → 0**
- `warningPages` on `*.cognotik.com`: **2 → 0**
- `totalSitedrErrors` on `*.cognotik.com`: **5 → 0** (site-level + page-level)
- Broken favicons across all sites: **58 → 0**
- Subresource/nav 3xx redirects: **113 → 0**
- Max load time on `*.cognotik.com`: **20.79 s → < 3.0 s** (P95 **< 2.0 s**)
- Max payload on `*.cognotik.com`: **2.57 MB → < 1.5 MB**
