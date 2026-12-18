// The advanced settings of an analysis, in labelled groups, in the order a person works down them: prepare the image, set the
// threshold, split what touches, correct for depth, limit sizes, choose what to measure, what to save, how to read and run.
// The catalog gives each setting its words, its place in the list and whether it is advanced; only this grouping is the
// interface's, so a setting a group does not name still shows, under "More settings" (and settingGroups.test.ts fails for a
// catalog setting it misses).
//
// One rule decides where a setting sits, in every analysis (`settingLayout`; settingLayout.test.ts walks the catalog):
//  - the settings the catalog does not call advanced come first, and a setting is the same in every analysis that has it, so
//    "Sensitivity" is never at the top in one and behind a header in another;
//  - a setting that only means something while a switch is on (`needs` names a switch) sits under that switch, indented,
//    never in a group;
//  - the advanced rest is in its groups, after the first settings; a group of fewer than three rows is not worth a header, so
//    its rows are shown flat, with the first settings and above the first header: every row after a header belongs to a header,
//    never a loose row under a collapsed group that reads as one of its members.
// A size in two units is one row, and rows are counted over all of an analysis's settings, whatever their `needs`, so a header
// does not come and go while a value is chosen.

/** A labelled fold of settings: its `names` are the settings (by catalog name), in the order the fold lists them. */
export interface SettingGroup {
  id: string;
  label: string;
  names: readonly string[];
}

export const SETTING_GROUPS: readonly SettingGroup[] = [
  { id: "image", label: "Image preparation", names: ["sigma", "bg_radius", "bg_radius_um", "background_sigma_um", "smooth_sigma_um", "downsample_xy", "auto_crop"] },
  { id: "threshold", label: "Threshold", names: ["threshold_scale", "local_block_um", "noise_guard", "opening", "n_sigma", "min_signal_fraction"] },
  { id: "splitting", label: "Splitting touching objects", names: ["split_seeds", "split_min_distance_um", "seed_sigma_um", "seed_h", "split_flood", "split_core_fraction", "extent_local_otsu_um", "object_opening", "z_trim"] },
  { id: "by_depth", label: "Profile and fit", names: ["attenuation_correction", "depth_profile", "n_surface", "reducer", "retention_depths_um", "fit_offset", "fit_r2_threshold"] },
  { id: "sizes", label: "Size limits", names: ["min_size", "min_size_um3", "min_size_um2", "min_diameter_um", "large_diameter_um"] },
  { id: "objects", label: "Object measures", names: ["radial_centre", "spheroid_geometry", "exclude_border_objects", "associate_channel", "ring"] },
  { id: "uniformity", label: "Coverage uniformity", names: ["tile_grid", "tile_reducer"] },
  { id: "output", label: "Output", names: ["no_overlays", "no_plots", "save_labels", "figures", "shortcuts_2d", "signal_label", "parametric"] },
  { id: "files", label: "Reading and running", names: ["pixel_size_um", "z_step_um", "time_points", "workers"] },
];

/** The label of the fold that holds the advanced settings no group names. */
export const OTHER_SETTINGS = "More settings";

/** `advanced` (the settings a form shows beyond its first ones) sorted into `groups`: each group's settings in the order the
    group lists them, a group none of whose settings is shown left out, and the settings no group names last, as `OTHER_SETTINGS`. */
export function groupedSettings<P extends { name: string }>(advanced: readonly P[], groups: readonly SettingGroup[] = SETTING_GROUPS): { id: string; label: string; params: P[] }[] {
  const byName = new Map(advanced.map((p) => [p.name, p]));
  const named = new Set(groups.flatMap((g) => g.names));
  const folds = groups.map((g) => ({ id: g.id, label: g.label, params: g.names.flatMap((n) => (byName.has(n) ? [byName.get(n)!] : [])) }));
  const rest = advanced.filter((p) => !named.has(p.name));
  return [...folds, { id: "other", label: OTHER_SETTINGS, params: rest }].filter((f) => f.params.length > 0);
}
