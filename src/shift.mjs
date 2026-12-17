#!/usr/bin/env node
import { runShift, resumeShift } from "./workflow.mjs";

const args = process.argv.slice(2);
const command = args[0];
const runId = args[1] || `run-${Date.now()}`;
const targetDir = (command === "overnight" ? args[1] : args[2]) || "sample-target";

async function main() {
  if (command === "start") {
    await runShift(runId, targetDir);
  } else if (command === "resume") {
    await resumeShift(runId, targetDir);
  } else if (command === "overnight") {
    const intervalMinutes = Number(process.env.SHIFT_INTERVAL_MINUTES || 15);
    const shiftHours = Number(process.env.SHIFT_HOURS || 6.5);
    const endTime = Date.now() + shiftHours * 3600 * 1000;

    console.log(`Starting overnight mode: every ${intervalMinutes}m for ${shiftHours}h (target: ${targetDir})`);
    
    let passCount = 0;
    while (Date.now() < endTime) {
      passCount++;
      const currentRunId = `overnight-${Date.now()}`;
      try {
        console.log(`\n--- Overnight Pass #${passCount} (${currentRunId}) ---`);
        await runShift(currentRunId, targetDir);
      } catch (e) {
        console.error(`Pass #${passCount} failed (logged, non-fatal):`, e.message);
      }

      if (Date.now() >= endTime) break;
      console.log(`Waiting ${intervalMinutes} minutes for next pass...`);
      await new Promise(res => setTimeout(res, intervalMinutes * 60 * 1000));
    }
    console.log("Overnight shift completed successfully.");
  } else {
    console.log(`Usage:
  node src/shift.mjs start <runId> [targetDir]
  node src/shift.mjs resume <runId> [targetDir]
  node src/shift.mjs overnight [targetDir]
`);
  }
}

main().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
