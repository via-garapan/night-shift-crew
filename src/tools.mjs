import { tool } from "@future-agi/omega-core";
import { collectEvidence } from "./evidence.mjs";

export const collectEvidenceTool = tool({
  name: "collect_evidence",
  description: "Collect deterministic evidence (SonarQube gate status / local static analysis & docs drift) from target directory.",
  inputSchema: { targetDir: "string" },
  execute: async ({ targetDir }) => {
    const res = await collectEvidence(targetDir);
    return res;
  }
});
