// Rehearse the actual Actions summary step with local Git objects and synthetic source.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { Buffer } from "node:buffer";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import console from "node:console";
import { parse } from "yaml";
import { project, sha, serialize } from "./blind-data.mjs";

const [sourceArg, baseRef, destArg, reviewerArg] = process.argv.slice(2);
assert(
  sourceArg && baseRef && destArg && reviewerArg,
  "Supply the local Fixit checkout, trusted base ref, a new output directory and a clean built pinned reviewer",
);
const source = resolve(sourceArg),
  dest = resolve(destArg),
  reviewer = resolve(reviewerArg);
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
  const candidate = "e9a2ad5dca42b7bce37d43c1fb2f2091b24c2431";
  assert.equal(git(reviewer, ["rev-parse", "HEAD"]), candidate);
  assert.equal(git(reviewer, ["status", "--porcelain", "--untracked-files=no"]), "");
  const downstream = readFileSync(join(project, ".github/workflows/pr-static-review.yml"), "utf8");
  const workflow = parse(downstream);
  const shell = workflow.jobs["static-review"].steps.at(-1);
  assert.equal(shell["working-directory"], "target");
  assert.equal(shell.shell, "bash");
  git(temp, ["clone", "--quiet", "--shared", "--local", "--no-checkout", "--", source, target]);
  git(target, ["remote", "set-url", "origin", "."]);
  symlinkSync(reviewer, join(temp, "reviewer"), process.platform === "win32" ? "junction" : "dir");
  const run = (...args) => git(target, args);
  const workflowPath = ".github/workflows/aetherreview-static.yml";
  const defectPath = "aetherreview-acceptance/defect.ts";
  const defect = "a0317b10638a3d9bfbac390e32657c528514e91c";
  // A shallow clone only copies advertised branches. Fetch the exact archived PR object locally.
  run("fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--", source, defect);
  const fixtureBase = run("rev-parse", defect + "^");
  const fixture = join(project, "docs/evaluation/2026-12-03/fixit");
  const frozen = JSON.parse(readFileSync(join(fixture, "manifest.json"), "utf8"));
  const loadPatch = (name) => {
    const bytes = readFileSync(join(fixture, name), "utf8");
    assert.equal(sha(bytes), frozen.files[name]);
    return bytes;
  };
  const defectPatch = loadPatch("01-defect-and-control.patch");
  const cleanPatch = loadPatch("02-clean-update.patch");
  const diff = (from, to) =>
    run("diff", "--no-ext-diff", "--no-textconv", "--abbrev=7", from, to) + "\n";
  assert.equal(diff(fixtureBase, defect), defectPatch);
  assert.equal(
    run("rev-parse", upstreamBase + ":" + workflowPath),
    "bb325ccbc39ca3cebd9ede8952cc25c894cb9914",
  );
  assert.equal(run("ls-tree", "--name-only", upstreamBase, "--", "aetherreview-acceptance"), "");
  const stage = (path, body) => {
    const blob = git(target, ["hash-object", "-w", "--stdin"], body);
    run("update-index", "--add", "--cacheinfo", "100644", blob, path);
  };
  const commit = (parent, message) =>
    run("commit-tree", run("write-tree"), "-p", parent, "-m", message);
  const apply = (patch) => git(target, ["apply", "--cached", "--whitespace=error", "-"], patch);
  run("read-tree", upstreamBase);
  stage(workflowPath, downstream);
  const base = commit(upstreamBase, "Local workflow migration");
  const replacement = diff(upstreamBase, base);
  run("read-tree", upstreamBase);
  apply(replacement);
  assert.equal(run("write-tree"), run("rev-parse", base + "^{tree}"));
  assert.equal(run("diff", "--cached", "--name-status", upstreamBase), "M\t" + workflowPath);
  run("update-ref", "--no-deref", "HEAD", base);
  run("update-ref", "refs/heads/master", base);
  run("read-tree", defect);
  apply(cleanPatch);
  const clean = commit(defect, "Local correction only");
  assert.equal(diff(defect, clean), cleanPatch);

  const artifacts = new Map();
  const trials = [];
  const testRepo = { full_name: "Nikhil1869/Fixit" };
  const replay = (name, head, expected, options = {}) => {
    // The fixture branch predates the proposed base workflow change.
    run("read-tree", head);
    if (!options.workflowChange) stage(workflowPath, downstream);
    const merge = run(
      "commit-tree",
      run("write-tree"),
      "-p",
      base,
      "-p",
      options.wrongParent ?? head,
      "-m",
      "Synthetic merge",
    );
    run("update-ref", "refs/pull/5/head", options.liveHead ?? head);
    if (options.missing) run("update-ref", "-d", "refs/pull/5/merge");
    else run("update-ref", "refs/pull/5/merge", merge);
    run("update-ref", "-d", "refs/aetherreview/event-merge");
    const event = {
      action: options.action ?? "synchronize",
      number: 5,
      repository: testRepo,
      pull_request: {
        number: 5,
        draft: true,
        base: { repo: testRepo, sha: base },
        head: { sha: head, repo: options.fork ? { full_name: "contributor/Fixit" } : testRepo },
      },
    };
    writeFileSync(join(temp, "event.json"), options.malformed ? "{" : serialize(event));
    const summary = join(temp, "summary.md");
    writeFileSync(summary, "");
    const bash =
      process.platform === "win32"
        ? join(process.env.ProgramFiles, "Git/bin/bash.exe")
        : "/bin/bash";
    // Move only the disposable remote ref after the real CLI has produced its result.
    const advanceAfterReview = `node() {
      local code=0
      command node "$@" || code=$?
      git update-ref refs/pull/5/head ${clean}
      return "$code"
    }\n`;
    const script = options.advance ? advanceAfterReview + shell.run : shell.run;
    const result = spawnSync(bash, ["-eo", "pipefail", "-c", script], {
      cwd: target,
      encoding: "utf8",
      timeout: 105000,
      env: {
        ...env,
        GITHUB_EVENT_NAME: "pull_request",
        PR_NUMBER: "5",
        GITHUB_REF: "refs/pull/5/merge",
        GITHUB_BASE_REF: "master",
        GITHUB_SHA: merge,
        WORKFLOW_SHA: merge,
        HEAD_SHA: head,
        BASE_SHA: base,
        RUNNER_TEMP: "..",
        GITHUB_WORKSPACE: "..",
        GITHUB_STEP_SUMMARY: "../summary.md",
        GITHUB_EVENT_PATH: "../event.json",
        GITHUB_REPOSITORY: testRepo.full_name,
        ...options.env,
      },
    });
    if (result.error) throw result.error;
    const report = readFileSync(summary, "utf8");
    assert.equal(result.status, expected, name + " " + result.stderr + report);
    assert.equal(run("rev-parse", "HEAD"), base);
    assert(!existsSync(join(target, "EXECUTED")));
    assert(!existsSync(join(target, defectPath)));
    if (expected === 1) {
      assert.match(report, /inconclusive|incomplete|could not be verified/i);
      assert(!report.includes(" · passed"));
    } else {
      for (const id of [merge, head, base, candidate]) assert(report.includes(id));
      assert(report.includes("PR #5 · " + head + " · " + (expected === 2 ? "findings" : "passed")));
      // The hostile ESLint config is itself a JS module, reviewed only as source.
      if (name === "hostile-metadata") {
        assert.match(report, /Analyzed 3 of 3 selected JS\/TS/);
        assert.match(report, /4 changed file.*outside the JS\/TS new-side scope/);
      } else {
        assert.match(report, /Analyzed 2 of 2 selected JS\/TS/);
      }
      const anchors = [...report.matchAll(/aetherreview-acceptance\/(\w+\.ts):(\d+)/g)].map((m) => [
        m[1],
        m[2],
      ]);
      assert.deepEqual(anchors, expected === 2 ? [["defect.ts", "2"]] : []);
      if (expected === 2) assert(report.includes('Evidence —   return typeof value === "text";'));
      else assert(!report.includes("Evidence —"));
    }
    trials.push({ name, head, merge, exit: result.status });
    artifacts.set(name + "-summary.md", report);
    return report;
  };
  replay("defect", defect, 2, { action: "reopened" });
  replay("fork", defect, 2, { action: "opened", fork: true });
  replay("clean", clean, 0);
  replay("stale", defect, 1, { liveHead: clean });
  const superseded = replay("superseded", defect, 1, { advance: true });
  assert.match(superseded, /Refs changed during analysis/);
  assert(!superseded.includes("defect.ts:2"));
  replay("missing-merge", defect, 1, { missing: true });
  replay("wrong-parents", defect, 1, { wrongParent: clean });
  replay("wrong-base", defect, 1, { env: { BASE_SHA: fixtureBase } });
  replay("wrong-workflow", defect, 1, { env: { WORKFLOW_SHA: base } });
  replay("wrong-merge", defect, 1, { env: { GITHUB_SHA: base, WORKFLOW_SHA: base } });
  replay("malformed-event", defect, 1, { malformed: true });
  replay("shell-input", defect, 1, { env: { PR_NUMBER: "5; touch EXECUTED" } });
  run("read-tree", defect);
  stage(workflowPath, downstream + "# modified\n");
  const changed = commit(defect, "Changed workflow");
  assert.match(
    replay("workflow-change", changed, 1, { workflowChange: true }),
    /independent review/,
  );
  run("read-tree", defect);
  stage(
    "package.json",
    JSON.stringify({ scripts: { postinstall: "touch EXECUTED", build: "touch EXECUTED" } }),
  );
  stage(".aetherreview.yml", "exclude: ['**']\n");
  stage("touch-$(touch EXECUTED).txt", "data\n");
  stage("eslint.config.mjs", 'throw new Error("Untrusted configuration executed");\n');
  stage("run.sh", "touch EXECUTED\n");
  replay("hostile-metadata", commit(defect, "$(touch EXECUTED)"), 2);
  run("read-tree", defect);
  // U+FFFD replacement during UTF-8 decoding must fail the original Git blob digest.
  stage("lossy.ts", Buffer.from([47, 47, 255, 10]));
  stage("broken.ts", "const = ;\n");
  stage("large.ts", "//" + "x".repeat(262145) + "\n");
  const partial = replay("partial", commit(defect, "Partial coverage"), 1);
  assert.match(partial, /Analyzed 2 of 5/);
  assert(partial.includes("aetherreview-acceptance/defect.ts:2"));
  artifacts.set("01-defect-and-control.patch", defectPatch);
  artifacts.set("02-clean-update.patch", cleanPatch);
  artifacts.set("00-replace-static-workflow.patch", replacement);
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
      defectHead: defect,
      trials,
      syntheticCleanHead: clean,
      files: Object.fromEntries([...artifacts].map(([name, bytes]) => [name, sha(bytes)])),
    }),
  );
  console.log("Local workflow rehearsal passed (" + trials.length + " cases).");
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
