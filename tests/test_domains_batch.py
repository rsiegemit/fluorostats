"""Tests for fluorostats.domains_batch, domains_figures and the `domains` CLI command."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import domains_batch, report
from fluorostats.cli import cli

Z_UM, XY_UM = 4.8, 2.5
SHAPE = (24, 128, 128)
PARAMS = {"background_sigma_um": 100.0}


def _write(path, vol):
    """A calibrated single-channel ImageJ stack (ZCYX)."""
    tifffile.imwrite(
        path,
        np.ascontiguousarray(vol[:, None]).astype(np.float32),
        imagej=True,
        resolution=(1 / XY_UM, 1 / XY_UM),
        metadata={"spacing": Z_UM, "unit": "um", "axes": "ZCYX"},
    )
    return str(path)


def _stack(seed, spheres=(), offset=100.0):
    rng = np.random.default_rng(seed)
    z, y, x = np.indices(SHAPE).astype(float)
    z, y, x = z * Z_UM, y * XY_UM, x * XY_UM
    vol = 1000.0 * np.exp(-z / 150.0) * (1.0 + 0.04 * rng.standard_normal(SHAPE))
    for c in spheres:
        vol[(z - c[0]) ** 2 + (y - c[1]) ** 2 + (x - c[2]) ** 2 <= 30.0**2] *= 2.5
    return vol + offset


SPHERES = [(50, 80, 80), (50, 230, 230), (60, 80, 230)]


@pytest.fixture(scope="module")
def data(tmp_path_factory):
    d = tmp_path_factory.mktemp("domains")
    blank = _write(d / "blank.tif", np.full(SHAPE, 100.0))
    return {
        "dir": d,
        "blank": blank,
        "ctrl": [_write(d / f"ctrl{i}.tif", _stack(i)) for i in range(2)],
        "dom": [_write(d / f"dom{i}.tif", _stack(10 + i, SPHERES)) for i in range(2)],
        "aux": _write(d / "aux.tif", _stack(20, SPHERES[:1])),
    }


def _manifest(data, tmp_path, **extra):
    m = {
        "params": PARAMS,
        "output_dir": str(tmp_path / "out"),
        "groups": [
            {
                "name": "Control",
                "background": data["blank"],
                "stacks": [{"label": f"C{i}", "path": p} for i, p in enumerate(data["ctrl"])],
            },
            {
                "name": "Blend",
                "background": [data["blank"], data["blank"]],
                "stacks": [{"label": f"B{i}", "path": p} for i, p in enumerate(data["dom"])]
                + [{"label": "B aux", "path": data["aux"], "role": "aux"}],
            },
        ],
        **extra,
    }
    path = tmp_path / "m.json"
    path.write_text(json.dumps(m))
    return path


def test_run_writes_every_table_and_separates_groups(data, tmp_path):
    out = domains_batch.run(_manifest(data, tmp_path))
    per = pd.read_csv(out / "domains_per_stack.csv")
    assert list(per["stack"]) == ["C0", "C1", "B0", "B1", "B aux"]
    ctrl, blend = per[per["group"] == "Control"], per[per["role"] == "primary"].iloc[2:]
    assert (ctrl["n_domains"] == 0).all() and (ctrl["volume_fraction"] < 0.001).all()
    assert (blend["n_domains"] == 3).all()
    assert np.allclose(blend["median_enrichment"], 2.5, rtol=0.05)
    dom = pd.read_csv(out / "domains_per_domain.csv")
    assert len(dom) == 3 * 2 + 1 and set(dom["role"]) == {"primary", "aux"}
    assert np.allclose(dom["eq_diameter_um"], 60.0, rtol=0.1)
    part = pd.read_csv(out / "domains_depth_partition.csv")
    assert {"depth_um", "mean_domain", "mean_matrix", "stack"} <= set(part.columns)
    summ = pd.read_csv(out / "domains_group_summary.csv")
    assert set(summ.loc[summ["group"] == "Blend", "n"]) == {2}  # aux excluded
    con = pd.read_csv(out / "contrasts.csv")
    # median_enrichment is skipped: no control stack has a domain to measure
    assert list(con["metric"]) == ["volume_fraction", "density_per_mm3"]
    figs = sorted(p.name for p in (out / "figures").iterdir())
    assert "B0_qc.png" in figs and "B_aux_3d.png" in figs and "C0_3d.png" in figs
    cfg = json.loads((out / "run_config.json").read_text())
    assert cfg["tool"] == "domains" and len(cfg["files_read"]["backgrounds"]) == 3
    assert cfg["contrast_rows"]["table"] == "domains_per_stack.csv"
    assert cfg["contrast_rows"]["where"] == ["role=primary"]
    assert isinstance(cfg["channel_names"], list) and len(cfg["channel_names"]) == 1
    assert cfg["figure_labels"]["B_aux"] == "B aux" and cfg["figure_labels"]["C0"] == "C0"
    assert {f"{s}_qc.png" for s in cfg["figure_labels"]} == {
        f for f in figs if f.endswith("_qc.png")
    }


def test_first_slice_mode_without_blank_or_figures(data, tmp_path):
    m = {
        "surface": "first_slice",
        "figures": False,
        "downsample_xy": 1,
        "params": {**PARAMS, "smooth_sigma_um": [5.0, 7.5, 7.5]},
        "output_dir": str(tmp_path / "out1"),
        "groups": [
            {"name": "A", "stacks": [{"label": "a", "path": data["dom"][0]}]},
            {"name": "only aux", "stacks": [{"label": "x", "path": data["aux"], "role": "aux"}]},
        ],
    }
    p = tmp_path / "m1.json"
    p.write_text(json.dumps(m))
    out = domains_batch.run(p)
    per = pd.read_csv(out / "domains_per_stack.csv")
    assert per["n_domains"].iloc[0] == 3
    assert not (out / "figures").exists()
    assert json.loads((out / "run_config.json").read_text())["figure_labels"] == {}
    assert set(pd.read_csv(out / "domains_group_summary.csv")["group"]) == {"A"}
    assert pd.read_csv(out / "contrasts.csv").empty  # one group with primaries: header only


def test_three_groups_contrast_every_pair(data, tmp_path):
    from fluorostats import depth_contrasts

    stacks = [data["ctrl"][0], data["ctrl"][1], data["dom"][0], data["dom"][1], data["aux"]]
    m = {
        "figures": False,
        "params": PARAMS,
        "output_dir": str(tmp_path / "out3"),
        "groups": [
            {"name": n, "stacks": [{"label": f"{n}{i}", "path": p} for i, p in enumerate(ps)]}
            for n, ps in (("A", stacks[:2]), ("B", stacks[2:4]), ("C", [stacks[4], stacks[0]]))
        ],
    }
    p = tmp_path / "m3.json"
    p.write_text(json.dumps(m))
    out = domains_batch.run(p)
    con = pd.read_csv(out / "contrasts.csv")
    per = pd.read_csv(out / "domains_per_stack.csv").to_dict("records")
    expected = depth_contrasts.metric_contrasts(
        per, ["A", "B", "C"], domains_batch.CONTRAST_METRICS, domains_batch.SECONDARY_METRICS
    )
    assert list(zip(con["metric"], con["group_a"], con["group_b"], con["family"])) == [
        (c["metric"], c["group_a"], c["group_b"], c["family"]) for c in expected
    ]
    assert ("volume_fraction", "A", "C") in set(zip(con["metric"], con["group_a"], con["group_b"]))
    # the domains' size in a family of its own: the main family's q are those without it
    main = con[con["family"] == "main"]
    alone = depth_contrasts.metric_contrasts(per, ["A", "B", "C"], domains_batch.CONTRAST_METRICS)
    assert main["q"].tolist() == pytest.approx([c["q"] for c in alone], nan_ok=True)
    assert main["correction"].str.endswith("metric x group-pair tests").all()
    side = con[con["family"] == "secondary"]
    assert set(side["metric"]) == set(domains_batch.SECONDARY_METRICS)
    assert not set(side["correction"]) & set(main["correction"])
    omni = pd.read_csv(out / domains_batch.OUTPUT_FILES["omnibus"])
    assert list(omni["metric"]) == [
        *domains_batch.CONTRAST_METRICS,
        *domains_batch.SECONDARY_METRICS,
    ]
    assert list(omni["family"]) == ["main"] * 3 + ["secondary"]
    assert omni["test"].notna().any()
    # a measure with values in only two groups is listed, not tested
    two_only = omni[omni["n_groups"] < 3]
    assert (two_only["reason"] == "values in fewer than 3 conditions").all()
    # two groups: the pairwise test is the whole comparison, no omnibus file
    two = tmp_path / "m2.json"
    two.write_text(
        json.dumps({**m, "output_dir": str(tmp_path / "out2"), "groups": m["groups"][:2]})
    )
    assert not (domains_batch.run(two) / domains_batch.OUTPUT_FILES["omnibus"]).exists()


@pytest.mark.parametrize(
    "extra, msg",
    [
        ({"surface": "auto"}, "surface must be one of"),
        ({"channel": -1}, "channel must be"),
        ({"downsample_xy": 0}, "downsample_xy must be"),
        ({"large_diameter_um": 0}, "large_diameter_um must be"),
        ({"figures": "yes"}, "figures must be"),
        ({"params": []}, "params must be an object"),
        ({"params": {"enrich": -1}}, "params.enrich must be"),
        ({"params": {"smooth_sigma_um": [1, 2]}}, "smooth_sigma_um must be"),
        ({"params": {"nope": 1}}, "nope"),
        ({"bogus": 1}, "bogus"),
    ],
)
def test_manifest_validation_lists_problems(data, tmp_path, extra, msg):
    with pytest.raises(ValueError, match=msg):
        domains_batch.load_manifest(_manifest(data, tmp_path, **extra))


def test_a_stack_that_cannot_be_read_is_skipped_and_named_not_the_run(data, tmp_path):
    # cycle orch #5: one bad stack aborted the run; depth and Live/Dead skip it and name it
    bad = tmp_path / "bad.tif"
    bad.write_bytes(b"not a tiff")
    path = _manifest(data, tmp_path)
    m = json.loads(path.read_text())
    m["groups"][0]["stacks"].append({"label": "C bad", "path": str(bad)})
    path.write_text(json.dumps(m))
    with pytest.raises(ValueError, match=r"^1 of 6 file\(s\) could not be measured"):
        domains_batch.run(path)
    out = tmp_path / "out"
    assert list(pd.read_csv(out / "domains_per_stack.csv")["stack"]) == [
        "C0", "C1", "B0", "B1", "B aux"
    ]  # fmt: skip
    failed = pd.read_csv(out / "failures.csv")
    assert list(failed.columns) == report.FAILURE_COLUMNS
    assert list(failed[["file", "condition", "stack"]].iloc[0]) == ["bad.tif", "Control", "C bad"]
    cfg = json.loads((out / "run_config.json").read_text())
    assert [f["stack"] for f in cfg["failures"]] == ["C bad"]
    assert "C_bad" not in cfg["figure_labels"]


def test_a_run_whose_every_stack_fails_raises_the_first_error(tmp_path):
    bad = tmp_path / "bad.tif"
    bad.write_bytes(b"not a tiff")
    p = tmp_path / "m.json"
    groups = [{"name": "A", "stacks": [{"label": "a", "path": str(bad)}]}]
    p.write_text(json.dumps({"output_dir": str(tmp_path / "out"), "groups": groups}))
    with pytest.raises(ValueError, match="bad.tif"):
        domains_batch.run(p)
    assert not (tmp_path / "out" / "failures.csv").exists()


def test_a_group_colour_matplotlib_cannot_draw_is_refused(data, tmp_path):
    # cycle orch #2/#9: domains took any colour; the check is the one depth and Live/Dead use
    path = _manifest(data, tmp_path)
    m = json.loads(path.read_text())
    m["groups"][0]["color"] = "blurple"
    path.write_text(json.dumps(m))
    with pytest.raises(ValueError, match="color 'blurple' is not a matplotlib colour"):
        domains_batch.load_manifest(path)


def test_channel_out_of_range_names_the_file(data, tmp_path):
    with pytest.raises(ValueError, match="ctrl0.tif: channel 3"):
        domains_batch.analyse_stack(data["ctrl"][0], 0.0, {
            "channel": 3, "surface": "detect", "downsample_xy": 2,
            "params": {}, "large_diameter_um": 50.0,
        })  # fmt: skip
    with pytest.raises(ValueError, match="blank blank.tif: channel 2"):
        domains_batch.blank_level(data["blank"], 2)


def test_cli_domains_runs_and_reports_manifest_errors(data, tmp_path):
    runner = CliRunner()
    good = runner.invoke(cli, ["domains", str(_manifest(data, tmp_path, figures=False))])
    assert good.exit_code == 0, good.output
    # where the outputs went is said once, by the driver (r13 walk-2 L30)
    assert good.output.count("Outputs") == 1 and "Done." in good.output
    bad = runner.invoke(cli, ["domains", str(_manifest(data, tmp_path, surface="x"))])
    assert bad.exit_code == 1 and "surface must be one of" in bad.output


def test_safe_name():
    assert report.safe_name("Agar 1.5% #2 (field)") == "Agar_1.5_2_field"
    assert report.safe_name("%%%") == "stack"


@pytest.mark.parametrize(
    ("size_um", "source", "pooled"),
    [
        ((5.0, 2.5, 2.5), "z:file,y:file,x:file", 2),  # the pooling the default 2 was set for
        ((5.0, 5.0, 5.0), "z:file,y:file,x:file", 1),  # a low-mag scan: not pooled further
        ((5.0, 0.3, 0.3), "z:file,y:file,x:file", 8),  # capped
        ((5.0, 1.0, 1.0), "z:default,y:file,x:file", 1),  # no z-step: no ratio to follow
    ],
)
def test_auto_downsample_follows_each_stacks_own_z_step_to_pixel_ratio(size_um, source, pooled):
    """gen-engine S11: 2 was one microscope's z-step / pixel ratio."""
    meta = {"voxel_size_um": size_um, "voxel_size_source": source}
    assert domains_batch.auto_downsample(meta) == pooled


def test_auto_downsample_is_accepted_and_recorded_per_stack(data, tmp_path):
    out = domains_batch.run(_manifest(data, tmp_path, downsample_xy="auto"))
    per = pd.read_csv(out / domains_batch.OUTPUT_FILES["per_sample"])
    assert (per["downsample_xy"] >= 1).all()


def test_analyse_volume_matches_analyse_stack_and_leaves_the_volume(data):
    from fluorostats.io import load_volume

    cfg = {
        "channel": 0, "surface": "detect", "downsample_xy": 2,
        "params": PARAMS, "large_diameter_um": 50.0,
    }  # fmt: skip
    vol, meta = load_volume(data["dom"][0])
    before = vol.copy()
    a = domains_batch.analyse_stack(data["dom"][0], 100.0, cfg)
    b = domains_batch.analyse_volume(vol, meta, 100.0, cfg, "dom0.tif")
    np.testing.assert_array_equal(vol, before)
    np.testing.assert_array_equal(a["seg"].labels, b["seg"].labels)
    np.testing.assert_array_equal(a["volume"], b["volume"])
    assert json.dumps(a["row"], default=str) == json.dumps(b["row"], default=str)
    assert a["table"].keys() == b["table"].keys()
    for k in a["table"]:
        np.testing.assert_array_equal(a["table"][k], b["table"][k])


def test_a_worker_draws_its_figures_and_sends_back_only_their_paths(data, tmp_path):
    cfg = {
        "channel": 0, "surface": "detect", "downsample_xy": 2,
        "params": PARAMS, "large_diameter_um": 50.0,
    }  # fmt: skip
    drawn = domains_batch._analyse_for_run(
        data["dom"][0], 100.0, cfg, tmp_path / "figs", "B_0", "B 0"
    )
    assert [p.name for p in drawn["figures"]] == ["B_0_qc.png", "B_0_3d.png"]
    assert all(p.is_file() for p in drawn["figures"])
    plain = domains_batch._analyse_for_run(data["dom"][0], 100.0, cfg, None, "B_0", "B 0")
    assert "figures" not in plain
    for res in (drawn, plain):
        assert {"seg", "volume"}.isdisjoint(res)  # the arrays stay in the worker
        assert res["row"]["n_domains"] == 3


@pytest.mark.parametrize(
    ("usable", "n", "why"),
    [(0, 0, "no usable volume"), (10, 0, "no bright region"), (10, 3, "")],
)
def test_a_stack_says_once_why_its_region_measures_are_empty(usable, n, why):
    said = domains_batch._not_measured_why(usable, n)
    assert said.startswith(why) and bool(said) == bool(why)


def test_figures_of_groups_that_share_a_stack_label_never_overwrite(data, tmp_path):
    # cycle orch #1: group A's "1" and group B's "1" wrote one figure pair between them
    m = {
        "params": PARAMS,
        "output_dir": str(tmp_path / "out"),
        "groups": [
            {"name": "A", "stacks": [{"label": "1", "path": data["ctrl"][0]}]},
            {"name": "B", "stacks": [{"label": "1", "path": data["dom"][0]}]},
        ],
    }
    p = tmp_path / "m.json"
    p.write_text(json.dumps(m))
    out = domains_batch.run(p, workers=2)
    figs = sorted(f.name for f in (out / "figures").iterdir())
    assert figs == ["A_1_3d.png", "A_1_qc.png", "B_1_3d.png", "B_1_qc.png"]
    labels = json.loads((out / "run_config.json").read_text())["figure_labels"]
    assert labels == {"A_1": "1", "B_1": "1"}


def test_the_signal_channel_is_found_by_name_never_channel_0_silently(data):
    # gen-engine M1: a DAPI + tracer stack segmented DAPI, with no note
    import warnings

    from fluorostats.io import load_volume

    vol, meta = load_volume(data["dom"][0])
    two = np.concatenate([np.full_like(vol, 100.0), vol])
    cfg = {
        "channel": None, "surface": "detect", "downsample_xy": 2,
        "params": PARAMS, "large_diameter_um": 50.0,
    }  # fmt: skip
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)  # a note, as the run says a guess
        r = domains_batch.analyse_volume(
            two, {**meta, "channel_names": ["DAPI", "FITC"]}, 100.0, cfg, "two.tif"
        )
    # a one-channel blank: its only channel
    assert domains_batch.blank_level(data["blank"], None) == pytest.approx(100.0)
    assert r["row"]["channel_used"] == "1 (FITC)"
    assert r["row"]["n_domains"] > 0
    assert domains_batch.DEFAULTS["channel"] is None


@pytest.mark.filterwarnings("ignore::RuntimeWarning")
def test_stacks_that_mix_units_are_not_compared_in_um(data, tmp_path):
    plain = []
    for name, vol in (("c", _stack(0)), ("d", _stack(10, SPHERES))):
        path = tmp_path / f"{name}_plain.tif"  # saved with no pixel size
        tifffile.imwrite(
            path, np.ascontiguousarray(vol[:, None]).astype(np.float32), imagej=True,
            metadata={"axes": "ZCYX"},
        )  # fmt: skip
        plain.append(str(path))
    mixed = {**data, "ctrl": [plain[0], data["ctrl"][1]], "dom": [plain[1], data["dom"][1]]}
    with pytest.warns(RuntimeWarning) as seen:
        out = domains_batch.run(_manifest(mixed, tmp_path))
    assert "density_per_mm3" in pd.read_csv(out / "domains_per_stack.csv").columns  # kept per stack
    assert set(pd.read_csv(out / "contrasts.csv")["metric"]) == {"volume_fraction"}
    summ = pd.read_csv(out / "domains_group_summary.csv")
    assert "volume_fraction" in set(summ["metric"]) and "density_per_mm3" not in set(summ["metric"])
    (mix,) = [w.message for w in seen if getattr(w.message, "code", "") == "mixed_units"]
    assert "density_per_mm3" in mix.fields["left_out"] and "--pixel-size-um" in str(mix)


CFG_2D = {
    "channel": None,
    "surface": "first_slice",
    "downsample_xy": 2,
    "params": {},
    "large_diameter_um": 50.0,
}


def _plane_file(path):
    tifffile.imwrite(
        path, np.full((1, 1, 16, 16), 50.0, np.float32), imagej=True, metadata={"axes": "ZCYX"}
    )
    return path


def test_a_single_plane_is_refused_as_depth_refuses_it_naming_the_fix(tmp_path):
    # Regression (r19 newlab NL7): a plane file, or a container's 2D overview, was measured as a
    # stack of one slice and entered the group's n and density
    plane = _plane_file(tmp_path / "Stack_Z001_C1.tif")
    with pytest.raises(
        ValueError,
        match=r"^Stack_Z001_C1.tif: a single 2D plane, not a z-stack.*one plane of a stack.*folder",
    ):
        domains_batch.analyse_stack(plane, 0.0, CFG_2D)
    with pytest.raises(
        ValueError, match=r"^run1 \[overview\]: a single 2D plane, not a z-stack.*two or more"
    ) as e:
        domains_batch.analyse_volume(np.zeros((1, 1, 16, 16)), {}, 0.0, CFG_2D, "run1 [overview]")
    assert "one plane of a stack" not in str(e.value)


def test_a_run_leaves_a_single_plane_out_of_the_group(data, tmp_path):
    plane = _plane_file(tmp_path / "plane.tif")
    path = _manifest(data, tmp_path)
    m = json.loads(path.read_text())
    m["groups"][0]["stacks"].append({"label": "C plane", "path": str(plane)})
    path.write_text(json.dumps(m))
    with pytest.raises(ValueError, match=r"^1 of 6 file\(s\) could not be measured"):
        domains_batch.run(path)
    out = tmp_path / "out"
    assert "C plane" not in set(pd.read_csv(out / "domains_per_stack.csv")["stack"])
    failed = pd.read_csv(out / "failures.csv")
    assert "a single 2D plane, not a z-stack" in failed["error"].iloc[0]


MASK_CENTRES = [(50, 80, 80), (50, 230, 230), (50, 80, 230), (50, 230, 80), (50, 150, 150)]


def _spheres_mask(ids) -> np.ndarray:
    """The spheres of ``_stack`` as a mask: sphere i holds ``ids[i]``, the rest 0."""
    z, y, x = (a * s for a, s in zip(np.indices(SHAPE), (Z_UM, XY_UM, XY_UM)))
    out = np.zeros(SHAPE, np.uint8)
    for c, value in zip(MASK_CENTRES, ids):
        out[(z - c[0]) ** 2 + (y - c[1]) ** 2 + (x - c[2]) ** 2 <= 30.0**2] = value
    return out


@pytest.mark.parametrize(
    ("ids", "labels"),
    [([1] * 5, False), ([255] * 5, False), ([1, 2, 3, 4, 5], True)],
    ids=["zero_one", "zero_255", "label_stack_declared"],
)
def test_a_stack_that_is_a_mask_is_refused_with_the_fix_by_the_run_and_the_preview(
    tmp_path, ids, labels
):
    # Regression (r27 N27): a mask was segmented as a picture of the material (wrong volume
    # fractions, no note)
    from fluorostats.io import load_volume

    path = _write(tmp_path / "mask.tif", _spheres_mask(ids))
    cfg = {
        "channel": None, "surface": "detect", "downsample_xy": 2,
        "params": PARAMS, "large_diameter_um": 50.0, "channel_is_labels": labels,
    }  # fmt: skip
    why = "mask.tif: this stack is a mask or a label image, not a picture of the material: measure"
    with pytest.raises(ValueError, match=why) as run:
        domains_batch.analyse_stack(path, 0.0, cfg)
    assert "or give the original image" in str(run.value)
    vol, meta = load_volume(path)  # the preview's call
    with pytest.raises(ValueError, match=why):
        domains_batch.analyse_volume(vol, meta, 0.0, cfg, "mask.tif")
