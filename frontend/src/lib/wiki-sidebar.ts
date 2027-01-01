import { dirName } from "./paths";
import { isVaultNote } from "./wiki-links";

export function explorerFileLabel(name: string) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return { name, extension: "" };
  return {
    name: name.slice(0, dot),
    extension: isVaultNote(name) ? "" : name.slice(dot + 1).toUpperCase(),
  };
}

/** Use the vault's note index so collapsed folders count their descendants too. */
export function folderNoteCounts(notes: readonly { path: string }[], isHidden?: (path: string) => boolean) {
  const counts = new Map<string, number>();
  for (const { path } of notes) {
    if (isHidden?.(path)) continue;
    for (let folder = dirName(path); folder; folder = dirName(folder)) {
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  }
  return counts;
}
