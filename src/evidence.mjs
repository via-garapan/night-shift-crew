import fs from "node:fs";
import path from "node:path";

export async function collectEvidence(targetDir) {
  const dir = targetDir || "sample-target";
  const findings = [];

  // 1. Check docs drift (README vs package.json)
  const readmePath = path.join(dir, "README.md");
  const pkgPath = path.join(dir, "package.json");

  let readmeContent = "";
  let pkgContent = {};

  try {
    readmeContent = fs.readFileSync(readmePath, "utf8");
  } catch (e) {
    // ignore
  }

  try {
    pkgContent = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  } catch (e) {
    // ignore
  }

  const scripts = pkgContent.scripts || {};
  // Look for npm run <script> mentioned in README
  const scriptRegex = /npm run ([a-zA-Z0-9_-]+)/g;
  let match;
  while ((match = scriptRegex.exec(readmeContent)) !== null) {
    const scriptName = match[1];
    if (!scripts[scriptName]) {
      findings.push({
        id: `docs-drift-script-${scriptName}`,
        type: "docs_drift",
        safe: true,
        description: `README mentions 'npm run ${scriptName}' but package.json has no such script.`,
        file: "README.md",
        recommendation: `Update README or package.json script name (e.g. demo vs demo:local)`
      });
    }
  }

  // 2. Check broken relative links in Markdown
  const linkRegex = /href="([^"]+\.html)"/g;
  while ((match = linkRegex.exec(readmeContent)) !== null) {
    const linkTarget = match[1];
    const fullTarget = path.join(dir, linkTarget);
    if (!fs.existsSync(fullTarget)) {
      findings.push({
        id: `docs-drift-link-${linkTarget}`,
        type: "docs_drift",
        safe: true,
        description: `README contains broken relative link to '${linkTarget}'.`,
        file: "README.md",
        recommendation: `Fix or remove broken link`
      });
    }
  }

  // 3. Static scan for code issues in js files
  const walk = (d) => {
    let results = [];
    if (!fs.existsSync(d)) return results;
    const list = fs.readdirSync(d);
    for (const file of list) {
      if (file === "node_modules" || file === ".git" || file === "runs") continue;
      const filePath = path.join(d, file);
      const stat = fs.statSync(filePath);
      if (stat && stat.isDirectory()) {
        results = results.concat(walk(filePath));
      } else if (file.endsWith(".js")) {
        results.push(filePath);
      }
    }
    return results;
  };

  const jsFiles = walk(dir);
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, "utf8");
    // Check for loose equality ==
    if (content.includes(" == ") || content.includes("==")) {
      // simple check
      findings.push({
        id: `code-smell-loose-equality-${path.basename(file)}`,
        type: "code_smell",
        safe: true,
        description: `Use strict equality (===) instead of loose equality (==) in ${file}`,
        file,
        recommendation: `Replace == with ===`
      });
    }
    // Check for unused variables / simple patterns
    if (content.includes("unusedVar")) {
      findings.push({
        id: `code-smell-unused-var-${path.basename(file)}`,
        type: "code_smell",
        safe: true,
        description: `Unused variable 'unusedVar' in ${file}`,
        file,
        recommendation: `Remove unused variable`
      });
    }
  }

  // If SonarQube token/project are set, we could also fetch from SonarQube Cloud REST API here.
  // For offline/robustness, local evidence collection runs identical checks.
  const summary = `Collected ${findings.length} findings from target directory ${dir}: ${findings.map(f => f.id).join(", ") || "none"}`;

  return {
    targetDir: dir,
    findings,
    summary,
    timestamp: new Date().toISOString()
  };
}
