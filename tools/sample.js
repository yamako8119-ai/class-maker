// 시험용 가상 학생과 나이스 모양의 가배정안. 이름은 글자를 무작위로 조합한 것으로 실제 학생이 아니다.
'use strict';
const Xlsx = require('../src/xlsx.js');
/** split: 남학생 반·여학생 반을 따로 둔 학교. ratio: 남학생 비율 */
function sample({ n = 300, classes = 10, seed = 7, ratio = 0.51, split = 0 } = {}) {
  let a = seed;
  const rnd = () => { a = (a * 48271) % 2147483647; return a / 2147483647; };
  const pick = (x) => x[Math.floor(rnd() * x.length)];
  const students = Array.from({ length: n }, (_, i) => {
    const normal = Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
    return {
      name: pick([...'김이박최정강조윤장임']) + pick([...'가나다라마하서도지유']) + pick([...'온빈결솔담율찬별린준']),
      gender: rnd() < ratio ? 'M' : 'F',
      score: i % 100 === 99 ? null : Math.round(9 * Math.max(5, Math.min(100, 68 + 17 * normal))),   // 아홉 과목 총점
      grade: 2, prevGrade: 1, prevClass: (i % classes) + 1, prevNumber: Math.floor(i / classes) + 1, note: i % 60 === 7 ? '전입 예정' : '',
    };
  });
  // 나이스처럼 성별로 나눠 성적순으로 반을 오가며 배정한다
  for (const g of ['M', 'F']) {
    const from = split && g === 'F' ? split : 0, count = !split ? classes : g === 'M' ? split : classes - split;
    students.filter((s) => s.gender === g).sort((x, y) => (y.score ?? -1) - (x.score ?? -1)).forEach((s, i) => {
      const at = i % (count * 2), c = at < count ? at : count * 2 - 1 - at;
      s.classNo = from + (g === 'M' || split ? c : count - 1 - c) + 1;
    });
  }
  for (let c = 1; c <= classes; c++) students.filter((s) => s.classNo === c).sort((x, y) => x.name.localeCompare(y.name, 'ko')).forEach((s, i) => { s.number = i + 1; s.id = `${c}-${i + 1}`; });
  students.sort((x, y) => x.classNo - y.classNo || x.number - y.number);
  return students;
}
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
