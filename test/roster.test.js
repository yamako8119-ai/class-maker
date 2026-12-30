'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../src/roster.js');
const XlsxRead = require('../src/xlsx-read.js');
const { sample, neisFile } = require('../tools/sample.js');
const one = (rows, name = 'S') => [{ name, rows }];
const H1 = ['학년', '반', '번호', '성명', '생년월일', '성별', '기준성적', '이전학적', '', '', '특이사항'];
const H2 = ['', '', '', '', '', '', '', '학년', '반', '번호', ''];
const A = ['2', '1', '1', '가온', '2000.01.01', '남', '88.5', '1', '3', '12', '전입'];
const B = ['2', '2', '1', '나라', '2000.01.01', '여', '', '', '', '', ''];

test('나이스 모양 엑셀 파일을 그대로 읽는다', async () => {
  const students = sample({ n: 120, classes: 4 });
  const r = parse(await XlsxRead.read(neisFile(students)));
  assert.deepStrictEqual(r.errors, []);
  const key = (s) => [s.id, s.name, s.gender, s.score, s.grade, s.classNo, s.number, s.prevGrade, s.prevClass, s.prevNumber, s.note];
  assert.deepStrictEqual(r.students.map(key), students.map(key));
  assert.ok(r.students.every((s) => s.birth === '2000.01.01'));
});
test('병합이 풀려 있거나 제목 줄·되풀이된 머리글·합계 줄이 있어도 읽는다', () => {
  const r = parse(one([['2026학년도 반편성'], [], H1, H2, A, H1, H2, B, ['합계', '', '', '', '', '', '2명']]));
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(r.students.map((s) => [s.id, s.name, s.score, s.prevClass, s.note]), [['1-1', '가온', 88.5, 3, '전입'], ['2-1', '나라', null, null, '']]);
});
test('반마다 시트가 나뉘어 있으면 합치고, 전체 시트와 겹치면 한 번만 센다', () => {
  const r = parse([{ name: '전체', rows: [H1, H2, A, B] }, { name: '1반', rows: [H1, H2, A] }, { name: '안내', rows: [['설명']] }]);
  assert.deepStrictEqual([r.errors, r.students.length], [[], 2]);
});
test('읽을 수 없는 칸은 줄 번호와 함께 알려 준다', () => {
  const bad = (i, v) => A.map((x, c) => (c === i ? v : x));
  const r = parse(one([H1, H2, A, B, bad(6, '결시'), bad(5, '?'), bad(1, '')]));
  assert.match(r.errors.join('\n'), /5번째 줄 가온: 기준성적 "결시"/);
  assert.match(r.errors.join('\n'), /6번째 줄 가온: 성별/);
  assert.match(r.errors.join('\n'), /7번째 줄 가온: 반/);
  assert.match(parse(one([['학번', '점수']])).errors[0], /머리글을 찾지 못했어요/);
  assert.match(parse(one([H1, H2, A])).errors[0], /반이 하나뿐/);
  assert.match(parse(one([H1, H2, A, ['3', ...B.slice(1)]])).errors[0], /학년이 섞여/);
  assert.match(parse(one([['반', '번호', '성명', '성별'], ['1', '1', '가', '남']])).errors[0], /기준성적 열이 없어요/);
});
test('반마다 한 쪽씩 나온 나이스 파일에서 제목·합계·쪽 번호 줄을 건너뛴다', () => {
  const wide = (t, n = 18) => ['', ...Array(n).fill(t)];
  const page = (c) => [[], [...Array(16).fill(''), '2026.12.28.'], wide('반편성내역[배정반기준]'), wide('2027학년도  2학년', 5),
    ['', '학년', '반', '번호', '성명', '생년월일', '생년월일', '성별', '성별', ...Array(4).fill('기준성적'), ...Array(4).fill('이전학적'), '특이사항'],
    ['', '학년', '반', '번호', '성명', '생년월일', '생년월일', '성별', '성별', ...Array(4).fill('기준성적'), '학년', '반', '반', '번호', '특이사항'],
    ...[1, 2].map((n) => ['', '2학년', String(c), String(n), `학생${c}${n}`, '', '', '남', '남', ...Array(4).fill('502.58'), '1학년', '6', '6', String(n), '']),
    ['', ...Array(4).fill('남(2)명'), ...Array(9).fill('여(0)명'), ...Array(4).fill('계:(2)')], [],
    [...Array(8).fill(''), String(c), String(c), '/', '2', '', '', '', '가상중학교']];
  const { students, errors } = parse([{ name: 'sheet1', rows: [...page(1), ...page(2)] }]);
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(students.map((s) => s.id), ['1-1', '1-2', '2-1', '2-2']);
  assert.deepStrictEqual([students[3].score, students[3].grade, students[3].prevGrade, students[3].prevClass, students[3].prevNumber], [502.58, 2, 1, 6, 2]);
});

test('머리글이 "이전학적 학년"처럼 한 줄에 붙어 있어도 이전 학적을 읽는다', () => {
  for (const head of [['이전학적 학년', '이전학적 반', '이전학적 번호'], ['이전학년', '이전반', '이전번호']]) {
    const { students, errors } = parse([{ name: '반편성', rows: [['학년', '반', '번호', '성명', '성별', '기준성적', ...head], ['2', '1', '1', '가나다', '남', '80', '1', '3', '5'], ['2', '2', '1', '라마바', '여', '70', '1', '4', '6']] }]);
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual([students[0].grade, students[0].classNo, students[0].prevGrade, students[0].prevClass, students[0].prevNumber], [2, 1, 1, 3, 5]);
  }
});
