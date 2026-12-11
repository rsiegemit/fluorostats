#!/usr/bin/env bash
# One command before a release: the full gate, the real-data smoke on the development
# libraries and the same smoke on the frozen engine's libraries. Every step runs (a failure
# does not stop the rest); the end is a one-screen PASS/FAIL table, and the exit status is
# non-zero unless every step passed.
#
#   scripts/release_check.sh
#
# Environment:
#   FLUOROSTATS_E2E_PORT   Playwright's server port (default 8776; never 8765)
#   FLUOROSTATS_E2E_BASE   its private data/work folder (default: under the log folder)
#   FLUOROSTATS_REALDATA_CONFIG  the real-data config (default ~/.config/fluorostats/realdata.json)
#   FLUOROSTATS_METHODS_PAPER    the local methods_paper folder holding the Fig 6 guard
#                                (default: this checkout's, else the main checkout's)
#   RELEASE_CHECK_LOGS     where each step's log goes (default: a new temporary folder)
set -uo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo" || exit 1
export PYTHONPATH="$repo/src"  # absolute: run jobs (subprocesses) must load this checkout
logs="${RELEASE_CHECK_LOGS:-$(mktemp -d "${TMPDIR:-/tmp}/fluorostats-release-check.XXXXXX")}"
mkdir -p "$logs"
port="${FLUOROSTATS_E2E_PORT:-8776}"
if [[ "$port" == 8765 ]]; then
  echo "port 8765 is the installed app's; choose another FLUOROSTATS_E2E_PORT" >&2
  exit 2
fi
e2e_base="${FLUOROSTATS_E2E_BASE:-$logs/e2e}"

papers="${FLUOROSTATS_METHODS_PAPER:-}"
if [[ -z "$papers" ]]; then
  papers="$repo/methods_paper"
  main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo "$repo/.git")")"
  [[ -d "$papers" ]] || papers="$main/methods_paper"
fi

names=() results=() times=()
step() {  # step NAME COMMAND...: run it, log it, record PASS/FAIL and its time
  local name="$1" log="$logs/$(echo "$1" | tr ' /' '__').log" start end status
  shift
  printf '%-28s ' "$name"
  start=$(date +%s)
  ("$@") >"$log" 2>&1
  status=$?
  end=$(date +%s)
  names+=("$name") times+=("$((end - start))")
  if [[ $status -eq 0 ]]; then results+=(PASS); else results+=("FAIL (exit $status)"); fi
  echo "${results[${#results[@]}-1]}  $((end - start)) s"  # macOS bash 3.2: no [-1]
}
skip() {  # skip NAME WHY: a step that could not run counts as not passed
  names+=("$1") times+=(0) results+=("SKIP: $2")
  printf '%-28s SKIP: %s\n' "$1" "$2"
}

head="$(git rev-parse --short HEAD)"  # the commit checked, named again in the table
echo "release check of $head ($(git rev-parse --abbrev-ref HEAD)); logs in $logs"
started=$(date +%s)

step "ruff" bash -c 'ruff check src tests benchmarks examples gui/scripts scripts && ruff format --check src tests scripts'
step "mypy" uvx --python 3.13 --with-editable '.[gui]' mypy==2.4.0 src/fluorostats
step "pytest (100% coverage)" python3.13 -m pytest -q -p no:cacheprovider --cov=fluorostats --cov-fail-under=100
if [[ -f "$papers/benchmarks/check_fig6.py" ]]; then
  step "fig6 guard" bash -c "cd '$papers/..' && python3.13 methods_paper/benchmarks/check_fig6.py | tee /dev/stderr | grep -q 'ALL CHECKS PASSED'"
else
  skip "fig6 guard" "no methods_paper/benchmarks/check_fig6.py (set FLUOROSTATS_METHODS_PAPER)"
fi
[[ -d gui/node_modules ]] || step "npm ci" bash -c 'cd gui && npm ci --no-audit --no-fund'
step "tsc" bash -c 'cd gui && npx tsc -b'
step "eslint" bash -c 'cd gui && npx eslint src e2e'
step "vitest" bash -c 'cd gui && npx vitest run --maxWorkers=2 --minWorkers=1'
step "build" bash -c 'cd gui && npm run build'
step "playwright (all)" bash -c "cd gui && FLUOROSTATS_E2E_BASE='$e2e_base' FLUOROSTATS_E2E_PORT='$port' FLUOROSTATS_PYTHON=python3.13 CI=1 npx playwright test --workers=2"
step "real-data smoke (dev)" python3.13 scripts/release_smoke.py --label dev --summary "$logs/smoke-dev.json"
step "real-data smoke (engine)" scripts/release_engine_smoke.sh --summary "$logs/smoke-engine.json"

total=$(( $(date +%s) - started ))
echo
echo "================ release check: $head, $((total / 60)) min $((total % 60)) s ================"
failed=0
for i in "${!names[@]}"; do
  printf '  %-28s %-32s %6s s\n' "${names[$i]}" "${results[$i]}" "${times[$i]}"
  [[ "${results[$i]}" == PASS ]] || failed=1
done
if [[ $failed -eq 0 ]]; then echo "  RESULT: PASS"; else echo "  RESULT: FAIL (logs in $logs)"; fi
exit $failed
