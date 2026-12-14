#!/usr/bin/env bash
# Called from the base checkout by the pinned reviewer. Never source files from the target.
set -euo pipefail
umask 077
export GIT_NO_REPLACE_OBJECTS=1 GIT_NO_LAZY_FETCH=1 GIT_TERMINAL_PROMPT=0
phase=before
reject() {
  printf '### AetherReview · inconclusive\n\n`%s` (%s analysis)\n' "$1" "$phase" >> "$GITHUB_STEP_SUMMARY"
  exit 1
}
trap 'reject UNVERIFIED_EQUIVALENCE' ERR
sha='^[0-9a-f]{40}$'
[[ "$GITHUB_EVENT_NAME" == pull_request && "$PR_NUMBER" =~ ^[1-9][0-9]*$ &&
   "$GITHUB_REF" == "refs/pull/$PR_NUMBER/merge" &&
   "$GITHUB_REPOSITORY" =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]] || reject UNSUPPORTED_SNAPSHOT
for oid in "$GITHUB_SHA" "$WORKFLOW_SHA" "$BASE_SHA" "$HEAD_SHA" "$REVIEWER_SHA"; do
  [[ "$oid" =~ $sha ]] || reject UNSUPPORTED_SNAPSHOT
done
base_ref="refs/heads/$GITHUB_BASE_REF"
head_ref="refs/pull/$PR_NUMBER/head"
git check-ref-format "$base_ref" 2>/dev/null || reject UNSUPPORTED_SNAPSHOT
reviewer="$GITHUB_WORKSPACE/reviewer"

# Only the runner's event IDs and the base repository's public PR ref may select objects.
fetch_commit() {
  git fetch --quiet --no-tags --no-recurse-submodules origin "$1" 2>/dev/null ||
    reject MISSING_GIT_OBJECT
}
check_merge() {
  local id=$1 type line object tree first second extra
  type=$(git cat-file -t "$id" 2>/dev/null) || reject MISSING_GIT_OBJECT
  [[ "$type" == commit ]] || reject INVALID_MERGE
  line=$(git show -s --no-notes --no-show-signature --format='%H %T %P' "$id" -- 2>/dev/null) ||
    reject INVALID_MERGE
  read -r object tree first second extra <<< "$line"
  [[ "$object" == "$id" && "$tree" =~ $sha && "$second" =~ $sha && -z "$extra" ]] ||
    reject INVALID_MERGE
  [[ "$first" == "$BASE_SHA" ]] || reject DIFFERENT_BASE_PARENT
  [[ "$second" == "$HEAD_SHA" ]] || reject DIFFERENT_HEAD_PARENT
  git cat-file -e "$tree^{tree}" 2>/dev/null || reject MISSING_GIT_OBJECT
  [[ "$tree" == "$event_tree" ]] || reject CHANGED_SOURCE_TREE
}

verify() {
  local origin refs live expected
  origin=$(git remote get-url origin 2>/dev/null) || reject UNSUPPORTED_SNAPSHOT
  [[ "${origin%.git}" == "https://github.com/$GITHUB_REPOSITORY" ]] || reject UNSUPPORTED_SNAPSHOT
  [[ "$(git rev-parse HEAD)" == "$BASE_SHA" ]] || reject STALE_EVENT
  [[ "$(git -C "$reviewer" rev-parse HEAD)" == "$REVIEWER_SHA" ]] || reject CHANGED_REVIEWER

  fetch_commit "$GITHUB_REF"
  live=$(git rev-parse --verify FETCH_HEAD) || reject MISSING_GIT_OBJECT
  [[ "$live" =~ $sha ]] || reject INVALID_MERGE
  if [[ "$phase" == before ]]; then
    # Ask the same origin for superseded merge IDs. Never use a local ref as a fallback.
    if [[ "$GITHUB_SHA" != "$live" ]]; then fetch_commit "$GITHUB_SHA"; fi
    if [[ "$WORKFLOW_SHA" != "$GITHUB_SHA" && "$WORKFLOW_SHA" != "$live" ]]; then
      fetch_commit "$WORKFLOW_SHA"
    fi
    event_tree=$(git rev-parse --verify "$GITHUB_SHA^{tree}" 2>/dev/null) || reject INVALID_MERGE
  fi
  check_merge "$GITHUB_SHA"
  if [[ "$WORKFLOW_SHA" != "$GITHUB_SHA" ]]; then check_merge "$WORKFLOW_SHA"; fi
  if [[ "$live" != "$GITHUB_SHA" ]]; then check_merge "$live"; fi
  if [[ "$phase" == after && "${analysis_merge:-}" != "$live" ]]; then
    check_merge "$analysis_merge"
  fi
  # Tree identity includes modes, submodules and all nested workflow files.
  expected=$(git rev-parse --verify "$BASE_SHA:.github/workflows" 2>/dev/null) ||
    reject MISSING_GIT_OBJECT
  [[ "$(git rev-parse --verify "$live:.github/workflows" 2>/dev/null)" == "$expected" ]] ||
    reject MODIFIED_WORKFLOW
  refs=$(git ls-remote --refs origin "$base_ref" "$head_ref" "$GITHUB_REF" 2>/dev/null) ||
    reject UNVERIFIED_EQUIVALENCE
  grep -Fxq "$BASE_SHA"$'\t'"$base_ref" <<< "$refs" || reject STALE_EVENT
  grep -Fxq "$HEAD_SHA"$'\t'"$head_ref" <<< "$refs" || reject STALE_PR_HEAD
  grep -Fxq "$live"$'\t'"$GITHUB_REF" <<< "$refs" || reject UNVERIFIED_EQUIVALENCE
  verified_merge=$live
}

verify
analysis_merge=$verified_merge
report=$(mktemp "$RUNNER_TEMP/aetherreview.XXXXXXXX")
trap 'rm -f "$report"' EXIT
status=0
node "$reviewer/dist/cli.js" check-pr --event "$GITHUB_EVENT_PATH" \
  --repository "$GITHUB_REPOSITORY" --merge-ref "$analysis_merge" --github-snapshot > "$report" || status=$?
phase=after
verify
[[ -s "$report" && "$status" -le 2 ]] || reject UNSUPPORTED_SNAPSHOT
{
  printf '### Advisory static review\n\nReviewer %s\n\nWorkflow %s\n\nEvent merge %s\n\nFetched merge %s\n\nFinal merge %s\n\nEvent base %s\n\nPR head %s\n\n' \
    "$REVIEWER_SHA" "$WORKFLOW_SHA" "$GITHUB_SHA" "$analysis_merge" "$verified_merge" "$BASE_SHA" "$HEAD_SHA"
  cat "$report"
} >> "$GITHUB_STEP_SUMMARY"
exit "$status"
