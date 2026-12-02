# Independent local evaluation

Development examples informed the implementation. The previously published rule-family split is a regression test. A genuinely unseen result requires a new corpus, independent authors and a candidate frozen before anyone on the implementation team sees the inputs. There is currently no such score.

## Prepare and seal

1. An independent custodian selects realistic licensed or independently authored source changes across languages and defect families. Include edits with plausible look-alike negatives, multiline changes and unchanged context. For this rubric each positive has exactly one verifiable target diagnosis and one changed new-side anchor. A negative is valid for the target property. Have a second person verify each label against source and, where practical, a reference implementation or executable test on a separate trusted setup.
2. Partition by project, time and defect family before sampling. Deduplicate normalized source and near-duplicates against development and earlier evaluations. Record provenance, split procedure, counts per family and exclusions privately. Choose sample size, thresholds, adjudication procedure, candidate modes, one run per mode and treatment of failures before running predictions.
3. Use opaque, unique case IDs and neutral filenames. Remove label hints, secrets and private or unlicensed source from the inputs. Case files contain only snapshots. Use LF, UTF-8 without BOM, and keep the exact bytes. A null snapshot means absent. Include unchanged context files as identical before/after pairs. At least one file in each case must change. The runner stages the changes in a temporary Git repository and reviews them without executing case code.

```json
{
  "version": 1,
  "cases": [
    {
      "id": "public-format-example",
      "files": [{ "path": "sample.js", "before": "let n = 0;\n", "after": "let n = 1;\n" }]
    }
  ]
}
```

4. Retain the label file on the custodian's separate machine outside every development checkout, Git directory and shared folder. Its root has `version: 1`, `inputSha256` (raw bytes of inputs.json) and `cases`. Each entry has exactly `id` and `defect`. For a negative use JSON null. For a positive use an object with `file`, a one-based `line` in the new-side additions, and `diagnosis` describing the faulty behavior. Commit the raw label SHA-256 and input SHA-256 to an independent timestamped record before exporting predictions. Reveal only the digests. Keep the labels private throughout development.

## Freeze and predict

For the CPU-only release, register exactly one static run with `analysis: "static"` and `inference: null`. The AI and hybrid instructions below apply to archived experimental protocols. No model service participates in this acceptance milestone.

Use a dedicated clean clone on the independent runner, exact agreed commit, lockfile, Node version and a freshly built CLI. Record the reference and build fingerprint with the custodian. For AI and hybrid, record and verify the model file checksum, server binary version, alias, launch flags, sampling, CPU/GPU configuration and cold/warm policy locally. The predictor verifies the CLI fingerprint. The serving process and actual weights require independent verification; an endpoint's model alias alone cannot establish them.

```sh
npm ci
npm run build
node scripts/evaluation/blind-predict.mjs fingerprint
```

Prepare one JSON configuration per mode with exactly four fields. Set `version` to 1, `candidate` to the complete fingerprint object printed above, and `analysis` to `static`, `ai` or `hybrid`. Set `inference` to null for static. For AI and hybrid it is an object with `endpoint` (for example `http://127.0.0.1:18431/v1`), `model`, `weightsSha256` (64 lowercase hex digits) and `serverSettings` (the verified launch configuration as text). Use a standalone local model server with outbound traffic disabled. Register the config hashes alongside the corpus hash before scoring. The runner supplies an isolated app store, one reviewer pass, source text and an explicitly local endpoint. It inherits no provider credentials.

```sh
node scripts/evaluation/blind-predict.mjs inputs.json static.json frozen-static
node scripts/evaluation/blind-predict.mjs inputs.json ai.json frozen-ai
node scripts/evaluation/blind-predict.mjs inputs.json hybrid.json frozen-hybrid
```

Each new output directory contains canonical UTF-8 `predictions.json` and `manifest.json`. Cases are ordered by ID. Findings are ordered by file, line and canonical contents. Each case includes the CLI status, incomplete stage and omissions when available, and the delivered findings with file, line, evidence, diagnosis and producer. Timing is excluded from prediction bytes. The manifest binds raw corpus, configuration and prediction SHA-256 digests and case count. Send each printed manifest SHA-256 to independent timestamped storage before opening labels or judging findings. Stable serialization permits exact comparison of identical predictions. Generative inference can differ between runs. Keep the first agreed run, including failures. Record wall time, peak CLI/server working sets and host memory separately.

## Grade frozen predictions offline

On the custodian's machine, export the exact finding identities for blinded semantic grading:

```sh
node scripts/evaluation/blind-predict.mjs finding-ids frozen-hybrid/predictions.json
```

Have two independent graders compare the actual behavior described in each finding with the prespecified diagnosis. Hide mode and producer from graders when showing the source and finding text. Resolve disagreements according to the frozen rubric and retain both initial decisions privately. Grade a wrong mechanism or an off-target diagnosis false even when the line or title happens to match. The separate adjudication file has `version: 1`, `manifestSha256` and `cases`. Each case has `id` and `findings` in the same order as the export. For every finding supply `findingSha256` and boolean `matches`. Include empty lists for cases without findings.

```sh
node scripts/evaluation/blind-score.mjs inputs.json hybrid.json frozen-hybrid /private/labels.json /private/hybrid-judgments.json LABEL_SHA256 MANIFEST_SHA256
```

Substitute the previously recorded lowercase digest values. Run separately for each mode, using the same inputs and labels. The scorer verifies the frozen bytes, unique and complete case coverage, judgment identities, changed-side anchor and quoted line. At most one finding earns credit per positive. Additional findings, wrong diagnoses and invalid evidence count against finding precision. Incomplete cases retain valid finding credit but receive no strict verdict credit. Strict success requires completion with exactly the right single finding on a positive or zero findings on a negative. Empty precision denominators yield null. Report case and finding counts, precision, recall, strict accuracy, false findings, negative-case false-positive rate, invalid locations, quote mismatches, abstentions and coverage. Keep the existing release thresholds of 90% precision, 85% recall and 90% strict accuracy.

Publish aggregates and digests separately from development and public regression evidence. Preserve the private labels, judgments and provenance outside the development repository and conversation. Use this evaluation once for the frozen decision. Any subsequently disclosed failures become regression material for future candidates.
