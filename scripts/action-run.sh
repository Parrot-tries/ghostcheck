#!/usr/bin/env bash
# Runs the built GHOSTCHECK CLI with inputs passed by action.yml.
# The script uses the caller's working directory so relative scan paths resolve in the checked-out repository.
set -euo pipefail

action_path="${GITHUB_ACTION_PATH:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
scan_path="${GHOSTCHECK_INPUT_PATH:-.}"
fail_on="${GHOSTCHECK_INPUT_FAIL_ON:-warning}"
out="${GHOSTCHECK_INPUT_OUT:-${RUNNER_TEMP:-/tmp}/ghostcheck-report.json}"
sarif="${GHOSTCHECK_INPUT_SARIF:-}"

mkdir -p "$(dirname "$out")"

args=(scan "$scan_path" --out "$out" --no-color --no-progress)
if [ -n "$fail_on" ] && [ "$fail_on" != "never" ]; then
  args+=(--fail-on "$fail_on")
fi
if [ -n "${GHOSTCHECK_INPUT_CONFIG:-}" ]; then
  args+=(--config "$GHOSTCHECK_INPUT_CONFIG")
fi
if [ -n "${GHOSTCHECK_INPUT_DB:-}" ]; then
  args+=(--db "$GHOSTCHECK_INPUT_DB")
fi
if [ "${GHOSTCHECK_INPUT_NO_GIT:-false}" = "true" ]; then
  args+=(--no-git)
fi
if [ -n "${GHOSTCHECK_INPUT_MAX_FILES:-}" ]; then
  args+=(--max-files "$GHOSTCHECK_INPUT_MAX_FILES")
fi
if [ -n "${GHOSTCHECK_INPUT_MAX_DURATION_MS:-}" ]; then
  args+=(--max-duration-ms "$GHOSTCHECK_INPUT_MAX_DURATION_MS")
fi
if [ -n "${GHOSTCHECK_INPUT_EXTRA_ARGS:-}" ]; then
  read -r -a extra <<< "$GHOSTCHECK_INPUT_EXTRA_ARGS"
  args+=("${extra[@]}")
fi

set +e
node "$action_path/apps/cli/dist/index.js" "${args[@]}"
code=$?
set -e

if [ -n "$sarif" ]; then
  mkdir -p "$(dirname "$sarif")"
  if [ -f "$out" ]; then
    set +e
    node "$action_path/apps/cli/dist/index.js" sarif "$out" --out "$sarif" >/dev/null
    sarif_code=$?
    set -e
    if [ "$sarif_code" -ne 0 ] && [ "$code" -eq 0 ]; then
      code="$sarif_code"
    fi
  else
    sarif=""
    if [ "$code" -eq 0 ]; then
      code=1
    fi
  fi
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'report=%s\nsarif=%s\nexit-code=%s\n' "$out" "$sarif" "$code" >> "$GITHUB_OUTPUT"
fi
exit "$code"
