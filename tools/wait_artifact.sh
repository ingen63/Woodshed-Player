#!/usr/bin/env bash
# #210: waits until an artifact uploaded in this workflow run is listed. actions/deploy-pages asks for the list once
# and fails if GitHub does not know the artifact yet, which happens within the first second after the upload.
#
#   tools/wait_artifact.sh <name>
#
# Needs GITHUB_REPOSITORY, GITHUB_RUN_ID, GH_TOKEN (actions: read) and gh. The artifact has to be in the list three
# times in a row, because the servers that answer may not all know it at the same moment. A failing request counts as
# «not listed». Gives up after WAIT_ARTIFACT_SECONDS (default 120), asking every WAIT_ARTIFACT_INTERVAL (default 2) s.
set -euo pipefail

name=${1:?usage: tools/wait_artifact.sh <name>}
limit=${WAIT_ARTIFACT_SECONDS:-120}
interval=${WAIT_ARTIFACT_INTERVAL:-2}
url="repos/${GITHUB_REPOSITORY:?}/actions/runs/${GITHUB_RUN_ID:?}/artifacts?per_page=100"

seen=0
SECONDS=0
while true; do
  if names=$(gh api "$url" --jq '.artifacts[].name') && grep -Fxq -- "$name" <<<"$names"; then
    seen=$((seen + 1))
  else
    seen=0
  fi
  if [ "$seen" -ge 3 ]; then
    echo "wait_artifact: «$name» is listed after $SECONDS s"
    exit 0
  fi
  if [ "$SECONDS" -ge "$limit" ]; then
    echo "::error::wait_artifact: the artifact «$name» is not listed in this run $limit s after the upload"
    exit 1
  fi
  sleep "$interval"
done
