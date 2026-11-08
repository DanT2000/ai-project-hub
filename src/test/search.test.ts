import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  IndexedChat,
  blankEntry,
  catchUp,
  chatTitle,
  updateIndex,
  searchChats,
  snippet,
  loadIndex,
  saveIndex,
} from '../search';

const ID1 = '11111111-1111-1111-1111-111111111111';
const ID2 = '22222222-2222-2222-2222-222222222222';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cph-search-'));
}

const line = (rec: object) => JSON.stringify(rec) + '\n';
const user = (content: unknown, extra: object = {}) =>
  line({ type: 'user', ...extra, message: { role: 'user', content } });
const assistant = (content: unknown, extra: object = {}) =>
  line({ type: 'assistant', ...extra, message: { role: 'assistant', content } });

function chatFile(dir: string, id: string, body: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  fs.writeFileSync(file, body);
  return file;
}

const entry = (over: Partial<IndexedChat>): IndexedChat => ({ ...blankEntry('x.jsonl'), ...over });

test('catchUp keeps the words of the conversation and leaves tool output and service records out', async () => {
  const file = chatFile(tmp(), ID1, [
    user('Сравни цены на Озоне и AliExpress', { cwd: 'D:\\Project\\Shop' }),
    assistant([
      { type: 'thinking', thinking: 'размышление' },
      { type: 'text', text: 'На Озоне доставка дороже.' },
      { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'echo секрет' } },
    ]),
    user([{ type: 'tool_result', tool_use_id: 't1', content: 'вывод команды секрет' }]),
    user('служебное мета', { isMeta: true }),
    user('<command-name>/clear</command-name>'),
    user([
      { type: 'text', text: '<ide_selection>выделение в редакторе</ide_selection>' },
      { type: 'text', text: 'А что с возвратом?' },
    ]),
    assistant([{ type: 'text', text: 'субагент болтает' }], { isSidechain: true }),
    line({ type: 'ai-title', aiTitle: 'Цены на маркетплейсах' }),
  ].join(''));
  const chat = blankEntry(file);
  assert.equal(await catchUp(chat), true);
  assert.equal(chat.id, ID1);
  assert.equal(chat.cwd, 'D:\\Project\\Shop');
  assert.equal(chatTitle(chat), 'Цены на маркетплейсах');
  for (const kept of ['Сравни цены на Озоне и AliExpress', 'На Озоне доставка дороже.', 'А что с возвратом?']) {
    assert.ok(chat.text.includes(kept), kept);
  }
  for (const dropped of ['секрет', 'служебное', '/clear', 'выделение', 'субагент', 'размышление']) {
    assert.ok(!chat.text.includes(dropped), dropped);
  }
});

test('chatTitle prefers a rename, then the title Claude gave, then the first prompt', () => {
  assert.equal(chatTitle(entry({ customTitle: 'Моё', aiTitle: 'От Claude', prompt: 'Первый' })), 'Моё');
  assert.equal(chatTitle(entry({ aiTitle: 'От Claude', prompt: 'Первый' })), 'От Claude');
  assert.equal(chatTitle(entry({ prompt: 'Первый' })), 'Первый');
  assert.equal(chatTitle(entry({})), undefined);
});

test('catchUp reads only what was added since, and waits for a line still being written', async () => {
  const file = chatFile(tmp(), ID1, user('первое сообщение', { cwd: 'D:\\p' }));
  const chat = blankEntry(file);
  await catchUp(chat);
  fs.appendFileSync(file, assistant([{ type: 'text', text: 'второе сообщение' }]));
  const third = user('третье сообщение');
  fs.appendFileSync(file, third.slice(0, 20));
  assert.equal(await catchUp(chat), true);
  assert.ok(chat.text.includes('второе сообщение'));
  assert.ok(!chat.text.includes('третье'));
  fs.appendFileSync(file, third.slice(20));
  await catchUp(chat);
  assert.ok(chat.text.includes('третье сообщение'));
  assert.equal(chat.text.split('первое сообщение').length - 1, 1);
  assert.equal(await catchUp(chat), false);
});

test('catchUp starts over when the file got shorter', async () => {
  const file = chatFile(tmp(), ID1, user('длинная старая переписка про AliExpress'));
  const chat = blankEntry(file);
  await catchUp(chat);
  fs.writeFileSync(file, user('новое'));
  await catchUp(chat);
  assert.ok(chat.text.includes('новое'));
  assert.ok(!chat.text.includes('AliExpress'));
});

test('updateIndex adds new chats, forgets deleted ones and reports progress', async () => {
  const data = tmp();
  const dir = path.join(data, 'projects', 'D--p');
  const first = chatFile(dir, ID1, user('про Озон', { cwd: 'D:\\p' }));
  const progress: string[] = [];
  let chats = await updateIndex(data, [], (done, total) => progress.push(`${done}/${total}`));
  assert.deepEqual(chats.map(c => c.id), [ID1]);
  assert.deepEqual(progress, ['1/1']);
  chatFile(dir, ID2, user('про Wildberries', { cwd: 'D:\\p' }));
  fs.writeFileSync(path.join(dir, 'not-a-chat.jsonl'), user('мусор'));
  fs.unlinkSync(first);
  chats = await updateIndex(data, chats);
  assert.deepEqual(chats.map(c => c.id), [ID2]);
});

test('searchChats finds chats that have every word, in any case, with ё as е and parts of words', () => {
  const label = (cwd?: string) => (cwd === 'D:\\Олег' ? 'Олег' : 'Магазин');
  const chats = [
    entry({ id: 'old', mtimeMs: 1, cwd: 'D:\\Shop', text: 'Доставка с Озона ещё не пришла' }),
    entry({ id: 'new', mtimeMs: 3, cwd: 'D:\\Shop', aiTitle: 'Озон и доставка' }),
    entry({ id: 'other', mtimeMs: 2, cwd: 'D:\\Олег', text: 'Про AliExpress' }),
  ];
  const ids = (query: string) => searchChats(chats, query, label).map(h => h.chat.id);
  assert.deepEqual(ids('озон ДОСТАВКА'), ['new', 'old']);
  assert.deepEqual(ids('еще'), ['old']);
  assert.deepEqual(ids('aliexpress олег'), ['other']);
  assert.deepEqual(ids('озон aliexpress'), []);
  assert.deepEqual(ids('  '), ['new', 'other', 'old']);
  assert.deepEqual(ids('(озон'), []);
});

test('searchChats shows the text around the first word found in the conversation', () => {
  const chat = entry({ text: 'Сначала про погоду.\n\nПотом   цены на Озоне и   доставку.' });
  const [hit] = searchChats([chat], 'озон', () => '');
  assert.equal(hit.snippet, 'Сначала про погоду. Потом цены на Озоне и доставку.');
  const [titleOnly] = searchChats([entry({ aiTitle: 'Озон', text: 'ничего' })], 'озон', () => '');
  assert.equal(titleOnly.snippet, undefined);
});

test('snippet cuts long text around the match and marks the cuts', () => {
  const text = 'а'.repeat(100) + 'ОЗОН' + 'б'.repeat(200);
  const cut = snippet(text, 100, 4);
  assert.ok(cut.startsWith('…'));
  assert.ok(cut.endsWith('…'));
  assert.ok(cut.includes('ОЗОН'));
  assert.ok(cut.length < 150);
});

test('saveIndex and loadIndex keep the chats, and an index of another format is ignored', () => {
  const file = path.join(tmp(), 'nested', 'search-index.json');
  const chats = [entry({ id: ID1, cwd: 'D:\\p', text: 'про Озон', size: 42 })];
  saveIndex(file, chats);
  assert.deepEqual(loadIndex(file), chats);
  fs.writeFileSync(file, JSON.stringify({ version: -1, chats }));
  assert.deepEqual(loadIndex(file), []);
  assert.deepEqual(loadIndex(path.join(tmp(), 'missing.json')), []);
});
