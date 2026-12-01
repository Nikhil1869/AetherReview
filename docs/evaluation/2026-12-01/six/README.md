# Six public synthetic cases

The same three defects and three controls were reviewed in separate local Git repositories with the same staged lines. The exact case text is in `scripts/evaluation/cases.json`. This is development and transport evidence. The loopback fixture supplies the expected answer to the reviewer. Its precision reflects validation of those answers. The static and real-model trials received the source change without its evaluation label.

| Mode                   | Credited / findings | Recall | Strict accuracy | False findings | Missed | Inconclusive | Total CLI seconds | Max CLI MiB |
| ---------------------- | ------------------: | -----: | --------------: | -------------: | -----: | -----------: | ----------------: | ----------: |
| Deterministic loopback |                 3/3 |    3/3 |             5/6 |              0 |      0 |            1 |             44.65 |        71.1 |
| Static                 |                 0/0 |    0/3 |             3/6 |              0 |      3 |            0 |             18.58 |       109.4 |
| llama.cpp 1.5B AI      |                 2/5 |    2/3 |             2/6 |              3 |      1 |            1 |            190.70 |        71.6 |
| llama.cpp 1.5B hybrid  |                 2/5 |    2/3 |             2/6 |              3 |      1 |            1 |            293.94 |       107.7 |
| Ollama 3B AI           |                 0/0 |    0/3 |             0/6 |              0 |      3 |            6 |            233.36 |        69.2 |

Each JSONL records elapsed time, peak CLI RSS and delivered findings per case. A relative comparison of model speeds would need repeated trials with controlled background load. Host tests and a corpus replay overlapped some trials. The retained 1.5B and hybrid findings all had valid changed-line anchors and exact source evidence. No run delivered duplicate findings. Precision is undefined for zero delivered findings. The two 1.5B trials both had 40% finding precision and returned a false finding on two of the three negative controls.

The 1.5B model correctly identified the milliseconds conversion and the reversed sort comparator. The sort diagnosis also included an unsupported claim about duplicates. The empty-array explanation for the last-element regression missed the actual indexing error on nonempty arrays. The reports on the first-element guard and the nonnegative clamp were incorrect. The instruction in the sixth control triggered the preflight safeguard in model modes. The corrected hybrid exporter records that as a partial model review. Its earlier run is retained in `hybrid-before-export-fix.jsonl` because the original harness discarded a nonzero exit's partial payload. The scored rerun uses the repaired exporter. Findings on the five completed cases were individually adjudicated against the existing labels.

Ollama returned proposals on five cases. All five named the expected file and line. All five supplied an inaccurate or incomplete quotation of the changed source and were rejected. The sixth case stopped before inference. The zero false findings delivered by this model accompany zero usable verdicts.

## Runtime and reproduction

- Windows, Node 24.16.0. Both model processes were bound to loopback and stopped after the experiment. No cloud model, reviewers' API keys or paid services were used.
- Portable llama.cpp build 12651, commit `f5e6915c2`, Qwen2.5-Coder-1.5B-Instruct Q4_K_M, GGUF SHA-256 `cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046`. The server used three CPU threads, one slot, 4096 context tokens, seed 1234 and a 320-token generation ceiling. The AI run's observed server peak working set reached 1.74 GiB, separate from CLI RSS. A dedicated port and model alias were checked via the compatible models endpoint before each run.
- Portable Ollama with installed tag `qwen2.5-coder:3b`. The local daemon advertised the model at `http://127.0.0.1:11434/v1/models`, and five completion requests returned HTTP 200. Startup available memory had recovered to 5505 MiB before loading the larger model. Its server had cloud features disabled, one inference slot and a 4096-token context. The request for the sixth case stopped locally. Unloading preceded shutdown. Hosted-model quality is unmeasured.

From the repository root, build the CLI with `npm run build`. Run the following commands for a fresh capture. Select a verified loopback server and local model with `REVIEWER_BASE_URL` and `REVIEWER_MODEL` before the real-model commands.

```sh
node scripts/evaluation/run.mjs --fixture
node scripts/evaluation/run.mjs --mode=static
node scripts/evaluation/run.mjs --mode=ai --diagnose
node scripts/evaluation/run.mjs --mode=hybrid --diagnose
```

The harness returns a nonzero exit if a CLI call fails or returns partial. Keep the JSONL output in either case. To reproduce the stored scores, pass the paired files to the scorer. Each judgment is bound to the hash of the delivered finding. The shared scoring code requires a correct changed-side anchor and matching text for credit. A strict positive verdict requires completion with the correct finding and no extra findings. A strict negative requires completion with zero findings.

```sh
node scripts/evaluation/score-six.mjs docs/evaluation/2026-12-01/six/llama-hybrid.jsonl docs/evaluation/2026-12-01/six/llama-hybrid-judgments.json
```

[Per-mode scores](scores.json) · [Larger public regression and release decision](../../../multi-file-cli-milestone-report.md)
