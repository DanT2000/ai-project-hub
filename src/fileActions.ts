import * as vscode from 'vscode';
import * as path from 'path';
import { FilesTree, FileItem, exists } from './files';
import { nameProblem, renameSelection, outermost, sameName } from './fileOps';
import { openFolderInOS } from './osOpen';
import { log } from './log';

/**
 * Shows a folder's contents in the system file manager. A file, or a folder the file
 * manager could not be started on, is revealed in the folder that holds it instead.
 */
export async function showInOS(uri: vscode.Uri, isDir: boolean): Promise<void> {
  if (isDir && uri.scheme === 'file') {
    try {
      await openFolderInOS(uri.fsPath);
      log.info(`opened ${uri.fsPath} in the file manager`);
      return;
    } catch (e) {
      log.error(`opening ${uri.fsPath} in the file manager failed, revealing it instead`, e);
    }
  }
  await vscode.commands.executeCommand('revealFileInOS', uri);
}

type Register = <A extends unknown[]>(name: string, body: (...args: A) => unknown) => vscode.Disposable;

const CAN_PASTE = 'claudeProjectHub.canPaste';
const HAS_COMPARE = 'claudeProjectHub.hasCompare';

/**
 * Commands of the "Файлы проекта" view, mirroring the Explorer's context menu.
 * Context menus pass the clicked item (and the selection); keybindings pass nothing.
 */
export function registerFileCommands(
  files: FilesTree,
  view: vscode.TreeView<FileItem> | undefined,
  command: Register,
): vscode.Disposable[] {
  let clipboard: { uris: vscode.Uri[]; cut: boolean } | undefined;
  let compareWith: vscode.Uri | undefined;

  const one = (item?: FileItem) => item ?? view?.selection[0];
  // a right click on one of several selected items acts on the whole selection; the
  // project folder row is never renamed, deleted, cut or copied, and an item inside
  // another selected folder goes along with that folder rather than on its own
  const many = (item?: FileItem, selected?: FileItem[]): FileItem[] => {
    const picked = (!item ? [...(view?.selection ?? [])] : selected?.some(s => s.id === item.id) ? selected : [item])
      .filter(p => !p.isRoot);
    const keep = new Set(outermost(picked.map(p => p.uri.fsPath)));
    return picked.filter(p => keep.has(p.uri.fsPath));
  };

  const reveal = async (uri: vscode.Uri, isDir: boolean) => {
    try {
      await view?.reveal(new FileItem(uri, isDir), { select: true, focus: false });
    } catch {
      // the view is hidden or the item is filtered out by files.exclude
    }
  };

  const askName = (title: string, dir: vscode.Uri, value = '', selection?: [number, number]) =>
    vscode.window.showInputBox({
      title,
      prompt: `В папке ${dir.fsPath}`,
      value,
      valueSelection: selection,
      validateInput: async v => {
        const problem = nameProblem(v);
        if (problem) return problem;
        // renaming readme.md to README.md finds the very same file on Windows
        if (value && sameName(v.trim(), value)) return undefined;
        if (await exists(vscode.Uri.joinPath(dir, v.trim()))) return 'Такое название уже занято';
        return undefined;
      },
    });

  const create = async (item: FileItem | undefined, kind: 'file' | 'folder') => {
    const dir = files.folderFor(one(item));
    if (!dir) return;
    const name = await askName(kind === 'file' ? 'Новый файл' : 'Новая папка', dir);
    if (!name) return;
    const uri = vscode.Uri.joinPath(dir, name.trim());
    if (kind === 'file') await vscode.workspace.fs.writeFile(uri, new Uint8Array());
    else await vscode.workspace.fs.createDirectory(uri);
    log.info(`created ${kind} ${uri.fsPath}`);
    files.refresh();
    if (kind === 'file') await vscode.window.showTextDocument(uri);
    await reveal(uri, kind === 'folder');
  };

  const toClipboard = async (item: FileItem | undefined, selected: FileItem[] | undefined, cut: boolean) => {
    const targets = many(item, selected);
    if (!targets.length) return;
    clipboard = { uris: targets.map(t => t.uri), cut };
    await vscode.commands.executeCommand('setContext', CAN_PASTE, true);
    log.info(`${cut ? 'cut' : 'copy'} ${targets.length} item(s)`);
  };

  const copyPaths = (item: FileItem | undefined, selected: FileItem[] | undefined, relative: boolean) => {
    const targets = item?.isRoot ? [item] : many(item, selected);
    const lines = targets.map(t => (relative ? vscode.workspace.asRelativePath(t.uri, false) : t.uri.fsPath));
    return vscode.env.clipboard.writeText(lines.join('\n'));
  };

  return [
    command('fileNew', (item?: FileItem) => create(item, 'file')),
    command('folderNew', (item?: FileItem) => create(item, 'folder')),

    command('fileOpenToSide', (item?: FileItem) => {
      const target = one(item);
      if (target && !target.isDir) {
        return vscode.commands.executeCommand('vscode.open', target.uri, { viewColumn: vscode.ViewColumn.Beside });
      }
    }),
    command('fileOpenWith', (item?: FileItem) => {
      const target = one(item);
      if (target && !target.isDir) return vscode.commands.executeCommand('explorer.openWith', target.uri);
    }),
    command('fileOpenPreview', (item?: FileItem) => {
      const target = one(item);
      if (target) return vscode.commands.executeCommand('markdown.showPreview', target.uri);
    }),
    command('fileRevealInOS', (item?: FileItem) => {
      const target = one(item);
      const uri = target?.uri ?? files.root();
      if (uri) return showInOS(uri, target?.isDir ?? true);
    }),
    command('fileOpenInTerminal', (item?: FileItem) => {
      const dir = files.folderFor(one(item));
      if (dir) vscode.window.createTerminal({ cwd: dir, name: path.basename(dir.fsPath) }).show();
    }),
    command('fileFindInFolder', (item?: FileItem) => {
      const dir = files.folderFor(one(item));
      if (dir) return vscode.commands.executeCommand('filesExplorer.findInFolder', dir);
    }),

    command('fileSelectForCompare', async (item?: FileItem) => {
      const target = one(item);
      if (!target || target.isDir) return;
      compareWith = target.uri;
      await vscode.commands.executeCommand('setContext', HAS_COMPARE, true);
    }),
    command('fileCompareWithSelected', (item?: FileItem) => {
      const target = one(item);
      if (!target || target.isDir || !compareWith) return;
      const title = `${path.basename(compareWith.fsPath)} ↔ ${path.basename(target.uri.fsPath)}`;
      return vscode.commands.executeCommand('vscode.diff', compareWith, target.uri, title);
    }),

    command('fileCut', (item?: FileItem, selected?: FileItem[]) => toClipboard(item, selected, true)),
    command('fileCopy', (item?: FileItem, selected?: FileItem[]) => toClipboard(item, selected, false)),
    command('filePaste', async (item?: FileItem) => {
      const dir = files.folderFor(one(item));
      if (!dir || !clipboard) return;
      if (clipboard.cut) {
        await files.move(
          clipboard.uris.map(u => u.fsPath),
          dir,
        );
        // what was cut has moved; pasting it again would find nothing
        clipboard = undefined;
        await vscode.commands.executeCommand('setContext', CAN_PASTE, false);
      } else {
        await files.pasteCopies(clipboard.uris, dir);
      }
      files.refresh();
      // Ctrl+V uses the selected row, which can differ from the row the arrow keys are on
      vscode.window.setStatusBarMessage(`Вставлено в «${path.basename(dir.fsPath)}»`, 4000);
    }),

    command('fileCopyPath', (item?: FileItem, selected?: FileItem[]) => copyPaths(item, selected, false)),
    command('fileCopyRelativePath', (item?: FileItem, selected?: FileItem[]) => copyPaths(item, selected, true)),

    command('fileRename', async (item?: FileItem) => {
      const target = one(item);
      if (!target || target.isRoot) return;
      const dir = vscode.Uri.joinPath(target.uri, '..');
      const oldName = path.basename(target.uri.fsPath);
      const name = await askName('Переименовать', dir, oldName, target.isDir ? undefined : renameSelection(oldName));
      if (!name || name.trim() === oldName) return;
      const renamed = vscode.Uri.joinPath(dir, name.trim());
      // a workspace edit also retargets open editors and lets language servers fix imports
      const edit = new vscode.WorkspaceEdit();
      edit.renameFile(target.uri, renamed);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`не удалось переименовать «${oldName}»`);
      log.info(`renamed ${target.uri.fsPath} -> ${renamed.fsPath}`);
      files.refresh();
      await reveal(renamed, target.isDir);
    }),

    command('fileDelete', async (item?: FileItem, selected?: FileItem[]) => {
      const targets = many(item, selected);
      if (!targets.length) return;
      const useTrash = vscode.workspace.getConfiguration('files').get<boolean>('enableTrash', true);
      // The Delete key acts on the selection, which need not be the row the arrow keys
      // or a twistie click moved to, so it always names what goes; a right click
      // follows the Explorer's own confirmation setting.
      const fromKeyboard = !item;
      if (fromKeyboard || vscode.workspace.getConfiguration('explorer').get<boolean>('confirmDelete', true)) {
        const names = targets.map(t => `«${path.basename(t.uri.fsPath)}»`);
        const what = names.length <= 5 ? names.join(', ') : `${names.slice(0, 5).join(', ')} и ещё ${names.length - 5}`;
        const confirm = useTrash ? 'Удалить в корзину' : 'Удалить навсегда';
        const choice = await vscode.window.showWarningMessage(`Удалить ${what}?`, { modal: true }, confirm);
        if (choice !== confirm) return;
      }
      for (const t of targets) {
        await vscode.workspace.fs.delete(t.uri, { recursive: true, useTrash });
        log.info(`deleted ${t.uri.fsPath}${useTrash ? ' (to trash)' : ''}`);
      }
      files.refresh();
    }),
  ];
}
