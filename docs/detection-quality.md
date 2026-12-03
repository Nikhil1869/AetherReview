# Deterministic detection and Fixit acceptance · December 3, 2026

**Release decision — hold.** The deterministic reviewer found 20 of 30 known public defects. The recall threshold is 85% and the strict accuracy threshold is 90%. Independent blind evaluation and a real Fixit PR check are outstanding. The local engine revision is `859a2350a05eea11279f22d653341d1a39c9ce29`.

## Hosted baseline

GitHub's jobs API returned the same head SHA for each of the six completed jobs in push run 46918107864 on `codex/multifile-cli`: `aa7ad30bb8e4e62e2da44807b68576ab32dca11d`. Each passed its checkout verification. The archived runner logs have SHA-256 `b59f1b0f2684a9026403733b892eb22ac2caf1899f0900532d4158a83c3400ac`. These runs predate the new local rules. [Recorded job SHAs, links and resource measurements](evaluation/2026-12-03/hosted-baseline.json)

| Runner  | Node 22                                                                                         | Node 24                                                                                         | Tests per job                   |
| ------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------- |
| Windows | [Success](https://github.com/Nikhil1869/AetherReview/actions/runs/46918107864/job/143591665757) | [Success](https://github.com/Nikhil1869/AetherReview/actions/runs/46918107864/job/143591665264) | 385 passed                      |
| Ubuntu  | [Success](https://github.com/Nikhil1869/AetherReview/actions/runs/46918107864/job/143591665874) | [Success](https://github.com/Nikhil1869/AetherReview/actions/runs/46918107864/job/143591665597) | 384 passed, 1 Windows-only skip |
| macOS   | [Success](https://github.com/Nikhil1869/AetherReview/actions/runs/46918107864/job/143591665451) | [Success](https://github.com/Nikhil1869/AetherReview/actions/runs/46918107864/job/143591665583) | 384 passed, 1 Windows-only skip |

## Frozen public replay

Each split contains 30 positives and 30 controls. Findings earn credit for the target diagnosis, changed line and matching source evidence. At most one finding earns credit per positive. Strict accuracy requires a completed review and exactly the expected finding set. The historical split named `heldOut` is public and informed engineering decisions. All runs used static analysis. [Raw individual predictions](evaluation/2026-12-03/static-individual.jsonl) · [Six-file predictions](evaluation/2026-12-03/static-batched.jsonl) · [Scores and resource counters](evaluation/2026-12-03/scores.json)

| Inputs                        | Finding precision | Defect recall | Strict accuracy | False findings | Inconclusive cases | Median review wall | Max CLI RSS |
| ----------------------------- | ----------------: | ------------: | --------------: | -------------: | -----------------: | -----------------: | ----------: |
| Development, individual       |     18/19 (94.7%) | 18/30 (60.0%) |   47/60 (78.3%) |              1 |                  0 |             2.27 s |   106.6 MiB |
| Development, six files        |     18/19 (94.7%) | 18/30 (60.0%) |   47/60 (78.3%) |              1 |                  0 |             4.14 s |   106.8 MiB |
| Public regression, individual |     20/22 (90.9%) | 20/30 (66.7%) |   48/60 (80.0%) |              2 |                  2 |             2.33 s |   107.3 MiB |
| Public regression, six files  |     20/22 (90.9%) | 20/30 (66.7%) |   41/60 (68.3%) |              2 |                 12 |             4.15 s |   102.5 MiB |

Both layouts had zero invalid locations and zero evidence mismatches. The old public baseline found 10/30 with 100% finding precision, 65% individual strict accuracy and 55% batched strict accuracy. One public negative now received a finding (1/30). The other public extra was an off-target loop finding on a fallthrough positive. All three counted extras across the two splits (`4bf5727f142e`, `58c0c42094ac`, `237949bc4454`) also trigger ESLint's `no-unreachable-loop` in isolation. The shipped figures charge each extra against precision. [Baseline scores](evaluation/2026-12-02-acceptance/scores.json)

### Disposition of the 20 previous public misses

| Family                     | Newly credited cases                                           | Remaining cases and decision                                                                                                                                                                                                           |
| -------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Constant expressions       | `0020988d436b`, `0056c8c5930c`, `030a2b72865b`                 | A non-nullish primitive or a type-string/boolean comparison supplies the proof. Logical assignments can return their previous value.                                                                                                   |
| Transfers out of finally   | `0279d5cb1e20`, `1285ef347616`, `26f266e38ad1`, `2b359ed6c539` | Resolve the actual jump target and function boundary, including labeled jumps. Transfers to a target inside the finally block are allowed.                                                                                             |
| Switch fallthrough         | `42c5351752a5`                                                 | `4bf5727f142e` needs normal completion through a do/break. `5b32f38e1f31` has a nested fallthrough annotation. `5ca7153632a5` needs exception and handler flow. The rule covers straight-line clauses and respects intent annotations. |
| Unreachable loop back edge | `102c602b6ee7`, `33697144cbac`                                 | The second diagnosis is on the inner loop. `4d62ccfbf719` needs proof about a potentially divergent inner loop. Unknown transfers abstain from this diagnostic.                                                                        |
| Serial await               | None                                                           | `1a4224f1321b`, `32cde94ab205`, `3655f16f80eb`, `550f9f56267c`. Serial ordering can be required. These stay in the denominator as policy-dependent misses.                                                                             |
| Numeric precision          | None                                                           | `22a096db31c6` requires exact handling of a fractional literal outside the integer rule.                                                                                                                                               |
| Duplicate keys             | None                                                           | `33301f0e2000` produces TypeScript parse diagnostic TS1121 for legacy octal. The recovered syntax tree is excluded from analysis.                                                                                                      |

### Batch error containment

Two legacy-octal files (`33301f0e2000` and the control `70bec02c40f2`) trigger TS1121 in different six-file batches. The scorer assigns each partial job's outcome to its six members. Consequently 12 cases are strictly inconclusive although only two files could not be parsed. Findings from valid siblings survived. Both layouts now report 58 individually complete files and 48 correct verdicts on those complete files. This supplementary count does not change the strict metric.

A separate regression reproduced a failing source read aborting healthy siblings. The engine now contains that failure per file, propagates cancellation, and excludes a file from the complete list when its diagnostics were truncated. A partial job stays ineligible for a clean gate. Independent parser fixtures cross-check positive rule behavior against trusted ESLint and exercise labeled continues, nested functions, grouped cases, intentional fallthrough and conditional exits. The external snapshot rule contract stays pinned.

## Fixit acceptance package

The install patch adds one workflow on Fixit's trusted base. It pins the public reviewer to the six-job SHA, pins both actions, specifies only `contents: read`, and disables persisted checkout credentials. Trusted scripts build in the reviewer checkout. The target checkout stays at the event base. Its PR revision is fetched as Git objects and the checker verifies the event head against the merge parents. The static-only patch has no private Forge installation or model step. [Install patch](evaluation/2026-12-03/fixit/00-install-static-workflow.patch) · [Fixture, correction and checksums](evaluation/2026-12-03/fixit/manifest.json)

All three patches applied sequentially to a disposable Git index based on Fixit `8db2fe30d84b330c9afdc19cbc7bf6bda5e33c8c` and reproduced the expected trees. The trusted summary step returned 2 for the defective head (one finding at `aetherreview-acceptance/defect.ts:2`, 2/2 files), 0 for its corrected successor (zero findings, 2/2 files), and 1 for a stale head. GitHub's anonymous Markdown renderer returned HTML for all three summaries and preserved the defect path and line. Hosted runner permissions, the Actions summary UI and real PR check association require a live run. [Defect summary](evaluation/2026-12-03/fixit/defect-summary.md) · [Correction](evaluation/2026-12-03/fixit/clean-summary.md) · [Stale head](evaluation/2026-12-03/fixit/stale-summary.md)

**Authorization needed for live acceptance.** Approve installing only the prepared workflow on Fixit's trusted default branch, or have a maintainer apply it. Separately authorize pushing a disposable fixture branch to Fixit, opening one draft PR with the defect and clean control, then pushing the correction to that same PR. Existing Fixit workflows may also run. Record the Actions run and check URLs, effective GITHUB_TOKEN permissions from job setup, rendered summaries, exact base and PR head for both phases, and check-suite/check-run SHA and PR association. A `pull_request_target` run can be attached to the base revision. Only a check demonstrably associated with the intended PR revision supports a PR-head gate. The test ends with the PR unmerged. [GitHub event semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target)

## Local verification and reproduction

On Windows x64, the Node 24.16.0 verification chain passed type checking, lint, formatting and all 401 tests. On Node 22.23.4, the initial concurrent run passed 400/401. The findings-browser test exceeded its 5 s timeout. That test passed in isolation, then the full 401/401 passed with two workers and unchanged timeouts. The additional Node 24 V8 coverage run passed 401/401 with 79.86% statements, 71.91% branches, 84.98% functions and 82.35% lines. Publication, invariant and trusted-PR validation tests are included. The production dependency audit reported zero vulnerabilities. The full audit reported one low-severity development dependency advisory for the Windows esbuild development server. [Advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr)

The npm tarball smoke test installed, ran, and uninstalled the CLI. The core tarball was 73,484 bytes packed and 276,916 bytes unpacked before dependencies. Installation took 286.78 s during concurrent local checks. One packaged review took 2.84 s elapsed, 1.97 s CLI CPU and 104.4 MiB peak CLI RSS. A separate three-run replay of a fixed 17-file AetherReview PR comparison passed all three times. Median startup was 329 ms. Median review was 3.37 s elapsed and 1.34 s CLI CPU, with 117.9 MiB maximum CLI RSS. Wall time includes Git subprocesses; process CPU and RSS cover the CLI only. The new implementation has Windows measurements only. [Raw benchmark](evaluation/2026-12-03/benchmark-ar.json)

Build with the locked dependencies. For a fresh replay, send the two stdout streams to UTF-8 files named `static-individual.jsonl` and `static-batched.jsonl` in a new output directory, and copy the existing empty `adjudication.json` there. The scorer reads the individual output for its historical strict batch rule.

```sh
npm ci --ignore-scripts
npm run build
node scripts/evaluation/run-corpus.mjs static all 1
node scripts/evaluation/run-corpus.mjs static all 6
node scripts/evaluation/score-corpus.mjs OUTPUT_DIRECTORY static-individual.jsonl
node scripts/evaluation/score-corpus.mjs OUTPUT_DIRECTORY static-batched.jsonl
node scripts/evaluation/bench-pr.mjs . 51919473a490bd6730e5b379de73e6b7d34492b8 a9f47d34b17835c87e39c1e60afa62b67aaef69d
node scripts/evaluation/fixit-acceptance.mjs LOCAL_FIXIT_CLONE 8db2fe30d84b330c9afdc19cbc7bf6bda5e33c8c NEW_OUTPUT_DIRECTORY CLEAN_BUILT_AA7AD30_CHECKOUT
```

The Fixit rehearsal requires the referenced base objects and a Git-compatible Bash. The reviewer checkout must have its own built CLI at the pinned commit. [SHA-256 evidence manifest](evaluation/2026-12-03/manifest.json)

## Independent handoff

Freeze the exact local candidate, CLI bundle, lock and Node version with `blind-predict.mjs fingerprint`; register the static-only configuration digest before seeing any independent inputs. The custodian supplies an independently sealed unlabeled corpus and privately holds labels and judgments outside all development checkouts. Use one prediction export, register its manifest, then run the independent scorer with the preregistered digests. The public format rehearsal only verifies the transport and hashing. Independent precision, recall and accuracy are unmeasured. The gates remain 90% precision, 85% recall and 90% strict accuracy. [Independent evaluator instructions](blind-evaluation.md)
