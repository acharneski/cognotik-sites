# Cognotik Sites — URL Path Optimization Plan

> **Source Data:** [`reports/site-map.json`](site-map.json) (generated `2026-12-22T16:45:18Z` · 23 sites · 732 crawled pages) supplemented by hub `sitemap.xml` inventories (983 total sitemap URLs across `essays`, `Games`, `Math`, and `Tools`).
> **Goal:** Establish a unified, human-readable, shallow, and SEO-optimal URL architecture across all `*.cognotik.com` properties—eliminating split roots between overview pages, apps, and demos, removing redundant path qualifiers, normalizing slugs and extensions, and migrating safely via CloudFront edge 301 redirects.

---

## 1. Executive Summary & Audit Findings

The crawl in [`site-map.json`](site-map.json) reveals that while individual Cognotik sites are technically healthy, their URL structures evolved organically from repository folder layouts (`companion/`, `games/`, `tools/`, `experiments/`, `articles/`, `demo/series/`). This creates six systemic navigation and SEO problems:

| Anti-Pattern | Measured Scope in `site-map.json` / Sitemaps | Navigation & SEO Impact |
| --- | --- | --- |
| **1. Split roots per project** | `games`, `math`, `tools`, `git` (100% of multi-page hubs) | Overview pages live under `/companion/<slug>/`, apps under `/games/<slug>/` or `/experiments/<slug>/`, and demos under `/tools/<slug>/demo/series/`. Users cannot truncate a URL to navigate up; link equity is fragmented across 2–3 trees. |
| **2. Redundant host & nesting qualifiers** | 540 `/articles/*` on `essays`, 152 `/games/*` on `games`, 66 `/tools/*` on `tools`, 120+ `/demo/series/*` | Repeats the subdomain noun (`games.cognotik.com/games/...`, `tools.cognotik.com/tools/...`, `essays.cognotik.com/articles/...`) and adds an empty `/demo/` + `/series/` double layer (pushing demo episodes to **depth 5–6** and causing **HTTP 403** on `/demo/`). |
| **3. Slug & casing drift across roots** | **21 mismatched slug pairs** across `games`, `math`, `tools`; **51 crawled URLs** with uppercase or underscores | Same item has different names across roots (e.g., `companion/observatory/` vs `tools/RTS/`, `companion/pointcad/` vs `tools/point-cad/`, `companion/irrational-lattice/` vs `experiments/irrational_lattice/`, `companion/arcade-of-life/` vs `games/aol/`). |
| **4. Explicit `/index.html` links & redirect churn** | **91 active 301 redirects** (`48` on `tools`, `40` on `math`, `2` on `cognotik.com`, `1` on `pcad`) | Internal links and sitemaps still emit `.../index.html` even though CloudFront redirects them to trailing slashes, wasting crawl budget and triggering `sitedr` sitemap errors (49 bad sitemap URLs on `tools`). |
| **5. Query-string routed docs & tabs** | **40 crawled URLs** (`calc`, `ecdc`, `interview`, `pcad`, `tools`) | Docs (`/docs.html?doc=cli`), tabs (`/companion/<slug>/?tab=demo`), and samples (`/?codec=...`) hide distinct indexable pages behind query strings—which CloudFront cache policies (`query_string_behavior = "none"`) and search engines often collapse. |
| **6. Non-descriptive slugs & competing mirrors** | **12+ `untitled-essay-*` slugs** on `essays`; **149 mirrored pages** on `github.io` | Zero keyword relevance in `untitled-essay-17` URLs; `acharneski.github.io` and `simiacryptus.github.io` duplicate `*.cognotik.com` content without cross-domain canonicals. |

---

## 2. Canonical URL Design Principles

Every `*.cognotik.com` property should adhere to seven uniform rules:

1. **One Project = One Hierarchical Root (`/<slug>/`)**
   All facets of a project—overview, playable app/experience, showcase video, demo walkthroughs, and research reports—live under a single canonical prefix `/<slug>/`.
2. **Hackable, Breadcrumb-Safe URLs**
   Deleting the last path segment from any URL **must** resolve to a valid `200 OK` index page (or intentional `301` redirect), never a `403`/`404`:
   - `/3d-checkers/demos/01-cube-basics/` → `/3d-checkers/demos/` → `/3d-checkers/` → `/`
3. **Zero Subdomain-Echo Prefixes**
   Never repeat the subdomain's category in the path:
   - `essays.cognotik.com/<slug>/` (not `/articles/<slug>/`)
   - `games.cognotik.com/<slug>/` (not `/games/<slug>/` or `/companion/<slug>/`)
   - `tools.cognotik.com/<slug>/` (not `/tools/<slug>/` or `/companion/<slug>/`)
4. **Shallow Depth (Target ≤ 3 Segments)**
   Collapse `/demo/series/<ep>/` → `/demos/<ep>/` so even the deepest demo episode sits at depth 3 (`/<slug>/demos/<episode>/`) instead of depth 5–6.
5. **Strict Lowercase `kebab-case` Slugs**
   Slugs match `^[a-z0-9]+(-[a-z0-9]+)*$`. No `PascalCase`, `UPPERCASE`, or `snake_case`. One canonical slug per item across hub, app, demos, video, and sitemap.
6. **Clean Directory Paths (Trailing Slash, No `.html`)**
   All primary pages use extensionless directory URLs ending in `/` (e.g., `/<slug>/video/`, `/docs/cli/`), never `index.html`, `video.html`, or `presentation/presentation.html`.
7. **Paths for Indexable Content; Query Strings for Ephemeral State**
   Distinct documentation topics and demo views belong in the path (`/docs/cli/`, `/<slug>/demos/`). Interactive playground parameters (`?codec=...`, `?src=...`, `?tab=...`) remain optional UI state whose `<link rel="canonical">` points to the clean base path.

---

## 3. Site-by-Site Restructuring Plan

### 3.1 `games.cognotik.com` (Hub: 200 sitemap URLs)

**Current State (Split Roots + Redundant Qualifiers + Slug Drift):**
- Overview: `/companion/3d-checkers/` and `/companion/3d-checkers/video.html`
- Playable game: `/games/3d-checkers/`
- Demo series: `/games/3d-checkers/demo/series/` and `/games/3d-checkers/demo/series/01-cube-basics/`
- Slug mismatches: `/companion/arcade-of-life/` vs `/games/aol/demo/series/` (plus standalone `aol.cognotik.com`); `/companion/vocal-parkour/` vs standalone `vp.cognotik.com`.

**Target URL Architecture:**

| Page Role | Current Path | Target Canonical Path | Depth Δ |
| --- | --- | --- | :---: |
| Catalog homepage | `/` | `/` | 0 → 0 |
| Game overview / landing | `/companion/<slug>/` | `/<slug>/` | 2 → 1 |
| Playable game app | `/games/<slug>/` | `/<slug>/play/` | 2 → 2 |
| Showcase video | `/companion/<slug>/video.html` | `/<slug>/video/` | 3 → 2 |
| Demo series index | `/games/<slug>/demo/series/` | `/<slug>/demos/` | 4 → 2 |
| Demo episode | `/games/<slug>/demo/series/<ep>/` | `/<slug>/demos/<ep>/` | 5 → 3 |

> **Why `/<slug>/` (overview) + `/<slug>/play/` (canvas)?**
> Putting the lightweight, metadata-rich overview page at `/<slug>/` ensures fast first-paint, clean social cards, and strong search indexing without forcing search crawlers or link previews to download multi-megabyte WebGL/Three.js bundles. Users clicking "Play" land at `/<slug>/play/`, which stays intuitively nested under the game's root.
> For externally hosted games (`aol.cognotik.com`, `vp.cognotik.com`), unify the hub slug to `arcade-of-life` and `vocal-parkour` (retiring `/games/aol/` via 301 → `/arcade-of-life/demos/`) and link their "Play" CTA to the standalone subdomain (or redirect `/<slug>/play/` → `https://aol.cognotik.com/`).

**Slug Normalization Table (`games.cognotik.com`):**
- `aol` → `arcade-of-life`
- `arithmatic-dynamics` → consider keeping or redirecting to `arithmetic-dynamics` (spelling fix for SEO)

---

### 3.2 `tools.cognotik.com` (Hub: 93 sitemap URLs)

**Current State (3-Way Split + Worst Slug/Casing Drift + 403s):**
- Overview: `/companion/markdown2/`, `/companion/markdown2/?tab=demo`, `/companion/markdown2/video.html`
- Demo series: `/tools/Markdown2/demo/series/01-overview/index.html` (depth 6!)
- Indexless parent directories: `/tools/interview/demo/` and `/tools/Temple8/demo/` return **HTTP 403**.
- Live web apps: standalone subdomains (`calc`, `ecdc`, `git`, `img-pgp`, `interview`, `md2`, `pcad`, `pw`, `rotor`, `rts`, `sitedr`, `tartlet`, `temple8`).

**Target URL Architecture:**

| Page Role | Current Path | Target Canonical Path | Depth Δ |
| --- | --- | --- | :---: |
| Tools catalog | `/` | `/` | 0 → 0 |
| Tool overview / landing | `/companion/<slug>/` | `/<slug>/` | 2 → 1 |
| Showcase video | `/companion/<slug>/video.html` | `/<slug>/video/` | 3 → 2 |
| Demo series index | `/tools/<DirName>/demo/series/` | `/<slug>/demos/` | 4 → 2 |
| Demo episode | `/tools/<DirName>/demo/series/<ep>/index.html` | `/<slug>/demos/<ep>/` | 6 → 3 |
| Demo tab duplicate | `/companion/<slug>/?tab=demo` | *Remove* (use `/<slug>/demos/` or `#demo` hash) | — |

**Canonical Slug Reconciliation (`tools.cognotik.com`):**

| Current `/companion/*` | Current `/tools/*` | Standalone Subdomain | Proposed Canonical Slug |
| --- | --- | --- | --- |
| `datacalculator` | `DataCalculator` | `calc.cognotik.com` | `data-calculator` (or `datacalculator`) |
| `entropy-codec` | `entropy-codec` | `ecdc.cognotik.com` | `entropy-codec` |
| `git-tools` | *(on `git.cognotik.com`)* | `git.cognotik.com` | `git-tools` |
| `img-pgp` | *(none)* | `img-pgp.cognotik.com` | `img-pgp` |
| `interview` | `interview` | `interview.cognotik.com` | `interview` |
| `markdown2` | `Markdown2` | `md2.cognotik.com` | `markdown2` |
| `observatory` | `RTS` | `rts.cognotik.com` | `observatory` *(confirmed)* |
| `password-entropy` | `password-entropy` | `pw.cognotik.com` | `password-entropy` |
| `pointcad` | `point-cad` | `pcad.cognotik.com` | `point-cad` |
| `rotor` | `Rotor` | `rotor.cognotik.com` | `rotor` |
| `site-doctor` | `site-doctor` | `sitedr.cognotik.com` | `site-doctor` |
| `tartlet` | `tartlet` | `tartlet.cognotik.com` | `tartlet` |
| `temple8` | `Temple8` | `temple8.cognotik.com` | `temple8` |

> **Hub vs. Subdomain Role Clarity:**
> `tools.cognotik.com/<slug>/` serves as the discoverable showcase, demo gallery, and video hub. `<tool>.cognotik.com/` serves as the live web app + technical documentation (`/docs/<topic>/`). Every tool's `/<slug>/` page links cleanly to its live subdomain, and every subdomain's header links back to `https://tools.cognotik.com/<slug>/demos/`.

---

### 3.3 `math.cognotik.com` (Hub: 149 sitemap URLs)

**Current State (3 Content Roots + Underscores + ALL-CAPS):**
- Overview: `/companion/irrational-lattice/` and `/companion/irrational-lattice/video.html`
- Interactive experiment: `/experiments/irrational_lattice/` (underscore!)
- Demo series: `/experiments/irrational_lattice/demo/series/01-algebraic-field-anatomy/index.html` (depth 6!)
- Research report: `/experiments/slingshot-field/results/research-agenda/report.html`
- Math essays: `/essays/NAM/`, `/essays/PI_RCC/`, `/essays/QQN-Visuals/`, `/essays/RCC/`, `/essays/TEL/`, `/essays/primegen/` (plus duplicate `/companion/nam/`, `/companion/pi-rcc/`, etc.).
- Reference pages: `/glossary/`, `/analysis/knowledge/`, `/analysis/theory/`.

**Target URL Architecture:**

| Page Role | Current Path | Target Canonical Path | Depth Δ |
| --- | --- | --- | :---: |
| Catalog homepage | `/` | `/` | 0 → 0 |
| Exploration landing | `/companion/<slug>/` | `/<slug>/` | 2 → 1 |
| Interactive lab / app | `/experiments/<dir>/` | `/<slug>/explore/` (or `/<slug>/lab/`) | 2 → 2 |
| Math essay / write-up | `/essays/<DIR>/` | `/<slug>/essay/` (or `/<slug>/` if essay-only) | 2 → 1–2 |
| Showcase video | `/companion/<slug>/video.html` | `/<slug>/video/` | 3 → 2 |
| Demo series index | `/experiments/<dir>/demo/series/` | `/<slug>/demos/` | 4 → 2 |
| Demo episode | `/experiments/<dir>/demo/series/<ep>/index.html` | `/<slug>/demos/<ep>/` | 6 → 3 |
| Research report | `/experiments/<dir>/results/research-agenda/report.html` | `/<slug>/research/` | 5 → 2 |
| Reference sections | `/glossary/`, `/analysis/knowledge/`, `/analysis/theory/` | Keep as-is (clean top-level namespaces) | — |

**Canonical Slug Reconciliation (`math.cognotik.com`):**

| Current `/companion/*` | Current `/experiments/*` or `/essays/*` | Proposed Canonical Slug |
| --- | --- | --- |
| `dihedral-attractors` | `experiments/dihedral` | `dihedral-attractors` |
| `irrational-lattice` | `experiments/irrational_lattice` | `irrational-lattice` |
| `layered-ca` | `experiments/layered_ca` | `layered-ca` |
| `pentagon-lattice-geometry` | `experiments/pentagon` | `pentagon-lattice` (or `pentagon-lattice-geometry`) |
| `nam` | `essays/NAM` | `nam` |
| `pi-rcc` | `essays/PI_RCC` | `pi-rcc` |
| `qqn-visuals` | `essays/QQN-Visuals` | `qqn-visuals` |
| `rcc` | `essays/RCC` | `rcc` |
| `tel` | `essays/TEL` | `tel` |
| `primegen` | `essays/primegen` (`algorithm.html`, `analysis/theory_browser.html`) | `primegen` (`/primegen/algorithm/`, `/primegen/theory/`) |

---

### 3.4 `essays.cognotik.com` (Hub: 541 sitemap URLs)

**Current State:**
- 540 of 541 URLs live under `/articles/<slug>/`, duplicating `essays.cognotik.com`.
- Companion analysis facets mix clean directories (`argument-analysis/`, `rich-report/`, `steelman-debate/`, `causal-systems/`, `concept-map/`, `intellectual-lineage/`, `multiperspective-analysis/`) with raw `.html` files (`lab.html`, `quiz.html`, `source.html`, `presentation/presentation.html`).
- At least 12 published essays carry placeholder slugs (`untitled-essay-9`, `untitled-essay-17`, `untitled-essay-23`, `untitled-essay-44`, `untitled-essay-54`, `untitled-essay-55`, `untitled-essay-61`, `untitled-essay-66`, `untitled-essay-72`, `untitled-essay-73`, `untitled-essay-78`, `untitled-essay-83`).

**Target URL Architecture:**

| Page Role | Current Path | Target Canonical Path |
| --- | --- | --- |
| Essays index / 3D library | `/` (and `/articles/`) | `/` (301 `/articles/` → `/`) |
| Essay page | `/articles/<slug>/` | `/<slug>/` |
| Argument analysis | `/articles/<slug>/argument-analysis/` | `/<slug>/argument-analysis/` |
| Presentation | `/articles/<slug>/presentation/presentation.html` | `/<slug>/presentation/` |
| Interactive lab | `/articles/<slug>/lab.html` | `/<slug>/lab/` |
| Quiz | `/articles/<slug>/quiz.html` | `/<slug>/quiz/` |
| Rich report / debate / etc. | `/articles/<slug>/<facet>/` | `/<slug>/<facet>/` |
| Source artifact | `/articles/<slug>/source.html` | `/<slug>/source/` (or `noindex` if archival) |

**Additional SEO Hygiene:**
- Rename all `untitled-essay-*` directories to descriptive, title-derived kebab-case slugs (and add 301 redirects from `/articles/untitled-essay-*` → `/<descriptive-slug>/`).
- Cap newly generated essay slugs at ~6–8 words (45–60 chars) so URLs remain readable in SERPs and browser bars (e.g., `on-the-secret-plans-and-motives-of-the-rich-classes-of-todays-world` → keep existing if already indexed, enforce length cap on new essays).

---

### 3.5 `git.cognotik.com` (Suite: 24 crawled pages)

**Current State (Split `/docs/` vs `/demos/` vs `/scope/`):**
- `/docs/gitscope/`, `/demos/gitscope/series/01-cli-launch-and-history/`, `/scope/`
- `/docs/pgit/`, `/demos/pgit/series/01-install-and-doctor/`
- `/docs/git-untangle/`, `/demos/git-untangle/series/01-install-and-cli-suite/`
- `/docs/git-fs-watcher/`, `/demos/git-fs-watcher/series/01-install-and-sync/`
- `/docs/overview/`

**Target URL Architecture (Group by Tool, Not by Artifact Type):**
- `/` — Suite overview (absorbs `/docs/overview/`)
- `/gitscope/` — GitScope overview & docs (301 from `/docs/gitscope/`)
- `/gitscope/app/` — Live GitScope viewer (301 from `/scope/`)
- `/gitscope/demos/` & `/gitscope/demos/<ep>/` — (301 from `/demos/gitscope/series/...`)
- `/pgit/`, `/pgit/demos/`, `/pgit/demos/<ep>/`
- `/git-untangle/`, `/git-untangle/demos/`, `/git-untangle/demos/<ep>/`
- `/git-fs-watcher/`, `/git-fs-watcher/demos/`, `/git-fs-watcher/demos/<ep>/`

---

### 3.6 Standalone Tool Subdomains & Root `cognotik.com`

| Site | Current Path Issues | Target Optimization |
| --- | --- | --- |
| **`calc.cognotik.com`** | `/docs.html?doc={cli,constraint-solving,language,onboarding,optimization}` | Static clean doc pages at `/docs/` and `/docs/<topic>/` (keep `docs.html?doc=*` redirecting via JS/CloudFront). |
| **`ecdc.cognotik.com`** | `/docs.html?doc=*` (5 pages); 5 massive encoded `/?codec=library/...` URLs; `/library/cross-entropy.html`, `/library/pareto.html` | Move docs to `/docs/<topic>/`; move library reports to `/library/cross-entropy/` & `/library/pareto/`; set `<link rel="canonical" href="https://ecdc.cognotik.com/">` on `/?codec=...` preset links (or map named presets to `/presets/<name>/`). |
| **`interview.cognotik.com`** | `/docs.html?doc=*` (5 pages); `/examples/embed.html` | Move docs to `/docs/<topic>/`; `/examples/embed/`. |
| **`pcad.cognotik.com`** | Flat `/language.html`, `/onboarding.html`, `/pointcad-cli.html`, `/pointcad-language.html`; `/demo/index.html` + `/demo/?sample=*`; `/?src=.*` | Unify docs under `/docs/` (`/docs/onboarding/`, `/docs/language/`, `/docs/cli/` — deduplicating `language.html` vs `pointcad-language.html`); canonicalize `/demo/index.html` → `/demo/`; set canonical on `/?src=` and `/demo/?sample=` links. |
| **`tartlet.cognotik.com`** | 10 flat root `.html` files (`/cli.html`, `/language.html`, `/model.html`, `/format.html`, `/embedding.html`, `/diagnostics.html`, `/onboarding.html`, `/samples.html`, `/privacy.html`, `/terms.html`) mixed with `/sfx-demo/`, `/synth-keyboard/`, `/theremin/` | Group docs under `/docs/<topic>/`, keep interactive instruments at `/theremin/`, `/synth-keyboard/`, `/sfx-demo/`, and legal pages at `/privacy/`, `/terms/`. |
| **`cognotik.com`** | `/old_home.html`, `/README.html`, broken `/platform-architecture.html` (403), `/docs/index.html`, `/tours/index.html`, `/dev/*.html`, 21 dead links to `hosted.cognotik.com` | Remove/redirect `/old_home.html` & `/README.html` → `/`; redirect `/platform-architecture.html` → `/architecture/`; strip `.html` & `/index.html` across `/architecture/`, `/desktop/`, `/cloud/`, `/docs/`, `/tours/`, `/dev/<topic>/`. |
| **`sitedr.cognotik.com`** | `/demos/cognotik-crawl/` | Clean as-is (ensure `/demos/` index exists so URL truncation doesn't 403). |
| **`md2`, `pw`, `img-pgp`** | `/privacy.html`, `/terms.html`, `/embed.html`, `/examples/embed.html` | Optional cleanup to trailing-slash directories (`/privacy/`, `/terms/`, `/embed/`). |
| **`acharneski.github.io` & `simiacryptus.github.io`** | 149 mirrored pages duplicating `essays`, `games`, `math`, `git` | Emit `<link rel="canonical" href="https://<target>.cognotik.com/...">` + `<meta name="robots" content="noindex, follow">` (or redirect stubs) so search authority consolidates on `*.cognotik.com`. |

---

## 4. Zero-Downtime Redirect & Edge Routing Strategy

Because all four hubs (`essays`, `Games`, `Math`, `Tools`) already sit behind CloudFront with `cloudfront-js-2.0` viewer-request functions (see [`Tools/terraform/cloudfront.tf`](../Tools/terraform/cloudfront.tf)), every URL change can be shipped with **zero broken bookmarks and full SEO link-equity transfer** using permanent `301` redirects at the edge.

### 4.1 Standardized CloudFront Viewer-Request Function
Roll out a shared CloudFront Function pattern (upgrading `Games`, `Math`, and `essays` to match `Tools`'s 301 canonicalization) with three ordered stages:

1. **Exact / Prefix Legacy Redirect Table** (inline map for < 100 rules, or CloudFront KeyValueStore if > 100 rules):
   - `games.cognotik.com`:
     - `/companion/` → `/` (301)
     - `/companion/<slug>/video.html` → `/<slug>/video/` (301)
     - `/companion/<slug>/` → `/<slug>/` (301)
     - `/games/aol/demo/series/(.*)` → `/arcade-of-life/demos/$1` (301)
     - `/games/<slug>/demo/series/(.*)` → `/<slug>/demos/$1` (301)
     - `/games/<slug>/(.*)` → `/<slug>/play/$1` (301)
   - `tools.cognotik.com`:
     - `/companion/` → `/` (301)
     - `/companion/<slug>/video.html` → `/<slug>/video/` (301)
     - `/companion/<slug>/` → `/<slug>/` (301; strip `?tab=demo` → `/<slug>/demos/`)
     - `/tools/<LegacyDir>/demo/series/(.*)` → `/<canonical-slug>/demos/$1` (301)
     - `/tools/<LegacyDir>/demo/?` → `/<canonical-slug>/demos/` (301, fixes 403s!)
   - `math.cognotik.com`:
     - `/companion/` → `/` (301)
     - `/companion/<slug>/video.html` → `/<slug>/video/` (301)
     - `/companion/<slug>/` → `/<slug>/` (301)
     - `/experiments/<legacy_dir>/demo/series/(.*)` → `/<canonical-slug>/demos/$1` (301)
     - `/experiments/<legacy_dir>/results/research-agenda/report.html` → `/<canonical-slug>/research/` (301)
     - `/experiments/<legacy_dir>/(.*)` → `/<canonical-slug>/explore/$1` (301)
     - `/essays/<LEGACY_DIR>/(.*)` → `/<canonical-slug>/$1` (301)
   - `essays.cognotik.com`:
     - `/articles/` → `/` (301)
     - `/articles/<slug>/presentation/presentation.html` → `/<slug>/presentation/` (301)
     - `/articles/<slug>/(.*)` → `/<slug>/$1` (301)
     - `/untitled-essay-<N>/(.*)` → `/<new-slug>/$1` (301)
2. **Canonical Trailing-Slash & `/index.html` Normalization** (already proven in `Tools/terraform/cloudfront.tf`):
   - `*/index.html` → `*/` (301)
   - Extensionless path without trailing slash → `path + '/'` (301)
3. **Internal S3 Origin Rewrite:**
   - Paths ending in `/` internally rewrite to `uri + 'index.html'` before hitting S3.

> **Important:** Keep legacy redirects live for at least **12 months** (indefinitely is cheap in CloudFront Functions) so external links, social posts, and search engine caches transition smoothly without 404s.

### 4.2 Build-Time Output Mapping (No Repo Churn Required)
You do **not** have to rename git submodules or break internal dev folder structures to achieve clean public URLs:
- Keep source repos organized as `Games/games/<repo>`, `Tools/tools/<repo>`, `Math/experiments/<repo>`, `essays/articles/<slug>`.
- Perform the URL flattening **in the build/staging/deploy pipeline** (e.g., `dist/` staging directory or `aws s3 sync` prefix mapping driven by a single canonical `routes.json` / manifest per hub):
  - `Games/companion/<slug>/index.html` → `s3://<bucket>/<slug>/index.html`
  - `Games/companion/<slug>/video.html` → `s3://<bucket>/<slug>/video/index.html`
  - `Games/games/<dir>/**` (excluding `demo/`) → `s3://<bucket>/<slug>/play/**`
  - `Games/games/<dir>/demo/series/**` → `s3://<bucket>/<slug>/demos/**`
- Watch relative asset paths (`../../favicon.svg`, `../assets/...`): standardize shared hub assets on **root-relative paths** (`/favicon.svg`, `/assets/...`, `/lib/...`) so moving a page from depth 2 (`/companion/<slug>/`) to depth 1 (`/<slug>/`) never breaks stylesheets, icons, or scripts!

---

## 5. Phased Implementation Roadmap

| Phase | Scope & Effort | Concrete Deliverables | Measurable Outcome |
| --- | --- | --- | --- |
| **Phase 1: Zero-Risk Hygiene & Tooling** *(1–2 days)* | `@cognotik/e2e-demo-kit`, sitemaps, `cognotik.com`, CloudFront parity | 1. Update `@cognotik/e2e-demo-kit` templates so all internal episode links & breadcrumbs omit `/index.html` and never point to indexless `/demo/` parents.<br>2. Roll out `Tools/terraform/cloudfront.tf`'s 301 `/index.html` + trailing-slash CloudFront Function to `Games`, `Math`, `essays`, and `cognotik.com`.<br>3. Remove `/old_home.html`, `/README.html`, and fix `/platform-architecture.html` on `cognotik.com`.<br>4. Regenerate all `sitemap.xml` files with canonical trailing-slash URLs only. | • Active 301 redirects in crawl: **91 → 0**<br>• `tools` bad sitemap URLs: **49 → 0**<br>• `/demo/` HTTP 403 errors: **2 → 0** |
| **Phase 2: `tools.cognotik.com` Unification** *(2–3 days)* | Pilot hub (smallest surface, highest current fragmentation) | 1. Finalize canonical lowercase slug map (`rts` vs `observatory`, `point-cad`, `markdown2`, `data-calculator`, etc.).<br>2. Convert hub shared asset links to root-relative paths.<br>3. Stage `companion/<slug>/` → `/<slug>/`, `video.html` → `/<slug>/video/`, `tools/<Dir>/demo/series/` → `/<slug>/demos/`.<br>4. Remove `?tab=demo` links in favor of `/<slug>/demos/`.<br>5. Deploy CloudFront 301 redirect rules + updated `sitemap.xml`, `canonical`, `og:url`, and `/llms.txt`. | • `tools` max depth: **6 → 3**<br>• Slug mismatches: **8 → 0**<br>• Uppercase paths: **26 → 0** |
| **Phase 3: `games.cognotik.com` & `math.cognotik.com` Unification** *(3–5 days)* | Apply proven Phase 2 pattern to Games & Math | 1. Unify `games.cognotik.com` into `/<slug>/`, `/<slug>/play/`, `/<slug>/video/`, `/<slug>/demos/<ep>/` (reconciling `arcade-of-life` / `aol`).<br>2. Unify `math.cognotik.com` into `/<slug>/`, `/<slug>/explore/`, `/<slug>/video/`, `/<slug>/demos/<ep>/`, `/<slug>/research/` (eliminating all underscores and ALL-CAPS slugs).<br>3. Deploy CloudFront 301 redirects for `/companion/*`, `/games/*`, `/experiments/*`, `/essays/*`. | • `games` max depth: **5 → 3**<br>• `math` max depth: **6 → 3**<br>• Underscore/uppercase paths: **21 → 0** |
| **Phase 4: `essays.cognotik.com` Flattening & Slug Cleanup** *(2–3 days)* | Drop `/articles/` prefix & rename `untitled-essay-*` | 1. Stage `articles/<slug>/` → `/<slug>/` and normalize `lab.html`, `quiz.html`, `presentation/presentation.html` into trailing-slash directories.<br>2. Rename the 12+ `untitled-essay-*` slugs to descriptive titles.<br>3. Deploy CloudFront 301 redirects `/articles/*` → `/*` and old untitled slugs → new slugs. | • 540 essay URLs shortened by 10 chars (`/articles/`)<br>• 0 placeholder `untitled-essay-*` URLs |
| **Phase 5: `git.cognotik.com`, Standalone Subdomains & Mirrors** *(2–4 days)* | Long-tail polish & canonical consolidation | 1. Group `git.cognotik.com` by tool (`/<tool>/`, `/<tool>/demos/<ep>/`).<br>2. Replace `docs.html?doc=*` with `/docs/<topic>/` on `calc`, `ecdc`, `interview`, and unify flat `.html` docs on `pcad` and `tartlet`.<br>3. Add self-referencing or base canonicals on query-string playground states (`ecdc`, `pcad`).<br>4. Add cross-domain canonical + `noindex, follow` (or redirects) on `acharneski.github.io` and `simiacryptus.github.io`. | • Query-string doc URLs: **15 → 0**<br>• Competing `github.io` duplicate pages: **149 → 0** |

---

## 6. Automated Verification & Guardrails (`sitedr` / CI)

To prevent URL entropy from creeping back after migration, add automated assertions to `validate.sh` and [`Tools/tools/site-doctor/`](../Tools/tools/site-doctor/):

1. **Path Hygiene Lint:** Fail CI if any `sitemap.xml` URL or internal `<a href>` contains:
   - uppercase characters (`[A-Z]`) or underscores (`_`) in path segments
   - `/index.html` or `.html` on primary directory routes
   - `/companion/`, `/demo/series/`, or host-echoing prefixes (`/games/` on `games`, `/tools/` on `tools`, `/articles/` on `essays`)
2. **Parent-Path Resolution Check:** For every crawled URL with depth ≥ 2, verify that truncating the last segment returns `200` or `301` (never `403` or `404`).
3. **Zero Redirects in Sitemaps & Internal Links:** Assert `url === finalUrl` for 100% of internal links and `sitemap.xml` entries in the post-migration `site-map.json` crawl.
4. **Redirect Regression Suite:** Maintain a `redirects.test.json` fixture per hub asserting that every retired legacy URL (`/companion/...`, `/games/...`, `/tools/...`, `/experiments/...`, `/articles/...`) returns `301` with the exact canonical `Location` header in a single hop (no redirect chains).
