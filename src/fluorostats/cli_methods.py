"""Method validation commands, registered on the command group in `cli`:
``fluorostats agreement`` (do two methods measure the same thing? `table_agreement`)
and ``fluorostats validate`` (how well does a segmentation match a ground truth?
`validate`).

Each writes tidy CSV tables, prints one ``  [tag] ...`` line per result row
(`report.print_stack_line`) and records its options and the files it read in
``run_config.json``, last.
"""

from __future__ import annotations

from pathlib import Path

import click
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from skimage.measure import label as connected_objects

from . import cli_options, colors, pubfig, report, table_agreement, table_join, table_stats
from . import ground_truth, validate, validate_batch
from . import io as iq_io
from . import notes
from .cli_figures import figure_paths, finish_run, use_style, write_figure
from .cli_stats import output_option, table_argument, where_option
from .table_io import read_table
from .validate_batch import TRUTH_PATH

AGREEMENT_TABLES = ("agreement.csv", "agreement_points.csv")
# The tables the opt-in --also and --ratio write besides AGREEMENT_TABLES.
AGREEMENT_EXTRA_TABLES = ("agreement_ranking.csv", "agreement_ratio.csv")
AGREEMENT_FIGURE = "bland_altman"
VALIDATE_TABLES = ("validation.csv", "validation_ap.csv")
# The tables --batch writes besides VALIDATE_TABLES (the last with --against only).
BATCH_TABLES = ("validation_summary.csv", "validation_against.csv", "validation_paired.csv")
# The figure --batch draws of the scores (`score_figure`).
VALIDATE_FIGURE = "scores_f1"
# The Bland-Altman figure's size, and the F1 figure's width, frame and height per condition row
# (a row holds its dots, interval and mean mark, taller than a figure's name row, pubfig.ROW_IN), in inches.
_AGREEMENT_SIZE_IN = (5, 4)
_SCORES_WIDTH_IN, _SCORES_FRAME_IN, _SCORES_ROW_IN = 5, 0.5, 0.45


def _claim(output_dir: Path, tool: str, owned: list[Path], inputs: list[Path], overwrite: bool):
    """`report.claim_output_dir`, after refusing an input that is a file the command
    writes; ValueError otherwise."""
    if {p.resolve() for p in inputs} & {p.resolve() for p in owned}:
        raise ValueError(
            f"an input is a file this command writes in --output {output_dir}; "
            "choose another output folder"
        )
    return report.claim_output_dir(output_dir, tool, owned, overwrite)


@click.command("agreement", short_help="Agreement between two methods on the same samples")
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
@click.option(
    "--also",
    "also",
    multiple=True,
    metavar="COLUMN",
    help="Another method's column, compared with --b the same way (repeatable): adds its "
    "rows to agreement.csv and writes agreement_ranking.csv, every method ranked by mean "
    "absolute error against --b, with a one-sample t-test of zero bias at a Bonferroni "
    f"level and the bias's {table_agreement.CI:.0%} CI, which is not corrected (column unbiased: not significant "
    "after Bonferroni, which is not evidence of no bias)",
)
@click.option(
    "--ratio",
    is_flag=True,
    help="Also compare as ratios (Bland-Altman on the log scale), for a proportional "
    f"offset: writes agreement_ratio.csv, the geometric mean ratio a/b with its {table_stats.CI:.0%} "
    f"interval and the {table_stats.CI:.0%} limits of agreement of the ratio",
)
@where_option
@cli_options.overwrite_option
def agreement_cmd(table, output_dir, method_a, method_b, by, also, ratio, where, overwrite):
    """Agreement between two methods measuring the same samples: one row per sample,
    a numeric column per method (e.g. a count by fluorostats and by hand).

    Writes agreement.csv (Bland-Altman bias and 95% limits of agreement, Lin's
    concordance correlation coefficient and ICC(A,1), each with its 95% confidence
    interval, plus Pearson and Spearman correlations and n; one row for every row
    together and, with --by, one per value), agreement_points.csv (each sample's
    mean and difference), the Bland-Altman plot (PNG, PDF, SVG) and run_config.json.
    """
    owned = [output_dir / n for n in (*AGREEMENT_TABLES, *AGREEMENT_EXTRA_TABLES)]
    owned += [*figure_paths(output_dir, AGREEMENT_FIGURE), output_dir / report.RUN_RECORD]
    methods = [method_a, *also]
    try:
        df = table_stats.load_table(table, where)
        if len(set(methods + [method_b])) < len(methods) + 1:
            raise ValueError("a method is named more than once among --a, --also and --b")
        table_stats.resolve_metrics(df, [*methods, method_b], [])  # every one numeric
        if by is not None:
            table_stats.resolve_group(df, by)
        previous = _claim(output_dir, "agreement", owned, [table], overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "agreement")
    summary, points = table_agreement.agreement_tables(df, method_a, method_b, by)
    if also:  # every other method's rows after the first's, which stay as they were
        more = [table_agreement.agreement_tables(df, m, method_b, by)[0] for m in also]
        summary = pd.concat([summary, *more], ignore_index=True)
    summary.to_csv(output_dir / AGREEMENT_TABLES[0], index=False)
    points.to_csv(output_dir / AGREEMENT_TABLES[1], index=False)
    for row in summary.to_dict("records"):
        report.print_stack_line(row["subset"], table_agreement.summary_line(row))
    if also:
        ranked = table_agreement.ranking(df, methods, method_b)
        ranked.to_csv(output_dir / AGREEMENT_EXTRA_TABLES[0], index=False)
        click.echo(f"{len(methods)} methods ranked against {method_b} by mean absolute error:")
        for r in ranked.to_dict("records"):
            verdict = table_agreement.bias_verdict(r)
            click.echo(
                f"  {r['method']}: MAE {r['mae']:.4g}, bias {r['mean_bias']:.4g} "
                f"({table_agreement.CI:.0%} CI {r['bias_ci_low']:.4g} to {r['bias_ci_high']:.4g}; {verdict}, "
                f"p={r['bias_p']:.3g}, Bonferroni level {r['bonferroni_alpha']:.3g})"
            )
    if ratio:
        ratios = table_agreement.ratio_table(df, method_a, method_b, by)
        ratios.to_csv(output_dir / AGREEMENT_EXTRA_TABLES[1], index=False)
        for r in ratios.to_dict("records"):
            report.print_stack_line(r["subset"], f"{method_a} / {method_b}: ratio {r['ratio']:.4g}")
    use_style("house", 1.0)
    fig, ax = plt.subplots(figsize=_AGREEMENT_SIZE_IN)
    pubfig.bland_altman(ax, df[method_a], df[method_b])
    ax.set_xlabel(f"mean of {method_a} and {method_b}")
    ax.set_ylabel(f"{method_a} - {method_b}")
    write_figure(fig, output_dir, AGREEMENT_FIGURE)
    plt.close(fig)
    params = {"table": table, "a": method_a, "b": method_b, "by": by, "ci": table_agreement.CI}
    files_read = {"table": str(table.resolve()), "output_dir": str(output_dir.resolve())}
    nested: dict = {"where": list(where), "rows_used": len(df), "files_read": files_read}
    if also:  # only a run asked for them records them, so other records are unchanged
        nested["also"] = list(also)
    if ratio:
        params["ratio"] = True
    finish_run(output_dir, "agreement", params, nested, previous)


JOINED_TABLE = "joined.csv"


@click.command("join", short_help="Add another table's columns, matched by row")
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
    owned = [output_dir / JOINED_TABLE, output_dir / report.RUN_RECORD]
    try:
        joined = table_join.join_tables(
            read_table(table), read_table(other), list(keys), other.stem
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
        # objects are matched by voxel overlap: a missing calibration changes nothing
        with notes.quiet(r"(.*: )?no .* calibration found"):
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
    classes, counts = np.unique(labels, return_counts=True)
    if ground_truth.is_class_map(path) and classes[0] > 0 and classes.size > 1:
        background = int(classes[np.argmax(counts)])  # ilastik's classes start at 1
        click.echo(
            f"{path.name} is a class map (classes {', '.join(map(str, classes))}): the most "
            f"frequent class, {background}, is taken as the background, and the connected "
            "objects of the others as the objects"
        )
        return connected_objects(labels != background)
    if np.unique(labels[labels > 0]).size == 1:
        click.echo(f"{path.name} is a mask: each connected object is labelled as one object")
        return connected_objects(labels > 0)
    return labels


@click.command("validate", short_help="Segmentation accuracy against ground truth")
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
@click.option(
    "--batch",
    is_flag=True,
    help="PRED and TRUTH are folders: score every label image of PRED (or of a quant run "
    "saved with --save-labels) against the TRUTH image of the same name; one row per image, "
    f"and each score's mean with its {table_stats.CI:.0%} bootstrap interval, overall and per condition "
    "(the sub-folder of PRED)",
)
@click.option(
    "--against",
    type=click.Path(exists=True, file_okay=False, path_type=Path),
    default=None,
    help="With --batch: a second segmentation folder or run of the same images; adds each "
    f"score's paired mean difference (PRED minus it) with its {table_stats.CI:.0%} bootstrap interval and "
    "the Wilcoxon signed-rank p",
)
@click.option(
    "--pair-by",
    type=click.Choice(validate_batch.PAIR_BY),
    default="name",
    show_default=True,
    help="With --batch: how images are paired. name: the same name (a tag such as _mask "
    "dropped); stem: the part of the names an image and its truth share (image-final_7 "
    "with image-labels_7), else their order in the folder, with only TRUTH's label images "
    "as truths, so TRUTH may be the data folder itself",
)
@click.option(
    "--strict-f1",
    is_flag=True,
    help="Add the strict mean F1, f1_iou50_90: the F1 at each IoU from 0.5 to 0.9 in steps "
    "of 0.05, averaged (objects matched once, at IoU 0.5), which rewards outlines that fit "
    f"closely; a column of validation.csv and, with --batch, a row of each summary {report.ADDS_COLUMNS}",
)
@cli_options.overwrite_option
def validate_cmd(pred, truth, output_dir, iou, batch, against, pair_by, strict_f1, overwrite):
    """Segmentation accuracy against a ground truth: PRED and TRUTH are label images
    or stacks of the same shape (0 = background, each object its own number; a
    binary mask has its connected objects numbered), or with --batch two folders of
    them.

    Writes validation.csv (foreground Dice; instance F1, precision, recall and mean
    matched IoU at --iou; mean average precision over IoU 0.5-0.9; object counts;
    with --strict-f1, the F1 averaged over IoU 0.5-0.9),
    validation_ap.csv (average precision at each IoU) and run_config.json. With
    --batch, both have a row per image, and validation_summary.csv (each score's
    mean and interval) is added; with --against, validation_against.csv (the second
    segmentation's rows) and validation_paired.csv (the paired differences).
    """
    if batch:
        _validate_batch(pred, truth, output_dir, iou, against, overwrite, pair_by, strict_f1)
        return
    if against is not None:
        raise click.UsageError("--against compares two folders of segmentations: add --batch")
    owned = [output_dir / n for n in (*VALIDATE_TABLES, report.RUN_RECORD)]
    try:
        p, t = _pair(pred, truth)
        previous = _claim(output_dir, "validate", owned, [pred, truth], overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "validate")
    scores, per_threshold = validate_batch.score(p, t, iou, strict_f1)
    row = {"pred": pred.name, "truth": truth.name, "iou_threshold": iou, **scores}
    pd.DataFrame([row]).to_csv(output_dir / VALIDATE_TABLES[0], index=False)
    curve = pd.DataFrame({"iou_threshold": list(per_threshold), "ap": [*per_threshold.values()]})
    curve.to_csv(output_dir / VALIDATE_TABLES[1], index=False)
    report.print_stack_line(pred.name, f"vs {truth.name}: {_numbers(row)}")
    files_read = {"pred": str(pred.resolve()), "truth": str(truth.resolve())}
    nested = {"files_read": {**files_read, "output_dir": str(output_dir.resolve())}}
    params = {"pred": pred, "truth": truth, "iou": iou}
    params |= {"strict_f1": True} if strict_f1 else {}  # the default's record as before
    finish_run(output_dir, "validate", params, nested, previous)


def _numbers(row: dict) -> str:
    return ", ".join(f"{k}={row[k]:.4g}" for k in ("dice", "f1", "precision", "recall", "mAP"))


def _pair(pred: Path, truth: Path) -> tuple[np.ndarray, np.ndarray]:
    """The two label images, refused (ValueError) when their shapes differ."""
    p, t = load_labels(pred), load_labels(truth)
    if p.shape != t.shape:
        raise ValueError(f"{pred.name} is {p.shape} but {truth.name} is {t.shape}")
    return p, t


def _score_folder(
    pred: Path,
    truth: Path,
    iou: float,
    pair_by: str = "name",
    echo: bool = True,
    strict: bool = False,
):
    """Every matched image of the prediction folder ``pred`` scored against ``truth``:
    ``(per-image table, AP per threshold table, predictions unmatched, truths unmatched)``.
    With ``echo`` each image's scores are printed as it is scored (the GUI's progress)."""
    if not (pred.is_dir() and truth.is_dir()):
        raise ValueError("--batch scores folders: PRED and TRUTH must both be folders")
    pairs, lone_p, lone_t = validate_batch.match_pairs(
        validate_batch.prediction_root(pred), truth, pair_by
    )
    rows, curves = [], []
    for condition, p_path, t_path, how in pairs:
        p_labels, t_labels = _pair(p_path, t_path)
        if validate.looks_like_intensity(t_labels):
            raise ValueError(
                f"{t_path.name}, paired with {p_path.name}, is an intensity image, not "
                "labels; when the truths are named apart from their images "
                "(sample 7 labels for sample 7 raw), pair them with --pair-by stem"
            )
        scores, per_threshold = validate_batch.score(p_labels, t_labels, iou, strict)
        names = {"condition": condition, "pred": p_path.name, "truth": t_path.name}
        rows.append(
            {
                **names,
                "iou_threshold": iou,
                **scores,
                "paired_by": how,
                TRUTH_PATH: t_path.as_posix(),
            }
        )
        curves += [{**names, "iou_threshold": k, "ap": v} for k, v in per_threshold.items()]
        if echo:
            # tagged by its condition: images of one name in several conditions are told apart
            report.print_stack_line(
                condition, f"{p_path.name} vs {t_path.name}: {_numbers(rows[-1])}"
            )
    return pd.DataFrame(rows), pd.DataFrame(curves), lone_p, lone_t


def score_figure(table: pd.DataFrame, summary: pd.DataFrame) -> plt.Figure:
    """Each condition's per-image F1 as dots, its mean as a bar mark with its 95%
    bootstrap interval (none below `validate_batch.MIN_BOOT_N` images), one row per
    condition in the order the images were scored, each in its own colour."""
    conditions = list(dict.fromkeys(table["condition"]))
    colours = colors.group_colors(conditions)
    f1 = summary[summary["measure"] == "f1"].set_index("condition")
    size = (_SCORES_WIDTH_IN, _SCORES_FRAME_IN + _SCORES_ROW_IN * len(conditions))
    fig, ax = plt.subplots(figsize=size)
    drawn = False  # whether any condition has an interval: the axis names the line only then
    for i, c in enumerate(conditions):
        values = table.loc[table["condition"] == c, "f1"].to_numpy(float)
        ax.scatter(values, np.full(len(values), i), s=12, color=colours[c], alpha=0.6, lw=0)
        row = f1.loc[c] if c in f1.index else f1.loc[validate_batch.ALL_IMAGES]
        if np.isfinite(row["ci_low"]) and np.isfinite(row["ci_high"]):
            ax.hlines(i, row["ci_low"], row["ci_high"], color=colours[c], lw=1.5)
            drawn = True
        ax.scatter([row["mean"]], [i], s=40, marker="|", color=colors.INK, lw=1.5, zorder=3)
    ax.set_yticks(range(len(conditions)), conditions)
    ax.invert_yaxis()
    ax.set_xlim(-0.02, 1.02)
    line = f", line: {table_stats.CI:.0%} CI" if drawn else ""
    ax.set_xlabel(f"F1 (objects found), per image; bar: mean{line}")
    return fig


def _validate_batch(pred, truth, output_dir, iou, against, overwrite, pair_by="name", strict=False):
    """`validate_cmd` --batch: score two folders image by image (`validate_batch`)."""
    owned = [output_dir / n for n in (*VALIDATE_TABLES, *BATCH_TABLES, report.RUN_RECORD)]
    owned += figure_paths(output_dir, VALIDATE_FIGURE)
    try:
        table, curves, lone_p, lone_t = _score_folder(pred, truth, iou, pair_by, strict=strict)
        other = (
            None
            if against is None
            else _score_folder(against, truth, iou, pair_by, False, strict)[0]
        )
        compared = None if other is None else validate_batch.paired(table, other)
        previous = _claim(output_dir, "validate", owned, [pred, truth], overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "validate")
    table = table.drop(columns=TRUTH_PATH)
    table.to_csv(output_dir / VALIDATE_TABLES[0], index=False)
    curves.to_csv(output_dir / VALIDATE_TABLES[1], index=False)
    summary = validate_batch.summary(table)
    summary.to_csv(output_dir / BATCH_TABLES[0], index=False)
    use_style("house", 1.0)
    fig = score_figure(table, summary)
    write_figure(fig, output_dir, VALIDATE_FIGURE)
    plt.close(fig)
    if other is not None and compared is not None:
        other.drop(columns=TRUTH_PATH).to_csv(output_dir / BATCH_TABLES[1], index=False)
        compared.to_csv(output_dir / BATCH_TABLES[2], index=False)
    for r in summary[summary["condition"] == validate_batch.ALL_IMAGES].to_dict("records"):
        ci = r["ci_note"] or f"{r['ci_low']:.4g}-{r['ci_high']:.4g}"
        click.echo(f"{r['measure']}: {r['mean']:.4g} ({ci}) over {r['n_images']} images")
    guessed = table[table["paired_by"] == ground_truth.BY_POSITION]
    if len(guessed):
        listed = ", ".join(f"{p} with {t}" for p, t in zip(guessed["pred"], guessed["truth"]))
        click.echo(
            f"Paired {len(guessed)} by order in the folder, as their names say nothing: {listed}"
        )
    for lone, what in (
        (lone_p, "segmentation(s) without a ground truth"),
        (lone_t, "ground truth(s) without a segmentation"),
    ):
        if lone:
            click.echo(f"Left out {len(lone)} {what}: {', '.join(p.name for p in lone)}")
    files_read = {"pred": str(pred.resolve()), "truth": str(truth.resolve())}
    files_read |= {"against": str(against.resolve())} if against is not None else {}
    nested = {
        "images_scored": len(table),
        "unmatched": {"pred": [p.name for p in lone_p], "truth": [t.name for t in lone_t]},
        "files_read": {**files_read, "output_dir": str(output_dir.resolve())},
    }
    params = {"pred": pred, "truth": truth, "iou": iou, "batch": True, "against": against}
    params |= {"pair_by": pair_by} if pair_by != "name" else {}  # the default's record as before
    params |= {"strict_f1": True} if strict else {}
    finish_run(output_dir, "validate", params, nested, previous)
