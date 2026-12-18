// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py), the field names the Pydantic models': keep in step.
// The files and stacks here; the rest by domain, re-exported so every type is imported from here.
import type { PictureInfo, PlanesInfo, UnitInfo } from "./planes";

export type { Planes } from "./planes";
export * from "./analysisTypes";
export * from "./jobTypes";
export * from "./sweepTypes";
export * from "./runTypes";

export type EntryKind = "folder" | "volume" | "image" | "manifest" | "run" | "other";

export interface Entry {
  name: string;
  path: string;
  kind: EntryKind;
  size: number | null;
  modified: number;
  format: string | null;
  reader_missing: string | null;
  /** An image named after a raw stack beside it, or a picture saved again lossier: never read. */
  derived?: boolean;
  /** The file `derived` names. */
  derived_from?: string | null;
  /** Named like a label image or mask: ground truth to score a segmentation against, so Run asks before measuring it. */
  labels?: boolean;
  /** The image beside it that it labels, which a folder run leaves out of its samples unless told otherwise. */
  label_of?: string | null;
  /** The stack whose plane this file is, saved plane by plane beside other images: a run refuses it, never measures it as a sample. */
  plane_of?: string | null;
  /** The stacks a folder export holds: a folder of the planes of several is a folder of stacks, as a condition folder is, not a stack. */
  stacks?: number;
  /** A network volume mounted here, listed by name only: read only when the user opens it. */
  network?: boolean;
}

/** A readable file format (`io.FORMATS`); `name` is what `Entry.format` names. */
export interface FileFormat {
  name: string;
  extensions: string[];
  reader: string | null;
  extra: string | null;
  /** The command that installs the reader package. */
  install: string | null;
  reader_missing: boolean;
}

export interface Listing {
  path: string;
  parent: string | null;
  entries: Entry[];
  /** The folder is a run's, or inside one: its tables are the run's. */
  in_run?: boolean;
  /** What the folder itself is (a folder, a run's, a stack held as a folder): how a chosen folder opens when its parent may not be read. */
  kind?: EntryKind;
}

export interface Roots {
  roots: string[];
  workdir: string;
  /** Where browsing starts when nothing was opened before (Documents, not the whole home folder). */
  start?: string;
  /** The folders among `roots` the user chose in the desktop app: each a dataset (or a stack's folder), never a library of them. */
  granted?: string[];
}

/** What the data guard says of a run kept in a folder (`GET /api/data-folder`): the folder that is data (it, or the one it lies in), and what it holds. */
export interface DataFolder {
  folder: string | null;
  holds: string | null;
}

export type Axis = "z" | "y" | "x";

export interface ChannelInfo {
  index: number;
  name: string;
  display_min: number;
  display_max: number;
}

export interface StackMeta extends PlanesInfo, PictureInfo, Pick<UnitInfo, "missing_axes"> {
  path: string;
  name: string;
  shape: [number, number, number, number]; // C, Z, Y, X
  dtype: string;
  voxel_size_um: [number, number, number]; // z, y, x
  voxel_size_source: string;
  channels: ChannelInfo[];
  warnings: string[];
  /** Why a Live/Dead run would take this stack's live or dead channel by position (no dye name shows it); empty when both are named. */
  live_dead_note?: string;
}

/** How a stack was imaged, as its thumbnail or its header says (`stacks.imaging`). */
export interface Imaging extends PlanesInfo, UnitInfo {
  /** (C, Z, Y, X). */
  shape: [number, number, number, number];
  /** µm, (Z, Y, X). */
  voxel_um: [number, number, number];
  /** The voxel size was read from the file on every axis. */
  calibrated: boolean;
  channels: string[];
  /** The one value of the drawn channel when every voxel holds it (an all-zero stack), else null (and null from a header: no pixel read). */
  constant: number | null;
  /** Each channel's signal-to-noise (`stacks.snr`: brightest voxels above the median, in noise units; noise alone
      stands about 3 above); null where it cannot be measured, absent or null for a stack known by its header alone. */
  snr?: (number | null)[] | null;
}

/** What a stack's file header says before its pixels are read (`POST /api/stack/headers`): read, with how it was
    imaged; unreadable, with why; or unknown (a format read only with its pixels: its picture answers). */
export interface StackHeader {
  path: string;
  state: "read" | "unreadable" | "unknown";
  reason: string;
  imaging: Imaging | null;
  /** Its channels as the app names them ("Channel 1" for an unnamed one), and why a Live/Dead run could not tell their live and dead channels (`viability.channel_note`; "" when it can): from the header alone. */
  channel_labels?: string[];
  live_dead_note?: string;
  /** The images the file holds (an OME-TIFF's series): a folder analysis measures each as a sample. */
  series?: number;
}

export interface Histogram {
  counts: number[];
  display_min: number;
  display_max: number;
}

export interface VolumeData {
  data: Uint8Array; // Z, Y, X order
  shape: [number, number, number];
  spacing_um: [number, number, number];
}
