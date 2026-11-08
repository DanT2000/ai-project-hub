import { normPath } from './sessions';

// Pinned projects are folder paths in the order they stand at the top of the project
// list. Paths compare the way the file system does: any letter case on Windows.

const has = (list: readonly string[], folder: string) => list.some(f => normPath(f) === normPath(folder));

export function isPinned(pins: readonly string[], folder: string): boolean {
  return has(pins, folder);
}

/** Adds the folders that are not pinned yet to the end of the list. */
export function pin(pins: readonly string[], folders: readonly string[]): string[] {
  const added: string[] = [];
  for (const f of folders) if (!has(pins, f) && !has(added, f)) added.push(f);
  return [...pins, ...added];
}

export function unpin(pins: readonly string[], folders: readonly string[]): string[] {
  return pins.filter(p => !has(folders, p));
}

/**
 * The list after `moved` is dropped on the pinned `target`: the dragged folders take its
 * place, which is after it when they come from above and before it otherwise. Unpinned
 * folders get pinned there. A drop on a folder that is not pinned changes nothing.
 */
export function dropOnPinned(pins: readonly string[], moved: readonly string[], target: string): string[] {
  const at = (folder: string) => pins.findIndex(p => normPath(p) === normPath(folder));
  const dragged = moved.filter(f => normPath(f) !== normPath(target));
  if (at(target) < 0 || dragged.length === 0) return [...pins];
  // already pinned folders keep their order and spelling; newly pinned ones follow them
  const pinnedOnes = pins.filter(p => has(dragged, p));
  const newOnes = pin([], dragged.filter(f => !has(pins, f)));
  const fromAbove = pinnedOnes.length > 0 && at(pinnedOnes[0]) < at(target);
  const rest = pins.filter(p => !has(dragged, p));
  const insertAt = rest.findIndex(p => normPath(p) === normPath(target)) + (fromAbove ? 1 : 0);
  return [...rest.slice(0, insertAt), ...pinnedOnes, ...newOnes, ...rest.slice(insertAt)];
}
