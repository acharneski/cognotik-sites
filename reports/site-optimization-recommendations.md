# Cognotik Sites — Optimization Recommendations

> **Source Data:** [`reports/site-map.json`](site-map.json) (generated `2026-12-22T03:44:41Z`, 721s crawl via `sitedr` + Playwright)
> **Scope:** 50 discovered sites (4 webring hubs, 18 `*.cognotik.com` linked subdomains, 28 GitHub Pages mirrors) · 733 crawled pages · 22,184 network assets

---

## 1. Executive Summary & Baseline Scorecard

Across the 50 audited sites, **47.3% of crawled pages are healthy (347/733)**, **49.2% have warnings (361/733)**, and **3.4% have hard errors (25/733)**. While there are **zero uncaught JavaScript exceptions (`totalPageErrors: 0`)**, the crawl exposes a small number of high-leverage root causes—especially shared templates, eager media/iframe loading, broken links to retired subdomains, and CloudFront configuration gaps—where a handful of targeted fixes will eliminate the vast majority of errors, warnings, and 20+ second page loads.

| Metric | Current Baseline | Primary Driver(s) |
| --- | ---: | --- |
| **Sites Audited** | 50 | 4 webring, 18 `cognotik-linked`, 28 `github-pages` |
| **Pages Crawled / Snapshots** | 733 | Capped at 120 pages/site on the 4 largest hubs |
| **Healthy / Warning / Error Pages** | 347 / 361 / 25 | 21 of 25 error pages are on `cognotik.com` (broken GitHub API fetch) |
| **HTTP Error Pages / Dead DNS** | 5 | 2 dead subdomains (`gitscope`, `hosted`), 3 HTTP 403 pages |
| **Console Errors** | 41 (23 pages) | 39 on `cognotik.com`, 2 on `tools.cognotik.com` |
| **Console Warnings** | 94 (19 pages) | `games.cognotik.com` (56), `pcad.cognotik.com` (30), `math.cognotik.com` (6), `md2.cognotik.com` (2) |
| **`sitedr` Errors / Warnings** | 9 / 761 | Sitemap errors (`tools`: 49 URLs), missing meta/`og:image` in `demo/series/`, missing security headers |
| **Orphan Sitemap Pages** | 498 (5 sites) | `math` (243), `essays` (140), `tools` (57), `games` (54), `cognotik.com` (4) |
| **Linked Pages Missing from Sitemap** | 192 (5 sites) | `games` (100), `math` (77), `tools` (11), `cognotik.com` (3), `vp` (1) |
| **Heaviest / Slowest Page** | 63.75 MB / 24.94 s | Autoplaying `video.html` MP4s; 172 math iframes on essay pages; 200-request eager grids |

---

## 2. P0 — Critical Availability, Broken Links & Runtime Errors

These issues directly break user navigation, trigger console errors on every page view, or return HTTP/DNS errors to crawlers.

### 2.1 Resolve Dead DNS Subdomains (`gitscope.cognotik.com` & `hosted.cognotik.com`)
- **Evidence:** Both `https://gitscope.cognotik.com/` and `https://hosted.cognotik.com/` fail with `net::ERR_NAME_NOT_RESOLVED` (4 total failed requests).
  - `https://cognotik.com/` links to `https://hosted.cognotik.com/` **21 times** (effectively every page on the root site).
  - `https://sitedr.cognotik.com/` links to both `gitscope.cognotik.com` (1 link) and `hosted.cognotik.com` (1 link).
- **Recommendation:**
  1. Either provision Route 53 + CloudFront redirects for retired subdomains (e.g., `gitscope.cognotik.com` → `https://git.cognotik.com/` or `https://tools.cognotik.com/companion/git-tools/`) or remove/update all 23 outbound links across `cognotik.com` and `sitedr.cognotik.com`.

### 2.2 Fix the Global Menubar 404 Error on `cognotik.com` (36 Console Errors across 18 Pages)
- **Evidence:** Every crawled HTML page on `cognotik.com` (18 pages) logs two console errors on load:
  - `404 https://api.github.com/repos/cognotik/cognotik/releases/latest`
  - `[cognotik-menubar] failed to load release info Error: GitHub API request failed: 404 at fetchJson (https://cognotik.com/assets/scripts/github-api.js:18:11)`
- **Recommendation:**
  1. Point `github-api.js` at the active repository slug (or publish a release on `cognotik/cognotik`, or bundle release metadata at build time into a static JSON file to avoid GitHub API rate limits and 404s altogether).
  2. Handle 404 gracefully without logging `console.error` when no GitHub release exists.

### 2.3 Fix HTTP 403 Responses on `cognotik.com` and `tools.cognotik.com`
- **Evidence:**
  - `https://cognotik.com/platform-architecture.html` returns **HTTP 403** (S3 `AccessDenied` XML page, which also triggers `Missing <title>`, `Missing viewport`, `Missing lang`, and `1 broken internal link`).
  - `https://cognotik.com/docs/` and `https://cognotik.com/tours/` return **HTTP 403** subresource/navigation responses (linked from `/docs/index.html` and `/tours/index.html`).
  - `https://tools.cognotik.com/tools/interview/demo/` and `https://tools.cognotik.com/tools/Temple8/demo/` return **HTTP 403** (linked from their respective `demo/series/*` breadcrumb/back links, where `/demo/` has no `index.html`).
- **Recommendation:**
  1. On `cognotik.com`, either restore `platform-architecture.html` or replace internal links with `architecture.html`, and add a CloudFront Function to rewrite trailing slashes (`/docs/`, `/tours/`) to `index.html` plus a custom `403 → 404` error page (matching `essays/terraform/cloudfront.tf`).
  2. On `tools.cognotik.com`, generate an `index.html` (or redirect to `demo/series/` or `/companion/<tool>/`) at `/tools/interview/demo/` and `/tools/Temple8/demo/`, or update the `@cognotik/e2e-demo-kit` back-link target so it never points to a directory without an index.

### 2.4 Repair Broken / Redirecting Sitemap URLs (`tools.cognotik.com` & `essays.cognotik.com`)
- **Evidence:**
  - `tools.cognotik.com`: **49 sitemap URLs return errors, redirects, or `noindex`** (out of 91 URLs in `Tools/sitemap.xml`). Additionally, internal links point to `.../demo/series/<ep>/index.html` while CloudFront 301-redirects `index.html` → `/` (trailing slash).
  - `essays.cognotik.com`: **1 sitemap URL returns an error, redirect, or `noindex`** (out of 541 URLs).
- **Recommendation:**
  1. Audit `Tools/sitemap.xml` and `essays/sitemap.xml` against the live/built output directory during `validate.sh` so only `200 OK`, canonical, indexable URLs are emitted.
  2. Normalize all internal links in `Tools` (especially `demo/series/` links) to trailing-slash URLs without `index.html` to eliminate unnecessary 301 redirect hops.

### 2.5 Fix Immediate Navigation / Execution Context Errors on 3 Games
- **Evidence:** Playwright reported `page.evaluate: Execution context was destroyed, most likely because of a navigation` on:
  - `https://games.cognotik.com/games/pent-crawler/index.html`
  - `https://games.cognotik.com/games/spacelike-knots/index.html`
  - `https://games.cognotik.com/games/tomb-crawler/index.html`
- **Recommendation:** Inspect startup scripts in those three games for unexpected `location.replace()` / `location.reload()` / redirect loops on initial load (e.g., query-param normalization or service-worker controller reload) and eliminate post-load navigations.

---

## 3. P1 — Performance, Payload & Network Bottlenecks

Several pages hit the **200-request cap** or download **20–64 MB** on initial load, pushing load times to **21–25 seconds**.

### 3.1 Eliminate the 172-Iframe `md2.cognotik.com/sandbox/math.html` Storm on `essays.cognotik.com`
- **Evidence:** Multiple essay pages hit **200 network requests** and take **9–25 seconds** to load despite small total payloads (< 1 MB):
  - `the-moral-field-engineering-beyond-the-intent-shield/`: **200 reqs, 24.94 s** — **172 separate `GET https://md2.cognotik.com/sandbox/math.html` iframe document requests**!
  - Same pattern on `the-mesh-and-the-order-morality-without-metaphysics/` (200 reqs, 21.71 s), `quantum-seti-why-first-contact-is-a-measurement-problem/` (200 reqs, 14.07 s), `great-number-ring/` (200 reqs, 9.10 s), `the-psychopath-feedback-loop.../` (200 reqs, 5.32 s), `the-evaporating-substrate.../` (200 reqs, 4.37 s), and `on-names-and-the-performance-of-connection/` (200 reqs, 4.00 s).
  - Crucially, these essay pages **already load KaTeX** (`katex.min.css`, `katex.min.js`, `auto-render.min.js`) directly in the page.
- **Recommendation:**
  1. Render inline and display math natively with KaTeX (or pre-render math to static HTML at build time via `katex.renderToString()`) instead of spawning a cross-origin `md2.cognotik.com/sandbox/math.html` iframe per equation.
  2. Where Markdown2 sandboxed embeds are genuinely required (interactive plots/diagrams), add `loading="lazy"` on `<iframe>` elements and batch/reuse a single sandbox host where possible.
  - **Expected Impact:** Cuts request counts on math-heavy essays by **~85%** (from 200+ to ~20–30) and reduces load times from **14–25 s down to < 2 s**.

### 3.2 Remove `autoplay` from Companion `video.html` Pages (`games` & `math`)
- **Evidence:** Every companion video page downloads **10–64 MB** of MP4 via HTTP 206 requests and stalls for **21–22 seconds** on load:
  - `games.cognotik.com/companion/tomb-crawler/video.html`: **63.75 MB** (`demo_tomb.mp4`: 63.41 MB), **21.29 s**
  - `math.cognotik.com/companion/irrational-lattice/video.html`: **28.15 MB**, **21.27 s**
  - `math.cognotik.com/companion/layered-ca/video.html`: **25.30 MB**, **21.32 s**
  - `math.cognotik.com/companion/pid-ca/video.html`: **24.96 MB**, **21.53 s**
  - `games.cognotik.com/companion/bridges/video.html`: **24.60 MB**, **21.60 s**
  - 15+ additional `companion/*/video.html` pages between **8.5 MB and 24.0 MB**, all > 21 s.
- **Root Cause Verified:** In `Games/companion/tomb-crawler/video.html` (line 121, generated by `Games/scripts/generate-seo-pages.cjs` and `Math/scripts/generate-seo-pages.cjs`), the `<video>` tag sets both `preload="metadata"` and `autoplay`:
  ```html
  <video controls preload="metadata" playsinline autoplay muted loop>
  ```
  `autoplay` overrides `preload="metadata"`, forcing browsers to immediately stream the entire MP4 on initial load.
- **Recommendation:**
  1. Remove `autoplay` from the `<video>` template in `Games/scripts/generate-seo-pages.cjs` and `Math/scripts/generate-seo-pages.cjs`, keep `preload="metadata"` (or `preload="none"`), and attach a lightweight WebP `poster` frame.
  2. Re-encode oversized MP4s (e.g., `demo_tomb.mp4` at 63.4 MB) with CRF 26–28 H.264/VP9 + `-movflags +faststart` to cut file sizes by 50–70%.

### 3.3 Compress & Lazy-Load Essay Images (`the-ox-a-modern-parable-of-self-discovery`)
- **Evidence:** `essays.cognotik.com/articles/the-ox-a-modern-parable-of-self-discovery/` (and its `acharneski.github.io` mirror) transfers **31.27 MB** on load because it serves ~15+ uncompressed ~2 MB PNG files (`page_6_row_1.png` 2.21 MB, `page_5_row_3.png` 2.09 MB, `page_4_row_2.png` 2.06 MB, etc.).
- **Recommendation:** Convert article illustrations to WebP/AVIF (typically 150–300 KB each, an **~85–90% size reduction**) and add `loading="lazy" decoding="async"` with explicit `width`/`height` attributes across all essay image pipelines.

### 3.4 Lazy-Load Eager Asset Grids on `games.cognotik.com/` and `tartlet.cognotik.com/`
- **Evidence:**
  - `https://games.cognotik.com/` fires **200 requests** (**98 `.svg` + 60 `.webp`** = 158 eager images), **7.32 MB**, **24.01 s** load time.
  - `https://tartlet.cognotik.com/` fires **200 requests** (**157 `.tartlet` + 36 `.json`** = 193 eager data fetches), **1.37 MB**, **3.55 s** load time.
- **Recommendation:**
  1. On `games.cognotik.com/`, add `loading="lazy"` to all off-screen game card thumbnails/icons, inline or sprite small UI SVGs, and defer non-critical manifest/media fetches until interaction.
  2. On `tartlet.cognotik.com/`, load only `albums/manifest.json` on initial boot and fetch individual `.tartlet` track files on demand when an album or track is opened/played.

### 3.5 Deduplicate & Defer WebR Boot on `rts.cognotik.com/`
- **Evidence:** `https://rts.cognotik.com/` downloads **30.99 MB** and takes **21.16 s** on initial load because `R.wasm` (**11.16 MB**) and `main-CC-Oy4UU.js` (**3.79 MB**) are each fetched **twice** during boot.
- **Recommendation:**
  1. Investigate why `R.wasm` and `main-*.js` are fetched twice (commonly caused by worker + main-thread double initialization or mismatched `Cache-Control` / CORS credentials between preload and worker fetch).
  2. Lazy-initialize WebR on first user execution/tab interaction (or after `requestIdleCallback`) so the initial shell renders in < 1 s.

### 3.6 Upgrade CloudFront Compression to Brotli + Gzip (and Audit `sitedr` Compression Check)
- **Evidence:** `sitedr` flagged `HTML response served without gzip/brotli compression` on **47 of 50 sites (704 of 733 pages)**.
- **Root Cause Verified:**
  1. In `essays/terraform/cloudfront.tf`, `Tools/terraform/cloudfront.tf`, `Games/terraform/cloudfront.tf`, and `Math/terraform/cloudfront.tf`, `compress = true` is set, **but** the distributions use the legacy `forwarded_values` block instead of a modern CloudFront `cache_policy_id`. CloudFront only serves **Brotli (`br`)** when a Cache Policy with `enable_accept_encoding_brotli = true` is attached.
  2. In `Tools/tools/site-doctor/crates/sitedr-core/src/http.rs` (line 82), `sitedr` inspects the `Content-Encoding` header; if the underlying HTTP client auto-decompresses responses and strips `Content-Encoding` (or omits `Accept-Encoding: gzip, br`), `sitedr` will report false positives even when gzip is active.
- **Recommendation:**
  1. Migrate all CloudFront distributions from `forwarded_values` to AWS Managed `CachingOptimized` (or a custom `aws_cloudfront_cache_policy` with `enable_accept_encoding_brotli = true` and `enable_accept_encoding_gzip = true`), yielding ~15–25% smaller HTML/JS/CSS transfers over gzip.
  2. Verify `sitedr`'s HTTP fetcher sends `Accept-Encoding: br, gzip` and records the raw `Content-Encoding` header before decompression.

---

## 4. P2 — SEO, Crawlability & Information Architecture

### 4.1 Fix `@cognotik/e2e-demo-kit` HTML Report Templates (Eliminates ~350+ Warnings at Once)
- **Evidence:** The single largest source of `sitedr` warnings across `games.cognotik.com`, `math.cognotik.com`, `tools.cognotik.com`, and `git.cognotik.com` is generated `*/demo/series/*` walkthrough pages missing:
  - `<meta name="description">` (**175 pages** across 25+ sites)
  - `<meta property="og:image">` (**197 pages** across 26+ sites, including 18 pages on `cognotik.com`)
  - `<link rel="canonical">` (**182 pages** across 26+ sites)
- **Recommendation:**
  1. Update the `@cognotik/e2e-demo-kit` report template (or `apply-seo.ts` in `Games`, `Math`, and `Tools`) to emit `<meta name="description">`, `<meta property="og:image">` (using the episode hero screenshot or site `og-image.png`), and `<link rel="canonical">` on every `demo/series/index.html` and episode page.
  2. Add a default `og:image` across all 18 pages of `cognotik.com`.

### 4.2 Surface Static Index Listings & Dedicated Landing Pages for `Tools` and `Math` (Eliminate 498 Orphan Pages)
- **Evidence:**
  - **498 sitemap URLs have zero inbound internal links (orphans):** `math.cognotik.com` (243), `essays.cognotik.com` (140), `tools.cognotik.com` (57), `games.cognotik.com` (54), `cognotik.com` (4).
  - **192 indexable linked pages are missing from `sitemap.xml`:** `games.cognotik.com` (100), `math.cognotik.com` (77), `tools.cognotik.com` (11), `cognotik.com` (3), `vp.cognotik.com` (1).
  - Because `Tools` and `Math` rely heavily on client-side JS catalogs on their root index pages, crawlers cannot follow static `<a href>` links to every tool/experiment landing page without JS execution, and many companion/experiment pages become orphans.
- **Recommendation:**
  1. **Static HTML index listings:** Pre-render a crawlable, non-dynamic HTML catalog listing (or `<noscript>` / SSR-hydrated card grid) on `tools.cognotik.com/`, `math.cognotik.com/`, `games.cognotik.com/`, and `essays.cognotik.com/articles/` that links directly to every canonical item landing page.
  2. **Consistent per-item landing pages:** Ensure every tool in `Tools` and every experiment in `Math` has an independent, linkable static landing page under `/companion/<slug>/` (matching `Games`'s pattern) and that the root catalog links to those landing pages rather than opaque `?query=` SPA states.
  3. **Reconcile sitemaps with the link graph:** Update `generate-sitemap.js` in `Games`, `Math`, `Tools`, and `essays` so every indexable landing page and demo series page is included in `sitemap.xml` and every URL in `sitemap.xml` is reachable via at least one static internal link.

### 4.3 Consolidate the 28 GitHub Pages Mirrors (`github.io` vs `*.cognotik.com`)
- **Evidence:** 28 of the 50 audited sites are `acharneski.github.io/*` (2 sites) and `simiacryptus.github.io/*` (26 sites), all discovered via `module-health`. Most notably, `https://acharneski.github.io/essays/` mirrors **all 120 crawled pages** of `https://essays.cognotik.com/`—creating a full duplicate-content clone without HSTS, CSP, or `robots.txt` (404).
- **Recommendation:**
  1. On every GitHub Pages mirror that has a canonical `*.cognotik.com` home, emit `<link rel="canonical" href="https://<canonical-host>/...">` (and optionally `<meta name="robots" content="noindex, follow">` or a redirect stub) so search engines consolidate ranking equity onto `*.cognotik.com`.
  2. In `site-doctor` / `reports/site-map.json` generation, collapse `github.io` repository subpaths under their owner domain (e.g., `simiacryptus.github.io`, `acharneski.github.io`) rather than counting each repo subpath as an independent top-level site.

### 4.4 Standardize `robots.txt` and `/llms.txt` Across All `*.cognotik.com` Subdomains
- **Evidence:**
  - `robots.txt` returns **HTTP 403** on **11 subdomains** (`git`, `img-pgp`, `interview`, `md2`, `pcad`, `pw`, `sitedr`, `tartlet`, `temple8`, plus 2 error hosts) due to missing S3 objects behind CloudFront OAC, and **HTTP 404** on **3 subdomains** (`calc`, `ecdc`, `rotor`).
  - Only **2 of 50 sites** (`essays.cognotik.com` and `rts.cognotik.com`) publish `/llms.txt`, and `rts.cognotik.com/llms.txt` has formatting warnings.
- **Recommendation:**
  1. Add a standard `robots.txt` (pointing to `sitemap.xml` where present) to every `*.cognotik.com` deployment via the shared deploy/fixup pipeline so no subdomain returns `403` for `robots.txt`.
  2. Generate `/llms.txt` for the remaining 3 webring hubs (`games`, `math`, `tools`) and `cognotik.com` using the same pattern already working on `essays.cognotik.com`, and fix the formatting warnings in `rts.cognotik.com/llms.txt`.

### 4.5 Title & Meta Description Length Hygiene
- **Evidence:**
  - **173+ pages** have `<title>` tags that may truncate in SERPs (> ~60 chars): `essays.cognotik.com` (77 pages + 77 on its `github.io` mirror), `math.cognotik.com` (16), `cognotik.com` (3).
  - **84+ pages** have meta descriptions exceeding ~160 chars: `games.cognotik.com` (45), `math.cognotik.com` (36), `pcad.cognotik.com` (1), `temple8.cognotik.com` (1), `Pentagon_Lattice_Geometry` (1).
- **Recommendation:** Add an automated length check/truncation helper in `essays` build scripts and `Games`/`Math` `generate-seo-pages.cjs` (target `<title>` ≤ 60 chars by shortening the suffix from `· Cognotik Essays` / `— Interactive ...` where needed, and meta descriptions to 120–155 chars).

---

## 5. P3 — Security Headers, Hygiene & Console Warnings

### 5.1 Achieve Security Header Parity on `cognotik.com`, `aol.cognotik.com`, and `git.cognotik.com`
- **Evidence:** While the 4 webring hubs and most tool subdomains already attach a CloudFront `ResponseHeadersPolicy`, **3 `*.cognotik.com` sites** (`cognotik.com` 18 pages, `git.cognotik.com` 29 pages, `aol.cognotik.com` 1 page) plus the 28 GitHub Pages mirrors are missing:
  - `Content-Security-Policy`
  - `Strict-Transport-Security` (HSTS)
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy`
  - `Permissions-Policy`
- **Recommendation:** Attach a shared Terraform `aws_cloudfront_response_headers_policy` (modeled on `essays/terraform/security_headers.tf`) to `cognotik.com`, `git.cognotik.com`, and `aol.cognotik.com`.

### 5.2 Gradually Tighten CSP (`unsafe-inline` / `unsafe-eval`) & Clean Up HTML Comment
- **Evidence:**
  - 17 `*.cognotik.com` sites (509 pages) have CSP headers that permit `unsafe-inline` or `unsafe-eval`.
  - `https://pw.cognotik.com/` contains 1 HTML comment matching internal/sensitive keywords (`TODO`/`staging`/`secret`/etc.).
- **Recommendation:**
  1. Strip HTML comments in the production build of `pw.cognotik.com` (and verify Vite/HTML minification strips comments across all tools).
  2. Where feasible, move inline theme-init `<script>` blocks into external files or replace `'unsafe-inline'` in `script-src` with SHA-256 hashes (keeping `'wasm-unsafe-eval'` only for WASM apps like `rts` and `ecdc`).

### 5.3 Eliminate the Remaining 94 Console Warnings Across 4 Sites
| Site | Count | Root Cause | Concrete Fix |
| --- | ---: | --- | --- |
| **`games.cognotik.com`** | 56 | 1. `THREE.Color: Unknown color model oklch(...)` (18x) from ThemeCAD CSS variables passed directly to Three.js.<br>2. `THREE.WebGLShadowMap: PCFSoftShadowMap has been removed` (10x) & `THREE.Clock` deprecated (6x).<br>3. `wordsearch`: `[fill] all model candidates forbidden` (18x).<br>4. WebGL `GL_CLOSE_PATH_NV` / `GPU stall due to ReadPixels` (3x). | 1. Convert OKLCH tokens to sRGB/hex in the ThemeCAD→Three.js bridge (or read `getComputedStyle` via a 1×1 canvas/color resolver).<br>2. Switch to `THREE.PCFShadowMap` and `THREE.Timer`.<br>3. Quiet/fix the fallback log in `wordsearch` grid filler.<br>4. Avoid `readPixels` inside the render loop. |
| **`pcad.cognotik.com`** | 30 | `[PointCad] Panel "handoff" / "preview" / "swatches" is not registered` (5 pages × 6 warnings). | Register the three panels before workspace layout hydration or filter unregistered panel IDs from default layout presets. |
| **`math.cognotik.com`** | 6 | 1. `THREE.Color: Unknown color model oklch(...)` (5x on `/`).<br>2. `Duplicate definition of module 'marked'` (1x on `/essays/primegen/`). | 1. Reuse the same OKLCH→sRGB helper as `Games`.<br>2. Remove the duplicate `<script>` include of `marked` in `primegen`. |
| **`md2.cognotik.com`** | 2 | Sample document on `/` references non-whitelisted `https://example.org/logo.png` and non-standard MIME `image/jpg` (instead of `image/jpeg`). | Update the default demo document on `md2.cognotik.com` to use `image/jpeg` and a local/whitelisted sample image. |

---

## 6. Prioritized Implementation Roadmap

| Phase | Target | Actions | Expected Impact |
| --- | --- | --- | --- |
| **Phase 1: Quick Wins** *(1–2 days)* | Availability & Worst Bottlenecks | 1. Fix `cognotik.com` `github-api.js` 404 & `platform-architecture.html` 403.<br>2. Remove/redirect `hosted.cognotik.com` & `gitscope.cognotik.com` links.<br>3. Remove `autoplay` from `companion/*/video.html` generators (`Games`, `Math`).<br>4. Fix `/tools/interview/demo/` and `/tools/Temple8/demo/` 403s.<br>5. Strip sensitive HTML comment on `pw.cognotik.com`. | Eliminates **100% of error pages (25 → 0)**, **41 console errors → 0**, and cuts 20+ `video.html` pages from **10–64 MB / 21 s → < 1 MB / < 2 s**. |
| **Phase 2: High-Leverage Perf & SEO** *(3–5 days)* | Core Webring Hubs & Templates | 1. Replace `md2.cognotik.com/sandbox/math.html` iframes on `essays` with native KaTeX.<br>2. Convert `the-ox-a-modern-parable-of-self-discovery` PNGs to WebP + `loading="lazy"`.<br>3. Lazy-load `games.cognotik.com/` grid images & `tartlet.cognotik.com/` `.tartlet` tracks.<br>4. Deduplicate & defer WebR boot on `rts.cognotik.com/`.<br>5. Add meta description, `og:image`, and `canonical` to `@cognotik/e2e-demo-kit` templates.<br>6. Deploy `robots.txt` to all 14 missing `*.cognotik.com` subdomains. | Eliminates **~350+ SEO/social warnings**, cuts essay load times from **25 s → < 2 s**, and drops `games` & `tartlet` initial requests from **200 → < 35**. |
| **Phase 3: Architecture & Infra** *(1–2 weeks)* | Crawlability, CDN & Security | 1. Add static HTML index listings + per-item landing pages for `Tools` and `Math`; reconcile `sitemap.xml` across all 4 hubs.<br>2. Migrate CloudFront Terraform from `forwarded_values` to Brotli+Gzip Cache Policies; attach security headers to `cognotik.com`, `git.cognotik.com`, `aol.cognotik.com`.<br>3. Add cross-domain canonicals/redirects on the 28 `github.io` mirrors; collapse `github.io` by owner in `site-doctor`.<br>4. Roll out `/llms.txt` across `games`, `math`, `tools`, `cognotik.com`; fix `rts` `/llms.txt`.<br>5. Fix Three.js OKLCH / deprecation warnings and `pcad` panel warnings. | Resolves **498 orphan pages**, **192 unindexed pages**, **94 console warnings**, enables **Brotli CDN compression**, and achieves **100% security header parity** on `*.cognotik.com`. |

### Verification Loop
After each phase, re-run the site-map crawl (`sitedr` + Playwright) and diff against the `2026-12-22` baseline in [`reports/site-map.json`](site-map.json) targeting:
- `errorPages`: **25 → 0**
- `totalConsoleErrors`: **41 → 0**
- `totalConsoleWarnings`: **94 → 0**
- `totalSitedrErrors`: **9 → 0**
- `totalSitedrWarnings`: **761 → < 50** (primarily GitHub Pages mirror limitations if retained)
- P95 page load time: **> 21 s → < 3 s**
