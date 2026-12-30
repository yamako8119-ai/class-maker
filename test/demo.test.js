'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Demo = require('../src/demo.js');
const { parse, parseNew } = require('../src/roster.js');
const { deal, sameNames } = require('../src/engine.js');

test('체험용 가상 명단은 진급도 신입생도 고칠 곳 없이 읽힌다', () => {
  const up = parse(Demo.sheets(false)), fresh = parseNew(Demo.sheets(true));
  assert.deepStrictEqual([up.errors, up.students.length, new Set(up.students.map((s) => s.classNo)).size], [[], 150, 7]);
  assert.deepStrictEqual([fresh.errors, fresh.same, fresh.students.length], [[], [], 163]);
  assert.ok(sameNames(up.students).length && deal(fresh.students, 6).every((s) => s.classNo));
});
