import assert from "node:assert/strict";
import { test } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import process from "node:process";
import { addedLines, project, serialize, sha, validateInputs, withCase } from "./blind-data.mjs";
import { align, scoreCase, totals } from "./blind-metrics.mjs";

// Public controls from the published six-case fixture. No independent evaluation data is used.
const input = {
  id: "public-tail",
  files: [
    {
      path: "sample.js",
      before: "function last(items) {\n  return items[items.length - 1];\n}",
      after: "function last(items) {\n  return items[items.length];\n}",
    },
  ],
};
const doc = { version: 1, cases: [input] };
const finding = {
  file: "sample.js",
  line: 2,
  evidence: "  return items[items.length];",
  title: "Index equals length",
  comment: "The last element is skipped.",
  category: "bug",
  severity: "warning",
  confidence: 1,
};
const expected = {
  id: input.id,
  defect: { file: finding.file, line: 2, diagnosis: "Index equals length" },
};
const pred = {
  id: input.id,
  status: "completed",
  incompleteStage: null,
  omittedFiles: 0,
  findings: [finding],
};
const judge = (list) => ({
  id: input.id,
  findings: list.map(([f, matches]) => ({ findingSha256: sha(serialize(f)), matches })),
});
test("rejects duplicate IDs, embedded labels, unsafe paths and case-folded duplicates", () => {
  validateInputs(doc);
  assert.throws(() => validateInputs({ ...doc, cases: [input, input] }));
  assert.throws(() => validateInputs({ ...doc, cases: [{ ...input, label: true }] }));
  for (const path of ["../outside.js", "x/.git/index.ts", "CON.ts", "x\\y.js", "a.js:stream"])
    assert.throws(() =>
      validateInputs({ ...doc, cases: [{ ...input, files: [{ ...input.files[0], path }] }] }),
    );
  assert.throws(() =>
    validateInputs({
      ...doc,
      cases: [{ ...input, files: [input.files[0], { ...input.files[0], path: "SAMPLE.js" }] }],
    }),
  );
  assert.throws(() => align([input], [{ id: "missing" }]));
});
test(
  "derives changed lines from Git and distinguishes evidence, semantics and abstention",
  { timeout: 30000 },
  async () => {
    await withCase(input, async ({ git }) => {
      const added = new Map([["sample.js", addedLines(git, "sample.js")]]);
      assert.deepEqual([...added.get("sample.js")], [2]);
      const invalid = { ...finding, line: 1, evidence: "function last(items) {" };
      const wrongQuote = { ...finding, evidence: "something else" };
      const fs = [finding, invalid, wrongQuote];
      const r = scoreCase(
        input,
        { ...pred, status: "partial", findings: fs },
        expected,
        judge(fs.map((f) => [f, true])),
        added,
      );
      assert.deepEqual(
        [
          r.creditedFindings,
          r.falseFindings,
          r.abstained,
          r.correctVerdicts,
          r.invalidLocations,
          r.mismatchedEvidence,
        ],
        [1, 2, 1, 0, 1, 1],
      );
      assert.equal(scoreCase(input, pred, expected, judge([[finding, false]]), added).missed, 1);
      assert.throws(() => scoreCase(input, pred, expected, judge([]), added));
      assert.throws(() => scoreCase(input, pred, expected, judge([[invalid, true]]), added));
      const clean = scoreCase(
        input,
        { ...pred, findings: [] },
        { id: input.id, defect: null },
        judge([]),
        added,
      );
      assert.equal(totals([clean]).precision, null);
      assert.equal(clean.correctVerdicts, 1);
      const duplicate = scoreCase(
        input,
        { ...pred, findings: [finding, finding] },
        expected,
        judge([
          [finding, true],
          [finding, true],
        ]),
        added,
      );
      assert.deepEqual(
        [duplicate.creditedFindings, duplicate.falseFindings, duplicate.correctVerdicts],
        [1, 1, 0],
      );
    });
  },
);
test(
  "offline scoring checks the public fixture seal, prediction digest and coverage",
  { timeout: 30000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "aether-public-scoring-test-"));
    try {
      const write = async (name, obj) => {
        const b = serialize(obj);
        await writeFile(join(root, name), b);
        return sha(b);
      };
      const ih = await write("inputs.json", doc),
        ch = await write("config.json", { publicTest: true }),
        ph = await write("predictions.json", { version: 1, cases: [pred] });
      const mh = await write("manifest.json", {
        version: 1,
        inputSha256: ih,
        configSha256: ch,
        predictionsSha256: ph,
        caseCount: 1,
      });
      const lh = await write("public-expectations.json", {
        version: 1,
        inputSha256: ih,
        cases: [expected],
      });
      await write("public-judgments.json", {
        version: 1,
        manifestSha256: mh,
        cases: [judge([[finding, true]])],
      });
      const run = (labelFile = join(root, "public-expectations.json"), seal = lh) =>
        execFileSync(
          process.execPath,
          [
            join(project, "scripts/evaluation/blind-score.mjs"),
            join(root, "inputs.json"),
            join(root, "config.json"),
            root,
            labelFile,
            join(root, "public-judgments.json"),
            seal,
            mh,
          ],
          { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        );
      assert.equal(JSON.parse(run()).metrics.strictAccuracy, 1);
      assert.throws(() => run(join(project, "package.json")), /outside all development worktrees/);
      assert.throws(() => run(undefined, "0".repeat(64)), /Sealed label mismatch/);
      await writeFile(
        join(root, "predictions.json"),
        (await readFile(join(root, "predictions.json"), "utf8")) + " ",
      );
      assert.throws(run);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
