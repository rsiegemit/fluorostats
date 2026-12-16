// What the GUI API says of a file whose planes it does not name (`io_canonical.PLANES`, r14 ood M5).

/** What the planes of a file that does not name them are. */
export type Planes = "z" | "channels";

/** What the planes were read as, in the Record's words (r15 Live/Dead R15-7). */
export const PLANES_WORDS: Record<string, string> = { z: "z-slices of a stack", channels: "channels of one image" };

/** On a stack's meta and header: the planes of a file that does not say whether they are z-slices or channels (0 or
    absent: none such), and (the meta) what the user said they are (null: not asked yet, read as z-slices). */
export interface PlanesInfo {
  unlabelled_planes?: number;
  /** The time points of a time-lapse file (1, or absent from an older server: not a time-lapse). */
  time_points?: number;
  planes?: Planes | null;
}

/** On a stack's meta: a single picture (PNG, JPEG, BMP…) only an analysis of 2D images reads; absent from an older server. */
export interface PictureInfo {
  picture?: boolean;
}

/** On a stack's imaging: the length unit(s) its pixel size is in that no table reads ("furlong"; several joined by ", "), from the
    uncalibrated note's `unit` field (`stacks.unread_unit`); null or absent when none. */
export interface UnitInfo {
  unit?: string | null;
  /** The axes ("z", "y", "x") the file gives no size for (`stacks.imaging`); absent from an older engine. */
  missing_axes?: string[];
}
