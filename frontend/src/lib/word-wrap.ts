import type { EditorSettings } from "../../../types/git";
import { matches, patterns } from "./file-globs";

type WrapSettings = Pick<EditorSettings, "wordWrap" | "wrapGlobs" | "noWrapGlobs">;

function fileRule(path: string) {
  const name = path.split(/[\\/]/).pop()!.toLowerCase();
  const dot = name.lastIndexOf(".");
  const rule = dot > 0 && dot < name.length - 1 ? "*" + name.slice(dot) : name;
  return { name, rule };
}

export function wrapsFile(settings: WrapSettings, path: string) {
  const { name, rule } = fileRule(path);
  const wrap = patterns(settings.wrapGlobs.toLowerCase());
  const noWrap = patterns(settings.noWrapGlobs.toLowerCase());
  // A command-generated rule must override even a matching wildcard in the opposite list.
  if (noWrap.includes(rule)) return false;
  if (wrap.includes(rule)) return true;
  if (noWrap.some(pattern => matches(pattern, name))) return false;
  return wrap.some(pattern => matches(pattern, name)) || settings.wordWrap;
}
