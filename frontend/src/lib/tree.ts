
export function normalizePath(value: string) {
  if (typeof value !== "string") {
    return "";
  }
  return value.replaceAll("/", "\\").replace(/\\+$/g, "").toLowerCase();
}

export function messageOf(error: unknown) {
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Something went wrong.";
}

/** A saved project folder is not on this computer. The projects tree shows that on the name. */
export function missingFolderError(message: string) {
  return /^(folder|project folder|workspace folder) does not exist\b/i.test(message.trim());
}

export function pickedFolderPath(picked: unknown): string | null {
  const value = Array.isArray(picked) ? picked[0] : picked;
  if (typeof value === "string") {
    return normalizePickedPath(value);
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["path", "Path", "folder", "Folder"]) {
      if (typeof record[key] === "string") {
        return normalizePickedPath(record[key]);
      }
    }
  }
  return null;
}

function normalizePickedPath(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (!trimmed.toLowerCase().startsWith("file:")) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    let path = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:/.test(path)) {
      path = path.slice(1).replace(/\//g, "\\");
    }
    return path;
  } catch {
    return trimmed;
  }
}

export function domId(prefix: string, value: string) {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return `${prefix}-${slug || "item"}-${hash.toString(36)}`;
}
