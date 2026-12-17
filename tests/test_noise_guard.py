"""The noise guard (`segment.noise_guarded`, --noise-guard) and the near-size-limit note: a
threshold in the noise of a mostly empty field is raised until the pieces could be objects;
a dense field is left as it was."""

import numpy as np
from scipy import ndimage as ndi

from fluorostats import cli_units
from fluorostats import cli_measure, notes, segment

SPACING = (2.0, 0.4, 0.4)
SEG = {
    "threshold": "consensus",
    "threshold_scale": 1.0,
    "sigma": 0.0,
    "bg_radius": 0,
    "bg_radius_um": 8.0,
    "opening": "none",
    "min_size": 64,
    "min_size_um3": 50.0,
}


def _field(n: int, seed: int = 0, shape=(24, 160, 160)) -> np.ndarray:
    """``n`` blurred nuclei (5 µm radius) on a noisy, uneven floor."""
    rng = np.random.default_rng(seed)
    grid = np.indices(shape).astype(np.float32) * np.array(SPACING, np.float32).reshape(3, 1, 1, 1)
    ext = np.array(shape) * np.array(SPACING)
    balls = np.zeros(shape, bool)
    for _ in range(n):
        c = rng.uniform(5.0, ext - 5.0)
        balls |= sum((g - ci) ** 2 for g, ci in zip(grid, c)) < 25.0
    img = ndi.gaussian_filter(balls.astype(np.float32) * 60, [0.6 / s for s in SPACING])
    return img + 100 + 10 * grid[2] / ext[2] + rng.normal(0, 6, shape).astype(np.float32)


def _count(img, guard):
    with notes.collecting() as said:
        vol, mask, whole = cli_measure.segment_whole(
            img, voxel_size_um=SPACING, noise_guard=guard, **SEG
        )
        size = cli_units.min_size_voxels(64, 50.0, SPACING)
        _, n = cli_measure.object_labels(
            mask, {"voxel_size_um": SPACING}, 1.0, size, image=vol, threshold_mask=whole
        )
    return n, [w.message for w in said]


def test_a_sparse_field_does_not_explode_into_specks():
    """Three nuclei in a large noisy field: the consensus threshold lands in the noise and
    cuts it into blobs of noise; the guard raises it, says so, and the three nuclei remain."""
    img = _field(3)
    unguarded, said = _count(img, False)
    guarded, guard_said = _count(img, True)
    assert unguarded != 3 and not any(getattr(m, "code", "") == "noise_guard" for m in said)
    assert guarded == 3
    (note,) = [m for m in guard_said if getattr(m, "code", "") == "noise_guard"]
    assert note.fields["pieces"] > 1 and note.fields["floor"] > note.fields["threshold"]
    assert "the lowest such level at which they could all be objects" in str(note)


def test_a_dense_field_is_unchanged():
    img = _field(300, seed=1)
    with notes.collecting():
        plain = cli_measure.segment_whole(img, voxel_size_um=SPACING, **SEG)
        guarded = cli_measure.segment_whole(img, voxel_size_um=SPACING, noise_guard=True, **SEG)
    assert all(a.tobytes() == b.tobytes() for a, b in zip(plain, guarded))


def test_a_threshold_within_one_noise_level_needs_twice_the_pieces():
    """White noise cut at 0.7 sigma (within one noise level, not within half): left alone at
    1.5 times the pieces that objects of the size limit could hold, raised at 3 times."""
    img = np.random.default_rng(1).normal(0, 1, (16, 64, 64))
    mask = img > 0.7

    def per_room(m, rooms):  # the size limit at which m's pieces fill the field ``rooms`` times
        return max(1, round(rooms * m.size / ndi.label(m)[1]))

    assert segment.noise_guarded(img, mask, per_room(mask, 1.5))[1] is None
    guarded, found = segment.noise_guarded(img, mask, per_room(mask, 3.0))
    assert found is not None and found["pieces"] > 2 and guarded.sum() < mask.sum()
    within_half = img > 0.3
    assert segment.noise_guarded(img, within_half, per_room(within_half, 1.5))[1] is not None


def test_the_guard_needs_a_size_limit_and_signal():
    img = np.random.default_rng(0).normal(0, 1, (8, 32, 32))
    mask = img > 0
    assert segment.noise_guarded(img, mask, 0)[1] is None
    assert segment.noise_guarded(img, np.zeros_like(mask), 10)[1] is None
    flat = np.zeros((8, 32, 32))
    assert segment.noise_guarded(flat, flat == 0, 10)[1] is None  # no noise to measure


def test_pixel_noise_ignores_smooth_signal():
    """White noise of sigma 2 on a steep smooth ramp: the ramp inflates the spread of the
    values, not the noise from neighbours' differences."""
    rng = np.random.default_rng(0)
    ramp = np.linspace(0, 500, 400)[None, None, :] * np.ones((4, 50, 1))
    median, sigma = segment.pixel_noise(ramp + rng.normal(0, 2, ramp.shape))
    assert abs(sigma - 2) < 0.15 and 240 < median < 260
    assert segment.pieces_per_room(np.ones((2, 4, 4), bool), 8) == 8 / 32


def test_most_objects_near_the_size_limit_are_noted():
    labels = np.zeros((40, 40), int)
    for i in range(6):  # five specks of 4 px and one object of 25
        labels[i * 6 : i * 6 + 2, :2] = i + 1
    labels[30:35, 30:35] = 7
    labels[labels == 6] = 0
    labels[labels == 7] = 6
    mask = labels > 0
    with notes.collecting() as said:
        cli_measure.object_labels(mask, {"voxel_size_um": (1.0, 1.0)}, 0.0, 3)
    (note,) = [w.message for w in said]
    assert note.code == "near_size_limit" and note.fields["n_objects"] == 6
    with notes.collecting() as quiet:
        cli_measure.object_labels(mask, {"voxel_size_um": (1.0, 1.0)}, 0.0, 1)
        cli_measure.object_labels(mask, {"voxel_size_um": (1.0, 1.0)}, 0.0, 0)
    assert not quiet
