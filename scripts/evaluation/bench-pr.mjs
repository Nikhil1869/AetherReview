import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import console from "node:console";

const [repositoryPath, baseRef, headRef, forgePath] = process.argv.slice(2);
if (!baseRef || !headRef) throw Error("Usage: bench-pr.mjs REPOSITORY BASE HEAD [FORGE_ENTRY]");
const cli = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const resource = new URL("./resource-usage.mjs", import.meta.url).href;
const temp = mkdtempSync(join(tmpdir(), "aether-pr-bench-"));
const checkout = join(temp, "review");
const stats = join(temp, "resource.json");
const event = join(temp, "event.json");
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|HOME|USERPROFILE|TEMP|TMP|TMPDIR|LOCALAPPDATA)$/i.test(name),
  ),
);
Object.assign(env, {
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
  AETHER_EVAL_RESOURCE: stats,
  AETHERREVIEW_HOME: join(temp, "settings"),
  GITHUB_EVENT_NAME: "pull_request",
});
const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "gc.auto=0", ...args], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 45000,
    maxBuffer: 1024 * 1024,
  }).trim();
const sample = (args, context = {}) => {
  const started = performance.now();
  const result = spawnSync(process.execPath, ["--import", resource, cli, ...args], {
    cwd: checkout,
    env: { ...env, ...context },
    encoding: "utf8",
    timeout: 105000,
  });
  if (result.error) throw result.error;
  if (result.signal || !result.stdout) throw Error("CLI exited without a report: " + result.stderr);
  const usage = JSON.parse(readFileSync(stats, "utf8"));
  return {
    elapsedMs: Math.round(performance.now() - started),
    peakRssKiB: usage.peakRssKiB,
    cpuMs: Math.round((usage.userCpuUs + usage.systemCpuUs) / 1000),
    status: result.status,
    summary: result.stdout.split("\n", 1)[0],
    coverage: result.stdout.split("\n").find((line) => line.includes("selected JS/TS")),
    forge: result.stdout.split("\n").find((line) => line.includes("Forge working")),
  };
};
try {
  const original = resolve(repositoryPath),
    base = git(original, "rev-parse", baseRef + "^{commit}"),
    head = git(original, "rev-parse", headRef + "^{commit}");
  git(temp, "clone", "--quiet", "--no-hardlinks", "--no-checkout", "--", original, checkout);
  git(checkout, "checkout", "--quiet", "--detach", base);
  const merge = git(
    checkout,
    "-c",
    "user.name=Benchmark",
    "-c",
    "user.email=benchmark@example.invalid",
    "commit-tree",
    head + "^{tree}",
    "-p",
    base,
    "-p",
    head,
    "-m",
    "Benchmark synthetic PR event",
  );
  const repo = { full_name: "benchmark/target" };
  writeFileSync(
    event,
    JSON.stringify({
      action: "synchronize",
      repository: repo,
      number: 1,
      pull_request: {
        number: 1,
        base: { repo, sha: base },
        head: { repo: { full_name: "fork/target" }, sha: head },
      },
    }),
  );
  const args = ["check-pr", "--event", event, "--repository", repo.full_name, "--merge-ref", merge];
  const before = git(checkout, "status", "--porcelain");
  const baseline = Array.from({ length: 3 }, () => sample(["--version"]));
  const staticReview = Array.from({ length: 3 }, () => sample(args));
  const enriched = forgePath
    ? Array.from({ length: 3 }, () =>
        sample(args, { AETHER_FORGE_ROOT: checkout, AETHER_FORGE_SERVER: resolve(forgePath) }),
      )
    : undefined;
  assert.equal(git(checkout, "rev-parse", "HEAD"), base);
  assert.equal(git(checkout, "status", "--porcelain"), before);
  assert(
    staticReview.every((row) => row.coverage),
    "Benchmark must include supported changed files",
  );
  console.log(JSON.stringify({ base, head, baseline, staticReview, enriched }, null, 2));
} finally {
  assert.equal(dirname(checkout), temp);
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
