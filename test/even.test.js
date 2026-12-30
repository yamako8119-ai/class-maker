'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { adjust, evaluate } = require('../src/engine.js');
const { sample } = require('../tools/sample.js');

test('고르게 배정할 학생은 가배정을 유지하든 다시 배정하든 반마다 고르게 흩어진다', () => {
  const students = sample({ n: 210, classes: 7, seed: 5 });
  for (const n of [1, 5, 7, 16, 24]) {
    // 한 반에 몰린 경우부터 섞인 경우까지: 앞쪽 두 반에서 고른다
    const ids = students.filter((s) => s.classNo <= 2).slice(0, n).map((s) => s.id), rules = [{ type: 'even', ids }];
    for (const fresh of [false, true]) {
      const r = adjust(students, rules, { fresh });
      assert.ok(r.ok);
      const per = [1, 2, 3, 4, 5, 6, 7].map((c) => ids.filter((id) => r.assignment[id] === c).length);
      assert.ok(Math.max(...per) - Math.min(...per) <= 1, `${n}명 ${fresh} ${per}`);
      assert.deepStrictEqual(evaluate(students, rules, r.assignment).broken, []);
    }
  }
});
test('남녀 반이 따로면 고르게 나눌 인원도 성적도 같은 성별의 반끼리 맞춘다', () => {
  const spread = (v) => Math.max(...v) - Math.min(...v);
  for (const seed of [6, 7, 8]) {
    const students = sample({ n: 200, classes: 8, split: 4, seed });
    const of = (g, n) => students.filter((s) => s.gender === g).slice(0, n).map((s) => s.id), ids = [...of('M', 8), ...of('F', 2)];
    for (const type of ['even', 'special', 'spread']) for (const fresh of [false, true]) {
      const rules = [{ type, ids }], r = adjust(students, rules, { fresh });
      assert.ok(r.ok);
      const per = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => ids.filter((id) => r.assignment[id] === c).length);
      assert.deepStrictEqual([per.slice(0, 4), per.slice(4).sort()], [[2, 2, 2, 2], [0, 0, 1, 1]], `${type} ${seed}`);
      assert.deepStrictEqual(evaluate(students, rules, r.assignment).broken, []);
    }
    const fresh = evaluate(students, [], adjust(students, [], { fresh: true }).assignment).classes.map((c) => c.mean);
    assert.ok(spread(fresh.slice(0, 4)) < 1.5 && spread(fresh.slice(4)) < 1.5, `${seed}: ${fresh}`);
    // 한 반에 몰리면 여전히 못 지킨 것으로 본다
    const bad = Object.fromEntries(students.map((s) => [s.id, s.classNo]));
    ids.slice(0, 8).forEach((id) => { bad[id] = 1; });
    assert.ok(evaluate(students, [{ type: 'even', ids }], bad).broken.length);
  }
});
