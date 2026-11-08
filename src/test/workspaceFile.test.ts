import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ensureWorkspaceFile } from '../workspaceFile';

test('ensureWorkspaceFile writes a single-folder workspace named after the project', () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'cph-ws-'));
  const folder = path.join(os.tmpdir(), 'Мой проект');
  const file = ensureWorkspaceFile(storage, folder);

  assert.equal(path.basename(file), 'Мой проект.code-workspace');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).folders, [{ path: folder }]);
});

test('ensureWorkspaceFile leaves an existing workspace file and its settings alone', () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'cph-ws-'));
  const folder = path.join(os.tmpdir(), 'Keep');
  const file = ensureWorkspaceFile(storage, folder);
  const saved = JSON.stringify({ folders: [{ path: folder }], settings: { 'editor.tabSize': 2 } });
  fs.writeFileSync(file, saved);
  ensureWorkspaceFile(storage, folder);
  assert.equal(fs.readFileSync(file, 'utf8'), saved);
});

test('ensureWorkspaceFile keeps projects with the same name apart', () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'cph-ws-'));
  const a = ensureWorkspaceFile(storage, path.join(os.tmpdir(), 'A', 'App'));
  const b = ensureWorkspaceFile(storage, path.join(os.tmpdir(), 'B', 'App'));
  assert.notEqual(a, b);
  assert.equal(ensureWorkspaceFile(storage, path.join(os.tmpdir(), 'A', 'App')), a);
});
