# The environment the engine is frozen in, shared by build-sidecar.sh (which freezes it)
# and test-engine-deps.sh (which runs the test suite against it): this checkout
# (editable: a cached wheel could hold an older interface build) with every optional
# file reader, its dependencies resolved by uv at their latest releases on the day of
# the build. Sourced, so `repo` must be set.
build_env=(--python 3.13 --with-editable "$repo[gui,all]")
