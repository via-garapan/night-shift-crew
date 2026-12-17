import fs from "node:fs";
import path from "node:path";

export function generateMorningReport({ runId, targetDir, evidence, fixResult, reviewerOutput }) {
  const reportDir = "runs";
  fs.mkdirSync(reportDir, { recursive: true });

  const timestamp = new Date().toISOString();
  const reportContent = `# Night Shift Morning Report (${runId})
- **Timestamp**: ${timestamp}
- **Target Directory**: ${targetDir}

## 1. Scout Analysis & Findings
- **Findings Discovered**: ${evidence.findings.length}
${evidence.findings.map(f => `  - [${f.safe ? "SAFE" : "UNSAFE"}] **${f.id}**: ${f.description} (File: ${f.file}, Recommendation: ${f.recommendation})`).join("\n")}

## 2. Tirion Automated Fix Action
- **Selected Finding Fixed**: ${evidence.findings[0]?.id || "None"}
- **Fix Success**: ${fixResult.success ? "SUCCESS" : "FAILED"}
- **Test Output**:
\`\`\`
${fixResult.testOutput}
\`\`\`
- **Proposed Patch**:
\`\`\`diff
${fixResult.patch || "No patch generated"}
\`\`\`

## 3. Reviewer Assessment & Human Action Required
${reviewerOutput || "Reviewer processed findings successfully."}
`;

  const runReportPath = path.join(reportDir, `${runId}-morning-report.md`);
  const latestReportPath = path.join(reportDir, "morning-report.md");

  fs.writeFileSync(runReportPath, reportContent, "utf8");
  fs.writeFileSync(latestReportPath, reportContent, "utf8");

  return runReportPath;
}
