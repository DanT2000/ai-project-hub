import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/**
 * VS Code never opens a folder in a second window — it focuses the window that has it.
 * A workspace file pointing at the same folder counts as a different workspace, so it can.
 */
export function ensureWorkspaceFile(storageDir: string, folder: string): string {
  const key = crypto.createHash('sha1').update(folder.toLowerCase()).digest('hex').slice(0, 12);
  const dir = path.join(storageDir, 'workspaces', key);
  const file = path.join(dir, `${path.basename(folder)}.code-workspace`);
  fs.mkdirSync(dir, { recursive: true });
  // VS Code saves that window's workspace settings into this file; keep them
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify({ folders: [{ path: folder }], settings: {} }, null, 2));
  }
  return file;
}
