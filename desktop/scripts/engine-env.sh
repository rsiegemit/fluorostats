# The environment the engine is frozen in, shared by build-sidecar.sh (which freezes it)
# and test-engine-deps.sh (which runs the test suite against it): this checkout
# (editable: a cached wheel could hold an older interface build) with every optional
# file reader, each library and the freezer at the version desktop/engine-requirements.txt
# pins (lock-engine.sh writes it), so a build is the same on any day. Sourced, so `repo`
# must be set.
lock="$repo/desktop/engine-requirements.txt"
[[ -f "$lock" ]] || {
  echo "the engine's lock file is missing: run desktop/scripts/lock-engine.sh" >&2
  exit 1
}
build_env=(--python 3.13 --with-editable "$repo[gui,all]" --with-requirements "$lock")
