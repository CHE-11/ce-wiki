import { normalizeKeybinding } from "./commands";

const SPECIAL_KEYS = new Set([
  "Tab",
  "Enter",
  "Escape",
  "Space",
  "Delete",
  "Backspace",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Backquote",
  "Backslash",
  "Comma",
  "Period",
  "Slash",
  "Equal",
  "Minus",
]);

const MODIFIERS = new Set(["Mod", "Ctrl", "Alt", "Shift"]);

function isKey(key: string) {
  return /^[A-Z0-9]$/.test(key) || /^F([1-9]|1[0-2])$/.test(key) || SPECIAL_KEYS.has(key);
}

/** Why a shortcut cannot be saved. Empty when the binding is usable. */
export function keybindingProblem(binding: string) {
  const normalized = normalizeKeybinding(binding);
  if (!normalized) return "Press a key combination.";
  const parts = normalized.split(" ");
  if (parts.length > 2) return "A shortcut can have two parts.";
  for (const part of parts) {
    const keys = part.split("+");
    const key = keys[keys.length - 1] ?? "";
    if (!key || MODIFIERS.has(key)) return "That shortcut is incomplete.";
    if (!isKey(key)) return "That key is not supported.";
    const mods = keys.slice(0, -1);
    if (mods.some((item) => !MODIFIERS.has(item))) return "That shortcut is incomplete.";
    if (new Set(mods).size !== mods.length) return "That shortcut repeats a modifier.";
  }
  const first = parts[0]?.split("+") ?? [];
  const firstKey = first[first.length - 1] ?? "";
  const firstMods = first.slice(0, -1);
  const functionKey = /^F([1-9]|1[0-2])$/.test(firstKey);
  if (!functionKey && !firstMods.some((item) => item === "Mod" || item === "Ctrl" || item === "Alt")) {
    return "Include Ctrl or Alt so the shortcut does not type into a text field.";
  }
  return null;
}
