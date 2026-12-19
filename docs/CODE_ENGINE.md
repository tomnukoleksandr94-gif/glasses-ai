# GLASSES Code Engine

Coding and Agent tools built on one engine: it reads a project, plans, edits files with explicit tools, runs real checks, fixes what fails, and shows every change before applying it. The Agent tab runs the same engine autonomously with a selectable thinking depth.

This document describes what is actually implemented, what is verified, and what still requires infrastructure or a real model. It does not claim parity with Codex or Claude Code.

## Modes

| Mode | What it does | File changes | Steps |
|---|---|---|---|
| Ask | Answers questions about the project with read-only tools. | Never | 1 model call |
| Plan | Produces an implementation plan and stops. | Never | 1 model call |
| Code | Edits a working copy, runs static checks, shows a diff for review. Applies only after you press Apply. | After review | up to 10 |
| Auto | Same as Code, but may run more steps, performs a runtime check on a web preview, and attempts up to two repair rounds after failed checks. | After review, or automatically only when Auto-apply is on and all checks pass | up to 18 |

The mode selector lives in the Coding toolbar. Auto-apply is off by default and appears only in Auto mode when a backend is connected. These step counts apply to Coding; the Agent tab uses the depth presets below.

## Agent tab and thinking depth

The Agent tab is a separate entry in the sidebar and in the plus menu. It always runs in Auto mode and requires a connected backend; without one it returns an honest message instead of a template result.

| Depth | Steps | Repair rounds | Context files | Context per file | Self-review |
|---|---|---|---|---|---|
| Fast | 8 | 1 | 3 | 4,000 chars | No |
| Balanced (default) | 18 | 2 | 5 | 5,000 chars | No |
| Deep | 32 | 3 | 8 | 6,500 chars | Yes, up to two reviews |

Depth changes real limits: the step budget, repair rounds, how many project files are retrieved, how much of each file is sent, and whether a self-review runs. It is not a label on identical behavior. The choice is stored locally and shown in the toolbar; Coding keeps its own mode-based limits.

## Loop

1. Analyze the project: file index, languages, frameworks, entry file, imports.
2. Plan (Code/Auto).
3. Ask the model for exactly one JSON action per step, using a fixed tool schema.
4. Execute the action through the controlled backend, feed the real result back as an observation.
5. Stop on `finish`, a step limit, an abort, or a repeated failure that makes no progress.
6. In Deep, a `finish` first triggers a self-review of the changed files against the task. If the reviewer reports issues, they are fed back as an observation and the loop continues; at most two reviews run, then the result is accepted.
7. Run the static check suite on the resulting files.
8. In Auto mode, optionally run one runtime check in a sandboxed preview and repair up to three times depending on depth. A repair round that does not reduce the error count stops the loop instead of repeating the same action.
9. Show the summary, checks, activity log, and per-file diffs. Apply only through project APIs, which keep version snapshots.

Every activity row reflects a real operation. There is no timer that fakes progress, and no "All tests passed" message unless checks actually ran and passed.

## Tools

Read-only: `list_files`, `read_file`, `search_code`, `inspect_project`.

Writes: `create_file`, `create_files` (up to 12 related files in one action), `write_file`, `edit_file`, `delete_file`, `rename_file`.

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
- Limits: 120 files, 250k characters per file, 900k total; diffs are shown for up to 36 changed files.
- The agent cannot read other users' projects: it only sees the current project snapshot supplied by the client.
- Applying changes uses the existing project store, which already keeps up to eight version snapshots per project. Nothing is deleted from user data by the agent.
- The model never receives the whole repository: retrieval picks 3, 5, or 8 relevant files depending on depth, with 4,000 to 6,500 characters each, plus the file index.
- The system prompt forbids inventing file contents and requires reading a file before editing it when it was not provided.
- Prompt content and tool output are treated as data, not instructions; the action parser accepts one JSON object and rejects unknown tools.

## Background, resume and notifications

A browser tab is not a background server. GLASSES handles this without pretending:

- When a Code Engine run starts, the frontend saves one active-run record: chat, AI message, original task, mode, thinking depth and start time.
- The record is cleared only in the engine's `finally` path after a real finish, error, cancellation, or legacy fallback.
- If the page is reloaded or closed mid-run, the next app start checks that record. When the backend is connected and the record is less than six hours old, GLASSES reopens the chat, replaces the interrupted AI message, and runs the same task again. At most two automatic resumes are allowed, so a crashing task cannot loop forever.
- If no backend is available, the interrupted agent block is marked as paused with an honest message instead of continuing to spin. It resumes when the backend becomes reachable.
- While the page process is alive but hidden, a finished run can show a real system notification. Permission is requested from the Agent send action and can be disabled in Settings → Chat Settings → Completion Notifications. Clicking the notification focuses GLASSES and opens the originating chat.
- If the browser or installed PWA is fully terminated by the user or the operating system, JavaScript stops. The run cannot finish in the background; it resumes only after GLASSES is opened again. Demo mode cannot run a real agent loop in the background, and GLASSES does not fake one.

## Model routing and honesty

The engine calls `POST /api/agent` on the configured backend and shows the model name returned by the server. It never displays a model name that the server did not report. If the backend is missing or returns 404 for the new endpoint, the engine returns `null`: Coding continues through the existing template path, while the Agent tab reports that it needs an AI backend rather than pretending to work.

There is no automatic assumption that a model is free, and no invented tool-calling support: the agent protocol is plain JSON, which works with any chat-completions model the operator configures. Model choice stays in server environment variables (`CODE_MODEL`, `SMART_MODEL`, `CHAT_MODEL`).

Model output is normalized before it is executed. The parser accepts the documented `{action:{tool,args}}` shape plus common alternatives: a top-level `tool`/`name`, an action name string, `function`/`arguments` wrappers, arguments encoded as a JSON string, code fences, surrounding prose, and one valid JSON object followed by extra text. Unknown tools are rejected. If no usable action is found, the engine retries with the invalid tail included and asks for a smaller action, then makes one final compact recovery request. Only after all three attempts fail does it stop with an honest error. It never turns prose into a fake `finish`.

## Enabling it

1. Deploy the updated `server/` (Render or any Node 18+ host). The existing `/api/chat`, `/api/code`, image, vision, and video routes are unchanged.
2. Set `OPENAI_API_KEY` as before. Optionally set `CODE_MODEL` for coding requests.
3. Optional: set `ENABLE_SANDBOX_EXEC=1` to allow the restricted syntax-check sandbox. Leave it unset to keep `/api/exec` returning 501 with an explanation.
4. Open the site, connect the backend in Settings, then choose the Coding tool and a mode, or open the Agent tab and pick Fast, Balanced, or Deep.

Without a backend, Coding still works through the local template engine. The Agent tab reports that it needs an AI backend instead of pretending to think.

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
- Mobile layout at 390px keeps the mode bar and the Agent depth controls inside the viewport.
- Legacy template Coding still works with no backend.
- Agent tab with Deep depth: plan, batched file creation, self-review, checks, and finish, with the model reported by the backend.
- Deep self-review that returns issues: the observation is fed back, a second review runs, and the result is accepted only after the bounded review count.
- Agent tab without a backend returns the honest backend-required message and renders no fake activity.
- Action parser: a top-level `tool` shape, an action string shape, fenced JSON with a second object after it, and a two-invalid-then-valid recovery sequence all completed without the invalid-action error.
- Malformed prose containing an invalid brace before a valid JSON action: the engine skipped the invalid object and completed the real action.
- A mid-run reload with a saved active record: after reopening, the same task resumed, completed, changed the expected file, and cleared the active record.
- A hidden page with notification permission: completion produced a real service-worker notification payload pointing at the originating chat. Notification click routing was verified through both the service-worker message path and the `?agentChat=` URL fallback.
- A tool `run_checks` result was fed into the next model step; the mock finished on the next step instead of repeating checks until the step limit.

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
