#!/usr/bin/env bash
# Downloads the build of this branch's last successful run into $1.
#
# A run only succeeds when its deploy did and the site answered afterwards, so
# its build is one known to work. Builds are kept for as long as the workflow
# says (retention-days); with none left this fails, and says so.
set -euo pipefail
into="${1:?where to put it}"
runs="repos/$GITHUB_REPOSITORY/actions/workflows/azure-static-web-apps.yml/runs?branch=$GITHUB_REF_NAME&status=success&per_page=20"
for run in $(gh api "$runs" --jq '.workflow_runs[] | select(.event != "pull_request") | .id'); do
  [ "$run" = "${GITHUB_RUN_ID:-}" ] && continue
  artifact=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/artifacts?name=figmark-build" --jq '[.artifacts[] | select(.expired | not)][0].id // empty')
  [ -n "$artifact" ] || continue
  rm -rf "$into" "$into.zip"
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$artifact/zip" > "$into.zip"
  unzip -q "$into.zip" -d "$into" && rm "$into.zip"
  if [ -f "$into/app/dist/index.html" ] && [ -f "$into/api/dist/api/src/index.js" ]; then
    echo "The last build that worked is from run $run."
    exit 0
  fi
done
echo "::error::No earlier working build of $GITHUB_REF_NAME is kept, so nothing was put back. Deploy a good commit by hand."
exit 1
