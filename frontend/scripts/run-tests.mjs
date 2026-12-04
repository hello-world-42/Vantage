// Runs every frontend .test.ts/.test.tsx file without relying on shell glob support.
// Finds the files itself so `npm test` works the same on Windows, macOS and Linux
// (shells disagree on ** globs, and Node 20 can't expand them for --test).
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const frontendDir = fileURLToPath(new URL("..", import.meta.url));

const files = ["src"]
  .flatMap((dir) => readdirSync(join(frontendDir, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.test\.tsx?$/.test(entry.name))
    .map((entry) => relative(frontendDir, join(entry.parentPath ?? entry.path, entry.name))))
  .sort();

if (files.length === 0) {
  console.error("No frontend test files found.");
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...files], {
  cwd: frontendDir,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
