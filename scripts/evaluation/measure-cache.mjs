// Windows working-set sampler; pass the PID of the freshly started loopback model.
import assert from "node:assert/strict";
import { setInterval, clearInterval } from "node:timers";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir, freemem, totalmem } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import console from "node:console";
import { fileURLToPath, URL } from "node:url";
import { once } from "node:events";

const pid = Number(process.argv[2]);
assert(process.platform === "win32" && Number.isSafeInteger(pid) && pid > 0);
const url = new URL(process.env.REVIEWER_BASE_URL);
assert(
  url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    process.env.REVIEWER_MODEL,
);
const owner = execFileSync(
  "pwsh",
  [
    "-NoProfile",
    "-Command",
    "(Get-NetTCPConnection -State Listen -LocalPort " + Number(url.port || 80) + ").OwningProcess",
  ],
  { encoding: "utf8" },
);
assert.equal(Number(owner.trim()), pid);
const root = await mkdtemp(join(tmpdir(), "aether-cache-"));
const cwd = join(root, "repo");
const env = {
  ...process.env,
  AETHERREVIEW_HOME: join(root, "store"),
  REVIEWER_PASSES: "1",
  MAX_CONTEXT_FILES: "0",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "NUL",
};
for (const k of Object.keys(env))
  if (
    /^(?:REVIEWER_API_KEY|GEMINI_|OPENAI_|GITHUB_|GITLAB_|GIT_CONFIG_(?:KEY|VALUE|COUNT)|NODE_OPTIONS)/i.test(
      k,
    )
  )
    delete env[k];
const cli = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
try {
  await mkdir(cwd);
  execFileSync("git", ["init", "-q", "--template="], { cwd, env });
  await writeFile(
    join(cwd, "array.js"),
    "export function tail(values) {\n  return values[values.length];\n}\n",
  );
  execFileSync("git", ["-c", "core.autocrlf=false", "add", "--", "array.js"], { cwd, env });
  for (const cache of ["cold-prompt", "warm-prompt"]) {
    let machinePeak = totalmem() - freemem();
    const timer = setInterval(() => {
      machinePeak = Math.max(machinePeak, totalmem() - freemem());
    }, 100);
    const started = performance.now();
    const child = spawn(
      process.execPath,
      [cli, "review", "--staged", "--analysis", "ai", "--json"],
      { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    );
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (s) => {
      output += s;
    });
    const sampler = spawn(
      "pwsh",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$s=Get-Process -Id " +
          pid +
          "; $c=Get-Process -Id " +
          child.pid +
          ' -ErrorAction SilentlyContinue; $max=0L; $count=0; while ($c -and !$c.HasExited) { $c.Refresh(); $s.Refresh(); $max=[Math]::Max($max, $c.WorkingSet64+$s.WorkingSet64); $count++; Start-Sleep -Milliseconds 100 }; Write-Output "$max $count"',
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    );
    let samples = "";
    sampler.stdout.setEncoding("utf8").on("data", (s) => {
      samples += s;
    });
    const sampled = once(sampler, "exit");
    let elapsedMs;
    try {
      await once(child, "close");
      elapsedMs = Math.round(performance.now() - started);
    } finally {
      clearInterval(timer);
    }
    await sampled;
    const [combinedBytes, count] = samples.trim().split(/\s+/).map(Number);
    assert(count > 0 && combinedBytes > 0, "No overlapping working-set samples");
    const result = JSON.parse(output);
    console.log(
      JSON.stringify({
        cache,
        status: result.status,
        findings: result.result?.findings ?? [],
        message: result.message,
        elapsedMs,
        combinedPeakWorkingSetBytes: combinedBytes,
        peakMachineUsedBytes: machinePeak,
        physicalBytes: totalmem(),
        samples: count,
      }),
    );
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
