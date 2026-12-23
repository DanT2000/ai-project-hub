import * as fs from 'fs';
import * as path from 'path';

export const CODEX_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Text shown in the conversation, excluding injected context, tools and analysis. */
export function codexMessageTexts(record: any): { role: string; texts: string[] } | undefined {
  const p = record?.payload;
  if (record?.type !== 'response_item' || p?.type !== 'message' || !['user', 'assistant'].includes(p.role) || p.channel === 'analysis') return undefined;
  const texts = (Array.isArray(p.content) ? p.content : [])
    .filter((c: any) => ['input_text', 'output_text'].includes(c?.type) && typeof c.text === 'string')
    .map((c: any) => c.text.trim() as string)
    .filter((t: string) => t && !t.startsWith('<'));
  return { role: p.role, texts };
}

export interface CodexSession {
  id: string;
  file: string;
  cwd: string;
  mtime: Date;
  title?: string;
  provider: 'codex';
}

/** Active rollouts only: archived chats and spawned agents are not project chats. */
export function codexFiles(home: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(file, depth + 1);
        else if (entry.isFile() && entry.name.startsWith('rollout-') && entry.name.endsWith('.jsonl') && CODEX_ID.test(entry.name.slice(0, -6))) files.push(file);
      }
    } catch { /* Missing or temporarily inaccessible directory. */ }
  };
  walk(path.join(home, 'sessions'), 0);
  return files;
}

export function codexId(file: string): string | undefined {
  return path.basename(file, '.jsonl').match(CODEX_ID)?.[0];
}

/** Read only metadata at the start; never load the whole conversation for the tree. */
const metadataCache = new Map<string, { size: number; mtime: number; meta: any }>();
function metadata(file: string, stat: fs.Stats): any {
  const known = metadataCache.get(file);
  if (known && known.size === stat.size && known.mtime === stat.mtimeMs) return known.meta;
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(Math.min(stat.size, 1024 * 1024));
    const n = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const end = buffer.indexOf(10, 0);
    const record = JSON.parse(buffer.subarray(0, end < 0 ? n : end).toString('utf8'));
    const meta = record.type === 'session_meta' ? record.payload : undefined;
    if (meta) {
      for (const line of buffer.subarray(end + 1, n).toString('utf8').split('\n')) {
        try {
          const message = codexMessageTexts(JSON.parse(line));
          if (message?.role === 'user' && message.texts.length) {
            meta.promptTitle = message.texts[0].replace(/\s+/g, ' ').slice(0, 80);
            break;
          }
        } catch { /* Partial record at the end of the sample. */ }
      }
    }
    if (metadataCache.size > 10000) metadataCache.clear();
    metadataCache.set(file, { size: stat.size, mtime: stat.mtimeMs, meta });
    return meta;
  } catch { return undefined; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

export function codexTitles(home: string): Map<string, string> {
  const titles = new Map<string, string>();
  try {
    for (const line of fs.readFileSync(path.join(home, 'session_index.jsonl'), 'utf8').split('\n')) {
      try {
        const rec = JSON.parse(line);
        if (typeof rec.id === 'string' && typeof rec.thread_name === 'string' && rec.thread_name.trim()) titles.set(rec.id, rec.thread_name);
      } catch { /* An incomplete final line is retried on refresh. */ }
    }
  } catch { /* Older versions do not have a title index. */ }
  return titles;
}

export function listCodexSessions(home: string): CodexSession[] {
  const titles = codexTitles(home);
  const sessions = new Map<string, CodexSession>();
  for (const file of codexFiles(home)) {
    try {
      const stat = fs.statSync(file);
      const meta = metadata(file, stat);
      const id = codexId(file);
      if (!id || meta?.id !== id || typeof meta.cwd !== 'string' || !meta.cwd) continue;
      if ((typeof meta.source === 'object' && meta.source?.subagent) || (typeof meta.thread_source === 'object' && meta.thread_source?.subagent)) continue;
      const session: CodexSession = { id, file, cwd: meta.cwd, mtime: stat.mtime, title: titles.get(id) ?? meta.promptTitle, provider: 'codex' };
      const old = sessions.get(id);
      if (!old || old.mtime < session.mtime) sessions.set(id, session);
    } catch { /* A rollout can disappear while refreshing. */ }
  }
  return [...sessions.values()];
}

/** Resource understood by Codex's custom conversation editor. */
export function codexChatResource(id: string): string {
  if (!CODEX_ID.test(id) || id.length !== 36) throw new Error('Invalid Codex chat ID');
  return `openai-codex://route/local/${id}`;
}

let newChats = 0;

/**
 * Address of a new Codex chat editor. Codex's own `chatgpt.newCodexPanel` always uses
 * `…/extension/panel/new` and allows one editor per address, so a second new chat only
 * showed the first one again; a unique query makes each address distinct.
 */
export function newCodexChatResource(): string {
  newChats += 1;
  return `openai-codex://route/extension/panel/new?hub=${Date.now().toString(36)}${newChats}`;
}
