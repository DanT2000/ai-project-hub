import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ProjectsTree, CurrentChatsTree, ProjectItem, Node, Icons } from './tree';
import { Opener } from './opener';
import { DoubleClickDetector, ClickLog, singleAddition } from './clicks';
import { nameProblem } from './fileOps';
import { FilesTree } from './files';
import { ProjectSort } from './projects';
import { pin, unpin, isPinned } from './pins';
import { registerFileCommands, showInOS } from './fileActions';
import { ChatSearch } from './chatSearch';
import { ChatProvider } from './chatSources';
import { initLog, log, guarded } from './log';

const SECTION = 'claudeProjectHub';
const DOUBLE_CLICK_MS = 500;
/** How long a selection change waits for its item command before it counts as a Ctrl+click. */
const CTRL_CLICK_WAIT_MS = 350;
const HUB_CONTAINER = `workbench.view.extension.${SECTION}`;
const EXPLORER_CONTAINER = 'workbench.view.explorer';
const EXPLORER_FOLDERS_VIEW = 'workbench.explorer.fileView';
const HUB_VIEWS = [`${SECTION}.current`, `${SECTION}.projects`];
/** Bumped when a release has to put views dragged around by older versions back in place. */
const LAYOUT_RESET_KEY = `${SECTION}.layoutReset.v05`;

type Location = 'panel' | 'explorer';
const LOCATIONS: { value: Location; label: string; detail: string }[] = [
  {
    value: 'panel',
    label: 'Отдельная вкладка',
    detail: 'Чаты, проекты и файлы проекта — своей иконкой слева; Проводник остаётся стандартным',
  },
  { value: 'explorer', label: 'Всё в Проводнике', detail: 'Разделы «Чаты проекта» и «Проекты» внутри Проводника' },
];

function icons(ctx: vscode.ExtensionContext): Icons {
  const claude = vscode.extensions.getExtension('anthropic.claude-code');
  const logo = claude && vscode.Uri.joinPath(claude.extensionUri, 'resources', 'claude-logo.svg');
  return {
    currentFolder: vscode.Uri.joinPath(ctx.extensionUri, 'media', 'folder-current.svg'),
    chat: logo && fs.existsSync(logo.fsPath) ? logo : new vscode.ThemeIcon('comment'),
  };
}

function moveViews(viewIds: string[], destinationId: string) {
  return vscode.commands.executeCommand('vscode.moveViews', { viewIds, destinationId });
}

function config() {
  return vscode.workspace.getConfiguration(SECTION);
}

function rootFolder(): string {
  const root = config().get<string>('rootFolder', '').trim();
  return root && fs.existsSync(root) ? root : '';
}

function dataDir(): string {
  return (
    config().get<string>('claudeDataDir', '').trim() ||
    process.env.CLAUDE_CONFIG_DIR ||
    path.join(os.homedir(), '.claude')
  );
}

function codexDir(): string {
  return config().get<string>('codexDataDir', '').trim() || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

function defaultProvider(): ChatProvider {
  return config().get<string>('defaultProvider') === 'codex' ? 'codex' : 'claude';
}

/** Pinned project folders in the order they stand at the top of the list. */
function pinnedFolders(): string[] {
  const pins = config().get<unknown>('pinnedProjects', []);
  return Array.isArray(pins) ? pins.filter((p): p is string => typeof p === 'string') : [];
}

/** How the project list is ordered; anything unexpected in the settings means the default. */
function projectSort(): ProjectSort {
  return config().get<string>('projectSort') === 'name' ? 'name' : 'activity';
}

/** A context menu command gets the clicked row and, when several rows are selected, all of them. */
function chosenFolders(item: Node, selected?: readonly Node[]): string[] {
  return (selected?.some(n => n.id === item.id) ? selected : [item])
    .filter((n): n is ProjectItem => n instanceof ProjectItem)
    .map(n => n.project.path);
}

function command<A extends unknown[]>(name: string, body: (...args: A) => unknown): vscode.Disposable {
  return vscode.commands.registerCommand(`${SECTION}.${name}`, guarded(name, body));
}

/**
 * After an update VS Code restarts the extension in every open window, but a window
 * keeps the old list of views and settings until it is reloaded. Creating a new view
 * or writing a new setting then fails; ask once for a reload instead.
 */
let reloadOffered = false;
async function offerReload(reason: string): Promise<void> {
  log.warn(`this window runs an outdated manifest: ${reason}`);
  if (reloadOffered) return;
  reloadOffered = true;
  const reload = 'Перезагрузить окно';
  const choice = await vscode.window.showWarningMessage(
    'AI Project Hub обновился. Перезагрузите это окно, чтобы появились новые разделы и настройки.',
    reload,
  );
  if (choice === reload) await vscode.commands.executeCommand('workbench.action.reloadWindow');
}

async function updateSetting(key: string, value: unknown): Promise<void> {
  // every setting of ours has a default, so a missing one means the setting is not registered
  if (config().inspect(key)?.defaultValue === undefined) {
    await offerReload(`setting ${SECTION}.${key} is not registered`);
    return;
  }
  await config().update(key, value, vscode.ConfigurationTarget.Global);
  log.info(`setting ${SECTION}.${key} = ${JSON.stringify(value)}`);
}

function createView<T>(id: string, options: vscode.TreeViewOptions<T>): vscode.TreeView<T> | undefined {
  try {
    return vscode.window.createTreeView(id, options);
  } catch (e) {
    void offerReload(`view ${id} is not registered (${e instanceof Error ? e.message : String(e)})`);
    return undefined;
  }
}

export async function activate(ctx: vscode.ExtensionContext): Promise<void> {
  initLog(ctx);
  const started = Date.now();
  log.info(
    `activate v${ctx.extension.packageJSON.version} in VS Code ${vscode.version}; folder=${
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '(none)'
    }; location=${config().get('location')}; root=${config().get('rootFolder')}; showFiles=${config().get(
      'showFiles',
    )}; dataDir=${dataDir()}`,
  );
  const opener = new Opener(ctx, dataDir, codexDir, defaultProvider);
  const treeIcons = icons(ctx);
  const savePins = (pins: string[]) => updateSetting('pinnedProjects', pins);
  const projects = new ProjectsTree(
    rootFolder,
    dataDir,
    () => opener.currentFolder(),
    treeIcons,
    pinnedFolders,
    savePins,
    projectSort,
    codexDir,
  );
  const current = new CurrentChatsTree(dataDir, () => opener.currentFolder(), treeIcons, codexDir);
  // the same lists are offered in our own tab and in the Explorer; a setting decides which show
  const projectsViews = [`${SECTION}.projects`, `${SECTION}.explorerProjects`]
    .map(id =>
      createView(id, {
        treeDataProvider: projects,
        dragAndDropController: projects,
        showCollapseAll: true,
        canSelectMany: true,
      }),
    )
    .filter(v => v !== undefined);
  const chatsViews = [`${SECTION}.current`, `${SECTION}.explorerChats`]
    .map(id => createView(id, { treeDataProvider: current, canSelectMany: true }))
    .filter(v => v !== undefined);
  // the header button shows the order it switches to, so say so when the list is alphabetical
  const describeSort = () => {
    for (const v of projectsViews) v.description = projectSort() === 'name' ? 'по алфавиту' : undefined;
  };
  describeSort();
  const openFolder = opener.currentFolder();
  // VS Code takes the panel's own title from the manifest only, so the open project's
  // name goes into the first section's header, the top line an extension can change
  if (openFolder) {
    for (const v of chatsViews) {
      v.title = path.basename(openFolder) || openFolder;
      v.description = 'чаты проекта';
    }
  }

  const files = new FilesTree();
  const filesView = createView(`${SECTION}.files`, {
    treeDataProvider: files,
    dragAndDropController: files,
    showCollapseAll: true,
    canSelectMany: true,
  });
  if (filesView) filesView.description = openFolder ? path.basename(openFolder) : undefined;
  ctx.subscriptions.push(...registerFileCommands(files, filesView, command));
  let filesDebounce: NodeJS.Timeout | undefined;
  const refreshFilesSoon = () => {
    clearTimeout(filesDebounce);
    filesDebounce = setTimeout(() => files.refresh(), 500);
  };
  const workspaceWatcher = vscode.workspace.workspaceFolders?.[0]
    ? vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.workspace.workspaceFolders[0], '**/*'),
        false,
        true,
        false,
      )
    : undefined;
  if (workspaceWatcher) {
    ctx.subscriptions.push(
      workspaceWatcher,
      workspaceWatcher.onDidCreate(refreshFilesSoon),
      workspaceWatcher.onDidDelete(refreshFilesSoon),
    );
  }
  if (filesView) ctx.subscriptions.push(filesView);
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => e.affectsConfiguration('files.exclude') && files.refresh()),
  );

  // Older versions had commands that dragged the Explorer's Folders view into our tab
  // and our sections into the Explorer; VS Code remembers such moves, so undo them once.
  if (!ctx.globalState.get(LAYOUT_RESET_KEY)) {
    try {
      await moveViews([EXPLORER_FOLDERS_VIEW], EXPLORER_CONTAINER);
      await moveViews(HUB_VIEWS, HUB_CONTAINER);
      log.info('layout reset: Folders view back in the Explorer, our sections back in our tab');
    } catch (e) {
      log.error('layout reset failed; the layout stays as it is', e);
    }
    await ctx.globalState.update(LAYOUT_RESET_KEY, true);
  }

  const refreshAll = () => {
    projects.refresh();
    current.refresh();
  };

  const updateHasRoot = () => vscode.commands.executeCommand('setContext', `${SECTION}.hasRoot`, !!rootFolder());
  await updateHasRoot();

  let debounce: NodeJS.Timeout | undefined;
  const refreshSoon = () => {
    clearTimeout(debounce);
    debounce = setTimeout(refreshAll, 1500);
  };
  // chat files are appended to constantly; only new or deleted chats change the tree
  let chatWatchers: vscode.Disposable[] = [];
  const watchChats = () => {
    chatWatchers.forEach(w => w.dispose());
    chatWatchers = [];
    for (const [directory, pattern] of [
      [path.join(dataDir(), 'projects'), '*/*.jsonl'],
      [path.join(codexDir(), 'sessions'), '**/*.jsonl'],
      [codexDir(), 'session_index.jsonl'],
    ]) {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(directory), pattern));
      chatWatchers.push(watcher, watcher.onDidCreate(refreshSoon), watcher.onDidChange(refreshSoon), watcher.onDidDelete(refreshSoon));
    }
  };
  watchChats();
  ctx.subscriptions.push({ dispose: () => { clearTimeout(debounce); chatWatchers.forEach(w => w.dispose()); } });

  const newChat = async (folder: string, explicitProvider?: ChatProvider) => {
    let provider = explicitProvider;
    if (!provider && config().get<string>('newChatMode', 'buttons') === 'default') provider = defaultProvider();
    if (!provider) {
      const picked = await vscode.window.showQuickPick([
        { label: 'Claude Code', provider: 'claude' as const },
        { label: 'Codex', provider: 'codex' as const },
      ], { title: 'С каким помощником начать чат?' });
      if (!picked) return;
      provider = picked.provider;
    }
    await opener.open(folder, { kind: 'new', provider }, false);
  };

  const setDefaultProvider = async (provider: ChatProvider) => {
    await updateSetting('defaultProvider', provider);
    await updateSetting('newChatMode', 'default');
  };

  const createProject = async (parent: string) => {
    const name = await vscode.window.showInputBox({
      title: 'Новый проект',
      prompt: `Папка будет создана в ${parent}`,
      placeHolder: 'Название проекта',
      validateInput: v =>
        nameProblem(v) ?? (fs.existsSync(path.join(parent, v.trim())) ? 'Такая папка уже есть' : undefined),
    });
    if (!name) return;
    const folder = path.join(parent, name.trim());
    fs.mkdirSync(folder, { recursive: true });
    log.info(`created project folder ${folder}`);
    projects.refresh();
    await newChat(folder);
  };

  const chatTargetOnOpen = () =>
    config().get<boolean>('openChatOnProjectOpen', true) ? ({ kind: 'last' } as const) : ({ kind: 'none' } as const);

  const open = (node: Node, newWindow: boolean) =>
    node instanceof ProjectItem
      ? opener.open(node.project.path, chatTargetOnOpen(), newWindow)
      : opener.open(node.projectPath, { kind: 'session', id: node.sessionId, provider: node.provider }, newWindow);

  const search = new ChatSearch({
    indexFile: path.join(ctx.globalStorageUri.fsPath, 'search-index.json'),
    dataDir,
    codexDir,
    root: rootFolder,
    open: (folder, id, newWindow, provider) => opener.open(folder, { kind: 'session', id, provider }, newWindow),
  });

  const doubleClick = new DoubleClickDetector(DOUBLE_CLICK_MS);
  const clicks = new ClickLog();

  // The tree API does not report modifier keys. A Ctrl+click adds exactly one item to
  // the selection and, unlike a plain click, runs no item command. Arrow keys in
  // extension trees move focus only; Shift+Arrow and Shift+click on a neighbour also
  // add one item and so open it in a new window, the way Shift+click does in a browser.
  const openOnCtrlClick = <T extends Node>(view: vscode.TreeView<T>) => {
    let previous: T[] = [];
    return view.onDidChangeSelection(e => {
      const addedId = singleAddition(
        previous.map(n => n.id!),
        e.selection.map(n => n.id!),
      );
      const node = e.selection.find(n => n.id === addedId);
      previous = [...e.selection];
      if (!node || !view.visible || !fs.existsSync(node instanceof ProjectItem ? node.project.path : node.file)) {
        return;
      }
      const at = Date.now();
      setTimeout(() => {
        if (clicks.clickedNear(at, CTRL_CLICK_WAIT_MS)) return;
        log.info(`ctrl+click on ${node.id} in ${view.title ?? 'view'}: opening in a new window`);
        guarded('ctrlClick', () => open(node, true))();
      }, CTRL_CLICK_WAIT_MS);
    });
  };

  ctx.subscriptions.push(
    ...projectsViews,
    ...chatsViews,
    ...projectsViews.map(v => openOnCtrlClick(v)),
    ...chatsViews.map(v => openOnCtrlClick(v)),
    // chat titles change while a chat runs; re-read them when the list comes back into view
    ...chatsViews.map(v => v.onDidChangeVisibility(e => e.visible && current.refresh())),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration(SECTION)) {
        void updateHasRoot();
        if (e.affectsConfiguration(`${SECTION}.claudeDataDir`) || e.affectsConfiguration(`${SECTION}.codexDataDir`)) watchChats();
        // pinning and sorting only rearrange the list, the chats stay the same
        projects.refresh(
          e.affectsConfiguration(`${SECTION}.pinnedProjects`) || e.affectsConfiguration(`${SECTION}.projectSort`),
        );
        current.refresh();
        describeSort();
      }
    }),

    command('refresh', refreshAll),
    command('searchChats', (query?: unknown) => search.show(typeof query === 'string' ? query : '')),

    command('click', (node: Node) => {
      clicks.record();
      if (!doubleClick.click(node.id!)) return;
      log.info(`double click on ${node.id}: opening in this window`);
      return open(node, false);
    }),

    command('showLog', () => log.show()),

    command('useCodexByDefault', () => setDefaultProvider('codex')),
    command('useClaudeByDefault', () => setDefaultProvider('claude')),

    command('newChatButtons', () => updateSetting('newChatMode', 'buttons')),
    command('newChatAsk', () => updateSetting('newChatMode', 'ask')),
    command('newClaudeChat', (item?: ProjectItem) => {
      const folder = item?.project.path ?? opener.currentFolder();
      if (folder) return newChat(folder, 'claude');
    }),
    command('newCodexChat', (item?: ProjectItem) => {
      const folder = item?.project.path ?? opener.currentFolder();
      if (folder) return newChat(folder, 'codex');
    }),

    command('chooseLocation', async () => {
      const now = config().get<Location>('location', 'panel');
      const picked = await vscode.window.showQuickPick(
        LOCATIONS.map(l => ({ ...l, description: l.value === now ? '(сейчас)' : undefined })),
        { title: 'Где показывать чаты и проекты' },
      );
      if (picked) await updateSetting('location', picked.value);
    }),
    command('toggleFiles', () => updateSetting('showFiles', !config().get<boolean>('showFiles', true))),
    command('refreshFiles', () => files.refresh()),

    command('selectRoot', async () => {
      const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        openLabel: 'Выбрать папку проектов',
        defaultUri: rootFolder() ? vscode.Uri.file(rootFolder()) : undefined,
      });
      if (picked?.[0]) await updateSetting('rootFolder', picked[0].fsPath);
    }),

    command('createProject', async () => {
      let root = rootFolder();
      if (!root) {
        await vscode.commands.executeCommand(`${SECTION}.selectRoot`);
        root = rootFolder();
        if (!root) return;
      }
      // a group or plain folder selected in the list is where the new project goes
      const selected = projectsViews
        .filter(v => v.visible)
        .flatMap(v => v.selection)
        .find((n): n is ProjectItem => n instanceof ProjectItem && n.project.kind !== 'code');
      await createProject(selected?.project.path ?? root);
    }),
    command('createProjectIn', (item: ProjectItem) => createProject(item.project.path)),

    command('deleteProject', async (item: ProjectItem) => {
      const folder = item.project.path;
      if (opener.isCurrentOrAncestor(folder)) {
        void vscode.window.showWarningMessage(
          'Этот проект или папка с ним открыты в текущем окне — сначала откройте другой проект.',
        );
        return;
      }
      const confirm = 'Удалить в корзину';
      const choice = await vscode.window.showWarningMessage(
        `Удалить проект «${item.project.label}»?`,
        {
          modal: true,
          detail: `Папка ${folder} со всем содержимым будет перемещена в корзину. История чатов Claude и Codex этого проекта останется.`,
        },
        confirm,
      );
      if (choice !== confirm) return;
      try {
        await vscode.workspace.fs.delete(vscode.Uri.file(folder), { recursive: true, useTrash: true });
      } catch (e) {
        void vscode.window.showErrorMessage(
          `Не удалось удалить «${item.project.label}»: ${e instanceof Error ? e.message : String(e)}. Возможно, папка открыта в другом окне или программе.`,
        );
        return;
      }
      if (isPinned(pinnedFolders(), folder)) await savePins(unpin(pinnedFolders(), [folder]));
      projects.refresh();
    }),

    command('pinProject', (item: ProjectItem, selected?: Node[]) =>
      savePins(pin(pinnedFolders(), chosenFolders(item, selected))),
    ),
    command('unpinProject', (item: ProjectItem, selected?: Node[]) =>
      savePins(unpin(pinnedFolders(), chosenFolders(item, selected))),
    ),

    command('sortByName', () => updateSetting('projectSort', 'name')),
    command('sortByActivity', () => updateSetting('projectSort', 'activity')),

    command('openProject', (item: ProjectItem) => open(item, false)),
    command('openProjectNewWindow', (item: ProjectItem) => open(item, true)),
    command('newChat', (item: ProjectItem) =>
      newChat(item.project.path),
    ),
    command('newChatCurrent', () => {
      const folder = opener.currentFolder();
      if (folder) return newChat(folder);
    }),
    command('revealInOS', (item: ProjectItem) => showInOS(vscode.Uri.file(item.project.path), true)),
    command('openChat', (item: Node) => open(item, false)),
    command('openChatNewWindow', (item: Node) => open(item, true)),
  );

  // A request to open this folder with a chat arrives either with a fresh window (or a
  // reload of this one), or — when the folder was already open here — as VS Code
  // simply bringing this window to the front.
  const resumePending = async (freshWindow: boolean) => {
    const pending = await opener.takePending();
    if (!pending) return;
    log.info(`this window was asked to open ${pending.folder}; chat: ${JSON.stringify(pending.target)}`);
    try {
      // a freshly opened folder lands on the Explorer; bring back the tab it was opened from
      if (freshWindow && config().get<Location>('location', 'panel') !== 'explorer') {
        await vscode.commands.executeCommand(`${SECTION}.projects.focus`);
      }
      await opener.openChat(pending.folder, pending.target);
    } catch (e) {
      log.error('opening the requested chat failed', e);
    }
  };
  ctx.subscriptions.push(vscode.window.onDidChangeWindowState(s => s.focused && void resumePending(false)));
  await resumePending(true);
  log.info(`activated in ${Date.now() - started} ms`);
}

export function deactivate(): void {}
