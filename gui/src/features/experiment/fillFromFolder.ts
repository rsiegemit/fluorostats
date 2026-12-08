import { api } from "@/api/client";
import { conditionsFromFolders, type Filled } from "./fill";

/** List a data folder and each of its sub-folders, then group them into conditions. */
export async function fillFromFolder(path: string): Promise<Filled> {
  const root = await api.files(path);
  const subs = await Promise.all(root.entries.filter((e) => e.kind === "folder").map((e) => api.files(e.path)));
  return conditionsFromFolders(root, subs);
}
