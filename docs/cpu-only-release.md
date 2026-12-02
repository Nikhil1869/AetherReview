# CPU-only release candidate · December 2, 2026

See the [subsequent PR acceptance investigation](pr-acceptance.md) for the updated workflow trust boundary, case-level misses and release decision.

**Release hold.** The CLI now defaults to deterministic JavaScript and TypeScript review regardless of saved model settings. An ordinary installation never requires a model SDK, model server, accelerator, API key or subscription. The dashboard opens after forge sign-in and previews with the same static mode. Experimental AI and hybrid code and tests remain available through explicit selection and an optional peer dependency. The offline doctor is the default.

## PR check and rule coverage

The read-only workflow builds the reviewer from the event base and compares the verified merge base to the committed PR head. It uses built-in policy and validates line evidence. Optional MCP Forge metadata includes bounded related paths, relevant architecture directories and declared dependency names from the base checkout. Forge errors are visible and leave source analysis available. The workflow reports one of four review statuses and sets the ordinary job conclusion. [Workflow and adoption requirements](github-actions-design.md)

The analyzer adds duplicate object-literal data keys and impossible literal `typeof` comparisons. The rules use the existing parser, line mapping and bounded snapshot adapter. Independently derived fixtures compare diagnostics and changed-line anchors against ESLint’s `no-dupe-keys` and `valid-typeof`. The existing conservative control-flow checks still cover unreachable expressions after supported control transfers.

### ESLint evaluation

Using ESLint’s `Linter.verify` directly avoids filesystem configuration discovery. The trial passed an explicit flat rule set and set `noInlineConfig`. It ran 60 known development snippets in one process, returning 30 diagnostics with zero fatal parses. The observed elapsed time was 2.17 seconds and process peak RSS was 79.2 MiB, including the ESLint runtime. This was a diagnostic count on development material. ESLint’s JavaScript parser and current Node floor (22.13 in the Node 22 line) differ from the supported TypeScript path and installed CLI floor (22.12). ESLint remains an oracle in development. Shipping it and a TS parser alongside the existing analyzer would expand the dependency tree and create two production parser paths. No repository lint configuration, plug-ins, processors or package scripts are loaded. [ESLint Node API](https://eslint.org/docs/latest/integrate/nodejs-api)

## Known corpus replay

| Static evaluation                      | Precision | Recall | Strict accuracy | False findings | Missed | Inconclusive |
| -------------------------------------- | --------: | -----: | --------------: | -------------: | -----: | -----------: |
| Development, six files per batch       |      100% |  18/30 |           48/60 |              0 |     12 |            0 |
| Public regression, six files per batch |      100% |   6/30 |           29/60 |              0 |     24 |           12 |
| Public regression, individual files    |      100% |   6/30 |           35/60 |              0 |     24 |            2 |

The two new rule identities were mapped to the corresponding ESLint oracle identities. The inputs, labels and scoring semantics stayed fixed. The previously examined public partition is regression evidence. The candidate delivered zero invalid locations, mismatched quotations or excess findings. Recall and strict accuracy remain below release thresholds. [Frozen scores](evaluation/2026-12-02/scores.json) · [Artifact manifest](evaluation/2026-12-02/manifest.json)

## CPU performance

Windows and Node 24.16.0. Three runs per condition on committed changes in both project repositories. Benchmarks verify the base checkout remains unchanged. Reported CPU and RSS are for the CLI process and exclude Git and Forge child usage. Wall time includes CLI startup and all child waits. Checkout and dependency installation are outside the measured interval. The samples overlapped other verification processes.

| Change set                   | Mode              | Median wall time | Median CLI CPU | Peak CLI RSS |
| ---------------------------- | ----------------- | ---------------: | -------------: | -----------: |
| AetherReview, 17 JS/TS files | Startup only      |           0.75 s |         0.64 s |     61.7 MiB |
| AetherReview, 17 JS/TS files | Static check      |           8.47 s |         2.92 s |    122.6 MiB |
| AetherReview, 17 JS/TS files | Static with Forge |           9.66 s |         3.00 s |    125.6 MiB |
| MCP Forge, 13 JS files       | Startup only      |           0.57 s |         0.56 s |     64.2 MiB |
| MCP Forge, 13 JS files       | Static check      |           6.85 s |         2.77 s |    126.7 MiB |
| MCP Forge, 13 JS files       | Static with Forge |           5.72 s |         2.67 s |    127.5 MiB |

The two samples are small project changes. Differences between the Forge-on and Forge-off timings include host load and filesystem effects. Each reviewed all selected JS/TS files. The CLI package measured about 71 KB compressed and 269 KB unpacked, excluding npm dependencies. The separate restricted analysis bundle is rebuilt independently. Use `node scripts/evaluation/bench-pr.mjs REPOSITORY BASE HEAD FORGE_ENTRY` to reproduce.

- AetherReview benchmark base `51919473a490bd6730e5b379de73e6b7d34492b8`, head `a9f47d34b17835c87e39c1e60afa62b67aaef69d`.
- MCP Forge benchmark base `db08d5be0edf67545dc89289ce0eb0603ae4121a`, head `a5ef06b03e1ab2f7abd85e9aca7b58138840d265`.

## Verification

The implementation is recorded at AetherReview commit `f440b26274e776591503666e6977f9e31f35f83d` and the companion validator at Forge commit `c0fb303468873c5e693c2540263961cfce325649`. The PR workflow's YAML, pinned action revisions and Bash syntax were checked. The CLI also connected against the exact public Forge pin and verified its declared-dependency metadata using a disposable Git fixture. A separate approved snapshot run passed both new rule IDs through the restricted worker and host validation with exact anchors on lines 1 and 2. Its bundle SHA-256, identical on Windows Node 22 and 24, was `723373dfe5696aa07877d8f1972dfe2c0dd665c694e16e34a9da7e260b085a76`.

Windows tests passed on Node 22.23.4 and 24.16.0. AetherReview ran 380 tests per runtime and MCP Forge ran 94 per runtime with the real pinned artifact. Node 24 V8 coverage was 79.32% statements, 70.90% branches, 84.61% functions and 81.75% lines. Existing thresholds passed. The clean-package install and uninstall smoke passed on both runtimes. It verified the SDK was absent from the core install, ran the default review against staged source without contacting a reviewer, and used simulated endpoints only for compatibility tests after explicitly installing the optional SDK.

The runtime audit is clear after updating `cross-spawn` to 7.1.2 and `ws` to 8.23.1. The full audit retains one low-severity development advisory. [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)

## Release gates

- Verify the static PR workflow against an authorized disposable GitHub PR. Confirm checkout trust, fork support, head changes, a partial check and the summary on a real runner.
- Verify the six-job matrix for the exact candidate SHA. Windows, Ubuntu and macOS runners each use Node 22 and 24. Local Git fixtures don’t establish hosted execution.
- Keep the 90% precision, 85% recall and 90% strict-accuracy gates. Public corpus replay is known regression evidence. Use the separately governed sealed evaluation for generalization claims. [Independent evaluation protocol](blind-evaluation.md)
- Review dependency audit results and record the residual development risk decision. Keep remote publication disabled in the static workflow. Existing live publication acceptance remains separate.

Prior real inference results are archived for historical comparison. This milestone used no model server, downloaded weights or external inference. [December 1 report](multi-file-cli-milestone-report.md)
