export const FOLDER_COLOR_COUNT = 12;

/** Space neighboring branches a golden angle apart, keeping the theme's lightness and chroma. */
export function folderBackgroundStyle(branch: number) {
  const hue = (265 + branch * 137.508) % 360;
  return { "--tree-folder": `oklch(from var(--tree-folder-8) l c ${hue})` };
}

/** Share one background per top-level folder across all its files and subfolders. */
export function createFolderBackgrounds(roots: readonly { kind: string; relativePath: string }[]) {
  const styles = new Map<string, ReturnType<typeof folderBackgroundStyle>>();
  for (const root of roots) {
    if (root.kind === "folder") styles.set(root.relativePath, folderBackgroundStyle(styles.size));
  }
  return (path: string) => styles.get(path.split("/", 1)[0]);
}

export function treeIndentStyle(depth: number, appearance?: { folderLines: boolean; iconSize: number }, padding = "var(--explorer-padding)") {
  const indent = `${depth} * var(--explorer-indent)`;
  const spacing = {
    "--tree-indent": `calc(${indent})`,
    paddingLeft: `calc(${padding} + var(--tree-indent))`,
  };
  if (!appearance?.folderLines || depth === 0) return spacing;

  // Start under the parent chevron and paint one guide per ancestor, even in virtualized search rows.
  return {
    ...spacing,
    backgroundImage: "repeating-linear-gradient(to right, var(--color-zinc-700) 0 1px, transparent 1px var(--explorer-indent))",
    backgroundPosition: `calc(${padding} + ${Math.floor(appearance.iconSize / 2)}px) 0`,
    backgroundSize: "var(--tree-indent) 100%",
    backgroundRepeat: "no-repeat",
  };
}

/** Keep a folder's color stable when sorting, filtering or expanding its children. */
export function folderPathColor(path: string) {
  let hash = 0;
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) >>> 0;
  return `var(--tree-folder-${hash % FOLDER_COLOR_COUNT})`;
}
