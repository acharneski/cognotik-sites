# Cognotik Sites — Site Optimization Recommendations (2026-12-22 · 16:45Z)

> **Source Data:** [`reports/site-map.json`](site-map.json) (generated `2026-12-22T16:45:18.164Z`, 487 s crawl via `sitedr` + Playwright)
> **Scope:** 23 audited sites (4 webring hubs, 17 `*.cognotik.com` linked subdomains, 2 owner-collapsed GitHub Pages hosts) · 732 crawled pages · 15,085 network assets
> **Previous Baseline:** [`reports/site-optimization-recommendations-2026-12-22.md`](site-optimization-recommendations-2026-12-22.md) (`2026-12-22T15:41:38Z`, 24 sites · 733 pages · 15,722 assets)

---

## 1. Executive Summary & Progress Delta

A major wave of optimizations landed between the `15:41Z` and `16:45Z` crawls: **14 of 21 `*.cognotik.com` sites are now `healthy`** (including `essays.cognotik.com` at 120/120, `math.cognotik.com` at 120/120, `sitedr.cognotik.com` at 2/2, and `temple8.cognotik.com` at 1/1), **uncaught page errors dropped from 17 → 0**, **healthy pages surged by +52.3%** (`304 → 463`), **`*.cognotik.com` warning pages fell by 61.9%** (`252 → 96`), and **max `*.cognotik.com` payload plunged by 71%** (`19.70 MB → 5.72 MB`).

Specifically, the following items from the `15:41Z` report are **verified resolved**:
- **Zero uncaught crashes:** `games.cognotik.com/games/bridges/` render-loop `TypeError` (17 page errors) fixed.
- **Zero console errors on all 3 content hubs:** `essays` (`chrome-extension://` tag in `source.html`), `math` (`primegen` `marked.js` 403 & duplicate AMD warning), and `games` are now error-free.
- **Massive payload & waterfall cuts:** `games.cognotik.com/` dropped from `19.70 MB / 22.4 s / 124 reqs` → **`0.84 MB / 5.08 s / 62 reqs`**; `aol.cognotik.com/` dropped from `18.21 MB` → **`0.38 MB`**; `gravitic-portals` dropped from `14.77 MB` → **`0.05 MB`**; `dihedral` dropped from `200 reqs` → **`8 reqs`**; `slingshot-field` dropped from `200 reqs` → **`37 reqs`**; `sitedr.cognotik.com/demos/cognotik-crawl/` dropped from `20.80 s / 5.83 MB` → **`1.92 s / 3.08 MB`**; oversized `essays` PNGs were compressed.
- **Metadata & static hub indexes:** `essays` (`argument-analysis/*`, `rich-report/*`), `games` (`demo/series/*`), and `math` (`demo/series/*`) metadata warnings are gone; `/companion/` static index pages are live across `Games`, `Math`, and `Tools` (eliminating all 101 `games` orphans); `gitscope.cognotik.com` dead link removed.

**What remains is remarkably concentrated:**
1. **100% of error pages (24/24)** live on just **3 hosts**: `cognotik.com` (21), `tools.cognotik.com` (2 `/demo/` 403s), and dead DNS `hosted.cognotik.com` (1, linked 21× from `cognotik.com`).
2. **100% of `*.cognotik.com` warning pages (96/96)** come from just **5 targeted gaps**: `tools.cognotik.com` `demo/series/*` meta (66), `git.cognotik.com` missing CSP/HSTS (24), `pcad.cognotik.com` 4 doc pages missing `og:image` (4), `games.cognotik.com/` WebGL `ReadPixels` (1), and `aol.cognotik.com` missing CSP/HSTS (1).
3. **60.8% of all warning pages (149/245)** and the only > 6 MB payloads (`31.27 MB` max) now come solely from the **2 stale GitHub Pages mirrors** (`acharneski.github.io`, `simiacryptus.github.io`).

### Baseline vs. Current Scorecard

| Metric | Prior (`15:41Z`) | Current (`16:45Z`) | Delta | Primary Driver(s) Now |
| --- | ---: | ---: | ---: | --- |
| **Sites Audited** | 24 | **23** | -1 | `gitscope.cognotik.com` dead link removed |
| **Pages Crawled / Snapshots** | 733 | **732** | -1 | Capped at 120 pages/site on the 3 largest hubs |
| **Healthy / Warning / Error Pages** | 304 / 401 / 28 | **463 / 245 / 24** | **+159 / -156 / -4** | `essays` (120/120), `math` (120/120), `games` (119/120) healthy |
| **`*.cognotik.com` Warning Pages** | 252 | **96** | **-156 (-62%)** | `tools` `demo/series` (66), `git` headers (24), `pcad` (4), `games`/`aol` (2) |
| **HTTP Error Pages / Dead DNS** | 5 | **4** | -1 | `hosted.cognotik.com` DNS; `cognotik.com` (1) & `tools` (2) 403s |
| **Uncaught Page Errors** | 17 (1 page) | **0** | **-17 (-100%)** | `games/bridges/Renderer.js` fixed |
| **Console Errors** | 44 (25 pages) | **41** (23 pages) | -3 | `cognotik.com` (39 across 21 pages), `tools` (2) |
| **Console Warnings** | 6 (2 pages) | **12** (2 pages) | +6 | `games.cognotik.com/` WebGL (4), `simiacryptus.github.io/wordsearch/` (8) |
| **`sitedr` Errors / Warnings** | 9 / 843 | **9 / 532** | **0 / -311 (-37%)** | `tools` 49 bad sitemap URLs + 66 `demo/series`; `cognotik.com` 403 |
| **Total Network Assets** | 15,722 | **15,085** | **-637** | `games/`, `aol`, `dihedral`, `slingshot-field`, `sitedr` trimmed |
| **P50 / P95 / Max Load (`*.cognotik.com`)** | 1.53 s / 2.69 s / 22.37 s | **1.44 s / 2.63 s / 20.65 s** | **-0.09 s / -0.06 s** | 5 crawler-wait/timeout stalls (16–20.6 s); `rts` (10.3 s); `games/` (5.1 s) |
| **P50 / P95 / Max Payload (`*.cognotik.com`)** | 225 KB / 1.17 MB / 19.70 MB | **138 KB / 762 KB / 5.72 MB** | **-71% Max** | `ecdc` (5.72 MB), `sitedr` demo (3.08 MB), `temple8` (2.57 MB) |
| **Orphan Sitemap Pages** | 162 (3 sites) | **66** (3 sites) | **-96 (-59%)** | `tools` (57), `math` (5), `cognotik.com` (4); `games` now **0** |
| **Linked Pages Missing from Sitemap** | 42 (4 sites) | **17** (4 sites) | **-25 (-60%)** | `tools` (11), `cognotik.com` (3), `math` (2), `vp` (1); `games` now **0** |

---

## 2. P0 — Critical Errors, Broken Endpoints & Dead DNS

Fixing these **3 remaining root causes** takes `errorPages` from **24 → 0**, `totalConsoleErrors` from **41 → 0**, `totalSitedrErrors` from **9 → 0**, and broken favicons from **21 → 0**.

### 2.1 Repair `cognotik.com` Site-Wide Failures (21/21 Error Pages, 39 Console Errors, 21 Broken Favicons)
- **Evidence:** Every crawled page on `cognotik.com` (21/21) fails health checks due to four distinct issues:
  1. **GitHub API 404 (36 console errors across 18 pages):** `assets/scripts/github-api.js` fetches `https://api.github.com/repos/cognotik/cognotik/releases/latest` (HTTP 404) on every page load, logging 2 console errors per page.
  2. **Broken Page (`https://cognotik.com/platform-architecture.html`):** Returns **HTTP 403** (raw S3 XML), producing 4 `sitedr` errors (`Page returned HTTP 403`, `Missing <title>`, `Missing mobile viewport`, `1 broken internal link`) and `Missing lang attribute`.
  3. **Broken Subresource on `https://cognotik.com/tours/index.html`:** Loads `https://cognotik.com/tours/` as a document/iframe, which returns **HTTP 403** (1 console error).
  4. **Broken Favicon (21/21 pages):** `https://cognotik.com/favicon.ico` returns **HTTP 403**, leaving all 21 pages with `icon.brokenCount: 1`.
- **Recommendation:**
  1. Point `github-api.js` at the active release repository (or replace the live API call with a build-time `release.json` to avoid rate limits and 404s) and handle non-200 responses silently without `console.error`.
  2. Publish `favicon.svg` + `favicon.ico` at the `cognotik.com` root and declare `<link rel="icon">` in the shared layout.
  3. Restore `platform-architecture.html` (or repoint internal links to `architecture.html`), fix `tours/index.html` so it does not request the indexless `/tours/` path (or add a CloudFront directory-index rewrite function for `/tours/` → `/tours/index.html`), and configure a CloudFront custom `403 → 404` HTML error page.

### 2.2 Remove or Redirect Dead Subdomain `hosted.cognotik.com` (1 Error Page, 21 Outbound Links)
- **Evidence:** `https://hosted.cognotik.com/` fails with `net::ERR_NAME_NOT_RESOLVED` (2 failed requests). `siteEdges` shows **all 21 inbound links** come from `https://cognotik.com/` (the shared site-wide header/footer). `sitedr.cognotik.com`'s old links to `gitscope.cognotik.com` and `hosted.cognotik.com` are already gone.
- **Recommendation:** Update or remove the `hosted.cognotik.com` link in `cognotik.com`'s shared header/footer template (or provision a Route 53 + CloudFront redirect if the hostname is still referenced externally).

### 2.3 Fix `tools.cognotik.com` HTTP 403 `/demo/` Directories & 49 Broken Sitemap URLs
- **Evidence:**
  - `https://tools.cognotik.com/tools/interview/demo/` and `https://tools.cognotik.com/tools/Temple8/demo/` return **HTTP 403** (6 page-level `sitedr` errors, 2 console errors) because breadcrumb back-links from `demo/series/*` target `/demo/` directories that have no `index.html`.
  - `tools.cognotik.com` triggers a site-wide `sitedr` error: **`49 sitemap URL(s) return errors, redirects, or noindex`** (out of 91 URLs in `Tools/sitemap.xml` — e.g., `companion/*/video.html` or un-deployed/redirecting paths).
- **Recommendation:**
  1. Add a lightweight redirect `index.html` (or CloudFront redirect to `demo/series/` or `/companion/<tool>/`) for `/tools/interview/demo/` and `/tools/Temple8/demo/`, and fix `@cognotik/e2e-demo-kit` breadcrumbs so they link to `demo/series/` or `/companion/<tool>/` rather than `/demo/`.
  2. Audit `Tools/sitemap.xml` (and add a live/local link check in `Tools/validate.sh`) so only `200 OK`, canonical, indexable URLs are emitted, eliminating all 49 broken/redirecting sitemap entries.

---

## 3. P1 — Remaining Performance, Payload & Runtime Stalls

With `games/`, `aol`, `gravitic-portals`, `dihedral`, `slingshot-field`, and `essays` PNGs largely optimized, **`*.cognotik.com` now has a median payload of 138 KB and P95 of 762 KB**. The remaining performance bottlenecks fall into four concrete buckets:

### 3.1 Eliminate `games.cognotik.com/` WebGL `ReadPixels` Stall (4 Console Warnings, 5.08 s Load)
- **Evidence:** `https://games.cognotik.com/` is now the **only non-healthy page on `games.cognotik.com`** (119/120 healthy). Although payload fell from 19.70 MB → **0.84 MB**, it still takes **5.08 s** (62 requests, including 30+ eager game `logo.svg` fetches) and emits **4 WebGL console warnings**:
  ```text
  [.WebGL-...] GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
  ```
- **Verified Root Cause:** In `Games/js/arcade-3d.js` (lines 261, 284, 298), GPU-accelerated 2D `<canvas>` elements drawn via `ctx.drawImage(...)` are wrapped in `new THREE.CanvasTexture(canvas)`. Uploading a GPU-backed 2D canvas into WebGL (`texImage2D`) forces Chromium/ANGLE to execute a synchronous GPU-to-CPU `ReadPixels` stall.
- **Recommendation:**
  1. Pass `{ willReadFrequently: true }` to `canvas.getContext('2d', { willReadFrequently: true })` for offscreen canvases converted to `THREE.CanvasTexture`, or decode screenshots into `ImageBitmap` and assign directly as textures without a 2D canvas round-trip.
  2. Add `loading="lazy"` to off-screen game card logos/thumbnails so the initial viewport doesn't fire 30+ image requests at `t = 2.19 s`.
- **Expected Impact:** Turns `games.cognotik.com` **120/120 (100%) healthy** and trims homepage load time from ~5.1 s to **< 2.5 s**.

### 3.2 Defer Eager Data & Request Waterfalls (`ecdc`, `tartlet`, `rotor`, `pcad`, `aol`, `rts`)
- **Evidence:** Six `*.cognotik.com` apps still have clear, localized boot bottlenecks:
  - **`https://ecdc.cognotik.com/` (5.70–5.72 MB, 3.28–3.89 s — now the heaviest `*.cognotik.com` site):** Even on the root `/` page, eagerly downloads **`/wiki/data/index.json` (3.03 MB)**, **`/wiki/data/tree/tree.ltmap` (1.23 MB)**, and **`/wiki/data/redirects.json` (0.92 MB)** = **5.18 MB** of Wikipedia data alongside `ecdc.wasm` (350 KB).
  - **`https://tartlet.cognotik.com/` (200 reqs, 1.40 MB, 3.41 s — the only `*.cognotik.com` page still hitting the 200-request cap):** Eagerly fetches ~156 `.tartlet` + 36 `.json` album/track files on boot alongside `code-editor.js` (833 KB).
  - **`https://rts.cognotik.com/` (10.34 s, 1.32 MB, 16 reqs):** Still blocks boot on 3 external `https://api.db.nomics.world/v22/series/FED/H15/...` requests (`1,267 ms`, `1,079 ms`, `947 ms`).
  - **`https://rotor.cognotik.com/` (96 reqs, 2.70 s):** Pulls ~50 unbundled Milkdown/ProseMirror `.mjs` modules from `esm.sh` plus eager Google Drive/Identity SDK scripts.
  - **`https://aol.cognotik.com/` (78 reqs, 0.38 MB, 1.93 s)** and **`https://pcad.cognotik.com/` (56–58 reqs, 0.21 MB, 1.4–2.2 s):** Ship 49–75 unbundled `.js` ES modules on boot.
  - **`https://sitedr.cognotik.com/demos/cognotik-crawl/` (3.08 MB, 70 reqs, 1.92 s):** Still loads `https://math.cognotik.com/icon.png` (347 KB uncompressed PNG) plus dozens of 100–183 KB `.jpg` snapshots eagerly.
- **Recommendation:**
  1. **`ecdc.cognotik.com`:** Gate `/wiki/data/*` fetches so they load **only** on `/wiki/` or when the user activates the Wikipedia demo tab (cuts `/` payload from **5.70 MB → ~520 KB**).
  2. **`tartlet.cognotik.com`:** Fetch only `albums/manifest.json` on boot; lazy-load `.tartlet` files when an album/track is selected, and code-split `code-editor.js` (833 KB) behind dynamic `import()` if the editor starts collapsed.
  3. **`rts.cognotik.com`:** Ship a cached static snapshot of the 3 FRED H.15 series under `/snapshots/` (matching `gdelt_inflation_attention.json`) and refresh from `api.db.nomics.world` asynchronously after first paint.
  4. **`rotor`, `aol`, `pcad`:** Bundle ES module graphs with Vite/esbuild (eliminating `esm.sh` third-party waterfalls on `rotor` and 50–78 module waterfalls on `aol`/`pcad`), and defer Google SDKs on `rotor` until user sign-in.
  5. **`sitedr` demo & `math/icon.png`:** Convert `math.cognotik.com/icon.png` (347 KB) to a crisp ~15 KB WebP/SVG and add `loading="lazy"` + WebP conversion to snapshot thumbnails in the `sitedr` crawl report generator.

### 3.3 Investigate the 5 `16–20.6 s` `loadTimeMs` Crawler/Navigation Outliers
- **Evidence:** The 5 slowest `*.cognotik.com` pages all have tiny payloads (20–130 KB) and fast subresources (< 200 ms), yet recorded `16.1–20.6 s` load times:
  - `https://calc.cognotik.com/docs.html?doc=language` (**20,648 ms**, 6 reqs, 27 KB): sidecar timeline shows `docs.html?doc=language` re-requested at **`start=20,009 ms`** — a 20 s Playwright `goto` retry/timeout.
  - `https://calc.cognotik.com/docs.html?doc=constraint-solving` (**20,571 ms**, 6 reqs, 20 KB): identical 20 s stall.
  - `https://tools.cognotik.com/companion/rotor/?tab=demo` (**16,310 ms**, 28 reqs, 130 KB, `timeline=1,055 ms`).
  - `https://games.cognotik.com/games/aol/demo/series/01-missile-defender/` (**16,112 ms**, 7 reqs, 130 KB, `timeline=369 ms`).
  - `https://git.cognotik.com/demos/gitscope/series/01-cli-launch-and-history/` (**16,107 ms**, 6 reqs, 100 KB, `timeline=350 ms`).
- **Recommendation:**
  1. Inspect `Tools/tools/DataCalculator/harness/docs.ts` for any infinite `MutationObserver`/hash-change/scroll loop or `load` event blocker when `?doc=` is present.
  2. On the 3 `demo/series` / `?tab=demo` pages (~16.1 s = 15 s `networkidle` wait + 1 s load), check whether `<video preload="metadata">` or an embedded iframe holds Playwright's `networkidle` open; ensure `<video preload="none">` is set on all demo episode players.

### 3.4 Enable CloudFront Brotli Compression & Verify `sitedr` Detection
- **Evidence:** `sitedr` still flags `HTML response served without gzip/brotli compression` on **21 of 23 sites (700 of 732 pages)** at `info` severity.
- **Recommendation:**
  1. Migrate CloudFront Terraform distributions from legacy `forwarded_values` blocks to AWS Managed `CachingOptimized` (or a custom `aws_cloudfront_cache_policy` with `enable_accept_encoding_brotli = true` and `enable_accept_encoding_gzip = true`).
  2. Verify `Tools/tools/site-doctor/crates/sitedr-core/src/http.rs` sends `Accept-Encoding: br, gzip` and inspects raw `Content-Encoding` before automatic decompression so `sitedr` accurately reports live Brotli/Gzip status.

---

## 4. P2 — SEO, Social Metadata, Sitemaps & Mirrors

### 4.1 Finish `tools.cognotik.com` `demo/series/*` Meta Injection & `pcad` Docs `og:image` (70 Warning Pages)
- **Evidence:** Now that `essays`, `games`, and `math` have zero template-level meta warnings, **70 of the 96 remaining `*.cognotik.com` warning pages** are just two tiny metadata gaps:
  - **`tools.cognotik.com` (66 warning pages):** Every single warning page on `tools.cognotik.com` is a `tools/*/demo/series/*` page across 11 tools (`entropy-codec` 8, `tartlet` 8, `Markdown2` 7, `point-cad` 7, `interview` 6, `password-entropy` 6, `RTS` 6, `site-doctor` 6, `Rotor` 5, `Temple8` 5, `DataCalculator` 2) missing `<meta name="description">`, `<meta property="og:image">`, and `<link rel="canonical">`.
  - **`pcad.cognotik.com` (4 warning pages):** `language.html`, `onboarding.html`, `pointcad-cli.html`, and `pointcad-language.html` are missing `<meta property="og:image">` and `<link rel="canonical">` (plus 1 meta description > 160 chars).
- **Recommendation:**
  1. Apply the same `demo/series/*` metadata pass already landed on `Games` and `Math` to `Tools` (or regenerate via `@cognotik/e2e-demo-kit`), injecting `description`, `og:image`, and self-referencing `canonical`.
  2. Add `og:image` and `canonical` to the 4 `pcad.cognotik.com` doc pages (and trim the 1 long description to ≤ 155 chars).
- **Expected Impact:** Eliminates **70 of 96 (73%)** remaining `*.cognotik.com` warning pages and brings `pcad.cognotik.com` to **15/15 healthy**.

### 4.2 Reconcile Remaining Sitemap Orphans (66) & Unindexed Linked Pages (17)
- **Evidence:** Static `/companion/` index pages already reduced orphans from `162 → 66` and missing sitemap pages from `42 → 17` (`games.cognotik.com` is now **0 / 0**!). Remaining deltas:
  - **`tools.cognotik.com`:** 57 orphan sitemap URLs + 11 linked pages missing from `sitemap.xml` (closely tied to the 49 bad sitemap URLs in §2.3).
  - **`math.cognotik.com`:** Only **5 orphan sitemap URLs** (its sole `sitedr` warning!) + **2 linked pages missing from `sitemap.xml`**.
  - **`cognotik.com`:** 4 orphan sitemap URLs + 3 linked pages missing from `sitemap.xml` + 3 titles > 60 chars.
  - **`vp.cognotik.com`:** 1 linked page missing from `sitemap.xml`.
- **Recommendation:**
  1. Ensure `Tools/companion/index.html` links directly to every canonical tool landing page and demo series, and regenerate `Tools/sitemap.xml` strictly from the live, linked canonical routes.
  2. Link or prune the 5 orphan URLs and add the 2 missing pages in `Math/sitemap.xml` — making `math.cognotik.com` **zero-warning across both Playwright and `sitedr`**.
  3. Re-sync `cognotik.com/sitemap.xml` and `vp.cognotik.com/sitemap.xml`.

### 4.3 Consolidate or Retire Stale GitHub Pages Mirrors (`acharneski.github.io` & `simiacryptus.github.io`)
- **Evidence:** The 2 GitHub Pages hosts now account for **149 of 245 total warning pages (60.8%)**, **8 of 12 console warnings**, and **100% of > 6 MB payloads**:
  - `https://acharneski.github.io/` (122 pages, 100% warning): serves an outdated, unoptimized copy of `essays.cognotik.com` — including the **31.27 MB** `the-ox-a-modern-parable-of-self-discovery/` PNGs, **12 pages hitting 200 requests** from the old `md2.cognotik.com/sandbox/math.html` iframe storm (taking up to 14.76 s), 77 truncated `<title>` tags, missing CSP/HSTS, and `robots.txt` 404.
  - `https://simiacryptus.github.io/` (27 pages, 100% warning): missing CSP, `robots.txt` 404, 8 console warnings on `/wordsearch/` (`[fill] all model candidates forbidden; searching alphabet for a safe char`), and duplicate game/tool copies (e.g., `Arcade_of_Life/` at 2.73 MB).
- **Recommendation:**
  1. Add `<link rel="canonical" href="https://<canonical-host>/...">` and `<meta name="robots" content="noindex, follow">` (or a lightweight meta-refresh redirect stub) on every GitHub Pages repo that has a canonical `*.cognotik.com` deployment so search engines consolidate authority onto `*.cognotik.com`.
  2. Either re-sync `acharneski.github.io/essays/` from the current `essays` build (which is 120/120 healthy) or replace it with redirects to `https://essays.cognotik.com/`.

### 4.4 Finish `robots.txt` & `/llms.txt` Coverage
- **Evidence:**
  - **Only 2 live `*.cognotik.com` subdomains** still return HTTP 403 for `robots.txt`: `interview.cognotik.com` and `tartlet.cognotik.com`.
  - **4 sites** publish `/llms.txt` (`essays`, `games`, `math`, `rts`), with `games.cognotik.com/llms.txt` now clean (formatting warning resolved!). Only `rts.cognotik.com/llms.txt` still has a formatting warning, while `tools.cognotik.com` and `cognotik.com` do not yet publish `/llms.txt`.
- **Recommendation:**
  1. Deploy `robots.txt` to `interview.cognotik.com` and `tartlet.cognotik.com` for **100% `robots.txt` coverage** across all live `*.cognotik.com` hosts.
  2. Fix the formatting warning in `rts.cognotik.com/llms.txt` (which makes `rts.cognotik.com` zero-warning in `sitedr`) and add `/llms.txt` to `tools.cognotik.com` and `cognotik.com`.

---

## 5. P3 — Security Header Parity & CSP Hardening

### 5.1 Attach CloudFront Security Headers to the Last 3 `*.cognotik.com` Hosts (43 Pages)
- **Evidence:** Only **3 live `*.cognotik.com` hosts** are still missing `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`:
  - `git.cognotik.com` (**24 warning pages** — 100% of its warnings are missing CSP/HSTS)
  - `cognotik.com` (**18 pages**)
  - `aol.cognotik.com` (**1 warning page** — 100% of its warnings are missing CSP/HSTS)
- **Recommendation:** Attach the shared CloudFront `aws_cloudfront_response_headers_policy` (modeled on `essays/terraform/security_headers.tf`) to `git.cognotik.com`, `cognotik.com`, and `aol.cognotik.com`. This single Terraform change immediately turns `git.cognotik.com` (24/24) and `aol.cognotik.com` (1/1) **100% healthy**, eliminating **25 of the 96** remaining `*.cognotik.com` warning pages.

### 5.2 Gradually Tighten CSP (`unsafe-inline` / `unsafe-eval`)
- **Evidence:** 17 `*.cognotik.com` sites (510 pages) are flagged at `info` severity for permitting `'unsafe-inline'` or `'unsafe-eval'` in CSP.
- **Recommendation:** Externalize small inline theme-init `<script>` snippets (or use SHA-256 script hashes) over time, and restrict `'wasm-unsafe-eval'` strictly to WASM-enabled apps (`ecdc`, `rts`, `temple8`).

---

## 6. Per-Site Health Matrix (All 23 Audited Sites)

| Site | Category | Status | Pages (H / W / E) | cErr / cWarn / pErr | `robots` / `llms` | Primary Action Needed |
| --- | --- | --- | ---: | ---: | --- | --- |
| `essays.cognotik.com` | webring | **healthy** | 120 (120 / 0 / 0) | 0 / 0 / 0 | 200 / yes | CloudFront Brotli policy only |
| `math.cognotik.com` | webring | **healthy** | 120 (120 / 0 / 0) | 0 / 0 / 0 | 200 / yes | Clear 5 orphan & 2 missing sitemap URLs; shrink `icon.png` (347 KB) |
| `games.cognotik.com` | webring | warning | 120 (119 / 1 / 0) | 0 / 4 / 0 | 200 / yes | Fix WebGL `ReadPixels` in `arcade-3d.js` → **120/120 healthy**; lazy-load logos |
| `tools.cognotik.com` | webring | error | 104 (36 / 66 / 2) | 2 / 0 / 0 | 200 / no | Fix 2 `/demo/` 403s, 49 bad sitemap URLs, 57 orphans, 66 `demo/series` meta, add `/llms.txt` |
| `cognotik.com` | linked | error | 21 (0 / 0 / **21**) | **39** / 0 / 0 | 200 / no | Fix `github-api.js` 404, `favicon.ico` 403, `platform-architecture.html` & `/tours/` 403s, 21 `hosted` links, headers, `og:image` |
| `hosted.cognotik.com` | linked | error | 1 (0 / 0 / 1) | 0 / 0 / 0 | — / no | Dead DNS: remove/update 21 links on `cognotik.com` |
| `git.cognotik.com` | linked | warning | 24 (0 / 24 / 0) | 0 / 0 / 0 | 200 / no | Attach CloudFront security headers (CSP + HSTS) → **24/24 healthy** |
| `pcad.cognotik.com` | linked | warning | 15 (11 / 4 / 0) | 0 / 0 / 0 | 200 / no | Add `og:image` + `canonical` to 4 doc pages; bundle 50 JS modules |
| `aol.cognotik.com` | linked | warning | 1 (0 / 1 / 0) | 0 / 0 / 0 | 200 / no | Attach CloudFront security headers → **1/1 healthy**; bundle 78 JS modules |
| `ecdc.cognotik.com` | linked | **healthy** | 16 (16 / 0 / 0) | 0 / 0 / 0 | 200 / no | Perf: defer 5.18 MB `/wiki/data/*` on non-wiki pages |
| `tartlet.cognotik.com` | linked | **healthy** | 14 (14 / 0 / 0) | 0 / 0 / 0 | **403** / no | Deploy `robots.txt`; lazy-load ~156 `.tartlet` files (200 reqs) |
| `calc.cognotik.com` | linked | **healthy** | 7 (7 / 0 / 0) | 0 / 0 / 0 | 200 / no | Investigate 20.6 s reload stall on `docs.html?doc=*` |
| `interview.cognotik.com` | linked | **healthy** | 7 (7 / 0 / 0) | 0 / 0 / 0 | **403** / no | Deploy `robots.txt` |
| `md2.cognotik.com` | linked | **healthy** | 3 (3 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `img-pgp.cognotik.com` | linked | **healthy** | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `pw.cognotik.com` | linked | **healthy** | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | CloudFront Brotli policy only |
| `sitedr.cognotik.com` | linked | **healthy** | 2 (2 / 0 / 0) | 0 / 0 / 0 | 200 / no | Lazy-load/WebP thumbnails on `/demos/cognotik-crawl/` (3.08 MB) |
| `rotor.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | Bundle Milkdown/ProseMirror (96 reqs) & defer Google SDKs |
| `rts.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / warn | Cache/defer `api.db.nomics.world` (10.3 s); fix `/llms.txt` warning |
| `temple8.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | Add `<link rel="canonical">`; Brotli for 1.47 MB `temple8.wasm` |
| `vp.cognotik.com` | linked | **healthy** | 1 (1 / 0 / 0) | 0 / 0 / 0 | 200 / no | Add 1 missing linked page to `sitemap.xml` |
| `acharneski.github.io` | gh-pages | warning | 122 (0 / 122 / 0) | 0 / 0 / 0 | 404 / no | Add cross-domain canonical/`noindex` or redirect to `essays.cognotik.com` |
| `simiacryptus.github.io` | gh-pages | warning | 27 (0 / 27 / 0) | 0 / 8 / 0 | 404 / no | Add cross-domain canonical/`noindex` pointing to `*.cognotik.com` |

---

## 7. Prioritized Implementation Roadmap

| Phase | Target | Concrete Actions | Expected Impact |
| --- | --- | --- | --- |
| **Phase 1: Zero Errors & 100% `*.cognotik.com` Health** *(1–2 days)* | Eliminate all 24 errors & all 96 `*.cognotik.com` warnings | 1. Fix `cognotik.com`: `github-api.js` 404, `favicon.ico` 403, `platform-architecture.html` & `/tours/` 403s, 21 `hosted.cognotik.com` links, `og:image`.<br>2. Fix `tools.cognotik.com`: `/tools/interview/demo/` & `/tools/Temple8/demo/` 403s, 66 `demo/series/*` meta tags, and 49 broken/redirecting sitemap URLs.<br>3. Attach CloudFront security headers policy to `git.cognotik.com`, `cognotik.com`, and `aol.cognotik.com`.<br>4. Fix `Games/js/arcade-3d.js` WebGL `ReadPixels` (`willReadFrequently: true`) and add `og:image` + `canonical` to the 4 `pcad` doc pages. | **Error pages: 24 → 0**<br>**Console errors: 41 → 0**<br>**`*.cognotik.com` warning pages: 96 → 0**<br>**20/20 live `*.cognotik.com` sites healthy** |
| **Phase 2: Payload, Waterfall & Load-Time Polish** *(2–4 days)* | Sub-3 s & Sub-2 MB across `*.cognotik.com` | 1. Defer 5.18 MB `/wiki/data/*` on `ecdc.cognotik.com/`.<br>2. Lazy-load `.tartlet` tracks on `tartlet.cognotik.com/` (200 reqs → < 25) and deploy `robots.txt` to `tartlet` & `interview`.<br>3. Snapshot/defer `api.db.nomics.world` on `rts.cognotik.com/` (10.3 s → < 2.5 s) and fix `rts` `/llms.txt` warning.<br>4. Diagnose `calc.cognotik.com/docs.html` 20 s reload stall & `<video preload="none">` on `demo/series` pages.<br>5. Reconcile remaining 66 sitemap orphans (`tools` 57, `math` 5, `cognotik.com` 4) and 17 missing sitemap pages; add `/llms.txt` to `tools` & `cognotik.com`. | **Max `*.cognotik.com` payload: 5.72 MB → < 2.6 MB**<br>**Max `*.cognotik.com` load: 20.6 s → < 3.5 s**<br>**100% `robots.txt` & zero sitemap orphans** |
| **Phase 3: Bundling, CDN Compression & Mirror Retirement** *(1 week)* | Long-tail perf & SEO authority | 1. Bundle `rotor` (Milkdown/ProseMirror), `aol` (78 JS), and `pcad` (50 JS); WebP-compress `math/icon.png` and `sitedr` crawl thumbnails.<br>2. Migrate CloudFront distributions to Brotli + Gzip Cache Policies and verify `sitedr` header detection.<br>3. Add cross-domain `canonical` + `noindex` (or redirects) on `acharneski.github.io` and `simiacryptus.github.io`. | **All 149 GitHub Pages mirror warnings & 31.3 MB legacy payloads retired**<br>**Site-wide Brotli compression** |

### Verification Targets (Next `site-map.json` Crawl)
- `errorPages`: **24 → 0**
- `totalConsoleErrors`: **41 → 0**
- `totalSitedrErrors`: **9 → 0**
- `warningPages` on `*.cognotik.com`: **96 → 0**
- `robotsStatus === 200` on live `*.cognotik.com`: **18/20 → 20/20**
- Max load time on `*.cognotik.com`: **20.65 s → < 3.5 s** (P95 **< 2.0 s**)
- Max payload on `*.cognotik.com`: **5.72 MB → < 2.6 MB**
