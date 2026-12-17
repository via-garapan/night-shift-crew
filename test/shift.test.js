import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { collectEvidence } from "../src/evidence.mjs";
import { dispatchTirionFix } from "../src/tirion-fix.mjs";
import { runShift, resumeShift } from "../src/workflow.mjs";
import { generateMorningReport } from "../src/report.mjs";
import {
  AgentWorkflowRunner, FileOmegaDurableTaskJournalStore, OmegaRuntime, ProviderRegistry, ToolRegistry,
  EchoModelProvider, tool, defineWorkflow, inputStep, toolStep, agentStep, outputStep
} from "@future-agi/omega-core";

test("Evidence collection detects docs drift and static issues", async () => {
  const evidence = await collectEvidence("sample-target");
  assert.ok(evidence.findings.length > 0);
  const hasScriptDrift = evidence.findings.some(f => f.id.includes("script-"));
  assert.strictEqual(hasScriptDrift, true);
});

test("Tirion fix applies patch and verifies tests without modifying original target directly", async () => {
  const evidence = await collectEvidence("sample-target");
  const safeFinding = evidence.findings.find(f => f.safe);
  assert.ok(safeFinding);

  const originalContent = fs.readFileSync("sample-target/README.md", "utf8");

  const fixResult = dispatchTirionFix({ targetDir: "sample-target", finding: safeFinding });
  assert.strictEqual(fixResult.success, true);
  assert.ok(fixResult.patch.length > 0);

  const currentContent = fs.readFileSync("sample-target/README.md", "utf8");
  assert.strictEqual(originalContent, currentContent);
});

test("Workflow run and checkpoint resume works under offline provider", async () => {
  process.env.OMEGA_OFFLINE = "1";
  const provider = new EchoModelProvider();
  const tools = new ToolRegistry();
  tools.register(tool({
    name: "collect_evidence",
    inputSchema: { targetDir: "string" },
    execute: async () => ({ summary: "sample-target evidence summary" })
  }));

  const runtime = new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(provider)
  });

  const scoutSpec = { id: "scout", name: "S", instructions: "scout", model: provider.id, tools: [] };
  const reviewerSpec = { id: "reviewer", name: "R", instructions: "reviewer", model: provider.id, tools: [] };

  fs.mkdirSync("runs", { recursive: true });
  const runner = new AgentWorkflowRunner({
    runtime,
    journal: {
      store: new FileOmegaDurableTaskJournalStore(path.join("runs", "test-tool-journal.json")),
      runId: "test-run"
    },
    agents: [scoutSpec, reviewerSpec]
  });

  const workflow = defineWorkflow({
    id: "night-shift-pass",
    name: "Night shift pass",
    steps: [
      inputStep(),
      toolStep("evidence", "collect_evidence", { arguments: { targetDir: "sample-target" } }),
      agentStep("scout", scoutSpec, { input: "Evidence: {{nodes.evidence.content.summary}}" }),
      agentStep("agentStep", reviewerSpec, { input: "Scout said: {{nodes.scout.content}}" }),
      outputStep("final", { inputFrom: "nodes.agentStep.content" })
    ]
  }).workflow;

  const res = await runner.run(workflow, { input: { targetDir: "sample-target" } });
  assert.strictEqual(res.status, "succeeded");

  const ckpt = res.checkpoints[1];
  const resumed = await runner.resume(workflow, { input: { targetDir: "sample-target" } }, { checkpoint: ckpt });
  assert.strictEqual(resumed.status, "succeeded");

  delete process.env.OMEGA_OFFLINE;
});

test("Morning report generation creates markdown report", async () => {
  const evidence = await collectEvidence("sample-target");
  generateMorningReport({
    runId: "test-run",
    targetDir: "sample-target",
    evidence,
    fixResult: { success: true, patch: "", testOutput: "ok" },
    reviewerOutput: "reviewed"
  });
  const reportPath = path.join("runs", "morning-report.md");
  assert.ok(fs.existsSync(reportPath));
  const content = fs.readFileSync(reportPath, "utf8");
  assert.ok(content.includes("Night Shift Morning Report"));
});
