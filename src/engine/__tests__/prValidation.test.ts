import { it, expect, vi } from "vitest";
import * as localGit from "../localGit.js";
import {
  validatePrCheckout,
  matchesRunner,
  prSnapshotRequest,
  summarizePrValidation,
} from "../prValidation.js";
import type { ReviewOutcome } from "../pipeline.js";
import type { Finding } from "../types.js";

const base = "a".repeat(40),
  head = "b".repeat(40),
  target = "org/project";
const ref = (name: string, sha: string) => ({ repo: { full_name: name }, sha });
const pr = { number: 7, base: ref(target, base), head: ref("fork/project", head) };
const event = { number: 7, repository: pr.base.repo, action: "synchronize", pull_request: pr };
const request = prSnapshotRequest("pull_request", target, event);
it("records a fork's exact identity and full Git object IDs", () => {
  expect(request).toMatchObject({
    fork: true,
    base,
    head,
    repository: target,
    sourceRepository: "fork/project",
  });
});
it("binds a trusted workflow event to the same PR objects", () => {
  expect(prSnapshotRequest("pull_request_target", target, event)).toEqual(request);
});
it.each([
  ["workflow_run", target, event],
  ["pull_request", "other/project", event],
  ["pull_request", target, { ...event, number: 9 }],
  ["pull_request", target, { ...event, pull_request: { ...pr, head: ref(target, "main") } }],
  ["pull_request", target, { ...event, action: "closed" }],
] as const)("rejects untrusted event selection", (kind, allowed, input) => {
  expect(() => prSnapshotRequest(kind, allowed, input)).toThrow();
});
const runner = {
  GITHUB_EVENT_NAME: "pull_request",
  GITHUB_REPOSITORY: target,
  PR_NUMBER: "7",
  GITHUB_BASE_REF: "main",
  HEAD_SHA: head,
  BASE_SHA: base,
};
const payload = { ...event, pull_request: { ...pr, base: { ...pr.base, ref: "main" } } };
it("binds fork payloads to the runner base branch and exact event identity", () => {
  expect(matchesRunner(request, payload, runner)).toBe(true);
  expect(matchesRunner(request, event, runner)).toBe(false);
});
it.each(Object.keys(runner))("rejects a different runner %s", (field) => {
  expect(matchesRunner(request, payload, { ...runner, [field]: "other" })).toBe(false);
});

it("discards the buffered verdict if verified bytes change before reporting", async () => {
  const getFile = vi
    .fn()
    .mockResolvedValueOnce("const a = [1,,2];\n")
    .mockResolvedValueOnce("const a = [1,2];\n");
  const read = vi.spyOn(localGit, "readLocalChanges").mockResolvedValue({
    root: ".",
    headSha: head,
    baseSha: base,
    getFile,
    sourceErrors: new Set(),
    searchBlobs: async () => [],
    diffs: [
      {
        newFile: true,
        deletedFile: false,
        oldPath: "a.ts",
        newPath: "a.ts",
        diff: "@@ -0,0 +1 @@\n+const a = [1,,2];\n",
      },
    ],
  });
  try {
    const result = await validatePrCheckout(".", request, "c".repeat(40));
    expect(getFile).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("inconclusive");
    expect(result.summary).toContain("INVALID_SOURCE_DIGEST");
    expect(result.summary).not.toContain("a.ts:1");
  } finally {
    read.mockRestore();
  }
});

const clean = (): Extract<ReviewOutcome, { status: "completed" }> => ({
  status: "completed",
  headSha: head,
  omittedFiles: 0,
  result: { findings: [], summary: "Static checks finished." },
  coverage: {
    selected: 1,
    supported: 1,
    unsupportedPaths: [],
    staticAnalyzed: 1,
    baseRevision: base,
    analysis: "static",
    deterministicGate: true,
    durationMs: 2,
  },
});
const check = (o: ReviewOutcome, trusted = true) =>
  summarizePrValidation(request, base, trusted, o, "warning");
it("requires matching immutable revisions, trusted policy and complete static coverage", () => {
  expect(check(clean()).status).toBe("passed");
  expect(check(clean(), false).status).toBe("inconclusive");
  expect(check({ ...clean(), headSha: base }).status).toBe("inconclusive");
  expect(check({ ...clean(), coverage: { ...clean().coverage!, baseRevision: head } }).status).toBe(
    "inconclusive",
  );
  expect(check({ ...clean(), status: "partial", incompleteStage: "model" }).status).toBe(
    "inconclusive",
  );
  expect(check({ status: "skipped", message: "Excluded" }).status).toBe("inconclusive");
});
it("applies severity only to verified findings on the selected head", () => {
  const o = clean();
  const f: Finding = {
    file: "a.ts",
    line: 1,
    category: "bug",
    severity: "warning",
    confidence: 1,
    evidence: "if (v === NaN) {}",
    title: "NaN comparison",
    comment: "Use Number.isNaN",
    verification: "rule-verified",
    revision: head,
  };
  o.result.findings.push(f);
  expect(check(o)).toMatchObject({
    status: "findings",
    summary: expect.stringContaining("a.ts:1"),
  });
  f.verification = "source-anchored";
  expect(check(o).status).toBe("inconclusive");
});
