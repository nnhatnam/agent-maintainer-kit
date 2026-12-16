#!/usr/bin/env node
/**
 * Verify (or synchronize) that all 3 copies of `SKILL.md` in `agent-maintainer-kit`
 * match the canonical source at `skills/agent-maintainer-kit/SKILL.md`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const canonicalRel = path.join("skills", "agent-maintainer-kit", "SKILL.md");
const mirrorRels = [
  path.join(".claude", "skills", "agent-maintainer-kit", "SKILL.md"),
  path.join(".agents", "skills", "agent-maintainer-kit", "SKILL.md")
];

const canonicalPath = path.join(repoRoot, canonicalRel);
const syncMode = process.argv.includes("--sync");

function normalize(text) {
  return text.replace(/\r\n/g, "\n");
}

if (!fs.existsSync(canonicalPath)) {
  console.error(`ERROR: Canonical skill file missing: ${canonicalRel}`);
  process.exit(1);
}

const canonicalContent = fs.readFileSync(canonicalPath, "utf8");

if (syncMode) {
  for (const rel of mirrorRels) {
    const dest = path.join(repoRoot, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, canonicalContent, "utf8");
    console.log(`synced   ${rel}`);
  }
  console.log("All SKILL.md copies are now in sync with skills/agent-maintainer-kit/SKILL.md.");
  process.exit(0);
}

const normalizedCanonical = normalize(canonicalContent);
const mismatches = [];

for (const rel of mirrorRels) {
  const targetPath = path.join(repoRoot, rel);
  if (!fs.existsSync(targetPath)) {
    mismatches.push(`${rel} (missing)`);
    continue;
  }
  if (normalize(fs.readFileSync(targetPath, "utf8")) !== normalizedCanonical) {
    mismatches.push(`${rel} (differs from ${canonicalRel})`);
  }
}

if (mismatches.length > 0) {
  console.error("ERROR: SKILL.md copies are out of sync:");
  for (const item of mismatches) console.error(`  - ${item}`);
  console.error("\nRun `npm run sync:skills` to sync from skills/agent-maintainer-kit/SKILL.md.");
  process.exit(1);
}

console.log("OK: All 3 SKILL.md copies are in sync.");
