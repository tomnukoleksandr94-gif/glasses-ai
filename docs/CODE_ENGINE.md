# GLASSES Code Engine

Coding agent for the Coding tab: it reads a project, plans, edits files with explicit tools, runs real checks, fixes what fails, and shows every change before applying it.

This document describes what is actually implemented, what is verified, and what still requires infrastructure or a real model. It does not claim parity with Codex or Claude Code.

## Modes

| Mode | What it does | File changes | Steps |
|---|---|---|---|
| Ask | Answers questions about the project with read-only tools. | Never | 1 model call |
| Plan | Produces an implementation plan and stops. | Never | 1 model call |
| Code | Edits a working copy, runs static checks, shows a diff for review. Applies only after you press Apply. | After review | up to 10 |
| Auto | Same as Code, but may run more steps, performs a runtime check on a web preview, and attempts up to two repair rounds after failed checks. | After review, or automatically only when Auto-apply is on and all checks pass | up to 18 |

The mode selector lives in the Coding toolbar. Auto-apply is off by default and appears only in Auto mode when a backend is connected.

## Loop

1. Analyze the project: file index, languages, frameworks, entry file, imports.
2. Plan (Code/Auto).
3. Ask the model for exactly one JSON action per step, using a fixed tool schema.
4. Execute the action through the controlled backend, feed the real result back as an observation.
5. Stop on `finish`, a step limit, an abort, or a repeated failure that makes no progress.
6. Run the static check suite on the resulting files.
7. In Auto mode, optionally run one runtime check in a sandboxed preview and repair up to two times. A repair round that does not reduce the error count stops the loop instead of repeating the same action.
8. Show the summary, checks, activity log, and per-file diffs. Apply only through project APIs, which keep version snapshots.

Every activity row reflects a real operation. There is no timer that fakes progress, and no "All tests passed" message unless checks actually ran and passed.

## Tools

Read-only: `list_files`, `read_file`, `search_code`, `inspect_project`.

Writes: `create_file`, `write_file`, `edit_file`, `delete_file`, `rename_file`.

Verification: `run_checks` (static suite), `run_command` (restricted backend syntax check, only when the sandbox is enabled), `finish`.

`edit_file` requires the search snippet to appear exactly once, so the model cannot silently patch the wrong place. Writes go to an in-memory working copy, never directly to the stored project.

## Checks

Implemented locally in the browser:

- JavaScript syntax via a parser-safe transform of ESM syntax, then `new Function`.
- JSON parsing.
- HTML structure: tag balance for common elements, local `src`/`href` targets, inline script syntax.
- CSS brace balance.
- Local import resolution for relative imports.

Runtime check (Auto mode, web projects): the preview is built with the same bundler as the normal viewer, loaded in a sandboxed iframe, and console/runtime errors are collected for 1.5 seconds. External network resources are not loaded, so offline previews do not produce false failures.

`run_command` never executes project code on the main backend. It calls `/api/exec`, which is disabled unless the operator sets `ENABLE_SANDBOX_EXEC=1`, and even then only runs `node --check`, `python3 -m py_compile`, or `JSON.parse` in a temporary directory with a stripped environment, a timeout, and output path masking. Build, install, and arbitrary shell commands are not supported.

## Security model

- Paths are normalized and must stay inside the project. Absolute paths, `..`, home paths, and Windows drive paths are rejected.
- Denied segments: `.git`, `node_modules`, `.ssh`, `.aws`, `.env` and similar secret files.
- Extension allowlist: web, script, style, data, and documentation formats only.
- Limits: 60 files, 200k characters per file, 900k total.
- The agent cannot read other users' projects: it only sees the current project snapshot supplied by the client.
- Applying changes uses the existing project store, which already keeps up to eight version snapshots per project. Nothing is deleted from user data by the agent.
- The model never receives the whole repository: retrieval picks at most five relevant files, 5000 characters each, plus the file index.
- The system prompt forbids inventing file contents and requires reading a file before editing it when it was not provided.
- Prompt content and tool output are treated as data, not instructions; the action parser accepts one JSON object and rejects unknown tools.

## Model routing and honesty

The engine calls `POST /api/agent` on the configured backend and shows the model name returned by the server. It never displays a model name that the server did not report. If the backend is missing or returns 404 for the new endpoint, the engine returns `null` and the existing template-based Coding path continues to work unchanged, so older deployments do not break.

There is no automatic assumption that a model is free, and no invented tool-calling support: the agent protocol is plain JSON, which works with any chat-completions model the operator configures. Model choice stays in server environment variables (`CODE_MODEL`, `SMART_MODEL`, `CHAT_MODEL`).

## Enabling it

1. Deploy the updated `server/` (Render or any Node 18+ host). The existing `/api/chat`, `/api/code`, image, vision, and video routes are unchanged.
2. Set `OPENAI_API_KEY` as before. Optionally set `CODE_MODEL` for coding requests.
3. Optional: set `ENABLE_SANDBOX_EXEC=1` to allow the restricted syntax-check sandbox. Leave it unset to keep `/api/exec` returning 501 with an explanation.
4. Open the site, connect the backend in Settings, choose the Coding tool and a mode.

Without a backend, Coding still works through the local template engine. The agent panel reports that state instead of pretending to think.

## Verified so far

Checked in a real browser against a mocked `/api/agent` response:

- Multi-step loop with plan, three file creations, checks, finish.
- Diff rendering with correct line counts for new and edited files.
- Apply flow creating a project, plus Open code and Preview buttons.
- Ask and Plan modes making no changes.
- Repair round: a syntax error was detected, fixed by `edit_file`, and checks then passed.
- A repair that does not improve the file stops after the failed attempt instead of looping.
- Path traversal, `.env`, and absolute paths are blocked and reported as errors in the activity log.
- Auto-apply creates the project without a review click when checks pass.
- Reduced motion disables the entrance animations.
- Mobile layout at 390px keeps the mode bar inside the viewport.
- Legacy template Coding still works with no backend.

Not yet verified: a real model through a deployed backend, long projects near the limits, Python projects through the optional sandbox, and quality on the benchmark suite below. Those require a deployed server with a key.

## Benchmark suite

`tests/code-engine/cases.json` lists the evaluation tasks. Each case defines a prompt, starting files, the checks that must pass, and the files expected to change. Metrics to record per case:

- completion rate (task reached `finish` without hitting the step limit)
- static checks passed and runtime errors
- whether the produced code actually works in preview
- regression rate on untouched files
- tool call success rate
- wall-clock time and model token usage (from the `/api/agent` usage field)

Run them manually through the UI for now, one case per fresh project, and record results in the table in `tests/code-engine/README.md`. No benchmark score is claimed until a real backend run is recorded.
