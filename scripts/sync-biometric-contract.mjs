#!/usr/bin/env node
/**
 * Generate the frontend copy of the biometric matching contract.
 *
 * The browser cannot read contracts/MATCH_CONSTANTS.json at runtime, so the
 * values are written into a tracked TypeScript module at build time. The CI
 * contract-parity job regenerates this file and fails if it differs.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const contractPath = resolve(repoRoot, "contracts/MATCH_CONSTANTS.json");
const outputPath = resolve(repoRoot, "frontend/lib/biometric-contract.ts");

const contract = JSON.parse(readFileSync(contractPath, "utf8"));

for (const key of ["MATCH_THRESHOLD", "SUGGESTION_FLOOR", "EMBEDDING_DIMENSION"]) {
  if (typeof contract[key] !== "number" || Number.isNaN(contract[key])) {
    throw new Error(`contracts/MATCH_CONSTANTS.json is missing numeric ${key}`);
  }
}

const format = (value) => Number(value).toFixed(2);
const output = `// GENERATED FILE - do not edit.
// Source: contracts/MATCH_CONSTANTS.json
// Regenerate: npm run sync:biometric-contract
export const MATCH_THRESHOLD = ${format(contract.MATCH_THRESHOLD)};
export const SUGGESTION_FLOOR = ${format(contract.SUGGESTION_FLOOR)};
export const EMBEDDING_DIMENSION = ${contract.EMBEDDING_DIMENSION};
`;

writeFileSync(outputPath, output, "utf8");
console.log(`Wrote ${outputPath}`);
