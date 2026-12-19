# Coding agent benchmark

`cases.json` contains ten real tasks with verifiable outcomes, covering bug fixing, features, refactoring, multi-file work, tests, debugging, UI, API use, algorithms, and regression safety.

These cases are not scored automatically yet. Run them manually against a deployed backend with a real model, one case per fresh project, then record the results below.

## How to run a case

1. Open the Coding tool in a new chat.
2. Paste the case `files` into a project (or use the prompt's file names with empty starting files where a case builds from scratch).
3. Select Auto mode. Leave Auto-apply off so you can inspect diffs.
4. Send the case `prompt`.
5. Record whether the run reached `finish`, which checks ran, and the result of the case's `verify` step. For runtime or visual checks, use Preview.

## Metrics per case

| Field | How to read it |
|---|---|
| Completed | The run reached `finish` rather than the step limit or an error |
| Checks | Passed / total from the agent's checks panel |
| Works | The `verify` step actually succeeded |
| Regressions | Files changed that the case did not expect |
| Tool success | Failed tool calls divided by total tool calls, from the activity log |
| Time | Wall-clock from send to finish |
| Tokens | `usage` from the server response, if the provider reports it |

## Results

No real-model run has been recorded yet. The panel stays empty until a backend with a key is deployed and the cases are executed; do not fill it with estimates.

| Case | Model | Completed | Checks | Works | Regressions | Time |
|---|---|---|---|---|---|---|
| bug-fix-counter | — | — | — | — | — | — |
| feature-search-filter | — | — | — | — | — | — |
| refactor-duplicate | — | — | — | — | — | — |
| multi-file-theme | — | — | — | — | — | — |
| tests-fizzbuzz | — | — | — | — | — | — |
| debug-runtime | — | — | — | — | — | — |
| ui-responsive-card | — | — | — | — | — | — |
| api-fetch-json | — | — | — | — | — | — |
| algorithm-sort | — | — | — | — | — | — |
| regression-no-touch | — | — | — | — | — | — |

## What the mocked browser tests did show

A mocked `/api/agent` was used to verify the mechanics, not model quality: the multi-step loop, diffs, Apply, Ask and Plan modes, a successful repair after a syntax error, a stalled repair that stops, blocked path traversal, auto-apply, reduced motion, mobile layout, and the legacy fallback with no backend. Details are in `docs/CODE_ENGINE.md`.
