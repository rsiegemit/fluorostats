"""The ``fluorostats stats`` and ``fluorostats power`` commands: statistics and bootstrap
power on a results table (`table_stats`, `table_power`), registered on the command
group in `cli`.

Each prints one ``  [tag] ...`` line (`report.print_stack_line`) per result row as it
is written, and records its options, the groups and metrics it used and the table
it read in ``run_config.json``, last.
"""

from __future__ import annotations

import json
from pathlib import Path

import click
import pandas as pd

from . import cli_options, pubfig, report, stats, stats_plots, table_power, table_stats
from .table_io import read_table

STATS_OUTPUTS = tuple(dict.fromkeys(f for _, fs in table_stats.ANALYSES.values() for f in fs)) + (
    report.RUN_RECORD,
)
POWER_OUTPUTS = ("power_curve.csv", "power_summary.csv", "power_curve.png", report.RUN_RECORD)

table_argument = click.argument(
    "table", type=click.Path(exists=True, dir_okay=False, path_type=Path)
)
output_option = click.option(
    "--output",
    "output_dir",
    required=True,
    type=click.Path(file_okay=False, path_type=Path),
    help="Output folder for the tables and run_config.json",
)
_group_option = click.option(
    "--group",
    default=None,
    help="Column naming each row's group; default: 'group', else 'condition'",
)
_metric_option = click.option(
    "--metric",
    "metrics",
    multiple=True,
    help="Numeric column to analyse (repeatable); default: every numeric column except "
    f"{', '.join(table_stats.ID_COLUMNS)} and the group/stratum/factor columns",
)
where_option = cli_options.where_option("Use", "; changes results")
_seed_option = click.option(
    "--seed", type=int, default=0, show_default=True, help="Seed of every bootstrap draw"
)


def _load(table: Path, output_dir: Path, owned: list[Path], group: str | None, where):
    """``(rows with a group, group column, groups)`` of ``table``, after refusing a
    table that is one of the files the command writes in ``output_dir``."""
    if table.resolve() in {p.resolve() for p in owned}:
        raise ValueError(
            f"{table} is a file this command writes in --output {output_dir}; "
            "choose another output folder"
        )
    df = table_stats.load_table(table, where)
    group_col = table_stats.resolve_group(df, group)
    df, groups, dropped = table_stats.split_groups(df, group_col)
    if dropped:
        click.echo(f"Left out {dropped} row(s) with no {group_col} label")
    click.echo(f"{len(df)} rows in {len(groups)} groups of {group_col!r}: {', '.join(groups)}")
    return df, group_col, groups


def _run_rows(table: Path, where: tuple, measure_where: tuple) -> tuple[tuple, tuple, str | None]:
    """--where and --measure-where, each, when not given, the filters the run that wrote
    ``table`` used for its own contrasts (its record's `report.CONTRAST_ROWS`: primary
    stacks, and a depth run's λ only where its fit was accepted), so the tests agree with
    the run's; with the record they came from, or None when they did not."""
    record = table.parent / report.RUN_RECORD
    try:
        rows = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return where, measure_where, None
    rows = rows.get(report.CONTRAST_ROWS) if isinstance(rows, dict) else None
    if not isinstance(rows, dict) or rows.get("table") != table.name or (where and measure_where):
        return where, measure_where, None
    where = where or tuple(rows["where"])
    measure_where = measure_where or tuple(rows["measure_where"])
    said = [*(f"--where {w}" for w in where), *(f"--measure-where {w}" for w in measure_where)]
    click.echo(f"The rows the run's own contrasts tested ({record}): {', '.join(said)}")
    return where, measure_where, str(record.resolve())


def _emptied(table: Path, group_col: str, groups: list[str], order: str | None) -> list[str]:
    """The groups of ``order`` the table has but --where left without a row, said to be
    left out of the order."""
    named = [g.strip() for g in (order or "").split(",") if g.strip()]
    present = set(read_table(table)[group_col].dropna().astype(str))
    emptied = [g for g in named if g not in groups and g in present]
    if emptied:
        verb = "has" if len(emptied) == 1 else "have"
        click.echo(
            f"{' and '.join(emptied)} {verb} no rows after --where and "
            f"{'is' if len(emptied) == 1 else 'are'} left out of --order"
        )
    return emptied


def _record(output_dir: Path, tool: str, table: Path, params: dict, nested: dict, previous):
    """Write run_config.json last, name the stale outputs removed, and say where."""
    files_read = {"table": str(table.resolve()), "output_dir": str(output_dir.resolve())}
    report.write_run_config(
        output_dir, {"table": table, **params}, {**nested, "files_read": files_read}, tool=tool
    )
    for line in report.stale_notices(previous):
        click.echo(line)
    click.echo(f"Done. Outputs in {output_dir}/")


@click.command("stats", short_help="Statistics on a results table")
@table_argument
@output_option
@_group_option
@_metric_option
@where_option
@click.option(
    "--measure-where",
    "measure_where",
    multiple=True,
    metavar="METRIC:COLUMN=VALUE",
    help="Use only rows whose COLUMN equals VALUE for METRIC alone (repeatable; changes "
    "results): every other measure keeps all its rows, e.g. lambda_um:lambda_fit_ok=1 "
    "tests only the accepted fits' penetration depth. On a depth, viability or domains "
    "run's own per-stack table, --where and --measure-where default to the rows the run's "
    "contrasts tested (its primary stacks; λ only where the fit was accepted)",
)
@click.option(
    "--analysis",
    "analyses",
    multiple=True,
    type=click.Choice(list(table_stats.ANALYSES)),
    default=("pairs",),
    show_default=True,
    help="Analysis to run (repeatable): pairs (Mann–Whitney U + Cliff's delta, every "
    "pair of groups, BH-FDR across the grid; with 3 or more groups also omnibus), omnibus "
    "(Kruskal–Wallis across every group, whether any differs, BH-FDR across the "
    "metrics), welch (Welch t-test, parametric), "
    "stratified (Mann–Whitney within each --stratum, plus Stouffer pooling across "
    "strata), srh (Scheirer–Ray–Hare two-way on ranks with --factor), bootstrap "
    f"(fold-change and mean {stats.CI:.0%} intervals), trend (Spearman's rho on the --order and "
    "Jonckheere–Terpstra, a trend across ordered groups such as a time course)",
)
@click.option(
    "--stratum",
    "strata",
    multiple=True,
    help="Column to stratify by, for --analysis stratified (repeatable)",
)
@click.option("--factor", default=None, help="Second factor column, for --analysis srh")
@click.option(
    "--order",
    default=None,
    help="The groups in their order, comma-separated (e.g. 4h,12h,24h,72h), for "
    "--analysis trend, a name holding a comma in double quotes; groups left out are not "
    "used by it",
)
@click.option(
    "--secondary",
    multiple=True,
    metavar="METRIC",
    help="A measure corrected in a family of its own, apart from the others (repeatable; "
    "changes results): an analysis's secondary measure or one switched on for the run, so "
    "the other measures' q-values are those the run gave them. Only the --metric columns "
    "analysed are used",
)
@click.option(
    "--n-boot",
    type=click.IntRange(min=1),
    default=5000,
    show_default=True,
    help="Bootstrap resamples per interval, for --analysis bootstrap",
)
@_seed_option
@cli_options.overwrite_option
def stats_cmd(
    table,
    output_dir,
    group,
    metrics,
    where,
    measure_where,
    analyses,
    strata,
    factor,
    order,
    secondary,
    n_boot,
    seed,
    overwrite,
):
    """Statistics on a results table: one row per replicate, a group column and
    numeric metrics (e.g. per_file.csv, domains_per_stack.csv, auc_per_stack.csv,
    viability_per_stack.csv).

    Every p-value names its test, n and correction. Writes one tidy CSV per analysis
    (one row per comparison) and run_config.json.
    """
    analyses = list(dict.fromkeys(analyses))
    owned = [output_dir / n for n in STATS_OUTPUTS]
    where, measure_where, rows_from = _run_rows(table, where, measure_where)
    try:
        df, group_col, groups = _load(table, output_dir, owned, group, where)
        df = table_stats.measure_where(df, measure_where)
        table_stats.check_options(df, analyses, strata, factor, len(groups), group_col)
        emptied = _emptied(table, group_col, groups, order) if where else []
        ordered = table_stats.resolve_order(order, analyses, groups, emptied)
        used = [group_col, *strata, *([factor] if factor else [])]
        design = table_stats.Design(
            df,
            group_col,
            groups,
            table_stats.resolve_metrics(df, metrics, used),
            tuple(strata),
            factor,
            n_boot,
            seed,
            tuple(ordered),
            tuple(secondary),
        )
        previous = report.claim_output_dir(output_dir, "stats", owned, overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "stats")
    for name in analyses:
        for fname, tab in table_stats.ANALYSES[name][0](design).items():
            tab.to_csv(output_dir / fname, index=False)
            tag = "omnibus" if fname == table_stats.OMNIBUS_FILE else name
            for row in tab.to_dict("records"):
                keys = [k for k in design.strata if k in row]
                report.print_stack_line(tag, table_stats.summary_line(row, keys))
    params = {"group": group_col, "factor": factor, "n_boot": n_boot, "seed": seed}
    nested = {"analyses": analyses, "metrics": design.metrics, "groups": groups}
    nested.update(strata=list(strata), where=list(where), rows_used=len(df))
    if ordered:  # only a trend run records an order, so other records are unchanged
        nested.update(order=ordered)
    if measure_where:
        nested.update(measure_where=list(measure_where))
    if rows_from:  # only a run on a run's own table records whose rows it took
        nested.update(rows_from=rows_from)
    if design.apart:  # only a run with measures corrected apart records them
        nested.update(secondary=design.apart)
    _record(output_dir, "stats", table, params, nested, previous)


@click.command("power", short_help="Replicates needed, from a pilot table")
@table_argument
@output_option
@_group_option
@_metric_option
@where_option
@click.option(
    "--reference",
    default=None,
    help="Group compared with each other group; default: the first group of a two-group table",
)
@click.option(
    "--ns",
    default="4,6,8,10,12,15,20",
    show_default=True,
    help="Planned replicates per group to simulate, comma-separated",
)
@click.option(
    "--alpha",
    type=click.FloatRange(0, 1, min_open=True, max_open=True),
    default=stats.ALPHA,
    show_default=True,
    help="Level a simulated test must reach (a q-value with --fdr; changes results)",
)
@click.option(
    "--fdr",
    is_flag=True,
    help="Correct across the metrics (BH-FDR) in every simulated experiment, as a "
    "paper reporting them together would (default: alpha per metric; changes results)",
)
@click.option(
    "--target",
    type=click.FloatRange(0, 1, min_open=True),
    default=0.8,
    show_default=True,
    help="Power that power_summary.csv's n_required must reach",
)
@click.option(
    "--n-boot",
    type=click.IntRange(min=1),
    default=1000,
    show_default=True,
    help="Simulated experiments (bootstrap resamples of the pilot) per group size",
)
@_seed_option
@cli_options.overwrite_option
def power_cmd(
    table,
    output_dir,
    group,
    metrics,
    where,
    reference,
    ns,
    alpha,
    fdr,
    target,
    n_boot,
    seed,
    overwrite,
):
    """Bootstrap power from a pilot results table: how many replicates per group a
    two-sided Mann–Whitney test needs to detect the pilot's difference.

    Writes power_curve.csv (power per comparison, metric and n), power_summary.csv
    (the smallest n reaching --target), power_curve.png and run_config.json.
    """
    owned = [output_dir / n for n in POWER_OUTPUTS]
    try:
        df, group_col, groups = _load(table, output_dir, owned, group, where)
        metric_list = table_stats.resolve_metrics(df, metrics, [group_col])
        pairs = table_power.comparisons(groups, reference)
        ns_list = table_power.parse_ns(ns)
        for g in dict.fromkeys(g for pair in pairs for g in pair):
            table_power.pilot(df, group_col, g, metric_list)  # refuse a too-small pilot now
        previous = report.claim_output_dir(output_dir, "power", owned, overwrite)
    except ValueError as e:
        raise click.ClickException(str(e)) from e
    report.mark_output_dir(output_dir, "power")
    curve = table_power.power_curves(
        df,
        group_col,
        pairs,
        metric_list,
        ns_list,
        n_boot=n_boot,
        alpha=alpha,
        seed=seed,
        fdr=fdr,
        on_row=_print_power,
    )
    curve.to_csv(output_dir / "power_curve.csv", index=False)
    summary = table_power.required_n(curve, df, group_col, target)
    summary.to_csv(output_dir / "power_summary.csv", index=False)
    for r in summary.to_dict("records"):
        need = "not reached" if pd.isna(r["n_required"]) else f"n={r['n_required']}"
        click.echo(f"{r['metric']} ({r['group_b']} vs {r['group_a']}): power {target} {need}")
    pubfig.apply_style("house")
    stats_plots.power_curve_plot(curve, output_dir / "power_curve.png", target)
    params = {"group": group_col, "reference": pairs[0][0], "ns": ns, "alpha": alpha}
    params.update(fdr=fdr, target=target, n_boot=n_boot, seed=seed)
    nested = {"metrics": metric_list, "groups": groups, "where": list(where), "rows_used": len(df)}
    _record(output_dir, "power", table, params, nested, previous)


def _print_power(row: dict) -> None:
    """The progress line of one power estimate."""
    label = f"{row['metric']} n={row['n']}: power={row['power']:.3f}"
    report.print_stack_line(f"{row['group_b']} vs {row['group_a']}", label)
