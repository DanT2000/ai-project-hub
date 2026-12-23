import * as fs from 'fs';
import * as path from 'path';
import { chatFilePaths, promptText } from './sessions';
import { codexId, codexMessageTexts, listCodexSessions } from './codex';
import { ChatProvider } from './chatSources';

// Search across the chats of every project. Chat files hold mostly tool output (gigabytes
// in all), so the words of the conversation itself are kept in an index that is read once
// and then only caught up with what each chat file has gained since.

/** Bumped whenever the stored form changes; an index of another version is rebuilt. */
const INDEX_VERSION = 2;
const READ_CHUNK = 1024 * 1024;
/** A pasted log is not what a chat is remembered by; long messages keep only their start. */
const MESSAGE_MAX = 10_000;
const SNIPPET_BEFORE = 40;
const SNIPPET_AFTER = 80;

export interface IndexedChat {
  file: string;
  id: string;
  provider?: ChatProvider;
  /** Bytes read so far: up to the end of the last complete line. */
  size: number;
  mtimeMs: number;
  cwd?: string;
  customTitle?: string;
  aiTitle?: string;
  /** The first prompt, for chats Claude has not given a title. */
  prompt?: string;
  /** What the user and Claude wrote to each other, without tool calls, their output or thinking. */
  text: string;
}

export interface SearchHit {
  chat: IndexedChat;
  /** The conversation around the first word found, when it was found there and not only in the title. */
  snippet?: string;
}

export function blankEntry(file: string): IndexedChat {
  return { file, id: codexId(file) ?? path.basename(file, '.jsonl'), provider: codexId(file) && path.basename(file).startsWith('rollout-') ? 'codex' : 'claude', size: 0, mtimeMs: 0, text: '' };
}

export function chatTitle(chat: IndexedChat): string | undefined {
  return chat.customTitle ?? chat.aiTitle ?? chat.prompt;
}

// lines worth parsing; the rest, mostly tool output, is skipped without decoding
const MARKERS = ['"type":"user"', '"type":"assistant"', '"type":"ai-title"', '"type":"custom-title"'].map(m =>
  Buffer.from(m),
);
const TOOL_RESULT = Buffer.from('"tool_use_id"');
const CWD = Buffer.from('"cwd"');

/** Text the user typed or Claude answered; tags like <system-reminder> or <ide_selection> are not. */
function messageTexts(content: unknown): string[] {
  const parts =
    typeof content === 'string'
      ? [content]
      : Array.isArray(content)
        ? content.filter(c => c?.type === 'text' && typeof c.text === 'string').map(c => c.text as string)
        : [];
  return parts
    .map(t => t.trim())
    .filter(t => t && !t.startsWith('<'))
    .map(t => (t.length > MESSAGE_MAX ? t.slice(0, MESSAGE_MAX) : t));
}

function absorbLine(chat: IndexedChat, line: Buffer): void {
  if (chat.provider === 'codex') {
    // Only actual conversation messages; tool output, reasoning and injected context stay out.
    if (line.indexOf('"response_item"') === -1) return;
    try {
      const rec = JSON.parse(line.toString('utf8'));
      const message = codexMessageTexts(rec);
      if (!message) return;
      for (const text of message.texts.map(t => t.slice(0, MESSAGE_MAX))) {
        if (message.role === 'user') chat.prompt ??= text.replace(/\s+/g, ' ').slice(0, 80);
        chat.text += (chat.text ? '\n' : '') + text;
      }
    } catch { /* Partial or malformed record. */ }
    return;
  }
  const needCwd = !chat.cwd && line.indexOf(CWD) !== -1;
  if (!needCwd && (!MARKERS.some(m => line.indexOf(m) !== -1) || line.indexOf(TOOL_RESULT) !== -1)) return;
  let rec: any;
  try {
    rec = JSON.parse(line.toString('utf8'));
  } catch {
    return;
  }
  if (!chat.cwd && typeof rec?.cwd === 'string' && rec.cwd) chat.cwd = rec.cwd;
  if (rec?.type === 'custom-title' && rec.customTitle) chat.customTitle = String(rec.customTitle);
  else if (rec?.type === 'ai-title' && rec.aiTitle) chat.aiTitle = String(rec.aiTitle);
  else if ((rec?.type === 'user' || rec?.type === 'assistant') && !rec.isSidechain && !rec.isMeta) {
    if (rec.type === 'user') chat.prompt ??= promptText(rec);
    for (const t of messageTexts(rec.message?.content)) chat.text += (chat.text ? '\n' : '') + t;
  }
}

/**
 * Reads what the chat file gained since the last time: whole lines only, as Claude may be
 * in the middle of writing one. A file that got shorter is read again from the start.
 * Returns whether anything changed.
 */
export async function catchUp(chat: IndexedChat): Promise<boolean> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(chat.file);
  } catch {
    return false;
  }
  chat.mtimeMs = stat.mtimeMs;
  if (stat.size === chat.size) return false;
  const restart = stat.size < chat.size;
  if (restart) Object.assign(chat, blankEntry(chat.file), { mtimeMs: stat.mtimeMs });
  const before = chat.size;
  const handle = await fs.promises.open(chat.file, 'r');
  try {
    const chunk = Buffer.alloc(READ_CHUNK);
    let carry = Buffer.alloc(0);
    for (let pos = chat.size; ; ) {
      const { bytesRead } = await handle.read(chunk, 0, READ_CHUNK, pos);
      if (bytesRead === 0) break;
      pos += bytesRead;
      const data = carry.length ? Buffer.concat([carry, chunk.subarray(0, bytesRead)]) : chunk.subarray(0, bytesRead);
      let start = 0;
      for (let nl = data.indexOf(0x0a); nl !== -1; nl = data.indexOf(0x0a, start)) {
        absorbLine(chat, data.subarray(start, nl));
        start = nl + 1;
      }
      chat.size = pos - (data.length - start);
      // the chunk buffer is reused, so an unfinished line is copied out of it
      carry = Buffer.from(data.subarray(start));
    }
  } finally {
    await handle.close();
  }
  return restart || chat.size !== before;
}

function mtimeOf(file: string): number {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * The index for the chats on disk now: known chats are caught up, new ones read, deleted
 * ones dropped. Newest chats go first, so they can be searched while the rest is read.
 */
export async function updateIndex(
  dataDir: string,
  previous: readonly IndexedChat[],
  onProgress?: (done: number, total: number, chats: IndexedChat[]) => void,
  codexDir?: string,
): Promise<IndexedChat[]> {
  const known = new Map(previous.map(c => [c.file, c]));
  const codex = codexDir ? listCodexSessions(codexDir) : [];
  const chats = [...chatFilePaths(dataDir), ...codex.map(s => s.file)]
    .map(file => ({ chat: known.get(file) ?? blankEntry(file), mtime: mtimeOf(file) }))
    .sort((a, b) => b.mtime - a.mtime)
    .map(c => c.chat);
  const codexByFile = new Map(codex.map(s => [s.file, s]));
  for (let i = 0; i < chats.length; i++) {
    await catchUp(chats[i]);
    const meta = codexByFile.get(chats[i].file);
    if (meta) { chats[i].cwd = meta.cwd; chats[i].aiTitle = meta.title; }
    onProgress?.(i + 1, chats.length, chats);
  }
  return chats;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A word to look for in any letter case, with "е" and "ё" taken as the same letter. */
function wordPattern(word: string): RegExp {
  return new RegExp(escapeRegExp(word.toLowerCase()).replace(/[её]/g, '[её]'), 'iu');
}

/**
 * Chats that have every word of the query somewhere in their title, project or
 * conversation, a part of a word included; newest first. An empty query lists all.
 */
export function searchChats(
  chats: readonly IndexedChat[],
  query: string,
  projectLabel: (cwd?: string) => string,
): SearchHit[] {
  const patterns = query.split(/\s+/).filter(Boolean).map(wordPattern);
  const hits: SearchHit[] = [];
  for (const chat of [...chats].sort((a, b) => b.mtimeMs - a.mtimeMs)) {
    const title = chatTitle(chat) ?? '';
    const project = projectLabel(chat.cwd);
    if (!patterns.every(p => p.test(title) || p.test(project) || p.test(chat.text))) continue;
    let around: string | undefined;
    for (const p of patterns) {
      const m = p.exec(chat.text);
      if (m) {
        around = snippet(chat.text, m.index, m[0].length);
        break;
      }
    }
    hits.push({ chat, snippet: around });
  }
  return hits;
}

/** The text around a match on one line, with "…" where it was cut. */
export function snippet(text: string, at: number, length: number): string {
  const start = Math.max(0, at - SNIPPET_BEFORE);
  const end = Math.min(text.length, at + length + SNIPPET_AFTER);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

export function loadIndex(file: string): IndexedChat[] {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data?.version === INDEX_VERSION && Array.isArray(data.chats) ? data.chats : [];
  } catch {
    return [];
  }
}

/** Written to a temporary file first: another window may be reading the index at the same time. */
export function saveIndex(file: string, chats: readonly IndexedChat[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ version: INDEX_VERSION, chats }));
  fs.renameSync(temp, file);
}
