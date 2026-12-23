import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// Exercise the real opener across the VS Code API boundary without launching editors in tests.
const Module = require('node:module');
const originalLoad = Module._load;
const commands: unknown[][] = [];
let folder = '';
const vscode = {
  workspace: { get workspaceFolders() { return [{ uri: { fsPath: folder } }]; } },
  extensions: { getExtension: () => ({ isActive: true }) },
  commands: { executeCommand: async (...args: unknown[]) => { commands.push(args); } },
  Uri: { parse: (uri: string) => uri, file: (file: string) => file },
};
Module._load = function (id: string, ...args: unknown[]) {
  return id === 'vscode' ? vscode : originalLoad.call(this, id, ...args);
};
const { Opener } = require('../opener') as typeof import('../opener');
Module._load = originalLoad;
const ID = '11111111-1111-1111-1111-111111111111';
function context() {
  const values = new Map<string, unknown>();
  return { globalState: { get: (key: string) => values.get(key), update: async (key: string, value: unknown) => { values.set(key, value); } } } as any;
}

test('opening a selected Codex chat uses its custom editor; a new chat uses the Codex panel', async () => {
  commands.length = 0;
  const opener = new Opener(context(), () => '');
  await opener.openChat('project', { kind: 'session', id: ID, provider: 'codex' });
  await opener.openChat('project', { kind: 'new', provider: 'codex' });
  await opener.openChat('project', { kind: 'session', id: ID, provider: 'claude' });
  assert.deepEqual(commands, [
    ['vscode.openWith', `openai-codex://route/local/${ID}`, 'chatgpt.conversationEditor'],
    ['chatgpt.newCodexPanel'], ['claude-vscode.editor.open', ID],
  ]);
});

test('switching project windows preserves the Codex provider and requested chat', async () => {
  commands.length = 0;
  const ctx = context();
  folder = path.resolve('old-project');
  const targetFolder = path.resolve('new-project');
  const opener = new Opener(ctx, () => '');
  await opener.open(targetFolder, { kind: 'session', id: ID, provider: 'codex' }, true);
  assert.deepEqual(commands[0], ['vscode.openFolder', targetFolder, { forceNewWindow: true }]);
  folder = targetFolder;
  const nextWindow = new Opener(ctx, () => '');
  const pending = await nextWindow.takePending();
  assert.deepEqual(pending?.target, { kind: 'session', id: ID, provider: 'codex' });
  assert.equal(await nextWindow.takePending(), undefined);
  await nextWindow.openChat(pending!.folder, pending!.target);
  assert.equal(commands[1][0], 'vscode.openWith');
});

test('opening a project resumes its most recent Codex chat even when the default is Claude', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cph-opener-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sessions = path.join(root, 'sessions', '2026', '12', '11');
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(sessions, `rollout-${ID}.jsonl`), JSON.stringify({ type: 'session_meta', payload: { id: ID, cwd: root } }) + '\n');
  commands.length = 0;
  const opener = new Opener(context(), () => path.join(root, 'claude'), () => root, () => 'claude');
  await opener.openChat(root, { kind: 'last' });
  assert.deepEqual(commands, [['vscode.openWith', `openai-codex://route/local/${ID}`, 'chatgpt.conversationEditor']]);
});
