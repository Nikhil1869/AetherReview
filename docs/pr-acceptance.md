# GitHub acceptance and independent quality verification

**Release recommendation: hold.** The two questions for this milestone are whether a real GitHub job reports the right revision and whether the reviewer finds enough real defects. Local rehearsal covers event handling and source mapping. All six hosted baseline jobs subsequently passed on the exact December 2 SHA. The new local detection changes, live Fixit acceptance gate and independent evaluation are tracked in the [December 3 engineering report](detection-quality.md).

## Known misses at the preserved baseline

Investigated the 24 positive cases missed at `8dd267fe0965794ed984e18a914a22ed2b7b4d43` using the published individual predictions, source and labels. Both public evaluation layouts missed the same 24 defects. Twenty-one cases fall outside implemented patterns. Two cases expose gaps in the implementation of existing rules. One produced a deliberate parser abstention. Batched inconclusive status can also affect other files in the same review. It does not explain the absent rule coverage. [Baseline predictions](evaluation/2026-12-02/static-individual.jsonl)

| Baseline family and case IDs                                                             | Cause and candidate behavior                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-fallthrough` · 42c5351752a5, 4bf5727f142e, 5b32f38e1f31, 5ca7153632a5                | Unsupported switch fallthrough. Proving normal completion and interpreting intentional-fallthrough comments need a separate policy.                                                                                                                            |
| `no-unsafe-finally` · 0279d5cb1e20, 1285ef347616, 26f266e38ad1, 2b359ed6c539             | Unsupported transfers out of finally blocks, including jumps to outer labels. Existing reachability checks answer a different question.                                                                                                                        |
| `no-constant-binary-expression` · 0020988d436b, 0056c8c5930c, 02cd3c5fd9d8, 030a2b72865b | Three unsupported nullishness and coercion patterns. Case 02cd3c5fd9d8 exposes an implementation gap where parentheses hid the fresh empty literal. The candidate unwraps parentheses, preserves strict equality semantics and anchors on the changed literal. |
| `no-await-in-loop` · 1a4224f1321b, 32cde94ab205, 3655f16f80eb, 550f9f56267c              | Unsupported loop-await policy. Serial execution can be intentional. An automatic behavioral defect claim needs stronger evidence.                                                                                                                              |
| `no-unreachable-loop` · 102c602b6ee7, 33697144cbac, 4d62ccfbf719                         | Unsupported loop back-edge analysis. Nested loops and labeled jumps need target-aware control flow.                                                                                                                                                            |
| `no-loss-of-precision` · 10bc5d9cde8a, 1ea7a890ff3d, 22a096db31c6                        | Previously unsupported. The candidate checks bounded decimal integers, including an exponent yielding an integer, against both the exact binary value and the observable decimal round trip. Fractional precision is outside this rule.                        |
| `no-dupe-keys` · 33301f0e2000                                                            | TypeScript parser diagnostic TS1121 on a legacy octal literal. The analyzer abstains on the recovered tree. The case stays in the denominator.                                                                                                                 |
| `valid-typeof` · 2ba7b6c301a8                                                            | Existing implementation handled invalid strings only. The candidate recognizes the built-in undefined binding and preserves local shadowing and dynamic scope exclusions.                                                                                      |

An exploratory exact-integer check reported a coarse decimal estimate on a labeled clean public case. Requiring the written digits also to differ from the decimal round trip removes that false finding. Independently written tests cover an exactly representable large integer, rounded coarse estimates, BigInt, ordinary fractions and a shadowed undefined parameter. Positive fixtures cross-check ESLint and require the exact changed line. No production ESLint plugin discovery, models or additional dependencies were introduced.

## Frozen public replay and Windows measurements

| Partition and layout                     | Finding precision | Defect recall | Strict accuracy | False findings | Misses | Inconclusive |
| ---------------------------------------- | ----------------: | ------------: | --------------: | -------------: | -----: | -----------: |
| Development, individual or six per batch |             18/18 |         18/30 |           48/60 |              0 |     12 |            0 |
| Known public regression, individual      |             10/10 |         10/30 |           39/60 |              0 |     20 |            2 |
| Known public regression, six per batch   |             10/10 |         10/30 |           33/60 |              0 |     20 |           12 |

All 120 source cases were replayed in both layouts. The scorer preserves the positive denominator on abstentions and gives strict credit only for complete correct cases. There were zero delivered evidence mismatches and zero invalid locations. The four additional public diagnoses are one built-in undefined comparison, one parenthesized strict comparison and two rounded decimal integers. The public result remains below the existing 85% recall and 90% strict-accuracy thresholds. The 90% precision threshold passed on this known sample. No unseen performance estimate is available. [Scores](evaluation/2026-12-02-acceptance/scores.json) · [File digests](evaluation/2026-12-02-acceptance/manifest.json)

Windows x64, Node 24.16.0. For each fixed PR comparison the table shows median wall and CLI CPU time and maximum CLI RSS across three runs. Wall time includes Git. The CLI resource counters exclude children. Verification and installs overlapped these trials.

| Fixed comparison | Selected coverage | Median wall | Median CLI CPU | Peak CLI RSS |
| ---------------- | ----------------: | ----------: | -------------: | -----------: |
| AetherReview     |       17/17 files |     14.88 s |         3.41 s |    117.5 MiB |
| MCP Forge        |       13/13 files |     10.19 s |         3.26 s |    127.6 MiB |

All six measured checks passed. The startup-only medians were 1.50 s and 0.89 s in the respective trials. Known public six-file reviews had a median wall time of 2.56 s and maximum CLI RSS of 110.2 MiB. The packed core installed in 61.82 s on this host and its one-file review took 1.17 s elapsed, 0.80 s CLI CPU and 107.9 MiB peak CLI RSS. The archive measured 71,835 bytes packed and 270,084 bytes unpacked before dependencies. Linux and macOS installation, runtime and memory require actual hosted measurement. [AetherReview samples](evaluation/2026-12-02-acceptance/benchmark-ar.json) · [Forge samples](evaluation/2026-12-02-acceptance/benchmark-forge.json)

## Acceptance evidence

The existing Fixit checkout’s cached `origin/master` was behind GitHub. A separate read-only, blob-filtered fetch supplied the published default-branch commit `8db2fe30d84b330c9afdc19cbc7bf6bda5e33c8c`. The disposable test runs the actual summary step over that tree. Unrelated base blobs can stay absent. The defect phase must report exactly one finding in `aetherreview-acceptance/defect.ts:2` and analyze both files. The corrected head must pass with zero findings. A mismatched event head must give an inconclusive result. The generated workflow pins its reviewer to a full candidate commit. The original Fixit worktree and index stay untouched. The public metadata endpoint identifies Fixit as a public repository with default branch `master`. At preparation time the API listed its existing Quality gates workflow. Installing the AetherReview workflow there requires separate authorization. [Fixit repository metadata](https://api.github.com/repos/Nikhil1869/Fixit)

The local rehearsal verified exit codes 2 (defect), 0 (corrected) and 1 (stale). Optional Forge metadata was off in this fixture. The hosted runner, GitHub summary rendering, effective permissions and check-suite association need live acceptance.

Keep the branch histories based on `8dd267f` for AetherReview and `c0fb303` for Forge. Verify the companion's real restricted worker with the exact built artifact SHA-256. Capture the candidate's six hosted job URLs only after authorization. Read the effective token scope, run and check suite SHAs, summaries for the defect and corrected heads and final check conclusions from GitHub. [Workflow and rehearsal instructions](github-actions-design.md)

## Independent evaluation handoff

Freeze one static configuration for the exact committed candidate, CLI build, Node runtime and lockfile with `inference: null`. Rehearse the exporter with the existing public format examples. A custodian must register the unseen corpus and private label digests and run the frozen predictor before any labels are opened. No independent inputs or labels have been supplied. Known regression scores cannot satisfy the blind gate. [Independent protocol and scoring](blind-evaluation.md)
