"""New-lab invariants: a generator of unusual datasets, a sampled grid of them, and the
invariants every run of every analysis must keep on any of them (see ``generate``, ``grid``,
``invariants`` and ``gui_invariants``).

TST-4 exception: this package marks the cases that break an invariant today
``xfail(strict=True)``, each naming its defect (``defects``). They are tracked defects for the
next fix pass, not tests that wait: strict, so a case flips to a failure the moment its defect
is fixed, and the mark goes with the fix.
"""
