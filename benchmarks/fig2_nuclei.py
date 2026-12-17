"""Figure 2 — Nucleus segmentation against deep learning, from separated to crowded nuclei (a-f)."""
import sys
import glob
import json
import numpy as np
import pandas as pd
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import figstyle as F
from figstyle import OKABE, TOOL, panel, save, caption
import matplotlib.pyplot as plt
from matplotlib import gridspec
from PIL import Image
F.apply_style()
R = Path(__file__).resolve().parent / "results"
DL = F.DATA
GREY = OKABE["grey"]
LGREY = OKABE["lgrey"]
outline = F.outline

# ---------- data ----------
# mean F1 + 95% bootstrap CI per method: subset "first100" (the 9 per-image methods and
# the DL tools on the same 100 images, so panel a uses the first-100 values, not the
# all-image numbers) and "all200" (DL tools, panel b). Derived tables are read with
# round_trip so every float is the one the producer wrote.
nci = pd.read_csv(R / "b2_nuclei_ci.csv", float_precision="round_trip").set_index(["subset", "method"])


def run_params(stem):
    """The ``params`` the producer of ``results/<stem>.csv`` recorded in its run.json."""
    return json.loads((R / f"{stem}.run.json").read_text())["params"]


PERIMAGE = run_params("b2_nuclei_methods_perimage")   # BBBC039 min_size, IoU threshold
MINIMUM = "Minimum (scikit-image)"   # its method in b2_nuclei_ci.csv: skimage.filters.threshold_minimum
CLUSTER = run_params("b_clustering_curve")            # BBBC024 min_size, volumes per level
N_BOOT = run_params("b2_nuclei_ci")["n_boot"]
IOU = PERIMAGE["iou_threshold"]
DL3D = run_params("b_clustering_curve_dl")           # StarDist settings of panel (d)
SD_TUNED = "StarDist (tuned on volumes 5-9)"


def ci_of(subset, method):
    r = nci.loc[(subset, method)]
    return r.mean_F1, r.CI_low, r.CI_high
# ---------- layout ----------
# Authored at the text width (F.TW = 5.147 in) so
# \includegraphics[width=\textwidth] is 1:1 and the 6-7 pt type stays 6-7 pt on the
# page. The narrower canvas is re-fit as a TALLER 4-row stack: (a) the busy
# 12-row unification dot-plot gets a full-width row of its own, (b) the forest plot
# a shorter full-width row, (c) the 2x3 image band full width, and (d)-(e)-(f)
# share the bottom row.
# Plain GridSpec (not constrained-layout): the nested fixed-aspect image band (c)
# collapses constrained-layout's sibling axes, so lay out manually with generous
# margins/spacing and export with tight=True.
fig = plt.figure(figsize=(F.TW, 5.818))
gs = gridspec.GridSpec(4, 6, figure=fig, height_ratios=[1.72, 0.66, 0.92, 1.02],
                       left=0.275, right=0.965, top=0.9654, bottom=0.0573,
                       hspace=0.532, wspace=0.62)

# (a) the fluorostats "unification" panel. Otsu / Li / Isodata / Triangle / Yen /
# Mean / watershed are NOT rival tools: they are fluorostats threshold
# CONFIGURATIONS. So the panel shows ONE designated default (fluorostats Otsu+CC,
# solid blue, the headline row) dominant; the other thresholds
# as the SAME blue at reduced opacity (the "tuning envelope", a range-of-a-knob);
# Minimum is scikit-image's threshold_minimum, which the library does not offer: it runs
# through the same harness (size filter, connected components) but is drawn in grey,
# since it is not a fluorostats configuration;
# and the three trained DL tools (StarDist orange, Cellpose vermillion, Omnipose
# purple) as the genuine external comparison, plotted at their first-100 values.
# Dot + 95% bootstrap CI (F.lollipop-style) instead of bars: the top pack all hugs
# ~0.8-0.91, so full bars would waste ink.
axa = fig.add_subplot(gs[0, :])
BLUE = OKABE["blue"]
# family: (display label, method in b2_nuclei_ci.csv, kind) — kind in
# {"default","envelope","other","dl"}. Provenance kept in the label.
fam = [
    ("fluorostats (raw Otsu+CC)", F.RAW_OTSU_CC,      "default"),
    ("fluorostats · Li (1993)",       "Li (1993)",        "envelope"),
    ("fluorostats · Isodata (1978)",  "Isodata (1978)",   "envelope"),
    ("fluorostats · Otsu+watershed",  "Watershed (1991)", "envelope"),
    ("fluorostats · Otsu (1979)",     "Otsu (1979)",      "envelope"),
    ("fluorostats · Mean",            "Mean",             "envelope"),
    ("fluorostats · Triangle (1977)", "Triangle (1977)",  "envelope"),
    ("scikit-image · Minimum",        MINIMUM,            "other"),
    ("fluorostats · Yen (1995)",      "Yen (1995)",       "envelope"),
    ("StarDist (trained DL)", "StarDist", "dl"),
    ("Cellpose (trained DL)", "Cellpose", "dl"),
    ("Omnipose (trained DL)", "Omnipose", "dl"),
]
DLCOL = {"StarDist": OKABE["orange"], "Cellpose": OKABE["vermillion"], "Omnipose": OKABE["purple"]}
rows = []
for lab, key, kind in fam:
    mean, lo, hi = ci_of("first100", key)
    if kind == "dl":
        c = DLCOL[lab.split()[0]]
    elif kind == "other":
        c = GREY
    else:
        c = BLUE
    rows.append(dict(lab=lab, mean=mean, lo=lo, hi=hi, kind=kind, c=c))
rows.sort(key=lambda d: d["mean"])                # worst -> best (bottom -> top)
lo_x = 0.20                                        # zoom floor just below the lowest row
hi_x = 1.06                                         # headroom for value labels
for row, d in enumerate(rows):
    default = d["kind"] == "default"
    env = d["kind"] in ("envelope", "other")
    a = 1.0 if default else (0.42 if env else 1.0)   # envelope translucent
    ms = 7 if default else 5.2
    # stem
    axa.plot([lo_x, d["mean"]], [row, row], color=d["c"], lw=1.0, alpha=a * 0.6,
             zorder=2, solid_capstyle="butt")
    # CI whisker
    axa.plot([d["lo"], d["hi"]], [row, row], color=d["c"], lw=1.4, alpha=a * 0.9, zorder=3)
    # dot: filled for default/DL, ringed (blue outline) for the envelope so it reads
    # as "same family, other setting"
    if env:
        axa.plot(d["mean"], row, "o", mfc="white", mec=d["c"], mew=1.1, ms=ms,
                 alpha=1.0, zorder=4)
    else:
        axa.plot(d["mean"], row, "o", color=d["c"], mec="white", mew=0.6, ms=ms, zorder=5)
    # anchor the value past the envelope END (d["hi"]), not the marker, so the label
    # clears the pale-blue envelope bar on the rows where it extends past the mean
    axa.annotate(f"{d['mean']:.3f}", (d["hi"], row), xytext=(9, 0),
                 textcoords="offset points", va="center", ha="left",
                 fontsize=5.0, color="#333", alpha=a)
labcols = [BLUE if r["kind"] in ("default", "envelope") else r["c"] for r in rows]
axa.set_yticks(range(len(rows)))
axa.set_yticklabels([r["lab"] for r in rows], fontsize=5.0)
for tick, lc, r in zip(axa.get_yticklabels(), labcols, rows):
    tick.set_color(lc)
    tick.set_fontweight("bold" if r["kind"] == "default" else "normal")
axa.set_xlim(lo_x, hi_x)
axa.set_ylim(-0.6, len(rows) - 0.4)
axa.set_xticks([0.2, 0.4, 0.6, 0.8, 1.0])
N_A = int(nci.loc[("first100", F.RAW_OTSU_CC), "n_images"])
axa.set_xlabel(f"instance F1 @ IoU {IOU}   (BBBC039, n = {N_A})")
# legend explaining the family
axa.plot([], [], "o", color=BLUE, mec="white", mew=0.6, ms=6, label="fluorostats (raw Otsu+CC)")
axa.plot([], [], "o", mfc="white", mec=BLUE, mew=1.1, ms=5.5, label="envelope")
# neutral key: the DL family is drawn in 3 colours (StarDist/Cellpose/Omnipose), so a
# single coloured key would mis-map; caption + coloured row labels carry the mapping.
# FILLED grey (not open) to match how the DL rows are actually drawn (filled markers).
axa.plot([], [], "o", mfc="0.35", mec="0.2", mew=0.6, ms=5.5, label="trained DL")
# legend OUTSIDE the axes: single row in the band above the top spine, right-aligned.
# The panel title is left-aligned in the same band, so the two cannot meet at the page width.
axa.legend(loc="lower right", bbox_to_anchor=(1.0, 1.005), ncol=3,
           fontsize=F.FS["legend"], handletextpad=0.25, borderpad=0.2,
           columnspacing=1.1, frameon=False)
panel(axa, "a", f"one tool, one default knob (n = {N_A})", xanchor=0.0315)   # row-leader

# (b) forest vs DL — every BBBC039 image, NOT panel (a)'s first-100 envelope split.
# All four methods' means, CIs and the paired differences from b_dl_ci.csv: one
# bootstrap procedure for every row.
axb = fig.add_subplot(gs[1, :])
ci = pd.read_csv(R/"b_dl_ci.csv").set_index("method")
FS = F.DENOISED_OTSU_CC   # the n=200 fluorostats row, plotted as "fluorostats"
DL_B = ("StarDist", "Cellpose", "Omnipose")
fb = {("fluorostats" if m == FS else m): tuple(float(ci.loc[m, k]) for k in ("mean_F1", "CI_low", "CI_high"))
      for m in (FS, *DL_B)}
fo = sorted(fb, key=lambda m: fb[m][0])
for i, m in enumerate(fo):
    mean, lo, hi = fb[m]
    c = OKABE["blue"] if m=="fluorostats" else TOOL[m]["c"]
    axb.errorbar(mean, i, xerr=[[mean-lo],[hi-mean]], fmt=TOOL.get(m,{}).get("m","o"),
                 color=c, ecolor="black", capsize=2.5, ms=6, mec="black", mew=0.5, elinewidth=0.9)
axb.set_yticks(range(len(fo)))
axb.set_yticklabels(fo, fontsize=6.0)
N_B = run_params("b_dl_ci")["n_images"]
axb.set_xlabel(f"mean F1  (95% CI, n = {N_B})")
axb.set_xlim(0.77, 0.955)
# whether both paired-difference CIs exclude 0, as the producer recorded it
diffs_sig = all(str(ci.loc[f"{FS} - {t}", "diff_significant"]).startswith("YES") for t in DL_B)
axb.text(0.97, 0.06, f"paired Δ {'excludes 0' if diffs_sig else 'CI spans 0'}:\n"
         + "\n".join(f"−{t} {ci.loc[f'{FS} - {t}', 'mean_F1']:+.3f}" for t in DL_B),
         transform=axb.transAxes, fontsize=5.0, color="#333", va="bottom", ha="right")
panel(axb, "b", f"vs trained deep learning (n = {N_B})", xanchor=0.0315)   # row-leader

# (c) qualitative overlay: raw / GT / fluorostats, 3 crops
# exception DAT-3: an overlay shows the segmentation on the image itself, so the
# display masks are computed here, with the min_size the producers recorded.
def gt_inst(stem):
    return F.bbbc039_gt_instances(DL/"BBBC039/masks/masks"/f"{stem}.png")
imgs = sorted(glob.glob(str(F.require(DL/"BBBC039")/"images/images/*.tif")))
crops = []
hh, ww = 150, 250   # landscape crops (aspect ~1.67) so the 2x3 band stays short
for f in imgs:
    im = np.asarray(Image.open(f)).astype(np.float32)
    stem = Path(f).stem
    gt = gt_inst(stem)
    if gt.max() < 8:
        continue
    ys, xs = np.where(gt > 0)
    cy, cx = int(ys.mean()), int(xs.mean())
    y0 = min(max(0, cy-hh), im.shape[0]-2*hh)
    x0 = min(max(0, cx-ww), im.shape[1]-2*ww)
    sl = (slice(y0, y0+2*hh), slice(x0, x0+2*ww))
    crops.append((im[sl], gt[sl], stem))
    if len(crops) == 2:
        break
labs = ["raw", "expert GT", "fluorostats"]
# 2x3 image grid via nested gridspec
gs_c = gridspec.GridSpecFromSubplotSpec(2, 3, subplot_spec=gs[2, :], hspace=0.06, wspace=0.06)
for row, (im, gt, stem) in enumerate(crops):
    fs = F.raw_otsu_cc(im, PERIMAGE["min_size"])
    p = F.imnorm(im)
    for col, (lab, arr) in enumerate(zip(labs, [None, gt, fs])):
        ax = fig.add_subplot(gs_c[row, col])
        ax.imshow(p, cmap="gray")
        F.image_axes(ax)
        if arr is not None:
            outline(ax, arr, (0.0,0.62,0.45) if col==1 else (0.0,0.45,0.70), width=2)
        if row == 0:
            ax.set_title(lab, fontsize=F.FS["title"])
        if col == 0 and row == 0:
            F.scalebar(ax, round(20 / F.BBBC039_UM_PER_PX), "20 µm")
            panel(ax, "c", xanchor=0.0315)   # row-leader
# (d) F1 vs crowding (3D volumes) — fluorostats raw Otsu+CC and the
# fluorostats watershed split, the classical thresholds grey, and the measured deep
# learning lines (b_clustering_curve_dl: Cellpose 3D mode, StarDist per plane with the
# stitch tuned on held-out volumes).
axd = fig.add_subplot(gs[3, :2])
cc = pd.read_csv(R/"b_clustering_curve.csv").set_index("method")
LEVELS = ["c00", "c25", "c50", "c75"]
x = [int(lv[1:]) for lv in LEVELS]
FS_LINES = {F.RAW_OTSU_CC: ("fluorostats\n(raw Otsu+CC)", OKABE["blue"], "-", "o"),   # 2 lines: fits the margin
            "fluorostats_watershed": ("fluorostats watershed", OKABE["sky"], "--", "s")}
for m, r in cc.iterrows():
    if m in FS_LINES or r[LEVELS].sum() == 0:   # fluorostats drawn below; skip an all-zero row
        continue
    axd.plot(x, r[LEVELS], marker=".", ms=3, color=GREY, lw=0.8, alpha=0.6, zorder=1)
for i, (m, (lab, col, ls, mk)) in enumerate(FS_LINES.items()):
    y = cc.loc[m, LEVELS]
    axd.plot(x, y, marker=mk, ms=4, color=col, lw=1.6, ls=ls, zorder=3 + i, label=lab)
dl = pd.read_csv(R/"b_clustering_curve_dl.csv").set_index("method")
DL_LINES = {"Cellpose": ("Cellpose 3D", TOOL["Cellpose"]["c"], TOOL["Cellpose"]["ls"],
                         TOOL["Cellpose"]["m"]),
            SD_TUNED: ("StarDist per plane", TOOL["StarDist"]["c"], TOOL["StarDist"]["ls"],
                       TOOL["StarDist"]["m"])}
for m, (lab, col, ls, mk) in DL_LINES.items():
    axd.plot(x, dl.loc[m, LEVELS], marker=mk, ms=3.5, color=col, lw=1.2, ls=ls, zorder=2, label=lab)
axd.plot([], [], marker=".", ms=3, color=GREY, lw=0.8, label="classical")
axd.legend(fontsize=4.5, loc="center right", bbox_to_anchor=(-0.42, 0.5), frameon=False,
           handlelength=1.4, labelspacing=0.35, borderaxespad=0)   # in the empty left margin
axd.set_xlabel("nuclear overlap (%)")
axd.set_ylabel("instance F1")
axd.set_ylim(0, 1.06)   # room for markers at F1 = 1.0
panel(axd, "d", "F1 vs crowding", xanchor=0.0315)   # row-leader

# (e) separated vs crowded fields
gs_e = gridspec.GridSpecFromSubplotSpec(1, 2, subplot_spec=gs[3, 2:4], wspace=0.06)
_c75 = sorted(glob.glob(str(F.require(DL/"BBBC024_c75")/"image-final_*.tif")))
for i, (fp, ttl) in enumerate([(str(DL/"BBBC024/image-final_0000.tif"), "separated"),
                               (_c75[0], "crowded")]):
    sl = F.mid_slice(fp)
    ax = fig.add_subplot(gs_e[i])
    ax.imshow(F.imnorm(sl), cmap="gray")
    F.image_axes(ax)
    fsm = F.raw_otsu_cc(sl, CLUSTER["min_size"])
    outline(ax, fsm, (0.0,0.45,0.70), width=2)
    ax.set_title(ttl, fontsize=7)
    if i == 0:
        panel(ax, "e")

# (f) measured gap to deep learning: fluorostats minus Cellpose at each crowding
# level, 3D volumes (filled, panel d) and 2D mid planes (open, b_clustering_curve_2d).
axf = fig.add_subplot(gs[3, 4:])
c2d = pd.read_csv(R/"b_clustering_curve_2d.csv").pivot(index="method", columns="clustering",
                                                        values="mean_F1")
gap3d = {m: cc.loc[m, LEVELS] - dl.loc["Cellpose", LEVELS] for m in FS_LINES}
gap2d = {m: c2d.loc[m, LEVELS] - c2d.loc["Cellpose", LEVELS] for m in FS_LINES}
axf.axhline(0, color=OKABE["vermillion"], lw=0.9, ls="-.")
axf.text(x[-1], 0.03, "Cellpose", fontsize=5.0, color=OKABE["vermillion"], ha="right", va="bottom")
for i, (m, (lab, col, ls, mk)) in enumerate(FS_LINES.items()):
    off = (i - 0.5) * 3
    axf.plot([v + off for v in x], gap3d[m], marker=mk, ms=4, color=col, lw=1.2, ls=ls)
    axf.plot([v + off for v in x], gap2d[m], marker=mk, ms=4, color=col, lw=0.6, ls=ls,
             mfc="white", alpha=0.9)
axf.plot([], [], marker="o", ms=3.5, color="grey", lw=0, label="3D")
axf.plot([], [], marker="o", ms=3.5, color="grey", mfc="white", lw=0, label="2D plane")
axf.legend(fontsize=4.5, loc="lower left", frameon=False, handletextpad=0.2, borderaxespad=0.2)
axf.set_xticks(x)
axf.set_xlim(-8, 83)
axf.set_ylim(-0.95, 0.12)
axf.set_xlabel("nuclear overlap (%)")
axf.set_yticks([0, -0.4, -0.8])
panel(axf, "f", "$\\Delta$F1 to deep learning")

# caption numbers derived from the same per-image data the panels plot (never hand-typed)
sd_m, cp_m, om_m = (ci_of("first100", k)[0] for k in ("StarDist", "Cellpose", "Omnipose"))
def_m = ci_of("first100", F.RAW_OTSU_CC)[0]
ENV = ("Li (1993)", "Isodata (1978)", "Watershed (1991)", "Otsu (1979)", "Mean",
       "Triangle (1977)", "Yen (1995)")
_env = [ci_of("first100", c)[0] for c in ENV]
env_lo, env_hi = min(_env), max(_env)
min_m = ci_of("first100", MINIMUM)[0]
# rows scored on fewer images than the default (a threshold that failed on some images)
short_n = [f"{c} n={int(nci.loc[('first100', c), 'n_images'])}" for c in (*ENV, MINIMUM)
           if nci.loc[("first100", c), "n_images"] < N_A]
short_txt = f" ({'; '.join(short_n)}: images where the threshold failed are not scored)" if short_n else ""


def change(m):
    """'falls from a to b' / 'rises from a to b' for a panel (d) row between c00 and c75."""
    a, b = cc.loc[m, "c00"], cc.loc[m, "c75"]
    return f"{'falls' if b < a else 'rises' if b > a else 'stays'} from {a:.3f} to {b:.3f}"


sd = DL3D["stardist_tuned"]
sd_prob = "model default" if sd["prob_thresh"] == "default" else sd["prob_thresh"]
n_grid = len(pd.read_csv(R/"b_stardist3d_tuning.csv"))
N_2D = int(pd.read_csv(R/"b_clustering_curve_2d.csv")["n"].min())


def dl_span(m):
    """'F1 a-b' over the four crowding levels for a deep-learning row of panel (d)."""
    v = dl.loc[m, LEVELS]
    return f"F1 {v.min():.3f}-{v.max():.3f}" if v.min() != v.max() else f"F1 {v.min():.3f}"


def worst_gap(m):
    return float(max((-gap3d[m]).max(), (-gap2d[m]).max()))


def gap_txt(m):
    return (f"{-gap3d[m]['c00']:.3f} (3D) and {-gap2d[m]['c00']:.3f} (2D) without overlap and "
            f"{-gap3d[m]['c75']:.3f} and {-gap2d[m]['c75']:.3f} at 75% overlap")


classical = cc.drop(index=list(FS_LINES))
classical = classical[classical[LEVELS].sum(axis=1) > 0]   # the rows panel (d) draws
cap = ("Figure 2 | Nucleus segmentation against deep learning, from separated to crowded nuclei. "
 f"(a) Instance F1 (IoU {IOU}) on BBBC039 (n={N_A} images), dots with 95% bootstrap CIs "
 f"({N_BOOT:,} resamples of per-image scores){short_txt}. The seven classical settings (Otsu, Li, "
 "Isodata, Triangle, Yen, Mean, watershed) are fluorostats CONFIGURATIONS, not "
 f"rival tools: fluorostats raw Otsu+CC (the default without its denoising pre-filter; solid blue, F1 {def_m:.3f}) "
 "is the headline; the remaining settings (open blue circles) trace the tuning envelope "
 f"({env_lo:.2f}-{env_hi:.2f}, i.e. the range of one knob). Minimum (open grey circle, F1 {min_m:.3f}) is "
 "scikit-image's threshold_minimum, which fluorostats does not offer, run through the same small-object filter "
 f"(objects under {PERIMAGE['min_size']} px removed) and connected-component labelling as the thresholds above, "
 "without denoising. The genuine external comparison is trained deep "
 f"learning on the same {N_A} images (StarDist {sd_m:.3f} orange, Cellpose {cp_m:.3f} vermillion, Omnipose {om_m:.3f} "
 f"purple). (b) Bootstrap-CI forest on all n={N_B} images for the default with its denoising pre-filter "
 f"(denoised Otsu+CC; {ci.loc[FS, 'mean_F1']:.3f} [{ci.loc[FS, 'CI_low']:.3f}, {ci.loc[FS, 'CI_high']:.3f}]) versus StarDist, "
 f"Cellpose and Omnipose, every interval from one bootstrap (b_dl_ci): paired differences "
 + "; ".join(f"{t} {ci.loc[f'{FS} - {t}', 'mean_F1']:+.3f} [{ci.loc[f'{FS} - {t}', 'CI_low']:+.3f}, "
             f"{ci.loc[f'{FS} - {t}', 'CI_high']:+.3f}]" for t in DL_B)
 + f" ({'all exclude zero' if diffs_sig else 'not all exclude zero'}). (c) Representative BBBC039 crops: raw, expert ground "
 f"truth (green outlines), fluorostats (blue outlines); scale bar 20 µm (BBBC039 ~{F.BBBC039_UM_PER_PX} µm/px). "
 f"(d) Instance F1 vs nuclear overlap (BBBC024 c00-c75, {CLUSTER['n_volumes']} volumes per level): from no overlap "
 f"to 75% overlap fluorostats raw Otsu+CC (blue) {change(F.RAW_OTSU_CC)} and the fluorostats "
 f"watershed split (light blue, dashed) {change('fluorostats_watershed')}; the watershed seeding parameters "
 f"were chosen on BBBC024. Classical thresholds (grey) reach {classical['c75'].min():.2f}-"
 f"{classical['c75'].max():.2f} at 75% overlap. Deep learning, scored the same way on the same volumes: "
 f"Cellpose (vermillion; pretrained nuclei model, its 3D mode) {dl_span('Cellpose')}; StarDist "
 f"(orange; 2D_versatile_fluo, which has no pretrained 3D fluorescence counterpart) run per plane "
 f"and stitched in z reaches {dl_span(SD_TUNED)}, with the detection threshold ({sd_prob}), stitch IoU "
 f"({sd['stitch_iou']}) and minimum z extent ({sd['min_planes']} planes) chosen on held-out "
 f"volumes 5-9 from {n_grid} settings (b_stardist3d_tuning; the choice lies at the grid's loosest "
 f"stitch and longest filter); with the default "
 f"settings it reaches "
 f"{dl_span('StarDist (default stitch)')}, segmenting the defocus haze above and below each nucleus. "
 "(e) fluorostats overlay on a "
 "well-separated (c00) and a crowded (c75) field, showing connected-component merging under overlap. "
 f"(f) Gap to Cellpose (\u0394F1 = fluorostats F1 minus Cellpose F1), filled: 3D volumes of (d); open: the mid z plane of all {N_2D} volumes per level, "
 f"where StarDist runs as published (Fig. S4c). fluorostats raw Otsu+CC trails Cellpose by "
 f"{gap_txt(F.RAW_OTSU_CC)}; the fluorostats watershed by at most {worst_gap('fluorostats_watershed'):.3f}.")
save(fig, "fig2_nuclei_boundary", tight=False)
caption("fig2_nuclei_boundary", cap)
print("Figure 2 done")
