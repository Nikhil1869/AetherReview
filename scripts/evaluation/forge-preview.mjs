// Run the installed CLI against a disposable committed comparison and an operator-selected Forge.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import console from "node:console";
import { fileURLToPath, URL } from "node:url";
const server = process.argv[2];
assert(server, "Supply the trusted installed MCP Forge src/index.mjs path");
const temp = mkdtempSync(join(realpathSync(tmpdir()), "aether-forge-preview-"));
const cwd = join(temp, "repo"),
  cli = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
try {
  mkdirSync(cwd);
  const env = {
    ...process.env,
    AETHERREVIEW_HOME: join(temp, "settings"),
    AETHER_FORGE_ROOT: cwd,
    AETHER_FORGE_SERVER: server,
  };
  const git = (...args) =>
    execFileSync("git", ["-c", "core.autocrlf=false", "-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      encoding: "utf8",
    }).trim();
  git("init", "-q", "--template=");
  const commit = () =>
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "fixture",
    );
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({ name: "forge-fixture", dependencies: { "fixture-parser": "1.0.0" } }),
  );
  writeFileSync(join(cwd, "one.test.ts"), "// public test metadata\n");
  git("add", ".");
  commit();
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(cwd, "one.ts"), "export const a=[1,,2];\n");
  writeFileSync(join(cwd, "two.js"), "function f(a,a){return a;}\n");
  git("add", ".");
  commit();
  const head = git("rev-parse", "HEAD");
  const state = () => [
    git("show-ref"),
    git("ls-files", "--stage"),
    git("status", "--porcelain"),
    readFileSync(join(cwd, ".git", "index")).toString("hex"),
    ...["one.ts", "two.js", "one.test.ts", "package.json"].map((p) =>
      readFileSync(join(cwd, p), "utf8"),
    ),
  ];
  const before = state();
  const invoke = (args, settings = env) => {
    const t = performance.now();
    const out = execFileSync(process.execPath, [cli, ...args], {
      cwd,
      env: settings,
      encoding: "utf8",
      timeout: 25000,
    });
    return { out, ms: Math.round(performance.now() - t) };
  };
  console.log("CLI startup ms", invoke(["--version"]).ms);
  const args = ["review", "--base", base, "--head", head, "--mode", "static", "--format"];
  const enabled = invoke([...args, "json"]),
    j = JSON.parse(enabled.out);
  assert.equal(j.coverage.forgeContext.status, "available");
  assert.equal(j.coverage.forgeContext.metadataIncomplete, false);
  assert.deepEqual(j.coverage.forgeContext.directDependencies, ["fixture-parser"]);
  assert(j.coverage.forgeContext.paths.includes("one.test.ts"));
  assert.equal(j.result.findings.length, 2);
  assert.equal(j.headSha, head);
  const fallback = invoke([...args, "json"], {
      ...env,
      AETHER_FORGE_SERVER: join(temp, "absent.mjs"),
    }),
    f = JSON.parse(fallback.out);
  assert.equal(f.coverage.forgeContext.status, "unavailable");
  assert.deepEqual(f.result.findings, j.result.findings);
  const md = invoke([...args, "markdown"]),
    sarif = invoke([...args, "sarif"]);
  assert(md.out.includes("one.ts"));
  assert.equal(JSON.parse(sarif.out).runs[0].results.length, 2);
  assert.deepEqual(state(), before);
  console.log(
    JSON.stringify({
      files: 2,
      findings: 2,
      forgeMs: j.coverage.forgeContext.durationMs,
      cliEnabledMs: enabled.ms,
      cliFallbackMs: fallback.ms,
      markdownMs: md.ms,
      sarifMs: sarif.ms,
      repositoryUnchanged: true,
    }),
  );
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
