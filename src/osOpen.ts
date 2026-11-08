import { spawn } from 'child_process';

/**
 * How the system file manager is started on the folder itself. VS Code's `revealFileInOS`
 * opens the folder that holds it instead, with it selected.
 */
export function folderOpenCommand(platform: NodeJS.Platform, folder: string): { command: string; args: string[] } {
  const command = platform === 'win32' ? 'explorer.exe' : platform === 'darwin' ? 'open' : 'xdg-open';
  return { command, args: [folder] };
}

/** Resolves once the file manager has started; rejects when it could not be started. */
export function openFolderInOS(folder: string): Promise<void> {
  const { command, args } = folderOpenCommand(process.platform, folder);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
