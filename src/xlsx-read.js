/*
 * 엑셀 파일(.xlsx)의 보이는 시트를 모두 글자로 읽는다. 압축은 브라우저 내장 기능으로 푼다.
 * 결과는 [{ name, rows: [[글자]] }]이고 rows의 순서가 엑셀의 행 순서와 같다. 병합한 칸은 모든 칸에 같은 글자를 넣는다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XlsxRead = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_SIZE = 50 * 1024 * 1024;
  const MAX_ROW = 5000;

  async function inflate(bytes) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_SIZE) { await reader.cancel(); throw new Error('파일이 너무 커요.'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  /** zip 목록을 읽어 { 이름: 글자를 돌려주는 함수 }로 만든다. */
  function openZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('엑셀 파일(.xlsx)이 아니에요.');
    const files = {};
    let at = v.getUint32(end + 16, true);
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true);
      const nameLen = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
      files[name] = async () => {
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const raw = bytes.subarray(start, start + size);
        if (method !== 0 && method !== 8) throw new Error('읽을 수 없는 방식으로 압축된 파일이에요.');
        // 태그 앞의 이름공간 꼬리표(x:row 등)는 떼고 본다
        return new TextDecoder().decode(method === 8 ? await inflate(raw) : raw).replace(/<(\/?)[\w.-]+:/g, '<$1');
      };
      at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return files;
  }

  const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unescape = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITY[name] ?? m));
  const attr = (tag, name) => { const m = tag.match(new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}="([^"]*)"`)); return m ? unescape(m[1]) : null; };
  /** 한 칸의 글자. 서식이 여러 조각이면 잇고, 한자 읽기(rPh)는 뺀다. */
  const textOf = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('');
  const colIndex = (ref) => [...ref.replace(/\d+$/, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

  async function read(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('비밀번호가 걸려 있거나 옛 형식(.xls)인 파일이에요. 엑셀에서 비밀번호 없이 .xlsx로 저장해 주세요.');
    const files = openZip(bytes);
    if (!files['xl/workbook.xml'] || !files['xl/_rels/workbook.xml.rels']) throw new Error('엑셀 파일(.xlsx)이 아니에요.');
    const sheets = [...(await files['xl/workbook.xml']()).matchAll(/<sheet\s([^>]*)>/g)].map((m) => m[1]);
    const shown = sheets.filter((t) => !/hidden/i.test(attr(t, 'state') || ''));
    const rels = [...(await files['xl/_rels/workbook.xml.rels']()).matchAll(/<Relationship\s([^>]*)>/g)].map((m) => m[1]);
    const pathOf = (sheet) => {
      const rel = rels.find((t) => attr(t, 'Id') === attr(sheet, 'id')), target = rel && attr(rel, 'Target');
      return target && (target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    };
    const shared = files['xl/sharedStrings.xml']
      ? [...(await files['xl/sharedStrings.xml']()).matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] || '')) : [];

    const out = [];
    for (const sheet of shown) {
      const file = files[pathOf(sheet)];
      if (file) out.push({ name: attr(sheet, 'name') || '', rows: readRows(await file(), shared) });
    }
    if (!out.length) throw new Error('파일에서 시트를 찾지 못했어요.');
    return out;
  }
  function readRows(xml, shared) {
    const rows = [];
    let rowNo = 0;
    for (const row of xml.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      rowNo = Number(attr(row[1] || '', 'r')) || rowNo + 1;
      const cells = [];
      let col = -1;
      for (const c of (row[2] || '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1] || '', 'r'), type = attr(c[1] || '', 't'), body = c[2] || '';
        col = ref ? colIndex(ref) : col + 1;
        const raw = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        let value = type === 'inlineStr' ? textOf(body) : raw ? unescape(raw[1]) : '';
        if (type === 's') value = shared[Number(value)] ?? '';
        else if (raw && (!type || type === 'n') && value !== '') value = String(Number(value)); // 9.1999999999999993 → 9.2
        if (col < 100) cells[col] = value.replace(/[\t\r\n]+/g, ' ').trim();
      }
      if (!cells.some((x) => x)) continue; // 서식만 남은 빈 줄
      if (rowNo > MAX_ROW) throw new Error(`${MAX_ROW}번째 줄이 넘는 곳에 값이 있어요.`);
      rows[rowNo - 1] = Array.from(cells, (x) => x || '');
    }
    for (const m of xml.matchAll(/<mergeCell\s([^>]*)>/g)) {
      const [from, to = from] = (attr(m[1], 'ref') || '').split(':');
      const r1 = Number(from.replace(/\D/g, '')) - 1, r2 = Math.min(Number(to.replace(/\D/g, '')) - 1, rows.length - 1);
      const c1 = colIndex(from), c2 = Math.min(colIndex(to), 99), value = rows[r1] && rows[r1][c1];
      if (!value) continue;
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { rows[r] = rows[r] || []; rows[r][c] = value; }
    }
    return Array.from(rows, (r) => Array.from(r || [], (x) => x || ''));
  }
  return { read };
});
