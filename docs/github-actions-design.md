# Read-only pull-request validation

AetherReview’s static PR workflow uses `pull_request` on a standard GitHub-hosted Linux runner. It runs for open, reopen, update and ready-for-review events. The workflow checks out the event’s base commit, installs its locked tooling with lifecycle scripts disabled and builds the reviewer from that commit. The new workflow and CLI command must both be present on the target base before the first successful run. This example fetches the synthetic merge ref anonymously from the public base repository.

The fetched PR source stays in Git objects. The reviewer checks the synthetic merge commit’s ordered parents against both event SHAs and resolves a unique merge base. It reads the changed side from the head’s regular Git blobs. Missing, superseded or unverifiable objects produce an inconclusive result. Changes to a PR’s package scripts, ESLint config, plugins or AetherReview norms have no effect on the analyzer or its policy.

The workflow grants only `contents: read`, persists no credentials, accepts no model credentials and publishes to the job summary. A GitHub check is the runner’s own job conclusion. The workflow has no comment, review or deployment step. The event can carry workflow edits on its merge branch. A maintainer should protect workflow changes before requiring this check as an enforced policy. The workflow itself is designed for the public AetherReview repository and expects the remote merge ref to be readable.

Optional MCP Forge starts separately from a reviewed public revision. It reads bounded file listings, architecture and dependency declarations from the trusted base checkout and displays that provenance as working-tree metadata. The PR head is never checked out to provide Forge context. A metadata failure leaves the static verdict available. Findings always come from the pinned Git head.

| Outcome             | Conclusion                                                                     |
| ------------------- | ------------------------------------------------------------------------------ |
| Passed              | Complete analysis of selected JS/TS files with zero warning-or-higher findings |
| Findings            | Complete analysis with at least one warning-or-higher finding                  |
| Inconclusive        | Event, Git objects or selected JS/TS coverage could not be verified            |
| No applicable files | Successful job with an explicit out-of-scope summary                           |

The check reviews selected JS/TS additions and modifications. Files in other languages and deletions are counted outside scope. Oversized, sensitive, unsupported JS/TS syntax, binary or unavailable selected changes cause an incomplete result. A reporting limit also makes the result incomplete. The job produces a nonzero exit for findings or inconclusive analysis.

The merge-parent, fork and policy checks are covered by local Git fixtures. Adoption still requires an authorized hosted run on a disposable PR including fork, stale head, unsupported change and summary checks. The separate six-job CI matrix verifies the package and CLI on Windows, Ubuntu and macOS with Node 22 and 24. Record the exact SHA for those jobs. [GitHub workflow security](https://docs.github.com/en/actions/reference/security/secure-use) · [GitHub permission configuration](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions)
