import * as vscode from 'vscode';
import * as path from 'path';
import { hiddenNames, sortEntries } from './fileList';
import { planTransfer, copyName, driveLetterPath } from './fileOps';
import { samePath } from './sessions';
import { log } from './log';

/** MIME type VS Code reserves for drags that start in this tree (view id in lower case). */
const TREE_MIME = 'application/vnd.code.tree.claudeprojecthub.files';

function isInsideOrSame(child: string, parent: string): boolean {
  const c = path.resolve(child).toLowerCase();
  const p = path.resolve(parent).toLowerCase();
  return c === p || c.startsWith(p + path.sep);
}

export class FileItem extends vscode.TreeItem {
  /**
   * The project folder itself is the first row: VS Code ignores right clicks on the
   * empty area of an extension's tree, so this row carries the "empty space" actions.
   */
  constructor(
    readonly uri: vscode.Uri,
    readonly isDir: boolean,
    readonly isRoot = false,
  ) {
    // a resource URI plus the generic File/Folder icon makes VS Code draw the
    // icon from the active file icon theme and apply git and problem decorations
    super(
      uri,
      isRoot
        ? vscode.TreeItemCollapsibleState.Expanded
        : isDir
          ? vscode.TreeItemCollapsibleState.Collapsed
          : vscode.TreeItemCollapsibleState.None,
    );
    this.id = isRoot ? `root:${uri.toString()}` : uri.toString();
    this.iconPath = isDir ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
    if (isRoot) {
      this.contextValue = 'claudeProjectHub.root';
      this.tooltip = `${uri.fsPath}\nПравый клик — действия с корнем проекта`;
    } else if (isDir) {
      this.contextValue = 'claudeProjectHub.dir';
    } else {
      this.contextValue = /\.(md|markdown)$/i.test(uri.fsPath) ? 'claudeProjectHub.file.md' : 'claudeProjectHub.file';
      this.command = { command: 'vscode.open', title: 'Открыть', arguments: [uri] };
    }
  }
}

export async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function mayOverwrite(uri: vscode.Uri): Promise<boolean> {
  if (!(await exists(uri))) return true;
  const replace = 'Заменить';
  const choice = await vscode.window.showWarningMessage(
    `«${path.basename(uri.fsPath)}» уже есть в этой папке. Заменить?`,
    { modal: true },
    replace,
  );
  return choice === replace;
}

/** Files of the project open in this window, like the Explorer's Folders view. */
export class FilesTree implements vscode.TreeDataProvider<FileItem>, vscode.TreeDragAndDropController<FileItem> {
  private readonly changed = new vscode.EventEmitter<FileItem | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  // text/uri-list lets items be dropped on the editor area and other views
  readonly dragMimeTypes = ['text/uri-list'];
  // 'files' accepts drops from outside VS Code (desktop, Windows Explorer)
  readonly dropMimeTypes = [TREE_MIME, 'text/uri-list', 'files'];

  root(): vscode.Uri | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri;
  }

  refresh(): void {
    this.changed.fire(undefined);
  }

  getTreeItem(item: FileItem): vscode.TreeItem {
    return item;
  }

  getParent(item: FileItem): FileItem | undefined {
    const root = this.root();
    if (!root || item.isRoot) return undefined;
    const parent = vscode.Uri.joinPath(item.uri, '..');
    return samePath(parent.fsPath, root.fsPath) ? new FileItem(root, true, true) : new FileItem(parent, true);
  }

  async getChildren(item?: FileItem): Promise<FileItem[]> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return [];
    if (!item) return [new FileItem(folder.uri, true, true)];
    const dir = item.uri;
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(dir);
    } catch (e) {
      log.error(`reading ${dir.fsPath} failed`, e);
      return [];
    }
    const hidden = hiddenNames(vscode.workspace.getConfiguration('files', folder).get('exclude'));
    const visible = entries
      .filter(([name]) => !hidden.has(name))
      .map(([name, type]) => ({ name, isDir: (type & vscode.FileType.Directory) !== 0 }));
    return sortEntries(visible).map(e => new FileItem(vscode.Uri.joinPath(dir, e.name), e.isDir));
  }

  /** The folder an action on `item` applies to: the item if it is a folder, else its parent; the root for no item. */
  folderFor(item?: FileItem): vscode.Uri | undefined {
    if (!item) return this.root();
    return item.isDir ? item.uri : vscode.Uri.joinPath(item.uri, '..');
  }

  handleDrag(source: readonly FileItem[], data: vscode.DataTransfer): void {
    const uris = source.filter(s => !s.isRoot).map(s => s.uri.toString());
    if (!uris.length) return;
    data.set(TREE_MIME, new vscode.DataTransferItem(uris));
    data.set('text/uri-list', new vscode.DataTransferItem(uris.join('\r\n')));
  }

  async handleDrop(target: FileItem | undefined, data: vscode.DataTransfer): Promise<void> {
    const targetDir = this.folderFor(target);
    const root = this.root();
    if (!targetDir || !root) return;
    try {
      // VS Code itself puts a JSON string under this type when our own handleDrag did not
      // run in this window (another window's tree, or a drag of only the root row)
      const treeValue: unknown = data.get(TREE_MIME)?.value;
      const fromTree = Array.isArray(treeValue) ? (treeValue as string[]) : undefined;
      if (fromTree?.length) {
        await this.move(fromTree.map(u => vscode.Uri.parse(u).fsPath), targetDir);
      } else {
        const dropped: vscode.DataTransferFile[] = [];
        data.forEach(item => {
          const file = item.asFile();
          if (file) dropped.push(file);
        });
        if (dropped.length) {
          await this.copyIn(dropped, targetDir);
        } else {
          // dragged from another VS Code view, e.g. the Explorer
          const list = (await data.get('text/uri-list')?.asString()) ?? '';
          const paths = list
            .split(/\r?\n/)
            .filter(l => l && !l.startsWith('#'))
            .map(l => vscode.Uri.parse(l))
            .filter(u => u.scheme === 'file')
            .map(u => u.fsPath);
          const inProject = (p: string) => p.toLowerCase().startsWith(root.fsPath.toLowerCase() + path.sep);
          await this.move(paths.filter(inProject), targetDir);
          await this.copyPaths(paths.filter(p => !inProject(p)), targetDir);
        }
      }
    } catch (e) {
      log.error(`drop into ${targetDir.fsPath} failed`, e);
      void vscode.window.showErrorMessage(`Не удалось перенести: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.refresh();
  }

  /** Pasted copies get a free name ("… (копия)") instead of replacing anything, like in the Explorer. */
  async pasteCopies(sources: vscode.Uri[], targetDir: vscode.Uri): Promise<void> {
    for (const from of sources) {
      const taken = new Set((await vscode.workspace.fs.readDirectory(targetDir)).map(([n]) => n));
      const dest = vscode.Uri.joinPath(targetDir, copyName(path.basename(from.fsPath), taken));
      if (isInsideOrSame(dest.fsPath, from.fsPath)) {
        throw new Error(`нельзя вставить папку «${path.basename(from.fsPath)}» саму в себя`);
      }
      await vscode.workspace.fs.copy(from, dest);
      log.info(`paste copy ${from.fsPath} -> ${dest.fsPath}`);
    }
  }

  async move(sources: string[], targetDir: vscode.Uri): Promise<void> {
    for (const { from, to } of planTransfer(sources, targetDir.fsPath)) {
      const dest = vscode.Uri.file(to);
      if (!(await mayOverwrite(dest))) continue;
      // a workspace edit also retargets open editors and lets language servers fix imports
      const edit = new vscode.WorkspaceEdit();
      edit.renameFile(vscode.Uri.file(from), dest, { overwrite: true });
      const applied = await vscode.workspace.applyEdit(edit);
      log.info(`move ${from} -> ${to}: ${applied ? 'done' : 'rejected'}`);
    }
  }

  private async copyPaths(sources: string[], targetDir: vscode.Uri): Promise<void> {
    for (const from of sources) {
      const dest = vscode.Uri.joinPath(targetDir, path.basename(from));
      if (!(await mayOverwrite(dest))) continue;
      await vscode.workspace.fs.copy(vscode.Uri.file(from), dest, { overwrite: true });
      log.info(`copy ${from} -> ${dest.fsPath}`);
    }
  }

  private async copyIn(files: vscode.DataTransferFile[], targetDir: vscode.Uri): Promise<void> {
    for (const file of files) {
      const dest = vscode.Uri.joinPath(targetDir, file.name);
      if (!(await mayOverwrite(dest))) continue;
      // folders only come with a URI; their contents cannot be read through data()
      const windowsPath = file.uri && driveLetterPath(file.uri);
      const source = windowsPath ? vscode.Uri.file(windowsPath) : file.uri;
      if (source) await vscode.workspace.fs.copy(source, dest, { overwrite: true });
      else await vscode.workspace.fs.writeFile(dest, await file.data());
      log.info(`dropped ${source?.fsPath ?? file.name} -> ${dest.fsPath}`);
    }
  }
}
