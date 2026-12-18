---
name: cognotik-interview
description: >-
  Use this skill when gathering structured answers from the user to resolve open
  questions, ambiguities, or architectural trade-offs in design documents, RFCs,
  specs, or plans using Cognotik Interview (https://interview.cognotik.com/).
---

# Cognotik Interview — Resolving Open Questions with the User

Use **Cognotik Interview** (`https://interview.cognotik.com/`) to turn open questions, `TBD`s, and architectural trade-offs in a design document (or RFC, spec, or plan) into an interactive browser questionnaire, capture the user's structured decisions and caveats, and write the resolved answers back into the document.

For full schema v1.0 fields, `showIf` predicates, `.interview.md` shorthand, CLI flags, and response JSON structure, see [references/schema-and-cli.md](./references/schema-and-cli.md).

## Workflow

### 1. Extract Open Questions from the Target Document

1. Read the target design document (and any closely related context files).
2. Collect every unresolved item:
   - Explicit `Open Questions`, `TBD`, `TODO`, `???`, or `Decision needed` markers.
   - Implicit ambiguities: unchosen trade-offs, missing non-functional targets (latency, scale, retention, auth), unclear scope boundaries, or rollout/migration choices.
3. Group related questions by document section (use `sections[]` in the questionnaire).
4. Keep the interview focused and respectful of the user's time (typically 4–12 high-signal questions; avoid asking things you can determine from the codebase).

### 2. Author the Questionnaire

Write a `.interview.json` file (in a scratch/temp location or alongside the working doc, e.g., `<scratch>/design-questions.interview.json`).

Choose the right `mode`:
- **`decision`** — Best for design documents and RFCs with concrete architectural trade-offs. Mark your preferred option with `"recommended": true`, `"recommendedReason"`, `"pros"`, and `"cons"`. Enables Blind Mode and ADR Markdown export (`-f adr`).
- **`intake`** — Best for scoping, requirements gathering, or mixed open questions without a single recommended option.

Authoring guidelines for design-doc interviews:
- **Include document context**: Put the relevant section heading or brief excerpt in each question's `context` (safe Markdown) so the user can decide without switching windows.
- **Pick the right question `type`**:
  - `single` — Mutually exclusive choices (enable `"allowOther": true` when an unlisted alternative is reasonable).
  - `multi` — Non-exclusive selections (use `"exclusive": true` on `"None of the above"` options; optionally set `minSelect`/`maxSelect`).
  - `freeform` — Open-ended text (constraints, names, custom policies).
  - `guided` — Open-ended text with a checklist of `requirements[]` (plus optional `tips[]` / `strategies[]`) that the user should address.
  - `rating` — Numeric priority, confidence, or risk-tolerance scale (`min`, `max`, `minLabel`, `maxLabel`).
- **Use `showIf` branching** for conditional follow-ups (e.g., only ask about cache invalidation strategy if the user picks Redis).
- **Keep comments enabled** (`allowComment: true`, `allowOptionComments: true`, both default `true`) so the user can attach caveats or rationale to any choice.
- **Set `required: true`** only for blocking decisions; leave nice-to-have questions optional.

Validate the questionnaire before launching:

```bash
node .agents/skills/cognotik-interview/scripts/interview-helper.mjs validate <questions.interview.json>
```

### 3. Conduct the Interview

Choose the transport based on environment capabilities:

#### Option A: Local Node.js CLI (Recommended when local shell + browser are available)

Requires Node.js `>= 22`. The standalone, zero-dependency CLI (`cognotik-interview.mjs`) embeds the full web app, binds a temporary `127.0.0.1` server, opens the user's browser, waits for submission, prints the response, and exits cleanly.

1. Locate or download `cognotik-interview.mjs`:
   ```bash
   node .agents/skills/cognotik-interview/scripts/interview-helper.mjs find-cli
   ```
   If not found locally (for example, in this repo check `Tools/tools/interview/dist/cognotik-interview.mjs`), download it once:
   ```bash
   curl -fsSL https://interview.cognotik.com/cognotik-interview.mjs -o /tmp/cognotik-interview.mjs
   ```
2. Run the interview (write to file and echo to `stdout`; use `-f json` for structured parsing or `-f adr` / `-f md` for readable decision logs):
   ```bash
   node <path-to>/cognotik-interview.mjs <questions.interview.json> -o <response.json> --stdout
   ```
   - All status logs and the `http://127.0.0.1:<port>/` URL go to **`stderr`**; **`stdout`** contains only the completed response.
   - Note: Binding a localhost port and opening the host browser may require running outside a restricted sandbox. If auto-opening the browser fails, re-run with `--no-open` and share the `http://127.0.0.1:<port>/` URL with the user.
   - Because the human may take several minutes to answer, let the command run asynchronously or wait for completion rather than polling. Use `--timeout <sec>` only if a hard deadline is needed (exits `124` on timeout).

#### Option B: Clickable `#q=` Web Link (Fallback for remote, headless, or sandboxed chats)

When you cannot bind a local port or open a local browser, generate a self-contained compressed URL (`deflate-raw` + Base64URL):

```bash
node .agents/skills/cognotik-interview/scripts/interview-helper.mjs url <questions.interview.json>
```

Share the resulting `https://interview.cognotik.com/#q=...` link with the user and ask them to complete the interview, click **Copy for Agent** (JSON or Markdown) on the completion screen, and paste the result back into chat.

*(Keep payloads concise so the generated URL stays at or below ~8,000 characters; if larger, split into two focused interviews or use Option A.)*

### 4. Apply Responses Back to the Design Document

Every exported response is self-contained (includes original prompts, selected option labels, `otherText`, `freeformText`, `questionComment`, `optionComments`, and in `decision` mode `evaluation.acceptedRecommendations` and `evaluation.deviations`).

1. Review every entry in `answers[]`:
   - **Answered**: Update the corresponding inline section of the design document with the chosen option/text, incorporating any user caveats from `questionComment` and `optionComments`.
   - **Decision Log**: Maintain or append a brief **Decision Log** table (Question, Decision, Rationale / Caveats) so future readers can trace why each choice was made, especially when the user overrode a recommendation (`evaluation.deviations` in `decision` mode).
   - **Skipped or `flagged: true`**: Do **not** invent an answer. Keep the item in the document's Open Questions section and call it out in your summary to the user.
2. Clean up resolved `TBD` / `TODO` placeholders and remove resolved items from the Open Questions list once recorded inline and in the Decision Log.
3. Verify the updated document:
   - Check that every answered question and caveat is reflected accurately without contradicting other sections.
   - Summarize the decisions applied and any remaining open/flagged questions for the user.
