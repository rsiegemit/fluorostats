"""NumPy 2.5 deprecates setting an array's ``.shape`` in place, which scikit-image
still does (``map_array``, under skan's branch graph; ``reconstruction``). The result
is unchanged; the warning is about scikit-image, not the analysis, so it is kept from
the people running one (and from a run that treats warnings as errors)."""

from __future__ import annotations

import contextlib
import warnings
from collections.abc import Iterator

SHAPE_DEPRECATION = "Setting the shape on a NumPy array"


@contextlib.contextmanager
def quiet_shape_setting() -> Iterator[None]:
    """Ignore NumPy's deprecation of setting ``.shape`` within the block, nothing else."""
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message=SHAPE_DEPRECATION, category=DeprecationWarning)
        yield
