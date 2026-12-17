import fs from "node:fs";
import path from "node:path";
import {
  AgentWorkflowRunner, FileOmegaDurableTaskJournalStore, OmegaRuntime,
  ProviderRegistry, ToolRegistry,
  agentStep, defineWorkflow, inputStep, outputStep, toolStep
} from "@future-agi/omega-core";
import { collectEvidenceTool } from "./tools.mjs";
import { getModelProvider, scoutSpec, reviewerSpec } from "./agents.mjs";
import { dispatchTirionFix } from "./tirion-fix.mjs";
import { generateMorningReport } from "./report.mjs";

function ensureRunsDir() {
  const runsDir = "runs";
  fs.mkdirSync(runsDir, { recursive: true });
  const gitkeep = path.join(runsDir, ".gitkeep");
  if (!fs.existsSync(gitkeep)) {
    fs.writeFileSync(gitkeep, "", "utf8");
  }
}

// Durable tool journal: a succeeded tool call is replayed on resume instead
// of re-run (kills OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT). One file per runId,
// kept next to the checkpoint so a resume shares the same journal.
function toolJournal(runId) {
  ensureRunsDir();
  return {
    store: new FileOmegaDurableTaskJournalStore(path.join("runs", `${runId}-tool-journal.json`)),
    runId
  };
}

function appendJsonl(runId, record) {
  ensureRunsDir();
  const logPath = path.join("runs", `${runId}.jsonl`);
  fs.appendFileSync(logPath, JSON.stringify({ timestamp: new Date().toISOString(), ...record }) + "\n", "utf8");
  const shiftLogPath = path.join("runs", "shift-log.jsonl");
  fs.appendFileSync(shiftLogPath, JSON.stringify({ timestamp: new Date().toISOString(), runId, ...record }) + "\n", "utf8");
}

function saveCheckpointAtomically(event) {
  ensureRunsDir();
  const runId = event.workflowRunId || "default-run";
  const ckptPath = path.join("runs", `${runId}-checkpoint.json`);
  const tmpPath = `${ckptPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(event, null, 2), "utf8");
  fs.renameSync(tmpPath, ckptPath);
}

export async function runShift(runId, targetDir = "sample-target") {
  ensureRunsDir();
  console.log(`Starting night shift pass [runId: ${runId}, target: ${targetDir}]`);
  appendJsonl(runId, { event: "shift.start", targetDir });

  let latestCheckpoint = null;
  let drillPaused = false;
  const provider = getModelProvider();
  const tools = new ToolRegistry();
  tools.register(collectEvidenceTool);

  const runtime = new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(provider)
  });

  const runner = new AgentWorkflowRunner({
    runtime,
    journal: toolJournal(runId),
    agents: [scoutSpec, reviewerSpec],
    onEvent: async (event) => {
      if (event.kind === "workflow.checkpointed" && event.checkpoint) {
        latestCheckpoint = event.checkpoint;
        saveCheckpointAtomically(event);
        const ckptPath = path.join("runs", `${runId}-checkpoint.json`);
        fs.writeFileSync(`${ckptPath}.tmp`, JSON.stringify({ checkpoint: event.checkpoint }, null, 2), "utf8");
        fs.renameSync(`${ckptPath}.tmp`, ckptPath);
        appendJsonl(runId, { event: "workflow.checkpointed", superstep: event.checkpoint?.superstep, completed: event.checkpoint?.completedNodeIds, next: event.checkpoint?.nextNodeIds });
        if (process.env.PAUSE_FOR_DRILL === "1" && !drillPaused && (event.checkpoint?.completedNodeIds ?? []).includes("scout")) {
          drillPaused = true;
          console.log("PAUSE_FOR_DRILL=1: Scout checkpoint saved, pausing 30s mid-job. Kill the process now, then resume.");
          appendJsonl(runId, { event: "drill.pause", after: "scout" });
          await new Promise((res) => setTimeout(res, 30000));
        }
      }
    }
  });

  const workflow = defineWorkflow({
    id: "night-shift-pass",
    name: "Night shift pass",
    steps: [
      inputStep(),
      toolStep("evidence", "collect_evidence", { arguments: { targetDir: "{{input.targetDir}}" } }),
      agentStep("scout", scoutSpec, { input: "Evidence: {{nodes.evidence.content.summary}}" }),
      agentStep("reviewer", reviewerSpec, { input: "Scout said: {{nodes.scout.content}}" }),
      outputStep("final", { inputFrom: "nodes.reviewer.content" })
    ]
  }).workflow;

  let result;
  try {
    result = await runner.run(workflow, { input: { targetDir } });
    if (result.checkpoints && result.checkpoints.length > 0) {
      latestCheckpoint = result.checkpoints[result.checkpoints.length - 1];
    }
  } catch (e) {
    console.error("Workflow run error:", e);
    appendJsonl(runId, { event: "workflow.error", error: e.message });
    throw e;
  }

  // Store latest checkpoint explicitly
  if (latestCheckpoint) {
    ensureRunsDir();
    const ckptPath = path.join("runs", `${runId}-checkpoint.json`);
    fs.writeFileSync(ckptPath, JSON.stringify({ checkpoint: latestCheckpoint }, null, 2), "utf8");
  }

  appendJsonl(runId, { event: "workflow.completed", status: result.status });

  const evidenceRes = await collectEvidenceTool.execute({ targetDir });
  let fixResult = { success: false, patch: "", testOutput: "No safe findings to fix", message: "No findings" };
  const safeFinding = evidenceRes.findings.find(f => f.safe);
  if (safeFinding) {
    console.log(`Dispatching Tirion fix for safe finding: ${safeFinding.id}`);
    fixResult = dispatchTirionFix({ targetDir, finding: safeFinding });
    appendJsonl(runId, { event: "tirion.fix", findingId: safeFinding.id, success: fixResult.success });
  }

  const reviewerOutput = typeof result.output === "string" 
    ? result.output 
    : (result.output?.content || result.output?.text || JSON.stringify(result.output, null, 2));
  const reportPath = generateMorningReport({
    runId,
    targetDir,
    evidence: evidenceRes,
    fixResult,
    reviewerOutput
  });

  console.log(`Night shift pass completed. Morning report written to ${reportPath}`);
  appendJsonl(runId, { event: "shift.completed", reportPath });
  return { result, fixResult, reportPath };
}

export async function resumeShift(runId, targetDir = "sample-target") {
  ensureRunsDir();
  const ckptPath = path.join("runs", `${runId}-checkpoint.json`);
  if (!fs.existsSync(ckptPath)) {
    throw new Error(`No checkpoint found at ${ckptPath} for runId ${runId}`);
  }

  console.log(`Resuming night shift pass [runId: ${runId}] from checkpoint`);
  appendJsonl(runId, { event: "shift.resume", targetDir });

  const raw = JSON.parse(fs.readFileSync(ckptPath, "utf8"));
  const checkpoint = raw.checkpoint || raw;

  const provider = getModelProvider();
  const tools = new ToolRegistry();
  tools.register(collectEvidenceTool);

  const runtime = new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(provider)
  });

  const runner = new AgentWorkflowRunner({
    runtime,
    journal: toolJournal(runId),
    agents: [scoutSpec, reviewerSpec],
    onEvent: (event) => {
      if (event.kind === "workflow.checkpointed") {
        saveCheckpointAtomically(event);
      }
    }
  });

  const workflow = defineWorkflow({
    id: "night-shift-pass",
    name: "Night shift pass",
    steps: [
      inputStep(),
      toolStep("evidence", "collect_evidence", { arguments: { targetDir: "{{input.targetDir}}" } }),
      agentStep("scout", scoutSpec, { input: "Evidence: {{nodes.evidence.content.summary}}" }),
      agentStep("reviewer", reviewerSpec, { input: "Scout said: {{nodes.scout.content}}" }),
      outputStep("final", { inputFrom: "nodes.reviewer.content" })
    ]
  }).workflow;

  const result = await runner.resume(workflow, { input: checkpoint.state?.input || { targetDir } }, { checkpoint });
  appendJsonl(runId, { event: "workflow.resumed.completed", status: result.status });

  const evidenceRes = await collectEvidenceTool.execute({ targetDir });
  let fixResult = { success: false, patch: "", testOutput: "No safe findings", message: "No findings" };
  const safeFinding = evidenceRes.findings.find(f => f.safe);
  if (safeFinding) {
    fixResult = dispatchTirionFix({ targetDir, finding: safeFinding });
  }

  const reportPath = generateMorningReport({
    runId,
    targetDir,
    evidence: evidenceRes,
    fixResult,
    reviewerOutput: result.output
  });

  console.log(`Resumed pass completed. Report: ${reportPath}`);
  return { result, fixResult, reportPath };
}
