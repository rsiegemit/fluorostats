# The environment the engine is frozen in, shared by build-sidecar.sh (which freezes it)
# and test-engine-deps.sh (which runs the test suite against it): this checkout
# (editable: a cached wheel could hold an older interface build) with every optional
# file reader, each library and the freezer at the version desktop/engine-requirements.txt
# pins (lock-engine.sh writes it), so a build is the same on any day, with the suite's own
# tools (pytest, httpx) pinned there too. Sourced, so `repo` must be set.
source "$repo/desktop/shell.env"
lock="$repo/desktop/engine-requirements.txt"
[[ -f "$lock" ]] || {
  echo "the engine's lock file is missing: run desktop/scripts/lock-engine.sh" >&2
  exit 1
}
# ${repo} is braced because zsh reads "$repo[gui,all]" as a subscript of $repo and
# expands it to nothing, which drops the checkout from the environment without an error
# (the environment then holds every pin and no fluorostats).
build_env=(--python "$ENGINE_PYTHON" --with-editable "${repo}[gui,all]" --with-requirements "$lock")

# Stop unless the environment given (build_env, with whatever the caller adds) imports
# this checkout's fluorostats: a build must freeze, and the suite must test, the code in
# front of the person running it, not a cached copy of another one or none.
check_engine_env() {
  uvx "$@" --from pyinstaller python -c '
import os, sys
import fluorostats
src = os.path.realpath(os.path.join(sys.argv[1], "src"))
at = os.path.realpath(fluorostats.__file__)
if not at.startswith(src + os.sep):
    sys.exit(f"the engine environment imports fluorostats from {at}, not from {src}")
' "$repo" || {
    echo "the engine environment does not hold this checkout's fluorostats" >&2
    exit 1
  }
}
