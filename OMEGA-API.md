# Omega API cheat sheet (verified against @future-agi/omega-core 1.5.0 + cookbook 39)

Do NOT explore the API by trial and error. Use exactly this shape.

```js
import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
  agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep,
  ChatCompletionsCompatibleProvider, EchoModelProvider
} from "@future-agi/omega-core";

// Tool definition
const myTool = tool({
  name: "collect_evidence",
  description: "...",
  inputSchema: { targetDir: "string" },
  execute: ({ targetDir }) => ({ /* JSON-serializable result */ })
});

// Provider: agent spec `model` must equal provider `id`.
// Live free model via local OpenAI-compatible proxy:
const provider = new ChatCompletionsCompatibleProvider({
  id: "night-model",
  baseUrl: process.env.OMEGA_BASE_URL ?? "http://127.0.0.1:18787/v1",
  apiKey: process.env.OMEGA_API_KEY ?? "dummy",
  model: process.env.OMEGA_MODEL ?? "nvidia/nemotron-3-ultra-550b-a55b:free"
});
// Offline/keyless for tests and drill: new EchoModelProvider() — check its
// constructor in dist/models.d.ts; if it only echoes, implement a tiny
// scripted provider object { id, generate(request) } returning
// { content: "..." } shaped like ModelResponse in dist/models.d.ts.

// Agent spec is a plain object:
const scoutSpec = {
  id: "scout", name: "Scout",
  instructions: "...",
  model: provider.id,
  tools: []
};

// Workflow: steps in order, templates pull {{input.x}} and
// {{nodes.<stepId>.content.<field>}}
const workflow = defineWorkflow({
  id: "night-shift-pass",
  name: "Night shift pass",
  steps: [
    inputStep(),
    toolStep("evidence", "collect_evidence", { arguments: { targetDir: "{{input.targetDir}}" } }),
    agentStep("scout", scoutSpec, { input: "Evidence: {{nodes.evidence.content}}" }),
    agentStep("reviewer", reviewerSpec, { input: "Scout said: {{nodes.scout.content}}" }),
    outputStep("final", { inputFrom: "nodes.reviewer.content" })
  ]
}).workflow;

// Runner with checkpoint saver: onEvent is awaited, write temp + rename.
const tools = new ToolRegistry();
tools.register(myTool);
const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(provider) });
const runner = new AgentWorkflowRunner({
  runtime,
  agents: [scoutSpec, reviewerSpec],   // REQUIRED: every agentStep agent must be listed
  onEvent: (event) => {
    if (event.kind !== "workflow.checkpointed") return;
    // event.workflowRunId, event.checkpoint { phase, superstep,
    // completedNodeIds, nextNodeIds, state.input }
    saveCheckpointAtomically(event);
  }
});

const result = await runner.run(workflow, { input: { targetDir } });
// result.status, result.output, result.steps[] { nodeId, superstep, attempts }

// Resume in a new process from saved checkpoint; completed nodes do not rerun:
const { checkpoint } = JSON.parse(readFileSync(checkpointFile, "utf8"));
const resumed = await runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint });
```

Notes:
- Tool step retry: toolStep(id, name, { arguments, retry: { maxAttempts: 3, backoffMs: 20 } }).
- If a template value is an object, it may stringify; safer to have tools
  return a `summary` string field and template that.
- Verify any uncertain shape by reading the specific .d.ts file once
  (dist/workflow.d.ts, dist/models.d.ts, dist/runtime.d.ts), then write code.
