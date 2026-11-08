import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hiddenNames, sortEntries, Entry } from '../fileList';

test('hiddenNames takes plain and **/-prefixed names switched on in files.exclude', () => {
  const hidden = hiddenNames({
    '**/.git': true,
    '**/node_modules': false,
    'dist': true,
    '**/*.log': true,
    '**/.DS_Store': true,
    'build/out': true,
  });
  assert.deepEqual([...hidden].sort(), ['.DS_Store', '.git', 'dist']);
});

test('hiddenNames tolerates a missing setting', () => {
  assert.equal(hiddenNames(undefined).size, 0);
});

test('sortEntries puts folders first, then names in natural order, ignoring case', () => {
  const entries: Entry[] = [
    { name: 'b.txt', isDir: false },
    { name: 'src', isDir: true },
    { name: 'A.md', isDir: false },
    { name: 'file10.js', isDir: false },
    { name: 'file2.js', isDir: false },
    { name: '.github', isDir: true },
  ];
  assert.deepEqual(
    sortEntries(entries).map(e => e.name),
    ['.github', 'src', 'A.md', 'b.txt', 'file2.js', 'file10.js'],
  );
});
