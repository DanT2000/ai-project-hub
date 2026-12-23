import * as fs from 'fs';
import * as path from 'path';
import { normPath } from './sessions';
import { listAllSessions } from './chatSources';

/**
 * - `code`: a software project (git, package.json, …); only its subfolders that
 *   have chats are listed, otherwise src/, node_modules/ and the like would flood the tree.
 * - `group`: holds only folders, like "Work" holding several projects.
 * - `folder`: anything else, e.g. documents; all its subfolders are listed.
 */
export type FolderKind = 'code' | 'group' | 'folder';

export interface ProjectInfo {
  path: string;
  /** Shown name: the folder name, or the path below its parent for chat folders of a code project. */
  name: string;
  /** Path relative to the root folder, e.g. "Work\Inner". */
  label: string;
  kind: FolderKind;
  sessionCount: number;
  lastChat?: Date;
  /** Latest chat in this folder or anywhere below it. */
  lastActivity?: Date;
  hasChildren: boolean;
}

interface FolderChats {
  path: string;
  key: string;
  count: number;
  last: Date;
}

/** Which folders have chats; built once per refresh from all chat files. */
export interface ChatIndex {
  folders: FolderChats[];
}

export function buildChatIndex(dataDir: string, codexDir?: string): ChatIndex {
  const byKey = new Map<string, FolderChats>();
  for (const s of listAllSessions(dataDir, codexDir)) {
    if (!s.cwd) continue;
    const key = normPath(s.cwd);
    const entry = byKey.get(key);
    if (!entry) byKey.set(key, { path: s.cwd, key, count: 1, last: s.mtime });
    else {
      entry.count++;
      if (s.mtime > entry.last) entry.last = s.mtime;
    }
  }
  return { folders: [...byKey.values()] };
}

const SKIP = new Set(['node_modules', '$RECYCLE.BIN', 'System Volume Information']);
const SYSTEM_FILES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);
const CODE_MARKERS = new Set([
  '.git',
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
  'cmakelists.txt',
  'makefile',
  'composer.json',
  'gemfile',
  'platformio.ini',
  'deno.json',
]);
const CODE_EXTENSIONS = ['.sln', '.csproj'];

function readEntries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

const isListedFolder = (e: fs.Dirent) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name);

function kindOf(entries: fs.Dirent[]): FolderKind {
  const lower = entries.map(e => e.name.toLowerCase());
  if (lower.some(n => CODE_MARKERS.has(n) || CODE_EXTENSIONS.some(ext => n.endsWith(ext)))) return 'code';
  const hasFiles = entries.some(e => e.isFile() && !SYSTEM_FILES.has(e.name.toLowerCase()));
  return !hasFiles && entries.some(isListedFolder) ? 'group' : 'folder';
}

const isInside = (key: string, parentKey: string) => key.startsWith(parentKey + path.sep);

function describe(root: string, parent: string, folder: string, index: ChatIndex): ProjectInfo {
  const entries = readEntries(folder);
  const kind = kindOf(entries);
  const key = normPath(folder);
  const own = index.folders.find(f => f.key === key);
  let lastActivity = own?.last;
  let chatsBelow = false;
  for (const f of index.folders) {
    if (!isInside(f.key, key)) continue;
    chatsBelow = true;
    if (!lastActivity || f.last > lastActivity) lastActivity = f.last;
  }
  return {
    path: folder,
    name: path.relative(parent, folder),
    label: path.relative(root, folder),
    kind,
    sessionCount: own?.count ?? 0,
    lastChat: own?.last,
    lastActivity,
    hasChildren: !!own || chatsBelow || (kind !== 'code' && entries.some(isListedFolder)),
  };
}

// the order of the Windows Explorer: any letter case, numbers by value, Latin before Cyrillic
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function byName(a: ProjectInfo, b: ProjectInfo): number {
  return collator.compare(a.name, b.name);
}

function byActivity(a: ProjectInfo, b: ProjectInfo): number {
  if (a.lastActivity && b.lastActivity) return b.lastActivity.getTime() - a.lastActivity.getTime();
  if (a.lastActivity) return -1;
  if (b.lastActivity) return 1;
  return byName(a, b);
}

/** `activity` puts the latest chat first; `name` is the alphabetical order. */
export type ProjectSort = 'activity' | 'name';

/**
 * Projects directly under `parent`. The root and plain folders list all their
 * subfolders; a code project lists the top-most folders below it that have chats.
 */
export function listProjects(
  root: string,
  parent: string,
  index: ChatIndex,
  sort: ProjectSort = 'activity',
): ProjectInfo[] {
  const entries = readEntries(parent);
  if (entries.length === 0) return [];
  let folders: string[];
  if (normPath(parent) !== normPath(root) && kindOf(entries) === 'code') {
    const parentKey = normPath(parent);
    // chats remember folders that may have been deleted or renamed since
    const below = index.folders.filter(f => isInside(f.key, parentKey) && fs.existsSync(f.path));
    folders = below.filter(f => !below.some(g => g !== f && isInside(f.key, g.key))).map(f => f.path);
  } else {
    folders = entries.filter(isListedFolder).map(e => path.join(parent, e.name));
  }
  return folders.map(f => describe(root, parent, f, index)).sort(sort === 'name' ? byName : byActivity);
}

function isDirectory(folder: string): boolean {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The rows above the rest of the list: the project open in this window, then the pinned
 * ones in their order, from any depth, each once and only if it still exists below the root.
 */
export function topProjects(
  root: string,
  current: string | undefined,
  pins: readonly string[],
  index: ChatIndex,
): ProjectInfo[] {
  const rootKey = normPath(root);
  const seen = new Set<string>();
  const shown: ProjectInfo[] = [];
  for (const folder of current ? [current, ...pins] : pins) {
    const key = normPath(folder);
    if (seen.has(key) || !isInside(key, rootKey) || !isDirectory(folder)) continue;
    seen.add(key);
    shown.push(describe(root, path.dirname(folder), folder, index));
  }
  return shown;
}
