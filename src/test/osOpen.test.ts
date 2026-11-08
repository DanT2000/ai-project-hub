import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderOpenCommand } from '../osOpen';

test('folderOpenCommand opens the folder itself with the system file manager', () => {
  assert.deepEqual(folderOpenCommand('win32', 'D:\\Работа\\Пекарня'), {
    command: 'explorer.exe',
    args: ['D:\\Работа\\Пекарня'],
  });
  assert.deepEqual(folderOpenCommand('darwin', '/Users/a/Проект'), { command: 'open', args: ['/Users/a/Проект'] });
  assert.deepEqual(folderOpenCommand('linux', '/home/a/p'), { command: 'xdg-open', args: ['/home/a/p'] });
});
