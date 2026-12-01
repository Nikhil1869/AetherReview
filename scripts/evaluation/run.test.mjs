import { test, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

test("six-case exporter preserves findings on a partial CLI exit", async () => {
  const root = await mkdtemp(join(tmpdir(), "aether-six-partial-"));
  try {
    const cli = join(root, "partial.mjs");
    const diagnostic = {
      file: "sample.js",
      line: 2,
      rule: "control",
      verification: "rule-verified",
    };
    const outcome = {
      status: "partial",
      incompleteStage: "model",
      result: { findings: [diagnostic] },
    };
    await writeFile(
      cli,
      `console.log(${JSON.stringify(JSON.stringify(outcome))});process.exitCode=1;`,
    );
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./run.mjs", import.meta.url)), "--fixture", "--mode=hybrid"],
      {
        env: { ...process.env, AETHER_EVAL_CASE: "last", AETHER_EVAL_CLI: cli },
        encoding: "utf8",
        timeout: 25000,
        windowsHide: true,
      },
    );
    expect(child.status).toBe(1);
    const result = JSON.parse(child.stdout);
    expect(result).toMatchObject({
      id: "last",
      status: "partial",
      incompleteStage: "model",
      findings: [diagnostic],
    });
    expect(result.peakCliRssKiB).toBeGreaterThan(0);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  }
}, 30000);
