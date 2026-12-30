'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { adjust, evaluate, tiers } = require('../src/engine.js');
const { sample, brokenRules } = require('../tools/sample.js');
const counts = (students, assignment, classNos) => { const t = tiers(students); return [0, 1, 2].map((k) => classNos.map((c) => students.filter((s) => assignment[s.id] === c && t.get(s.id) === k).length)); };
const gap = (list) => Math.max(...list) - Math.min(...list);

test('다시 배정하면 반 평균을 맞추면서 상위·중위·하위 인원도 고르게 나눈다', () => {
  for (const seed of [5, 23]) {
    const students = sample({ n: 210, classes: 7, seed }), rules = brokenRules(students, 6), r = adjust(students, rules, { fresh: true });
    assert.ok(r.ok);
    for (const list of counts(students, r.assignment, [1, 2, 3, 4, 5, 6, 7])) assert.ok(gap(list) <= 2, list.join());
    const e = evaluate(students, rules, r.assignment);
    assert.ok(e.gap < 2, `평균 차이 ${e.gap}`);
    assert.strictEqual(e.broken.length, 0);
  }
});
test('남녀 반이 따로면 같은 성별의 반끼리 상위·중위·하위 인원을 맞춘다', () => {
  const students = sample({ n: 210, classes: 7, seed: 5, split: 3 }), r = adjust(students, [], { fresh: true });
  assert.ok(r.ok);
  for (const nos of [[1, 2, 3], [4, 5, 6, 7]]) for (const list of counts(students, r.assignment, nos)) assert.ok(gap(list) <= 2, list.join());
});
