// 시험용 가상 학생과 나이스 모양의 가배정안. 이름은 글자를 무작위로 조합한 것으로 실제 학생이 아니다.
'use strict';
const Xlsx = require('../src/xlsx.js');
const { sample } = require('../src/demo.js');
/** 같은 반 학생을 골라 "가배정에서 이미 어긋난" 조건을 만든다. */
function brokenRules(students, count, seed = 3) {
  let a = seed;
  const rnd = () => { a = (a * 48271) % 2147483647; return a / 2147483647; };
  const pool = [...students], rules = [];
  const take = (ok) => { const list = pool.filter(ok), s = list[Math.floor(rnd() * list.length)]; pool.splice(pool.indexOf(s), 1); return s; };
  for (let i = 0; i < count; i++) {
    const x = take(() => true), y = take((s) => s.classNo === x.classNo);
    rules.push({ type: 'separate', ids: [x.id, y.id], level: i % 3 === 2 ? 'soft' : 'must' });
  }
  const p = take(() => true), q = take((s) => s.classNo !== p.classNo && s.gender === p.gender);
  rules.push({ type: 'together', ids: [p.id, q.id] });
  return rules;
}
/** 나이스에서 내려받은 모양의 엑셀 파일(머리글 두 줄, 이전학적 병합). */
function neisFile(students) {
  const titles = ['학년', '반', '번호', '성명', '생년월일', '성별', '기준성적', '이전학적', '', '', '특이사항'];
  return Xlsx.make([{
    name: '반편성', columns: titles.map((title) => ({ title, width: 10 })),
    merges: ['H1:J1', ...[...'ABCDEFGK'].map((c) => `${c}1:${c}2`)],
    rows: [['', '', '', '', '', '', '', '학년', '반', '번호', ''],
      ...students.map((s) => [s.grade, s.classNo, s.number, s.name, '2000.01.01', s.gender === 'M' ? '남' : '여', s.score, s.prevGrade, s.prevClass, s.prevNumber, s.note])],
  }]);
}
module.exports = { sample, brokenRules, neisFile };
