'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { adjust, deal, schools, suggestSchool, evaluate, numbers, draftOf } = require('../src/engine.js');
const { parseNew } = require('../src/roster.js');
const { sampleNew } = require('../tools/sample-new.js');
const HEAD = ['출신초', '반', '번호', '성명', '생년월일', '성별'];
const load = (o) => parseNew([{ name: '신입생', rows: [HEAD, ...sampleNew(o).map((r) => [r.school, String(r.class), String(r.number), r.name, r.birth, r.gender])] }]);
const spread = (v) => Math.max(...v) - Math.min(...v);

test('신입생 명단을 읽는다: 학교 이름과 생년월일 모양을 맞추고 잘못된 칸은 알려 준다', () => {
  const read = (...rows) => parseNew([{ name: 'S', rows: [['출신초등학교', '이전 학번', '성명', '생년월일', '성별'], ...rows] }]);
  const { students, errors } = read(['가온 초등학교', '60312', '가', '41703', '남'], ['가온초', '', '나', '2014-3-5', '여'], ['나래초', '', '다', '140305', '여'], ['나래초', '', '라', '', '여']);
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(students.map((s) => [s.school, s.prevNo, s.birth]), [['가온초', '60312', '2014.03.05'], ['가온초', '', '2014.03.05'], ['나래초', '', '2014.03.05'], ['나래초', '', '']]);
  assert.strictEqual(read(['', '', '가', '2014.13.45', '남'], ['가온초', '', '나', '', '몰라']).errors.length, 3);
  assert.match(parseNew([{ name: 'S', rows: [['성명', '성별'], ['가', '남']] }]).errors[0], /출신초/);
});
test('똑같은 줄은 지우지 않고 알려 주고, 시트끼리 겹치는 학생은 한 번만 넣는다', () => {
  const head = ['출신초', '성명', '성별'], a = ['가온초', '가', '남'], b = ['가온초', '나', '여'];
  const one = parseNew([{ name: 'S', rows: [head, a, b, a] }]);
  assert.strictEqual(one.students.length, 3);
  assert.deepStrictEqual(one.same.map((x) => [x.id, x.rows]), [['n3', [2, 4]]]);
  const two = parseNew([{ name: '전체', rows: [head, a, b, a] }, { name: '가온초', rows: [head, a, a, b] }]);
  assert.strictEqual(two.students.length, 3); assert.strictEqual(two.same.length, 1);
  assert.deepStrictEqual(parseNew([{ name: 'S', rows: [head, a, b] }]).same, []);
});
test('이전 학번은 6학년 학번 다섯 자리로 맞춘다', () => {
  const one = (head, ...cells) => parseNew([{ name: 'S', rows: [['출신초', '성명', '성별', ...head], ['가온초', '가', '남', ...cells], ['가온초', '나', '여', ...cells]] }]).students[0].prevNo;
  for (const [cls, number, want] of [['1', '1', '60101'], ['12', '7', '61207'], ['3반', '15번', '60315'], ['사랑', '4', '사랑-4'], ['', '', '']]) assert.strictEqual(one(['반', '번호'], cls, number), want);
  for (const [no, want] of [['60101', '60101'], ['6-1-1', '60101'], ['1-16', '60116'], ['6학년 2반 3번', '60203'], ['601', '601']]) assert.strictEqual(one(['이전 학번'], no), want);
});
test('반별 인원과 남녀 수, 출신초별 인원이 한 명 넘게 차이 나지 않고 번호는 가나다순이다', () => {
  for (const [seed, count, sizes] of [[1, 7], [2, 6], [3, 10, [['ㄱ', 120], ['ㄴ', 88], ['ㄷ', 31], ['ㄹ', 12], ['ㅁ', 5], ['ㅂ', 1], ['ㅅ', 2]]], [4, 4, [['ㄱ', 50], ['ㄴ', 49]]], [5, 8, Array.from({ length: 22 }, (_, i) => [`학교${i}`, 1 + (i * 7) % 19])]]) {
    const { students: raw, errors } = load({ seed, ...(sizes ? { sizes } : {}) });
    assert.deepStrictEqual(errors, []);
    const students = deal(raw, count), r = adjust(students, [], { fresh: true });
    assert.ok(r.ok);
    const now = evaluate(students, [], r.assignment);
    assert.strictEqual(now.broken.length, 0); // 동명이인
    assert.strictEqual(now.classes.length, count);
    for (const key of ['total', 'male', 'female']) assert.ok(spread(now.classes.map((c) => c[key])) <= 1, `${seed} ${key}`);
    const rows = schools(students, r.assignment);
    for (const s of rows) assert.ok(spread(s.cells.map((c) => c.total)) <= 1, `${seed} ${s.name} ${s.cells.map((c) => c.total)}`);
    const uneven = rows.filter((s) => spread(s.cells.map((c) => c.boys)) > 1 || spread(s.cells.map((c) => c.girls)) > 1).map((s) => `${s.name} ${s.cells.map((c) => `${c.boys}·${c.girls}`)}`);
    assert.deepStrictEqual(uneven, [], `${seed}`);
    const no = numbers(students, r.assignment);
    for (const c of now.classes) {
      const own = students.filter((s) => r.assignment[s.id] === c.classNo).sort((a, b) => no[a.id] - no[b.id]);
      own.forEach((s, i) => { assert.strictEqual(no[s.id], i + 1); if (i) assert.ok(own[i - 1].name.localeCompare(s.name, 'ko') <= 0); });
    }
  }
});
test('신입생도 반드시 조건을 지키고, 추천 학생은 출신초를 새로 몰리게 하지 않는다', () => {
  const students = deal(load({ seed: 1 }).students, 7), twins = [3, 30, 81, 100].map((i) => students[i].id), special = [10, 55, 90].map((i) => students[i].id);
  const rules = [{ type: 'separate', ids: twins.slice(0, 2), level: 'must' }, { type: 'together', ids: [twins[2], twins[3]] }, { type: 'special', ids: special }];
  const { ok, assignment: at } = adjust(students, rules, { fresh: true });
  assert.ok(ok);
  assert.notStrictEqual(at[twins[0]], at[twins[1]]); assert.strictEqual(at[twins[2]], at[twins[3]]);
  assert.strictEqual(new Set(special.map((id) => at[id])).size, 3);
  assert.deepStrictEqual(evaluate(students, rules, at).broken, []);
  let total = 0;
  for (const me of students) {
    const { list } = suggestSchool(students, rules, at, me.id);
    total += list.length;
    for (const x of list) {
      const s = students.find((o) => o.id === x.id), next = { ...at, [me.id]: at[s.id], [s.id]: at[me.id] };
      assert.strictEqual(s.gender, me.gender); assert.notStrictEqual(at[s.id], at[me.id]);
      assert.deepStrictEqual(evaluate(students, rules, next).broken, []);
      const crowded = schools(students, next).filter((o) => o.name !== me.school && o.cells.some((c) => c.many && c.classNo === at[me.id]));
      assert.deepStrictEqual(crowded, []);
    }
  }
  assert.ok(total > 500, String(total));
});
