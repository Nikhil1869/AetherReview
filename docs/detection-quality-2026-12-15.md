# Static detection engineering · December 15, 2026

**Integration PASS. Local engineering PARTIAL. Production HOLD.** The local analyzer meets the three documented public regression thresholds in both layouts. Its development recall is still 60%. Independent evaluation is pending and the new implementation has no hosted CI or live acceptance result.

## Which version was tested

The [defective](https://github.com/Nikhil1869/Fixit/actions/runs/49438366442) and [corrected](https://github.com/Nikhil1869/Fixit/actions/runs/49441097188) Fixit runs used `29e0eec056746b909a00206b164c6e187ac47f3b`. Both checked the intended head and analyzed 2/2 files. One invalid typeof comparison at defect.ts line 2 failed the finding gate. The correction cleared it. Vercel automatically deployed the correction. Fixit's separate Quality gates still failed on five pre-existing formatting issues. The earlier six hosted jobs and live results apply only to that reviewer. This work finalized preserved evidence without retriggering anything.

The new local engine is `f2d3a4a63f2e2772bc8862807f380bebd3bf1dcc`. It changes the in-memory parser adapter, numeric rules and bounded control flow. No dependencies, evaluation labels, scoring code, workflows, snapshot rule profile or publication protections changed. [Frozen hashes](evaluation/2026-12-15/frozen.json) bind the evaluator, lockfile and CLI to the recorded build.

## Frozen CLI results

Both public splits contain 30 positives and 30 controls. The split named `heldOut` is known regression material. It informed these changes. A diagnosis must match the target rule, changed line and quoted evidence. Only one finding earns credit per positive. Strict success requires completion and exactly one matching finding on a positive or none on a negative. Every extra finding reduces precision. The original whole-review penalty for partial batches is intact.

| Split and layout                            | Precision     | Recall        | Strict        | Complete files | Inconclusive cases | False findings |
| ------------------------------------------- | ------------- | ------------- | ------------- | -------------- | ------------------ | -------------- |
| Regression, individual before               | 20/22 (90.9%) | 20/30 (66.7%) | 48/60 (80%)   | 58/60          | 2                  | 2              |
| Regression, six before                      | 20/22 (90.9%) | 20/30 (66.7%) | 41/60 (68.3%) | 58/60          | 12                 | 2              |
| Regression, individual after                | 26/28 (92.9%) | 26/30 (86.7%) | 54/60 (90%)   | 60/60          | 0                  | 2              |
| Regression, six after                       | 26/28 (92.9%) | 26/30 (86.7%) | 54/60 (90%)   | 60/60          | 0                  | 2              |
| Development, either layout before and after | 18/19 (94.7%) | 18/30 (60%)   | 47/60 (78.3%) | 60/60          | 0                  | 1              |

All runs delivered zero invalid locations and zero evidence mismatches. Six new target findings and one newly covered clean control explain the entire change. No old finding disappeared. One regression negative still has a loop warning (`58c0c42094ac`). The negative false-positive rate is 1/30. The other excess warning is on a positive (`4bf5727f142e`), which now earns recall credit but still fails strict scoring. Development has an extra loop warning on `237949bc4454` and zero negative cases with findings. A separate ESLint run confirmed the loop warnings on all three. The frozen scorer still charges them. The 85% recall target needs 26/30, precision must reach 90% and strict accuracy must reach 90%. There is no margin left on strict accuracy.

## Ranked diagnosis and decisions

All ten baseline misses are JavaScript with expected anchors on line 1. C means completed and P partial in individual/six-file order. Except for the octal case every file parsed and had full file coverage. The target finding was absent in both layouts, so no expected diagnosis reached severity assignment, confidence filtering or evidence extraction. The one off-target loop finding was a bug warning at confidence 1 with exact source evidence. No miss was caused by an invalid quote or line. The order reflects coverage impact, likely reuse and false-positive risk.

| Priority and case  | Expected issue                            | Actual baseline and cause                                                   | Scope / complexity / risk                              | Decision                                                                                                                                          |
| ------------------ | ----------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · `33301f0e2000` | Duplicate data key after octal conversion | P/P, TS1121 excluded the file before key comparison                         | Legacy scripts / medium / high if strict code admitted | Validate every diagnostic span, original spelling and independently decoded value. Restores the control too.                                      |
| 2 · `22a096db31c6` | Fraction loses written digits             | C/C, integer predicate excludes fractional result                           | Decimal inputs / low / medium                          | Compare the significand at written precision. Keep the existing precision rule ID.                                                                |
| 3 · `4bf5727f142e` | Switch enters default after do/break      | C/C, loop warning only, compound statement unsupported                      | Nested control flow / low / low                        | Prove the unlabeled break exits the do loop. Keep the separate loop warning.                                                                      |
| 4 · `5ca7153632a5` | Handler completes into next label         | C/P, try/catch outside switch grammar                                       | Exception handling / medium / medium                   | Require a simple prefix, explicit throw and straight-line handler and cleanup.                                                                    |
| 5 · `4d62ccfbf719` | Outer loop cannot repeat                  | C/C, inner loop assumed capable of normal exit                              | Nested iteration / medium / medium                     | Check unconditional repetition, breaks and labeled continues. Nontermination also prevents a second outer iteration.                              |
| 6 · `5b32f38e1f31` | Undocumented clause boundary              | C/C, nested block unsupported and comment search spans unrelated statements | Block structure / low / medium                         | Recognize markers at the clause boundary or end of its sole scoped block, consistent with ESLint. A nested marker can still express human intent. |
| 7 · `1a4224f1321b` | Await in for condition                    | C/C, no serial-await policy                                                 | Polling / high / high                                  | Progress can depend on the awaited result.                                                                                                        |
| 7 · `32cde94ab205` | Await in nested loop over async items     | C/P, no policy rule                                                         | Async consumers / high / high                          | Backpressure or ordering may be required.                                                                                                         |
| 7 · `3655f16f80eb` | Await updates induction variable          | C/P, no policy rule                                                         | Async progression / high / high                        | The next iteration can depend on the update.                                                                                                      |
| 7 · `550f9f56267c` | Await in while condition                  | C/C, no policy rule                                                         | Polling / high / high                                  | The result controls termination.                                                                                                                  |

The first six use syntax, numeric or bounded local control-flow proofs. The last four remain in the denominator. Future work should examine def-use chains and side-effect contracts where independence can be proven. A generic serial-await style policy requires separate opt-in treatment. Syntactic evidence cannot establish safe parallelism across unknown calls.

### False-positive controls and limits

- The TS1121 exception covers only numeric data-property names up to 18 characters in .js/.cjs outside classes and functions, with no module syntax or strict directive. Other diagnostics remain incomplete. Ambiguous .js files assume script semantics because the parser never loads project configuration. The snapshot profile still declines these inputs.
- Decimal checking excludes integer results from the new path, nonfinite or subnormal values, long tokens and unsupported significands. It compares 16–100 significant digits after removing redundant zeroes. Ordinary binary approximation is insufficient. Confidence 1 means a predicate was established. It does not mean the author needed every digit.
- Switch proofs stop at unsupported transfers. Marker placement is a convention. Loop proofs decline on possible escape or exhaustion of the 256-node search. A complete file means the selected rules inspected the source. It does not guarantee that every defect family is supported.
- [Positive and negative tests](../src/engine/__tests__/staticPrecision.test.ts) use fixed built-in ESLint rules on in-memory JS examples as a development oracle. They cover changed formatting, TypeScript variants, exact decimal counterexamples, strict code, nested exits, annotations and malformed input. No project plugins or scripts run.

## Why batch accuracy dropped

The baseline reproduced the previous 120 per-file outputs. Octal positive `33301f0e2000` and control `70bec02c40f2` caused two distinct six-file reviews to remain partial. Three correct sibling verdicts were lost in the first group (`2cec1c979344`, `33697144cbac`, `374e43adaca3`) and four in the second (`8ae870e9e389`, `99e10bef4f57`, `9f293a135e2d`, `b716852a477d`). Three other siblings already missed their target. This reconciles 48 to 41 strict successes, 2 to 12 inconclusive cases and 58/60 individually complete files in both layouts.

The analyzer builds a fresh compiler program per file with local collections, sequential reads and no project resolution or shared result cache. CLI comparison maps each path to its case ID and excludes only the varying filename and path-derived ID. All other fields, counts, coverage and exact evidence agreed. The [isolation test](../src/engine/__tests__/staticBatch.test.ts) preserves stable nested paths and compares IDs too, including concurrent single calls, sorted sixes, reversed sixes and even/odd regrouping. Identical files around a malformed sibling retain distinct identities and exclude that sibling from coverage.

No order effect, collision, shared-state leak, race, dropped or duplicate finding, timeout, parser reuse, rule mismatch or truncation appeared in these inputs. Six-file mode disables extra context retrieval. No model window participates. File and byte caps, truncated findings, unsupported paths, failed reads and unverified sources can legitimately reduce coverage on other inputs. An incomplete batch still cannot qualify for a clean verdict.

## Performance and reproducibility

Windows 11 Home, Core i5-10210U, Node 24.16.0, static mode, Forge off. The original CLI harness used one fresh process per review and identical staged source for both builds. The [predictions and timings](evaluation/2026-12-15/) retain each observation. CPU is user plus system time for the CLI process. RSS is maximum per process, excluding Git children. Each regression layout covers the same 60 cases.

| Workload                             | Median wall ms before → after | p95 wall ms before → after | CPU ms before → after | Peak KiB before → after |
| ------------------------------------ | ----------------------------- | -------------------------- | --------------------- | ----------------------- |
| Regression, 60 individual CLI calls  | 1666 → 3162                   | 2916 → 3678                | 83618 → 143807 total  | 107360 → 111784         |
| Regression, 10 six-file calls        | 5238 → 4585                   | 6440 → 4738                | 29755 → 24597 total   | 104732 → 103468         |
| Development, 60 individual CLI calls | 3204 → 3258                   | 3993 → 3990                | 150757 → 137372 total | 107684 → 111256         |
| Development, 10 six-file calls       | 4825 → 4416                   | 5045 → 4945                | 26259 → 24959 total   | 104616 → 103540         |
| Startup, three version calls         | 962 → 1512                    | —                          | 1046 → 1531 median    | 56152 → 55876           |
| Synthetic PR, three calls            | 21261 → 21959                 | —                          | 5749 → 6921 median    | 120080 → 119960         |

Each synthetic PR run passed with 17/17 selected files and three outside scope. Single-file regression latency, CPU and memory increased. Batch times decreased. Startup slowed even on the version path. Other verification activity overlapped parts of both replays and host load was uncontrolled. These observations warrant an isolated process-startup and Git I/O profile before claiming a speed change. No numeric performance release threshold was found. Existing timeouts and resource caps remain intact.

A separate paired test loaded both analyzer versions from Git, used the same installed TypeScript and ran 120 files per pass without subprocess startup. Two warmups preceded ten measured passes per layout, alternating engine order. Median wall time for singles was 83.34 → 77.50 ms and sixes 78.69 → 79.67 ms. Median CPU was 101.5 → 125.5 ms and 101.5 → 86.5 ms respectively. CPU counters on Windows are coarse. Each version returned identical output hashes across layouts and repetitions. All 41 original findings remained. The candidate delivered 47 across the two splits. This small paired test cannot explain the end-to-end slowdown.

### Reproduce the public comparison

For each exact engine commit use a separate clean checkout, Node 24.16.0 and a new output directory. Install from the lockfile, build the CLI, then run the following commands from its root. Use UTF-8 with LF. The empty adjudication object is sufficient for the built-in static diagnostics. Do not substitute the new independent protocol for this regression rubric.

```sh
npm ci --ignore-scripts
npm run build
mkdir results
printf '{}\n' > results/adjudication.json
node scripts/evaluation/blind-predict.mjs fingerprint
node scripts/evaluation/run-corpus.mjs static all 1 > results/static-individual.jsonl
node scripts/evaluation/run-corpus.mjs static all 6 > results/static-batched.jsonl
node scripts/evaluation/score-corpus.mjs results static-individual.jsonl
node scripts/evaluation/score-corpus.mjs results static-batched.jsonl
node scripts/evaluation/bench-pr.mjs . 51919473a490bd6730e5b379de73e6b7d34492b8 a9f47d34b17835c87e39c1e60afa62b67aaef69d
```

## Independent verification · PENDING

Separate authorization, an independent custodian and genuinely unseen inputs are still needed. No sealed material was generated, accessed or scored. Follow the [independent protocol](blind-evaluation.md) with these restrictions.

1. Preregister provenance, licensing, sampling by project and time, exclusions, sample size, paired controls, thresholds and family weights. Exclude development, public examples, disclosed cases and near duplicates. A second reviewer independently verifies changed lines and diagnoses. Keep labels and judgments outside developer machines, repositories and chat. Timestamp input and private label hashes before prediction.
2. Pin the exact engine commit above, Node 24.16.0, lockfile, scorer and [static configuration](evaluation/2026-12-15/independent-static.json). Compare the fresh fingerprint against the registered hashes. Stop on a difference. Use an isolated CPU runner with no inference service or provider credentials.
3. Preregister individual and six-file inputs separately. The scorer allows **one target per case**. For a paired consistency trial, give each single target the same neutral relative path and exact bytes in a companion batch with five independently verified clean companion files. Also pair negative controls. Freeze group membership and order, unique case IDs and both sets of private labels before prediction. Never combine six independently positive labels into a single scoring unit. Report layouts separately.
4. Run the static predictor once per preregistered layout. Freeze the raw prediction bytes, manifests and externally timestamped digests before adjudication. Independently capture wall time, CPU, peak RSS, selected and analyzed paths and whole-job status. Preserve partial jobs, failures, invalid locations, missing evidence and timeouts. If per-file telemetry is unavailable label it missing.
5. Have two blinded graders adjudicate all finding identities and resolve disagreements before offline scoring. Report raw counts, precision, recall, strict accuracy, negative false-positive rate, abstentions and coverage per layout. Use the unchanged 90% / 85% / 90% gates. Retain logs, immutable predictions, environments and digests. Any disclosed cases become regression material. Do not retune and reuse this blind set.

## Verification and release decision

Windows x64 only. Both runtimes passed TypeScript, ESLint, Prettier, CLI and snapshot worker builds, isolated CLI status and the full 39-suite Vitest run with two workers. The suite includes parser, source integrity, Git, synthetic merge, workflow, snapshot, publication protection and evaluator regressions. No live forge test was enabled. The package test exercises the installed binary and local Git, then uses deterministic loopback responses for compatibility checks and uninstalls it. No model was run. The default core install excludes the optional inference SDK.

| Node    | Tests      | Packed install | One-file wall / CPU | Peak RSS   |
| ------- | ---------- | -------------- | ------------------- | ---------- |
| 22.23.4 | 459 passed | 69892 ms       | 2551 / 1983 ms      | 102104 KiB |
| 24.16.0 | 459 passed | 100924 ms      | 3084 / 2030 ms      | 106704 KiB |

Both packages were 75038 bytes packed and 283182 bytes unpacked. Installation used the existing npm cache with prefer-offline enabled. The runtime guard prevented a Node 24 check from starting under the Node 22 PATH. It ran successfully in a separate shell. Rebuilding on Node 24 reproduced the exact registered CLI fingerprint. V8 coverage on Node 24 passed all floors with 80.55% statements (78 required), 73.63% branches (56), 85.47% functions (80) and 82.91% lines (80).

Production dependency audit passed with zero findings. The full npm audit exited 1 with two low-severity development findings, [esbuild](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) and [minimatch](https://github.com/advisories/GHSA-3924-r96c-gp9w). No automatic dependency fix was applied. Review these separately before release.

Local history on `codex/detection-quality-improvements` includes `6bd792f` (isolation tests), `4420d37` (script keys), `069f265` (decimal precision) and `f2d3a4a` (control flow). The following evidence commit changes documentation only. [Artifact checksums](evaluation/2026-12-15/manifest.sha256) cover both public replays and the independent configuration. Rescoring the archived raw output reproduced all four score files.

**Keep release on hold.** Prioritize independent authorization and evaluation, investigation of the slower single-process runs, review of the remaining policy cases and development misses, and dependency triage. Before promoting a new reviewer, verify its exact SHA on the six hosted jobs and obtain separate approval for any workflow update or live retest. No remote changes were made.
