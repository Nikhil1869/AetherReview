import { z } from "zod";
import type { ReviewOutcome } from "./pipeline.js";
import { meetsGate, renderMarkdown } from "./report.js";
import type { Severity } from "./types.js";

const repository = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const ref = z.object({ sha, repo: z.object({ full_name: repository }) });
const event = z.object({
  action: z.enum(["opened", "reopened", "synchronize"]),
  number: z.number().int().positive().safe(),
  repository: z.object({ full_name: repository }),
  pull_request: z.object({ number: z.number().int().positive(), base: ref, head: ref }),
});

/** Parse only the GitHub-supplied event file. The target allowlist comes from the trusted runner. */
export function prSnapshotRequest(eventName: string, expectedRepo: string, payload: unknown) {
  const data = event.parse(payload);
  const pr = data.pull_request;
  if (
    eventName !== "pull_request" ||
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
