# Accuracy candidate evaluated November 26, 2026

**Release on hold.** The parser found 16 of 30 development defects, up from four in the November 26 baseline, with zero false findings. All three modes missed all 30 defects in the rule-family-held-out partition. The results fall short of the existing release gates of 90% finding precision, 85% defect recall and 90% strict verdict accuracy. [Previous evaluation](../2026-11-26/README.md)

## Matched results

Each split contains 30 positive and 30 rule-negative cases. FP counts individual off-target findings, including misdiagnoses on positive cases. The separate negative-case FP rate was 0/30 for static and 1/30 each for AI and hybrid on both splits. A partial review can deliver a correctly verified defect while earning no strict-verdict credit. Dash denotes precision with no reported findings.

| Split       | Mode     | Credited / reported | Precision | Defects found / 30 | Recall | Strict correct / 60 | FP findings | Inconclusive cases | Median / p95 seconds per six-file batch | Peak CLI RSS (MiB) |
| ----------- | -------- | ------------------: | --------: | -----------------: | -----: | ------------------: | ----------: | -----------------: | --------------------------------------: | -----------------: |
| Development | Static   |               16/16 |      100% |                 16 |  53.3% |          46 (76.7%) |           0 |                  0 |                             1.32 / 1.40 |              104.3 |
| Development | Local AI |                 1/3 |     33.3% |                  1 |   3.3% |          10 (16.7%) |           2 |                 42 |                           39.66 / 84.86 |               71.4 |
| Development | Hybrid   |               16/19 |     84.2% |                 16 |  53.3% |          12 (20.0%) |           3 |                 42 |                           15.49 / 26.43 |              104.0 |
| Held out    | Static   |                 0/0 |         — |                  0 |     0% |          29 (48.3%) |           0 |                  2 |                             1.31 / 1.32 |              103.9 |
| Held out    | Local AI |                 0/1 |        0% |                  0 |     0% |            2 (3.3%) |           1 |                 54 |                           24.66 / 44.26 |               70.1 |
| Held out    | Hybrid   |                 0/2 |        0% |                  0 |     0% |            5 (8.3%) |           2 |                 48 |                           15.75 / 34.01 |              104.1 |

All 41 delivered findings across the three matched runs had valid source locations and matching quotations. The AI diagnosed one shared-property update race on the development split, with excessive severity. It also claimed that comparing a value to NaN dereferences it. Both claims had valid source anchors. Individual semantic judgments and reasons are recorded alongside the raw results. [Scores](scores.json) · [Adjudications](adjudication.json)

## What changed

Four parser rules account for the 12 additional development detections. They found three repeated formal parameters, four comparisons or switches involving the standard NaN value, three directly passed async Promise executors and two expressions following unconditional control transfer. The previous rules retained both duplicate-case findings and both array-hole findings. Tests cross-check independently implemented ESLint rule diagnostics and verify the actual changed-line anchor, including multiline CRLF source. The duplicate-parameter test distinguishes ESLint’s function-level location from the repeated identifier reported inline. [Rules and regression tests](../../../src/engine/__tests__/staticReview.test.ts)

The parser only handles the documented syntactic forms. For example, it checks lexical shadowing of built-ins in the supplied file, assumes a standard unmodified global runtime, and has no whole-project call graph. The held-out split uses different rule families. These results establish a development improvement for the supported forms; they do not establish broad code-review accuracy or accuracy on real pull requests.

Hybrid now returns a partial result with the failed stage when context retrieval fails after successful static analysis or inference is incomplete. An explicit model abstention, provider refusal or non-stop completion reason cannot yield a clean verdict. The CLI returns exit code 1 for partial results. Across 20 real hybrid batches, 15 were partial. Nine of the 16 correct static findings survived in these partial results. All remaining verified findings survived in completed hybrid results. Unexpected provider text is excluded from the public failure message. Cancellation and stale-revision checks still take precedence. [Pipeline regressions](../../../src/engine/__tests__/pipeline.test.ts) · [Provider regressions](../../../src/engine/__tests__/reviewer.test.ts)

## Reproduction and limits

- Parser commit `18e1fe35e0a48180ba53ccac98e01754a50125d5`; frozen engine and evaluator commit `25b3932bcf8be688090a0f1f8d9ae2a24cb95555`. The final candidate adds the report and traces. Development cases informed rule selection. Engine code was committed before scoring this run’s held-out outcomes. The existing held-out partition had been reported before, so this is a replication on a known split. No thresholds or case labels were changed.
- The 120-case corpus SHA-256 was `42fe3e8bbb05a0880f3ab4e6674a95af5cdf31dd07d47c2f17ab4320e24fe570`. All three modes used the same 20 groups, filenames and case order. The scoring procedure from the earlier run was retained. The new deterministic rule IDs were mapped to their independently assigned upstream rule names before evaluation. Only a correct diagnosis at the expected source line earns credit. The model diagnoses were reviewed by the development agent; independent human grading remains outstanding.
- Windows, Node 24.16.0, 16 GB RAM and Intel Core i5-10210U. The two semantic runs used real loopback llama.cpp inference with Qwen2.5-Coder-1.5B-Instruct Q4_K_M. Weight SHA-256 was `cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046`. The server used three CPU threads, one slot, a 4,096-token context window, seed 1234, a 320-token generation ceiling and offline mode. The CLI doctor verified the model alias before inference. No hosted inference was used.
- End-to-end batch times sum to 26.33 s for static, 747.32 s for AI and 369.14 s for hybrid. Times include CLI startup. The same server ran AI first, then hybrid, with a warm prompt cache. Other local verification overlapped part of the AI run. These timings must not be used to infer a hybrid inference speed advantage. Windows reported a separate model-server lifetime peak working set of **2.37 GiB** (2,544,173,056 bytes). The CLI RSS column excludes that process. The scorer records per-split CPU counters as well.
- Within a failed or partial six-file batch all six verdicts are inconclusive. Independently verified static findings still count for recall. Individual parser runs establish file coverage, including two static abstentions on the held-out split. The separate six-case deterministic fixture delivered three seeded findings, returned two clean verdicts and abstained on the review-directing comment. It verifies the transport and guard behavior. [Individual static](static-individual.jsonl) · [Behavioral fixture](fixture-six.jsonl)

```sh
npm ci
npm run build
# Start the verified local model before these commands.
export REVIEWER_BASE_URL=http://127.0.0.1:18431/v1
export REVIEWER_MODEL=qwen2.5-coder-1.5b-eval
node dist/cli.js doctor
node scripts/evaluation/run-corpus.mjs ai all 6
node scripts/evaluation/run-corpus.mjs hybrid all 6
node scripts/evaluation/run-corpus.mjs static all 6
node scripts/evaluation/run-corpus.mjs static all 1
node scripts/evaluation/score-corpus.mjs docs/evaluation/2026-11-26-candidate hybrid-batched.jsonl
```

Reproduce the recorded scores offline by substituting each trace filename in the last command. A new generative run may produce different answers and can require fresh semantic adjudication. Raw outputs include elapsed time, process counters, accepted diagnostics, captured model proposals and incomplete-stage information where available. [Static](static-batched.jsonl) · [Local AI](ai-batched.jsonl) · [Hybrid](hybrid-batched.jsonl)

Local verification passed type checking, lint, formatting, build and all 313 Windows tests. The parser PR passed its six OS/Node jobs. The candidate PR carries the exact-head CI record. Public forge targets retain their read-only authorization. Separate disposable-target publication and restricted GitLab tests remain outstanding. [Parser PR](https://github.com/Nikhil1869/AetherReview/pull/7) · [Publication gates](../../publication-recovery.md)
