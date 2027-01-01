import { type MoveOpenFiles, fileName, joinPath, movedPaths, projectKey } from "../../../lib/paths";
import { messageOf } from "../../../lib/tree";
import { type ImportUpdate, renameProjectPath, statPath } from "../../../lib/workbench-client";

export type BatchFile = { rootProject: string; relativePath: string; isFolder: boolean };

function suffix(name: string, count: number) {
  const dot = name.lastIndexOf(".");
  const split = dot > 0 ? dot : name.length;
  return name.slice(0, split) + "_" + count + name.slice(split);
}

export async function batchRename(files: BatchFile[], text: string, moveOpenFiles?: MoveOpenFiles) {
  const names = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (names.length !== files.length || !files.length) {
    throw new Error('Expected ' + files.length + ' names, found ' + names.length + '.');
  }
  for (const name of names) {
    if (/[\\/:<>"|?*\x00-\x1f]|\.$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) {
      throw new Error('Invalid name “' + name + '”. Enter a file or folder name without a path.');
    }
  }

  const sources = new Set<string>();
  const taken = new Set<string>();
  const steps = [];
  for (const [index, { rootProject: root, relativePath: from, isFolder }] of files.entries()) {
    if (!root || !from) throw new Error("The project has changed.");
    const info = await statPath(root, from);
    if (!info.exists || info.folder !== isFolder) throw new Error(from + " is no longer a " + (isFolder ? "folder." : "file."));
    const key = projectKey(joinPath(root, from));
    if (sources.has(key)) throw new Error("Duplicate item in the selection.");
    sources.add(key);
    if (names[index] === fileName(from)) taken.add(key);
    else steps.push({ root, from, isFolder, name: names[index], folder: from.slice(0, from.lastIndexOf("/") + 1) });
  }

  // Reserve unchanged names first. Other sources can be reused, including in cycles.
  const levels = new Map<number, { root: string; from: string; to: string; temp: string }[]>();
  for (const { root, from, name, folder, isFolder } of steps) {
    let to = folder + name;
    for (let count = 1; ; count++) {
      const key = projectKey(joinPath(root, to));
      if (!taken.has(key) && (sources.has(key) || !(await statPath(root, to)).exists)) {
        taken.add(key);
        break;
      }
      if (count >= 1000) throw new Error("No available name for " + name);
      to = folder + (isFolder ? name + "_" + count : suffix(name, count));
    }
    const temp = folder + ".batch-rename-" + crypto.randomUUID();
    const depth = projectKey(joinPath(root, from)).split("/").length;
    const plan = levels.get(depth) ?? [];
    plan.push({ root, from, to, temp });
    levels.set(depth, plan);
  }

  const plans = [...levels].sort(([a], [b]) => b - a).map(([, plan]) => plan);
  if (moveOpenFiles) {
    const changes = plans.flat().map(({ from, to }) => ({ from, to }));
    return moveOpenFiles(changes, apply);
  }
  return apply();

  async function apply(updates: ImportUpdate[] = []) {
    const history: { root: string; from: string; to: string }[] = [];
    async function move(root: string, from: string, to: string, edits?: ImportUpdate[]) {
      await renameProjectPath(root, from, to, edits);
      history.push({ root, from, to });
    }
    try {
      // Finish child swaps before moving their parent. Rollback restores parents first.
      // Commit the link edits with the very last rename. Until then the last
      // source (and its descendants) still lives under its temporary name.
      const last = plans.at(-1)?.at(-1);
      const staged = movedPaths(plans.flat().map(step => ({
        from: step.from, to: step === last ? step.temp : step.to,
      })), () => {});
      for (const plan of plans) {
        for (const { root, from, temp } of plan) await move(root, from, temp);
        for (const step of plan) {
          const edits = step === last ? updates.map(edit => ({ ...edit, path: staged(edit.path) })) : undefined;
          await move(step.root, step.temp, step.to, edits);
        }
      }
    } catch (error) {
      const failures = [];
      // Rollback calls move too, so iterate a snapshot of the completed steps.
      for (const { root, from, to } of history.slice().reverse()) {
        try {
          await move(root, to, from);
        } catch (cause) {
          failures.push(joinPath(root, to) + " → " + from + " (" + messageOf(cause) + ")");
        }
      }
      if (failures.length) throw new Error(messageOf(error) + " Could not restore " + failures.join(", "));
      throw error;
    }
  }
}
