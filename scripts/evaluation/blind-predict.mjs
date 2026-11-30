import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { access, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { URL } from "node:url";
import process from "node:process";
import console from "node:console";
import {
  compare,
  fields,
  loadArtifact,
  project,
  serialize,
  sha,
  validateInputs,
  withCase,
} from "./blind-data.mjs";

const git = (...args) => execFileSync("git", args, { cwd: project, encoding: "utf8" }).trim();
const run = promisify(execFile);
async function fingerprint() {
  const leaves = await readdir(join(project, "dist"), { withFileTypes: true });
  assert(
    leaves.length && leaves.every((f) => f.isFile()),
    "Rebuild the expected flat dist directory",
  );
  const hashes = [];
  for (const { name } of leaves.sort((a, b) => compare(a.name, b.name)))
    hashes.push([name, sha(await readFile(join(project, "dist", name)))]);
  return {
    revision: git("rev-parse", "HEAD"),
    bundleSha256: sha(serialize(hashes)),
    lockSha256: sha(await readFile(join(project, "package-lock.json"))),
    node: process.version,
  };
}
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "fingerprint") {
  console.log(serialize(await fingerprint()));
} else if (args.length === 2 && args[0] === "finding-ids") {
  const { value } = await loadArtifact(args[1]);
  console.log(
    serialize(
      value.cases.map((c) => ({
        id: c.id,
        findings: c.findings.map((f) => ({ findingSha256: sha(serialize(f)), finding: f })),
      })),
    ),
  );
} else {
  assert(
    args.length === 3,
    "Usage: blind-predict.mjs inputs.json config.json new-output-directory",
  );
  const [inputs, config] = await Promise.all(args.slice(0, 2).map(loadArtifact));
  validateInputs(inputs.value);
  const c = config.value;
  fields(c, ["version", "candidate", "analysis", "inference"]);
  assert.equal(c.version, 1);
  assert.deepEqual(
    c.candidate,
    await fingerprint(),
    "Candidate or build differs from frozen configuration",
  );
  assert.equal(
    git("status", "--porcelain", "--untracked-files=no"),
    "",
    "Tracked checkout differs from its commit",
  );
  assert.equal(
    git("ls-files", "--others", "--exclude-standard", "--", "src", "scripts"),
    "",
    "Untracked code in the candidate checkout",
  );
  assert(["static", "ai", "hybrid"].includes(c.analysis));
  if (c.analysis === "static") assert.equal(c.inference, null);
  else {
    fields(c.inference, ["endpoint", "model", "weightsSha256", "serverSettings"]);
    const u = new URL(c.inference.endpoint);
    assert(
      u.protocol === "http:" &&
        ["127.0.0.1", "[::1]", "localhost"].includes(u.hostname) &&
        !u.username &&
        !u.password &&
        !u.hash &&
        !u.search,
    );
    assert(
      typeof c.inference.model === "string" &&
        c.inference.model.trim() &&
        /^[0-9a-f]{64}$/.test(c.inference.weightsSha256) &&
        typeof c.inference.serverSettings === "string" &&
        c.inference.serverSettings.trim(),
    );
  }
  const dest = resolve(args[2]);
  await access(dirname(dest));
  await access(dest).then(
    () => {
      throw Error("Choose a new output directory");
    },
    (e) => {
      if (e.code !== "ENOENT") throw e;
    },
  );
  const temp = await mkdtemp(dest + ".tmp-");
  try {
    const predictions = [];
    for (const item of [...inputs.value.cases].sort((a, b) => compare(a.id, b.id))) {
      predictions.push(
        await withCase(item, async ({ repo, env }) => {
          if (c.inference) {
            env.REVIEWER_BASE_URL = c.inference.endpoint;
            env.REVIEWER_MODEL = c.inference.model;
          }
          let stdout;
          try {
            ({ stdout } = await run(
              process.execPath,
              [
                join(project, "dist", "cli.js"),
                "review",
                "--staged",
                "--analysis",
                c.analysis,
                "--json",
              ],
              { cwd: repo, env, timeout: 240000, maxBuffer: 4 * 1024 * 1024 },
            ));
          } catch (e) {
            stdout = e.stdout;
          }
          let outcome;
          try {
            outcome = JSON.parse(stdout);
          } catch {
            outcome = { status: "failed" };
          }
          assert(["completed", "partial", "failed", "skipped"].includes(outcome.status));
          if (outcome.status === "completed" || outcome.status === "partial")
            assert(Array.isArray(outcome.result?.findings));
          const findings = (outcome.result?.findings ?? []).map((f) =>
            Object.fromEntries(
              [
                "file",
                "line",
                "endLine",
                "title",
                "comment",
                "suggestion",
                "suggestedCode",
                "severity",
                "category",
                "confidence",
                "evidence",
                "rule",
                "tool",
                "verification",
              ]
                .filter((k) => f[k] !== undefined)
                .map((k) => [k, f[k]]),
            ),
          );
          findings.sort(
            (a, b) =>
              compare(a.file, b.file) || a.line - b.line || compare(serialize(a), serialize(b)),
          );
          return {
            id: item.id,
            status: outcome.status,
            incompleteStage: outcome.incompleteStage ?? null,
            omittedFiles: outcome.omittedFiles ?? null,
            findings,
          };
        }),
      );
    }
    const bytes = serialize({ version: 1, cases: predictions });
    const manifest = serialize({
      version: 1,
      inputSha256: inputs.hash,
      configSha256: config.hash,
      predictionsSha256: sha(bytes),
      caseCount: predictions.length,
    });
    await writeFile(join(temp, "predictions.json"), bytes, { flag: "wx" });
    await writeFile(join(temp, "manifest.json"), manifest, { flag: "wx" });
    await rename(temp, dest);
    console.log("Frozen manifest SHA-256 " + sha(manifest));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
