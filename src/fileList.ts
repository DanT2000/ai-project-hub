export interface Entry {
  name: string;
  isDir: boolean;
}

/**
 * Names hidden by the `files.exclude` setting, the way the Explorer hides them.
 * Only exact names (`name` or `** /name`) are understood; wildcard patterns are ignored.
 */
export function hiddenNames(exclude: Record<string, unknown> | undefined): Set<string> {
  const names = new Set<string>();
  for (const [pattern, on] of Object.entries(exclude ?? {})) {
    if (on !== true) continue;
    const name = pattern.replace(/^\*\*\//, '');
    if (!/[*?{}[\]/]/.test(name)) names.add(name);
  }
  return names;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Folders first, then natural name order, like the Explorer. */
export function sortEntries<T extends Entry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => (a.isDir === b.isDir ? collator.compare(a.name, b.name) : a.isDir ? -1 : 1));
}
