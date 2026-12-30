'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tiers } = require('../src/engine.js');
const run = (scores) => [...tiers(scores.map((score, i) => ({ id: String(i), score }))).values()];

test('성적순으로 셋으로 나누고 성적이 없는 학생은 따로 둔다', () => {
  assert.deepStrictEqual(run([10, 90, null, 50, 80, 40, 20]), [2, 0, 3, 1, 0, 1, 2]);
  assert.deepStrictEqual(run([null, null]), [3, 3]);
});
test('동점인 학생은 같은 무리에 들어간다', () => {
  assert.deepStrictEqual(run([90, 80, 80, 80, 50, 40]), [0, 0, 0, 0, 2, 2]);
});
