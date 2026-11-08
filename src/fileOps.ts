import * as path from 'path';

const ILLEGAL = /[<>:"/\\|?*\x00-\x1f]/;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Why a file or folder name cannot be used, or undefined when it is fine. */
export function nameProblem(raw: string): string | undefined {
  const name = raw.trim();
  if (!name) return 'Введите название';
  if (ILLEGAL.test(name)) return 'Недопустимые символы: < > : " / \\ | ? *';
  if (name === '.' || name === '..') return 'Такое название использовать нельзя';
  if (name.endsWith('.')) return 'Название не может заканчиваться точкой';
  if (WINDOWS_DEVICE.test(name)) return 'Это имя зарезервировано Windows';
  return undefined;
}

export interface Transfer {
  from: string;
  to: string;
}

const key = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
const isInside = (child: string, parent: string) => key(child).startsWith(key(parent) + path.sep);

/** Two names that refer to the same file in this file system (Windows ignores case). */
export function sameName(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Selected paths without those that sit inside another selected path. */
export function outermost(paths: readonly string[]): string[] {
  return paths.filter(s => !paths.some(other => other !== s && isInside(s, other)));
}

/**
 * Where each dragged item lands in `targetDir`. Skips items already there, a folder
 * dropped on itself or into its own subtree, and items nested in another dragged item.
 */
export function planTransfer(sources: readonly string[], targetDir: string): Transfer[] {
  return outermost(sources)
    .filter(s => key(path.dirname(s)) !== key(targetDir))
    .filter(s => key(s) !== key(targetDir) && !isInside(targetDir, s))
    .map(s => ({ from: s, to: path.join(targetDir, path.basename(s)) }));
}

/**
 * A name for a pasted copy that does not collide with `taken`:
 * "report.docx" → "report (копия).docx" → "report (копия 2).docx".
 */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const norm = (n: string) => (process.platform === 'win32' ? n.toLowerCase() : n);
  const used = new Set([...taken].map(norm));
  if (!used.has(norm(name))) return name;
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let i = 1; ; i++) {
    const candidate = `${stem} (копия${i === 1 ? '' : ` ${i}`})${ext}`;
    if (!used.has(norm(candidate))) return candidate;
  }
}

/** The part of a name a rename box preselects: everything before the last extension. */
export function renameSelection(name: string): [number, number] {
  const dot = name.lastIndexOf('.');
  return [0, dot > 0 ? dot : name.length];
}

/**
 * VS Code builds the URI of a file dropped from outside (Windows Explorer, Telegram) with
 * `Uri.parse("C:\\…")`, which reads the drive letter as the scheme and the rest as the path,
 * or as a fragment after a "#". Returns the Windows path such a URI stands for.
 */
export function driveLetterPath(uri: { scheme: string; path: string; fragment: string }): string | undefined {
  if (!/^[a-z]$/i.test(uri.scheme)) return undefined;
  return `${uri.scheme}:${uri.path}${uri.fragment ? `#${uri.fragment}` : ''}`;
}
