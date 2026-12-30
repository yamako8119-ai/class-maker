// 가상 신입생 명단을 만든다. 실제 학생 자료가 아니다. node tools/sample-new.js 를 돌리면 sample/에 엑셀로 저장한다.
'use strict';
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
module.exports = { sampleNew };
if (require.main === module) {
  const fs = require('fs'), path = require('path'), Xlsx = require('../src/xlsx.js');
  const dir = path.join(__dirname, '../sample'), col = (title, width) => ({ title, width });
  fs.mkdirSync(dir, { recursive: true });
  const columns = [col('출신초', 14), col('반', 8), col('번호', 8), col('성명', 12), col('생년월일', 14), col('성별', 8)];
  fs.writeFileSync(path.join(dir, '가상 신입생 명단.xlsx'), Xlsx.make([{ name: '신입생', columns, rows: sampleNew().map((r) => [r.school, r.class, r.number, r.name, r.birth, r.gender]) }]));
  console.log('sample/가상 신입생 명단.xlsx');
}
