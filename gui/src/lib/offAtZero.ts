// The engine holds the same list (tests/setting_units_cases.json, read by settingUnits.test.ts and the pytest).
/** Settings a 0 switches off (no smoothing, no background correction, no splitting, no pruning, no local threshold, no margin
    grown around objects, no z-trim): said "Off", never "0 µm", in the settings form and in the record of a run. */
// Not the size limit in µm³ (µm²): at 0 the limit in voxels (pixels) applies (`cli_units.min_size_voxels`).
export const ZERO_IS_OFF: ReadonlySet<string> = new Set([
  "sigma",
  "bg_radius",
  "split_min_distance_um",
  "smooth_sigma_um",
  "min_branch_length",
  "local_block_um",
  "bg_radius_um",
  "extent_local_otsu_um",
  "z_trim",
]);

/** What a zero reads as where it switches the setting off. */
export const OFF = "Off";
