// The files a fill finds beside its condition folders, in words (r14 ood N5).

import { basename } from "@/lib/format";

/** What became of the files beside the condition folders: a condition of their own (`own`) beside the one folder (`folder`),
    else left out, as they are in none of them. */
export function looseNote(loose: readonly string[], folder: string | null, own: string): string {
  const one = loose.length === 1;
  const what = one ? basename(loose[0]!) : `${loose.length} ${filesNoun(loose)}`;
  if (folder !== null) return `${what} beside the folder ${folder} ${one ? "is" : "are"} a condition of ${one ? "its" : "their"} own, “${own}”.`;
  return `${what} beside the condition folders ${one ? "was" : "were"} left out: ${one ? "it is" : "they are"} in none of them.`;
}

/** "images" for pictures (PNG, JPEG, BMP: one plane each), "stacks" for files that may hold z-stacks, "files" for both. */
function filesNoun(paths: readonly string[]): string {
  const pictures = paths.filter((p) => /\.(png|jpe?g|bmp)$/i.test(p)).length;
  return pictures === paths.length ? "images" : pictures ? "files" : "stacks";
}
