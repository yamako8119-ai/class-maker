/*
 * 엑셀 파일(.xlsx)을 만든다. 압축하지 않은 zip에 필요한 XML만 넣는다.
 * sheets: [{ name, columns: [{ title, width, left?, hidden? }], rows: [[값]], merges?: ['H1:J1'], heads?, text? }]
 * text가 true면 칸을 모두 "텍스트" 서식으로 만든다. 붙여 넣거나 고쳐 적은 01이 1로 바뀌지 않는다
 * heads: 머리글 줄 수(기본 1). 2면 rows의 첫 줄도 머리글이다
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Xlsx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** files: [[이름, 글자 또는 바이트]] */
  function zip(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0, centralSize = 0;
    for (const [name, text] of files) {
      const n = enc.encode(name), data = typeof text === 'string' ? enc.encode(text) : text;
      const common = new DataView(new ArrayBuffer(26));
      common.setUint16(0, 20, true); common.setUint16(2, 0x0800, true); // 이름은 UTF-8
      common.setUint16(8, 0x21, true); // 날짜는 1980-01-01로 고정
      common.setUint32(10, crc32(data), true); common.setUint32(14, data.length, true); common.setUint32(18, data.length, true);
      common.setUint16(22, n.length, true);
      const mid = new Uint8Array(common.buffer);
      parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), mid, n, data);
      const tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, offset, true);
      central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), mid, new Uint8Array(tail.buffer), n);
      // 중앙 목록 항목 = 6 + 26 + 14 = 46바이트 + 이름
      centralSize += 46 + n.length;
      offset += 30 + n.length + data.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
    let at = 0;
    for (const p of all) { out.set(p, at); at += p.length; }
    return out;
  }

  const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = (i) => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  // 서식 번호: 1 제목, 2 가운데, 3 왼쪽, 4 텍스트
  const side = ['left', 'right', 'top', 'bottom'].map((s) => `<${s} style="thin"><color rgb="FFBFC5CC"/></${s}>`).join('');
  const align = (h) => `<alignment horizontal="${h}" vertical="center" wrapText="1"/>`;
  const STYLES = `${HEAD}<styleSheet xmlns="${NS}">`
    + '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EFFB"/></patternFill></fill></fills>'
    + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side}<diagonal/></border></borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align('center')}</xf>`
    + `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1">${align('center')}</xf>`
    + `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1">${align('left')}</xf>`
    + `<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1">${align('center')}</xf></cellXfs>`
    + '</styleSheet>';

  function cell(v, r, c, style) {
    const ref = `r="${colName(c)}${r}" s="${style}"`;
    if (v === null || v === undefined || v === '') return `<c ${ref}/>`;
    if (typeof v === 'number') return `<c ${ref}><v>${v}</v></c>`;
    // 글자는 언제나 글자로 넣는다. "="로 시작해도 수식이 되지 않는다
    return `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }
  function sheetXml(s) {
    const heads = s.heads || 1;
    const cols = s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"${c.hidden ? ' hidden="1"' : ''}/>`).join('');
    const head = `<row r="1">${s.columns.map((c, i) => cell(c.title, 1, i, 1)).join('')}</row>`;
    const body = s.rows.map((row, ri) => `<row r="${ri + 2}">${row.map((v, i) => cell(v, ri + 2, i, ri + 2 <= heads ? 1 : s.text ? 4 : s.columns[i].left ? 3 : 2)).join('')}</row>`).join('');
    return `${HEAD}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${heads}" topLeftCell="A${heads + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${cols}</cols><sheetData>${head}${body}</sheetData>${s.merges ? `<mergeCells count="${s.merges.length}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageSetup paperSize="9" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
  function make(sheets) {
    const n = sheets.map((_, i) => i + 1);
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    const pkg = 'http://schemas.openxmlformats.org/package/2006';
    return zip([
      ['[Content_Types].xml', `${HEAD}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${HEAD}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${pkg}/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${n.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
    ]);
  }
  return { make, zip };
});
