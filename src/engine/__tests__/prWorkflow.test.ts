import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it, vi } from "vitest";
import { analyzeStatic } from "../staticReview.js";
import { newSideLines } from "../diff.js";
import { safeSourcePath } from "../sourcePath.js";

const yaml = readFileSync(
  new URL("../../../.github/workflows/pr-static-review.yml", import.meta.url),
  "utf8",
);
const workflow = parse(yaml);
const job = workflow.jobs["static-review"];
const [reviewer, target, runtime, build, setupFailure, review] = job.steps;
const pin = "e9a2ad5dca42b7bce37d43c1fb2f2091b24c2431";

it("runs an advisory PR job with read-only contents and no credential inputs", () => {
  expect(workflow.on).toEqual({
    pull_request: { types: ["opened", "reopened", "synchronize", "ready_for_review"] },
  });
  expect(workflow.permissions).toEqual({ contents: "read" });
  expect(Object.keys(workflow.jobs)).toEqual(["static-review"]);
  expect(Object.keys(job).sort()).toEqual(["name", "runs-on", "steps", "timeout-minutes"]);
  expect(job["runs-on"]).toBe("ubuntu-latest");
  expect(job.steps).toHaveLength(6);
  expect(yaml).not.toMatch(
    /secrets\s*[.[]|github\.token|GITHUB_TOKEN|id-token|mcp-forge|ollama|REVIEWER_API_KEY/i,
  );
  expect(setupFailure.if).toBe("failure()");
});

it("builds only the pinned reviewer, with a separate base checkout and pinned actions", () => {
  const checkout = "actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683";
  expect(reviewer.uses).toBe(checkout);
  expect(target.uses).toBe(checkout);
  expect(reviewer.with).toEqual({
    repository: "Nikhil1869/AetherReview",
    ref: pin,
    path: "reviewer",
    "persist-credentials": false,
  });
  expect(target.with).toEqual({
    ref: "${{ github.event.pull_request.base.sha || 'missing-event-base' }}",
    path: "target",
    "fetch-depth": 0,
    "persist-credentials": false,
  });
  expect(runtime.uses).toBe("actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020");
  expect(build["working-directory"]).toBe("reviewer");
  expect(build.run.trim().split("\n")).toEqual([
    'test "$(git rev-parse HEAD)" = ' + pin,
    "npm ci --ignore-scripts --no-audit --no-fund",
    "npm run build",
  ]);
  expect(review["working-directory"]).toBe("target");
  expect(review.run).not.toMatch(/\$\{\{|git checkout|npm |npx |eval |source /);
  expect(review.run).toContain('node "$GITHUB_WORKSPACE/reviewer/dist/cli.js" check-pr');
  expect(review.run).toContain(pin);
  expect(review.run.match(/current_refs \|\|/g)).toHaveLength(2);
});

it.each(["../escape.ts", "dir/../../bad.ts", ".git/config.ts", "a\nb.ts", "C:\\bad.ts"])(
  "rejects unsafe path %j before reading source",
  async (path) => {
    expect(safeSourcePath(path)).toBe(false);
    const read = vi.fn(async () => "const a = [1,,2];");
    const result = await analyzeStatic(
      [
        {
          oldPath: path,
          newPath: path,
          newFile: true,
          deletedFile: false,
          diff: "@@ -0,0 +1 @@\n+const a = [1,,2];",
        },
      ],
      read,
      "a".repeat(40),
    );
    expect(read).not.toHaveBeenCalled();
    expect(result.analyzed).toBe(0);
  },
);

it("binds each diagnostic to the exact added line, including after a rename", async () => {
  const revision = "a".repeat(40);
  const source = "const old = [1,,2];\nconst added = [3,,4];\n";
  const file = {
    oldPath: "old.ts",
    newPath: "new.ts",
    newFile: false,
    deletedFile: false,
    diff: "@@ -1 +1,2 @@\n const old = [1,,2];\n+const added = [3,,4];",
  };
  const result = await analyzeStatic([file], async () => source, revision);
  expect(result.findings).toMatchObject([
    { file: "new.ts", line: 2, evidence: "const added = [3,,4];", revision },
  ]);
  const wrong = { ...file, diff: file.diff.replace("+1,2", "+99,2") };
  expect([...newSideLines(wrong.diff)].at(-1)?.line).toBe(100);
  expect(await analyzeStatic([wrong], async () => source, revision)).toMatchObject({
    analyzed: 0,
    findings: [],
  });
});
