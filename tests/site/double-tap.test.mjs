// Two taps close together turn a guide step's photo over (web/src/lib/doubleTap.ts), without a browser: a phone does not always
// send the browser's double click, so two clicks within the delay act, and a tap on a control inside is that control's.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { onDoubleTap } from '../../web/src/lib/doubleTap.ts';

const zone = () => ({ dataset: {} });
const tap = (handler, on, at, target = { closest: () => null }) =>
  handler({ currentTarget: on, target, timeStamp: at });

test('two taps within the delay act once; a third starts again', () => {
  let acts = 0;
  const handler = onDoubleTap(() => acts++);
  const z = zone();
  tap(handler, z, 1000);
  assert.equal(acts, 0);
  tap(handler, z, 1200);
  assert.equal(acts, 1);
  tap(handler, z, 1300);
  assert.equal(acts, 1);
});

test('two taps too far apart are two single taps', () => {
  let acts = 0;
  const handler = onDoubleTap(() => acts++);
  const z = zone();
  tap(handler, z, 1000);
  tap(handler, z, 1500);
  assert.equal(acts, 0);
  tap(handler, z, 1700);
  assert.equal(acts, 1);
});

test('a tap on a button or a link inside is never half of a double tap', () => {
  let acts = 0;
  const handler = onDoubleTap(() => acts++);
  const z = zone();
  const button = { closest: selector => (selector.includes('button') ? {} : null) };
  tap(handler, z, 1000, button);
  tap(handler, z, 1100, button);
  assert.equal(acts, 0);
});
