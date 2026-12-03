// Rehearse the actual Actions summary step with local Git objects and synthetic source.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import console from "node:console";
import { parse, stringify } from "yaml";
import { project, sha, serialize } from "./blind-data.mjs";

const [sourceArg, baseRef, destArg, reviewerArg] = process.argv.slice(2);
assert(
  sourceArg && baseRef && destArg,
  "Supply the local Fixit checkout, trusted base ref and a new output directory",
);
const source = resolve(sourceArg),
  dest = resolve(destArg),
  reviewer = reviewerArg ? resolve(reviewerArg) : project;
const temp = mkdtempSync(join(tmpdir(), "aether-fixit-"));
const target = join(temp, "target");
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|HOME|USERPROFILE|TEMP|TMP|TMPDIR|LOCALAPPDATA|PROGRAMFILES)$/i.test(
      key,
    ),
  ),
);
Object.assign(env, {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_NO_LAZY_FETCH: "1",
  GIT_TERMINAL_PROMPT: "0",
  AETHERREVIEW_HOME: join(temp, "settings"),
});
const git = (cwd, args, input) =>
  execFileSync(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "user.name=Acceptance fixture",
      "-c",
      "user.email=fixture@example.invalid",
      ...args,
    ],
    { cwd, env, input, encoding: "utf8", timeout: 45000 },
  ).trimEnd();
try {
  assert.match(
    git(source, ["remote", "get-url", "origin"]),
    /^https:\/\/github\.com\/Nikhil1869\/Fixit(?:\.git)?$/i,
  );
  const upstreamBase = git(source, [
    "rev-parse",
    "--verify",
    "--end-of-options",
    baseRef + "^{commit}",
  ]);
  const candidate = git(reviewer, ["rev-parse", "HEAD"]);
  assert.equal(
    git(reviewer, ["status", "--porcelain", "--untracked-files=no"]),
    "",
    "Use a clean reviewer revision",
  );
  const rawWorkflow = readFileSync(
    join(reviewer, ".github/workflows/pr-static-review.yml"),
    "utf8",
  );
  const workflow = parse(rawWorkflow);
  assert.deepEqual(Object.keys(workflow.on), ["pull_request_target"]);
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const steps = workflow.jobs["static-review"].steps;
  assert.equal(steps[0].with.ref, "${{ github.workflow_sha }}");
  steps[0].with.ref = candidate;
  workflow.jobs["static-review"].steps = steps.filter(
    (step) => !["forge", "forge-install"].includes(step.id),
  );
  const shell = steps.at(-1);
  assert.equal(shell["working-directory"], "target");
  assert.equal(shell.shell, "bash");
  delete shell.env.FORGE_READY;
  shell.run = shell.run.replace(
    /^[ ]*if \[\[ "\$FORGE_READY" == success \]\]; then\n[^]*?^fi\n/m,
    "",
  );
  const downstream = stringify(workflow, { lineWidth: 0 });
  assert.doesNotMatch(downstream, /FORGE_READY|AETHER_FORGE_|mcp-forge/);
  for (const step of workflow.jobs["static-review"].steps) {
    if (step.uses) assert.match(step.uses, /^actions\/(?:checkout|setup-node)@[a-f0-9]{40}$/);
    if (step.uses?.startsWith("actions/checkout@"))
      assert.equal(step.with["persist-credentials"], false);
  }
  git(temp, ["clone", "--quiet", "--shared", "--local", "--no-checkout", "--", source, target]);
  git(target, ["remote", "set-url", "origin", "."]);
  symlinkSync(reviewer, join(temp, "reviewer"), process.platform === "win32" ? "junction" : "dir");
  const files = ["aetherreview-acceptance/defect.ts", "aetherreview-acceptance/control.ts"];
  const workflowPath = ".github/workflows/aetherreview-static.yml";
  assert.equal(
    git(target, [
      "ls-tree",
      "--name-only",
      upstreamBase,
      "--",
      workflowPath,
      "aetherreview-acceptance",
    ]),
    "",
  );
  git(target, ["read-tree", upstreamBase]);
  const workflowBlob = git(target, ["hash-object", "-w", "--stdin"], downstream);
  git(target, ["update-index", "--add", "--cacheinfo", "100644", workflowBlob, workflowPath]);
  const base = git(target, [
    "commit-tree",
    git(target, ["write-tree", "--missing-ok"]),
    "-p",
    upstreamBase,
    "-m",
    "Trusted workflow installation fixture",
  ]);
  const createHead = (parent, condition) => {
    for (const [i, file] of files.entries()) {
      const code =
        "export function isText(value: unknown) {\n  return typeof value === " +
        JSON.stringify(i === 0 ? condition : "string") +
        ";\n}\n";
      const blob = git(target, ["hash-object", "-w", "--stdin"], code);
      git(target, ["update-index", "--add", "--cacheinfo", "100644", blob, file]);
    }
    return git(target, [
      "commit-tree",
      // The base may be a blobless clone. Only the two new fixture blobs are needed.
      git(target, ["write-tree", "--missing-ok"]),
      "-p",
      parent,
      "-m",
      "Acceptance fixture",
    ]);
  };
  const defect = createHead(base, "text"),
    clean = createHead(defect, "string");
  // No base or head file needs to enter the working tree. Fetch only from this disposable clone.
  const merge = (head) =>
    git(target, ["commit-tree", head + "^{tree}", "-p", base, "-p", head, "-m", "Local PR merge"]);
  const testRepo = { full_name: "Nikhil1869/Fixit" };
  const artifacts = new Map();
  const replay = (name, head, fetched, expected) => {
    git(target, ["update-ref", "refs/pull/1/merge", merge(fetched)]);
    git(target, ["update-ref", "-d", "refs/aetherreview/event-merge"]);
    const event = {
      number: 1,
      action: "synchronize",
      repository: testRepo,
      pull_request: {
        number: 1,
        base: { repo: testRepo, sha: base },
        head: { repo: testRepo, sha: head },
      },
    };
    writeFileSync(join(temp, "event.json"), serialize(event));
    const summary = join(temp, "summary.md");
    writeFileSync(summary, "");
    const bash =
      process.platform === "win32"
        ? join(process.env.ProgramFiles, "Git/bin/bash.exe")
        : "/bin/bash";
    const result = spawnSync(bash, ["-eo", "pipefail", "-c", shell.run], {
      cwd: target,
      encoding: "utf8",
      env: {
        ...env,
        GITHUB_EVENT_NAME: "pull_request_target",
        PR_NUMBER: "1",
        GITHUB_WORKSPACE: "..",
        GITHUB_STEP_SUMMARY: "../summary.md",
        GITHUB_EVENT_PATH: "../event.json",
        GITHUB_REPOSITORY: testRepo.full_name,
      },
      timeout: 105000,
    });
    if (result.error) throw result.error;
    const report = readFileSync(summary, "utf8");
    assert.equal(result.status, expected, result.stderr + report);
    if (name === "stale") assert.match(report, /inconclusive/);
    else {
      assert(report.includes(head) && report.includes(candidate));
      assert.match(report, /Analyzed 2 of 2 selected JS\/TS/);
      assert(report.includes(name === "defect" ? " · findings" : " · passed"));
      const anchors = [...report.matchAll(/aetherreview-acceptance\/(\w+\.ts):(\d+)/g)].map((m) => [
        m[1],
        m[2],
      ]);
      assert.deepEqual(anchors, name === "defect" ? [["defect.ts", "2"]] : []);
    }
    artifacts.set(name + "-summary.md", report);
  };
  replay("defect", defect, defect, 2);
  replay("clean", clean, clean, 0);
  replay("stale", defect, clean, 1);
  artifacts.set(
    "01-defect-and-control.patch",
    git(target, ["diff", "--no-ext-diff", "--no-textconv", base, defect, "--", ...files]) + "\n",
  );
  artifacts.set(
    "02-clean-update.patch",
    git(target, ["diff", "--no-ext-diff", "--no-textconv", defect, clean, "--", ...files]) + "\n",
  );
  artifacts.set(
    "00-install-static-workflow.patch",
    git(target, [
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      upstreamBase,
      base,
      "--",
      workflowPath,
    ]) + "\n",
  );
  git(target, ["read-tree", upstreamBase]);
  for (const [patch, expected] of [
    ["00-install-static-workflow.patch", base],
    ["01-defect-and-control.patch", defect],
    ["02-clean-update.patch", clean],
  ]) {
    git(target, ["apply", "--cached", "--whitespace=error", "-"], artifacts.get(patch));
    assert.equal(
      git(target, ["write-tree", "--missing-ok"]),
      git(target, ["rev-parse", expected + "^{tree}"]),
    );
  }
  artifacts.set("pr-static-review.yml", downstream);
  mkdirSync(dest);
  for (const [name, bytes] of artifacts) writeFileSync(join(dest, name), bytes, { flag: "wx" });
  writeFileSync(
    join(dest, "manifest.json"),
    serialize({
      kind: "local rehearsal",
      repository: testRepo.full_name,
      upstreamBase,
      base,
      candidate,
      syntheticDefectHead: defect,
      syntheticCleanHead: clean,
      files: Object.fromEntries([...artifacts].map(([name, bytes]) => [name, sha(bytes)])),
    }),
  );
  console.log("Local workflow rehearsal passed: defect 2, clean 0, stale 1.");
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
