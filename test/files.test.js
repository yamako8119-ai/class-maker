'use strict';
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const Vault = require('../src/vault.js');
const Xlsx = require('../src/xlsx.js');
const XlsxRead = require('../src/xlsx-read.js');

test('암호화 저장: 맞는 비밀번호로만 열리고 내용이 드러나지 않는다', async () => {
  const data = { text: '20301\t가온비밀\t남\t88.5', rules: [{ type: 'together', ids: ['20301', '20302'] }] };
  const sealed = await Vault.seal(data, '비밀번호 1234');
  assert.ok(!sealed.includes('가온') && !sealed.includes('20301'));
  assert.deepStrictEqual(await Vault.unseal(Vault.read(sealed), '비밀번호 1234'), data);
  await assert.rejects(Vault.unseal(Vault.read(sealed), '비밀번호 1235'));
  const broken = Vault.read(sealed);
  broken.body = (broken.body[0] === 'A' ? 'B' : 'A') + broken.body.slice(1);
  await assert.rejects(Vault.unseal(broken, '비밀번호 1234'));
  assert.strictEqual(Vault.read('{"app":"다른 것"}'), null);
});

test('엑셀: zip 검사값이 맞고 특수문자와 수식 모양 글자를 글자로 넣는다', () => {
  const out = Buffer.from(Xlsx.make([{ name: '1반', columns: [{ title: '이름', width: 10 }], rows: [['=1+1<&>'], [3]] }]));
  let at = 0, count = 0, sheet = '';
  while (out.readUInt32LE(at) === 0x04034b50) {
    const size = out.readUInt32LE(at + 18), nameLen = out.readUInt16LE(at + 26);
    const name = out.toString('utf8', at + 30, at + 30 + nameLen);
    const data = out.subarray(at + 30 + nameLen, at + 30 + nameLen + size);
    assert.strictEqual(zlib.crc32(data), out.readUInt32LE(at + 14), name);
    if (name.endsWith('sheet1.xml')) sheet = data.toString('utf8');
    at += 30 + nameLen + size; count++;
  }
  assert.strictEqual(count, 6);
  assert.ok(sheet.includes('t="inlineStr"><is><t xml:space="preserve">=1+1&lt;&amp;&gt;</t>'));
  assert.ok(sheet.includes('<v>3</v>'));
});

test('엑셀 읽기: 내보낸 파일을 그대로 읽고, 줄 번호가 엑셀 행과 같다', async () => {
  const columns = [{ title: '학번', width: 9 }, { title: '이름', width: 9 }, { title: '성적', width: 9 }];
  const out = Xlsx.make([{ name: '명단', columns, rows: [[20301, 'A<&>"나', 9.2], [], [20302, null, 0]] }]);
  assert.deepStrictEqual(await XlsxRead.read(out), [{ name: '명단', rows: [['학번', '이름', '성적'], ['20301', 'A<&>"나', '9.2'], [], ['20302', '', '0']] }]);
});
test('엑셀이 아니거나 비밀번호가 걸린 파일은 까닭을 알려 준다', async () => {
  await assert.rejects(XlsxRead.read(new TextEncoder().encode('학번,이름')), /엑셀 파일/);
  await assert.rejects(XlsxRead.read(Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0)), /비밀번호/);
});

test('엑셀: 반마다 나눈 파일을 zip 하나로 묶어도 각 파일이 온전하다', () => {
  const book = Xlsx.make([{ name: '2-1', columns: [{ title: '성명', width: 10 }], rows: [['가온']] }]);
  const out = Buffer.from(Xlsx.zip([['2-1 반배정 결과.xlsx', book]])), size = out.readUInt32LE(18), n = out.readUInt16LE(26);
  assert.strictEqual(out.toString('utf8', 30, 30 + n), '2-1 반배정 결과.xlsx');
  assert.ok(out.subarray(30 + n, 30 + n + size).equals(Buffer.from(book)));
});
