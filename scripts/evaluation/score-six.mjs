import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import process from "node:process";
import console from "node:console";
import { align, scoreCase, totals } from "./blind-metrics.mjs";

// These are public development fixtures with known labels.
const [predictionFile, judgmentFile] = process.argv.slice(2);
if (!predictionFile || !judgmentFile)
  throw Error("Usage: score-six.mjs predictions.jsonl judgments.json");
const cases = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const rows = readFileSync(predictionFile, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const judgments = JSON.parse(readFileSync(judgmentFile, "utf8"));
const [predictions, grades] = align(
  cases.map(([id]) => ({ id })),
  rows,
  judgments,
);
const file = "sample.js",
  line = 2,
  added = new Map([[file, new Set([line])]]);
const results = cases.map(([id, header, , after, diagnosis]) => {
  const r = predictions.get(id);
  assert.equal(r.expected, diagnosis);
  const input = { id, files: [{ path: file, after: [header, after, "}", ""].join("\n") }] };
  const label = { id, defect: diagnosis ? { file, line, diagnosis } : null };
  return scoreCase(input, { ...r, findings: r.findings ?? [] }, label, grades.get(id), added);
});
console.log(
  JSON.stringify(
    {
      ...totals(results),
      totalCliMs: rows.reduce((n, r) => n + r.elapsedMs, 0),
      peakCliRssKiB: Math.max(...rows.map((r) => r.peakCliRssKiB ?? 0)),
    },
    null,
    2,
  ),
);
