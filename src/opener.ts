import * as vscode from 'vscode';
import * as path from 'path';
import { samePath, normPath } from './sessions';
import { ChatProvider, listSessionFiles } from './chatSources';
import { codexChatResource, newCodexChatResource } from './codex';
import { ensureWorkspaceFile } from './workspaceFile';
import { log } from './log';

export type ChatTarget = ({ kind: 'last' } | { kind: 'new' } | { kind: 'session'; id: string } | { kind: 'none' }) & { provider?: ChatProvider };

export interface PendingOpen {
  folder: string;
  target: ChatTarget;
  createdAt: number;
}

const PENDING_KEY = 'claudeProjectHub.pendingOpen';
const PENDING_TTL_MS = 2 * 60 * 1000;
const CLAUDE_EXTENSION = 'anthropic.claude-code';
const CLAUDE_OPEN = 'claude-vscode.editor.open';

export class Opener {
  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly dataDir: () => string,
    private readonly codexDir: () => string = () => '',
    private readonly defaultProvider: () => ChatProvider = () => 'claude',
  ) {}

  currentFolder(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  isCurrent(folder: string): boolean {
    const current = this.currentFolder();
    return !!current && samePath(current, folder);
  }

  /** The folder is open in this window, or the open project lies somewhere inside it. */
  isCurrentOrAncestor(folder: string): boolean {
    const current = this.currentFolder();
    if (!current) return false;
    const c = normPath(current);
    const f = normPath(folder);
    return c === f || c.startsWith(f + path.sep);
  }

  /** Open requests of all windows, keyed by folder, without the expired ones. */
  private pendings(): Record<string, PendingOpen> {
    const stored = this.ctx.globalState.get<Record<string, PendingOpen>>(PENDING_KEY);
    // versions before 0.8 stored a single request
    if (!stored || typeof stored !== 'object' || 'folder' in stored) return {};
    const now = Date.now();
    return Object.fromEntries(Object.entries(stored).filter(([, p]) => now - p.createdAt <= PENDING_TTL_MS));
  }

  /**
   * Opening another folder restarts the extension host, so the chat to open is
   * remembered in globalState (shared by all windows) under that folder and picked
   * up by the window that ends up showing it.
   */
  async open(folder: string, target: ChatTarget, newWindow: boolean): Promise<void> {
    if (!newWindow && this.isCurrent(folder)) {
      log.info(`open ${folder}: already open here, chat ${JSON.stringify(target)}`);
      await this.openChat(folder, target);
      return;
    }
    const all = this.pendings();
    all[normPath(folder)] = { folder, target, createdAt: Date.now() };
    await this.ctx.globalState.update(PENDING_KEY, all);
    const toOpen =
      newWindow && this.isCurrent(folder) ? ensureWorkspaceFile(this.ctx.globalStorageUri.fsPath, folder) : folder;
    log.info(`open ${toOpen} ${newWindow ? 'in a new window' : 'in this window'}, then chat ${JSON.stringify(target)}`);
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(toOpen), { forceNewWindow: newWindow });
  }

  /** The open request for the folder of this window, if any; it is removed once taken. */
  async takePending(): Promise<PendingOpen | undefined> {
    const current = this.currentFolder();
    if (!current) return undefined;
    const all = this.pendings();
    const key = normPath(current);
    const pending = all[key];
    if (!pending) return undefined;
    delete all[key];
    await this.ctx.globalState.update(PENDING_KEY, all);
    return pending;
  }

  async openChat(folder: string, target: ChatTarget): Promise<void> {
    if (target.kind === 'none') return;
    let sessionId = target.kind === 'session' ? target.id : undefined;
    let provider = target.provider ?? this.defaultProvider();
    if (target.kind === 'last') {
      const latest = listSessionFiles(this.dataDir(), folder, this.codexDir())[0];
      sessionId = latest?.id;
      provider = latest?.provider ?? provider;
    }
    if (provider === 'codex') {
      const codex = vscode.extensions.getExtension('openai.chatgpt');
      if (!codex) {
        void vscode.window.showWarningMessage('Для открытия чатов Codex установите расширение OpenAI Codex.');
        return;
      }
      if (!codex.isActive) await codex.activate();
      if (sessionId) {
        await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.parse(codexChatResource(sessionId)), 'chatgpt.conversationEditor');
        return;
      }
      const resource = newCodexChatResource();
      try {
        await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.parse(resource), 'chatgpt.conversationEditor');
        log.info(`new Codex chat ${resource} for ${folder}`);
      } catch (e) {
        log.warn(`new Codex chat ${resource} failed, using chatgpt.newCodexPanel: ${e}`);
        await vscode.commands.executeCommand('chatgpt.newCodexPanel');
      }
      return;
    }
    const ext = vscode.extensions.getExtension(CLAUDE_EXTENSION);
    if (!ext) {
      log.warn('Claude Code extension is not installed; cannot open a chat');
      const install = 'Установить';
      const choice = await vscode.window.showWarningMessage(
        'Для открытия чатов нужно расширение Claude Code.',
        install,
      );
      if (choice === install) {
        await vscode.commands.executeCommand('workbench.extensions.search', CLAUDE_EXTENSION);
      }
      return;
    }
    if (!ext.isActive) await ext.activate();

    log.info(`${CLAUDE_OPEN}(${sessionId ?? 'new conversation'}) for ${folder}`);
    // without a session id Claude Code starts a new conversation
    await vscode.commands.executeCommand(CLAUDE_OPEN, sessionId);
  }
}
