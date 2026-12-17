# Night Shift Crew

Tech-debt night crew: while the team sleeps, two Omega agents watch a target repo's SonarQube Cloud quality gate + open issues and its docs drift (README commands vs package.json scripts, broken relative links), pick the safe findings, hand code fixes to Tirion headless (`tirion --prompt`), verify with tests, and leave an honest morning report. Nothing is merged automatically; patches are proposed as files for a human to approve.

## Architecture (Node.js ESM, Node >= 22.18)
- **Packages**: `@future-agi/omega-core`, `@future-agi/omega-memory`, `@future-agi/omega-sdk`.
- **Two Omega agents in an AgentWorkflowRunner workflow**, checkpointed after every superstep to disk (`runs/<runId>-checkpoint.json`), resumable after SIGKILL without repeating completed steps:
  1. **Scout agent**: Receives deterministic evidence (SonarQube gate status + open issues via SonarQube Cloud REST API when `SONAR_TOKEN`/`SONAR_PROJECT` set, otherwise local offline evidence mode) and writes a prioritized findings list, marking each finding safe/unsafe to auto-fix.
  2. **Reviewer agent**: Receives Scout findings + original evidence, rejects anything unsafe or unsupported by evidence, and writes the morning report section.
- **Deterministic tool steps**: Evidence collection, Tirion fix dispatch for ONE safe finding per pass (spawns scratch copy of target, applies fix, verifies with `npm test`, generates git diff patch).
- **Model Provider**: OpenAI-compatible `ChatCompletionsCompatibleProvider` pointed at `OMEGA_BASE_URL` (default `https://generativelanguage.googleapis.com/v1beta/openai`) with model `OMEGA_MODEL` (default `gemini-3.5-flash-lite`), free tier (no billing), using `OMEGA_API_KEY` or `GEMINI_API_KEY`; also supports scripted offline provider (`OMEGA_OFFLINE=1` / `EchoModelProvider`) for tests and pull-the-plug drill.

## Architecture Diagram (Mermaid)

```mermaid
graph TD
    A[Start Pass / Resume] --> B[Collect Evidence Tool]
    B --> C[Scout Agent]
    C --> D[Reviewer Agent]
    D --> E[Workflow Checkpoint & Output]
    E --> F[Tirion Fix Dispatcher on Scratch Copy]
    F --> G[Test Verification npm test]
    G --> H[Morning Report Markdown & JSONL Log]
```

## Setup & Installation

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and configure environment variables as needed.

## Environment Variables

- `OMEGA_BASE_URL`: OpenAI-compatible API base URL (default: `https://generativelanguage.googleapis.com/v1beta/openai`)
- `OMEGA_API_KEY`, `GEMINI_API_KEY`: API key (free tier, no billing)
- `OMEGA_MODEL`: Model name (default: `gemini-3.5-flash-lite`)
- `OMEGA_OFFLINE`: Set to `1` to use the offline `EchoModelProvider` for keyless testing and drills.
- `SONAR_TOKEN`, `SONAR_PROJECT`: SonarQube Cloud credentials (optional; falls back to local static analysis & docs drift).
- `PAUSE_FOR_DRILL=1`: Pauses 30s after Scout checkpoint for pull-the-plug drill demo.
- `SHIFT_INTERVAL_MINUTES`: Interval between overnight passes (default: 15)
- `SHIFT_HOURS`: Total duration for overnight mode (default: 6.5)

## How to Run

- **Run one pass**:
  ```bash
  node src/shift.mjs start <runId> [targetDir]
  ```
- **Resume from checkpoint**:
  ```bash
  node src/shift.mjs resume <runId> [targetDir]
  ```
- **Overnight mode**:
  ```bash
  node src/shift.mjs overnight [targetDir]
  ```

## Tests

Run the test suite with Node.js test runner:
```bash
npm test
```

## Tools Disclosure & Safety Model
- **Main Tool**: Built with Tirion as main coding agent.
- **Runtime**: Powered by Omega (`@future-agi/omega-core`).
- **Model Providers**: OpenAI-compatible & Echo model providers.
- **Other AI assistance**: specification, review and small polish edits by another AI assistant; Tirion wrote the project code as the main tool.
- **Safety Model**: No code is merged automatically. All fixes are proposed as patch files (`runs/<runId>-morning-report.md`) for human review and approval.

## License
MIT

## SonarQube Cloud

1. Sign up at sonarcloud.io with the GitHub account that owns this repo (free for public projects).
2. Import this repository and let automatic analysis run on `main`.
3. Check the quality gate passes on `main`; do not weaken the gate.
4. Optionally set `SONAR_TOKEN` and `SONAR_PROJECT` so the Scout reads the live gate status and open issues each pass.

## Pull-the-plug drill

```bash
PAUSE_FOR_DRILL=1 node src/shift.mjs start drill-1 sample-target
# during the 30s pause, kill the process (Ctrl+C or kill -9)
node src/shift.mjs resume drill-1 sample-target
cat runs/drill-1.jsonl
```

The resumed process continues from the last checkpoint; completed steps are not repeated.
