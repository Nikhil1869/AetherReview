import { createHash } from "node:crypto";
import { stripVTControlCharacters } from "node:util";

import type { ReviewOutcome } from "./pipeline.js";
import type { Finding, Severity } from "./types.js";

const severityRank: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };

export function meetsGate(findings: Finding[], threshold: Severity): boolean {
  return findings.some((finding) => severityRank[finding.severity] >= severityRank[threshold]);
}

export function findingId(finding: Finding): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        finding.file,
        finding.line,
        finding.category,
        finding.evidence,
        ...(finding.rule ? [finding.rule] : []),
      ]),
    )
    .digest("hex");
}

export function markdownText(text: string): string {
  return stripVTControlCharacters(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@/g, "&#64;")
    .replace(/[\\`*_{}[\]()#!|~]/g, "\\$&");
}

export function coverageText(c: NonNullable<ReviewOutcome["coverage"]>) {
  const lines = [
    `Selected ${c.selected} file(s) · JS/TS ${c.supported} · analysis ${c.analysis} · ${c.durationMs} ms · deterministic gate ${c.deterministicGate ? "eligible" : "ineligible"}`,
  ];
  if (!c.deterministicGate && c.analysis === "static" && c.staticCompletePaths?.length)
    lines.push("Complete static coverage: " + c.staticCompletePaths.join(", "));
  if (c.repository)
    lines.push(`Repository ${c.repository}${c.baseRevision ? " · base " + c.baseRevision : ""}`);
  if (c.unsupportedPaths?.length)
    lines.push("Unsupported or deleted: " + c.unsupportedPaths.join(", "));
  if (c.forgeContext) {
    const f = c.forgeContext;
    if (f.modules?.length) lines.push("Forge related directories · " + f.modules.join(", "));
    if (f.directDependencies?.length)
      lines.push("Forge declared dependencies · " + f.directDependencies.join(", "));
    if (f.metadataIncomplete) lines.push("Some optional Forge metadata was unavailable.");
    lines.push(
      `Forge working-tree context: ${f.status}${f.truncated ? " (bounded listing)" : ""}${f.paths.length ? " · " + f.paths.join(", ") : ""}`,
    );
  }
  return lines;
}
export function renderMarkdown(outcome: ReviewOutcome): string {
  if (!("result" in outcome)) return `# AetherReview\n\n${markdownText(outcome.message)}`;
  const lines = ["# AetherReview", "", markdownText(outcome.result.summary)];
  if (outcome.coverage) lines.push("", ...coverageText(outcome.coverage).map(markdownText));
  if (outcome.omittedFiles)
    lines.push("", `${outcome.omittedFiles} changed file(s) unavailable or over budget.`);
  for (const finding of outcome.result.findings) {
    lines.push(
      "",
      `## ${markdownText(finding.title)}`,
      "",
      `${markdownText(finding.rule ?? finding.category)} · ${markdownText(finding.tool ?? "model")} · ${finding.severity} · ${finding.category} · ${markdownText(finding.file)}:${finding.line} · confidence ${finding.confidence}`,
      "",
      markdownText(finding.comment),
    );
    if (finding.evidence) lines.push("", `Evidence — ${markdownText(finding.evidence)}`);
    if (finding.suggestion) lines.push("", `Suggested fix — ${markdownText(finding.suggestion)}`);
  }
  return lines.join("\n");
}

export function renderSarif(outcome: ReviewOutcome) {
  const results =
    "result" in outcome
      ? outcome.result.findings.map((finding) => ({
          ruleId: finding.rule ?? finding.category,
          level: { critical: "error", warning: "warning", info: "note" }[finding.severity],
          message: { text: `${finding.title}\n\n${finding.comment}` },
          partialFingerprints: { aetherReviewFinding: finding.id ?? findingId(finding) },
          locations: [
            {
              physicalLocation: {
                artifactLocation: {
                  uri: finding.file.split("/").map(encodeURIComponent).join("/"),
                },
                region: { startLine: finding.line, endLine: finding.endLine ?? finding.line },
              },
            },
          ],
          properties: {
            confidence: finding.confidence,
            evidence: finding.evidence,
            suggestion: finding.suggestion,
            tool: finding.tool,
            verification: finding.verification,
            revision: finding.revision,
          },
        }))
      : [];
  return {
    version: "2.1.0",
    $schema: "https://docs.oasis-open.org/sarif/sarif/v2.1.0/cs01/schemas/sarif-schema-2.1.0.json",
    runs: [
      {
        tool: { driver: { name: "AetherReview" } },
        invocations: [
          { executionSuccessful: outcome.status !== "failed" && outcome.status !== "partial" },
        ],
        properties:
          "result" in outcome
            ? {
                status: outcome.status,
                headSha: outcome.headSha,
                coverage: outcome.coverage,
                omittedFiles: outcome.omittedFiles,
                ...(outcome.status === "partial"
                  ? { incompleteStage: outcome.incompleteStage }
                  : {}),
              }
            : { status: outcome.status, message: outcome.message },
        results,
      },
    ],
  };
}

export function renderRdjson(outcome: ReviewOutcome) {
  return {
    source: { name: "AetherReview" },
    diagnostics:
      "result" in outcome
        ? outcome.result.findings.map((f) => ({
            message: f.title + "\n" + f.comment,
            severity: { critical: "ERROR", warning: "WARNING", info: "INFO" }[f.severity],
            source: { name: f.tool ?? "AetherReview" },
            code: { value: f.rule ?? f.category },
            location: {
              path: f.file,
              range: { start: { line: f.line }, end: { line: f.endLine ?? f.line } },
            },
          }))
        : [],
  };
}
