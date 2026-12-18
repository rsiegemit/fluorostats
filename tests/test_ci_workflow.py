"""The CI workflow tests every commit on main and on a release branch: a newer push there never
cancels the run of the one before (pull requests still drop their superseded runs)."""

import re
from pathlib import Path

CI = (Path(__file__).parents[1] / ".github" / "workflows" / "ci.yml").read_text("utf-8")


def test_runs_on_main_and_release_branches_are_never_cancelled():
    block = CI.split("concurrency:", 1)[1].split("\n\n", 1)[0]
    (cancel,) = re.findall(r"cancel-in-progress:\s*(.+)", block)
    assert cancel.strip() == (
        "${{ github.ref != 'refs/heads/main' && !startsWith(github.ref, 'refs/heads/release/') }}"
    )
