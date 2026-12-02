# Read-only pull request acceptance

The static workflow uses `pull_request_target` for open, reopen, update and ready-for-review events. GitHub selects the workflow from the repository's trusted default branch. A workflow introduced only in a PR cannot bootstrap this check. The job requests only `contents: read`, persists no checkout credentials, uses standard hosted CPU runners and has no remote publication step. The runner builds the reviewed AetherReview revision in its own directory with pinned checkout/setup actions and locked dependencies. In AetherReview this revision is `github.workflow_sha`. A downstream installation must pin the reviewer to a full AetherReview commit available on GitHub. [GitHub event trust](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target) · [Workflow SHA](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts)

The reviewer's code and the optional pinned Forge server are outside the target checkout. The target checkout supplies the event base for bounded Forge metadata only. The last step fetches the public merge ref into Git's object store, verifies the ordered base and head parent IDs and resolves a unique merge base. AetherReview parses changed regular blobs without checking out the PR head or executing repository scripts, configuration, plugins or package managers in the target directory. The anonymous fetch requires a public repository. A missing ref, conflicting PR or stale event fails closed. Optional Forge metadata failure is visible in the summary.

| Review status       | Job outcome | Meaning                                                         |
| ------------------- | ----------- | --------------------------------------------------------------- |
| Passed              | Success     | All selected JS/TS covered, no finding at the warning threshold |
| Findings            | Failure     | Source-verified finding at the threshold                        |
| Inconclusive        | Failure     | Event, objects, coverage or limits prevented a complete verdict |
| No applicable files | Success     | All changed paths outside the supported new-side JS/TS scope    |

The summary includes the reviewer and PR head SHAs, selected and analyzed file counts, excluded change count and source lines when available. The trusted event's run SHA belongs to the default branch. Record the head association that GitHub actually displays before configuring any required check. This design makes no Checks API writes. A matching job name alone cannot establish a required head check. [GitHub event SHAs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target)

## Disposable Fixit acceptance

Build the exact committed candidate, then run the following with a local Fixit checkout and an unused output directory.

```sh
npm ci --ignore-scripts
npm run build
node scripts/evaluation/fixit-acceptance.mjs PATH_TO_FIXIT origin/master NEW_OUTPUT_DIRECTORY
```

The rehearsal uses shared Git objects and a temporary index. It runs the actual workflow's final Bash step against a local merge ref, verifies the summary and exit status, and emits two patches, a downstream workflow pinned to the candidate, three local summaries and their SHA-256 manifest. The first patch adds two files with one invalid `typeof` comparison at line 2 and one clean control. The second corrects the comparison. The simulation leaves the Fixit checkout untouched and omits optional Forge working-tree metadata.

After separate authorization, the candidate must be available on GitHub and the reviewed downstream workflow adopted on Fixit's trusted default branch. Adding the workflow to the fixture PR alone cannot activate it. Recheck the approved base before applying the fixture. Capture the run and job URLs, reviewer SHA, event base/head, effective token permissions printed by the runner, actual summary, changed-file counts, file/line, Forge status and job conclusion for both heads. Record the check suite's actual SHA separately. Branch protection configuration, merging and publication are outside this acceptance test.

## Six-job package verification

Push and manual runs in the trusted AetherReview repository check out and assert the event SHA. Every matrix leg exercises the package on Ubuntu, macOS or Windows with Node 22 or 24. The clean install records install time and one-file review CPU, peak RSS and wall time. Each leg also benchmarks the same historical 17-file source comparison. For acceptance retain the six job URLs, conclusions, runner versions, package installation metrics and benchmark output for the exact candidate commit. Fork source reviews use the separate static workflow.
