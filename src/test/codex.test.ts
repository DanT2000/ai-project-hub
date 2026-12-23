import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { listCodexSessions, codexChatResource } from '../codex';
import { listSessionFiles } from '../chatSources';
import { slugFor } from '../sessions';
import { buildChatIndex } from '../projects';
import { updateIndex, searchChats } from '../search';

const ID = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const message = (role: string, text: string, channel?: string) => ({ type: 'response_item', payload: { type: 'message', role, channel, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
function fixture(t: any) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cph-codex-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const codex = path.join(root, 'codex');
  const claude = path.join(root, 'claude');
  const project = path.join(root, 'Проект');
  fs.mkdirSync(project);
  function rollout(id = ID, extra: object = {}, folder = project) {
    const file = path.join(codex, 'sessions', '2026', '12', '11', `rollout-2026-12-11T00-00-00-${id}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id, cwd: folder, ...extra } }) + '\n');
    return file;
  }
  return { root, codex, claude, project, rollout };
}

test('Codex discovers active project chats, ignores spawned agents and tolerates a partial title index', t => {
  const f = fixture(t);
  f.rollout();
  f.rollout(OTHER, { source: { subagent: { thread_spawn: {} } } });
  fs.writeFileSync(path.join(f.codex, 'session_index.jsonl'), [
    JSON.stringify({ id: ID, thread_name: 'Old name' }),
    JSON.stringify({ id: ID, thread_name: 'Новое имя' }), '{broken',
  ].join('\n'));
  const archived = path.join(f.codex, 'archived_sessions');
  fs.mkdirSync(archived);
  fs.writeFileSync(path.join(archived, `rollout-${OTHER}.jsonl`), '{}');
  const sessions = listCodexSessions(f.codex);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].cwd, f.project);
  assert.equal(sessions[0].title, 'Новое имя');
  assert.equal(listCodexSessions(path.join(f.root, 'missing')).length, 0);
});

test('Claude and Codex chats keep their providers, exact folders and combined project counts', t => {
  const f = fixture(t);
  const file = f.rollout();
  f.rollout(OTHER, {}, path.join(f.project, 'Child'));
  const dir = path.join(f.claude, 'projects', slugFor(f.project));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ID + '.jsonl'), JSON.stringify({ type: 'user', cwd: f.project, message: { content: 'Claude prompt' } }) + '\n');
  fs.utimesSync(file, new Date('2030-01-01'), new Date('2030-01-01'));
  const chats = listSessionFiles(f.claude, f.project, f.codex);
  assert.deepEqual(chats.map(c => c.provider), ['codex', 'claude']);
  assert.equal(chats[0].id, chats[1].id);
  const index = buildChatIndex(f.claude, f.codex);
  assert.equal(index.folders.find(x => x.path === f.project)?.count, 2);
});

test('Codex search indexes actual messages, ignores injected context, reasoning and tool output, and catches up partial lines', async t => {
  const f = fixture(t);
  const file = f.rollout();
  const records = [message('user', '<environment_context>secretcontext</environment_context>'), message('user', 'Почини сборку'),
    message('assistant', 'Проверяю проект'), message('assistant', 'privatereasoning', 'analysis'),
    { type: 'response_item', payload: { type: 'function_call_output', output: 'secrettool' } }];
  fs.appendFileSync(file, records.map(r => JSON.stringify(r)).join('\n') + '\n');
  const partial = JSON.stringify(message('assistant', 'Сборка исправлена'));
  fs.appendFileSync(file, partial.slice(0, -3));
  let chats = await updateIndex(f.claude, [], undefined, f.codex);
  assert.equal(chats[0].provider, 'codex');
  assert.equal(chats[0].cwd, f.project);
  assert.equal(chats[0].aiTitle, 'Почини сборку');
  assert.equal(searchChats(chats, 'сборку', () => '').length, 1);
  assert.doesNotMatch(chats[0].text, /secretcontext|privatereasoning|secrettool|исправлена/);
  fs.appendFileSync(file, partial.slice(-3) + '\n');
  chats = await updateIndex(f.claude, chats, undefined, f.codex);
  assert.match(chats[0].text, /Сборка исправлена/);
  fs.writeFileSync(path.join(f.codex, 'session_index.jsonl'), JSON.stringify({ id: ID, thread_name: 'Renamed' }) + '\n');
  chats = await updateIndex(f.claude, chats, undefined, f.codex);
  assert.equal(chats[0].aiTitle, 'Renamed');
  assert.equal(chats[0].text.split('Почини сборку').length, 2);
});

test('Codex resource opens a local conversation and rejects invalid IDs', () => {
  assert.equal(codexChatResource(ID), `openai-codex://route/local/${ID}`);
  assert.throws(() => codexChatResource('../' + ID));
});
