import * as vscode from 'vscode';

let channel: vscode.LogOutputChannel | undefined;

/**
 * "Project Hub for Claude Code" in the Output panel. VS Code also writes it to
 * <logs>/window<N>/exthost/appswire.claude-project-hub/Project Hub for Claude Code.log.
 */
export function initLog(ctx: vscode.ExtensionContext): vscode.LogOutputChannel {
  channel = vscode.window.createOutputChannel('Project Hub for Claude Code', { log: true });
  ctx.subscriptions.push(channel);
  return channel;
}

export const log = {
  info: (message: string, ...args: unknown[]) => channel?.info(message, ...args),
  warn: (message: string, ...args: unknown[]) => channel?.warn(message, ...args),
  error: (message: string, error?: unknown) =>
    channel?.error(`${message}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`),
  show: () => channel?.show(true),
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Runs a command body, logging failures and telling the user where to look. */
export function guarded<A extends unknown[], R>(
  name: string,
  body: (...args: A) => R | Thenable<R>,
): (...args: A) => Promise<R | undefined> {
  return async (...args: A) => {
    try {
      return await body(...args);
    } catch (e) {
      log.error(`command ${name} failed`, e);
      const openLog = 'Открыть журнал';
      void vscode.window
        .showErrorMessage(`Project Hub for Claude Code: ${describeError(e)}`, openLog)
        .then(choice => choice === openLog && log.show());
      return undefined;
    }
  };
}

/** For tree providers: a failure is logged and the branch shows up empty instead of breaking the view. */
export function safely<T>(where: string, fallback: T, body: () => T): T {
  try {
    return body();
  } catch (e) {
    log.error(where, e);
    return fallback;
  }
}
