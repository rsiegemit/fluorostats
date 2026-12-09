"""Method validation commands, registered on the command group in `cli`:
``fluorostats agreement`` (do two methods measure the same thing? `table_agreement`)
and ``fluorostats validate`` (how well does a segmentation match a ground truth?
`validate`).

Each writes tidy CSV tables, prints one ``  [tag] ...`` line per result row
(`report.print_stack_line`) and records its options and the files it read in
``run_config.json``, last.
"""

from __future__ import annotations

import warnings
from pathlib import Path

import click
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from skimage.measure import label as connected_objects

from . import cli_options, pubfig, report, table_agreement, table_join, table_stats, validate
from . import io as iq_io
from .cli_figures import figure_paths, finish_run, use_style, write_figure
from .cli_stats import output_option, table_argument, where_option

AGREEMENT_TABLES = ("agreement.csv", "agreement_points.csv")
AGREEMENT_FIGURE = "bland_altman"
VALIDATE_TABLES = ("validation.csv", "validation_ap.csv")


def _claim(output_dir: Path, tool: str, owned: list[Path], inputs: list[Path], overwrite: bool):
    """`report.claim_output_dir`, after refusing an input that is a file the command
    writes; ValueError otherwise."""
    if {p.resolve() for p in inputs} & {p.resolve() for p in owned}:
        raise ValueError(
            f"an input is a file this command writes in --output {output_dir}; "
            "choose another output folder"
        )
    return report.claim_output_dir(output_dir, tool, owned, overwrite)


@click.command("agreement")
@table_argument
@output_option
@click.option("--a", "method_a", required=True, help="Column of the first method's values")
@click.option(
    "--b",
    "method_b",
    required=True,
    help="Column of the second method's values (the reference); differences are a - b",
)
@click.option(
    "--by",
    default=None,
    help="Column to report agreement within each value of as well (e.g. condition); "
    "default: every row together only",
)
@where_option
@cli_options.overwrite_option
def agreement_cmd(table, output_dir, method_a, method_b, by, where, overwrite):
    """Agreement between two methods measuring the same samples: one row per sample,
    a numeric column per method (e.g. a count by fluorostats and by hand).

    Writes agreement.csv (Bland-Altman bias and 95% limits of agreement, Lin's
    concordance correlation coefficient and ICC(A,1), each with its 95% confidence
    interval, plus Pearson and Spearman correlations and n; one row for every row
    together and, with --by, one per value), agreement_points.csv (each sample's
    mean and difference), the Bland-Altman plot (PNG, PDF, SVG) and run_config.json.
    """
    owned = [output_dir / n for n in AGREEMENT_TABLES]
    owned += [*figure_paths(output_dir, AGREEMENT_FIGURE), output_dir / "run_config.json"]
    try:
        df = table_stats.load_table(table, where)
        table_stats.resolve_metrics(df, [method_a, method_b], [])  # both numeric columns
        if by is not None:
            table_stats.resolve_group(df, by)
        previous = _claim(output_dir, "agreement", owned, [table], overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "agreement")
    summary, points = table_agreement.agreement_tables(df, method_a, method_b, by)
    summary.to_csv(output_dir / AGREEMENT_TABLES[0], index=False)
    points.to_csv(output_dir / AGREEMENT_TABLES[1], index=False)
    for row in summary.to_dict("records"):
        report.print_stack_line(row["subset"], table_agreement.summary_line(row))
    use_style("house", 1.0)
    fig, ax = plt.subplots(figsize=(5, 4))
    pubfig.bland_altman(ax, df[method_a], df[method_b])
    ax.set_xlabel(f"mean of {method_a} and {method_b}")
    ax.set_ylabel(f"{method_a} - {method_b}")
    write_figure(fig, output_dir, AGREEMENT_FIGURE)
    plt.close(fig)
    params = {"table": table, "a": method_a, "b": method_b, "by": by, "ci": table_agreement.CI}
    files_read = {"table": str(table.resolve()), "output_dir": str(output_dir.resolve())}
    nested = {"where": list(where), "rows_used": len(df), "files_read": files_read}
    finish_run(output_dir, "agreement", params, nested, previous)


JOINED_TABLE = "joined.csv"


@click.command("join")
@table_argument
@click.argument("other", type=click.Path(exists=True, dir_okay=False, path_type=Path))
@output_option
@click.option(
    "--on",
    "keys",
    multiple=True,
    required=True,
    metavar="COLUMN",
    help="Column both tables have that names the sample, repeatable (e.g. --on group "
    "--on stack when stack names repeat across conditions); matched as text",
)
@cli_options.overwrite_option
def join_cmd(table, other, output_dir, keys, overwrite):
    """Add the columns of OTHER to TABLE, row by matching row: e.g. manual counts onto
    a run's per-sample table, so that `fluorostats agreement` can compare the two.

    Writes joined.csv (the rows of TABLE that match a row of OTHER, OTHER's columns
    added; one OTHER also has is suffixed with OTHER's file name) and run_config.json.
    A row of TABLE with no match is left out and counted.
    """
    owned = [output_dir / JOINED_TABLE, output_dir / "run_config.json"]
    try:
        joined = table_join.join_tables(
            pd.read_csv(table), pd.read_csv(other), list(keys), other.stem
        )
        previous = _claim(output_dir, "join", owned, [table, other], overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "join")
    joined.table.to_csv(output_dir / JOINED_TABLE, index=False)
    click.echo(f"Matched {len(joined.table)} rows; {joined.unmatched} without a match left out")
    for old, new in joined.renamed.items():
        click.echo(f"{other.name}'s column {old} is {new}")
    params = {"table": table, "other": other, "on": list(keys)}
    files_read = {
        "table": str(table.resolve()),
        "other": str(other.resolve()),
        "output_dir": str(output_dir.resolve()),
    }
    nested = {
        "rows_matched": len(joined.table),
        "rows_unmatched": joined.unmatched,
        "renamed": joined.renamed,
        "files_read": files_read,
    }
    finish_run(output_dir, "join", params, nested, previous)


def load_labels(path: Path) -> np.ndarray:
    """The one-channel label image or stack at ``path``, as integers. A mask (one
    value besides 0) has its connected objects labelled, and says so. ValueError
    for an unreadable file, several channels or non-integer values."""
    try:
        with warnings.catch_warnings():
            # objects are matched by voxel overlap: a missing calibration changes nothing
            warnings.filterwarnings("ignore", "no .* calibration found", RuntimeWarning)
            arr, _ = iq_io.load_auto(path)
    except iq_io.READ_ERRORS as e:
        raise ValueError(f"cannot read {path}: {e}") from e
    if arr.shape[0] != 1:
        raise ValueError(
            f"{path.name} has {arr.shape[0]} channels; labels are one channel "
            "(if those are slices, save the file with its axes named, e.g. ZYX)"
        )
    labels = arr[0]
    if not np.array_equal(labels, np.round(labels)) or labels.min() < 0:
        raise ValueError(f"{path.name} is not a label image: its values are not whole numbers ≥ 0")
    labels = labels.astype(np.int64)
    if np.unique(labels[labels > 0]).size == 1:
        click.echo(f"{path.name} is a mask: each connected object is labelled as one object")
        return connected_objects(labels > 0)
    return labels


@click.command("validate")
@click.argument("pred", type=click.Path(exists=True, path_type=Path))
@click.argument("truth", type=click.Path(exists=True, path_type=Path))
@output_option
@click.option(
    "--iou",
    type=click.FloatRange(0, 1, min_open=True),
    default=0.5,
    show_default=True,
    help="Overlap (intersection over union) at which a predicted object matches a true "
    "one, for F1, precision and recall (changes results)",
)
@cli_options.overwrite_option
def validate_cmd(pred, truth, output_dir, iou, overwrite):
    """Segmentation accuracy against a ground truth: PRED and TRUTH are label images
    or stacks of the same shape (0 = background, each object its own number; a
    binary mask has its connected objects numbered).

    Writes validation.csv (foreground Dice; instance F1, precision, recall and mean
    matched IoU at --iou; mean average precision over IoU 0.5-0.9; object counts),
    validation_ap.csv (average precision at each IoU) and run_config.json.
    """
    owned = [output_dir / n for n in (*VALIDATE_TABLES, "run_config.json")]
    try:
        p, t = load_labels(pred), load_labels(truth)
        if p.shape != t.shape:
            raise ValueError(f"{pred.name} is {p.shape} but {truth.name} is {t.shape}")
        previous = _claim(output_dir, "validate", owned, [pred, truth], overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "validate")
    f1 = validate.instance_f1(p, t, iou)
    ap = validate.average_precision(p, t)
    row = {"pred": pred.name, "truth": truth.name, "iou_threshold": iou}
    row |= {"dice": validate.dice(p, t), **f1, "mAP": ap["mAP"]}
    pd.DataFrame([row]).to_csv(output_dir / VALIDATE_TABLES[0], index=False)
    curve = pd.DataFrame(
        {"iou_threshold": list(ap["per_threshold"]), "ap": [*ap["per_threshold"].values()]}
    )
    curve.to_csv(output_dir / VALIDATE_TABLES[1], index=False)
    nums = ", ".join(f"{k}={row[k]:.4g}" for k in ("dice", "f1", "precision", "recall", "mAP"))
    report.print_stack_line(pred.name, f"vs {truth.name}: {nums}")
    files_read = {"pred": str(pred.resolve()), "truth": str(truth.resolve())}
    nested = {"files_read": {**files_read, "output_dir": str(output_dir.resolve())}}
    finish_run(output_dir, "validate", {"pred": pred, "truth": truth, "iou": iou}, nested, previous)
