// What the GUI API says of a file whose planes it does not name (`io_canonical.PLANES`, r14 ood M5).

/** What the planes of a file that does not name them are. */
export type Planes = "z" | "channels";

/** On a stack's meta and header: the planes of a file that does not say whether they are z-slices or channels (0 or
    absent: none such), and (the meta) what the user said they are (null: not asked yet, read as z-slices). */
export interface PlanesInfo {
  unlabelled_planes?: number;
  planes?: Planes | null;
  /** The time points of a time-lapse file (1, or absent from an older server: not a time-lapse), on its meta and header. */
  time_points?: number;
}
