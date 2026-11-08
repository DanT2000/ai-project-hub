import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DoubleClickDetector, ClickLog, singleAddition } from '../clicks';

function clock() {
  let now = 0;
  return { now: () => now, at: (t: number) => (now = t) };
}

test('two clicks on the same item within the window are a double click', () => {
  const c = clock();
  const d = new DoubleClickDetector(400, c.now);
  c.at(0);
  assert.equal(d.click('a'), false);
  c.at(250);
  assert.equal(d.click('a'), true);
});

test('a third click starts over instead of counting as another double click', () => {
  const c = clock();
  const d = new DoubleClickDetector(400, c.now);
  c.at(0);
  d.click('a');
  c.at(200);
  d.click('a');
  c.at(300);
  assert.equal(d.click('a'), false);
});

test('clicks on different items or too far apart are not a double click', () => {
  const c = clock();
  const d = new DoubleClickDetector(400, c.now);
  c.at(0);
  d.click('a');
  c.at(100);
  assert.equal(d.click('b'), false);
  c.at(700);
  assert.equal(d.click('b'), false);
});

test('singleAddition finds the one item a Ctrl+click added, also to an empty selection', () => {
  assert.equal(singleAddition([], ['a']), 'a');
  assert.equal(singleAddition(['a'], ['a', 'b']), 'b');
  assert.equal(singleAddition(['a', 'b'], ['b', 'a', 'c']), 'c');
});

test('singleAddition ignores removals (Escape, a refresh dropping items), replacements and ranges', () => {
  assert.equal(singleAddition(['a', 'b'], ['b']), undefined);
  assert.equal(singleAddition(['a'], []), undefined);
  assert.equal(singleAddition(['a'], ['b']), undefined);
  assert.equal(singleAddition(['a'], ['a', 'b', 'c']), undefined);
  assert.equal(singleAddition(['a'], ['a']), undefined);
});

test('ClickLog tells whether any item command ran near a moment, before or after it', () => {
  const c = clock();
  const log = new ClickLog(c.now);
  assert.equal(log.clickedNear(1000, 300), false);
  c.at(900);
  log.record();
  assert.equal(log.clickedNear(1000, 300), true);
  assert.equal(log.clickedNear(800, 300), true);
  assert.equal(log.clickedNear(1500, 300), false);
});
