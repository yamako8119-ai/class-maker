'use strict';
const E = require('../src/engine.js');
const { sample, brokenRules } = require('./sample.js');
const students = sample(), rules = brokenRules(students, 25);
const t = Date.now(), r = E.adjust(students, rules), sec = ((Date.now() - t) / 1000).toFixed(1);
const show = (title, x) => { console.log(`\n[${title}] 반 평균 최대 차이 ${x.gap.toFixed(2)}, 어긋난 조건 ${x.broken.length}`); x.classes.forEach((c) => console.log([c.classNo, c.total, c.male, c.female, c.mean.toFixed(2), c.diff.toFixed(2), c.sd.toFixed(1)].join('\t'))); };
show('가배정', E.evaluate(students, rules, E.draftOf(students)));
show('결과', E.evaluate(students, rules, r.assignment));
console.log(`\n학생 ${students.length}명, 조건 ${rules.length}개, 옮긴 학생 ${E.changes(students, rules, r.assignment).length}명, 계산 ${sec}초`);
