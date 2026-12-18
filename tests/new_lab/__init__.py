"""New-lab invariants: a generator of unusual datasets, a sampled grid of them, and the
invariants every run of every analysis must keep on any of them (see ``generate``, ``grid``,
``invariants`` and ``gui_invariants``).

This package marks the cases that break an invariant today
``xfail(strict=True)``, each naming its defect (``defects``). They are known defects,
not tests that wait: strict, so a case flips to a failure the moment its defect
is fixed, and the mark goes with the fix.
"""
