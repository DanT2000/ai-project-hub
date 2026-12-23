import * as vscode from 'vscode';
import * as path from 'path';
import { ProjectInfo, ProjectSort, FolderKind, ChatIndex, buildChatIndex, listProjects, topProjects } from './projects';
import { normPath } from './sessions';
import { ChatProvider, listSessionFiles, sessionTitle } from './chatSources';
import { isPinned, dropOnPinned } from './pins';
import { log, safely, guarded } from './log';

const MAX_CHATS_SHOWN = 50;
const CLICK_HINT = 'Двойной клик — открыть в этом окне · Ctrl+клик — в новом окне';
/** MIME types VS Code reserves for drags that start in the project lists (view ids in lower case). */
const PROJECT_MIMES = ['projects', 'explorerprojects'].map(v => `application/vnd.code.tree.claudeprojecthub.${v}`);

export function formatWhen(d: Date, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (day === today) return `сегодня ${time}`;
  if (day === today - 86_400_000) return `вчера ${time}`;
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function plural(n: number, [one, few, many]: [string, string, string]): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

/** Icons that come from files: they keep their colour even on a selected row. */
export interface Icons {
  currentFolder: vscode.Uri;
  chat: vscode.Uri | vscode.ThemeIcon;
}

const KIND_HINT: Record<FolderKind, string> = {
  code: 'Проект с кодом: внутри показаны только папки, где были чаты',
  group: 'Группа проектов',
  folder: 'Папка: внутри показаны все подпапки',
};

export interface ProjectRowState {
  isCurrent: boolean;
  containsCurrent: boolean;
  pinned: boolean;
  /** The row stands at the top of the list, as the open or a pinned project, rather than in its own folder. */
  atTop: boolean;
}

export class ProjectItem extends vscode.TreeItem {
  /** A row of the pinned block, which other rows can be dropped on to reorder it. */
  readonly pinnedRow: boolean;
  /**
   * A folder at the top shows twice, there and in its own folder, and so does everything
   * below it; ids of the rows under a top row carry that row to stay unique.
   */
  readonly branch: string;

  constructor(
    readonly project: ProjectInfo,
    state: ProjectRowState,
    icons: Icons,
    readonly parent?: ProjectItem,
  ) {
    super(
      project.name,
      !project.hasChildren
        ? vscode.TreeItemCollapsibleState.None
        : state.containsCurrent && !state.atTop
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed,
    );
    // the open project always comes first, so its row is not a place in the pinned order
    this.pinnedRow = state.atTop && state.pinned && !state.isCurrent;
    this.branch = state.atTop ? `top:${project.path}|` : (parent?.branch ?? '');
    this.id = `${this.branch}project:${project.path}`;
    // a folder at the top from deep inside says where it lives: "Работа › Пекарня"
    const place = path.dirname(project.label);
    this.description = [
      state.atTop && place !== '.' ? place.split(path.sep).join(' › ') : '',
      project.lastActivity ? formatWhen(project.lastActivity) : '',
      project.sessionCount ? plural(project.sessionCount, ['чат', 'чата', 'чатов']) : '',
      !project.lastActivity && project.kind !== 'group' ? 'нет чатов' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const notes = [
      KIND_HINT[project.kind],
      state.isCurrent ? 'Открыт в этом окне' : '',
      this.pinnedRow ? 'Закреплён: перетащите на другой закреплённый, чтобы поменять порядок' : '',
    ].filter(Boolean);
    this.tooltip = `${project.path}\n${notes.join('\n')}\n\n${CLICK_HINT}`;
    this.iconPath = state.isCurrent
      ? icons.currentFolder
      : this.pinnedRow
        ? new vscode.ThemeIcon('pinned')
        : project.kind === 'group'
          ? new vscode.ThemeIcon('folder-library')
          : project.lastActivity
            ? new vscode.ThemeIcon('folder')
            : new vscode.ThemeIcon('folder', new vscode.ThemeColor('disabledForeground'));
    // "Удалить проект" is offered only for a plain `claudeProjectHub.project.(un)pinned`,
    // never for the open project or a folder that holds it
    this.contextValue = `claudeProjectHub.project${
      state.isCurrent ? '.current' : state.containsCurrent ? '.containsCurrent' : ''
    }${state.pinned ? '.pinned' : '.unpinned'}`;
    this.command = { command: 'claudeProjectHub.click', title: 'Выбрать', arguments: [this] };
  }
}

export class ChatItem extends vscode.TreeItem {
  constructor(
    readonly projectPath: string,
    readonly sessionId: string,
    readonly file: string,
    title: string | undefined,
    mtime: Date,
    icon: Icons['chat'],
    readonly parent?: ProjectItem,
    readonly provider: ChatProvider = 'claude',
  ) {
    super(title ?? `Чат ${sessionId.slice(0, 8)}`, vscode.TreeItemCollapsibleState.None);
    // the same chat can show under two expanded projects whose paths share a slug
    this.id = `${parent?.branch ?? ''}chat:${provider}:${normPath(projectPath)}:${sessionId}`;
    this.description = `${provider === 'codex' ? 'Codex' : 'Claude'} · ${formatWhen(mtime)}`;
    this.tooltip = `${provider === 'codex' ? 'Codex' : 'Claude'} · ${title ?? sessionId}\n\n${CLICK_HINT}`;
    this.iconPath = icon;
    this.contextValue = 'claudeProjectHub.chat';
    this.command = { command: 'claudeProjectHub.click', title: 'Выбрать', arguments: [this] };
  }
}

export type Node = ProjectItem | ChatItem;

function chatItems(dataDir: string, folder: string, icons: Icons, parent?: ProjectItem, codexDir?: string): ChatItem[] {
  return listSessionFiles(dataDir, folder, codexDir)
    .slice(0, MAX_CHATS_SHOWN)
    .map(s => new ChatItem(folder, s.id, s.file, sessionTitle(s), s.mtime, s.provider === 'codex' ? new vscode.ThemeIcon('hubot') : icons.chat, parent, s.provider));
}

/**
 * Folders under the root at any depth, loaded when a branch is expanded, with their chats.
 * The open project comes first, then the pinned ones; dragging rows onto a pinned one reorders them.
 */
export class ProjectsTree implements vscode.TreeDataProvider<Node>, vscode.TreeDragAndDropController<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  readonly dragMimeTypes: string[] = [];
  readonly dropMimeTypes = PROJECT_MIMES;
  private index?: ChatIndex;

  constructor(
    private readonly root: () => string,
    private readonly dataDir: () => string,
    private readonly currentFolder: () => string | undefined,
    private readonly icons: Icons,
    private readonly pins: () => string[],
    private readonly savePins: (pins: string[]) => Promise<void>,
    private readonly sort: () => ProjectSort,
    private readonly codexDir: () => string = () => '',
  ) {}

  /** `keepIndex` redraws the list without reading every chat file again, e.g. after pinning or re-sorting. */
  refresh(keepIndex = false): void {
    if (!keepIndex) this.index = undefined;
    this.changed.fire(undefined);
  }

  getTreeItem(node: Node): vscode.TreeItem {
    return node;
  }

  getParent(node: Node): Node | undefined {
    return node.parent;
  }

  getChildren(node?: Node): Node[] {
    const root = this.root();
    if (!root) return [];
    if (!node) {
      return safely('building the project list failed', [], () => {
        const started = Date.now();
        const index = this.chatIndex();
        const top = this.items(topProjects(root, this.currentFolder(), this.pins(), index), true);
        const atTop = new Set(top.map(i => normPath(i.project.path)));
        const rest = listProjects(root, root, index, this.sort()).filter(p => !atTop.has(normPath(p.path)));
        const items = [...top, ...this.items(rest, false)];
        log.info(
          `project list: ${items.length} top-level entries (${top.length} at the top) from ${root} in ${Date.now() - started} ms`,
        );
        return items;
      });
    }
    if (node instanceof ProjectItem) {
      return safely(`listing ${node.project.path} failed`, [], () => [
        ...this.items(listProjects(root, node.project.path, this.chatIndex(), this.sort()), false, node),
        ...chatItems(this.dataDir(), node.project.path, this.icons, node, this.codexDir()),
      ]);
    }
    return [];
  }

  handleDrag(source: readonly Node[], data: vscode.DataTransfer): void {
    const folders = source.filter((n): n is ProjectItem => n instanceof ProjectItem).map(n => n.project.path);
    if (!folders.length) return;
    // one controller serves the list in our tab and in the Explorer
    for (const mime of PROJECT_MIMES) data.set(mime, new vscode.DataTransferItem(folders));
  }

  readonly handleDrop = guarded('dropOnPinned', async (target: Node | undefined, data: vscode.DataTransfer) => {
    if (!(target instanceof ProjectItem) || !target.pinnedRow) return;
    // VS Code itself puts a JSON string there when the drag started in another window
    const dragged: unknown = PROJECT_MIMES.map(m => data.get(m)?.value).find(v => Array.isArray(v));
    if (!Array.isArray(dragged)) return;
    const pins = this.pins();
    const next = dropOnPinned(pins, dragged as string[], target.project.path);
    if (next.length === pins.length && next.every((p, i) => p === pins[i])) return;
    log.info(`dropped ${dragged.join(', ')} on pinned ${target.project.path}`);
    await this.savePins(next);
  });

  private chatIndex(): ChatIndex {
    return (this.index ??= buildChatIndex(this.dataDir(), this.codexDir()));
  }

  private items(projects: ProjectInfo[], atTop: boolean, parentItem?: ProjectItem): ProjectItem[] {
    const current = this.currentFolder();
    const currentKey = current ? normPath(current) : undefined;
    const pins = this.pins();
    return projects.map(p => {
      const key = normPath(p.path);
      const state = {
        isCurrent: currentKey === key,
        containsCurrent: !!currentKey && currentKey.startsWith(key + path.sep),
        pinned: isPinned(pins, p.path),
        atTop,
      };
      return new ProjectItem(p, state, this.icons, parentItem);
    });
  }
}

/** Chats of the project open in this window. */
export class CurrentChatsTree implements vscode.TreeDataProvider<ChatItem> {
  private readonly changed = new vscode.EventEmitter<ChatItem | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(
    private readonly dataDir: () => string,
    private readonly currentFolder: () => string | undefined,
    private readonly icons: Icons,
    private readonly codexDir: () => string = () => '',
  ) {}

  refresh(): void {
    this.changed.fire(undefined);
  }

  getTreeItem(node: ChatItem): vscode.TreeItem {
    return node;
  }

  getParent(): undefined {
    return undefined;
  }

  getChildren(node?: ChatItem): ChatItem[] {
    const folder = this.currentFolder();
    if (node || !folder) return [];
    return safely(`listing chats of ${folder} failed`, [], () => chatItems(this.dataDir(), folder, this.icons, undefined, this.codexDir()));
  }
}
