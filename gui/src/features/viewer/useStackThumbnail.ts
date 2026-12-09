import { useEffect } from "react";
import { api } from "@/api/client";
import type { StackMeta } from "@/api/types";
import { THUMB_SIZE, requestThumb } from "@/lib/thumbs";

/** Wait this long after a stack opens, so its picture never delays the first plane. */
const AFTER_MS = 1500;

/** Asks for a small picture of the open stack (its first channel's projection) ahead of the
    others, once per stack: the server already holds the open stack, so this reads no file. */
export function useStackThumbnail(meta: StackMeta): void {
  useEffect(() => {
    const timer = window.setTimeout(() => requestThumb(meta.path, api.thumbUrl(meta.path, 0, 2 * THUMB_SIZE), true), AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [meta.path]);
}
