# Night Shift Crew — build spec

Hackathon: WeMakeDevs Night Shift (Sonar × Future AGI). Build with Tirion, run on Omega.

## Chore
Tech-debt night crew: while the team sleeps, two Omega agents watch a target
repo's SonarQube Cloud quality gate + open issues and its docs drift
(README commands vs package.json scripts, broken relative links), pick the
safe findings, hand code fixes to Tirion headless (`tirion --prompt`), verify
with tests, and leave an honest morning report. Nothing is merged
automatically; patches are proposed as files for a human to approve.

## Architecture (Node.js ESM, Node >= 22.18)
- Packages: @future-agi/omega-core, @future-agi/omega-sdk, @future-agi/omega-memory (already installed).
- Two Omega agents in one AgentWorkflowRunner workflow, checkpointed after
  every superstep to disk (temp file + rename), resumable after SIGKILL
  without repeating completed steps:
  1. Scout agent: receives deterministic evidence (SonarQube gate status +
     open issues via SonarQube Cloud REST API when SONAR_TOKEN/SONAR_PROJECT
     set, otherwise a local "offline evidence" mode that runs the same checks
     locally: docs drift + a small built-in static scan) and writes a
     prioritized findings list, marking each finding safe/unsafe to auto-fix.
  2. Reviewer agent: receives Scout findings + original evidence, rejects
     anything unsafe or unsupported by evidence, and writes the morning
     report section (what was found, what was fixed, what needs a human).
- Deterministic tool steps (not model) do: evidence collection, Tirion fix
  dispatch for ONE safe finding per pass (spawn `tirion --build-provider-profile
  google --build-base-model gemini-3.5-flash-lite --prompt ...` in a scratch
  copy of the target, capture diff as a patch file, never touch the original),
  test verification of the patched copy, report writing.
- Model provider: OpenAI-compatible ChatCompletionsCompatibleProvider pointed
  at env OMEGA_BASE_URL (default http://127.0.0.1:18787/v1) with model env
  OMEGA_MODEL (default a :free model) and dummy key; ALSO support a scripted
  offline provider (OMEGA_OFFLINE=1) so tests and the pull-the-plug drill run
  with no network and no key. Check the installed @future-agi/omega-core
  1.5.0 type definitions in node_modules for exact constructor shapes —
  do not guess.
- CLI `src/shift.mjs`:
  - `node src/shift.mjs start <runId> [targetDir]` — run one pass
  - `node src/shift.mjs resume <runId> [targetDir]` — resume from checkpoint
  - `node src/shift.mjs overnight [targetDir]` — loop passes every
    SHIFT_INTERVAL_MINUTES (default 15) until SHIFT_HOURS (default 6.5),
    appending timestamped JSONL to runs/shift-log.jsonl, each pass its own
    run id, failures logged not fatal.
  - PAUSE_FOR_DRILL=1 pauses 30s after the Scout step checkpoint so a human
    can kill the process mid-job for the pull-the-plug demo.
- Every step appends a timestamped JSON line to runs/<runId>.jsonl.
  Morning report: runs/<runId>-morning-report.md + runs/morning-report.md
  (latest), honest about failures.
- Sample target repo in `sample-target/` with deliberate, safe-to-fix issues:
  README mentions `npm run demo` but package.json only has `demo:local`;
  a broken relative link; a JS file with an unused variable and a
  `==` instead of `===`. Its tests pass before and after fixes.
- Tests with node:test (`npm test`): docs-drift detection, checkpoint
  save/resume without repeating completed steps (offline provider),
  morning report generation, patch proposal does not modify original target.
- README.md: what it does, architecture diagram (mermaid), setup, env vars,
  how to run one pass / overnight / pull-the-plug drill, SonarQube Cloud
  connection steps, tools disclosure (built with Tirion as main tool;
  Omega runtime; model providers), safety model (no auto-merge).
- .env.example, .gitignore (node_modules, .env, runs/*.jsonl checkpoints
  except keep runs/.gitkeep; morning report committed), LICENSE MIT,
  sonar-project.properties for SonarQube Cloud.
- Code quality: clean, small modules in src/ (evidence.mjs, agents.mjs,
  workflow.mjs, tirion-fix.mjs, report.mjs, shift.mjs), no secrets, no
  console.log spam (structured log lines), handle errors explicitly.
  SonarQube quality gate on main must pass: avoid bugs, vulnerabilities,
  code smells, duplicated blocks; keep cognitive complexity low.

## Constraints
- Never install anything from the @omega scope; only @future-agi/*.
- No paid APIs; free/local models only.
- Do not commit secrets. Env only.
