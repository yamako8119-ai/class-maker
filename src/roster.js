/*
 * 나이스에서 내려받은 반편성(가배정) 엑셀을 읽는다.
 * 열: 학년 | 반 | 번호 | 성명 | 생년월일 | 성별 | 기준성적 | 이전학적(학년 | 반 | 번호) | 특이사항
 * 생년월일은 편성에 쓰지 않고, 결과 엑셀에 다시 적으려고만 읽는다. 없어도 된다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Roster = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const NAMES = { birth: ['생년월일'], name: ['성명', '이름'], gender: ['성별'], score: ['기준성적', '성적'], note: ['특이사항', '비고'] };
  const PLACE = { 학년: 'grade', 반: 'class', 번호: 'number' };
  const GENDER = { 남: 'M', 남자: 'M', M: 'M', 여: 'F', 여자: 'F', F: 'F' };
  const squash = (t) => (t || '').replace(/\s/g, '');
  const numberOf = (t) => { const m = /^(\d+)(?:학년|반|번)?$/.exec(squash(t)); return m ? Number(m[1]) : null; };

  /** 머리글(한 줄 또는 두 줄)을 찾아 열 번호를 돌려준다. 앞에 제목 줄이 있어도 된다. */
  function findHead(rows) {
    const isHead = (r) => r && r.some((t) => NAMES.name.includes(squash(t))) && r.some((t) => NAMES.gender.includes(squash(t)));
    const top = rows.slice(0, 20).findIndex(isHead);
    if (top < 0) return null;
    // 둘째 줄은 "이전학적" 아래의 학년·반·번호다. 위아래로 병합한 칸은 같은 글자가 한 번 더 들어 있다
    const second = rows[top + 1] || [];
    const nameAt = rows[top].findIndex((t) => NAMES.name.includes(squash(t)));
    const two = second.some((t) => PLACE[squash(t)]) && [...NAMES.name, ''].includes(squash(second[nameAt]));
    const at = {};
    for (let c = 0; c < Math.max(rows[top].length, two ? second.length : 0); c++) {
      const over = squash(rows[top][c]), leaf = (two && squash(second[c])) || over.replace(/^이전(?:학적)?(?=학년|반|번호)/, '');
      for (const [key, names] of Object.entries(NAMES)) if (names.includes(leaf) && at[key] === undefined) at[key] = c;
      if (!PLACE[leaf]) continue;
      const key = PLACE[leaf], prev = `prev_${key}`;
      // 같은 이름이 두 번 나오면 뒤쪽이 이전학적이다
      if (over.startsWith('이전') || at[key] !== undefined) { if (at[prev] === undefined) at[prev] = c; } else at[key] = c;
    }
    return { at, from: top + (two ? 2 : 1) };
  }

  /** sheets: [{ name, rows: [[글자]] }] → { students, errors } */
  function parse(sheets) {
    const errors = [], students = [], seen = new Map();
    let found = false;
    for (const sheet of sheets) {
      const head = findHead(sheet.rows);
      if (!head) continue;
      found = true;
      const { at } = head;
      const missing = [['class', '반'], ['number', '번호'], ['score', '기준성적']].filter(([k]) => at[k] === undefined).map(([, t]) => t);
      if (missing.length) { errors.push(`${sheet.name} 시트의 머리글에 ${missing.join(', ')} 열이 없어요.`); continue; }
      for (let i = head.from; i < sheet.rows.length; i++) {
        const cells = sheet.rows[i] || [];
        const get = (key) => (at[key] === undefined ? '' : (cells[at[key]] || '').trim());
        const name = get('name'), classNo = numberOf(get('class')), number = numberOf(get('number'));
        // 쪽마다 되풀이되는 머리글과 합계·빈 줄은 건너뛴다
        if (NAMES.name.includes(squash(name)) || squash(get('class')) === '반') continue;
        if (!name && (classNo === null || number === null)) continue;
        // 반마다 한 쪽씩 나온 파일의 제목·인원 합계 줄은 가로로 병합되어 반·번호·성명 칸에 같은 글자가 들어 있다
        if (classNo === null && name === get('class') && name === get('number')) continue;
        const who = `${sheets.length > 1 ? `${sheet.name} 시트 ` : ''}${i + 1}번째 줄${name ? ` ${name}` : ''}`;
        if (!name) errors.push(`${who}: 성명이 비어 있어요.`);
        if (classNo === null) errors.push(`${who}: 반 "${get('class')}"을(를) 숫자로 읽을 수 없어요.`);
        if (number === null) errors.push(`${who}: 번호 "${get('number')}"을(를) 숫자로 읽을 수 없어요.`);
        const gender = GENDER[squash(get('gender')).toUpperCase()];
        if (!gender) errors.push(`${who}: 성별 "${get('gender')}"을(를) 읽을 수 없어요.`);
        const sc = get('score').replace(/,/g, '');
        const score = sc === '' || sc === '-' ? null : Number(sc);
        if (Number.isNaN(score)) errors.push(`${who}: 기준성적 "${sc}"이(가) 숫자가 아니에요.`);
        const s = {
          id: `${classNo}-${number}`, name, gender, score, grade: numberOf(get('grade')), classNo, number,
          prevGrade: numberOf(get('prev_grade')), prevClass: numberOf(get('prev_class')), prevNumber: numberOf(get('prev_number')), note: get('note'),
          birth: birthOf(get('birth')) ?? get('birth'), // 읽을 수 없는 모양이면 적힌 그대로 둔다
        };
        if (classNo !== null && number !== null) {
          const same = seen.get(s.id);
          // 전체 시트와 반별 시트가 함께 있으면 같은 학생이 두 번 나온다
          // 생년월일은 한쪽 시트에만 있을 수 있어 견주지 않고, 있는 쪽을 쓴다
          if (same && JSON.stringify({ ...same, birth: '' }) === JSON.stringify({ ...s, birth: '' })) { same.birth = same.birth || s.birth; continue; }
          if (same) errors.push(`${who}: ${classNo}반 ${number}번이 ${same.name} 학생과 겹쳐요.`);
          else seen.set(s.id, s);
        }
        students.push(s);
      }
    }
    if (!found) return { students, errors: ['"성명"과 "성별"이 있는 머리글을 찾지 못했어요. 나이스에서 내려받은 반편성 파일인지 확인해 주세요.'] };
    if (!errors.length) {
      if (!students.length) errors.push('학생 줄이 없어요.');
      else if (new Set(students.map((s) => s.grade)).size > 1) errors.push('두 개 이상의 학년이 섞여 있어요. 한 학년만 있는 파일을 올려 주세요.');
      else if (new Set(students.map((s) => s.classNo)).size < 2) errors.push('반이 하나뿐이에요. 모든 반이 들어 있는 파일을 올려 주세요.');
    }
    return { students, errors };
  }
  // ── 신입생 명단 ──
  // 열: 출신초 | 이전 학번(또는 반 | 번호) | 성명 | 생년월일 | 성별 | 특이사항. 실제 양식이 정해지면 이 이름들만 맞춘다
  const NEW = {
    name: ['성명', '이름', '학생명'], gender: ['성별'], school: ['출신초', '출신초교', '출신초등학교', '출신학교', '출신교', '이전학교', '출신학교명'],
    birth: ['생년월일'], no: ['이전학번', '학번'], class: ['반', '이전반', '이전학적반'], number: ['번호', '이전번호', '이전학적번호'], note: ['특이사항', '비고', '참고사항'],
  };
  /** 생년월일을 2014.03.05로 맞춘다. 엑셀 날짜 칸은 1899-12-30부터 센 날수로 들어 있다. 비었으면 '', 읽을 수 없으면 null. */
  function birthOf(text) {
    const t = squash(text);
    if (!t || t === '-') return '';
    let y, m, d;
    const parts = /^(\d{4})[.\-/년](\d{1,2})[.\-/월](\d{1,2})[.일]?$/.exec(t) || /^(\d{4})(\d{2})(\d{2})$/.exec(t);
    if (parts) [y, m, d] = parts.slice(1).map(Number);
    else if (/^[34]\d{4}$/.test(t)) { const at = new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000); [y, m, d] = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()]; }
    else if (/^\d{6}$/.test(t)) [y, m, d] = [2000 + Number(t.slice(0, 2)), Number(t.slice(2, 4)), Number(t.slice(4))];
    const real = new Date(Date.UTC(y, m - 1, d));
    if (!y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return null;
    return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
  }
  /** 초등학교 6학년 학번을 60101 모양으로 맞춘다. 1-1이나 6-1-1로 적힌 것도 맞추고, 반 이름이 숫자가 아니면 적힌 대로 둔다. */
  function schoolNo(no, cls, number) {
    const written = squash(no) || [cls, number].map(squash).filter(Boolean).join('-');
    const m = /^(?:6(?:학년|-))?(\d{1,2})(?:반|-|반-)(\d{1,2})번?$/.exec(written);
    return m ? `6${m[1].padStart(2, '0')}${m[2].padStart(2, '0')}` : written;
  }
  /** 반이 아직 없는 신입생 명단을 읽는다. classNo와 number는 반 수를 정한 뒤 채운다. */
  function parseNew(sheets) {
    const errors = [], students = [], seen = new Set(), same = [];
    let found = false;
    for (const sheet of sheets) {
      const has = (r, key) => r.some((t) => NEW[key].includes(squash(t)));
      const top = sheet.rows.slice(0, 20).findIndex((r) => r && has(r, 'name') && has(r, 'gender'));
      if (top < 0) continue;
      found = true;
      const at = {};
      sheet.rows[top].forEach((t, c) => { for (const [key, names] of Object.entries(NEW)) if (names.includes(squash(t)) && at[key] === undefined) at[key] = c; });
      // 이 프로그램이 내보낸 표처럼 머리글이 두 줄이면 앞의 반·번호는 새 반이고, 이전 학번은 "이전학적" 아래에 있다
      const under = sheet.rows[top + 1] || [], old = (t) => sheet.rows[top].findIndex((x, c) => squash(x) === '이전학적' && squash(under[c]) === t);
      if (old('번호') >= 0) { at.class = old('반') < 0 ? undefined : old('반'); at.number = old('번호'); }
      if (at.school === undefined) { errors.push(`${sheet.name} 시트의 머리글에 출신초 열이 없어요.`); continue; }
      const times = new Map();
      for (let i = top + 1; i < sheet.rows.length; i++) {
        const cells = sheet.rows[i] || [], get = (key) => (at[key] === undefined ? '' : (cells[at[key]] || '').trim());
        const name = get('name'), school = squash(get('school')).replace(/초등학교$/, '초');
        if (NEW.name.includes(squash(name))) continue; // 쪽마다 되풀이되는 머리글
        if (!name && !get('gender')) continue; // 빈 줄과 합계 줄
        if (name === get('gender') && name === get('school')) continue; // 가로로 병합한 제목 줄
        const who = `${sheets.length > 1 ? `${sheet.name} 시트 ` : ''}${i + 1}번째 줄${name ? ` ${name}` : ''}`;
        const gender = GENDER[squash(get('gender')).toUpperCase()], birth = birthOf(get('birth'));
        if (!name) errors.push(`${who}: 성명이 비어 있어요.`);
        if (!gender) errors.push(`${who}: 성별 "${get('gender')}"을(를) 읽을 수 없어요.`);
        if (!school) errors.push(`${who}: 출신초가 비어 있어요.`);
        if (birth === null) errors.push(`${who}: 생년월일 "${get('birth')}"을(를) 읽을 수 없어요.`);
        const prevNo = schoolNo(get('no'), get('class'), get('number'));
        const s = { name, gender, school, birth, prevNo, note: get('note'), score: null, grade: 1, classNo: null, number: null, prevGrade: null, prevClass: null, prevNumber: null };
        // 전체 시트와 학교별 시트가 함께 있으면 같은 학생이 시트마다 나온다. 한 시트 안에서 몇 번째 나온 줄인지까지 같을 때만 같은 학생으로 본다
        const line = JSON.stringify(s), nth = (times.get(line) || []).length;
        times.set(line, [...(times.get(line) || []), i + 1]);
        if (seen.has(`${nth} ${line}`)) continue;
        seen.add(`${nth} ${line}`);
        students.push({ id: `n${students.length + 1}`, ...s });
        // 한 시트에 똑같은 줄이 또 있으면 다른 학생인지 두 번 적힌 것인지 알 수 없으므로 화면에서 묻는다
        if (nth) same.push({ id: `n${students.length}`, name, school, rows: times.get(line), sheet: sheets.length > 1 ? sheet.name : '' });
      }
    }
    if (!found) return { students, errors: ['"성명"과 "성별"이 있는 머리글을 찾지 못했어요. 신입생 명단 파일인지 확인해 주세요.'] };
    if (!errors.length && students.length < 2) errors.push('학생 줄이 없어요.');
    return { students, errors, same };
  }
  /**
   * 배정 결과를 나이스 가배정 엑셀과 같은 표(머리글 두 줄, 이전학적 병합)로 만든다. list: [{ s: 학생, classNo, number }]
   * hasBirth가 false면 생년월일 열을 만들지 않는다. 신입생은 나이스 표에 없는 출신초를 맨 뒤에 붙인다.
   */
  function table(name, list, isNew, hasBirth) {
    const col = (title, width, left) => ({ title, width, left }), year = (g) => (g === null ? null : `${g}학년`);
    const prev = (s) => {
      if (!isNew) return [year(s.prevGrade), s.prevClass, s.prevNumber];
      const m = /^6(\d\d)(\d\d)$/.exec(s.prevNo);
      return m ? ['6학년', Number(m[1]), Number(m[2])] : [null, null, s.prevNo || null];
    };
    const columns = [col('학년', 8), col('반', 6), col('번호', 6), col('성명', 14), ...(hasBirth ? [col('생년월일', 13)] : []), col('성별', 6), col('기준성적', 11), col('이전학적', 8), col('', 6), col('', 6), col('특이사항', 24, true), ...(isNew ? [col('출신초', 16)] : [])];
    const at = columns.findIndex((c) => c.title === '이전학적'), abc = (i) => String.fromCharCode(65 + i);
    return {
      name, heads: 2, columns,
      merges: [`${abc(at)}1:${abc(at + 2)}1`, ...columns.map((_, i) => i).filter((i) => i < at || i > at + 2).map((i) => `${abc(i)}1:${abc(i)}2`)],
      rows: [[...Array(at).fill(null), '학년', '반', '번호', null, ...(isNew ? [null] : [])],
        ...list.map(({ s, classNo, number }) => [year(s.grade), classNo, number, s.name, ...(hasBirth ? [s.birth || null] : []), s.gender === 'M' ? '남' : '여', s.score, ...prev(s), s.note || null, ...(isNew ? [s.school] : [])])],
    };
  }
  /**
   * 나이스 "반편성확정자료(재학생)"와 열·값·줄 순서(이전 반·번호순)가 같은 표. 학번은 나이스가 매긴 일련번호라 우리가 알 수 없고,
   * 10101 같은 학번으로 오해하지 않게 열을 숨긴다(열 자리는 나이스 파일과 같게 남긴다). 선생님은 진급반코드·진급반번호 두 열을 복사해 나이스 파일에 붙여 넣는다. 나이스처럼 숫자도 모두 글자로 적는다.
   */
  function neisTable(list) {
    const text = (n) => (n === null ? null : String(n)), year = (g) => (g === null ? null : `${g}학년`), last = (n) => n ?? Infinity;
    const order = (a, b) => (a === b ? 0 : a - b);
    const rows = [...list].sort(({ s: a }, { s: b }) => order(last(a.prevGrade), last(b.prevGrade)) || order(last(a.prevClass), last(b.prevClass)) || order(last(a.prevNumber), last(b.prevNumber)));
    return {
      name: '나이스 업로드', text: true,
      columns: [['학번', 15], ['성명', 13], ['이전주야과정구분', 17], ['이전학년', 11], ['이전반', 9], ['이전번호', 11], ['진급주야과정구분', 17], ['진급학년', 11], ['진급반코드', 12], ['진급반번호', 12]].map(([title, width]) => ({ title, width, hidden: title === '학번' })),
      rows: rows.map(({ s, classNo, number }) => [null, s.name, '주간', year(s.prevGrade), text(s.prevClass), text(s.prevNumber), '주간', year(s.grade), String(classNo).padStart(2, '0'), String(number)]),
    };
  }
  return { parse, parseNew, table, neisTable };
});
