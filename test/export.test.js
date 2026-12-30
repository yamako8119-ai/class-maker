'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Xlsx = require('../src/xlsx.js');
const XlsxRead = require('../src/xlsx-read.js');
const { parse, parseNew, table, neisTable } = require('../src/roster.js');
const { sample, neisFile } = require('../tools/sample.js');

const place = (s) => ({ s, classNo: s.classNo, number: s.number });

test('내려받은 진급 결과는 나이스 가배정과 머리글이 같고, 다시 올려도 그대로 읽힌다', async () => {
  const students = sample({ n: 60, classes: 3 }), classes = [1, 2, 3];
  const book = await XlsxRead.read(Xlsx.make(classes.map((c) => table(`2-${c}`, students.filter((s) => s.classNo === c).map((s) => place({ ...s, birth: '2000.01.01' })), false, true))));
  const neis = await XlsxRead.read(neisFile(students));
  assert.deepStrictEqual(book[0].rows.slice(0, 2), neis[0].rows.slice(0, 2));
  const { students: back, errors } = parse(book);
  assert.deepStrictEqual(errors, []);
  assert.ok(back.every((s) => s.birth === '2000.01.01'));
  const key = (s) => [s.name, s.gender, s.score, s.grade, s.classNo, s.number, s.prevGrade, s.prevClass, s.prevNumber, s.note].join();
  assert.deepStrictEqual(back.map(key).sort(), students.map(key).sort());
});
test('생년월일이 없는 명단도 읽고, 내려받을 때 그 열을 만들지 않는다', async () => {
  const head = ['학년', '반', '번호', '성명', '성별', '기준성적', '이전학적 학년', '이전학적 반', '이전학적 번호'];
  const { students, errors } = parse([{ name: 'S', rows: [head, ['2', '1', '1', '가온', '남', '80', '1', '3', '5'], ['2', '2', '1', '나라', '여', '70', '1', '4', '6']] }]);
  assert.deepStrictEqual([errors, students.map((s) => s.birth)], [[], ['', '']]);
  const t = table('2-1', students.map(place), false, false);
  assert.ok(!t.columns.some((c) => c.title === '생년월일') && t.rows.every((r) => r.length === t.columns.length));
  assert.deepStrictEqual(t.merges, ['G1:I1', 'A1:A2', 'B1:B2', 'C1:C2', 'D1:D2', 'E1:E2', 'F1:F2', 'J1:J2']);
  const back = parse(await XlsxRead.read(Xlsx.make([t])));
  assert.deepStrictEqual(back.students.map((s) => [s.name, s.score, s.prevClass, s.prevNumber]), [['가온', 80, 3, 5], ['나라', 70, 4, 6]]);
});
test('신입생은 이전 학번을 이전학적에 나눠 적고 출신초를 맨 뒤에 붙인다', () => {
  const s = { name: '가온', gender: 'F', grade: 1, score: null, birth: '2014.03.05', prevNo: '60112', note: '', school: '가온초' };
  const t = table('1-2', [{ s, classNo: 2, number: 3 }, { s: { ...s, prevNo: '사랑-3' }, classNo: 2, number: 4 }], true, true);
  assert.deepStrictEqual(t.rows[1], ['1학년', 2, 3, '가온', '2014.03.05', '여', null, '6학년', 1, 12, null, '가온초']);
  assert.deepStrictEqual(t.rows[2].slice(7, 10), [null, null, '사랑-3']);
  assert.ok(t.rows.every((r) => r.length === t.columns.length));
});
test('신입생 결과를 명단으로 다시 올려도 이전 학번이 새 반·번호로 바뀌지 않는다', async () => {
  const s = { name: '가온', gender: 'F', grade: 1, score: null, birth: '2014.03.05', prevNo: '60112', note: '', school: '가온초' };
  const t = table('1-2', [{ s, classNo: 2, number: 3 }, { s: { ...s, name: '나라', prevNo: '60305' }, classNo: 2, number: 4 }], true, true);
  const { students, errors } = parseNew(await XlsxRead.read(Xlsx.make([t])));
  assert.deepStrictEqual([errors, students.map((x) => [x.name, x.prevNo, x.school, x.birth])], [[], [['가온', '60112', '가온초', '2014.03.05'], ['나라', '60305', '가온초', '2014.03.05']]]);
});
test('생년월일이 한쪽 시트에만 있어도 같은 학생으로 보고, "-"는 없는 것으로 본다', () => {
  const H = ['학년', '반', '번호', '성명', '생년월일', '성별', '기준성적'];
  const { students, errors } = parse([{ name: '1반', rows: [H, ['2', '1', '1', '가온', '', '남', '80']] }, { name: '전체', rows: [H, ['2', '1', '1', '가온', '2012.1.1', '남', '80'], ['2', '2', '1', '나라', '-', '여', '70']] }]);
  assert.deepStrictEqual([errors, students.map((s) => s.birth)], [[], ['2012.01.01', '']]);
});
test('나이스 업로드 도움 서식은 이전 반·번호순이고, 학번 열만 비워 숨기고 모두 글자로 적는다', async () => {
  const s = (name, prevClass, prevNumber) => ({ name, grade: 2, prevGrade: 1, prevClass, prevNumber });
  const file = Xlsx.make([neisTable([{ s: s('다', null, null), classNo: 1, number: 3 }, { s: s('나', 2, 1), classNo: 1, number: 2 }, { s: s('라', 1, 10), classNo: 12, number: 1 }, { s: s('가', 1, 2), classNo: 1, number: 1 }])]);
  const [{ rows }] = await XlsxRead.read(file);
  assert.deepStrictEqual(rows[0], ['학번', '성명', '이전주야과정구분', '이전학년', '이전반', '이전번호', '진급주야과정구분', '진급학년', '진급반코드', '진급반번호']);
  assert.deepStrictEqual(rows.slice(1).map((r) => r.map((v) => v || '')), [
    ['', '가', '주간', '1학년', '1', '2', '주간', '2학년', '01', '1'], ['', '라', '주간', '1학년', '1', '10', '주간', '2학년', '12', '1'],
    ['', '나', '주간', '1학년', '2', '1', '주간', '2학년', '01', '2'], ['', '다', '주간', '1학년', '', '', '주간', '2학년', '01', '3']]);
  const xml = Buffer.from(file).toString('utf8');
  assert.deepStrictEqual(xml.match(/<col [^>]*hidden="1"\/>/g), ['<col min="1" max="1" width="15" customWidth="1" hidden="1"/>']);
  assert.ok(!/<c [^>]*><v>/.test(xml) && /<c r="A2" s="4"\/>/.test(xml));
});
