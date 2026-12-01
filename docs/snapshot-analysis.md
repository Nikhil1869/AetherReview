# Analysis-only snapshot interface

Build the optional artifact with `npm run build:snapshot`. The output is `dist-analysis/snapshot.global.js`. Build the usual CLI with `npm run build`. The two artifacts have independent entry points. The package distribution continues to include the CLI in `dist/`.

A sandbox host calls `AetherAnalysis.analyzeSnapshot({version: 1, path, revision, text})` and awaits its result. Supply one UTF-8 source file of up to 32 KiB, its repository-relative path and its full lowercase Git commit ID. Paths and text are untrusted. Only feed this interface a snapshot the operator has approved.

The adapter presents the supplied lines as additions to AetherReview's existing in-memory TypeScript analyzer. It uses the same AST checks and diagnostic messages as the static CLI path. It has no publisher, provider, credentials client, plug-in loader, project discovery or filesystem reader. The host owns authorization, isolation, cancellation, artifact verification and output validation.

A result echoes the version, path and revision. Each finding has a rule, severity, explanation, one-based inclusive line interval, and exact first-line evidence. The adapter returns at most 16 findings, with a maximum of 512 characters per evidence line. The status is `complete` when the static rules finish inspecting the selected file and all findings fit. It is `partial` for skipped input, a parser abstention or omitted diagnostics, and `unsupported` for other file types. Malformed requests reject the promise. A complete empty result certifies only that this rule set emitted zero findings.

The upstream unit tests check agreement with the CLI engine and exercise invalid inputs and partial coverage. MCP Forge independently verifies each response against its immutable Git blob.

## Approved sets (version 2)

A host calls `AetherAnalysis.analyzeSnapshotSet(request)`. The exact request fields are `version` (2), `repository` (allowlist ID), `revision` (full lowercase Git object ID), `snapshotId`, `mode` (static), `limits` and ordered `files`. Each file contains its portable relative `path`, UTF-8 `text`, lowercase `sha256`, `language` (javascript, typescript or unsupported) and `ranges`. Use null for the entire file, an empty array for zero changed lines, or up to 128 sorted and disjoint one-based inclusive pairs. Evidence is the exact first line. The start of a diagnostic must be selected. A multiline expression can end beyond the selected hunk.

The processor verifies all source digests before analyzing any member. The snapshot ID is SHA-256 over the UTF-8 JSON serialization of this tuple, without whitespace:

```text
[2, repository, revision, "static", [maxFiles, maxFileBytes, maxTotalBytes, maxFindings],
 files.map(f => [f.path, f.sha256, f.language, f.ranges])]
```

Limits are positive integers capped at 16 files, 32768 bytes per file, 131072 total bytes and 16 findings across the selection. Invalid envelopes, ambiguous paths, control bytes, mismatched content or budgets reject the entire request. Per-file results distinguish completed analysis, unsupported language and incomplete coverage. Syntax failures, sensitive input skipped by the engine and truncated diagnostics yield partial coverage. The engine uses the same parser independently for every selected file. It has no resolver for cross-file types or dataflow. A trusted host supplies the source bytes, controls the one-shot approval and owns the isolation boundary. See the [milestone report](multi-file-cli-milestone-report.md).
