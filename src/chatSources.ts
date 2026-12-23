import { listAllSessions as claudeSessions, listSessionFiles as claudeFiles, readSessionTitle, samePath } from './sessions';
import { listCodexSessions } from './codex';

export type ChatProvider = 'claude' | 'codex';
export interface ChatSession { id: string; file: string; mtime: Date; title?: string; provider: ChatProvider; }

export function listAllSessions(dataDir: string, codexDir?: string) {
  return [...claudeSessions(dataDir), ...(codexDir ? listCodexSessions(codexDir) : [])];
}

export function listSessionFiles(dataDir: string, folder: string, codexDir?: string): ChatSession[] {
  const claude: ChatSession[] = claudeFiles(dataDir, folder).map(s => ({ ...s, provider: 'claude' }));
  const codex = codexDir ? listCodexSessions(codexDir).filter(s => samePath(s.cwd, folder)) : [];
  return [...claude, ...codex].sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
}

export function sessionTitle(s: ChatSession): string | undefined {
  return s.title ?? (s.provider === 'claude' ? readSessionTitle(s.file) : undefined);
}
