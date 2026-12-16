// The engine's notes, as the app says them. The command line prints its own words (they are in
// saved logs, and scripts may read them); the app rewrites only what reads as machine output.

import { inSettingWords } from "./flagWords";
import { metricInfo } from "./metrics";

/** A column named in passing for the command line's reader: "(see window_covered_um)". */
const SEE_COLUMN = /\(see ([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\)/g;

/** A file reader's own detail after a plain reason: "(invalid page offset 1229168)", "(corrupted …)". */
const READER_DETAIL = / \((?:invalid page offset|corrupted)\b[^)]*\)/gi;

/** A setting named by its key for the command line's reader: "Check voxel_size_um". */
const CHECK_KEY = /\bCheck ([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?=[.,;:)]?(?:\s|$))/g;

/** `text` with machine detail put in words: a column or setting by its name in the app ("see “Depth
    covered”", "Check “Voxel size (µm)”", "set “Ignore specks smaller than”" for a manifest key the form has), a reader's
    byte offsets dropped, "truncated" said as "cut short". */
export function plainMessage(text: string): string {
  return inSettingWords(
    text
      .replace(SEE_COLUMN, (_, column: string) => `(see “${metricInfo(column).label}” in the results)`)
      .replace(CHECK_KEY, (_, key: string) => `Check “${metricInfo(key).label}”`)
      .replace(READER_DETAIL, "")
      .replace(/\btruncated or damaged\b/g, "cut short or damaged"),
  );
}
