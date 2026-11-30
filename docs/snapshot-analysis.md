# Analysis-only snapshot interface

Build the optional artifact with `npm run build:snapshot`. The output is `dist-analysis/snapshot.global.js`. Build the usual CLI with `npm run build`. The two artifacts have independent entry points. The package distribution continues to include the CLI in `dist/`.

A sandbox host calls `AetherAnalysis.analyzeSnapshot({version: 1, path, revision, text})` and awaits its result. Supply one UTF-8 source file of up to 32 KiB, its repository-relative path and its full lowercase Git commit ID. Paths and text are untrusted. Only feed this interface a snapshot the operator has approved.

The adapter presents the supplied lines as additions to AetherReview's existing in-memory TypeScript analyzer. It uses the same AST checks and diagnostic messages as the static CLI path. It has no publisher, provider, credentials client, plug-in loader, project discovery or filesystem reader. The host owns authorization, isolation, cancellation, artifact verification and output validation.

A result echoes the version, path and revision. Each finding has a rule, severity, explanation, one-based inclusive line interval, and exact first-line evidence. The adapter returns at most 16 findings, with a maximum of 512 characters per evidence line. The status is `complete` when the static rules finish inspecting the selected file and all findings fit. It is `partial` for skipped input, a parser abstention or omitted diagnostics, and `unsupported` for other file types. Malformed requests reject the promise. A complete empty result certifies only that this rule set emitted zero findings.

The upstream unit tests check agreement with the CLI engine and exercise invalid inputs and partial coverage. MCP Forge independently verifies each response against its immutable Git blob.
