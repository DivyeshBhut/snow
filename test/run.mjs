import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(testRoot);

function collectTestFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectTestFiles(full));
    else if (entry.name.endsWith(".test.ts")) results.push(full);
  }
  return results.sort();
}

function runSuite(label, tsxBin, files) {
  if (files.length === 0) return 0;
  console.log(`\nRunning ${label} (${files.length} files)...`);
  const result = spawnSync(tsxBin, ["--test", ...files], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  return result.status ?? 1;
}

const binExt = process.platform === "win32" ? ".cmd" : "";
const apiTsx = path.join(
  repoRoot,
  "apps",
  "api",
  "node_modules",
  ".bin",
  `tsx${binExt}`
);
const webTsx = path.join(
  repoRoot,
  "apps",
  "web",
  "node_modules",
  ".bin",
  `tsx${binExt}`
);

const apiStatus = runSuite(
  "API tests",
  apiTsx,
  collectTestFiles(path.join(testRoot, "api"))
);
if (apiStatus !== 0) process.exit(apiStatus);

const webStatus = runSuite(
  "Web tests",
  webTsx,
  collectTestFiles(path.join(testRoot, "web"))
);
process.exit(webStatus);
