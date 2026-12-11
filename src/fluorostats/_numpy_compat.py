"""NumPy 2.5 deprecates setting an array's ``.shape`` in place, which scikit-image
still does (``map_array``, under skan's branch graph; ``reconstruction``). The result
is unchanged; the warning is about scikit-image, not the analysis, so it is kept from
the people running one (and from a run that treats warnings as errors).

pandas 3.1 likewise deprecates ``DataFrame.rename(..., inplace=True)``, which skan's
``summarize`` calls on every skeleton; that warning is skan's too and is kept back the
same way."""

from __future__ import annotations

import contextlib
import warnings
from collections.abc import Iterator

SHAPE_DEPRECATION = "Setting the shape on a NumPy array"
RENAME_INPLACE_DEPRECATION = "The inplace keyword in DataFrame.rename"


@contextlib.contextmanager
def quiet_shape_setting() -> Iterator[None]:
    """Ignore NumPy's deprecation of setting ``.shape`` and pandas' of an in-place
    rename within the block, nothing else."""
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message=SHAPE_DEPRECATION, category=DeprecationWarning)
        warnings.filterwarnings(
            "ignore", message=RENAME_INPLACE_DEPRECATION, category=DeprecationWarning
        )
        yield
