/*
 * 체험하기와 시험에 쓰는 가상 학생. 이름은 글자를 무작위로 조합한 것으로 실제 학생이 아니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Demo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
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
  const S = '강권김류박서송신안오윤이임장정조최한홍황', A = '가나다라마바서수시아예유은재주지태하현혜', B = '결경담린빈별솔아온우윤율은원진찬현호';
  /** sizes: [[출신초, 인원]]. 쌍둥이 두 쌍(성과 생년월일이 같음)과 동명이인을 넣는다. 실제 양식처럼 쌍둥이·특수교육대상 표시는 없다. */
  function sampleNew({ sizes = [['가온초', 78], ['나래초', 46], ['다솜초', 24], ['라온초', 9], ['마루초', 3], ['바다초', 2], ['새봄초', 1]], seed = 1 } = {}) {
    let a = seed;
    const rnd = () => { a = (a * 48271) % 2147483647; return a / 2147483647; }, any = (t) => t[Math.floor(rnd() * t.length)];
    const rows = [];
    for (const [school, n] of sizes) for (let i = 0; i < n; i++) {
      rows.push({ school, class: Math.floor(i / 26) + 1, number: i % 26 + 1, name: any(S) + any(A) + any(B), gender: rnd() < 0.52 ? '남' : '여',
        birth: `2014.${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}.${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}` });
    }
    if (rows.length > 110) {
      for (const [x, y] of [[3, 30], [81, 100]]) { rows[y].name = rows[x].name[0] + any(A) + any(B); rows[y].birth = rows[x].birth; }
      rows[40].name = rows[15].name; rows[95].name = rows[20].name; // 같은 출신초의 동명이인, 다른 출신초의 동명이인
    }
    return rows;
  }
  /** 체험할 명단. 엑셀에서 읽은 것과 같은 모양이라 올리기와 똑같은 과정을 거친다. */
  function sheets(isNew) {
    if (isNew) return [{ name: '신입생', rows: [['출신초', '반', '번호', '성명', '생년월일', '성별'], ...sampleNew().map((r) => [r.school, String(r.class), String(r.number), r.name, r.birth, r.gender])] }];
    const text = (v) => (v === null ? '' : String(v));
    return [{ name: '가배정', rows: [['학년', '반', '번호', '성명', '성별', '기준성적', '이전학적 학년', '이전학적 반', '이전학적 번호', '특이사항'],
      ...sample({ n: 150, classes: 7 }).map((s) => [s.grade, s.classNo, s.number, s.name, s.gender === 'M' ? '남' : '여', s.score, s.prevGrade, s.prevClass, s.prevNumber, s.note].map(text))] }];
  }
  return { sample, sampleNew, sheets };
});
