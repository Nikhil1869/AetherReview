import { createHash } from "node:crypto";
import { z } from "zod";
import type { ReviewOutcome } from "./pipeline.js";
import { readLocalChanges } from "./localGit.js";
import { reviewDiff } from "./diff.js";
import { analyzeStatic } from "./staticReview.js";
import { inspectForgeContext } from "./forgeContext.js";
import { meetsGate, renderMarkdown } from "./report.js";
import type { Severity } from "./types.js";

const repository = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const ref = z.object({ sha, repo: z.object({ full_name: repository }) });
const event = z.object({
  action: z.enum(["opened", "reopened", "synchronize", "ready_for_review"]),
  number: z.number().int().positive().safe(),
  repository: z.object({ full_name: repository }),
  pull_request: z.object({ number: z.number().int().positive(), base: ref, head: ref }),
});

/** Parse only the GitHub-supplied event file. The target allowlist comes from the trusted runner. */
export function prSnapshotRequest(eventName: string, expectedRepo: string, payload: unknown) {
  const data = event.parse(payload);
  const pr = data.pull_request;
  if (
    (eventName !== "pull_request" && eventName !== "pull_request_target") ||
    data.repository.full_name !== expectedRepo ||
    pr.base.repo.full_name !== expectedRepo ||
    pr.number !== data.number
  )
    throw Error("Unexpected pull request event or target.");
  return {
    number: pr.number,
    repository: expectedRepo,
    base: pr.base.sha,
    head: pr.head.sha,
    sourceRepository: pr.head.repo.full_name,
    fork: pr.head.repo.full_name !== expectedRepo,
  };
}

/** Match the payload to the runner identities checked by the pinned workflow. */
export function matchesRunner(
  request: ReturnType<typeof prSnapshotRequest>,
  payload: unknown,
  env: NodeJS.ProcessEnv,
) {
  const base = z
    .object({ pull_request: z.object({ base: z.object({ ref: z.string().min(1) }) }) })
    .safeParse(payload);
  return (
    base.success &&
    env.GITHUB_EVENT_NAME === "pull_request" &&
    request.repository === env.GITHUB_REPOSITORY &&
    String(request.number) === env.PR_NUMBER &&
    base.data.pull_request.base.ref === env.GITHUB_BASE_REF &&
    request.base === env.BASE_SHA &&
    request.head === env.HEAD_SHA
  );
}

/** The trusted caller must resolve the event's merge base and apply an independently pinned policy. */
export function summarizePrValidation(
  request: ReturnType<typeof prSnapshotRequest>,
  mergeBase: string,
  trustedPolicy: boolean,
  outcome: ReviewOutcome,
  threshold: Severity,
) {
  const coverage = outcome.coverage;
  const verified =
    trustedPolicy &&
    sha.safeParse(mergeBase).success &&
    outcome.status === "completed" &&
    outcome.headSha === request.head &&
    coverage?.baseRevision === mergeBase &&
    coverage.analysis === "static" &&
    coverage.deterministicGate &&
    outcome.omittedFiles === 0 &&
    coverage.selected > 0 &&
    coverage.selected === coverage.staticAnalyzed &&
    coverage.supported === coverage.selected &&
    coverage.unsupportedPaths.length === 0 &&
    outcome.result.findings.every(
      (f) => f.verification === "rule-verified" && f.revision === request.head,
    );
  const status =
    verified && outcome.status === "completed"
      ? meetsGate(outcome.result.findings, threshold)
        ? "findings"
        : "passed"
      : "inconclusive";
  return {
    status,
    summary: `PR #${request.number} · ${request.head} · ${status}\n\n${renderMarkdown(outcome)}`,
  };
}

const supportedSource = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const policy = { maxPatchChars: 384_000, maxFindings: 25 };

export async function validatePrCheckout(
  cwd: string,
  request: ReturnType<typeof prSnapshotRequest>,
  mergeRef: string,
  signal?: AbortSignal,
) {
  // The fixed merge ref is written by the workflow's object-only fetch.
  const source = await readLocalChanges(
    cwd,
    {
      mode: "compare",
      base: request.base,
      head: request.head,
      mergeBase: true,
      mergeRef,
    },
    signal,
  );
  const selected = source.diffs.filter((f) => !f.deletedFile && supportedSource.test(f.newPath));
  const outsideScope = source.diffs.length - selected.length;
  const scope = `${outsideScope} changed file(s) outside the JS/TS new-side scope, including deletions.`;
  if (!selected.length) {
    return {
      status: "no-applicable-files" as const,
      summary: `# AetherReview · no applicable files\n\nPR #${request.number} · ${request.head}\n\n${scope}`,
    };
  }
  const started = Date.now();
  const diff = reviewDiff(selected, policy.maxPatchChars);
  const evidence = new Map<string, string>();
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  const coverage = await analyzeStatic(
    diff.files,
    async (path) => {
      const text = await source.getFile(source.root, path);
      if (text !== null) evidence.set(path, digest(text));
      return text;
    },
    request.head,
    signal,
  );
  const forgeContext = await inspectForgeContext(
    source.root,
    selected.map((file) => file.newPath),
    signal,
  );
  // Bind the buffered verdict to a second verified read. Never emit a stale
  // finding if an object disappears or its content changes during analysis.
  for (const path of coverage.analyzedPaths) {
    signal?.throwIfAborted();
    const text = await source.getFile(source.root, path);
    if (text === null || digest(text) !== evidence.get(path)) {
      return {
        status: "inconclusive" as const,
        summary:
          "# AetherReview · inconclusive\n\n" +
          (source.sourceErrors.has("MISSING_GIT_OBJECT")
            ? "MISSING_GIT_OBJECT"
            : "INVALID_SOURCE_DIGEST"),
      };
    }
  }
  const omittedFiles = selected.length - coverage.analyzed;
  const limited = coverage.findings.length > policy.maxFindings;
  const truncatedPaths = new Set(coverage.findings.slice(policy.maxFindings).map((f) => f.file));
  const incomplete = omittedFiles > 0 || limited;
  const shared = {
    headSha: request.head,
    omittedFiles,
    result: {
      findings: coverage.findings.slice(0, policy.maxFindings),
      summary: `Analyzed ${coverage.analyzed} of ${selected.length} selected JS/TS file(s). ${scope}${limited ? " Findings were truncated." : ""}`,
    },
    coverage: {
      selected: selected.length,
      supported: selected.length,
      unsupportedPaths: [],
      staticAnalyzed: coverage.analyzed,
      staticCompletePaths: coverage.analyzedPaths.filter((path) => !truncatedPaths.has(path)),
      analysis: "static" as const,
      deterministicGate: !incomplete,
      durationMs: Date.now() - started,
      baseRevision: source.baseSha,
      repository: request.repository,
      forgeContext,
    },
  };
  const outcome: ReviewOutcome = incomplete
    ? { ...shared, status: "partial", incompleteStage: "coverage" }
    : { ...shared, status: "completed" };
  const check = summarizePrValidation(request, source.baseSha ?? "", true, outcome, "warning");
  if (incomplete) {
    const codes = [...source.sourceErrors];
    check.summary += "\n\n" + (codes.length ? codes.join(", ") : "UNSUPPORTED_SNAPSHOT");
  }
  return { ...check, outcome };
}
