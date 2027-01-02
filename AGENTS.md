# Workspace Agent Rules

## NO PYTHON
- **NEVER write, create, or introduce Python (`.py` files, `python3 -c`, or `python3 - <<'PY'` heredocs)** anywhere in this workspace.
- Always use **Node.js** (zero-dependency ESM `.mjs` scripts), **Rust** (in Cargo workspaces), or **Bash** for scripts, CLI utilities, data pipelines, validators, and automation.
- Do not extend or add new features to legacy `.py` scripts — convert or replace them with Node.js or Rust instead.
- Only use Python if the user explicitly requests Python for a specific task (or when invoking the built-in `run_workflow` tool).
