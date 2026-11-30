import assert from "node:assert/strict";
import { fields, serialize, sha, unique } from "./blind-data.mjs";

// One independently labeled defect or one rule-negative control per case.
export function scoreCase(input, prediction, label, judgment, added) {
  fields(label, ["id", "defect"]);
  fields(judgment, ["id", "findings"]);
  assert(input.id === label.id && input.id === prediction.id && input.id === judgment.id);
  const files = new Map(input.files.map((f) => [f.path, f.after?.split(/\r?\n/)]));
  const defect = label.defect;
  if (defect !== null) {
    fields(defect, ["file", "line", "diagnosis"]);
    assert(
      typeof defect.diagnosis === "string" &&
        defect.diagnosis.trim() &&
        Number.isSafeInteger(defect.line) &&
        added.get(defect.file)?.has(defect.line),
      "Invalid expected anchor",
    );
  }
  assert(["completed", "partial", "failed", "skipped"].includes(prediction.status));
  assert(
    Array.isArray(prediction.findings) &&
      Array.isArray(judgment.findings) &&
      prediction.findings.length === judgment.findings.length,
    "Every finding requires a judgment",
  );
  let credited = 0,
    invalidLocations = 0,
    mismatchedEvidence = 0;
  for (const [index, f] of prediction.findings.entries()) {
    const j = judgment.findings[index];
    fields(j, ["findingSha256", "matches"]);
    assert.equal(
      j.findingSha256,
      sha(serialize(f)),
      "Judgment does not describe the frozen finding",
    );
    assert(
      typeof j.matches === "boolean" && (!j.matches || defect !== null),
      "Invalid semantic judgment",
    );
    const lines = files.get(f.file);
    const last = f.endLine ?? f.line;
    const valid =
      !!lines &&
      Number.isSafeInteger(f.line) &&
      added.get(f.file)?.has(f.line) &&
      Number.isSafeInteger(last) &&
      last >= f.line &&
      last <= lines.length;
    const evidence =
      valid &&
      typeof f.evidence === "string" &&
      !!f.evidence.trim() &&
      lines[f.line - 1]?.trim() === f.evidence.trim();
    if (!valid) invalidLocations++;
    else if (!evidence) mismatchedEvidence++;
    if (j.matches && evidence && f.file === defect.file && f.line === defect.line) credited = 1;
  }
  const count = prediction.findings.length;
  return {
    cases: 1,
    positives: Number(!!defect),
    negatives: Number(!defect),
    findings: count,
    creditedFindings: credited,
    falseFindings: count - credited,
    missed: Number(!!defect) - credited,
    negativeWithFinding: Number(!defect && count > 0),
    abstained: Number(prediction.status !== "completed"),
    correctVerdicts: Number(
      prediction.status === "completed" && (defect ? credited === 1 && count === 1 : count === 0),
    ),
    invalidLocations,
    mismatchedEvidence,
  };
}
export function align(inputs, ...sets) {
  const expected = unique(inputs);
  return sets.map((s) => {
    const m = unique(s);
    assert.equal(m.size, expected.size);
    for (const id of expected.keys()) assert(m.has(id), "Missing case");
    return m;
  });
}
export function totals(rows) {
  assert(rows.length);
  const s = {};
  for (const row of rows) for (const [k, v] of Object.entries(row)) s[k] = (s[k] ?? 0) + v;
  const ratio = (a, b) => (b ? Number((a / b).toFixed(4)) : null);
  return {
    ...s,
    precision: ratio(s.creditedFindings, s.findings),
    recall: ratio(s.creditedFindings, s.positives),
    strictAccuracy: ratio(s.correctVerdicts, s.cases),
    falsePositiveRate: ratio(s.negativeWithFinding, s.negatives),
    coverage: ratio(s.cases - s.abstained, s.cases),
    f1: ratio(2 * s.creditedFindings, 2 * s.creditedFindings + s.falseFindings + s.missed),
  };
}
