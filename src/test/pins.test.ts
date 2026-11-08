import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { isPinned, pin, unpin, dropOnPinned } from '../pins';

const p = (name: string) => path.join(path.sep, 'Project', name);
const [A, B, C, D, E, X] = ['A', 'B', 'C', 'D', 'E', 'X'].map(p);

test('pin adds folders to the end and skips those already pinned', () => {
  assert.deepEqual(pin([A, B], [C, A]), [A, B, C]);
  assert.deepEqual(pin([A], [B, B]), [A, B]);
  assert.deepEqual(pin([A], [A + path.sep]), [A]);
});

test('unpin removes folders and keeps the order of the rest', () => {
  assert.deepEqual(unpin([A, B, C], [B]), [A, C]);
  assert.deepEqual(unpin([A, B], [X]), [A, B]);
});

test('pinned paths compare without regard to case on Windows', { skip: process.platform !== 'win32' }, () => {
  assert.equal(isPinned([A], A.toLowerCase()), true);
  assert.deepEqual(unpin([A, B], [B.toUpperCase()]), [A]);
});

test('a folder dragged down the list lands right after the one it was dropped on', () => {
  assert.deepEqual(dropOnPinned([A, B, C, D], [A], C), [B, C, A, D]);
});

test('a folder dragged up the list lands right before the one it was dropped on', () => {
  assert.deepEqual(dropOnPinned([A, B, C, D], [D], B), [A, D, B, C]);
});

test('an unpinned folder dropped on a pinned one gets pinned in its place', () => {
  assert.deepEqual(dropOnPinned([A, B, C], [X], B), [A, X, B, C]);
});

test('several dragged folders move together in their pinned order', () => {
  assert.deepEqual(dropOnPinned([A, B, C, D, E], [B, A], D), [C, D, A, B, E]);
});

test('dropping on an unpinned folder or on itself changes nothing', () => {
  assert.deepEqual(dropOnPinned([A, B, C], [A], X), [A, B, C]);
  assert.deepEqual(dropOnPinned([A, B, C], [B], B), [A, B, C]);
});
