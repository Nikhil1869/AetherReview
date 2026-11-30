# November 30 candidate evaluation and release decision

**Release on hold.** Static analysis found 18 of 30 development defects with zero false findings, up from 16. Hybrid found one additional race and delivered seven off-target or duplicate findings. All three modes missed all 30 defects on the public regression partition. The release gates remain 90% finding precision, 85% defect recall and 90% strict verdict accuracy. The new blind evaluation awaits independent inputs and sealed labels. [Failure investigation](diagnosis.md) · [November 26 comparison](../2026-11-26-candidate/README.md) · [Independent evaluation protocol](../../blind-evaluation.md)

## Matched quality and performance

Each split has 30 positives and 30 rule-negative controls. Each row compares the November 26 baseline with the November 30 candidate. Precision counts unique, correctly diagnosed defects divided by **all** delivered findings. Strict accuracy requires the exact complete verdict for the case. A correctly grounded finding from a partial review still earns recall credit. An empty precision denominator is shown as a dash.

| Split             | Mode     | Credited / delivered |       Precision |        Recall | Strict accuracy | False findings | Inconclusive |          p50 / p95 batch seconds |  Peak CLI MiB |
| ----------------- | -------- | -------------------: | --------------: | ------------: | --------------: | -------------: | -----------: | -------------------------------: | ------------: |
| Development       | Static   |        16/16 → 18/18 | 100.0% → 100.0% | 53.3% → 60.0% |   76.7% → 80.0% |          0 → 0 |        0 → 0 |        1.32 / 1.40 → 4.82 / 6.43 | 104.3 → 104.0 |
| Development       | Local AI |            1/3 → 1/8 |   33.3% → 12.5% |   3.3% → 3.3% |   16.7% → 38.3% |          2 → 7 |      42 → 12 |    39.66 / 84.86 → 36.87 / 54.08 |   71.4 → 74.1 |
| Development       | Hybrid   |        16/19 → 19/26 |   84.2% → 73.1% | 53.3% → 63.3% |   20.0% → 53.3% |          3 → 7 |      42 → 12 |    15.48 / 26.43 → 44.87 / 53.52 | 104.0 → 109.8 |
| Public regression | Static   |            0/0 → 0/0 |           — → — |   0.0% → 0.0% |   48.3% → 43.3% |          0 → 0 |       2 → 12 |        1.30 / 1.32 → 3.04 / 4.07 | 103.9 → 104.0 |
| Public regression | Local AI |            0/1 → 0/5 |     0.0% → 0.0% |   0.0% → 0.0% |    3.3% → 18.3% |          1 → 5 |      54 → 30 |    24.66 / 44.26 → 43.84 / 51.76 |   70.1 → 74.4 |
| Public regression | Hybrid   |            0/2 → 0/5 |     0.0% → 0.0% |   0.0% → 0.0% |    8.3% → 18.3% |          2 → 5 |      48 → 36 | 15.75 / 34.01 → 23.47 / 19321.03 | 104.1 → 104.5 |

Runtime includes CLI startup. Peak CLI RSS excludes the model server. Under the frozen scoring rule, each incomplete six-file batch counts as six inconclusive verdicts. The candidate explicitly marks a batch partial when any selected file cannot be analyzed. Two such static batches account for 12 regression inconclusives. In individual parser trials only two of the 60 regression cases were inconclusive, with 29/60 strict verdicts. All delivered primary findings across all three modes had valid locations and matching source quotations. [Scores](scores.json) · [Semantic adjudications](adjudication.json) · [Individual static trials](static-individual.jsonl)

## What the traces establish

- The new control-flow analysis composes normal, return, throw and jump paths. It now proves a subsequent statement unreachable after a terminating do-body or a try/finally that cannot complete normally. Tests cover exceptional calls into a catch block and reachable paths through break and continue. Conservative treatment of unknown constructs and untracked labels limits recall.
- Constraining the local response schema addressed the observed invalid enum values. The AI-only run completed more batches but its development precision fell from 1/3 to 1/8. For example, its evidence points to a sparse array initializer while its diagnosis warns about an out-of-bounds read absent from the change. Correct formatting and a matching quotation do not establish that the behavior described actually occurs.
- The hybrid request includes bounded parser observations. The model still sometimes repeats them, including a duplicate parameter, or gives a contradictory explanation. The scoring procedure counts duplicate diagnoses and off-target reports against precision. The source-anchored race finding extends development coverage beyond the parser. Its proposed need for a lock remains unproven.
- Hybrid retained all 18 parser diagnostics at the same file, line and rule as static-only analysis. Six survived in incomplete reviews. File coverage, malformed model output and failed optional passes now prevent an incomplete result from being published.
- The AI trace contains 20 returned model responses. Seventeen finished normally and three stopped at exactly 320 tokens. The primary hybrid trace contains 17 returned responses, with 15 normal stops and two at 320 tokens. No returned response reported a refusal. Prompt sizes ranged from 1,006 to 1,182 tokens for AI and 1,022 to 1,203 for hybrid. None of the captured proposals had an invalid severity. The earlier traces did not record finish reasons, so historical cap-hit rates cannot be compared. Raising the cap has not been validated as an accuracy improvement.
- The input fragments are small, predominantly JavaScript, and scored against a single upstream rule apiece. They provide little change intent or project context. Previously reported rule families are regression material. The implementing agent graded model diagnoses after the engine freeze. Off-target reports can include a true incidental observation, such as noticing an endless loop without identifying the unsafe transfer from finally. Independent semantic grading and realistic unseen changes remain necessary.

## Resource measurements

| Build     | Prompt cache | Seconds | CLI + server peak GiB | Host used peak GiB | Paired samples |
| --------- | ------------ | ------: | --------------------: | -----------------: | -------------: |
| baseline  | cold-prompt  |   23.42 |                  1.81 |              14.68 |            189 |
| baseline  | warm-prompt  |   15.81 |                  1.81 |              14.64 |            122 |
| candidate | cold-prompt  |   52.80 |                  1.81 |              11.60 |            414 |
| candidate | warm-prompt  |   25.10 |                  1.72 |              11.27 |            185 |

Each cold/warm pair used a fresh loopback model server followed by a repeat of the same staged prompt. Weights were already loaded before the first request. The Windows sampler adds CLI and server working sets from the same sampling interval. Host used memory includes unrelated processes. The single prompt per condition supports neither a speedup claim nor a system-memory saving claim. The candidate model response called an access at array length an empty-array problem, reinforcing the need for semantic scoring even on completed reviews. [Baseline cache trials](baseline-cache.jsonl) · [Candidate cache trials](candidate-cache.jsonl)

The primary CLI trials totaled 81.51 seconds for static, 843.53 seconds for AI and 30,023.23 seconds of wall time for hybrid. Three hybrid regression batches spanned host-clock gaps of 2,377.74, 19,321.04 and 7,727.69 seconds. They exited without a verdict, model attempt record or CLI CPU sample. System interruption is consistent with those gaps, but the trace cannot identify the cause. They remain failures in all primary scores. That partition’s primary p95 is unsuitable as an inference latency estimate.

A separate complete replay of the ten public hybrid regression groups took 399.02 seconds. Its p50/p95 were 34.91/58.74 seconds. It returned four completed and six partial verdicts, again with 0/30 recall, five false findings, 11/60 strict accuracy and 36 inconclusive cases. This replay used the same frozen engine and configuration. Some local verification overlapped the primary runs, and individual static trials overlapped the replay. CPU scheduling and warm-cache effects limit speed comparisons.

The Windows corpus sampler observed a 2.65 GiB simultaneous hybrid CLI-and-server working set and 12.55 GiB host used memory across 498 samples. For six-file static review the CLI peaked at 102.33 MiB in 56 samples, with 13.97 GiB host used memory. The server lifetime peak across the primary run and replay was 2.59 GiB. The sampler attached after AI-only corpus testing. The cache trials above supply separate paired AI measurements. Sampling can miss short peaks. [Corpus memory samples and maxima](corpus-memory.json)

## Reproduce

The quality baseline is `881be205798bc6f4564543275d3bd67ace164bcc`. Candidate engine `1585b6d9682fc05dbb4a9a80798abc012052e209` was committed before regression scoring. The reviewed source tree is `7ad69340fd9461bc958181b4477babca93535f16`. Both candidates use the same frozen corpus, scorer, lockfile and six-job CI workflow. Corpus SHA-256 is `42fe3e8bbb05a0880f3ab4e6674a95af5cdf31dd07d47c2f17ab4320e24fe570`. The runner matched the exact case IDs, filenames, ordering and twenty groups across modes and revisions. It disables additional context files for six-file groups. Only the new single-case blind protocol allows independently chosen before/after snapshots and unchanged context. [Candidate configuration](candidate-config.json) · [Evidence hashes](manifest.json)

These measurements used Windows, Node 24.16.0 and a 16 GB Intel Core i5-10210U machine. For the matched comparison we used portable llama.cpp b12651 and Qwen2.5-Coder-1.5B-Instruct Q4_K_M, CPU-only, three threads, one inference slot, 4,096-token context, seed 1234 and a 320-token generation ceiling. A portable Ollama runtime and 3B weights also exist on the machine. The prior six-case benchmark records real 3B Ollama inference. A previous 3B corpus trial stopped under memory pressure. The present comparison uses the same 1.5B weights as its baseline. Hosted-model performance remains unmeasured. [Earlier 3B results](../2026-11-26/README.md)

```sh
npm ci
npm run build
# Start the specified local model server, then select its verified alias.
export REVIEWER_BASE_URL=http://127.0.0.1:18431/v1
export REVIEWER_MODEL=qwen2.5-coder-1.5b-eval
node dist/cli.js doctor
node scripts/evaluation/run-corpus.mjs ai all 6
node scripts/evaluation/run-corpus.mjs hybrid all 6
node scripts/evaluation/run-corpus.mjs static all 6
node scripts/evaluation/run-corpus.mjs static all 1
node scripts/evaluation/run-corpus.mjs hybrid heldOut 6
node scripts/evaluation/score-corpus.mjs docs/evaluation/2026-11-29 hybrid-batched.jsonl
node scripts/evaluation/run.mjs --fixture
```

From the repository root, the following command verifies the recorded SHA-256 digest of each public artifact. The manifest is versioned with the candidate commit.

```sh
node --input-type=module -e "import fs from 'node:fs'; import assert from 'node:assert/strict'; import {createHash} from 'node:crypto'; const m=JSON.parse(fs.readFileSync('docs/evaluation/2026-11-29/manifest.json')); for(const [file,hash] of Object.entries(m.files)) assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash,file)"
```

Use the same scorer command with each trace filename to reproduce the checked-in scores offline. A new model run may require fresh adjudication. For the Windows cache measurement, set the same environment and run `node scripts/evaluation/measure-cache.mjs SERVER_PID`. The corpus sampler takes the process IDs of the shell driving the sequential commands and its local model server. [Static trace](static-batched.jsonl) · [AI trace](ai-batched.jsonl) · [Hybrid trace](hybrid-batched.jsonl) · [Repeat trace](hybrid-regression-repeat.jsonl)

## Verification and outstanding gates

The six-case deterministic fixture produced three correct diagnoses on their expected lines, two completed negative controls, and one intentional abstention for a source comment directing the review. Finding precision was 3/3, recall 3/3, strict accuracy 5/6, with zero false findings or invalid delivered locations. The fixture command exits 1 for the inconclusive case. Its model responses are scripted. Real model quality is reported above. [Fixture trace and times](fixture-six.jsonl)

Two static exports of public demonstration inputs produced byte-identical predictions and manifest SHA-256 `1bdd60bb619327735b11d48f39f9da08b199aa153d66de92939d2dd24424de1c` on the recorded checkout. The real CLI located the duplicate parameter at line 1 and returned an empty complete verdict for its negative control. The AI and hybrid exporters also ran against a deterministic loopback server. Four schema-constrained requests produced the expected verdicts and an inherited dummy API key did not reach the server. The scorer tests cover absent cases, changed-side anchors, incorrect evidence, duplicate credit, private paths and tampering. These are infrastructure regressions. **Unseen quality remains unscored.** [Public export](public-export/manifest.json)

Local verification used `npm run verify`, `npm run test:cov`, `npm run build`, `node dist/cli.js status` and `npm run test:package`. The Windows suite includes 323 engine/CLI tests and three evaluator tests. Coverage on the frozen engine was 79.61% statements, 70.07% branches, 84.98% functions and 82.32% lines. The configured floors passed. The package smoke packs the CLI and installs it into an isolated prefix. The status command exited successfully with no locally configured credentials.

Draft #9 passed all six exact-head jobs at `fab08650884427223d8fe9db032edbf54ff8d804`. The independent scorer commit also passed six jobs. The final evidence commit and job results are recorded in the evaluation PR after its push run completes. [Engine push matrix](https://github.com/Nikhil1869/AetherReview/actions/runs/46342286284) · [Initial evaluator matrix](https://github.com/Nikhil1869/AetherReview/actions/runs/46342985022)

The forge check was run with `AETHER_LIVE_FORGES=1 npm test -- src/engine/__tests__/publicForges.live.ts --maxWorkers=1`. Dependency checks were `npm audit --omit=dev --package-lock-only` and `npm audit --package-lock-only` (full audit exit 1 for the low advisory).

Both read-only integration tests passed against the authorized GitHub PR and GitLab MR, covering fork snapshots, line mapping and partial previews. Remote comments and publication recovery still require separately authorized disposable targets and dedicated restricted credentials. The runtime dependency audit found zero advisories. The full audit reported one low advisory affecting esbuild in the development dependency tree. Release acceptance of that residual risk remains open. [Publication acceptance record](../../publication-recovery.md) · [Engine draft](https://github.com/Nikhil1869/AetherReview/pull/9) · [Evaluation draft and exact-head CI](https://github.com/Nikhil1869/AetherReview/pull/10)
