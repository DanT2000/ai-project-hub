import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildChatIndex, listProjects, topProjects } from '../projects';
import { slugFor } from '../sessions';

let n = 0;

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cph-p-'));
  const root = path.join(base, 'Project');
  const data = path.join(base, 'claude');
  const dir = (p: string) => fs.mkdirSync(path.join(root, p), { recursive: true });
  const file = (p: string) => {
    dir(path.dirname(p));
    fs.writeFileSync(path.join(root, p), 'x');
  };
  const chat = (folder: string, when: string) => {
    const cwd = path.join(root, folder);
    const slugDir = path.join(data, 'projects', slugFor(cwd));
    fs.mkdirSync(slugDir, { recursive: true });
    const id = `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
    const f = path.join(slugDir, `${id}.jsonl`);
    fs.writeFileSync(f, JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'hi' } }) + '\n');
    fs.utimesSync(f, new Date(when), new Date(when));
  };

  file('Alpha/notes.txt');
  file('Beta/package.json');
  file('Gamma/package.json');
  dir('Work/Inner');
  dir('Work/Other');
  dir('Work/Empty');
  file('Work/Deep/table.xlsx');
  dir('Work/Deep/Sub/Leaf');
  file('Code/package.json');
  dir('Code/src');
  dir('Code/node_modules/x');
  file('Code/apps/desktop/package.json');
  dir('.hidden');

  chat('Beta', '2026-03-01');
  chat('Gamma', '2026-05-01');
  chat('Work/Other', '2026-02-01');
  chat('Work/Inner', '2026-04-01');
  chat('Code/apps/desktop', '2026-01-15');
  return { root, index: buildChatIndex(data) };
}

const names = (list: { name: string }[]) => list.map(p => p.name);

test('top level: every folder, ordered by the latest chat anywhere inside it', () => {
  const { root, index } = setup();
  assert.deepEqual(names(listProjects(root, root, index)), ['Gamma', 'Work', 'Beta', 'Code', 'Alpha']);
});

test('folder kinds: code has project markers, group holds only folders, the rest are plain folders', () => {
  const { root, index } = setup();
  const kinds = Object.fromEntries(listProjects(root, root, index).map(p => [p.name, p.kind]));
  assert.deepEqual(kinds, { Gamma: 'code', Work: 'group', Beta: 'code', Code: 'code', Alpha: 'folder' });
});

test('a group lists all its subfolders, with or without chats', () => {
  const { root, index } = setup();
  assert.deepEqual(names(listProjects(root, path.join(root, 'Work'), index)), ['Inner', 'Other', 'Deep', 'Empty']);
});

test('a plain folder lists its subfolders at any depth', () => {
  const { root, index } = setup();
  const deep = path.join(root, 'Work', 'Deep');
  assert.deepEqual(names(listProjects(root, deep, index)), ['Sub']);
  assert.deepEqual(names(listProjects(root, path.join(deep, 'Sub'), index)), ['Leaf']);
  const sub = listProjects(root, deep, index)[0];
  assert.equal(sub.label, path.join('Work', 'Deep', 'Sub'));
  assert.equal(sub.hasChildren, true);
});

test('a code project lists only the folders below it that have chats, named by relative path', () => {
  const { root, index } = setup();
  const code = listProjects(root, path.join(root, 'Code'), index);
  assert.deepEqual(names(code), [path.join('apps', 'desktop')]);
  const top = listProjects(root, root, index).find(p => p.name === 'Code')!;
  assert.equal(top.hasChildren, true);
  assert.equal(top.sessionCount, 0);
  assert.equal(top.lastActivity?.toISOString().slice(0, 10), '2026-01-15');
});

test('a code project skips chat folders that no longer exist on disk', () => {
  const { root, index } = setup();
  fs.rmSync(path.join(root, 'Code', 'apps'), { recursive: true });
  assert.deepEqual(names(listProjects(root, path.join(root, 'Code'), index)), []);
});

test('a project carries its own chat count and dates', () => {
  const { root, index } = setup();
  const gamma = listProjects(root, root, index).find(p => p.name === 'Gamma')!;
  assert.equal(gamma.sessionCount, 1);
  assert.equal(gamma.lastChat?.toISOString().slice(0, 10), '2026-05-01');
  assert.equal(gamma.hasChildren, true);
  const alpha = listProjects(root, root, index).find(p => p.name === 'Alpha')!;
  assert.equal(alpha.hasChildren, false);
  assert.equal(alpha.lastActivity, undefined);
});

test('a missing folder yields an empty list', () => {
  const { index } = setup();
  const missing = path.join(os.tmpdir(), 'no-such-root-xyz');
  assert.deepEqual(listProjects(missing, missing, index), []);
});

test('pinned projects come from any depth in their pinned order, named by their folder', () => {
  const { root, index } = setup();
  const pinned = topProjects(root, undefined, [path.join(root, 'Work', 'Inner'), path.join(root, 'Alpha')], index);
  assert.deepEqual(names(pinned), ['Inner', 'Alpha']);
  assert.equal(pinned[0].label, path.join('Work', 'Inner'));
  assert.equal(pinned[0].lastChat?.toISOString().slice(0, 10), '2026-04-01');
});

test('pinned folders that are gone, outside the root or the root itself are left out, repeats too', () => {
  const { root, index } = setup();
  const alpha = path.join(root, 'Alpha');
  const pins = [path.join(root, 'Gone'), os.tmpdir(), root, alpha, alpha + path.sep];
  assert.deepEqual(names(topProjects(root, undefined, pins, index)), ['Alpha']);
});

test('sorted by name: every level lists its folders alphabetically instead of by the latest chat', () => {
  const { root, index } = setup();
  assert.deepEqual(names(listProjects(root, root, index, 'name')), ['Alpha', 'Beta', 'Code', 'Gamma', 'Work']);
  assert.deepEqual(names(listProjects(root, path.join(root, 'Work'), index, 'name')), [
    'Deep',
    'Empty',
    'Inner',
    'Other',
  ]);
});

test('sorted by name like the Windows Explorer: any case, numbers by value, Latin before Cyrillic', () => {
  const { root, index } = setup();
  const group = path.join(root, 'Mixed');
  for (const name of ['Проект 10', 'backup', 'Работа', 'Проект 2', 'Zeta', 'apple']) {
    fs.mkdirSync(path.join(group, name), { recursive: true });
  }
  assert.deepEqual(names(listProjects(root, group, index, 'name')), [
    'apple',
    'backup',
    'Zeta',
    'Проект 2',
    'Проект 10',
    'Работа',
  ]);
});

test('the open project comes first at the top, before the pinned ones, and only once', () => {
  const { root, index } = setup();
  const inner = path.join(root, 'Work', 'Inner');
  assert.deepEqual(names(topProjects(root, inner, [path.join(root, 'Alpha'), inner], index)), ['Inner', 'Alpha']);
});

test('an open folder that is the root itself or lies outside it stays off the top', () => {
  const { root, index } = setup();
  assert.deepEqual(names(topProjects(root, root, [path.join(root, 'Alpha')], index)), ['Alpha']);
  assert.deepEqual(names(topProjects(root, os.tmpdir(), [], index)), []);
});
