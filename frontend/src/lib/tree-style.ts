export const FOLDER_COLOR_COUNT = 12;

/** Keep a folder's color stable when sorting, filtering or expanding its children. */
export function folderPathColor(path: string) {
  let hash = 0;
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) >>> 0;
  return `var(--tree-folder-${hash % FOLDER_COLOR_COUNT})`;
}
