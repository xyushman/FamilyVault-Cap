#!/usr/bin/env node
/**
 * Regenerate the Time Machine timeline the dashboard reads.
 *
 * `simulation/run_sim.py` is the single source of truth for every number the
 * Time Machine page shows. This wrapper exists so the data cannot drift from
 * the simulator by someone hand-editing the JSON under public/.
 *
 * Usage (from the repo root or frontend/):
 *
 *     npm run timeline
 */

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = "frontend/public/time-machine/timeline.json";

// Windows often exposes `python`; some Unix setups only have `python3`.
const candidates = process.platform === "win32" ? ["python", "py"] : ["python3", "python"];

const args = [
  "-m",
  "simulation.run_sim",
  "--out",
  output,
  "--print-summary",
];

let lastError = null;
for (const python of candidates) {
  const result = spawnSync(python, args, {
    cwd: repoRoot,
    stdio: "inherit",
  });

  if (result.error?.code === "ENOENT") {
    lastError = result.error;
    continue;
  }

  process.exit(result.status ?? 0);
}

console.error(
  `Could not find a Python interpreter (tried: ${candidates.join(", ")}).`,
);
if (lastError) console.error(lastError.message);
process.exit(1);
