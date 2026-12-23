import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { IndexedChat, chatTitle, loadIndex, saveIndex, searchChats, updateIndex } from './search';
import { normPath } from './sessions';
import { ChatProvider } from './chatSources';
import { formatWhen } from './tree';
import { log } from './log';

const MAX_SHOWN = 100;
/** The index takes tens of megabytes; it is let go a while after the search closes. */
const KEEP_IN_MEMORY_MS = 5 * 60 * 1000;
/** How often the results are redrawn while chats are still being read. */
const REDRAW_MS = 400;
const TITLE = 'Поиск по чатам';
const NEW_WINDOW: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('empty-window'),
  tooltip: 'Открыть в новом окне',
};

interface ChatPick extends vscode.QuickPickItem {
  chat: IndexedChat;
}

export interface ChatSearchOptions {
  indexFile: string;
  dataDir: () => string;
  root: () => string;
  codexDir?: () => string;
  open: (folder: string, sessionId: string, newWindow: boolean, provider?: ChatProvider) => Promise<void>;
}

/** All chats of all projects in one search box, by their words, titles and project names. */
export class ChatSearch {
  private chats?: IndexedChat[];
  private updating?: Promise<void>;
  private forget?: NodeJS.Timeout;
  /** Calling the search again closes the open box only after the new one is shown. */
  private openBoxes = 0;

  constructor(private readonly options: ChatSearchOptions) {}

  /** "Работа › Пекарня" for a project below the root folder, the full path otherwise. */
  private projectLabel = (cwd?: string): string => {
    if (!cwd) return '';
    const root = this.options.root();
    if (!root) return cwd;
    const rel = path.relative(root, cwd);
    if (normPath(cwd) === normPath(root)) return path.basename(root) || root;
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join(' › ') : cwd;
  };

  /** `query` is put in the box as if typed, e.g. from a key binding's arguments. */
  async show(query = ''): Promise<void> {
    clearTimeout(this.forget);
    this.openBoxes++;
    this.chats ??= loadIndex(this.options.indexFile);
    const pick = vscode.window.createQuickPick<ChatPick>();
    pick.title = TITLE;
    pick.placeholder = 'Слова из переписки, название чата или проекта';
    pick.matchOnDescription = false;
    pick.matchOnDetail = false;
    pick.value = query;
    const folderExists = new Map<string, boolean>();
    const exists = (folder: string) => {
      let known = folderExists.get(folder);
      if (known === undefined) folderExists.set(folder, (known = fs.existsSync(folder)));
      return known;
    };
    let closed = false;
    const render = () => {
      if (closed) return;
      // results are redrawn while chats are being read; the row under the cursor stays put
      const active = pick.activeItems[0]?.chat.file;
      const items = searchChats(this.chats ?? [], pick.value, this.projectLabel)
        // a chat can be opened only in the folder it was started in
        .filter(h => h.chat.cwd && exists(h.chat.cwd))
        .slice(0, MAX_SHOWN)
        .map(
          (h): ChatPick => ({
            label: `$(comment-discussion) ${chatTitle(h.chat) ?? `Чат ${h.chat.id.slice(0, 8)}`}`,
            description: `${h.chat.provider === 'codex' ? 'Codex' : 'Claude'} · ${this.projectLabel(h.chat.cwd)} · ${formatWhen(new Date(h.chat.mtimeMs))}`,
            detail: h.snippet,
            alwaysShow: true,
            buttons: [NEW_WINDOW],
            chat: h.chat,
          }),
        );
      pick.items = items;
      const keep = items.find(i => i.chat.file === active);
      if (keep) pick.activeItems = [keep];
    };
    const choose = (item: ChatPick | undefined, newWindow: boolean) => {
      if (!item?.chat.cwd) return;
      pick.hide();
      log.info(`search "${pick.value}": opening chat ${item.chat.id} in ${item.chat.cwd}`);
      this.options.open(item.chat.cwd, item.chat.id, newWindow, item.chat.provider).catch(e => log.error('opening a found chat failed', e));
    };
    pick.onDidChangeValue(render);
    pick.onDidAccept(() => choose(pick.selectedItems[0], false));
    pick.onDidTriggerItemButton(e => choose(e.item, true));
    pick.onDidHide(() => {
      closed = true;
      pick.dispose();
      if (--this.openBoxes === 0) this.forget = setTimeout(() => (this.chats = undefined), KEEP_IN_MEMORY_MS);
    });
    render();
    pick.show();

    pick.busy = true;
    let lastDraw = 0;
    try {
      await (this.updating ??= this.catchUp((done, total) => {
        if (closed) return;
        pick.title = `${TITLE} — читаю чаты: ${done} из ${total}`;
        if (Date.now() - lastDraw < REDRAW_MS) return;
        lastDraw = Date.now();
        render();
      }).finally(() => (this.updating = undefined)));
    } catch (e) {
      log.error('reading chats for the search failed', e);
    }
    if (closed) return;
    pick.busy = false;
    pick.title = TITLE;
    render();
  }

  /** Brings the index up to date with the chat files and stores it if anything changed. */
  private async catchUp(onProgress: (done: number, total: number) => void): Promise<void> {
    const started = Date.now();
    const previous = this.chats ?? [];
    const before = fingerprint(previous);
    const chats = await updateIndex(this.options.dataDir(), previous, (done, total, partial) => {
      this.chats = partial;
      onProgress(done, total);
    }, this.options.codexDir?.());
    this.chats = chats;
    const changed = fingerprint(chats) !== before;
    if (changed) saveIndex(this.options.indexFile, chats);
    log.info(`search index: ${chats.length} chats, ${changed ? 'updated' : 'unchanged'} in ${Date.now() - started} ms`);
  }
}

function fingerprint(chats: readonly IndexedChat[]): string {
  return chats.map(c => `${c.file}:${c.size}:${c.aiTitle ?? ''}:${c.cwd ?? ''}`).join('|');
}
