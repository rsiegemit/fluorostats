/** Significant figures a setting's value box shows. */
export const FIGURES = 4;

/** A value as the box shows it: to `FIGURES` significant figures, so a number worked out from another (a 2D size limit of
    16.3719… µm², a 3D one converted to voxels) reads as 16.37, never as its float. Only what is shown: the setting keeps every digit. */
export const shownNumber = (v: number): string => (Number.isFinite(v) ? String(Number(v.toPrecision(FIGURES))) : String(v));
