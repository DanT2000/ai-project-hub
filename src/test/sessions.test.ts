import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { slugFor, parseSessionMeta, listSessionFiles, readSessionTitle, readSessionCwd } from '../sessions';

const ID1 = '11111111-1111-1111-1111-111111111111';
const ID2 = '22222222-2222-2222-2222-222222222222';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cph-'));
}

test('slugFor replaces every non-alphanumeric char with a dash', () => {
  assert.equal(slugFor('d:\\Project\\Sift'), 'd--Project-Sift');
  assert.equal(slugFor('D:\\Project\\Настройки\\Мой Компьтер'), 'D--Project-----------------------');
  assert.equal(slugFor('/home/u/my.app'), '-home-u-my-app');
});

test('parseSessionMeta prefers the last custom-title over ai-title', () => {
  const head = [
    JSON.stringify({ type: 'ai-title', aiTitle: 'Первое' }),
    JSON.stringify({ type: 'custom-title', customTitle: 'Старое имя' }),
  ].join('\n');
  const tail = [
    JSON.stringify({ type: 'ai-title', aiTitle: 'Позднее' }),
    JSON.stringify({ type: 'custom-title', customTitle: 'Моё имя' }),
  ].join('\n');
  assert.equal(parseSessionMeta(head, tail).title, 'Моё имя');
});

test('parseSessionMeta uses the last ai-title when not renamed', () => {
  const head = JSON.stringify({ type: 'ai-title', aiTitle: 'Первое' });
  const tail = 'обрезанная строка"}\n' + JSON.stringify({ type: 'ai-title', aiTitle: 'Итоговое' });
  assert.equal(parseSessionMeta(head, tail).title, 'Итоговое');
});

test('parseSessionMeta falls back to the first real user prompt', () => {
  const head = [
    JSON.stringify({ type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
    JSON.stringify({ type: 'user', isMeta: true, message: { role: 'user', content: 'служебное' } }),
    JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'Почини сборку андроида' }] } }),
  ].join('\n');
  assert.equal(parseSessionMeta(head, '').title, 'Почини сборку андроида');
});

test('parseSessionMeta tolerates garbage and returns no title', () => {
  assert.equal(parseSessionMeta('not json\n{broken', '').title, undefined);
});

test('listSessionFiles merges slug dirs regardless of drive-letter case, newest first', () => {
  const data = tmp();
  const folder = 'd:\\Project\\Sift';
  const a = path.join(data, 'projects', 'd--Project-Sift');
  const b = path.join(data, 'projects', 'D--Project-Sift');
  fs.mkdirSync(a, { recursive: true });
  fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(a, `${ID1}.jsonl`), '{}');
  fs.writeFileSync(path.join(b, `${ID2}.jsonl`), '{}');
  fs.writeFileSync(path.join(a, 'notes.txt'), 'x');
  fs.utimesSync(path.join(a, `${ID1}.jsonl`), new Date('2026-01-01'), new Date('2026-01-01'));
  fs.utimesSync(path.join(b, `${ID2}.jsonl`), new Date('2026-02-01'), new Date('2026-02-01'));

  const list = listSessionFiles(data, folder);
  assert.deepEqual(list.map(s => s.id), [ID2, ID1]);
});

test('listSessionFiles separates projects whose non-ASCII paths collide into one slug', () => {
  const data = tmp();
  const mine = 'D:\\Project\\Мой';
  const other = 'D:\\Project\\Чей';
  assert.equal(slugFor(mine), slugFor(other));
  const dir = path.join(data, 'projects', slugFor(mine));
  fs.mkdirSync(dir, { recursive: true });
  const rec = (cwd: string) => JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'x' } }) + '\n';
  fs.writeFileSync(path.join(dir, `${ID1}.jsonl`), JSON.stringify({ type: 'ai-title', aiTitle: 't' }) + '\n' + rec(mine));
  fs.writeFileSync(path.join(dir, `${ID2}.jsonl`), rec(other));

  assert.deepEqual(listSessionFiles(data, mine).map(s => s.id), [ID1]);
  assert.deepEqual(listSessionFiles(data, other).map(s => s.id), [ID2]);
});

test('readSessionCwd finds a cwd that comes after a very long first record', () => {
  const dir = tmp();
  const file = path.join(dir, `${ID1}.jsonl`);
  const pasted = JSON.stringify({ type: 'queue-operation', content: 'я'.repeat(120_000) }) + '\n';
  fs.writeFileSync(file, pasted + JSON.stringify({ type: 'user', cwd: 'D:\\Project\\Далеко' }) + '\n');
  assert.equal(readSessionCwd(file), 'D:\\Project\\Далеко');
});

test('a chat with no readable cwd is not shown in another project that only shares the slug folder', () => {
  const data = tmp();
  const mine = 'D:\\Project\\Мой';
  const other = 'D:\\Project\\Чей';
  const dir = path.join(data, 'projects', slugFor(mine));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${ID1}.jsonl`), JSON.stringify({ type: 'user', cwd: other }) + '\n');
  fs.writeFileSync(path.join(dir, `${ID2}.jsonl`), JSON.stringify({ type: 'ai-title', aiTitle: 'без cwd' }) + '\n');

  assert.deepEqual(listSessionFiles(data, mine).map(s => s.id), []);
  // only one project's chats are known here, so the unplaced chat is taken to be its
  assert.deepEqual(listSessionFiles(data, other).map(s => s.id).sort(), [ID1, ID2]);
});

test('a chat with no readable cwd still shows when its slug folder belongs to one project', () => {
  const data = tmp();
  const folder = 'D:\\Project\\Solo';
  const dir = path.join(data, 'projects', slugFor(folder));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${ID1}.jsonl`), JSON.stringify({ type: 'ai-title', aiTitle: 'без cwd' }) + '\n');
  assert.deepEqual(listSessionFiles(data, folder).map(s => s.id), [ID1]);
});

test('listSessionFiles returns [] when there are no chats', () => {
  assert.deepEqual(listSessionFiles(tmp(), 'C:\\nothing'), []);
});

test('readSessionTitle reads head and tail of a large file', () => {
  const dir = tmp();
  const file = path.join(dir, `${ID1}.jsonl`);
  const filler = JSON.stringify({ type: 'assistant', text: 'x'.repeat(1000) }) + '\n';
  fs.writeFileSync(
    file,
    JSON.stringify({ type: 'ai-title', aiTitle: 'Начало' }) + '\n' +
      filler.repeat(1000) +
      JSON.stringify({ type: 'custom-title', customTitle: 'Конец' }) + '\n',
  );
  assert.equal(readSessionTitle(file), 'Конец');
});
