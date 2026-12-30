'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { adjust, clash, evaluate, suggest, changes, numbers, draftOf } = require('../src/engine.js');
const { sample, brokenRules } = require('../tools/sample.js');
const plain = { separateSameName: false };
const count = (students, at) => { const c = {}; students.forEach((s) => { const k = at[s.id] + s.gender; c[k] = (c[k] || 0) + 1; }); return c; };

test('어긋난 것이 없으면 가배정을 그대로 둔다', () => {
  const students = sample();
  assert.deepStrictEqual(adjust(students, [], plain).assignment, draftOf(students));
  const [a, b] = [students.find((s) => s.classNo === 1), students.find((s) => s.classNo === 2)];
  assert.deepStrictEqual(adjust(students, [{ type: 'separate', ids: [a.id, b.id], level: 'must' }], plain).assignment, draftOf(students));
});
test('두 명을 떼어 놓을 때는 두 명만 자리를 바꾸고 성적은 거의 그대로다', () => {
  const students = sample();
  const [a, b] = students.filter((s) => s.classNo === 3);
  const rules = [{ type: 'separate', ids: [a.id, b.id], level: 'must' }];
  const { assignment } = adjust(students, rules, plain);
  const list = changes(students, rules, assignment, plain);
  assert.strictEqual(list.length, 2);
  const cause = list.find((x) => x.broken.length), other = list.find((x) => !x.broken.length);
  assert.ok([a.id, b.id].includes(cause.id));
  assert.strictEqual(other.partner, cause.id);
  const before = evaluate(students, rules, draftOf(students), plain), after = evaluate(students, rules, assignment, plain);
  after.classes.forEach((c, i) => assert.ok(Math.abs(c.mean - before.classes[i].mean) < 0.2));
});
test('여러 규모와 학교 모양에서 조건을 지키고 반별 남녀 수는 가배정 그대로다', () => {
  for (let seed = 1; seed <= 16; seed++) {
    const classes = 4 + (seed % 8);
    const students = sample({ n: classes * 27 + seed, classes, seed, ratio: seed % 2 ? 0.51 : 0.67, split: seed % 4 === 3 ? 2 : 0 });
    const rules = brokenRules(students, 10, seed);
    const r = adjust(students, rules, { restarts: 3, iterations: 20000 });
    assert.ok(r.ok, `seed ${seed}: ${JSON.stringify(r)}`);
    assert.deepStrictEqual(count(students, r.assignment), count(students, draftOf(students)), `seed ${seed}`);
    // 엔진의 평가를 믿지 않고 직접 본다
    for (const rule of rules) {
      const nos = rule.ids.map((id) => r.assignment[id]);
      if (rule.level === 'must') assert.notStrictEqual(nos[0], nos[1]);
      if (rule.type === 'together') assert.strictEqual(nos[0], nos[1]);
    }
    const report = evaluate(students, rules, r.assignment), moved = changes(students, rules, r.assignment).length;
    // 남학생 반이 둘인데 이름이 같은 남학생이 셋이면 한 쌍은 남을 수밖에 없다
    const stuck = (b) => { const same = students.filter((s) => s.name === students.find((x) => x.id === b.ids[0]).name && s.gender === 'M'); return seed % 4 === 3 && b.ruleIndex < 0 && same.length > 2; };
    assert.deepStrictEqual(report.broken.filter((b) => !stuck(b)), [], `seed ${seed}`);
    // 어긋난 조건 하나마다 두 명이 자리를 바꾸는 정도를 넘지 않는다
    const wrong = evaluate(students, rules, draftOf(students)).broken.length;
    assert.ok(moved <= wrong * 2 + 2, `seed ${seed}: 어긋난 조건 ${wrong}개에 ${moved}명 옮김`);
  }
});
test('고르게 나누기와 "한 반에 몇 명까지"를 지킨다', () => {
  const students = sample();
  const ids = students.filter((s) => s.classNo <= 3).slice(0, 12).map((s) => s.id), six = students.slice(60, 66).map((s) => s.id);
  const rules = [{ type: 'spread', ids }, { type: 'separate', ids: six, level: 'soft', max: 2 }];
  const { assignment } = adjust(students, rules, plain);
  const most = (list) => Math.max(...Object.values(list.reduce((a, id) => ({ ...a, [assignment[id]]: (a[assignment[id]] || 0) + 1 }), {})));
  assert.ok(most(ids) <= 2 && most(six) <= 2);
  assert.deepStrictEqual(evaluate(students, rules, assignment, plain).broken, []);
});
test('같은 반이 된 동명이인을 떼어 놓는다', () => {
  const students = sample().map((s, i) => (i < 2 ? { ...s, name: '박다별' } : s));
  assert.ok(evaluate(students, [], draftOf(students)).broken.some((b) => b.ids.includes(students[0].id)));
  const { assignment } = adjust(students, []);
  assert.deepStrictEqual(evaluate(students, [], assignment).broken, []);
});
test('동명이인은 반드시 분리하고, 반 수보다 많으면 되는 만큼 나눈다', () => {
  const base = sample({ n: 60, classes: 3 }), ids = base.filter((s) => s.gender === 'M').slice(0, 4).map((s) => s.id);
  const named = (count) => base.map((s) => (ids.slice(0, count).includes(s.id) ? { ...s, name: '남궁가온' } : s));
  const at = (r) => ids.map((id) => r.assignment[id]);
  assert.strictEqual(new Set(at(adjust(named(3), [])).slice(0, 3)).size, 3);
  const four = adjust(named(4), []);
  assert.ok(four.ok);
  assert.strictEqual(new Set(at(four)).size, 3);
  assert.deepStrictEqual(adjust(named(2), [{ type: 'together', ids: ids.slice(0, 2) }]).conflictRules, [-1, 0]);
});
test('부딪치는 조건만 골라 알려 준다', () => {
  const students = sample({ n: 60, classes: 3 }), id = students.map((s) => s.id);
  const rules = [
    { type: 'separate', ids: [id[10], id[11]], level: 'must' }, { type: 'together', ids: [id[0], id[1]] },
    { type: 'together', ids: [id[1], id[2]] }, { type: 'separate', ids: [id[0], id[2]], level: 'must' },
  ];
  assert.deepStrictEqual(adjust(students, rules).conflictRules, [1, 2, 3]);
  assert.deepStrictEqual(adjust(students, [{ type: 'separate', ids: id.slice(0, 4), level: 'must' }]).conflictRules, [0]);
  // 남학생 반과 여학생 반이 따로면 남녀를 같은 반에 둘 수 없다
  const split = sample({ n: 120, classes: 4, split: 2 }), [boy, girl] = ['M', 'F'].map((g) => split.find((s) => s.gender === g).id);
  assert.deepStrictEqual(adjust(split, [{ type: 'together', ids: [boy, girl] }]).conflictRules, [0]);
  // 남학생 반이 둘뿐이면 남학생 셋은 떼어 놓을 수 없다
  const boys = split.filter((s) => s.gender === 'M').slice(0, 3).map((s) => s.id);
  assert.deepStrictEqual(adjust(split, [{ type: 'separate', ids: boys, level: 'must' }]).conflictRules, [0]);
  assert.match(adjust(students, [{ type: 'together', ids: [id[0], 'x'] }]).errors[0], /올린 파일에 없는 학생/);
});
test('반별 평균·편차·표준편차를 센다', () => {
  const s = (id, classNo, score) => ({ id, name: id, gender: 'M', score, classNo, number: 1 });
  const students = [s('a', 1, 60), s('b', 1, 80), s('c', 2, 90), s('d', 2, 90), s('e', 2, null)];
  const r = evaluate(students, [], draftOf(students));
  assert.strictEqual(r.mean, 80);
  assert.deepStrictEqual(r.classes.map((c) => [c.classNo, c.total, c.mean, c.diff, c.sd, c.noScore]), [[1, 2, 70, -10, 10, 0], [2, 3, 90, 10, 0, 1]]);
  assert.strictEqual(r.gap, 20);
});
test('번호: 가배정이 가나다순이면 다시 가나다순, 아니면 옮겨 온 학생만 빈 번호를 받는다', () => {
  const s = (name, gender, classNo, number) => ({ id: `${classNo}-${number}`, name, gender, score: 1, classNo, number });
  const order = (students, a, b) => { const at = { ...draftOf(students), [a]: Number(b[0]), [b]: Number(a[0]) }, no = numbers(students, at); return students.map((x) => `${at[x.id]}-${no[x.id]}`); };
  const abc = [s('가', 'M', 1, 1), s('다', 'M', 1, 2), s('나', 'M', 2, 1), s('라', 'M', 2, 2)];
  assert.deepStrictEqual(order(abc, '1-1', '2-2'), ['2-1', '1-1', '2-2', '1-2']);
  const boysFirst = [s('다', 'M', 1, 1), s('가', 'F', 1, 31), s('나', 'M', 2, 1), s('마', 'F', 2, 31)];
  assert.deepStrictEqual(order(boysFirst, '1-31', '2-31'), ['1-1', '2-31', '2-1', '1-31']);
  const free = [s('다', 'M', 1, 1), s('가', 'M', 1, 2), s('라', 'M', 2, 1), s('나', 'M', 2, 2)];
  assert.deepStrictEqual(order(free, '1-1', '2-2'), ['2-2', '1-2', '2-1', '1-1']);
});
test('남학생 무리는 남학생 반 안에서만 나누고, 남은 조건에는 몰린 학생만 적는다', () => {
  const students = sample({ n: 200, classes: 7, split: 4 });
  const ids = students.filter((s) => s.classNo === 1).slice(0, 4).map((s) => s.id), rules = [{ type: 'spread', ids }];
  assert.deepStrictEqual(evaluate(students, rules, draftOf(students), plain).broken.map((b) => [b.classNo, b.ids.length]), [[1, 4]]);
  const { assignment } = adjust(students, rules, plain);
  assert.deepStrictEqual(ids.map((id) => assignment[id]).sort(), [1, 2, 3, 4]);
  assert.deepStrictEqual(evaluate(students, rules, assignment, plain).broken, []);
});
test('기준성적이 100점 만점이든 총점이든 같은 결과가 나온다', () => {
  const students = sample({ n: 200, classes: 7 }), ids = students.filter((s) => s.classNo === 1).slice(0, 5).map((s) => s.id);
  const rules = [{ type: 'spread', ids }], small = students.map((s) => ({ ...s, score: s.score === null ? null : s.score / 8 }));
  assert.deepStrictEqual(adjust(small, rules, plain).assignment, adjust(students, rules, plain).assignment);
});
test('분리할 학생이 묶음 때문에 같은 반이 되면 찾아낸다', () => {
  const apart = (...ids) => ({ type: 'separate', ids, level: 'must' }), join = (...ids) => ({ type: 'together', ids });
  assert.deepStrictEqual(clash([apart('a', 'b'), join('a', 'b')]), ['a', 'b']);
  assert.deepStrictEqual(clash([apart('a', 'c'), join('a', 'b'), join('b', 'c')]), ['a', 'c']);
  assert.strictEqual(clash([apart('a', 'b'), apart('b', 'c'), join('a', 'c')]), null);
  assert.strictEqual(clash([{ type: 'spread', ids: ['a', 'b'] }, join('a', 'b')]), null);
});
test('반 수보다 많은 학생을 서로 모두 분리하면 누구 때문인지 바로 알려 준다', () => {
  const students = sample({ n: 300, classes: 10 }), ids = students.slice(0, 12).map((s) => s.id);
  const pairs = (list) => list.flatMap((a, i) => list.slice(i + 1).map((b) => ({ type: 'separate', ids: [a, b], level: 'must' })));
  const r = adjust(students, [{ type: 'separate', ids: [students[40].id, students[41].id], level: 'must' }, ...pairs(ids)], plain);
  assert.deepStrictEqual([r.ok, r.crowd.count, r.crowd.classes, [...r.crowd.ids].sort()], [false, 12, 10, [...ids].sort()]);
  assert.strictEqual(r.conflictRules.length, 66);
  assert.ok(adjust(students, pairs(ids.slice(0, 10)), plain).ok);
});
test('특수교육대상학생은 각 반에 고르게 배정한다', () => {
  const students = sample({ n: 150, classes: 7 });
  for (const n of [1, 5, 7, 9, 16]) {
    const ids = students.slice(0, n).map((s) => s.id), rules = [{ type: 'special', ids }];
    const r = adjust(students, rules, plain);
    assert.ok(r.ok, String(n));
    const each = [1, 2, 3, 4, 5, 6, 7].map((c) => ids.filter((id) => r.assignment[id] === c).length);
    assert.ok(Math.max(...each) - Math.min(...each) <= 1, `${n}명: ${each}`);
    assert.deepStrictEqual(evaluate(students, rules, r.assignment, plain).broken, []);
  }
  const [a, b] = students;
  assert.deepStrictEqual(adjust(students, [{ type: 'special', ids: [a.id, b.id] }, { type: 'together', ids: [a.id, b.id] }], plain).conflictRules, [0, 1]);
});
test('처음부터 다시 배정하면 반별 성적이 거의 같아지고 조건과 반별 남녀 수는 지킨다', () => {
  for (const seed of [1, 2, 3, 4]) {
    const students = sample({ n: 200, classes: 7, seed, split: seed === 3 ? 3 : 0 }), rules = brokenRules(students, 6, seed);
    const r = adjust(students, rules, { fresh: true });
    assert.ok(r.ok);
    assert.deepStrictEqual(count(students, r.assignment), count(students, draftOf(students)));
    const before = evaluate(students, rules, draftOf(students)), after = evaluate(students, rules, r.assignment);
    assert.ok(after.broken.every((b) => !b.must), `seed ${seed}`);
    // 남녀 반이 따로면 남학생 반과 여학생 반의 차이는 없앨 수 없다
    assert.ok(after.gap < (seed === 3 ? before.gap : 2), `seed ${seed}: ${before.gap} → ${after.gap}`);
  }
});

test('맞바꿀 학생 추천은 성별이 같고 성적이 비슷하며 조건을 새로 어기지 않는 학생을 반마다 두 명까지 낸다', () => {
  let total = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const students = sample({ n: 150, classes: 6, seed });
    const rules = brokenRules(students, 8, seed), by = new Map(students.map((s) => [s.id, s]));
    const at = adjust(students, rules, { restarts: 2, iterations: 5000 }).assignment;
    const ok = (map) => rules.every((r) => { const nos = r.ids.map((id) => map[id]); return r.type === 'together' ? nos[0] === nos[1] : r.type !== 'separate' || r.level !== 'must' || new Set(nos).size === nos.length; });
    assert.ok(ok(at));
    const was = evaluate(students, rules, at).broken.length;
    for (const me of students) {
      const { limit, list } = suggest(students, rules, at, me.id), per = {};
      total += list.length;
      for (const x of list) {
        const s = by.get(x.id);
        assert.strictEqual(s.gender, me.gender);
        assert.notStrictEqual(at[s.id], at[me.id]);
        if (me.score === null) assert.strictEqual(s.score, null); else assert.ok(Math.abs(s.score - me.score) <= limit);
        assert.ok((per[x.classNo] = (per[x.classNo] || 0) + 1) <= 2);
        const next = { ...at, [me.id]: at[s.id], [s.id]: at[me.id] };
        assert.ok(ok(next));
        assert.ok(evaluate(students, rules, next).broken.length <= was);
      }
    }
  }
  assert.ok(total > 500, `추천 ${total}`);
});
test('이미 떨어뜨리지 못한 두 학생이라도 조건을 푸는 맞바꾸기는 추천하고, 다른 짝이 있는 반은 추천하지 않는다', () => {
  const students = [1, 2, 3].flatMap((classNo) => [1, 2, 3].map((n) => ({ id: `${classNo}${n}`, name: `학생${classNo}${n}`, gender: 'M', score: 500 + n * 100, classNo, number: n, prevClass: null })));
  const rules = [{ type: 'separate', ids: ['11', '12'], level: 'must' }, { type: 'separate', ids: ['11', '22'], level: 'must' }];
  assert.deepStrictEqual(suggest(students, rules, draftOf(students), '11').list.map((x) => x.id), ['31']);
});
