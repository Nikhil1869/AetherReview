import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import process from "node:process";
import console from "node:console";
import {
  addedLines,
  fields,
  loadArtifact,
  project,
  serialize,
  validateInputs,
  withCase,
} from "./blind-data.mjs";
import { align, scoreCase, totals } from "./blind-metrics.mjs";

const [
  inputPath,
  configPath,
  predDir,
  labelPath,
  judgmentPath,
  expectedLabelHash,
  expectedManifestHash,
] = process.argv.slice(2);
assert(
  /^[0-9a-f]{64}$/.test(expectedLabelHash) && /^[0-9a-f]{64}$/.test(expectedManifestHash),
  "Usage: blind-score.mjs inputs config frozen-dir private-labels private-judgments sealed-label-sha frozen-manifest-sha",
);
const git = (...args) => execFileSync("git", args, { cwd: project, encoding: "utf8" });
const worktrees = git("worktree", "list", "--porcelain", "-z")
  .split("\0")
  .filter((s) => s.startsWith("worktree "))
  .map((s) => s.slice(9));
worktrees.push(git("rev-parse", "--path-format=absolute", "--git-common-dir").trim());
const privatePaths = await Promise.all([labelPath, judgmentPath].map((p) => realpath(p)));
for (const tree of await Promise.all(worktrees.map((tree) => realpath(tree))))
  for (const path of privatePaths) {
    const rel = relative(tree, path);
    assert(
      isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep),
      "Private scoring material must be outside all development worktrees",
    );
  }
const [inputs, config, manifest, pred, labels, judgments] = await Promise.all(
  [
    inputPath,
    configPath,
    join(predDir, "manifest.json"),
    join(predDir, "predictions.json"),
    ...privatePaths,
  ].map(loadArtifact),
);
assert.equal(manifest.hash, expectedManifestHash, "Frozen manifest mismatch");
assert.equal(labels.hash, expectedLabelHash, "Sealed label mismatch");
validateInputs(inputs.value);
fields(manifest.value, [
  "version",
  "caseCount",
  "inputSha256",
  "configSha256",
  "predictionsSha256",
]);
assert.equal(manifest.value.version, 1);
assert.equal(manifest.value.caseCount, inputs.value.cases.length);
assert.equal(manifest.value.inputSha256, inputs.hash);
assert.equal(manifest.value.configSha256, config.hash);
assert.equal(manifest.value.predictionsSha256, pred.hash);
fields(labels.value, ["version", "inputSha256", "cases"]);
fields(judgments.value, ["version", "manifestSha256", "cases"]);
fields(pred.value, ["version", "cases"]);
for (const doc of [labels, judgments, pred]) assert.equal(doc.value.version, 1);
assert.equal(labels.value.inputSha256, inputs.hash);
assert.equal(judgments.value.manifestSha256, manifest.hash);
const [pr, lab, jud] = align(
  inputs.value.cases,
  pred.value.cases,
  labels.value.cases,
  judgments.value.cases,
);
const rows = [];
for (const c of inputs.value.cases) {
  rows.push(
    await withCase(c, async ({ git }) =>
      scoreCase(
        c,
        pr.get(c.id),
        lab.get(c.id),
        jud.get(c.id),
        new Map(c.files.map((f) => [f.path, addedLines(git, f.path)])),
      ),
    ),
  );
}
console.log(
  serialize({
    version: 1,
    manifestSha256: manifest.hash,
    labelSha256: labels.hash,
    adjudicationSha256: judgments.hash,
    metrics: totals(rows),
  }),
);
