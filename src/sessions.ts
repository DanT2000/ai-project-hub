import * as fs from 'fs';
import * as path from 'path';

export interface SessionFile {
  id: string;
  file: string;
  mtime: Date;
}

export interface SessionMeta {
  title?: string;
}

const SESSION_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;
const HEAD_BYTES = 64 * 1024;
/** How far into a chat file to look for its working directory; pasted text can push it far down. */
const CWD_SEARCH_BYTES = 8 * 1024 * 1024;
const CWD_CHUNK_BYTES = 256 * 1024;
const TAIL_BYTES = 256 * 1024;
const PROMPT_TITLE_MAX = 80;

/** Claude Code names a project's chat folder after its absolute path with every non-alphanumeric char turned into '-'. */
export function slugFor(folder: string): string {
  return folder.replace(/[^A-Za-z0-9]/g, '-');
}

/** A path in a form that compares equal for the same folder (case-insensitive on Windows). */
export function normPath(p: string): string {
  const r = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

export function samePath(a: string, b: string): boolean {
  return normPath(a) === normPath(b);
}

export interface AnySession {
  file: string;
  mtime: Date;
  cwd?: string;
}

/** The chat files of every project in Claude's data folder. */
export function chatFilePaths(dataDir: string): string[] {
  const projectsDir = path.join(dataDir, 'projects');
  let dirs: string[];
  try {
    dirs = fs.readdirSync(projectsDir);
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const d of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(path.join(projectsDir, d));
    } catch {
      continue;
    }
    for (const name of names) if (SESSION_FILE.test(name)) files.push(path.join(projectsDir, d, name));
  }
  return files;
}

/** Every chat of every project, with the folder it was started in. */
export function listAllSessions(dataDir: string): AnySession[] {
  const result: AnySession[] = [];
  for (const file of chatFilePaths(dataDir)) {
    try {
      result.push({ file, mtime: fs.statSync(file).mtime, cwd: readSessionCwd(file) });
    } catch {
      // file vanished between readdir and stat
    }
  }
  return result;
}

/** All chat folders of a project: the drive letter may be stored in either case, so matching is case-insensitive. */
export function sessionDirsFor(dataDir: string, folder: string): string[] {
  const projectsDir = path.join(dataDir, 'projects');
  const wanted = slugFor(folder).toLowerCase();
  let names: string[];
  try {
    names = fs.readdirSync(projectsDir);
  } catch {
    return [];
  }
  return names.filter(n => n.toLowerCase() === wanted).map(n => path.join(projectsDir, n));
}

/**
 * Chat files of a project, newest first; titles are read lazily.
 * Paths of equal length made of non-ASCII letters share one slug, so each chat's
 * recorded working directory decides which project it belongs to.
 */
export function listSessionFiles(dataDir: string, folder: string): SessionFile[] {
  const result: SessionFile[] = [];
  for (const dir of sessionDirsFor(dataDir, folder)) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    const chats = names
      .filter(name => SESSION_FILE.test(name))
      .map(name => ({ name, file: path.join(dir, name), cwd: readSessionCwd(path.join(dir, name)) }));
    // a chat without a readable cwd belongs here only if no other project shares this slug folder
    const shared = chats.some(c => c.cwd && !samePath(c.cwd, folder));
    for (const c of chats) {
      if (c.cwd ? !samePath(c.cwd, folder) : shared) continue;
      try {
        result.push({ id: c.name.slice(0, -'.jsonl'.length), file: c.file, mtime: fs.statSync(c.file).mtime });
      } catch {
        // file vanished between readdir and stat
      }
    }
  }
  return result.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
}

function cwdOf(line: Buffer): string | undefined {
  if (line.indexOf('"cwd"') === -1) return undefined;
  const cwd = tryParse(line.toString('utf8'))?.cwd;
  return typeof cwd === 'string' && cwd ? cwd : undefined;
}

/**
 * Working directory the chat was started in, from its first record that has one.
 * Reads whole lines in chunks: a record with pasted text can be hundreds of KB long.
 */
export function readSessionCwd(file: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const chunk = Buffer.alloc(CWD_CHUNK_BYTES);
    let carry = Buffer.alloc(0);
    for (let pos = 0; pos < CWD_SEARCH_BYTES; ) {
      const n = fs.readSync(fd, chunk, 0, CWD_CHUNK_BYTES, pos);
      if (n === 0) return cwdOf(carry);
      pos += n;
      const data = Buffer.concat([carry, chunk.subarray(0, n)]);
      let start = 0;
      for (let nl = data.indexOf(0x0a); nl !== -1; nl = data.indexOf(0x0a, start)) {
        const cwd = cwdOf(data.subarray(start, nl));
        if (cwd) return cwd;
        start = nl + 1;
      }
      carry = data.subarray(start);
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function tryParse(line: string): any {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/** The text a chat record shows as a title: a real prompt typed by the user, on one line. */
export function promptText(rec: any): string | undefined {
  if (rec?.type !== 'user' || rec.isMeta) return undefined;
  const content = rec.message?.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.find((c: any) => c?.type === 'text' && typeof c.text === 'string')?.text
        : undefined;
  const trimmed = text?.trim();
  if (!trimmed || trimmed.startsWith('<')) return undefined;
  const oneLine = trimmed.replace(/\s+/g, ' ');
  return oneLine.length > PROMPT_TITLE_MAX ? oneLine.slice(0, PROMPT_TITLE_MAX - 1) + '…' : oneLine;
}

/** Title = last custom-title (rename), else last ai-title, else the first real user prompt. */
export function parseSessionMeta(head: string, tail: string): SessionMeta {
  let custom: string | undefined;
  let ai: string | undefined;
  let prompt: string | undefined;
  for (const chunk of [head, tail]) {
    for (const line of chunk.split('\n')) {
      if (!line.startsWith('{')) continue;
      const rec = tryParse(line);
      if (!rec) continue;
      if (rec.type === 'custom-title' && rec.customTitle) custom = String(rec.customTitle);
      else if (rec.type === 'ai-title' && rec.aiTitle) ai = String(rec.aiTitle);
      else if (!prompt) prompt = promptText(rec);
    }
  }
  return { title: custom ?? ai ?? prompt };
}

/** Reads only the head and tail of a (possibly huge) chat file. */
export function readSessionTitle(file: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const read = (start: number, len: number) => {
      const buf = Buffer.alloc(len);
      const n = fs.readSync(fd!, buf, 0, len, start);
      return buf.subarray(0, n).toString('utf8');
    };
    const head = read(0, Math.min(HEAD_BYTES, size));
    const tail = size > HEAD_BYTES ? read(Math.max(HEAD_BYTES, size - TAIL_BYTES), Math.min(TAIL_BYTES, size - HEAD_BYTES)) : '';
    return parseSessionMeta(head, tail).title;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
