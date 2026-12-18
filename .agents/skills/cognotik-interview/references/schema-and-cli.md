# Cognotik Interview — Schema v1.0 & CLI Reference

Condensed reference derived from `https://interview.cognotik.com/docs.html?doc=onboarding` (`onboarding.md`, `format.md`, `cli.md`, `model.md`).

## 1. Canonical Questionnaire JSON (`schemaVersion: "1.0"`)

Required top-level fields: `title` (non-empty string), `questions` (non-empty array).

Optional top-level fields:
- `schemaVersion`: `"1.0"`
- `id`: slug string (auto-derived from `title` if omitted)
- `subtitle`, `description`, `author`, `locale` (default `"en-US"`), `estimatedMinutes`, `tags[]`
- `mode`: `"intake" | "decision" | "quiz" | "prep" | "poll"` (default `"intake"`)
- `sections`: `[{ id, title, description? }]`
- `settings`:
  - `navigation`: `"step" | "all"` (default `"step"`)
  - `allowModeSwitch`, `allowSkip`, `showRecommendations`, `allowBlindMode` (booleans, default `true`)
  - `shuffleQuestions`, `shuffleOptions` (booleans, default `false`)
  - `timing`: `{ enabled, showTimer, sessionLimitSec, pauseOnBlur }`
  - `speech`: `{ autoRead, readOptions, voiceCommands }`
  - `scoring`: `{ showImmediateFeedback, showResultsOnComplete }`

### Question Object

| Field | Type | Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `string` | `q<N>` | Unique question ID |
| `sectionId` | `string` | — | Links to `sections[].id` |
| `type` | `'single' \| 'multi' \| 'freeform' \| 'guided' \| 'rating'` | `'single'` | Control type |
| `prompt` | `string` | required | Primary question text |
| `context` | `string` | — | Safe Markdown context (e.g., design doc excerpt) |
| `required` | `boolean` | `false` | Must be answered before submission |
| `allowOther` | `boolean` | `false` | Adds free-form "Other" option (`otherPlaceholder`) |
| `allowComment` | `boolean` | `true` | Question-level comment drawer |
| `allowOptionComments` | `boolean` | `true` | Per-option caveat/comment button |
| `minSelect` / `maxSelect` | `number` | `0` / `null` | Bounds for `multi` |
| `placeholder` / `multiline` / `maxLength` | — | — | Controls for `freeform` / `guided` |
| `min` / `max` / `minLabel` / `maxLabel` | — | `1`/`5`/`Low`/`High` | Bounds & labels for `rating` |
| `showIf` | `Predicate \| null` | `null` | Conditional visibility AST (max depth 8) |
| `options` | `Option[]` | `[]` | Required for `single`/`multi` (max 50) |
| `requirements` | `(string \| Requirement)[]` | `[]` | Required for `guided`, optional for `freeform` (max 30) |
| `requireAllChecks` | `boolean` | `false` | Require user to self-check all required bullets |
| `tips` / `strategies` | `string[]` | `[]` | Collapsible coaching hints for `guided`/`freeform` |
| `suggestedTimeSec` / `timeLimitSec` | `number \| null` | `null` | Advisory or hard timer (`onTimeout`: `'warn' \| 'lock' \| 'advance'`) |
| `answerKey` | `object \| null` | `null` | `{ correctOptionIds[], points?, explanation?, rubric[]? }` |

### Option Object (`single` / `multi`)

```json
{
  "id": "postgres",
  "label": "PostgreSQL with pgvector",
  "description": "Single operational datastore for relational + vector queries.",
  "recommended": true,
  "recommendedReason": "Avoids operating a second database cluster at current scale.",
  "pros": ["ACID transactions", "Existing team expertise"],
  "cons": ["Higher memory use above 10M vectors"],
  "exclusive": false
}
```

### Requirement Object (`guided` / `freeform`)

```json
{
  "id": "req_sla",
  "label": "Specify target p99 latency and availability SLA",
  "description": "Include both read and write paths.",
  "required": true,
  "tip": "Call out whether regional failover is active-active or active-passive.",
  "strategy": "Anchor on user-visible latency budget."
}
```

### `showIf` Conditional Visibility AST

Combinators: `{ "all": [Predicate, ...] }`, `{ "any": [Predicate, ...] }`, `{ "not": Predicate }`.

Leaf predicate:
```json
{ "questionId": "q_cache", "operator": "equals", "value": "redis" }
```
Valid operators: `equals`, `notEquals`, `includes`, `excludes`, `isEmpty`, `notEmpty`, `matchesRegex`.

Hidden questions are excluded from required validation and progress while preserving drafts if visibility toggles back.

### Security & Size Limits

- Max questions: `500`
- Max options per question: `50`
- Max requirements per question: `30`
- Max `showIf` nesting depth: `8`
- Max decompressed `#q=` URL payload: `2 MB` (recommended URL length `<= 8,000` chars)

## 2. Example: Design-Doc Decision Questionnaire

```json
{
  "schemaVersion": "1.0",
  "title": "Auth & Session Architecture — Open Questions",
  "subtitle": "Resolve TBD items in docs/design/auth-rfc.md",
  "mode": "decision",
  "estimatedMinutes": 4,
  "sections": [
    { "id": "tokens", "title": "Token & Session Model" },
    { "id": "rollout", "title": "Migration & Rollout" }
  ],
  "questions": [
    {
      "id": "q_session_store",
      "sectionId": "tokens",
      "type": "single",
      "prompt": "How should we store and revoke user sessions?",
      "context": "Section 3.2 currently lists `TBD: stateless JWT vs. opaque session tokens`.",
      "required": true,
      "allowOther": true,
      "options": [
        {
          "id": "opaque_redis",
          "label": "Opaque session IDs backed by Redis",
          "recommended": true,
          "recommendedReason": "Instant revocation on logout or compromise with minimal payload size.",
          "pros": ["Immediate revocation", "Small cookies"],
          "cons": ["Requires Redis lookup per request"]
        },
        {
          "id": "short_jwt",
          "label": "Short-lived JWTs (5 min) + rotating refresh tokens",
          "pros": ["Stateless access checks"],
          "cons": ["Up to 5-minute revocation window"]
        }
      ]
    },
    {
      "id": "q_redis_ha",
      "sectionId": "tokens",
      "type": "single",
      "prompt": "What failure mode should apply if the session store is briefly unreachable?",
      "showIf": { "questionId": "q_session_store", "operator": "equals", "value": "opaque_redis" },
      "required": true,
      "options": [
        { "id": "fail_closed", "label": "Fail closed (return 503)", "recommended": true },
        { "id": "fail_open_read", "label": "Fail open for read-only endpoints only" }
      ]
    }
  ]
}
```

## 3. Markdown Shorthand (`.interview.md`)

Supported directly by the CLI (`node cognotik-interview.mjs questions.interview.md`):

```markdown
---
title: Auth RFC Open Questions
mode: decision
---

## q_session_store: How should we store sessions? [single, required, other]

- Opaque session IDs in Redis [id:opaque_redis, recommended]
- Short-lived JWTs + refresh tokens [id:short_jwt]

## q_sla: Define target SLOs [guided, required]

> Tip: Separate read and write paths.

- [!] Target p99 latency [id:latency]
- [!] Recovery time objective (RTO) [id:rto]
- [?] Regional failover expectations [id:failover]
```

## 4. CLI Flags & Exit Codes (`cognotik-interview.mjs`)

```text
node cognotik-interview.mjs <file|-> [options]
```

- `-o, --out <path>` — Write completed response to `<path>`
- `-f, --format <fmt>` — `json` | `compact` | `md` | `adr` (inferred from `--out` if `.md`, else `json`)
- `--stdout` / `--no-stdout` — Print response to `stdout` (default on if `--out` omitted)
- `-p, --port <number>` — Localhost port (`0` = ephemeral free port)
- `--no-open` — Do not auto-launch browser; print URL to `stderr`
- `--fresh` — Ignore any saved browser draft
- `--timeout <sec>` — Exit `124` if not completed within `<sec>` seconds
- `-q, --quiet` — Suppress non-error logs on `stderr`

Exit codes: `0` completed, `1` error/invalid input, `124` timed out, `130` interrupted.

## 5. Response JSON Envelope

```json
{
  "schemaVersion": "1.0",
  "questionnaireId": "auth-session-architecture",
  "questionnaireTitle": "Auth & Session Architecture — Open Questions",
  "mode": "decision",
  "status": "completed",
  "answers": [
    {
      "questionId": "q_session_store",
      "prompt": "How should we store and revoke user sessions?",
      "type": "single",
      "skipped": false,
      "flagged": false,
      "selectedOptionIds": ["opaque_redis"],
      "selectedLabels": ["Opaque session IDs backed by Redis"],
      "otherText": "",
      "questionComment": "Use 24h idle TTL.",
      "optionComments": { "opaque_redis": "Reuse existing Redis cluster." }
    }
  ],
  "evaluation": {
    "acceptedRecommendations": ["q_session_store"],
    "deviations": []
  }
}
```
