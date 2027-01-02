---
trigger: always_on
description: Strictly forbid Python in this workspace; always use Node.js (ESM .mjs), Rust, or Bash instead.
---

# NO PYTHON

- **NEVER write, create, or introduce Python (`.py` files, `python3 -c`, or `python3 - <<'PY'` heredocs)** anywhere in this workspace.
- Always use **Node.js** (zero-dependency ESM `.mjs` scripts or `node -e`), **Rust** (for performance-critical or Cargo workspace tooling), or **Bash** for scripts, CLI utilities, build pipelines, validators, and automation.
- Do not extend or add new features to legacy `.py` scripts — replace them with Node.js or Rust instead.
- The **only** exception is when the user explicitly requests Python for a specific task (or when invoking the built-in `run_workflow` tool, which only accepts Python).
