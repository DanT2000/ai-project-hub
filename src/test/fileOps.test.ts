import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { nameProblem, planTransfer, renameSelection, copyName, outermost, sameName, driveLetterPath } from '../fileOps';

const p = (...parts: string[]) => path.join(path.sep, 'proj', ...parts);

test('nameProblem accepts ordinary names and rejects empty, reserved and illegal ones', () => {
  assert.equal(nameProblem('notes.txt'), undefined);
  assert.equal(nameProblem('  Пекарня Видео  '), undefined);
  assert.ok(nameProblem(''));
  assert.ok(nameProblem('   '));
  assert.ok(nameProblem('a/b'));
  assert.ok(nameProblem('what?.txt'));
  assert.ok(nameProblem('..'));
  assert.ok(nameProblem('name.'));
});

test('nameProblem rejects names Windows reserves for devices', () => {
  assert.ok(nameProblem('CON'));
  assert.ok(nameProblem('nul.txt'));
  assert.ok(nameProblem('com1'));
  assert.equal(nameProblem('console.log'), undefined);
});

test('outermost drops items that sit inside another selected item', () => {
  assert.deepEqual(outermost([p('a'), p('a', 'x.txt'), p('a', 'deep', 'y'), p('b.txt')]), [p('a'), p('b.txt')]);
  assert.deepEqual(outermost([p('ab'), p('a')]), [p('ab'), p('a')]);
});

test('sameName treats a change of letter case as the same name on Windows only', () => {
  assert.equal(sameName('readme.md', 'readme.md'), true);
  assert.equal(sameName('readme.md', 'README.md'), process.platform === 'win32');
  assert.equal(sameName('a.md', 'b.md'), false);
});

test('planTransfer maps each source into the target folder under its own name', () => {
  const plan = planTransfer([p('a', 'one.txt'), p('b', 'dir')], p('dest'));
  assert.deepEqual(plan, [
    { from: p('a', 'one.txt'), to: p('dest', 'one.txt') },
    { from: p('b', 'dir'), to: p('dest', 'dir') },
  ]);
});

test('planTransfer drops moves that would change nothing or put a folder inside itself', () => {
  assert.deepEqual(planTransfer([p('dest', 'same.txt')], p('dest')), []);
  assert.deepEqual(planTransfer([p('a')], p('a')), []);
  assert.deepEqual(planTransfer([p('a')], p('a', 'inner')), []);
});

test('planTransfer keeps only the outermost of nested selections', () => {
  const plan = planTransfer([p('a'), p('a', 'child.txt'), p('b.txt')], p('dest'));
  assert.deepEqual(
    plan.map(m => m.from),
    [p('a'), p('b.txt')],
  );
});

test('copyName keeps a free name and numbers copies like the Explorer', () => {
  assert.equal(copyName('report.docx', new Set()), 'report.docx');
  assert.equal(copyName('report.docx', new Set(['report.docx'])), 'report (копия).docx');
  assert.equal(copyName('report.docx', new Set(['report.docx', 'report (копия).docx'])), 'report (копия 2).docx');
  assert.equal(copyName('Пекарня Видео', new Set(['Пекарня Видео'])), 'Пекарня Видео (копия)');
  assert.equal(copyName('.env', new Set(['.env'])), '.env (копия)');
});

test('copyName compares names without regard to case on Windows', { skip: process.platform !== 'win32' }, () => {
  assert.equal(copyName('Report.docx', new Set(['report.docx'])), 'Report (копия).docx');
});

test('renameSelection selects the name without its extension', () => {
  assert.deepEqual(renameSelection('report.final.docx'), [0, 12]);
  assert.deepEqual(renameSelection('Makefile'), [0, 8]);
  assert.deepEqual(renameSelection('.gitignore'), [0, 10]);
});

test('driveLetterPath rebuilds the Windows path VS Code parsed into a drive-letter scheme', () => {
  // what Uri.parse("C:\\Users\\Admin\\Downloads\\Telegram Desktop\\7.png") yields
  const dropped = { scheme: 'C', path: '\\Users\\Admin\\Downloads\\Telegram Desktop\\7.png', fragment: '' };
  assert.equal(driveLetterPath(dropped), 'C:\\Users\\Admin\\Downloads\\Telegram Desktop\\7.png');
  assert.equal(driveLetterPath({ scheme: 'd', path: '\\Фото\\кадр', fragment: '2.png' }), 'd:\\Фото\\кадр#2.png');
});

test('driveLetterPath leaves proper URIs alone', () => {
  assert.equal(driveLetterPath({ scheme: 'file', path: '/c:/Users/a.png', fragment: '' }), undefined);
  assert.equal(driveLetterPath({ scheme: 'vscode-remote', path: '/home/a.png', fragment: '' }), undefined);
});
