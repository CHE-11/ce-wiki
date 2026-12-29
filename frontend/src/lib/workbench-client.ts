import { invoke } from "@tauri-apps/api/core";
import type { BinaryFile, FileStat, IndexStatus, LineEnding, MentionHit, MentionKind, TextEncoding, TextFile, WriteResult } from "../../../types/workbench";



export function readTextFile(project: string, path: string) {
  return invoke<TextFile>("read_text_file", fileLocation(project, path));
}

function fileLocation(project: string, path: string) {
  return { project, path };
}

export function writeTextFile(request: {
  project: string;
  path: string;
  text: string;
  encoding: TextEncoding;
  eol: LineEnding;
  expectedMtimeMs: number | null;
}) {
  const location = fileLocation(request.project, request.path);
  return invoke<WriteResult>("write_text_file", { ...request, ...location });
}

export function readBinaryFile(project: string, path: string) {
  return invoke<BinaryFile>("read_binary_file", fileLocation(project, path));
}

export function statPath(project: string, path: string) {
  return invoke<FileStat>("stat_path", fileLocation(project, path));
}

/** Whether each path is a folder on this computer. A synced project may be missing here. */
export function foldersPresent(paths: string[]) {
  return invoke<boolean[]>("folders_present", { paths });
}

export function createFile(project: string, path: string) {
  return invoke<FileStat>("create_file", { project, path });
}

export function createFolder(project: string, path: string) {
  return invoke<FileStat>("create_folder", { project, path });
}
export type ImportUpdate = { path: string; before: string; after: string };

export function renameProjectPath(project: string, from: string, to: string, updates?: ImportUpdate[], replace = false) {
  return invoke<FileStat>("rename_project_path", { project, from, to, updates, replace });
}

export function deleteProjectPath(project: string, path: string) {
  return invoke<void>("delete_project_path", { project, path });
}

/** Copies dropped files and folders into a project folder. An empty `folder` is the project root. */
export function importPaths(project: string, folder: string, sources: string[], newName?: string, replace = false) {
  return invoke<string[]>("import_paths", { project, folder, sources, newName, replace });
}

export function indexProject(project: string, force = false) {
  return invoke<IndexStatus>("index_project", { project, force });
}

export function indexStatus(project: string) {
  return invoke<IndexStatus>("index_status", { project });
}

/** Relative paths from the project index. Empty until the index is ready. */
export function indexedFiles(project: string) {
  return invoke<string[]>("indexed_files", { project });
}

/** `@query` searches files and folders. `@/query` sets `foldersOnly` and skips files. */
export function mentionSearch(project: string, query: string, kind: MentionKind, limit: number, recent: string[]) {
  return invoke<MentionHit[]>("mention_search", { project, query, kind, limit, recent });
}

export function watchProject(project: string) {
  return invoke<void>("watch_project", { project });
}

export function unwatchProject(project: string) {
  return invoke<void>("unwatch_project", { project });
}
