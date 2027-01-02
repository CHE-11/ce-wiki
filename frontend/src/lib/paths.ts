import { normalizePath } from "./tree";
import type { ImportUpdate } from "./workbench-client";

const WINDOWS = typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);

/** Matches the backend's `index::project_key`: forward slashes, lowercased on Windows. */
export function projectKey(path: string) {
  if (typeof path !== "string") {
    return "";
  }
  const slashed = path.replaceAll("\\", "/").replace(/\/+$/, "");
  return WINDOWS ? slashed.toLowerCase() : slashed;
}

export function sameProject(left: string, right: string) {
  return projectKey(left) === projectKey(right);
}

export function separatorOf(path: string) {
  return path.includes("\\") ? "\\" : "/";
}

/** Joins a project folder and a forward-slash relative path using the folder's separator. */
export function joinPath(root: string, relative: string) {
  if (!relative) {
    return root;
  }
  const separator = separatorOf(root);
  const tail = relative.replaceAll("/", separator).replaceAll("\\", separator);
  return root.endsWith(separator) ? `${root}${tail}` : `${root}${separator}${tail}`;
}

/** A null result drops the deleted file or any descendant of a deleted folder. */
export function removedPaths(target: string) {
  const key = projectKey(target);
  return (path: string) => {
    const candidate = projectKey(path);
    return candidate === key || candidate.startsWith(key + "/") ? null : path;
  };
}

export type PathMove = { from: string; to: string };
export type MoveProgress = { checked: number; notes: number } | "renaming" | "refreshing";
export type MoveOpenFiles = (
  moves: PathMove[],
  apply: (updates: ImportUpdate[]) => Promise<unknown>,
  onProgress?: (progress: MoveProgress) => void,
) => Promise<void>;

/** Match original names so swaps don't cascade. Apply child changes before their parents. */
export function movedPaths(moves: PathMove[], checkClosed: (path: string) => void, root?: string) {
  const sources = new Set(moves.map(move => projectKey(move.from)));
  for (const { to } of moves) {
    if (!sources.has(projectKey(to))) checkClosed(to);
  }
  const full = (path: string) => root ? joinPath(root, path) : path;
  const changes = moves.map(({ from, to }) => ({ key: projectKey(full(from)), from: full(from), to: full(to) }))
    .sort((a, b) => b.from.length - a.from.length);
  return (path: string) => {
    const key = projectKey(path);
    let next = path;
    for (const { key: source, from, to } of changes) {
      if (key === source || key.startsWith(source + "/")) next = to + next.slice(from.length);
    }
    return next;
  };
}

export function isAbsolutePath(path: string) {
  return path.startsWith("\\\\") || path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
}

export function filePath(root: string, path: string) {
  return isAbsolutePath(path) ? path : joinPath(root, path);
}

/** Forward-slash path of `path` inside `root`, or null when it is outside. */
export function relativeTo(root: string, path: string) {
  if (typeof root !== "string" || typeof path !== "string" || !root || !path) {
    return null;
  }
  const base = normalizePath(root);
  const full = normalizePath(path);
  if (!base || !full) {
    return null;
  }
  if (full === base) {
    return "";
  }
  if (!full.startsWith(`${base}\\`)) {
    return null;
  }
  return path
    .slice(root.replace(/[\\/]+$/, "").length + 1)
    .replaceAll("\\", "/");
}

export function fileName(path: string) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function dirName(path: string) {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index < 0 ? "" : path.slice(0, index);
}

export function extension(path: string) {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "avif"]);

export function isImagePath(path: string) {
  return IMAGE_EXTENSIONS.has(extension(path));
}

export function isPdfPath(path: string) {
  return extension(path) === "pdf";
}
