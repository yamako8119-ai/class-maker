(function () {
  'use strict';
  // 학생 자료는 이 변수에만 있다. 브라우저 저장소에는 아무것도 쓰지 않는다.
  const S = {
    kind: null, count: null, asked: false, // count: 신입생을 나눌 반 수
    // 첫 화면에서 고른 일(KIND)과, [다음]을 눌러 넘어갔는지
    tab: 'draft', students: [], rules: [], mode: 'keep', // keep: 가배정에서 필요한 학생만 옮긴다, fresh: 성적이 고르게 되도록 다시 배정한다
    wiz: { step: 0 }, result: null, fail: null, busy: false,
    pick: [], name: '', password: '', dirty: false,
    demo: false, // 가상 학생으로 체험하는 중인지
  };
  let worker = null;
  let hold = 0, tick = 0; // 계산이 먼저 끝나도 진행 화면을 잠깐 보여 주는 데 쓴다
  const $ = (id) => document.getElementById(id);
  const { RULE_TITLE } = ClassMaker;

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    return el;
  }
  const ico = (name, cls = '') => h('span', { class: `ico ${cls}`, 'data-i': ICONS[name], 'aria-hidden': 'true' });
  /** 버튼은 네 가지만 쓴다: primary(결론) line(도구) ghost(보통) danger(지우기) */
  const btn = (kind, icon, text, onclick, props) => h('button', { class: `btn btn-${kind}`, onclick, ...props }, icon && ico(icon), text);
  const head = (icon, text, cls = '') => h('h3', { class: cls }, ico(icon), text);
  const stat = (k, v, bad) => h('div', { class: 'stat' + (bad ? ' bad' : '') }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, String(v)));
  const student = (id) => S.students.find((s) => s.id === id);
  const isNew = () => S.kind === 'new';
  /** 신입생을 가리키는 말. 출신초를 쓰고, 이름과 출신초가 모두 같은 학생이 또 있으면 생년월일까지 붙인다. */
  const fromOf = (s) => (S.students.some((o) => o !== s && o.name === s.name && o.school === s.school) ? [s.school, s.birth || s.prevNo].filter(Boolean).join(' ') : s.school);
  /** 지금 학번과 이름. 이전 학적이 없는 학생은 가배정의 반·번호로 구분한다. */
  const label = (id) => { const s = student(id); return isNew() ? `${s.name}(${fromOf(s)})` : prevOf(s) ? `${prevOf(s)} ${s.name}` : `${s.name}(${nextOf(s)})`; };
  /** 받침에 맞춰 "와/과"를 붙인다. 괄호로 끝나면 괄호 앞 글자를 본다. */
  const withAnd = (t) => { const c = t.replace(/\([^)]*\)$/, '').slice(-1).charCodeAt(0) - 0xac00; return `${t}${c >= 0 && c < 11172 && c % 28 ? '과' : '와'}`; };
  const fmt = (v, d) => (v === null ? '-' : v.toFixed(d));
  const signed = (v) => { if (v === null) return '-'; const t = v.toFixed(2); return Number(t) === 0 ? '0.00' : t > 0 ? `+${t}` : t; };
  const sexOf = (s) => (s.gender === 'M' ? '남' : '여');
  /** 이전 학적을 학번으로: 1학년 3반 5번 → 10305 */
  const hakbun = (grade, cls, no) => `${grade ?? ''}${String(cls).padStart(2, '0')}${String(no).padStart(2, '0')}`;
  const prevOf = (s) => (isNew() ? s.prevNo : s.prevClass === null || s.prevNumber === null ? '' : hakbun(s.prevGrade, s.prevClass, s.prevNumber));
  /** 가배정대로 진급했을 때의 학번. */
  const nextOf = (s) => `진급 시 ${hakbun(s.grade, s.classNo, s.number)}`;
  const evaluate = (assignment, rules = S.rules) => ClassMaker.evaluate(S.students, rules, assignment);
  const draftOf = () => ClassMaker.draftOf(S.students);
  const errorBox = (lines) => (lines.length ? h('div', { class: 'err', role: 'alert' }, lines.join('\n')) : null);

  const diffList = (lines, bad) => h('div', { class: 'diff-list' }, lines.map((x) => h('div', { class: bad ? 'bad' : '' }, x)));
  /** 알림창. act가 있으면 [취소]와 그 버튼, 없으면 [확인]만 둔다. */
  /** more: 가운데에 하나 더 놓을 버튼 [이름, 할 일] */
  function showBox(title, body, act, onAct, kind = 'primary', more = null) {
    const box = h('dialog', { class: 'wide', onclose: () => box.remove() }, h('h3', {}, title), body,
      h('div', { class: 'row end' }, act && btn('ghost', null, '취소', () => box.close()), more && btn('line', null, more[0], () => { box.close(); more[1](); }),
        btn(act ? kind : 'primary', null, act || '확인', () => { box.close(); if (onAct) onAct(); })));
    document.body.append(box);
    box.showModal();
  }
  function toast(text) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const el = h('div', { class: 'toast', role: 'status' }, ico('check_circle'), text);
    document.body.append(el);
    setTimeout(() => el.remove(), 2500);
  }


  /** 돌고 있는 계산과 지난 오류 안내를 치운다. */
  function stopWork() {
    if (worker) { worker.terminate(); worker = null; }
    clearTimeout(hold); clearInterval(tick);
    S.fail = null; S.busy = false; S.dirty = true;
  }
  const mayDrop = () => !(S.result && S.result.history.length) || window.confirm('손으로 맞바꾼 내용이 사라져요. 계속할까요?');
  function go(tab) { S.tab = tab; S.pick = []; S.fail = null; render(); $('content').scrollTop = 0; }

  function render() {
    $('save').hidden = !S.students.length;
    $('demo').hidden = !S.demo;
    $('export').hidden = !S.result || S.busy;
    const tabs = [['draft', isNew() ? '명단 올리기' : '가배정 올리기', 'list_alt'], ['rules', '조건 정하기', 'rule'], ['result', isNew() ? '배정안 보기' : '수정안 보기', 'view_module'], ['swap', '조율하기', 'swap_horiz']];
    $('tabs').replaceChildren(...tabs.map(([key, title, icon], i) => {
      const locked = (key === 'rules' && !S.students.length) || ((key === 'result' || key === 'swap') && !S.result);
      return h('button', { class: 'tab-btn' + (S.tab === key ? ' active' : ''), onclick: () => go(key), disabled: locked, title },
        ico(icon), h('span', { class: 'name' }, title), locked ? ico('lock', 'end') : h('span', { class: 'step' }, String(i + 1)));
    }));
    $('content').replaceChildren(...{ draft: viewDraft, rules: viewRules, result: isNew() ? viewPlan : viewResult, swap: viewSwap }[S.tab]().flat(Infinity).filter(Boolean));
  }

  // ── 1 가배정 ──
  function download(name, data, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  /** 새 파일에서는 반·번호가 달라지므로 이전 학적과 이름으로 같은 학생을 찾아 조건을 옮긴다. */
  function carryRules(next) {
    const key = (s) => (isNew() ? [s.name, s.gender, s.school, s.birth, s.prevNo] : [s.name, s.gender, s.prevGrade, s.prevClass, s.prevNumber]).join('|');
    const at = new Map(), lost = new Set(), rules = [];
    for (const s of next) at.set(key(s), at.has(key(s)) ? null : s.id);
    for (const r of S.rules) {
      const ids = [];
      for (const id of r.ids) { const to = at.get(key(student(id))); if (to) ids.push(to); else lost.add(student(id).name); }
      if (ids.length < (['special', 'even'].includes(r.type) ? 1 : 2)) continue;
      rules.push({ ...r, ids });
    }
    return { rules, lost: [...lost] };
  }
  async function upload(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const up = $('draft-up');
    up.disabled = true; up.replaceChildren(h('span', { class: 'spin' }), '올리는 중…');
    let r = null, why = '';
    try { r = Roster[isNew() ? 'parseNew' : 'parse'](await XlsxRead.read(await file.arrayBuffer())); } catch (e) {
      console.error('반편성 파일 읽기 실패', e);
      why = e.message;
    }
    render();
    if (!r) return showBox('파일을 읽지 못했어요', [h('p', {}, why)]);
    if (r.errors.length) return showBox('파일에서 고칠 곳이 있어요', [diffList(r.errors, true)]);
    // 체험하던 가상 학생의 조건과 배정은 새 명단으로 옮기지 않는다
    if (S.demo) { S.demo = false; S.rules = []; S.result = null; S.mode = 'keep'; S.wiz = { step: 0 }; }
    if (!r.same || !r.same.length) return take(r.students);
    const twice = new Set(r.same.map((x) => x.id));
    showBox('똑같이 적힌 줄이 있어요', [
      h('p', {}, '이름, 성별, 출신초, 생년월일, 이전 학번이 모두 같아요. 서로 다른 학생인가요?'),
      diffList(r.same.map((x) => `${x.name}(${x.school}): ${x.sheet ? `${x.sheet} 시트 ` : ''}${x.rows.join(', ')}번째 줄`)),
    ], '모두 다른 학생으로 올리기', () => take(r.students), 'primary', ['겹친 줄은 빼고 올리기', () => take(r.students.filter((s) => !twice.has(s.id)))]);
  }
  /** 엑셀 없이 가상 학생으로 써 본다. 첫 화면에서 아직 고르지 않았으면 진급으로 시작한다. */
  function tryDemo() {
    S.kind = S.kind || 'promote'; S.asked = true; S.demo = true;
    take(Roster[isNew() ? 'parseNew' : 'parse'](Demo.sheets(isNew())).students);
  }
  /** 읽은 학생으로 명단을 바꾼다. 정해 둔 조건이 있으면 새 명단으로 옮긴다. */
  function take(students) {
    const { rules, lost } = carryRules(students);
    const apply = () => {
      stopWork();
      S.students = isNew() && S.count ? ClassMaker.deal(students, S.count) : students; S.rules = rules; S.result = null; S.pick = [];
      render(); toast(`${S.demo ? '가상 ' : ''}학생 ${students.length}명을 올렸어요`);
    };
    if (!S.rules.length && !S.result) return apply();
    showBox('올린 파일을 바꿀까요?', [
      h('p', {}, S.result ? `지금 ${isNew() ? '배정안' : '수정안'}은 지워지고, 조건은 그대로 남아요.` : '조건은 그대로 남아요.'),
      lost.length ? h('p', { class: 'warn' }, `새 파일에서 찾지 못해 조건에서 빠지는 학생: ${lost.join(', ')}`) : null,
    ].filter(Boolean), '바꾸기', apply);
  }
  /** "2학년 1반". 파일에 학년이 없으면 반만 쓴다. */
  const gradeText = () => (S.students[0].grade === null ? '' : `${S.students[0].grade}학년 `);
  const className = (no) => `${gradeText()}${no}반`;
  /** 기준성적은 파일에서 가장 긴 소수 자릿수(두 자리까지)에 맞춰 적는다. */
  function scoreText(v) {
    if (v === null) return '-';
    const digits = Math.max(...S.students.map((s) => (String(s.score ?? '').split('.')[1] || '').length));
    return v.toFixed(Math.min(digits, 2));
  }
  /** 전체 평균보다 높으면 오른쪽, 낮으면 왼쪽으로 뻗는 막대. */
  function diffBar(diff, most) {
    const w = most ? Math.abs(diff || 0) / most * 50 : 0;
    return h('span', { class: 'dbar', 'aria-hidden': 'true' }, h('i', { class: diff < 0 ? 'low' : 'high', style: `width:${w}%;${diff < 0 ? 'right' : 'left'}:50%` }));
  }
  /** 이전에 같은 반이던 학생이 새 반마다 몇 명씩 있는지 센다. 파일에 이전 반이 없으면 null. */
  function mates(assignment) {
    const known = S.students.filter((s) => s.prevClass !== null), prevs = [...new Set(known.map((s) => s.prevClass))].sort((a, b) => a - b);
    if (!prevs.length) return null;
    const fair = Math.max(...prevs.map((p) => ClassMaker.evenMax(S.students, known.filter((s) => s.prevClass === p).map((s) => s.id)))); // 고르게 나눴을 때 한 반 최대 인원
    const rows = ClassMaker.classList(S.students).map((classNo) => ({ classNo, counts: prevs.map((p) => known.filter((s) => s.prevClass === p && assignment[s.id] === classNo).length) }));
    return { prevs, rows, fair, max: Math.max(...rows.flatMap((x) => x.counts)) };
  }
  const statRow = (c) => [fmt(c.mean, 2), signed(c.diff), fmt(c.sd, 1)];
  const KIND = {
    new: { icon: 'groups', name: '신입생을 배정할게요', desc: '출신초와 남녀 수가 고르게 새로 배정해요' },
    promote: { icon: 'trending_up', name: '진급할 학생을 배정할게요', desc: '나이스 가배정 엑셀을 올려 조건에 맞게 고쳐요' },
  };
  /** 첫 화면으로 돌아간다. 올린 명단부터 모두 지운다. */
  const homeBtn = () => btn('ghost', 'arrow_back', '처음으로', () => showBox('처음 화면으로 돌아갈까요?', [
    h('p', {}, `올린 명단${S.rules.length ? '과 정한 조건' : ''}${S.result ? `, ${isNew() ? '배정안' : '수정안'}` : ''}이 모두 지워져요. 남기려면 먼저 [작업 저장]을 눌러 주세요.`)], '처음으로', () => {
    stopWork();
    Object.assign(S, { demo: false, kind: null, count: null, asked: false, students: [], rules: [], mode: 'keep', wiz: { step: 0 }, result: null, name: '', password: '', dirty: false });
    show.marks.clear(); show.off.clear(); factOpen = undefined;
    go('draft');
  }, 'danger'), { id: 'home' });
  // 영상은 웹 주소로 열었을 때만 곁에 있다. 내려받은 파일 하나로 쓸 때는 버튼을 두지 않는다
  const VIDEO = location.protocol.startsWith('http') ? 'guide/usage.mp4' : null;
  const VIDEO_STEPS = ['[진급할 학생을 배정할게요]를 고르고 [다음]을 눌러요', '나이스에서 가배정(성적순)한 엑셀을 내려받아 올려요. 엑셀 없이 써 보려면 첫 화면에서 [가상 학생으로 체험하기]를 눌러요', '[조건 정하기]를 눌러요', '배정 방식을 고르고 [다음]을 눌러요', '분리할 두 학생을 고른 뒤, 표에서 두 학생이 만나는 칸을 누르고 [저장]을 눌러요', '특수교육대상학생을 고르고 [저장]을 눌러요', '같은 반에 둘 학생을 고르고 [묶음 만들기]와 [저장]을 눌러요', '고르게 배정할 학생을 고르고 [저장]을 눌러요', '흩어 놓을 학생을 고르고 [무리 만들기]와 [저장]을 눌러요. 해당하는 학생이 없는 질문에는 [없어요]를 골라요', '[조건대로 학생 옮기기]를 눌러요', '[조건]을 눌러 모두 지켰는지 확인해요', '[성적순]을 눌러 반마다 고르게 나뉘었는지 확인해요', '[엑셀 내려받기]를 눌러 결과를 받아요'];
  function openGuide() {
    const error = h('div', { class: 'err', role: 'alert', hidden: true }, '영상을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.');
    const video = h('video', { controls: true, playsInline: true, preload: 'none', poster: 'guide/usage-poster.jpg', src: VIDEO, onerror: () => { error.hidden = false; } });
    const box = h('dialog', { class: 'guide', 'aria-label': '사용법 영상', onclose: () => { video.pause(); box.remove(); } }, h('h3', {}, '사용법 영상'), video, error,
      h('details', {}, h('summary', {}, '글로 보기'), h('ol', {}, VIDEO_STEPS.map((t) => h('li', {}, t)))),
      h('div', { class: 'row end' }, btn('ghost', null, '닫기', () => box.close())));
    document.body.append(box);
    box.showModal();
    video.play().catch(() => {}); // 자동 재생이 막히면 재생 버튼을 누르면 된다
  }
  /** 첫 화면: 어떤 학생을 배정할지 고른다. */
  function viewKind() {
    const choose = (v) => { S.kind = v; render(); document.querySelector('.wiz-opt.on').focus(); };
    return [h('div', { class: 'wiz kind' }, h('div', { class: 'wiz-q' }, '어떤 학생을 배정할까요?'),
      h('div', { class: 'wiz-list', role: 'radiogroup' }, Object.entries(KIND).map(([v, k]) => option(S.kind === v, k.icon, k.name, () => choose(v), k.desc))),
      h('div', { class: 'wiz-foot' }, VIDEO && btn('ghost', null, '사용법 영상', openGuide, { id: 'guide-open', class: 'btn btn-ghost wiz-btn' }), btn('line', 'play_arrow', '가상 학생으로 체험하기', tryDemo, { id: 'try', class: 'btn btn-line wiz-btn' }), btn('primary', null, '다음', () => { S.asked = true; render(); }, { class: 'btn btn-primary wiz-btn grow', disabled: !S.kind })))];
  }
  function viewDraft() {
    if (!S.students.length && !S.asked) return viewKind();
    const file = h('input', { type: 'file', id: 'draft-file', accept: '.xlsx', hidden: true, onchange: () => upload(file) });
    if (!S.students.length) {
      return [h('div', { class: 'wiz' }, h('div', { class: 'wiz-q' }, isNew() ? '신입생 명단\n엑셀 파일을 올려 주세요' : '나이스에서 내려받은\n반편성 엑셀 파일을 올려 주세요'),
        h('div', { class: 'wiz-foot' }, btn('ghost', null, '이전', () => { S.asked = false; render(); }, { class: 'btn btn-ghost wiz-btn' }), btn('primary', 'upload', '엑셀 파일 올리기', () => file.click(), { id: 'draft-up', class: 'btn btn-primary wiz-btn grow' }), file))];
    }
    if (isNew()) return viewList(file);
    const st = S.students, at = draftOf(), r = evaluate(at);
    const male = st.filter((s) => s.gender === 'M').length, none = st.filter((s) => s.score === null).length;
    const most = Math.max(...r.classes.map((c) => Math.abs(c.diff || 0)));
    const prev = st.some(prevOf), mix = mates(at);
    return [
      h('div', { class: 'split' }, stick(h('div', { class: 'card' },
        h('div', { class: 'row' }, head('bar_chart', `${gradeText()}반별 성적`, 'grow'), homeBtn(), btn('line', 'upload', '엑셀 파일 다시 올리기', () => file.click(), { id: 'draft-up' }), file),
        h('div', { class: 'tbl-wrap full' }, h('table', { class: 'tight' },
          h('thead', {}, h('tr', {}, ['반', '인원', '남', '여', '평균', '편차', '표준편차'].map((t) => h('th', t === '편차' ? { title: '반 평균 − 전체 평균', colSpan: 2 } : {}, t)))),
          h('tbody', {}, r.classes.map((c) => { const [mean, diff, sd] = statRow(c); return h('tr', {}, [`${c.classNo}반`, c.total, c.male, c.female, mean].map((v) => h('td', {}, String(v))), h('td', { class: 'num' }, diff), h('td', { class: 'bar' }, diffBar(c.diff, most)), h('td', {}, sd)); }),
            h('tr', { class: 'sum' }, ['전체', st.length, male, st.length - male, fmt(r.mean, 2)].map((v) => h('td', {}, String(v))), h('td', { colSpan: 2 }), h('td', {}, fmt(r.sd, 1)))))),
        h('div', { class: 'under' }, '반 평균 최대 차이 ', h('b', {}, `${fmt(r.gap, 2)}점`), none ? [' · 성적 없음 ', h('b', {}, `${none}명`)] : null)),
        mix && h('div', { class: 'card' }, head('groups', MATES), mateGrid(mix), h('div', { class: 'mate-low' }, mateKey(mix), h('div', { class: 'under' }, '최대 ', h('b', {}, `${mix.max}명`))))),
      h('div', { class: 'classes' }, r.classes.map((c) => h('div', { class: 'card' },
        h('div', { class: 'row' }, h('h3', {}, className(c.classNo)), h('span', { class: 'muted' }, `${c.total}명 (남 ${c.male}, 여 ${c.female})`)),
        h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', { class: 'l' }, '성명'), h('th', {}, '성별'), h('th', {}, '기준성적'), prev && h('th', {}, '이전 학번'))),
          h('tbody', {}, st.filter((s) => s.classNo === c.classNo).sort((a, b) => a.number - b.number).map((s) => [h('tr', { class: s.note ? 'noted' : '' },
            h('td', {}, String(s.number)), h('td', { class: 'l' }, s.name), h('td', {}, sexOf(s)), h('td', {}, scoreText(s.score)),
            prev && h('td', {}, prevOf(s) || '-')), s.note ? h('tr', { class: 'note' }, h('td', {}), h('td', { class: 'l', colSpan: prev ? 4 : 3 }, s.note)) : null]))))))),
    ];
  }

  let schoolOn = null; // 명단에서 보고 있는 출신초
  /** 신입생 명단: 왼쪽 표에서 고른 출신초의 학생을 오른쪽에 여러 단으로 보여 준다. */
  function viewList(file) {
    const st = S.students, names = [...new Set(st.map((s) => s.school))].sort((a, b) => a.localeCompare(b, 'ko'));
    const size = (list) => { const m = list.filter((s) => s.gender === 'M').length; return [list.length, m, list.length - m]; };
    const of = (name) => st.filter((s) => s.school === name), no = st.some(prevOf);
    if (!names.includes(schoolOn)) schoolOn = names[0];
    const open = (name) => { schoolOn = name; render(); document.querySelector('.pick-row.on').focus({ preventScroll: true }); };
    const own = of(schoolOn), [n, m, f] = size(own), cols = Math.min(4, Math.ceil(n / 20)), tall = Math.ceil(n / cols);
    const twins = ClassMaker.sameNames(st).map((ids) => ids.map(student));
    return [h('div', { class: 'split' }, stick(h('div', { class: 'card' },
      h('div', { class: 'row' }, head('list_alt', '출신초별 인원', 'grow'), homeBtn(), btn('line', 'upload', '엑셀 파일 다시 올리기', () => file.click(), { id: 'draft-up' }), file),
      h('div', { class: 'tbl-wrap full' }, h('table', { class: 'tight' },
        h('thead', {}, h('tr', {}, h('th', { class: 'l' }, '출신초'), ['인원', '남', '여'].map((t) => h('th', {}, t)))),
        h('tbody', {}, names.map((name) => h('tr', { class: `pick-row${name === schoolOn ? ' on' : ''}`, tabIndex: 0, 'aria-selected': String(name === schoolOn), onclick: () => open(name),
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(name); } } }, h('td', { class: 'l' }, name), size(of(name)).map((v) => h('td', {}, String(v))))),
          h('tr', { class: 'sum' }, h('td', { class: 'l' }, '전체'), size(st).map((v) => h('td', {}, String(v)))))))),
    twins.length ? h('div', { class: 'card' }, head('person_search', `동명이인 ${twins.flat().length}명`),
      h('div', { class: 'tbl-wrap full' }, h('table', { class: 'tight same-name' },
        h('thead', {}, h('tr', {}, h('th', { class: 'l' }, '성명'), h('th', { class: 'l' }, '출신초'), no && h('th', {}, '이전 학번'), h('th', {}, '생년월일'), h('th', {}, '성별'))),
        twins.map((group) => h('tbody', {}, group.map((s, i) => h('tr', {}, i ? null : h('td', { class: 'l', rowSpan: group.length }, s.name), h('td', { class: 'l' }, s.school), no && h('td', {}, prevOf(s) || '-'), h('td', {}, s.birth || '-'), h('td', {}, sexOf(s))))))))) : null),
    h('div', { class: 'card school-list' }, h('div', { class: 'row school-h' }, h('h3', {}, schoolOn), h('span', { class: 'muted' }, `${n}명 (남 ${m}, 여 ${f})`)),
      h('div', { class: 'school-cols' }, Array.from({ length: cols }, (_, i) => h('table', {}, h('thead', {}, h('tr', {}, no && h('th', {}, '이전 학번'), h('th', { class: 'l' }, '성명'), h('th', {}, '성별'))),
        h('tbody', {}, own.slice(i * tall, (i + 1) * tall).map((s) => [h('tr', { class: s.note ? 'noted' : '' }, no && h('td', {}, prevOf(s) || '-'), h('td', { class: 'l' }, s.name), h('td', {}, sexOf(s))),
          s.note ? h('tr', { class: 'note' }, no && h('td', {}), h('td', { class: 'l', colSpan: 2 }, s.note)) : null])))))))];
  }

  // ── 2 조건 ──
  const MAX_COUNT = 30;
  /** 반 수를 정한다. 다른 조건처럼 배정안은 그대로 두고, 다시 배정할 때 새 반 수로 나눈다. */
  function setCount(n) {
    if (n === S.count) return;
    S.count = n; S.mode = 'fresh'; S.dirty = true;
    if (!S.result) S.students = ClassMaker.deal(S.students, n);
  }
  /** 앞으로 배정할 반 수로 나눈 학생들. 배정안을 만든 뒤 반 수를 고쳤으면 S.students와 다르다. */
  const planned = () => (isNew() && S.count && ClassMaker.classList(S.students).length !== S.count ? ClassMaker.deal(S.students, S.count) : S.students);
  const sizeText = (n) => { const all = S.students.length, low = Math.floor(all / n), high = Math.ceil(all / n); return `한 반에 ${low === high ? low : `${low}~${high}`}명이 돼요`; };
  /** 반 수를 적는 칸. 고칠 때마다 onset을 쓸 수 있는 수면 그 수로, 아니면 null로 부른다. */
  function countField(value, onset) {
    const note = h('span', { class: 'cnt-note' }), max = Math.min(MAX_COUNT, S.students.length);
    const read = () => { const n = Number(input.value); return Number.isInteger(n) && n >= 2 && n <= max ? n : null; };
    const show = () => { const n = read(); note.textContent = n ? sizeText(n) : input.value ? `2부터 ${max}까지 적을 수 있어요` : ''; note.classList.toggle('bad', !n); return n; };
    const input = h('input', { type: 'number', min: 2, max, value: value ?? '', 'aria-label': '반 수', oninput: () => onset(show()) });
    show();
    return h('div', { class: 'cnt' }, input, h('span', {}, '개 반'), note);
  }
  // 이동반편성의 편성 조건과 같은 방식이다: "있어요/없어요"를 하나씩 묻고, 있으면 창에서 반을 눌러 학생을 고른다.
  // 분리할 학생은 쌍으로만 받는다. 다섯 명을 한 묶음으로 받으면 다섯 명이 모두 다른 반이 되어 버린다
  const ASK = {
    apart: { type: 'separate', name: '분리할 학생', q: '반드시 분리해야 할 학생이 있나요?', sub: '학교폭력 이슈, 쌍둥이 등으로 절대 함께하면 안 되는 학생 규칙을 정해요' },
    special: { type: 'special', name: '특수교육대상학생', q: '통합학급에 배정할\n특수교육대상학생이 있나요?', sub: '한 반에 몰리지 않도록 각 반에 고르게 배정해요' },
    with: { type: 'together', name: '같은 반에 둘 학생', q: '같은 반에 함께 배정해야 할 학생이 있나요?', sub: '같은 반으로 묶어줘서 특히 배려해줘야 하는 학생이 있으면 정해주세요' },
    // 진급에서만 묻는다
    even: { type: 'even', name: '고르게 배정할 학생', q: '한 반에 몰리지 않게\n고르게 배정할 학생이 있나요?', soft: true, promoteOnly: true, sub: '고른 학생을 각 반에 고르게 나눠요' },
    crowd: { type: 'spread', name: '흩어 놓을 무리', q: '서로 떨어뜨려 놓아야 할 무리가 있나요?', soft: true, sub: '가능한 만큼 여러 반에 흩어놔요. 몇 명은 같은 반이 될 수도 있어요.' },
  };
  // 꼭 지키는 조건과 되는 만큼만 지키는 조건은 색과 이름표로 가른다. 질문도 꼭 지키는 것부터 묻는다
  const LEVEL = {
    must: { name: '반드시', icon: 'lock', note: '하나라도 지킬 수 없으면 학생을 옮기지 않고 알려 줘요' },
    soft: { name: '가능하면', icon: 'tune', note: '다 지킬 수 없으면 일부 학생은 같은 반이 될 수 있어요' },
  };
  const steps = () => Object.keys(ASK).filter((key) => !(ASK[key].promoteOnly && isNew()));
  const pages = () => [isNew() ? 'count' : 'mode', ...steps()]; // 질문 화면의 순서
  const MODE = {
    fresh: { icon: 'groups', name: '성적이 고르게 되도록 다시 배정할게요', desc: '학생 대부분의 반이 바뀌어요. 반별 성적 차이가 가장 작아지고, 상·중·하위권과 이전 반 학생도 고르게 나뉘어요' },
    keep: { icon: 'lock', name: '가배정을 최대한 유지할게요', desc: '조건에 걸리는 학생만 옮겨요. 반별 성적 차이는 거의 그대로예요' },
  };
  const setMode = (v) => { if (S.mode !== v) { S.mode = v; stopWork(); } };
  const levelOf = (key) => (ASK[key].soft ? 'soft' : 'must');
  // 질문 화면은 뜻, 창은 조작 방법만 말한다. 두 가지의 차이를 말로 푸는 곳은 요약 화면 하나다
  const levelMark = (lv, note) => h('div', { class: 'lv' }, h('span', { class: 'lv-tag' }, ico(LEVEL[lv].icon), LEVEL[lv].name), note ? h('span', {}, isNew() ? LEVEL[lv].note.replace('학생을 옮기지', '학생을 배정하지') : LEVEL[lv].note) : null);
  /** 가배정에서 같은 반이 된 동명이인. 묻지 않고 늘 분리하며, 조건 정리 화면에서 알려 준다. */
  const sameInClass = () => ClassMaker.evaluate(S.students, [], draftOf()).broken;
  const rulesOf = (key) => S.rules.filter((r) => r.type === ASK[key].type);
  const ruleLevel = (r) => (['spread', 'even'].includes(r.type) ? '가능하면' : '반드시');
  const ruleText = (r) => r.ids.map(label).join(r.type === 'separate' ? ' ↔ ' : ', ');
  /** 예전에 저장한 작업의 조건을 지금 모양(두 명씩 분리, 무리)으로 바꾼다. */
  const modernRules = (rules) => rules.flatMap((r) => {
    if (!Object.values(ASK).some((x) => x.type === r.type)) return []; // 지금은 없는 조건
    if (r.type !== 'separate') return [r];
    if (r.level !== 'must') return [{ type: 'spread', ids: r.ids }];
    return r.ids.flatMap((a, i) => r.ids.slice(i + 1).map((b) => ({ type: 'separate', ids: [a, b], level: 'must' })));
  });

  function viewRules() { return S.busy ? viewWork() : S.wiz ? viewWizard() : viewSummary(); }
  function moveStep(step) {
    S.wiz = step >= pages().length ? null : { step, picks: S.wiz.picks };
    render(); $('content').scrollTop = 0;
  }
  const option = (on, icon, name, onclick, desc) => h('button', { class: 'wiz-opt' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), onclick },
    ico(icon, 'mi'), h('span', { class: 'grow' }, h('span', { class: 'nm' }, name), desc ? h('span', { class: 'desc' }, desc) : null), ico(on ? 'check_circle' : 'circle', 'chk'));
  const chip = (text) => h('span', { class: 'ap-chip on still' }, text);

  /** 선택지는 고르기만 한다. 넘어가는 것은 아래 [다음]뿐이다. 고른 답은 이전으로 돌아와도 남는다. */
  function viewCount() {
    let n = S.count;
    const next = btn('primary', null, '다음', () => { setCount(n); moveStep(1); }, { class: 'btn btn-primary wiz-btn grow', disabled: !n });
    return [h('div', { class: 'wiz lv-must', onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && n) next.click(); } },
      h('div', { class: 'wiz-dots' }, pages().map((_, i) => h('span', { class: i ? '' : 'on' }))),
      h('div', { class: 'wiz-q tight' }, '신입생을 몇 개 반으로 나눌까요?'), h('p', { class: 'wiz-sub' }, `신입생은 모두 ${S.students.length}명이에요`),
      countField(n, (v) => { n = v; next.disabled = !v; }), h('div', { class: 'wiz-foot' }, next))];
  }
  function viewWizard() {
    if (isNew() && !S.wiz.step) return viewCount();
    const { step } = S.wiz, key = pages()[step], ask = ASK[key];
    const picks = S.wiz.picks || (S.wiz.picks = {}), has = ask ? rulesOf(key) : [];
    // 이미 정한 것이 있으면 그 답이 골라진 채로 나온다
    const now = key in picks ? picks[key] : has.length ? false : null;
    const choose = (v) => { picks[key] = v; render(); const on = document.querySelector('.wiz-opt.on'); if (on) on.focus(); };
    const next = () => {
      if (!ask) { setMode(now); moveStep(step + 1); }
      else if (now) openPicker(key, () => { picks[key] = false; moveStep(step + 1); });
      else moveStep(step + 1);
    };
    const list = (...opts) => h('div', { class: 'wiz-list', role: 'radiogroup' }, opts.map(([v, icon, name]) => option(now === v, icon, name, () => choose(v))));
    const old = ask ? null : mates(draftOf());
    const body = !ask ? [h('div', { class: 'wiz-q tight' }, '가배정을 얼마나 바꿀까요?'),
      h('p', { class: 'wiz-sub' }, `지금 가배정은 반 평균이 최대 ${fmt(evaluate(draftOf()).gap, 2)}점 차이 나${old ? `고,\n이전에 같은 반이던 학생이 한 반에 최대 ${old.max}명 있어요` : '요'}`),
      h('div', { class: 'wiz-list', role: 'radiogroup' }, Object.entries(MODE).map(([v, m]) => option(now === v, m.icon, m.name, () => choose(v), m.desc)))]
      : [h('div', { class: 'wiz-q tight' }, ask.q), h('p', { class: 'wiz-sub' }, ask.sub),
      has.length ? h('div', { class: 'wiz-chips' }, has.map((r) => chip(ruleText(r)))) : null,
      has.length ? list([true, 'edit', '있어요 — 고칠게요'], [false, 'groups', '이대로 둘게요']) : list([true, 'person_search', '있어요'], [false, 'close', '없어요'])];
    return [h('div', { class: `wiz lv-${ask ? levelOf(key) : 'must'}` },
      h('div', { class: 'wiz-dots' }, pages().map((_, i) => h('span', { class: i === step ? 'on' : i < step ? 'done' : '' }))),
      ask ? levelMark(levelOf(key)) : null, body,
      h('div', { class: 'wiz-foot' },
        step ? btn('ghost', null, '이전', () => moveStep(step - 1), { class: 'btn btn-ghost wiz-btn' }) : null,
        btn('primary', null, '다음', next, { class: 'btn btn-primary wiz-btn grow', disabled: now === null })))];
  }

  // 학생을 고르는 창. 선생님은 지금 반으로 학생을 기억하므로 이전 학적의 반으로 나눠 보여 준다
  const MAX_PICK = 40;
  function openPicker(key, onSaved) {
    const { type, name } = ASK[key], pairMode = key === 'apart', oneList = key === 'special' || key === 'even';
    const unit = key === 'crowd' ? '무리' : '묶음';
    const spot = (s) => (isNew() ? s.school : s.prevClass);
    const roster = [...S.students].sort((a, b) => (isNew() ? a.school.localeCompare(b.school, 'ko') || a.prevNo.localeCompare(b.prevNo, 'ko', { numeric: true }) : 0) || (a.prevClass ?? 999) - (b.prevClass ?? 999) || (a.prevNumber ?? 999) - (b.prevNumber ?? 999) || a.name.localeCompare(b.name, 'ko'));
    const classes = [...new Set(roster.map(spot))];
    const inTab = (c) => roster.filter((s) => spot(s) === c);
    const tabName = (c) => (c === null ? '이전 반 없음' : isNew() ? c : `${c}반`);
    const pairKey = (a, b) => [a, b].sort().join('|');
    const pairs = new Map(pairMode ? rulesOf(key).map((r) => [pairKey(...r.ids), [...r.ids]]) : []);
    const groups = pairMode || oneList ? [] : rulesOf(key).map((r) => ({ ids: [...r.ids] }));
    // 분리할 학생과 같은 반에 둘 학생이 서로 모순되지 않게 고르는 순간 막는다
    const specials = rulesOf('special').flatMap((r) => r.ids), alone = (ids) => ({ type: 'separate', ids, level: 'must', max: ClassMaker.evenMax(planned(), ids) });
    const apart = [...rulesOf('apart'), alone(specials), ...ClassMaker.sameNames(S.students).map((ids) => ({ type: 'separate', ids, level: 'must' }))], tied = ClassMaker.ties(rulesOf('with'));
    let cur = pairMode ? [...new Set([...pairs.values()].flat())] : oneList ? [...new Set(rulesOf(key).flatMap((r) => r.ids))] : [];
    let cls = classes[0], q = '';
    const result = () => (pairMode ? [...pairs.values()].map((ids) => ({ type, ids, level: 'must' }))
      : oneList ? (cur.length ? [{ type, ids: [...cur] }] : [])
      : groups.map((g) => ({ type, ids: g.ids })));
    const clashOf = (ids) => (key === 'special' ? ClassMaker.clash([...rulesOf('with'), alone(ids)]) : key === 'with' ? ClassMaker.clash([...apart, ...result(), { type, ids }]) : null);
    /** 왜 안 되는지 두 학생의 이름으로 말한다. id는 방금 고르려던 학생. */
    const clashText = ([a, b], id) => (key === 'special' ? `${label(a)}, ${label(b)} 학생은 같은 반에 둘 학생으로 정해져 있어 서로 다른 반에 배정할 수 없어요.`
      : specials.includes(a) && specials.includes(b) ? `${label(a)}, ${label(b)} 학생은 특수교육대상학생이라 같은 반에 둘 수 없어요.`
      : student(a).name === student(b).name ? `${label(a)}, ${label(b)} 학생은 동명이인이라 같은 반에 둘 수 없어요.` : id && id !== a && id !== b
      ? `${label(id)} 학생을 고르면 분리할 학생인 ${label(a)}, ${label(b)} 학생이 같은 반이 돼요.`
      : `${label(a)}, ${label(b)} 학생은 분리할 학생이라 같은 반에 둘 수 없어요.`);
    const first = JSON.stringify(result());
    const changed = () => cur.length !== 0 && !pairMode && !oneList || JSON.stringify(result()) !== first;

    const msg = h('div', { class: 'pk-msg', role: 'alert' });
    const find = h('input', { class: 'pk-q', placeholder: isNew() ? '이름 또는 출신초' : '이름 또는 학번', 'aria-label': '학생 찾기', autocomplete: 'off', oninput: () => { q = find.value.trim(); paint(); } });
    const tabs = h('div', { class: 'pk-tabs' }), list = h('div', { class: 'pk-list' }), side = h('div', { class: 'pk-side' });
    // 묶음에 이미 든 학생은 다시 고를 수 없다(무리는 여러 곳에 들 수 있다)
    const taken = (id) => !pairMode && !oneList && key !== 'crowd' && groups.some((g) => g.ids.includes(id));
    const dropOut = (id) => { cur = cur.filter((x) => x !== id); for (const [k, v] of pairs) if (v.includes(id)) pairs.delete(k); };
    // 이미 어긋나 있으면 무엇을 골라도 걸리므로 그때는 막지 않고 까닭만 보여 준다
    const refuse = (id) => { const c = !cur.includes(id) && !clashOf(cur) && clashOf([...cur, id]); return c ? clashText(c, id) : ''; };
    const toggle = (id) => {
      const why = refuse(id);
      if (why) { msg.textContent = why; return; }
      if (cur.includes(id)) dropOut(id);
      else if (cur.length < MAX_PICK) cur.push(id);
      else { msg.textContent = `한 번에 ${MAX_PICK}명까지 고를 수 있어요.`; return; }
      paint();
    };
    const x = (title, onclick) => h('button', { class: 'pk-x', title, 'aria-label': title, onclick }, '×');

    /** 다시 그려도 보던 자리와 누른 단추를 잃지 않게 한다. */
    function paint() {
      const wrong = clashOf(cur);
      msg.textContent = wrong ? clashText(wrong) : '';
      const keep = [list.scrollTop, side.querySelector('.mx') ? [side.querySelector('.mx').scrollTop, side.querySelector('.mx').scrollLeft] : [0, 0]];
      const focus = document.activeElement && document.activeElement.dataset.f;
      tabs.replaceChildren(...classes.map((c) => h('button', { class: 'ap-chip' + (!q && c === cls ? ' on' : ''), 'data-f': `c${c}`, onclick: () => { cls = c; q = ''; find.value = ''; list.scrollTop = 0; paint(); } },
        tabName(c), h('span', {}, String(inTab(c).length)))));
      const shown = q ? roster.filter((s) => s.name.includes(q) || prevOf(s).startsWith(q) || (isNew() && s.school.includes(q))) : inTab(cls);
      const grade = roster.find((s) => s.prevGrade !== null);
      list.replaceChildren(h('div', { class: 'pk-area' }, q ? `"${q}" 찾은 학생 ${shown.length}명` : cls === null || isNew() ? tabName(cls) : `${grade ? `${grade.prevGrade}학년 ` : ''}${cls}반`),
        shown.length ? h('div', { class: 'pk-grid' }, shown.map((s) => {
          const why = taken(s.id) ? '' : refuse(s.id);
          return h('button', {
            class: 'ap-chip' + (cur.includes(s.id) ? ' on' : '') + (why ? ' no' : ''), 'data-f': s.id, disabled: taken(s.id), 'aria-disabled': String(!!why),
            title: why || [!isNew() && nextOf(s), s.note].filter(Boolean).join(', '), onclick: () => toggle(s.id),
          }, h('b', {}, isNew() && q ? s.school : prevOf(s)), ' ', isNew() && fromOf(s) !== s.school ? `${s.name}(${s.birth || s.prevNo})` : s.name);
        })) : h('div', { class: 'muted pk-none' }, '찾는 학생이 없어요'));
      side.replaceChildren(...(pairMode ? matrix() : oneList ? chosen() : bundle()).flat(Infinity).filter(Boolean));
      list.scrollTop = keep[0];
      const mx = side.querySelector('.mx');
      if (mx) [mx.scrollTop, mx.scrollLeft] = keep[1];
      if (focus) { const f = [...box.querySelectorAll('[data-f]')].find((e) => e.dataset.f === focus); if (f) f.focus({ preventScroll: true }); }
    }
    /** 고른 학생 표. 두 학생이 만나는 칸을 누르면 ✕가 찍힌다. */
    function matrix() {
      const at = draftOf(), now = [...pairs.values()].filter(([a, b]) => !isNew() && at[a] === at[b]).length;
      const cell = (a, b) => {
        const k = pairKey(a, b);
        if (a === b) return h('td', { class: 'self' });
        if (tied(a, b)) {
          const why = '같은 반에 둘 학생으로 정해져 있어요';
          return h('td', { class: 'lock', title: why }, h('button', { 'data-f': `${a}|${b}`, 'aria-label': `${label(a)}, ${label(b)} ${why}`, onclick: () => { msg.textContent = `${label(a)}, ${label(b)}: ${why}.`; } }, '＝'));
        }
        const flip = () => { if (pairs.has(k)) pairs.delete(k); else pairs.set(k, [a, b]); paint(); };
        return h('td', { class: pairs.has(k) ? 'x' : '' }, h('button', { 'data-f': `${a}|${b}`, title: `${label(a)} ↔ ${label(b)}`, 'aria-label': `${label(a)}, ${label(b)} 분리`, 'aria-pressed': String(pairs.has(k)), onclick: flip }, pairs.has(k) ? '✕' : ''));
      };
      return [h('div', { class: 'pk-head' }, '분리할 두 학생의 칸을 눌러 주세요'),
        h('div', { class: 'mx' }, cur.length < 2
          ? h('div', { class: 'muted pk-none' }, '학생을 두 명 이상 골라 주세요', cur.length ? h('div', { class: 'mx-one' }, label(cur[0]), x('고른 학생에서 빼기', () => { dropOut(cur[0]); paint(); })) : null)
          : h('table', {}, h('thead', {}, h('tr', {}, h('th', {}), cur.map((id) => h('th', { class: 'n', title: label(id) }, h('span', {}, student(id).name))), h('th', {}))),
            h('tbody', {}, cur.map((a) => h('tr', {}, h('th', { class: 'who' }, label(a)), cur.map((b) => cell(a, b)), h('td', { class: 'out' }, x('고른 학생에서 빼기', () => { dropOut(a); paint(); }))))))),
        h('div', { class: 'pk-sum' }, pairs.size ? `분리할 학생 ${pairs.size}쌍${now ? `, 가배정에서 같은 반 ${now}쌍` : ''}` : '아직 분리할 학생이 없어요'),
        h('div', { class: 'pk-pairs' }, [...pairs].map(([k, [a, b]]) => h('span', { class: 'ap-chip on still' }, `${label(a)} ↔ ${label(b)}`, x('쌍 삭제', () => { pairs.delete(k); paint(); }))))];
    }
    /** 고른 학생이 그대로 조건이 된다. 반마다 몇 명이 되는지 바로 보여 준다. */
    function chosen() {
      const max = ClassMaker.evenMax(planned(), cur), count = ClassMaker.classList(planned()).length;
      const chips = (ids) => h('div', { class: 'pk-cur' }, ids.length ? ids.map((id) => h('span', { class: 'ap-chip on still' }, label(id), x('고른 학생에서 빼기', () => { dropOut(id); paint(); }))) : h('span', { class: 'muted' }, '왼쪽에서 학생을 눌러 골라 주세요'));
      const each = ({ low, high }) => `${low === high ? low : `${low}~${high}`}명씩`;
      const range = (ids) => { const share = ClassMaker.evenShare(planned(), ids); return each({ low: Math.min(...share.map((x) => x.low)), high: Math.max(...share.map((x) => x.high)) }); };
      return [h('div', { class: 'pk-head' }, `고른 학생 ${cur.length}명`), h('div', { class: 'pk-new pk-all' }, chips(cur)),
        h('div', { class: 'pk-sum' }, cur.length ? key === 'even' ? `${count}개 반에 ${range(cur)} 흩어져요` : `${count}개 반에 한 반 최대 ${max}명씩 배정해요` : '')];
    }
    /** 고르기 → 묶음 만들기 → 만든 묶음 차례로 위에서 아래로 둔다. */
    function bundle() {
      const make = () => { groups.push({ ids: cur }); cur = []; paint(); };
      return [h('div', { class: 'pk-head' }, `새 ${unit}`),
        h('div', { class: 'pk-new' },
          h('div', { class: 'pk-cur' }, cur.length ? cur.map((id) => h('span', { class: 'ap-chip on still' }, label(id), x('고른 학생에서 빼기', () => { dropOut(id); paint(); }))) : h('span', { class: 'muted' }, '왼쪽에서 학생을 눌러 골라 주세요')),
          h('button', { class: 'btn btn-primary', disabled: cur.length < 2, 'data-f': 'make', onclick: make }, `${unit} 만들기`)),
        h('div', { class: 'pk-head' }, `만든 ${unit}`),
        h('div', { class: 'pk-made' }, groups.length ? groups.map((g, i) => h('div', { class: 'pk-g' }, h('b', {}, String(i + 1)),
          h('div', { class: 'grow' }, g.ids.map((id) => h('span', { class: 'ap-chip on still' }, label(id), x('빼기', () => { g.ids = g.ids.filter((v) => v !== id); if (g.ids.length < 2) groups.splice(i, 1); paint(); })))),
          x(`${unit} 삭제`, () => { groups.splice(i, 1); paint(); }))) : h('div', { class: 'muted' }, `아직 만든 ${unit}${unit === '무리' ? '가' : '이'} 없어요`))];
    }

    const shut = () => { box.close(); box.remove(); };
    const close = () => { if (!changed() || window.confirm('저장하지 않고 닫을까요?')) shut(); };
    const save = () => {
      if (!pairMode && !oneList && cur.length) { msg.textContent = `고른 학생을 [${unit} 만들기]로 묶거나 빼 주세요.`; return; }
      S.rules = [...S.rules.filter((r) => !rulesOf(key).includes(r)), ...result()];
      stopWork(); shut();
      if (onSaved) onSaved(); else render();
    };
    const guide = GUIDE[key] ? h('aside', { class: 'pk-guide' }, h('div', { class: 'pk-head' }, '이렇게 쓰여요'), h('div', { innerHTML: guideSvg(key) }), h('ol', {}, GUIDE[key].steps.map((t) => h('li', {}, t)))) : null;
    const box = h('dialog', {
      class: `picker lv-${levelOf(key)}`, oncancel: (e) => e.preventDefault(),
      // cancel을 막는 것만으로는 Esc를 두 번 누르면 묻지 않고 닫힌다
      onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } },
    },
      h('h3', {}, `${name}${key === 'crowd' ? '를' : '을'} 골라 주세요`), levelMark(levelOf(key)),
      h('div', { class: 'pk-wrap' }, h('div', { class: 'pk-pick' }, h('div', { class: 'pk-top' }, h('div', { class: 'pk-head' }, '학생 고르기'), find), tabs, list), side, guide),
      h('div', { class: 'row end' }, msg, btn('ghost', null, '취소', close), btn('primary', null, '저장', save)));
    document.body.append(box); paint(); box.showModal(); find.focus();
  }

  // 창 오른쪽의 움직이는 예시(이동반편성과 같은 그림). 고정된 글자만 넣는다
  const GUIDE = {
    apart: { steps: ['학생을 두 명 이상 골라요', '표에서 분리할 두 학생이 만나는 칸을 눌러 ✕를 찍어요', '✕가 없는 학생은 어느 반이든 괜찮아요'] },
    crowd: { chips: ['가은', '나래'], who: '몰려다니는 무리', link: '무리', anim: 'split', label: '무리 학생은 여러 반에 나뉜다', steps: ['흩어 놓을 학생을 모두 골라요', '[무리 만들기]를 눌러요'] },
    special: { chips: ['가은', '나래'], who: '특수교육대상학생', link: '', anim: 'split', label: '특수교육대상학생은 각 반에 고르게 배정된다', steps: ['특수교육대상학생을 모두 골라요', '[저장]을 누르면 각 반에 고르게 배정해요'] },
    even: { chips: ['가은', '나래'], who: '고르게 배정할 학생', link: '', anim: 'split', label: '고른 학생은 각 반에 고르게 흩어진다', steps: ['고르게 배정할 학생을 모두 눌러요', '[저장]을 누르면 각 반에 고르게 흩어 놓아요'] },
    with: { chips: ['가은', '나래'], who: '배려가 필요한 학생', link: '묶음', anim: 'join', label: '묶은 학생은 같은 반이 된다', steps: ['같은 반에 둘 학생을 골라요', '[묶음 만들기]를 눌러요'] },
  };
  function guideSvg(key) {
    if (key === 'apart') {
      const N = ['가은', '나래', '다솜'], X = 96, Y = 38, C = 26;
      const mark = (r, c, cls) => `<text x="${X + c * C + 13}" y="${Y + r * C + 18}" text-anchor="middle" class="ap-x ${cls}">✕</text>`;
      const who = (n, r, cls) => `<g class="ap-mv ${cls}"><rect x="44" y="${Y + r * C + 3}" width="44" height="20" rx="10" class="ap-body"/><text x="66" y="${Y + r * C + 17}" text-anchor="middle" class="ap-ct">${n}</text></g>`;
      const room = (x, t) => `<text x="${x + 50}" y="142" text-anchor="middle" class="gd-cl">${t}</text><rect x="${x}" y="148" width="100" height="76" rx="8" class="gd-col"/>`;
      return `<svg class="gd gd-apart" viewBox="0 0 260 248" role="img" aria-label="표에서 두 학생 칸에 ✕를 찍으면 두 학생은 서로 다른 반이 된다"><g class="gd-scene">
        ${N.map((n, c) => `<text text-anchor="middle" class="gd-cl"><tspan x="${X + c * C + 13}" y="20">${n[0]}</tspan><tspan x="${X + c * C + 13}" y="31">${n[1]}</tspan></text>`).join('')}
        ${N.map((n, r) => `<text x="88" y="${Y + r * C + 17}" text-anchor="end" class="gd-cl">${n}</text>`).join('')}
        ${N.map((_, r) => N.map((__, c) => `<rect x="${X + c * C}" y="${Y + r * C}" width="${C}" height="${C}" class="${r === c ? 'ap-diag' : 'ap-cell'}"/>`).join('')).join('')}
        <rect x="${X + 2 * C}" y="${Y}" width="${C}" height="${C}" rx="3" class="ap-tap"/>${mark(0, 2, 'ap-x1')}${mark(2, 0, 'ap-x2')}
        ${room(24, '1반')}${room(136, '2반')}${who(N[0], 0, 'ap-m1 ap-hot')}${who(N[1], 1, 'ap-m2')}${who(N[2], 2, 'ap-m3 ap-hot')}
        <text x="130" y="242" text-anchor="middle" class="gd-ok ap-res">✓ ✕한 가은·다솜은 다른 반</text></g></svg>`;
    }
    const o = GUIDE[key];
    const who = (cls, x, t) => `<g class="${cls}"><rect x="${x}" y="40" width="64" height="22" rx="11" class="gd-chip"/><text x="${x + 32}" y="55" text-anchor="middle" class="gd-ct">${t}</text></g>`;
    return `<svg class="gd gd-${o.anim}" viewBox="0 0 260 214" role="img" aria-label="${o.label}"><g class="gd-scene">
      <text x="130" y="18" text-anchor="middle" class="gd-who">${o.who}</text>
      ${[0, 1, 2].map((i) => `<rect x="${14 + i * 80}" y="120" width="72" height="84" rx="8" class="gd-col"/><text x="${50 + i * 80}" y="113" text-anchor="middle" class="gd-cl">${i + 1}반</text>`).join('')}
      <rect x="32" y="32" width="196" height="38" rx="19" class="gd-link"/><text x="130" y="88" text-anchor="middle" class="gd-lt">${o.link}</text>
      ${who('gd-c1', 40, o.chips[0])}${who('gd-c2', 156, o.chips[1])}
      <g class="gd-res"><text x="50" y="140" text-anchor="middle" class="gd-ok">${o.anim === 'join' ? '✓ 같은 반' : '✓'}</text>${o.anim === 'split' ? '<text x="130" y="140" text-anchor="middle" class="gd-ok">✓</text>' : ''}</g></g></svg>`;
  }

  const byPrev = (a, b) => { if (isNew()) return student(a).school.localeCompare(student(b).school, 'ko') || student(a).name.localeCompare(student(b).name, 'ko'); const [x, y] = [prevOf(student(a)) || '9', prevOf(student(b)) || '9']; return x.localeCompare(y) || student(a).name.localeCompare(student(b).name, 'ko'); };
  /** 서로 모두 분리하는 학생끼리 한 줄로 모은다. 네 명이면 여섯 쌍 대신 네 이름만 나온다. */
  function apartGroups() {
    const near = new Map(), key = (a, b) => [a, b].sort().join('|');
    const left = new Map(rulesOf('apart').map((r) => [key(...r.ids), [...r.ids].sort(byPrev)]));
    for (const [a, b] of left.values()) for (const [x, y] of [[a, b], [b, a]]) near.set(x, (near.get(x) || new Set()).add(y));
    const groups = [];
    for (const pair of [...left.values()].sort((p, q) => byPrev(p[0], q[0]) || byPrev(p[1], q[1]))) {
      if (!left.has(key(...pair))) continue;
      const ids = [...pair];
      for (const id of [...near.keys()].sort(byPrev)) if (!ids.includes(id) && ids.every((x) => near.get(x).has(id))) ids.push(id);
      ids.forEach((x, i) => ids.slice(i + 1).forEach((y) => left.delete(key(x, y))));
      groups.push(ids.sort(byPrev));
    }
    return groups;
  }

  const runText = () => (isNew() ? '조건대로 학생 배정하기' : '조건대로 학생 옮기기');
  function viewSummary() {
    const who = (id) => { const s = student(id); return h('span', { class: `who${isNew() && fromOf(s) !== s.school ? ' long' : ''}` }, h('i', {}, isNew() ? fromOf(s) : prevOf(s) || nextOf(s)), s.name); };
    const names = (ids, title) => h('div', { class: 'sum-g' }, title ? h('div', { class: 'sum-t' }, title) : null, h('div', { class: 'whos' }, [...ids].sort(byPrev).map((id) => who(id))));
    const item = (name, count, body, edit) => h('div', { class: 'sum-item' }, h('div', { class: 'nm' }, name, count ? h('span', {}, `${count}명`) : null),
      h('div', { class: 'mid' }, body.length ? body : h('span', { class: 'none' }, '없음')), edit || h('span', { class: 'sum-edit' }));
    const row = (key) => {

      const groups = key === 'apart' ? apartGroups() : rulesOf(key).map((r) => r.ids);
      const title = (ids, i) => (key === 'apart' ? (ids.length > 2 ? `${ids.length}명 서로 모두 분리` : '2명 분리')
        : key === 'special' || key === 'even' || (groups.length < 2 && key === 'crowd') ? '' : `${key === 'crowd' ? '무리' : '묶음'} ${i + 1} · ${ids.length}명`);
      return item(ASK[key].name, new Set(groups.flat()).size, groups.map((ids, i) => names(ids, title(ids, i))), h('button', { class: 'sum-edit', onclick: () => openPicker(key) }, '수정'));
    };
    const twins = isNew() ? ClassMaker.sameNames(S.students).map((ids) => ({ ids })) : sameInClass();
    const start = btn('primary', 'play_arrow', runText(), run, { class: 'btn btn-primary wiz-btn grow' });
    return [h('div', { class: 'wiz wide' },
      h('div', { class: 'wiz-q' }, '반편성 조건'),
      errorBox(S.fail || []),
      isNew() ? h('div', { class: 'sum-count' }, h('b', {}, '반 수'), countField(S.count, (n) => { if (n) setCount(n); start.disabled = !n; })) : h('div', { class: 'mode-list', role: 'radiogroup', 'aria-label': '배정 방식' }, Object.entries(MODE).map(([v, m]) => option(S.mode === v, m.icon, m.name, () => { setMode(v); render(); }, m.desc))),
      ['must', 'soft'].map((lv) => h('section', { class: `sum-list lv-${lv}` }, levelMark(lv, true), steps().filter((key) => levelOf(key) === lv).map(row),
        lv === 'must' && twins.length ? item('동명이인', twins.reduce((n, t) => n + t.ids.length, 0), [h('div', { class: 'sum-t' }, isNew() ? '이름이 같은 학생이 있어요. 서로 다른 반으로 나눌게요' : '동명이인이 같은 반에 있어요. 서로 다른 반으로 나눌게요'), twins.map((t) => names(t.ids))]) : null)),
      h('div', { class: 'wiz-foot dock' }, start))];
  }

  /** 진행 화면에 띄울 말. 정한 조건에 해당하는 것만 나온다. */
  function workLines() {
    const twin = isNew() ? ClassMaker.sameNames(S.students).map((ids) => ({ ids }))[0] : sameInClass()[0], name = twin && student(twin.ids[0]).name;
    const lines = [
      rulesOf('apart').length && '떨어져야 할 학생들 거리 두는 중',
      rulesOf('special').length && '특수교육대상학생을 각 반에 고르게 배정하는 중',
      rulesOf('with').length && '함께할 학생들 손 꼭 잡아 주는 중',
      twin && `${withAnd(name)} ${name}, 헷갈리지 않게 나누는 중`,
      rulesOf('even').length && '고르게 배정할 학생을 반마다 나누는 중',
      rulesOf('crowd').length && '몰려다니던 무리 흩어놓는 중',
      ...(isNew() ? ['같은 초등학교끼리 뭉치지 않게 섞는 중', '남녀 수 맞춰 보는 중'] : [S.mode === 'fresh' ? '반별 성적 차이를 바짝 줄이는 중' : '성적이 비슷한 학생끼리 맞바꿔보는 중', '반별 편차 확인 중']),
    ].filter(Boolean);
    if (S.mode === 'fresh') lines.unshift('학생들을 고르게 나눠 보는 중');
    if (lines.length < 4) lines.unshift(`${isNew() ? '신입생' : '가배정'} 명단 펼쳐 보는 중`);
    if (lines.length < 5) lines.push('번호 다시 매기는 중');
    return lines;
  }
  const workLine = () => S.work.lines[Math.floor((Date.now() - S.work.start) / S.work.ms * S.work.lines.length)] || '조금만 더 맞춰 보는 중';
  function viewWork() {
    const box = [0, 1, 2, 3].map((i) => `<rect x="${8 + i * 92}" y="46" width="76" height="92" rx="10" class="wk-box"/>`).join('');
    const kid = (x, y, cls) => `<g class="wk-kid ${cls}"><circle cx="${x}" cy="${y}" r="6"/><path d="M${x - 10} ${y + 20}a10 11 0 0 1 20 0z"/></g>`;
    const kids = [0, 1, 2, 3].flatMap((i) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([c, q]) => {
      const move = { '0-1-0': 'wk-a', '1-0-1': 'wk-b', '2-1-0': 'wk-c', '3-0-1': 'wk-d' }[`${i}-${c}-${q}`];
      return [move || '', kid(30 + i * 92 + c * 32, 64 + q * 42, move || (i % 2 ? 'wk-2' : 'wk-1'))];
    })).sort((a, b) => a[0].localeCompare(b[0])).map((k) => k[1]).join(''); // 움직이는 학생이 위에 그려지게
    const bar = h('i', {});
    bar.style.animationDuration = `${S.work.ms}ms`; bar.style.animationDelay = `${S.work.start - Date.now()}ms`;
    return [h('div', { class: 'wiz work' },
      h('div', { innerHTML: `<svg viewBox="0 0 368 150" aria-hidden="true">${box}${kids}</svg>` }),
      h('div', { id: 'work-line', class: 'wk-line', role: 'status' }, workLine()), h('div', { class: 'wk-bar' }, bar))];
  }
  /** 지금 조건과 배정 방식을 순서와 상관없이 비교할 수 있는 글자로 만든다. */
  const basisOf = () => JSON.stringify([S.mode, S.rules.map((r) => [r.type, r.level || '', [...r.ids].sort()].join()).sort(), ...(isNew() ? [S.count] : [])]);
  /** 수정안을 만든 뒤 조건을 고쳤는데 아직 다시 옮기지 않았는지. 예전에 저장한 작업은 알 수 없어 묻지 않는다. */
  const stale = () => !!(S.result && S.result.basis && S.result.basis !== basisOf());
  const staleBox = () => (stale() ? h('div', { class: 'stale', role: 'alert' }, ico('error'), h('span', { class: 'grow' }, `조건을 고쳤어요. 아래는 고치기 전 배정이니 학생을 다시 ${isNew() ? '배정해' : '옮겨'} 주세요.`), btn('primary', 'play_arrow', runText(), run)) : null);
  function run() {
    if (!mayDrop()) return;
    stopWork();
    S.tab = 'rules'; S.pick = [];
    const basis = basisOf(), students = planned();
    // 한 문구를 읽을 시간은 주되 전체는 5초 남짓으로 한다
    const lines = workLines();
    S.work = { lines, start: Date.now(), ms: Math.max(5000, lines.length * 900) };
    S.busy = true; render(); $('content').scrollTop = 0;
    tick = setInterval(() => {
      const el = $('work-line'), text = workLine();
      if (el && el.textContent !== text) el.replaceWith(h('div', { id: 'work-line', class: 'wk-line', role: 'status' }, text));
    }, 100);
    const code = $('engine').textContent + '\nonmessage=(e)=>postMessage(ClassMaker.adjust(...e.data));';
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const w = worker = new Worker(url);
    const done = () => { w.terminate(); URL.revokeObjectURL(url); if (worker === w) worker = null; };
    const finish = () => { clearInterval(tick); S.busy = false; };
    w.onmessage = ({ data }) => {
      if (worker !== w) return;
      done();
      if (data.ok) {
        hold = setTimeout(() => { finish(); S.students = students; S.result = { assignment: data.assignment, history: [], mode: S.mode, basis }; show.marks.clear(); show.off.clear(); factOpen = undefined; go('result'); }, Math.max(0, S.work.start + S.work.ms - Date.now()));
        return;
      }
      finish(); // 지킬 수 없는 조건은 기다리지 않고 바로 알린다
      // 두 명씩 모두 적으면 수십 줄이 되므로 학생만 한 번씩 적는다
      S.fail = data.crowd ? [`서로 모두 분리할 학생이 ${data.crowd.count}명인데 나눌 수 있는 반은 ${data.crowd.classes}개예요. 분리할 학생을 줄여 주세요: ${data.crowd.ids.map(label).join(', ')}`] : [...data.errors, ...(data.conflictRules || []).map((i) => (i < 0 ? '동명이인은 서로 다른 반(반드시)' : `${RULE_TITLE[S.rules[i].type]}(${ruleLevel(S.rules[i])}) — ${ruleText(S.rules[i])}`))];
      render(); $('content').scrollTop = 0; // 까닭은 맨 위에 나온다
    };
    w.onerror = (e) => {
      if (worker !== w) return;
      console.error('반편성 계산 실패', e.message, e);
      done(); finish(); S.fail = [`계산이 멈췄어요: ${e.message || '알 수 없는 오류'}`]; render();
    };
    w.postMessage([students, S.rules, { fresh: S.mode === 'fresh' }]);
  }

  // ── 3 수정안, 4 조율하기 ──
  function brokenLine(b) {
    const names = b.ids.map(label).join(', ');
    if (b.ruleIndex < 0) return `동명이인(반드시): ${names} — ${b.classNo}반에 함께 있음`;
    const r = S.rules[b.ruleIndex], title = `${RULE_TITLE[r.type]}(${ruleLevel(r)})`;

    if (b.counts) return `${title}: 반별 ${Math.min(...b.counts)}~${Math.max(...b.counts)}명`;
    return `${title}: ${names}` + (b.classNo ? ` — ${b.classNo}반에 함께 있음` : '');
  }
  /** 못 지킨 조건과, 손으로 바꿔 가배정과 달라진 반별 남녀 수를 한 줄씩 적는다. */
  function problems(report) {
    const lines = report.broken.map(brokenLine);
    evaluate(draftOf()).classes.forEach((c, i) => {
      const x = report.classes[i];
      if (c.male !== x.male) lines.push(`${c.classNo}반 남녀 수: ${isNew() ? '배정안' : '가배정'} 남 ${c.male}, 여 ${c.female} → 남 ${x.male}, 여 ${x.female}`);
    });
    return lines;
  }
  /** 옮긴 까닭. 조건에 걸린 학생은 그 조건을, 나머지는 누구와 자리를 바꿨는지 적는다. */
  function reason(x) {
    if (x.broken.length) return x.broken.map((b) => {
      const others = b.ids.filter((id) => id !== x.id).map((id) => student(id).name).join(', ');
      if (b.ruleIndex < 0) return '동명이인과 분리';
      const r = S.rules[b.ruleIndex];
      return r.type === 'separate' ? `${withAnd(others)} 분리` : r.type === 'together' ? `${withAnd(others)} 같은 반` : r.type === 'special' ? '특수교육대상학생을 고르게 배정' : r.type === 'even' ? '반별 인원을 고르게 배정' : '무리를 나눔';
    }).filter((t, i, all) => all.indexOf(t) === i).join(', ');
    return x.partner ? `${withAnd(label(x.partner))} 자리 바꿈` : '반 인원 맞춤';
  }
  function swapped(assignment, a, b) { return { ...assignment, [a]: assignment[b], [b]: assignment[a] }; }
  function applySwap(a, b) {
    stopWork();
    const { [a]: _a, [b]: _b, ...rest } = S.result.assignment, next = swapped(S.result.assignment, a, b);
    S.result.history.push(S.result.assignment);
    S.result.assignment = { ...rest, [a]: next[a], [b]: next[b] }; // 누른 순서대로 끝에 두어 맞바꾼 기록도 그 순서로 보인다
    S.pick = []; render();
  }
  function undo() { stopWork(); S.result.assignment = S.result.history.pop(); S.pick = []; render(); }
  function pickStudent(id) {
    const at = S.result.assignment, [a, b] = S.pick;
    if (id === a && !b) S.pick = [];
    else if (a && !b && at[a] !== at[id]) S.pick = [a, id];
    else S.pick = [id];
    paintPick();
  }
  /** 맞바꾸기 상자를 방금 고른 학생 가까이, 고른 두 학생을 가리지 않는 자리에 띄운다. 자리가 없으면 아래쪽에 그대로 둔다. */
  function placeSwap() {
    const bar = $('swap');
    if (!bar || S.pick.length < 2) return;
    const [a, b] = S.pick.map((id) => document.querySelector(`[data-id="${CSS.escape(id)}"]`).getBoundingClientRect());
    bar.classList.add('near');
    const view = $('content'), v = view.getBoundingClientRect(), lens = view.querySelector('.lens').getBoundingClientRect(), w = bar.offsetWidth, tall = bar.offsetHeight, gap = 10;
    const left = v.left, right = v.left + view.clientWidth - w, low = v.top + view.clientHeight - tall - 4;
    const inside = (n, from, to) => Math.max(from, Math.min(to, n));
    const xs = [(b.left + b.right - w) / 2, ...[a, b].flatMap((c) => [c.right + gap, c.left - w - gap])].map((x) => inside(x, left, right));
    const ys = (top) => [(b.top + b.bottom - tall) / 2, ...[a, b].flatMap((c) => [c.bottom + gap, c.top - tall - gap]), top, low].map((y) => inside(y, top, low));
    const hits = (x, y, c) => x < c.right + 4 && x + w > c.left - 4 && y < c.bottom + 4 && y + tall > c.top - 4;
    const far = (x, y) => Math.hypot(Math.max(x - b.right, b.left - x - w, 0), Math.max(y - b.bottom, b.top - y - tall, 0)) * 1000 + Math.hypot(x + w / 2 - (b.left + b.right) / 2, y + tall / 2 - (b.top + b.bottom) / 2);
    const spotsFrom = (top) => (top > low ? [] : xs.flatMap((x) => ys(top).map((y) => [x, y])).filter(([x, y]) => !hits(x, y, a) && !hits(x, y, b)).sort((p, q) => far(...p) - far(...q)));
    let spots = spotsFrom(Math.max(v.top, lens.bottom, view.querySelector('.grid thead th').getBoundingClientRect().bottom));
    if (!spots.length) spots = spotsFrom(v.top); // 명단 위에 자리가 없으면 [학생 표시] 줄까지 쓴다
    if (!spots.length) { bar.classList.remove('near'); bar.style.left = bar.style.top = ''; return; }
    bar.style.left = `${spots[0][0] - v.left + view.scrollLeft}px`;
    bar.style.top = `${spots[0][1] - v.top + view.scrollTop}px`;
  }
  window.addEventListener('resize', placeSwap);
  function paintPick() {
    document.querySelectorAll('[data-id]').forEach((el) => el.classList.toggle('pick', S.pick.includes(el.dataset.id)));
    const bar = $('swap'), [a, b] = S.pick, { assignment } = S.result;
    // 한 명만 골랐을 때 맞바꾸기 좋은 학생을 명단에 강조한다
    const good = a && !b ? ClassMaker[isNew() ? 'suggestSchool' : 'suggest'](S.students, S.rules, assignment, a) : { list: [] }, diffs = new Map(good.list.map((x) => [x.id, x.diff]));
    document.querySelectorAll('[data-id]').forEach((el) => {
      const d = diffs.get(el.dataset.id);
      el.classList.toggle('good-swap', d !== undefined);
      if (d === undefined) delete el.dataset.diff; else el.dataset.diff = student(a).score === null ? '' : `${d >= 0.5 ? '+' : ''}${Math.round(d) || 0}`;
    });
    bar.hidden = !a;
    bar.classList.remove('near'); bar.style.left = bar.style.top = '';
    if (!a) return;
    const cancel = btn('ghost', null, '취소', () => { S.pick = []; paintPick(); });
    const name = (id) => `${assignment[id]}반 ${student(id).name}`;
    if (!b) {
      bar.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'say grow' }, `${withAnd(name(a))} 맞바꿀 다른 반 학생을 고르세요.`,
        isNew() ? h('span', { class: 'tip' }, good.list.length ? [h('i', {}), `추천 ${good.list.length}명: 성별이 같고, 맞바꿔도 출신초가 몰리지 않고 조건을 어기지 않는 학생`] : '성별이 같으면서 출신초가 몰리지 않고 조건을 어기지 않는 학생이 없어요')
        : good.list.length ? h('span', { class: 'tip' }, h('i', {}), `추천 ${good.list.length}명: 성별이 같고 ${student(a).score === null ? '기준성적이 없으며' : `기준성적 차이가 ${fmt(good.limit, 1)}점 이내이며`} 조건을 어기지 않는 학생`)
          : h('span', { class: 'tip' }, '성별과 기준성적이 비슷하면서 조건을 어기지 않는 학생이 없어요')), cancel));
      return;
    }
    const now = evaluate(assignment), next = evaluate(swapped(assignment, a, b));
    const before = problems(now), after = problems(next);
    const added = after.filter((x) => !before.includes(x)), solved = before.filter((x) => !after.includes(x));
    const change = (x, y) => (x === y ? x : `${x} → ${y}`);
    const of = (r, no) => r.classes.find((c) => c.classNo === no);
    // 신입생은 성적 대신 두 학생의 출신초가 두 반에 몇 명씩 되는지 보여 준다
    const names = isNew() ? [...new Set([a, b].map((id) => student(id).school))] : [], next2 = swapped(assignment, a, b);
    const here = (at, school, no) => { const own = S.students.filter((s) => s.school === school && at[s.id] === no), m = own.filter((s) => s.gender === 'M').length; return `${own.length} (${m}·${own.length - m})`; };
    bar.replaceChildren(...[
      h('div', { class: 'row' }, h('h3', { class: 'grow' }, `${name(a)} ↔ ${name(b)}`), btn('primary', 'swap_horiz', '맞바꾸기', () => applySwap(a, b)), cancel),
      h('table', {}, h('thead', {}, h('tr', {}, ['반', '남', '여', ...(isNew() ? names : ['평균', '편차', '표준편차'])].map((t) => h('th', {}, t)))),
        h('tbody', {}, [assignment[a], assignment[b]].map((no) => {
          const x = of(now, no), y = of(next, no), q = statRow(y);
          return h('tr', {}, [`${no}반`, change(String(x.male), String(y.male)), change(String(x.female), String(y.female)), ...(isNew() ? names.map((t) => change(here(assignment, t, no), here(next2, t, no))) : statRow(x).map((v, i) => change(v, q[i])))].map((v) => h('td', {}, v)));
        }))),
      errorBox(added.map((x) => `새로 못 지킴 — ${x}`)),
      solved.length ? h('div', { class: 'good' }, solved.map((x) => `이제 지킴 — ${x}`).join('\n')) : null,
    ].filter(Boolean));
    placeSwap();
  }

  let factOpen; // 펼친 요약. 정하지 않았으면(undefined) 못 지킨 조건이 있을 때만 조건을 펼친다
  /** 수정안을 한 줄로 요약한 버튼들. 누른 것 하나만 아래에 펼친다. facts: { key, icon, title, value, body, bad } */
  function factBar(facts) {
    const box = h('div', { class: 'fact-box' });
    const paint = () => {
      const open = facts.find((f) => (factOpen === undefined ? f.bad : f.key === factOpen));
      box.replaceChildren(...[h('div', { class: 'facts' }, facts.map((f) => h('button', { class: `fact${f === open ? ' on' : ''}${f.bad ? ' bad' : ''}`, 'aria-expanded': String(f === open), onclick: () => { factOpen = f === open ? null : f.key; paint(); } },
        ico(f.icon), f.title, f.value))), open ? h('div', { class: 'card', style: open.width ? `width:${open.width}` : '' }, open.body) : null].filter(Boolean));
    };
    paint();
    return box;
  }
  const change = (a, b) => [h('span', { class: 'was' }, a), ico('arrow_forward', 'to'), h('b', {}, b)];
  const condKinds = () => [...steps().flatMap((key) => ([[ASK[key].name, levelOf(key), key === 'apart' ? apartGroups() : rulesOf(key).map((x) => x.ids), rulesOf(key).map((x) => S.rules.indexOf(x)), { with: '묶음', crowd: '무리' }[key]]])),
    ['동명이인', 'must', ClassMaker.sameNames(S.students), [-1]]].filter((x) => x[2].length);
  /** 조건마다 학생들이 어느 반에 있는지 반을 칸으로 놓고 보여 준다. 조건이 없으면 null. */
  function condFact(report, assignment) {
    const nos = report.classes.map((c) => c.classNo), kinds = condKinds();
    if (!kinds.length) return null;
    const line = (ids, indexes, tag) => {
      const bad = report.broken.filter((b) => indexes.includes(b.ruleIndex) && b.ids.every((id) => ids.includes(id)));
      const hit = new Set(bad.filter((b) => !b.counts).flatMap((b) => b.ids));
      return [h('td', { class: 'st' + (bad.length ? ' bad' : ''), title: bad.length ? '못 지킴' : '지킴' }, ico(bad.length ? 'error' : 'check_circle'), tag),
        nos.map((no) => h('td', {}, ids.filter((id) => assignment[id] === no).sort(byPrev).map((id) => h('span', { class: 'pin' + (hit.has(id) ? ' hit' : ''), title: label(id) }, student(id).name))))];
    };
    const n = report.broken.length;
    return { key: 'cond', bad: n > 0, icon: n ? 'error' : 'check_circle', title: '조건', value: h('b', {}, n ? `${n}건 못 지킴` : '모두 지킴'), body: [errorBox(report.broken.map(brokenLine)), h('div', { class: 'tbl-wrap full' }, h('table', { class: 'where', style: `width:${290 + nos.length * 96}px` }, h('colgroup', {}, h('col', { class: 'c1' }), h('col', { class: 'c2' })),
      h('thead', {}, h('tr', {}, h('th', { class: 'l', colSpan: 2 }, '조건'), nos.map((no) => h('th', {}, `${no}반`)))),
      kinds.map(([name, lv, groups, indexes, unit]) => h('tbody', { class: `lv-${lv}` }, groups.map((ids, i) => h('tr', {},
        i ? null : h('td', { class: 'l nm', rowSpan: groups.length }, name, h('span', {}, lv === 'must' ? '반드시' : '가능하면')), line(ids, indexes, unit && groups.length > 1 ? `${unit} ${i + 1}` : null)))))))] };
  }
  /** 반 평균이 전체 평균에서 떨어진 정도가 어떻게 바뀌었는지: 회색 점(가배정)에서 파란 점(수정안)으로. */
  function shiftFact(first, now, table) {
    const most = Math.max(...[...first.classes, ...now.classes].map((c) => Math.abs(c.diff || 0))) || 1;
    const x = (v) => 50 + v / most * 46;
    return { key: 'shift', icon: 'bar_chart', title: '반 평균 차이', value: change(fmt(first.gap, 2), `${fmt(now.gap, 2)}점`), body: h('div', { class: 'score-two' }, h('div', { class: 'shift' },
      h('div', { class: 'sh head' }, h('span', {}), h('span', { class: 'v old' }, '가배정'), h('span', { class: 'mid' }, `전체 평균 ${fmt(now.mean, 2)}`), h('span', { class: 'v new' }, '수정안')),
      now.classes.map((c, i) => {
        const a = first.classes[i].diff, b = c.diff;
        return h('div', { class: 'sh', title: `${c.classNo}반 평균 ${fmt(first.classes[i].mean, 2)} → ${fmt(c.mean, 2)}` }, h('span', { class: 'no' }, `${c.classNo}반`), h('span', { class: 'v' }, signed(a)),
          h('span', { class: 'track', 'aria-hidden': 'true' }, a === null || b === null ? null : [h('i', { class: 'ln', style: `left:${Math.min(x(a), x(b))}%;width:${Math.abs(x(a) - x(b))}%` }), h('i', { class: 'dot old', style: `left:${x(a)}%` }), h('i', { class: 'dot new', style: `left:${x(b)}%` })]),
          h('span', { class: 'v now' }, signed(b)));
      })), table) };
  }
  /** 새 반(세로)마다 이전 반(가로)이 같은 학생이 몇 명인지 */
  const mateGrid = (m) => h('table', { class: 'mates' },
    h('thead', {}, h('tr', {}, h('th', {}), m.prevs.map((p) => h('th', {}, String(p))))),
    h('tbody', {}, m.rows.map((x) => h('tr', {}, h('th', {}, `${x.classNo}반`), x.counts.map((n, i) => h('td', { class: n > m.fair ? 'many' : '', title: `${x.classNo}반에 이전 ${m.prevs[i]}반 학생 ${n}명` }, String(n)))))));
  const mateKey = (...list) => h('p', { class: 'cap low' }, '가로: 이전 반, 세로: 새 반', list.some((m) => m.max > m.fair) ? [h('i', { class: 'key' }), '몰린 곳'] : null);
  const MATES = '한 반에 모인 이전 같은 반 학생';
  function mateFact(was, mix) {
    const side = (title, m) => h('div', {}, h('div', { class: 'cap' }, title), mateGrid(m));
    return { key: 'mates', icon: 'groups', title: MATES, value: change(`최대 ${was.max}`, `${mix.max}명`), body: [
      h('div', { class: 'mate-two' }, side('가배정', was), ico('arrow_forward'), side('수정안', mix)), mateKey(was, mix)] };
  }
  /** 왼쪽 칸이 화면보다 길면 끝까지 보일 만큼만 밀려 올라간 뒤 붙는다 */
  function stick(...kids) {
    const box = h('div', { class: 'stick' }, kids), fit = () => { const view = $('content'); if (view) box.style.top = `${Math.min(0, view.clientHeight - box.offsetHeight)}px`; };
    const watch = new ResizeObserver(fit);
    watch.observe(box); watch.observe($('content'));
    return box;
  }

  // 명단에서 고른 표시. 수정안과 조율하기가 함께 쓴다
  const HUES = ['#f47230', '#00b894', '#6a4ce2', '#ee7fac', '#008a17', '#f2a600'];
  const show = { cols: { sex: false, school: false, tier: false, score: false, prev: false, draft: false }, marks: new Map(), off: new Set() }; // marks: 조건 이름 → 색, off: 출신초 색을 끈 학교
  /** 명단에 색으로 표시할 수 있는 학생들: [이름, 학생 id]. 흩어 놓을 무리는 무리마다 따로 고르고, 고르게 배정할 학생은 명단에 드러내지 않는다. */
  const markable = () => condKinds().flatMap(([name, , groups, indexes, unit]) => (indexes.some((i) => i >= 0 && S.rules[i].type === 'even') ? [] : unit === '무리' && groups.length > 1 ? groups.map((ids, i) => [`${name} ${i + 1}`, ids]) : [[name, [...new Set(groups.flat())]]]));
  // 칸 바탕색. 서로 잘 구분되고 파랑·빨강 글자가 그 위에서 읽히는 색을 계산해 골랐다
  const FILLS = ['#9ad78c', '#c0c5ff', '#f9dfcb', '#eaed78', '#8ef9ff', '#fac053', '#afd4cb', '#dadd9f', '#9becc1', '#f7b9f0', '#6bd8de', '#b2fca1'];
  const TIERS = [['상위', '#c5ebbd'], ['중위', '#dcdcfb'], ['하위', '#fbe3d1'], ['성적 없음', '#e5e7eb']];
  /** 출신초(가나다순)마다 색. 열두 곳까지는 모두 다르고, 넘으면 되풀이하되 명단에서 이웃한 학교끼리는 다르다. */
  function schoolFills() {
    const count = new Map();
    for (const s of S.students) count.set(s.school, (count.get(s.school) || 0) + 1);
    const names = [...count.keys()].sort((a, b) => a.localeCompare(b, 'ko'));
    // 앞쪽 색일수록 서로 뚜렷하므로 열두 곳까지는 인원이 많은 학교부터 준다
    const order = names.length > FILLS.length ? names : [...names].sort((a, b) => count.get(b) - count.get(a));
    return new Map(names.map((name) => [name, FILLS[order.indexOf(name) % FILLS.length]]));
  }
  const schoolLit = (name) => show.cols.school && !show.off.has(name);
  function toggleSchool(name) {
    // 색이 모두 꺼져 있을 때 표에서 학교를 누르면 그 학교만 켠다
    if (!show.cols.school) { show.cols.school = true; show.off = new Set(S.students.map((s) => s.school).filter((x) => x !== name)); }
    else if (!show.off.delete(name)) show.off.add(name);
    for (const paint of Object.values(painters)) paint();
  }
  const painters = {}; // 표시를 켜고 끌 때 다시 그릴 곳: 반 명단(roster)과 출신초 표(school)
  function toggleMark(name) {
    if (show.marks.has(name)) show.marks.delete(name);
    else {
      const free = HUES.find((x) => ![...show.marks.values()].includes(x));
      if (!free) { toast(`${HUES.length}가지까지 표시할 수 있어요. 다른 표시를 먼저 꺼 주세요.`); return; }
      show.marks.set(name, free);
    }
    for (const paint of Object.values(painters)) paint();
  }
  /** 신입생의 출신초 표와 반 명단이 함께 쓰는 폭. 반이 적을 때 칸이 지나치게 벌어지지 않게 한다. */
  const planWidth = (count) => `min(100%, ${56 + count * 200}px)`;
  /** 반 명단. 명렬표처럼 번호를 줄, 반을 칸으로 놓은 표 하나이고, 켠 항목은 성명 옆(좁으면 아래)에 붙는다. */
  function rosterView(now, assignment, { draft, act = () => ({}) }) {
    const st = S.students, no = ClassMaker.numbers(st, assignment), fills = isNew() ? schoolFills() : new Map(), marks = markable();
    const ranked = !isNew() && st.some((s) => s.score !== null), tierOf = ranked ? ClassMaker.tiers(st) : null, byTier = () => ranked && show.cols.tier;
    const cols = [['sex', '성별', sexOf], isNew() ? ['school', '출신초', (s) => s.school] : ['score', '기준성적', (s) => scoreText(s.score)], ...(st.some(prevOf) ? [['prev', '이전 학번', (s) => prevOf(s) || '-']] : []),
      ...(draft ? [['draft', '가배정', (s, classNo) => (s.classNo !== classNo ? `${s.classNo}반` : '')]] : [])];
    for (const name of [...show.marks.keys()]) if (!marks.some((x) => x[0] === name)) show.marks.delete(name); // 조건을 고쳐 없어진 표시
    const box = h('div', {});
    const line = (name, on, value) => h('div', { class: 'cl' }, h('span', { class: 'nm' }, name), on.length ? h('span', { class: 'ex' }, on.map((x) => h('span', { class: `x-${x[0]}` }, value(x)))) : null);
    const cell = (s, classNo, on) => {
      const lit = marks.filter(([name, ids]) => show.marks.has(name) && ids.includes(s.id)).map(([name]) => name), hues = lit.map((name) => show.marks.get(name));
      const props = act(s, classNo);
      const fill = isNew() && schoolLit(s.school) ? fills.get(s.school) : byTier() ? TIERS[tierOf.get(s.id)][1] : '', sex = show.cols.sex ? (s.gender === 'M' ? ' boy' : ' girl') : '';
      return h('td', { ...props, class: `${props.class || ''}${hues.length ? ' marked' : ''}${!fill ? '' : isNew() ? ' school' : ' tier'}${sex}`, style: [hues.length && `--h:${hues[0]}`, fill && `--f:${fill}`].filter(Boolean).join(';'), title: [...lit, isNew() ? `${fromOf(s)}, ${no[s.id]}번` : byTier() && `기준성적 ${scoreText(s.score)}`, s.note && `특이사항: ${s.note}`].filter(Boolean).join('\n') },
        hues.length ? h('span', { class: 'mks' }, hues.map((c) => h('i', { class: 'mk', style: `background:${c}` }))) : null,
        line(s.name, on, (x) => x[2](s, classNo)));
    };
    const WIDE = { sex: 26, num: 34, score: 52, prev: 50, draft: 40 }; // 항목마다 늘어나는 칸 너비
    /** 번호 대신 무리([이름, 색, 학생들])로 줄을 맞춘다. 무리마다 모든 반이 같은 높이에서 시작하므로 빈칸이 곧 반별 인원 차이다. */
    const bunchRows = (groups, on) => groups.map(([name, fill, own]) => {
      const lists = now.classes.map((c) => own.filter((s) => assignment[s.id] === c.classNo)), tall = Math.max(...lists.map((l) => l.length));
      return h('tbody', { class: 'bunch', style: `--f:${fill}` }, Array.from({ length: tall }, (_, i) => h('tr', {}, i ? null : h('td', { class: 'no', rowSpan: tall }, h('b', {}, name), h('small', {}, `${own.length}명`)),
        now.classes.map((c, k) => (lists[k][i] ? cell(lists[k][i], c.classNo, on) : h('td', { class: 'gap' }))))));
    });
    /** 출신초를 켜면 출신초별로 모은다. 색을 켠 학교가 위로 온다. */
    const schoolGroups = () => {
      const names = [...fills.keys()], order = [...names.filter(schoolLit), ...names.filter((x) => !schoolLit(x))];
      return order.map((name) => [name, schoolLit(name) ? fills.get(name) : 'transparent', st.filter((s) => s.school === name).sort((a, b) => no[a.id] - no[b.id])]);
    };
    /** 성적순을 켜면 학년 전체에서 상위·중위·하위로 나누고, 그 안에서 반마다 성적이 높은 학생부터 놓는다. */
    const tierGroups = () => TIERS.map(([name, fill], t) => [name, fill, st.filter((s) => tierOf.get(s.id) === t).sort((a, b) => b.score - a.score || no[a.id] - no[b.id])]).filter((x) => x[2].length);
    const grid = (cols) => {
      const tier = byTier(), bunch = tier || (isNew() && show.cols.school), first = bunch ? 112 : 56, on = cols.map((x) => (x[0] === 'school' ? ['num', '번호', (s) => String(no[s.id])] : x));
      const lists = now.classes.map((c) => st.filter((s) => assignment[s.id] === c.classNo)), last = Math.max(...st.map((s) => no[s.id]));
      const extra = on.reduce((n, x) => n + WIDE[x[0]], 0), wide = extra ? 68 + extra : 130, least = Math.max(74, extra * 0.8 + 14);
      return h('div', { class: 'grid-wrap' }, h('table', { class: `grid${on.length ? ' more' : ''}${bunch ? ' by-school' : ''}`, style: `width:${isNew() ? planWidth(now.classes.length) : `${first + now.classes.length * wide}px`};min-width:${first + now.classes.length * least}px` },
        h('thead', {}, h('tr', {}, h('th', { class: 'no' }, tier ? '성적' : bunch ? '출신초' : '번호'), now.classes.map((c) => h('th', {}, `${c.classNo}반`, h('small', {}, `${c.total}명 `, h('span', {}, `(남 ${c.male}, 여 ${c.female})`)), on.length ? line('성명', on, (x) => x[1]) : null)))),
        bunch ? bunchRows(tier ? tierGroups() : schoolGroups(), on) : h('tbody', {}, Array.from({ length: last }, (_, i) => h('tr', {}, h('td', { class: 'no' }, String(i + 1)), now.classes.map((c, k) => {
          const s = lists[k].find((x) => no[x.id] === i + 1);
          return s ? cell(s, c.classNo, on) : h('td', {});
        }))))));
    };
    const paint = () => {
      const on = cols.filter(([key]) => show.cols[key]);
      const chip = (cls, pressed, onclick, ...kids) => h('button', { class: `ap-chip ${cls}`, 'aria-pressed': String(pressed), onclick }, kids);
      box.replaceChildren(h('div', { class: 'lens' },
        // 성적순은 조건과 상관없이 늘 있으므로 맨 앞에 둔다
        ranked || marks.length ? h('div', { class: 'lens-g' }, h('b', {}, '학생 표시'), ranked ? chip(show.cols.tier ? 'on' : '', show.cols.tier, () => { show.cols.tier = !show.cols.tier; for (const again of Object.values(painters)) again(); }, '성적순') : null, marks.map(([name, ids]) => {
          const c = show.marks.get(name), b = chip(c ? 'lit' : '', !!c, () => toggleMark(name), c ? h('i', { class: 'mk', style: `background:${c}` }) : null, name, h('span', {}, `${ids.length}명`));
          if (c) b.style.setProperty('--h', c);
          return b;
        })) : null,
        h('div', { class: 'lens-g' }, h('b', {}, '표시 항목'), cols.map(([key, title]) => chip(show.cols[key] ? 'on' : '', show.cols[key], () => { show.cols[key] = !show.cols[key]; if (key === 'school') show.off.clear(); for (const again of Object.values(painters)) again(); }, title))),
        // 어느 색이 어느 학교인지 알려 주고, 누르면 그 학교 색만 끄고 켠다
        isNew() && show.cols.school ? h('div', { class: 'lens-g legend' }, [...fills].map(([name, fill]) => { const b = chip(`sc${schoolLit(name) ? ' on' : ''}`, schoolLit(name), () => toggleSchool(name), name); b.style.setProperty('--f', fill); return b; })) : null),
      grid(on));
      fit();
      if ($('swap')) paintPick();
    };
    // 아래로 내려도 몇 반인지 보이게 반 이름 줄을 표시 줄 바로 밑에 붙여 둔다. 옆으로 넘치는 좁은 화면에서는 붙일 수 없다
    const fit = () => {
      const lens = box.querySelector('.lens'), wrap = box.querySelector('.grid-wrap');
      box.style.setProperty('--lens', `${lens.offsetHeight}px`);
      box.classList.toggle('stuck', wrap.scrollWidth <= wrap.clientWidth);
    };
    const watch = new ResizeObserver(fit);
    paint(); watch.observe(box);
    painters.roster = paint;
    return box;
  }
  /** 조건대로 옮긴 수정안. 손으로 맞바꾼 것은 조율하기 탭에서만 보인다. */
  function viewResult() {
    const assignment = S.result.history[0] || S.result.assignment, st = S.students, fresh = S.result.mode === 'fresh';
    const first = evaluate(draftOf()), now = evaluate(assignment);
    const moved = ClassMaker.changes(st, S.rules, assignment).sort((a, b) => a.from - b.from || student(a.id).number - student(b.id).number);
    const no = ClassMaker.numbers(st, assignment), mix = mates(assignment);
    const cells = (list) => list.map((v) => h('td', {}, String(v)));
    const table = h('div', { class: 'tbl-wrap full' }, h('table', { class: 'two tight' },
          h('thead', {}, h('tr', {}, ['반', '인원', '남', '여'].map((t) => h('th', { rowSpan: 2 }, t)), h('th', { colSpan: 3, class: 'edge' }, '가배정'), h('th', { colSpan: 3, class: 'edge' }, '수정안')),
            h('tr', {}, [0, 1].map(() => ['평균', '편차', '표준편차'].map((t, i) => h('th', { class: i ? '' : 'edge', title: i === 1 ? '반 평균 − 전체 평균' : '' }, t))))),
          h('tbody', {}, now.classes.map((c, i) => h('tr', {}, cells([`${c.classNo}반`, c.total, c.male, c.female]),
            [first.classes[i], c].map((x) => statRow(x).map((v, j) => h('td', { class: j ? '' : 'edge' }, v))))),
            h('tr', { class: 'sum' }, cells(['전체', st.length, st.filter((s) => s.gender === 'M').length, st.filter((s) => s.gender === 'F').length]),
              [0, 1].map(() => [fmt(now.mean, 2), '', fmt(now.sd, 1)].map((v, j) => h('td', { class: j ? '' : 'edge' }, v)))))));
    const movedTable = () => h('div', { class: 'tbl-wrap', style: `max-height:${103 + 35 * now.classes.length}px` }, h('table', { class: 'tight' },
          h('thead', {}, h('tr', {}, h('th', {}, '이전 학번'), h('th', { class: 'l' }, '성명'), h('th', {}, '성별'), h('th', {}, '기준성적'), h('th', {}, '가배정'), h('th', {}, '수정안'), h('th', { class: 'l' }, '옮긴 까닭'))),
          h('tbody', {}, moved.map((x) => { const s = student(x.id); return h('tr', {}, h('td', {}, prevOf(s) || '-'), h('td', { class: 'l' }, s.name), cells([sexOf(s), scoreText(s.score), `${x.from}반 ${s.number}번`, `${x.to}반 ${no[x.id]}번`]), h('td', { class: 'l wrap' }, reason(x))); }))));
    return [
      staleBox(),
      factBar([condFact(now, assignment), shiftFact(first, now, table),
        fresh ? mix && mateFact(mates(draftOf()), mix)
        : moved.length ? { key: 'moves', icon: 'swap_horiz', title: '옮긴 학생', value: h('b', {}, `${moved.length}명`), body: movedTable() } : null].filter(Boolean)),
      h('div', { class: 'row lists' }, head('groups', '반 명단')),
      rosterView(now, assignment, { draft: !fresh, act: (s, classNo) => ({ class: !fresh && s.classNo !== classNo ? 'moved' : '' }) }),
    ];
  }
  /** 출신초(세로)마다 반(가로)별 인원과 남녀 수. 고르게 나눈 인원보다 많은 칸은 노랗게 칠하고, 줄을 누르면 아래 명단에 그 학생들을 색으로 표시한다. */
  function schoolFact(assignment) {
    const rows = ClassMaker.schools(S.students, assignment), many = rows.flatMap((x) => x.cells).filter((c) => c.many).length, count = rows[0].cells.length;
    const fills = schoolFills(), size = (x) => [h('b', {}, String(x.total)), h('small', {}, `남${x.boys} 여${x.girls}`)];
    const lines = rows.map((x) => h('tr', { class: 'pick-row', tabIndex: 0, title: `${x.name} 학생을 반 명단에 표시`, onclick: () => toggleSchool(x.name), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSchool(x.name); } } },
      h('td', { class: 'l' }, h('i', { class: 'mk' }), x.name), h('td', {}, size(x)), x.cells.map((c) => h('td', { class: c.many ? 'many' : '' }, c.total ? size(c) : '-'))));
    painters.school = () => lines.forEach((tr, i) => {
      const on = schoolLit(rows[i].name);
      tr.classList.toggle('lit', on); tr.setAttribute('aria-selected', String(on)); tr.style.setProperty('--f', fills.get(rows[i].name));
    });
    painters.school();
    return { key: 'school', icon: 'groups', title: '출신초별 인원', value: h('b', {}, many ? `몰린 곳 ${many}곳` : '몰린 곳 없음'), width: planWidth(count), body: [
      h('div', { class: 'tbl-wrap full tall' }, h('table', { class: 'schools', style: `min-width:${230 + count * 96}px` },
        h('thead', {}, h('tr', {}, h('th', { class: 'l' }, '출신초'), h('th', {}, '전체'), rows[0].cells.map((c) => h('th', {}, `${c.classNo}반`)))), h('tbody', {}, lines))),
      many ? h('p', { class: 'cap low' }, h('i', { class: 'key' }), '몰린 곳') : null] };
  }
  /** 신입생 배정안. 출신초별 인원을 펼친 채로 시작한다. */
  function viewPlan() {
    const assignment = S.result.history[0] || S.result.assignment, now = evaluate(assignment);
    if (factOpen === undefined && !now.broken.length) factOpen = 'school';
    return [staleBox(), factBar([condFact(now, assignment), schoolFact(assignment)].filter(Boolean)),
      h('div', { class: 'row lists' }, head('groups', '반 명단')), rosterView(now, assignment, {})];
  }
  /** 수정안에서 두 학생씩 손으로 맞바꾼다. */
  function viewSwap() {
    const { assignment, history } = S.result, st = S.students, base = history[0] || assignment;
    const now = evaluate(assignment);
    // 맞바꾼 차례대로: 앞뒤 배정이 다른 두 학생이 한 쌍이다
    const pairs = history.map((was, i) => { const next = history[i + 1] || assignment; return Object.keys(next).filter((id) => was[id] !== next[id]).map((id) => `${was[id]}반 ${student(id).name}`).join(' ↔ '); });
    return [
      staleBox(),
      h('div', { class: 'row lists' }, h('span', { class: 'say grow' }, '맞바꿀 두 학생을 차례로 누르세요'),
        history.length ? btn('ghost', 'undo', '되돌리기', undo) : null),
      pairs.length ? h('div', { class: 'pairs' }, h('b', {}, `맞바꾼 학생 ${pairs.length}쌍`), pairs.map((t) => h('span', { class: 'chip' }, t))) : null,
      isNew() ? factBar([schoolFact(assignment)]) : null,
      errorBox(problems(now)),
      rosterView(now, assignment, { act: (s, classNo) => ({
        class: assignment[s.id] !== base[s.id] ? 'moved' : '', tabIndex: 0, draggable: true, 'data-id': s.id, onclick: () => pickStudent(s.id),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickStudent(s.id); } },
        ondragstart: (e) => { e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; S.pick = [s.id]; paintPick(); },
        ondragover: (e) => { if (S.pick.length === 1 && assignment[S.pick[0]] !== classNo) e.preventDefault(); },
        ondrop: (e) => { e.preventDefault(); pickStudent(s.id); },
      }) }),
      h('div', { id: 'swap', hidden: true }),
    ];
  }

  // ── 엑셀 내보내기 ──
  function stamp() {
    const t = new Date(), z = (n) => String(n).padStart(2, '0');
    return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())} ${z(t.getHours())}${z(t.getMinutes())}`;
  }
  function sorted() {
    const { assignment } = S.result, no = ClassMaker.numbers(S.students, assignment);
    return S.students.map((s) => ({ s, classNo: assignment[s.id], number: no[s.id] })).sort((a, b) => a.classNo - b.classNo || a.number - b.number);
  }
  /** 반마다 나눈 최종 명단. 표는 나이스 가배정 엑셀과 같은 모양이고, 조건은 넣지 않는다. */
  function classSheets() {
    const list = sorted(), { grade } = S.students[0], hasBirth = S.students.some((s) => s.birth); // 올린 파일에 없으면 열도 만들지 않는다
    return ClassMaker.classList(S.students).map((c) => Roster.table(grade === null ? `${c}반` : `${grade}-${c}`, list.filter((x) => x.classNo === c), isNew(), hasBirth));
  }
  const EXPORT = {
    sheets: { icon: 'list_alt', name: '파일 하나로 받기', desc: (names) => `한 파일 안에 ${names} 시트로 나눠요` },
    files: { icon: 'view_module', name: '반마다 파일로 나눠 받기', desc: (names, n) => `엑셀 파일 ${n}개를 압축 파일(zip) 하나로 받아요` },
    neis: { icon: 'upload', name: '나이스 업로드 도움 서식 받기', desc: () => '진급반코드와 진급반번호 열을 복사해 나이스 반편성확정자료에 붙여 넣어요' },
  };
  let exportAs = 'sheets';
  function openExport() {
    const sheets = classSheets(), names = sheets.slice(0, 3).map((x) => x.name).join(', ') + (sheets.length > 3 ? '…' : '');
    const list = h('div', { class: 'wiz-list', role: 'radiogroup' });
    const kinds = Object.entries(EXPORT).filter(([v]) => v !== 'neis' || !isNew()); // 신입생 양식은 아직 모른다
    if (!kinds.some(([v]) => v === exportAs)) exportAs = 'sheets';
    const paint = () => list.replaceChildren(...kinds.map(([v, x]) => option(exportAs === v, x.icon, x.name, () => { exportAs = v; paint(); list.querySelector('.on').focus(); }, x.desc(names, sheets.length))));
    paint();
    showBox('엑셀 내려받기', [stale() ? h('p', {}, `조건을 고친 뒤 학생을 아직 다시 ${isNew() ? '배정하지' : '옮기지'} 않았어요. 고치기 전 배정으로 내려받아요.`) : null, list], '내려받기', () => {
      const title = `${gradeText()}반배정 결과`;
      if (exportAs === 'sheets') download(`${title} ${stamp()}.xlsx`, Xlsx.make(sheets), XLSX_TYPE);
      else if (exportAs === 'neis') download(`${gradeText()}나이스 업로드 도움 서식 ${stamp()}.xlsx`, Xlsx.make([Roster.neisTable(sorted())]), XLSX_TYPE);
      else download(`${title} ${stamp()}.zip`, Xlsx.zip(sheets.map((x) => [`${x.name} 반배정 결과.xlsx`, Xlsx.make([x])])), 'application/zip');
    });
  }

  // ── 작업 저장·열기 ──
  /** 처음 저장할 때 채워 둘 프로젝트 이름. 반편성은 새 학년도를 준비하는 일이라 9월부터는 다음 해로 적는다. */
  function defaultName() {
    const now = new Date();
    return `${now.getFullYear() + (now.getMonth() >= 8 ? 1 : 0)}학년도 ${isNew() ? '신입생' : S.students.length ? gradeText() : ''}`.trim();
  }
  /** 비밀번호를 받는 창. 저장할 때(twice)는 프로젝트 이름도 받는다. */
  function askPassword(title, twice, action) {
    const field = (name) => h('input', { type: 'password', 'aria-label': name, placeholder: name, value: twice ? S.password : '', autocomplete: 'off', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) submit(); } });
    const first = field('비밀번호'), second = twice ? field('비밀번호 다시 입력') : null;
    const name = twice ? h('input', { type: 'text', id: 'work-name', maxLength: 60, value: S.name || defaultName(), autocomplete: 'off', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) submit(); } }) : null;
    const msg = h('div', { class: 'err', role: 'alert', hidden: true });
    const ok = btn('primary', twice ? 'save' : 'folder_open', title, submit);
    const box = h('dialog', { onclose: () => box.remove() }, h('h3', {}, title), twice ? [h('label', { class: 'f-label', htmlFor: 'work-name' }, '프로젝트 이름'), name, h('div', { class: 'f-label' }, '비밀번호')] : null, first, second,
      twice ? h('p', { class: 'muted' }, '비밀번호를 잊으면 파일을 다시 열 수 없어요.') : null, msg,
      h('div', { class: 'row end' }, btn('ghost', null, '취소', () => box.close()), ok));
    async function submit() {
      if (ok.disabled) return;
      const fail = (t) => { msg.textContent = t; msg.hidden = false; };
      const title = twice ? name.value.trim().replace(/[. ]+$/, '') : '';
      if (twice && !title) return fail('프로젝트 이름을 입력해 주세요.');
      if (twice && /[\\/:*?"<>|]/.test(title)) return fail('프로젝트 이름에는 \\ / : * ? " < > | 기호를 쓸 수 없어요.');
      if (twice && first.value.length < 8) return fail('비밀번호를 8자 이상으로 정해 주세요.');
      if (twice && first.value !== second.value) return fail('두 비밀번호가 서로 달라요.');
      ok.disabled = true;
      const error = await action(first.value, title);
      ok.disabled = false;
      if (error) fail(error); else box.close();
    }
    document.body.append(box);
    box.showModal(); first.focus();
  }
  function saveWork() {
    askPassword('작업 저장', true, async (password, name) => {
      try {
        const sealed = await Vault.seal({ name, kind: S.kind, count: S.count, students: S.students, rules: S.rules, mode: S.mode, wizDone: !S.wiz, result: S.result, demo: S.demo }, password);
        download(`${name}.반편성`, sealed, 'application/octet-stream');
        S.name = name; S.password = password; S.dirty = false;
        return null;
      } catch (e) { console.error('작업 저장 실패', e); return `작업을 저장하지 못했어요: ${e.message}`; }
    });
  }
  async function openWork(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    let sealed = null;
    try { sealed = Vault.read(await file.text()); } catch (e) { console.error('작업 파일 열기 실패', e); }
    if (!sealed) { showBox('파일을 읽지 못했어요', [h('p', {}, `${file.name} — 이 프로그램에서 저장한 작업 파일(.반편성)이 아니에요.`)]); return; }
    if (S.dirty && !window.confirm('저장하지 않은 작업이 사라져요. 계속할까요?')) return;
    askPassword('작업 열기', false, async (password) => {
      let d;
      try { d = await Vault.unseal(sealed, password); } catch (e) {
        console.error('작업 파일 암호 풀기 실패', e);
        return '비밀번호가 다르거나 파일이 손상됐어요.';
      }
      if (!d.students) return '나이스 파일을 올리는 방식으로 바뀌기 전에 저장한 파일이라 열 수 없어요.';
      if (d.kind === 'new' && d.result && d.result.basis) { const b = JSON.parse(d.result.basis); if (b.length < 3) d.result.basis = JSON.stringify([...b, d.count]); } // 반 수를 함께 적기 전에 저장한 작업
      stopWork();
      Object.assign(S, { demo: !!d.demo, name: d.name || '', kind: d.kind || 'promote', count: d.count || null, asked: true, students: d.students, rules: modernRules(d.rules), mode: d.mode || 'keep', wiz: d.wizDone ? null : { step: 0 }, result: d.result, password, dirty: false }); show.marks.clear(); show.off.clear(); factOpen = undefined;
      go(S.result ? 'result' : 'rules');
      return null;
    });
  }

  window.addEventListener('beforeunload', (e) => { if (S.dirty && !S.demo) e.preventDefault(); });
  const filePick = h('input', { type: 'file', onchange: () => openWork(filePick) });
  $('file').append(btn('line', 'folder_open', '작업 열기', () => filePick.click()), btn('line', 'save', '작업 저장', saveWork, { id: 'save' }),
    btn('primary', 'download', '엑셀 내려받기', openExport, { id: 'export' }));
  $('mark').append(ico('groups'), h('h1', { class: 'title' }, '반편성'), h('span', { class: 'demo-tag', id: 'demo', hidden: true }, '가상 학생으로 체험 중'));
  render();
})();
