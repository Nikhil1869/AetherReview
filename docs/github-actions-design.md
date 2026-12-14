# Advisory GitHub pull request review

## Why the trigger changes

Fixit draft PR #5 opened at `a0317b10638a3d9bfbac390e32657c528514e91c`. GitHub associated suite 133073869265 with the PR head but blocked the installed `pull_request_target` workflow at startup. There were zero jobs and zero check runs. Effective token permissions, review coverage and the rendered reviewer summary were unobservable. GitHub documents a default public-repository event restriction, enforced for affected repositories from December 2, 2026. The replacement uses standard `pull_request` events and requires no change to Actions policy. [Blocked run](https://github.com/Nikhil1869/Fixit/actions/runs/49226623208) · [GitHub policy](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target)

| Property                  | Installed Fixit workflow                            | Proposed advisory workflow                                                                                                                   |
| ------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Event and workflow source | `pull_request_target`, trusted default branch       | `pull_request`, synthetic merge context                                                                                                      |
| Trigger actions           | Opened, reopened, synchronize, ready for review     | Same, including drafts                                                                                                                       |
| Permissions and inputs    | Contents read, pinned public reviewer               | Contents read, same reviewer, pinned checkout and setup-node, no persisted checkout credentials                                              |
| Revision guards           | Event base and head checked against fetched parents | Also bind workflow SHA, merge SHA, local base checkout, live base branch and both public PR refs. Recheck freshness before emitting results. |
| Workflow changes          | Selected by default branch                          | Reject changed workflow trees when the guard itself is intact                                                                                |
| Assurance                 | Blocked by event policy                             | Advisory. Review the actual workflow definition independently.                                                                               |

### Trust boundary

The reviewed YAML builds only `Nikhil1869/AetherReview@e9a2ad5dca42b7bce37d43c1fb2f2091b24c2431` in a dedicated checkout. It verifies the pinned commit before running a locked install with lifecycle scripts disabled and invoking the trusted build. The target checkout is the event base. Git fetches PR objects from the public base repository without submodules. The target contributes no package installation, build, project configuration, executable, or plugin to the review. The static check uses no private Forge checkout, model, API key or accelerator. Standard public hosted runners are covered by GitHub's free usage terms. [Billing](https://docs.github.com/en/actions/concepts/billing-and-usage)

The merge-context workflow itself is mutable. A PR can remove the guards, replace the pin or print a fabricated verdict. In particular, same-repository contributors can propose changes to permissions and secret references. The reviewed workflow omits secrets, cache writes, repository writes, privileged follow-up events and publication steps. Fork restrictions and approval policies vary by repository. A workflow cannot authenticate its own replacement. Treat this job as advisory even when GitHub associates its check with the correct head. A mandatory gate would require an independently controlled workflow or verifier. [Event security model](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target) · [Token permissions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions)

## Revision and source guarantees

1. The job requires a numeric PR number and `refs/pull/N/merge`. It compares `github.workflow_sha` to the event's `GITHUB_SHA`. Both must identify the fetched merge for this non-reusable workflow. Neither selects the reviewer.
2. The checkout must equal the base SHA. Git must resolve the merge with exactly two parents in order, event base then event PR head. Compare the base and merge workflow trees. Verify the current base branch, PR head and merge refs through a single public remote listing. A changed base after a PR was opened is supported when the event and current refs agree.
3. The pinned CLI validates the event repository, PR identity, supported action, immutable IDs and ordered parents. It resolves one merge base and compares that ancestor to the actual head. The summary's comparison base can therefore differ from the event base. The synthetic merge tree never supplies the reviewed source.
4. The CLI resolves literal paths at the head, accepts regular blobs, bounds reads and recomputes the Git object digest over the byte length, blob header and decoded source. It rejects mismatched bytes, malformed source and unsafe paths. Hunk counts determine added lines. Every added line must agree with the source before a rule can emit a finding. Findings carry the path, exact new-side evidence, line and head revision. The Git digest is checked internally. It is not a printed SHA-256 attestation.
5. Buffer Markdown privately until the same three public refs are checked again. A changed or missing ref suppresses stale findings. PR-number concurrency cancels superseded jobs. A later push can still occur after this final observation. Match the current head against the run and check IDs when reading results.

Missing event data, including unavailable fork metadata, leads to an inconclusive result. Fork PRs with a complete payload use the base repository's public PR refs. A merge conflict can prevent GitHub from starting a workflow at all. Contributor approvals, network availability and runner scheduling require hosted verification. [PR revision semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request) · [Workflow SHA](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#github-context)

| Result              | Exit | Interpretation                                                                                                                                            |
| ------------------- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passed              |    0 | Complete coverage of selected new-side JS/TS, no threshold finding                                                                                        |
| Findings            |    2 | At least one verified warning or critical diagnostic                                                                                                      |
| Inconclusive        |    1 | Setup, identity, freshness, object, parsing, source or budget failure. Healthy siblings' findings survive partial coverage when the snapshot is verified. |
| No applicable files |    0 | The summary explicitly reports zero applicable files. Unsupported languages and deletions fall outside scope.                                             |

A rename with new hunks maps to the new path. A selected rename without reviewable hunks may yield partial coverage. At most 32 files are attempted, source bodies are bounded at 256 KiB each, the patch budget is 384,000 characters and only 25 findings are delivered. Optional Forge context is off in this workflow.

## Rehearse Fixit PR #5 locally

The [one-file replacement](evaluation/2026-12-14/00-replace-static-workflow.patch) targets Fixit master at `49aa52a5c85fb04f9dea757775340ad6a591f72d`. Its SHA-256 is `ef9a0f170baa69cd4d8d48cacbc366aafc3bb5de51f32776925210e6af038e49`. The [proposed file](../.github/workflows/pr-static-review.yml) has SHA-256 `38e69bc46883e7e074848bcb4ee2cecffddfb0ff6313fca236ced339bd90038a`. The December 3 installation recipe is historical. Use the harness from that revision only to reproduce the original baseline.

Use a clean, separately built reviewer checkout at the pinned SHA. Build it with `npm ci --ignore-scripts --no-audit --no-fund` and `npm run build`. The Fixit clone must contain the installed workflow and the original defect object. These commands only read GitHub and create local files.

```sh
git clone --no-checkout --single-branch --branch master --depth 2 https://github.com/Nikhil1869/Fixit.git LOCAL_FIXIT
git -C LOCAL_FIXIT fetch --no-tags --no-recurse-submodules origin refs/pull/5/head:refs/acceptance/defect
node scripts/evaluation/fixit-acceptance.mjs LOCAL_FIXIT 49aa52a5c85fb04f9dea757775340ad6a591f72d NEW_OUTPUT_DIRECTORY PINNED_REVIEWER
```

Run the harness from the remediation checkout with Git and Bash available. It uses a disposable repository, temporary event files and local refs to run the workflow's actual Bash review step. The synthetic base contains only the proposed workflow edit. The head remains the original defective commit for the first trial. The correction uses the frozen one-line patch locally. The output includes byte-exact summaries, revision IDs, fixture and replacement patches, and SHA-256 hashes. The harness cannot reproduce GitHub scheduler decisions, effective token scopes, or UI rendering.

## Separately authorized live continuation

1. Confirm Fixit's open draft #5 still points at the original defect, verify the latest default-branch tree and recheck the generated patch. Authorize replacing only `.github/workflows/aetherreview-static.yml` on the trusted default branch subject to existing protections. Verify the installed bytes and record the new base. The push may run Fixit's existing Quality gates and Vercel integration. Capture any new PR run before considering another trigger.
2. If a fresh event is needed, separately authorize closing and reopening the same unmerged draft while preserving the branch. Check the draft flag and exact unchanged head before and after. This is preferred because it preserves the defective revision. Reopening can retrigger other workflows and previews. If reopening is unavailable, an explicitly approved empty commit can trigger synchronize with the identical fixture tree and a new head SHA. Record both IDs. Ready-for-review changes the draft state and is outside this plan. A retry of the old blocked run reuses its original event revision. [GitHub rerun semantics](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)
3. Record the failing analysis before authorizing any correction. Require exactly one invalid typeof finding at `aetherreview-acceptance/defect.ts:2`, the literal evidence `return typeof value === "text";`, a clean control, and 2/2 files. A startup failure cannot meet this requirement.
4. Only after separate approval apply the frozen correction on that same branch and verify only the one line changes to compare against `"string"`. Capture the synchronize run and require zero findings, 2/2 coverage and success. Keep PR #5 in draft and unmerged.

### Evidence for each revision

Record the PR URL, number, head, event base, workflow revision, synthetic merge, comparison base, analyzed head, pinned reviewer, run ID, attempt, job URL and conclusion. Inspect the job setup log for effective token scopes and the rendered summary for coverage, source locations and exact evidence. Keep scopes only. Retrieve the run's check suite and the job's check run by ID. Compare their head SHAs and PR references with the check lists for the actual PR head, base and synthetic merge. A check present only on the base or merge is informational. Absence of a check leaves association unverified. Preserve both observations before any new push.

Track Fixit's own Quality gates and Vercel status separately. The original Quality gates run and its base run reported the same five formatting failures. Vercel reported preview deployment failure. Neither is a dependency of this standalone job. Their results may affect other repository checks. [Original PR](https://github.com/Nikhil1869/Fixit/pull/5) · [Quality gates](https://github.com/Nikhil1869/Fixit/actions/runs/49226623469/job/151440464822)

The separate six-job CI workflow still verifies push and dispatch SHAs on Node 22 and 24 across Windows, Ubuntu and macOS. The six successes at the pinned reviewer revision establish its package baseline. The proposed PR workflow requires its own live acceptance.
