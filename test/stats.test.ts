import {
  wilsonInterval,
  ruleOfThreeUpperBound,
  runsNeededForBound,
  classify
} from "../src/scout/stats.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

test('wilsonInterval basic', () => {
  const { low, high } = wilsonInterval(2, 10);
  assert(low < 0.5 && high > 0.05);
});

test('wilsonInterval throws on bad args', () => {
  assert.throws(() => wilsonInterval(-1, 5));
  assert.throws(() => wilsonInterval(6, 5));
  assert.throws(() => wilsonInterval(1, 0));
});

test('ruleOfThreeUpperBound', () => {
  assert.equal(ruleOfThreeUpperBound(3), 1);
  assert.throws(() => ruleOfThreeUpperBound(0));
});

test('runsNeededForBound', () => {
  assert.equal(runsNeededForBound(0.5), 6);
  assert.throws(() => runsNeededForBound(0));
  assert.throws(() => runsNeededForBound(1));
});

test('classify strictly', () => {
  assert.equal(classify(['skipped', 'passed']), 'insufficient');
  assert.equal(classify(['passed', 'passed', 'skipped']), 'stable-pass');
  assert.equal(classify(['failed', 'skipped', 'failed']), 'stable-fail');
  assert.equal(classify(['passed', 'failed', 'skipped']), 'flaky');
  assert.equal(classify(['passed']), 'insufficient');
});
