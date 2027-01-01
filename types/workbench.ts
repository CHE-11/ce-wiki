export type TextEncoding = "utf-8" | "utf-8-bom" | "utf-16le" | "utf-16be" | "windows-1252";
export type LineEnding = "lf" | "crlf";

export interface TextFile {
  path: string;
  text: string;
  encoding: TextEncoding;
  eol: LineEnding;
  createdMs?: number | null;
  mtimeMs: number;
  size: number;
  /** NUL bytes were found. `text` is empty. */
  binary: boolean;
  /** Larger than the editor limit. `text` is empty. */
  tooLarge: boolean;
}

export interface WriteResult {
  mtimeMs: number;
  size: number;
  /** The file changed on disk after the expected time. Nothing was written. */
  conflict: boolean;
}

export interface BinaryFile {
  path: string;
  base64: string;
  mime: string;
  size: number;
}

export interface FileStat {
  exists: boolean;
  folder: boolean;
  mtimeMs: number;
  size: number;
}

export interface IndexStatus {
  /** Lowercased with forward slashes on Windows. Compare with `projectKey`. */
  project: string;
  ready: boolean;
  count: number;
  truncated: boolean;
  startedAtMs?: number | null;
  lastIndexedAtMs?: number | null;
  durationMs?: number | null;
  currentFile?: string | null;
}

/** A file or directory from `@` mention search. */
export interface MentionHit {
  path: string;
  score: number;
  /** Character indices in `path` that matched. */
  indices: number[];
  folder: boolean;
}

/** Which paths `@` mention search lists. */
export type MentionKind = "all" | "files" | "folders";

export interface SearchOptions {
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  /** Comma-separated globs. */
  include: string;
  exclude: string;
}

export interface FsChanged {
  project: string;
  /** Project-relative, forward slashes. */
  paths: string[];
  /** Too many paths changed to list. Refresh everything. */
  overflow: boolean;
  /** HEAD, the index, or a ref changed. */
  git: boolean;
}

/** `project` lives in `.ce-ade/skills`. The shared library lives in the settings skills folder. */
export type SkillScope = "project" | "library";

/** One skill folder. `name` and `description` come from its SKILL.md front matter. */
export interface SkillEntry {
  scope: SkillScope;
  /** Slash-separated path relative to this scope's skills folder. */
  folder: string;
  /** Absolute path of the skill folder. */
  path: string;
  name: string;
  description: string;
  creator: string | null;
  importSource: string | null;
  userCreated: boolean;
  enabled: boolean;
  hasSkillFile: boolean;
  error: string | null;
  urls?: string[];
  startedAtMs?: number | null;
}
