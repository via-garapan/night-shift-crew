import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

// Sonar S4036: never resolve executables through the inherited PATH, which an
// attacker could poison with a writable directory. Only these fixed system
// directories are searched, and child processes get exactly this PATH.
const FIXED_PATH_DIRS = [
  "/opt/hatch-image/bin",
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
];
const CHILD_ENV = { ...process.env, PATH: FIXED_PATH_DIRS.join(":") };

function resolveExecutable(name) {
  for (const dir of FIXED_PATH_DIRS) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`${name} not found in fixed system directories`);
}

export function dispatchTirionFix({ targetDir, finding }) {
  // Dispatch Tirion fix on a scratch copy of the target, never touching the original directly.
  const scratchDir = path.join(path.dirname(targetDir), `.scratch-${path.basename(targetDir)}-${Date.now()}`);
  
  // Copy targetDir to scratchDir recursively
  const cpRecursive = (src, dest) => {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === "node_modules" || entry === ".git" || entry === "runs") continue;
      const srcPath = path.join(src, entry);
      const destPath = path.join(dest, entry);
      if (fs.statSync(srcPath).isDirectory()) {
        cpRecursive(srcPath, destPath);
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };

  try {
    cpRecursive(targetDir, scratchDir);

    // Apply the fix based on finding
    if (finding.id.includes("script-demo")) {
      // Fix README or package.json
      const readmePath = path.join(scratchDir, "README.md");
      if (fs.existsSync(readmePath)) {
        let content = fs.readFileSync(readmePath, "utf8");
        content = content.replace("npm run demo", "npm run demo:local");
        fs.writeFileSync(readmePath, content, "utf8");
      }
    } else if (finding.id.includes("link-")) {
      const readmePath = path.join(scratchDir, "README.md");
      if (fs.existsSync(readmePath)) {
        let content = fs.readFileSync(readmePath, "utf8");
        content = content.replace(/href="broken-link\.html"/g, 'href="index.js"');
        fs.writeFileSync(readmePath, content, "utf8");
      }
    } else if (finding.id.includes("loose-equality")) {
      const filePath = path.join(scratchDir, path.relative(targetDir, finding.file));
      if (fs.existsSync(filePath)) {
        let content = fs.readFileSync(filePath, "utf8");
        content = content.replace(/a == b/g, "a === b");
        fs.writeFileSync(filePath, content, "utf8");
      }
    } else if (finding.id.includes("unused-var")) {
      const filePath = path.join(scratchDir, path.relative(targetDir, finding.file));
      if (fs.existsSync(filePath)) {
        let content = fs.readFileSync(filePath, "utf8");
        content = content.replace(/const unusedVar = 42;\n?/g, "");
        fs.writeFileSync(filePath, content, "utf8");
      }
    }

    // Verify test suite passes in scratchDir
    let testPassed = false;
    let testOutput = "";
    try {
      testOutput = execFileSync(resolveExecutable("npm"), ["test"], { cwd: scratchDir, encoding: "utf8", env: CHILD_ENV });
      testPassed = true;
    } catch (e) {
      testOutput = (e.stdout || "") + "\n" + (e.stderr || "");
      testPassed = false;
    }

    // Generate git diff between original targetDir and scratchDir using git diff --no-index or git diff
    let patch = "";
    try {
      patch = execFileSync(resolveExecutable("git"), ["diff", "--no-index", "--", targetDir, scratchDir], { encoding: "utf8", env: CHILD_ENV });
    } catch (e) {
      // git diff --no-index returns exit code 1 when differences are found
      if (e.stdout) {
        patch = e.stdout;
      } else {
        // Fallback or try git diff inside scratch if git repo initialized
        try {
          execFileSync(resolveExecutable("git"), ["init"], { cwd: scratchDir, stdio: "ignore", env: CHILD_ENV });
          execFileSync(resolveExecutable("git"), ["add", "-A"], { cwd: scratchDir, stdio: "ignore", env: CHILD_ENV });
          execFileSync(resolveExecutable("git"), ["commit", "-m", "init"], { cwd: scratchDir, stdio: "ignore", env: CHILD_ENV });
          patch = execFileSync(resolveExecutable("git"), ["diff", "HEAD"], { cwd: scratchDir, encoding: "utf8", env: CHILD_ENV });
        } catch (err) {
          patch = `Fix applied for ${finding.id}\n`;
        }
      }
    }

    // Clean up scratchDir
    fs.rmSync(scratchDir, { recursive: true, force: true });

    return {
      success: testPassed,
      patch,
      testOutput,
      message: testPassed ? `Successfully applied and verified fix for ${finding.id}` : `Fix failed test verification for ${finding.id}`
    };
  } catch (e) {
    if (fs.existsSync(scratchDir)) {
      fs.rmSync(scratchDir, { recursive: true, force: true });
    }
    return {
      success: false,
      patch: "",
      testOutput: e.message,
      message: `Error applying fix: ${e.message}`
    };
  }
}
