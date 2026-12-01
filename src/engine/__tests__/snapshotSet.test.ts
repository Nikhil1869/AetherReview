import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { analyzeSnapshotSet } from "../snapshotSet.js";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const limits = { maxFiles: 16, maxFileBytes: 32768, maxTotalBytes: 131072, maxFindings: 16 };
const revision = "a".repeat(40);
function file(path: string, text: string, ranges: number[][] | null = null) {
  return {
    path,
    text,
    language: path.endsWith(".ts")
      ? "typescript"
      : path.endsWith(".js")
        ? "javascript"
        : "unsupported",
    sha256: hash(text),
    ranges,
  };
}
function request(files: ReturnType<typeof file>[], budget = limits) {
  const snapshotId = hash(
    JSON.stringify([
      2,
      "review",
      revision,
      "static",
      Object.values(budget),
      files.map((f) => [f.path, f.sha256, f.language, f.ranges]),
    ]),
  );
  return {
    version: 2,
    repository: "review",
    revision,
    snapshotId,
    mode: "static",
    files,
    limits: budget,
  };
}
describe("approved file sets", () => {
  const a = file("a.ts", "// π\r\nconst x=[1,,2];\r\n", [[2, 2]]);
  const b = file("b.js", "function f(a,a) { return a; }");
  it("checks UTF-8 digests and anchors for two files at one revision", async () => {
    const result = await analyzeSnapshotSet(request([a, b]));
    expect(result.status).toBe("complete");
    expect(result.files.map((f) => f.findings.map((x) => [x.path, x.line, x.evidence]))).toEqual([
      [["a.ts", 2, "const x=[1,,2];"]],
      [["b.js", 1, b.text]],
    ]);
  });
  it("restricts new-side anchors and preserves incomplete coverage", async () => {
    const r = await analyzeSnapshotSet(
      request([{ ...a, ranges: [[1, 1]] }, file("broken.ts", "const ="), file("a.md", "hello"), b]),
    );
    expect(r.status).toBe("partial");
    expect(r.files.map((f) => [f.status, f.findings.length])).toEqual([
      ["complete", 0],
      ["partial", 0],
      ["unsupported", 0],
      ["complete", 1],
    ]);
  });
  it("retains an earlier finding when a later file reaches the global cap", async () => {
    const r = await analyzeSnapshotSet(request([a, b], { ...limits, maxFindings: 1 }));
    expect(r.files.map((f) => f.status)).toEqual(["complete", "partial"]);
  });
  it.each([
    request([]),
    request([a, a]),
    request([a, { ...a, path: "A.ts" }]),
    request([{ ...a, path: "../a.ts" }]),
    request([{ ...a, path: "C:/a.ts" }]),
    request([{ ...a, path: "a.ts:data" }]),
    request([{ ...a, path: "//share/a.ts" }]),
    request([{ ...a, sha256: "0".repeat(64) }]),
    request([{ ...a, ranges: [[2, 3]] }]),
    request([
      {
        ...a,
        ranges: [
          [2, 2],
          [1, 1],
        ],
      },
    ]),
    request([a, b], { ...limits, maxFiles: 1 }),
    request([a, b], { ...limits, maxTotalBytes: 8 }),
    request([file("x.ts", "a".repeat(32769))]),
    { ...request([a]), version: 3 },
    { ...request([a]), revision: "b".repeat(40) },
    { ...request([a]), command: "unused" },
  ])("rejects invalid manifest %#", async (invalid) => {
    await expect(analyzeSnapshotSet(invalid)).rejects.toThrow();
  });
});
