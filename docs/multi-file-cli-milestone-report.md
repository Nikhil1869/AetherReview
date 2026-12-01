# Multi-file analysis and CLI verification · December 1, 2026

**Release decision: hold.** The CLI and restricted worker reviewed multiple files locally on Windows. Static detection still misses all 30 labeled defects in the known public regression partition. Independent blind results and exact-head hosted CI remain outstanding.

## Source and architecture

| Repository   | Preserved Phase 3 SHA                      | Local implementation SHA                   | Branch                     |
| ------------ | ------------------------------------------ | ------------------------------------------ | -------------------------- |
| AetherReview | `51919473a490bd6730e5b379de73e6b7d34492b8` | `a9f47d34b17835c87e39c1e60afa62b67aaef69d` | `codex/multifile-cli`      |
| MCP Forge    | `f3ff828de6ba321a3a71ffdca6780ff901e2e3a9` | `186e599dd7d292a1af3f4683e415a302635703ae` | `codex/multifile-analysis` |

The six-case exporter and scorer are in `318e78b45ed6f45edbd229e63b3676bca681fc47`. The report and raw predictions follow in a separate documentation commit. Forge’s local branch tip is `d33b2a860cc98a6f28ce2085f3a8e5ca8ab93225`, which adds the manual CI verification workflow after the implementation commit. Phase 3 passed 336 AetherReview tests and 82 Forge tests on each Windows runtime before the changes. One concurrent Forge baseline run on Node 22 exceeded the legacy stdio test deadline. A serial rerun passed the same code and timeout before development.

```mermaid
flowchart TD
  CLI[AetherReview CLI] --> P[Review pipeline]
  P --> Git[Local Git reader]
  P --> Adapter[Optional MCP stdio client]
  Adapter --> List[Forge read-only file listing]
  Git --> Engine[Direct static or optional model analysis]
  List -->|related working-tree path metadata| P
  Engine --> Report[Source validation and coverage]
  Report --> Output[Terminal, interactive browser, JSON, Markdown, SARIF]
  Operator[Operator preview and one-shot grant] --> Forge[Forge analysis tool]
  Forge --> Snapshot[Allowlisted immutable Git blobs and hashes]
  Snapshot --> Worker[Restricted QuickJS worker]
  Worker --> Core[Shared file-local static rules]
  Core --> Validate[Forge host validates evidence and identity]
```

- `src/engine/snapshotSet.ts` verifies version 2 identity, changed ranges, paths and budgets. `snapshotFile.ts` supplies the existing static engine with in-memory source. The version 1 entry point remains available. [Snapshot contract](snapshot-analysis.md)
- `src/engine/localGit.ts` binds committed comparisons to resolved Git objects and checks regular-file modes for commit and index reads. `forgeContext.ts` implements the time-bounded SDK adapter. The CLI invokes the direct engine and only discovers and calls the context listing tool.
- `src/engine/pipeline.ts` records coverage and truncated static diagnostics. `report.ts`, `src/cli/index.ts` and `src/tui/LocalFindings.tsx` present the same reviewed findings. `prValidation.ts` contains the offline event and verdict functions. [CLI examples](cli-reference.md) · [Actions design and trust requirements](github-actions-design.md)
- In Forge, `snapshot.mjs`, `set.mjs` and the analysis service in `src/services/aetherreview/` implement immutable bulk selection, approval and validation. `worker.mjs` and `run.mjs` enforce the isolated invocation and instrument time. `scripts/approve-analysis.mjs` supports ordered manifests.

## Verification

| Windows check                                               | Node 22.23.4 | Node 24.16.0 |
| ----------------------------------------------------------- | -----------: | -----------: |
| AetherReview full suite                                     |      375/375 |      375/375 |
| Forge serial suite, real artifact enabled                   |        94/94 |        94/94 |
| CLI build and optional snapshot build                       |       Passed |       Passed |
| Real CLI → Forge metadata and fallback, JSON/Markdown/SARIF |       Passed |       Passed |

On each runtime the package smoke packed the CLI, installed it in an isolated prefix, exercised local and simulated remote read-only reviews, handled invalid model output and uninstalled it. AetherReview passed TypeScript, ESLint and Prettier. The Node 24 V8 run measured 79.36% statements, 70.33% branches, 84.70% functions and 81.86% lines. Existing thresholds passed. Two tests exceeded their unchanged 5-second deadlines in a concurrent Node 22 run during local-model inference. A full serial rerun passed all 375 tests without changing the test code or deadlines. Forge passed syntax, ESLint and Prettier checks. The isolated artifact built on both runtimes had SHA-256 `50cd033130815f221b1043627889977c5c81e044a114845e9854874e9aab3041`.

The real Inspector CLI 2.15.0 listed the approved local Forge repository and invoked `aetherreview_analyze` for two committed files at its Phase 3 SHA. Both completed. A separate SDK integration combined a valid JS/TS finding, an unsupported file and a malformed file. It retained the verified line-2 finding, reported one fully analyzed file, and rejected both a modified grant and replay. Host tests cover unknown paths/rules, false completion, evidence mismatch and a range ending on a phantom trailing line. The Ink browser test exercises navigation, filtering, remediation and a partial result.

The end-to-end CLI fixture reviewed two changed files and found both expected diagnostics. An unavailable Forge server produced identical findings and an explicit context limitation. HEAD, refs, index bytes and working files matched before and after. On Node 24, CLI startup took 1.03 s, enriched JSON 15.29 s (5.12 s context), fallback 3.54 s, Markdown 5.14 s and SARIF 4.69 s. Node 22 measured 0.98, 5.67 (1.24 context), 5.07, 9.25 and 11.37 seconds respectively. Each export starts a new CLI and reruns the review. These are single end-to-end observations under shared machine load. Reproduce with `node scripts/evaluation/forge-preview.mjs ABSOLUTE_FORGE_SRC_INDEX`.

The authorized anonymous GitLab MR and GitHub PR both passed live fork, source-line and preview checks. GitHub initially returned HTTP 403 on metadata or diff retrieval with zero anonymous quota remaining. A later targeted retry completed in 141.30 seconds. GitLab had passed in the earlier combined run. The tests used GET only and a deterministic local reviewer stub. The restricted-token and disposable publication exercises still require a dedicated target and authorization.

Both repositories configure Windows, macOS and Ubuntu with Node 22/24. This Windows machine had no installed WSL runtime. Neither local commit was pushed. All hosted matrix jobs, Linux/macOS execution and exact-SHA cross-platform evidence remain pending. Forge’s manual dispatch checks out the fixed AetherReview implementation SHA, builds and verifies its expected SHA-256, and runs both integration directions. Its workflow structure and pin were checked locally. Dispatch requires the trusted revision to be reachable on GitHub and permission to run. Ordinary Forge push and PR jobs skip the real-engine tests without those artifact variables.

## Accuracy on known data

The replay used the existing public ESLint cases, scoring program and labels. Six-file batches retain the established rule that an incomplete batch counts as inconclusive for all six cases. Individual trials isolate parser abstentions. The raw output and scorer results are versioned. [Frozen predictions, scores and hashes](evaluation/2026-12-01/scores.json) · [Artifact manifest](evaluation/2026-12-01/manifest.json)

| Static run                    | Verified findings | Recall | Strict accuracy | False findings | Missed | Inconclusive | p50 / p95 seconds | Peak CLI MiB |
| ----------------------------- | ----------------: | -----: | --------------: | -------------: | -----: | -----------: | ----------------: | -----------: |
| Development, six-file         |             18/18 |  18/30 |           48/60 |              0 |     12 |            0 |       4.80 / 5.51 |        104.1 |
| Public regression, six-file   |               0/0 |   0/30 |           26/60 |              0 |     30 |           12 |       4.19 / 4.96 |        105.2 |
| Development, individual       |             18/18 |  18/30 |           48/60 |              0 |     12 |            0 |       4.89 / 9.84 |        112.8 |
| Public regression, individual |               0/0 |   0/30 |           29/60 |              0 |     30 |            2 |       2.88 / 3.87 |        109.9 |

Development finding precision was 100%. Regression precision is undefined with zero findings. There were zero delivered invalid locations, evidence mismatches or excess duplicate findings. Both replays used the committed AetherReview implementation SHA above. The static parser and rules were unchanged. The current verdict rates reproduce the November public results.

The 30 positive public cases comprise fallthrough (4), unsafe finally (4), duplicate keys (4), constant binary expressions (4), invalid typeof comparisons (4), await in loops (4), unreachable loops (3) and loss of numeric precision (3). None has a dedicated rule in this engine. One duplicate-key positive and one negative use legacy octal syntax and the parser abstained. The observations identify missing rule coverage and two syntax abstentions. They do not establish a retrieval, changed-line or multi-file resolution defect. The seven supported rules cover fresh-literal comparisons, sparse array initializers, duplicate cases, duplicate parameters, selected unreachable statements, NaN comparisons and async Promise executors. Their diagnostics are file-local.

The prior matched local-model study found 1/30 development defects with AI alone and 19/30 with hybrid. Both missed 30/30 public regression defects. Those results belong to the earlier model run. This milestone also ran a separate six-case public synthetic comparison. Static found 0/3 defects. The 1.5B llama.cpp model and its hybrid each found 2/3 with three false findings and one inconclusive case. Ollama 3B produced six inconclusive cases. These development results and the deterministic loopback control are documented with per-case time, RSS, adjudications and reproduction commands in the [six-case evidence](evaluation/2026-12-01/six/README.md). Hosted inference was not used. The 90% precision, 85% recall and 90% strict accuracy release gates remain in effect. Genuinely unseen inputs and a separately held label file remain outstanding. [Earlier matched results](evaluation/2026-11-29/README.md) · [Independent evaluation procedure](blind-evaluation.md)

To replay static results, run `npm run build`, run `node scripts/evaluation/run-corpus.mjs static all 6` and `node scripts/evaluation/run-corpus.mjs static all 1` into separate JSONL files, then use `node scripts/evaluation/score-corpus.mjs docs/evaluation/2026-12-01 static-batched.jsonl` or substitute the individual file. To score new output, use a separate directory containing both captures and the empty adjudication JSON from this run.

## Bounded worker performance

Each selection contains committed 8,188-byte synthetic text files with one verified finding per file. The timed interval starts after operator approval and includes immutable selection, worker startup, evaluation and validation. The guest evaluation measurement includes decoding, hashing, parsing, rule traversal and result serialization. The host validation interval covers the returned report. RSS includes the worker and is a process-lifetime high-water mark. The measurements are one trial per size under shared load.

| Files |   Bytes | Review ms | Worker ms | Guest evaluation ms | Validation ms | Process peak KiB |
| ----: | ------: | --------: | --------: | ------------------: | ------------: | ---------------: |
|     1 |   8,188 |     8,597 |     6,843 |                 282 |         30.99 |          129,296 |
|     5 |  40,940 |    11,920 |     7,873 |                 789 |          7.57 |          132,660 |
|    10 |  81,880 |    11,089 |     6,984 |               1,440 |          7.40 |          133,432 |
|    16 | 131,008 |    22,912 |    11,257 |               2,834 |          3.24 |          136,844 |

The maximum selected bytes approached the 128 KiB cap. The cases use long comments to size the inputs. Deeply nested syntax and expensive parser paths can behave differently. Reproduce in Forge with the reviewed bundle pinned in `AETHER_TEST_BUNDLE` and `AETHER_TEST_SHA256` and run `node scripts/bench-analysis.mjs`.

## Security and release blockers

The host verifies Git object identity and pins the engine, exact selection, content digests, ranges and limits to a single-use grant. The worker has an empty environment, a private QuickJS runtime with no host I/O bindings, a 192 MiB guest heap limit and a 20-second worker deadline. The operator-controlled artifact, MCP installation, account and private grant directory remain trusted. Windows ACLs require operator verification. The host verifies source and origin against the pinned worker; the rule's semantic decision comes from that worker. Source text and model suggestions remain untrusted. The diagnostics concern behaviors recognized by the implemented checks.

Runtime dependency audits found zero advisories in both projects. Forge's full audit found zero. AetherReview's full audit reported one low esbuild development-server advisory on Windows. No dependency upgrade or release-risk acceptance was made here. [esbuild advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr)

Release blockers are the public recall deficit, independent blind evaluation, disposable restricted-credential publication and stale-head/recovery acceptance, and exact candidate CI. A Windows package smoke or read-only integration success cannot establish those gates. Cross-file semantic rules, broader Forge metadata and optional model-quality work are separate improvements. The next automation milestone is the trusted-policy, read-only PR validator documented in the [Actions design](github-actions-design.md). Both repositories remain local, with no merge, registry publication, release or remote comment.
