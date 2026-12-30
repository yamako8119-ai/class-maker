// 가상 신입생 명단을 만든다. 실제 학생 자료가 아니다. node tools/sample-new.js 를 돌리면 sample/에 엑셀로 저장한다.
'use strict';
const { sampleNew } = require('../src/demo.js');
module.exports = { sampleNew };
if (require.main === module) {
  const fs = require('fs'), path = require('path'), Xlsx = require('../src/xlsx.js');
  const dir = path.join(__dirname, '../sample'), col = (title, width) => ({ title, width });
  fs.mkdirSync(dir, { recursive: true });
  const columns = [col('출신초', 14), col('반', 8), col('번호', 8), col('성명', 12), col('생년월일', 14), col('성별', 8)];
  fs.writeFileSync(path.join(dir, '가상 신입생 명단.xlsx'), Xlsx.make([{ name: '신입생', columns, rows: sampleNew().map((r) => [r.school, r.class, r.number, r.name, r.birth, r.gender]) }]));
  console.log('sample/가상 신입생 명단.xlsx');
}
