/*
 * 가배정을 조건에 맞게 최소한만 고친다. 화면·파일·통신을 모르는 순수 계산 모듈이다.
 *
 * 학생: { id, name, gender: 'M'|'F', score: 숫자|null, classNo(가배정 반), number(가배정 번호), prevClass|null }
 * 규칙: { type: 'separate', ids, level: 'must'|'soft', max?: 한 반 최대 인원(기본 1) }
 *       { type: 'together', ids }       반드시 같은 반
 *       { type: 'special', ids }        특수교육대상학생. 반드시 반마다 고르게
 *       { type: 'spread', ids }         가능하면 반마다 고르게
 *       { type: 'even', ids }           고르게 배정할 학생. 한 명만 골라도 되고, spread와 똑같이 나눈다
 *
 * 성별이 같은 학생끼리만 맞바꾸므로 반별 인원과 남녀 수는 언제나 가배정 그대로다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassMaker = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RULE_TITLE = { special: '특수교육대상학생', separate: '분리할 학생', together: '같은 반에 둘 학생', even: '고르게 배정할 학생', spread: '흩어 놓을 무리' };
  const isSpread = (r) => ['spread', 'even'].includes(r.type);
  const canBeOne = (r) => ['special', 'even'].includes(r.type); // 한 명만 골라도 되는 조건
  const DEFAULTS = { seed: 1, restarts: 6, iterations: 40000, separateSameName: true, fresh: false };
  // 옮긴 학생 한 명이 1점. 조건을 지키려면 여러 명을 옮겨도 되지만 성적을 조금 맞추려고 더 옮기지는 않는다
  const WEIGHT = { soft: 30, group: 30, moved: 1, mean: 3, spread: 0.5, noScore: 1, prev: 0.05 };
  // 처음부터 다시 배정할 때는 옮긴 학생 수를 따지지 않고 모든 반의 평균과 퍼진 정도를 전체와 같게 맞춘다.
  // 평균이 같아도 중간 학생만 많은 반이 생길 수 있어 상위·중위·하위 인원(tier)도 함께 고르게 한다
  const FRESH = { ...WEIGHT, moved: 0, mean: 10, spread: 2, prev: 0.3, tier: 3 };
  // 신입생은 성적이 없어 출신초를 고르게 나누는 것이 가장 크고, 같은 출신초 안의 남녀 수가 그다음이다
  const SCHOOL = 1, SCHOOL_SEX = 0.6;

  function makeRandom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  const average = (v) => (v.length ? v.reduce((a, x) => a + x, 0) / v.length : null);
  const deviation = (v) => { const m = average(v); return v.length ? Math.sqrt(average(v.map((x) => (x - m) ** 2))) : null; };
  const classList = (students) => [...new Set(students.map((s) => s.classNo))].sort((a, b) => a - b);
  const draftOf = (students) => Object.fromEntries(students.map((s) => [s.id, s.classNo]));

  /** 계산 전에 막아야 하는 조건을 문장으로 돌려준다. */
  function validate(students, rules) {
    const byId = new Map(students.map((s) => [s.id, s]));
    const errors = [];
    for (const r of rules) {
      const title = `${RULE_TITLE[r.type]} — ${r.ids.map((id) => (byId.has(id) ? byId.get(id).name : id)).join(', ')}`;
      if (r.ids.some((id) => !byId.has(id))) errors.push(`${title}: 올린 파일에 없는 학생이 있어요.`);
      if (new Set(r.ids).size < (canBeOne(r) ? 1 : 2)) errors.push(`${title}: 학생을 2명 이상 골라야 해요.`);
    }
    return errors;
  }

  /** 묶음을 이어서, 두 학생이 반드시 같은 반이 되는지 알려 주는 함수를 만든다. */
  function ties(rules) {
    const parent = new Map();
    const find = (x) => { while (parent.has(x)) x = parent.get(x); return x; };
    for (const r of rules) if (r.type === 'together') for (const id of r.ids) {
      const [a, b] = [find(id), find(r.ids[0])];
      if (a !== b) parent.set(a, b);
    }
    return (a, b) => find(a) === find(b);
  }
  /** 분리할 학생인데 묶음 때문에 같은 반이 되는 두 학생. 없으면 null. */
  function clash(rules) {
    const tied = ties(rules);
    for (const r of rules) if (r.type === 'separate' && r.level === 'must' && (r.max || 1) === 1) {
      for (let i = 0; i < r.ids.length; i++) for (let j = i + 1; j < r.ids.length; j++) {
        if (tied(r.ids[i], r.ids[j])) return [r.ids[i], r.ids[j]];
      }
    }
    return null;
  }

  /** 이 학생들을 가장 고르게 나눴을 때 한 반에 들어가는 최대 인원. 반 수 이하이면 1이다. */
  function evenMax(students, ids) {
    const own = new Set(ids), size = { M: 0, F: 0 }, cap = new Map(classList(students).map((c) => [c, { M: 0, F: 0 }]));
    for (const s of students) { cap.get(s.classNo)[s.gender]++; if (own.has(s.id)) size[s.gender]++; }
    const seats = (m, count) => [...cap.values()].reduce((a, c) => a + Math.min(m, count(c)), 0);
    const fits = (m) => size.M <= seats(m, (c) => c.M) && size.F <= seats(m, (c) => c.F) && size.M + size.F <= seats(m, (c) => (size.M ? c.M : 0) + (size.F ? c.F : 0));
    let max = 1;
    while (!fits(max)) max++;
    return max;
  }

  /**
   * 이 학생들을 고르게 나눌 때 서로 견줄 반의 묶음: [{ classes: [반], low, high }]
   * 보통은 모든 반이 한 묶음이다. 남학생 반·여학생 반이 따로 있고 한쪽 학생이 모자라거나 넘치면 그 반들은 따로 견준다.
   * (고른 학생이 남 8명·여 2명이면 남학생 반 넷은 2명씩, 여학생 반 넷은 0~1명씩이 가장 고르다)
   */
  function evenShare(students, ids) {
    const own = new Set(ids), size = { M: 0, F: 0 }, only = { M: [], F: [] }, all = classList(students);
    const has = new Map(all.map((c) => [c, { M: false, F: false }]));
    for (const s of students) { has.get(s.classNo)[s.gender] = true; if (own.has(s.id)) size[s.gender]++; }
    for (const c of all) if (!has.get(c).M || !has.get(c).F) only[has.get(c).M ? 'M' : 'F'].push(c);
    const total = size.M + size.F, part = (classes, n) => ({ classes, low: Math.floor(n / classes.length), high: Math.ceil(n / classes.length) });
    for (const g of ['M', 'F']) {
      const here = only[g], rest = all.filter((c) => !here.includes(c));
      // 한쪽 학생을 그 성별만 있는 반에 모두 넣어도 전체 평균에 못 미치면, 나머지 학생은 나머지 반끼리 나눈다
      if (here.length && rest.length && size[g] * all.length < total * here.length) return [part(here, size[g]), part(rest, total - size[g])];
    }
    return [part(all, total)];
  }

  /** 계산에 쓰는 모양으로 바꾼다. 학생과 반을 배열 번호로 다룬다. */
  function prepare(students, rules, opt) {
    const n = students.length, classes = classList(students), k = classes.length;
    const index = new Map(students.map((s, i) => [s.id, i]));
    const draft = students.map((s) => classes.indexOf(s.classNo));
    const sex = students.map((s) => (s.gender === 'M' ? 0 : 1));
    const cap = Array.from({ length: k }, () => [0, 0]);
    draft.forEach((c, i) => { cap[c][sex[i]]++; });

    const parent = students.map((_, i) => i);
    const find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
    const seps = [], groups = [];
    rules.forEach((r, ruleIndex) => {
      const ids = [...new Set(r.ids)].map((id) => index.get(id));
      if (r.type === 'together') ids.forEach((i) => { parent[find(i)] = find(ids[0]); });
      const max = r.type === 'special' ? evenMax(students, r.ids) : 0;
      if (max) seps.push({ ids, ruleIndex, max, must: true });
      // 반 수보다 많으면 한 반의 최대 인원만으로는 고르게 되지 않아 무리처럼도 나눈다
      if (isSpread(r) || max > 1) {
        const low = [], high = [];
        for (const x of evenShare(students, r.ids)) for (const c of x.classes) { low[classes.indexOf(c)] = x.low; high[classes.indexOf(c)] = x.high; }
        groups.push({ ids, ruleIndex, low, high });
      }
      if (r.type === 'separate') seps.push({ ids, ruleIndex, max: r.max || 1, must: r.level === 'must' });
    });
    // 동명이인은 반드시 분리한다. 반 수보다 많아 다 나눌 수 없을 때만 한 반에 둘 수 있는 인원을 늘린다
    if (opt.separateSameName) for (const list of sameNames(students)) {
      const ids = list.map((id) => index.get(id)), max = evenMax(students, list);
      seps.push({ ids, ruleIndex: -1, max, must: true });
      if (max > 1) seps.push({ ids, ruleIndex: -1, max: 1, must: false });
    }
    const unitMap = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      if (!unitMap.has(r)) unitMap.set(r, { members: [], count: [0, 0], bound: false });
      const u = unitMap.get(r);
      u.members.push(i); u.count[sex[i]]++;
    }
    const units = [...unitMap.values()], unitOf = [];
    units.forEach((u, ui) => { u.bound = u.members.length > 1; u.members.forEach((i) => { unitOf[i] = ui; }); });
    const sepsOf = students.map(() => []), groupsOf = students.map(() => []);
    seps.forEach((s, si) => s.ids.forEach((i) => { sepsOf[i].push(si); if (s.must) units[unitOf[i]].bound = true; }));
    groups.forEach((g, gi) => g.ids.forEach((i) => groupsOf[i].push(gi)));

    const scores = students.map((s) => s.score).filter((x) => x !== null);
    const mean = average(scores) || 0, sd = deviation(scores) || 0;
    const scored = students.map((s) => (s.score === null ? 0 : 1));
    const z = students.map((s) => (s.score === null || !sd ? 0 : (s.score - mean) / sd));
    // 고르게 나눌 꼬리표와 그 무게. 진급은 이전 반, 신입생은 출신초와 출신초별 성별
    const weight = opt.fresh ? FRESH : WEIGHT, tagNames = new Map(), tagWeight = [];
    const tag = (name, w) => { if (!tagNames.has(name)) { tagNames.set(name, tagWeight.length); tagWeight.push(w); } return tagNames.get(name); };
    const tags = students.map((s) => (s.school ? [tag(s.school, SCHOOL), tag(`${s.school}|${s.gender}`, SCHOOL_SEX)] : s.prevClass === null || s.prevClass === undefined ? [] : [tag(s.prevClass, weight.prev)]));
    const rank = tiers(students), tier = students.map((s) => rank.get(s.id)); // 3은 성적 없음
    return { tier, fresh: opt.fresh, weight, n, k, students, classes, draft, sex, cap, units, unitOf, seps, sepsOf, groups, groupsOf, scored, z, tags, tagWeight };
  }

  /**
   * "반드시" 조건이 걸린 학생만 먼저 앉혀 본다. 되도록 가배정 반에 둔다.
   * status: 'ok' | 'impossible'(모든 경우를 확인함) | 'unknown'(시도 횟수를 다 씀)
   */
  function placeBound(p, rnd, limit) {
    const list = p.units.filter((u) => u.bound);
    const room = p.cap.reduce((a, c) => a + c[0] + c[1], 0);
    // 떼어 놓을 학생이 앉을 수 있는 자리보다 많으면 찾아볼 것도 없다
    for (const s of p.seps) if (s.must) {
      const seats = p.cap.reduce((a, c) => a + Math.min(s.max, c[0] + c[1]), 0);
      if (s.ids.length > Math.min(seats, room)) return { status: 'impossible' };
    }
    const cnt = p.seps.map(() => new Array(p.k).fill(0));
    const used = Array.from({ length: p.k }, () => [0, 0]);
    const place = new Map(), order = shuffle([...Array(p.k).keys()], rnd);
    let nodes = 0;
    const change = (u, c, d) => {
      used[c][0] += d * u.count[0]; used[c][1] += d * u.count[1];
      for (const i of u.members) for (const si of p.sepsOf[i]) cnt[si][c] += d;
    };
    const fits = (u, c) => {
      if (used[c][0] + u.count[0] > p.cap[c][0] || used[c][1] + u.count[1] > p.cap[c][1]) return false;
      change(u, c, 1);
      const ok = u.members.every((i) => p.sepsOf[i].every((si) => !p.seps[si].must || cnt[si][c] <= p.seps[si].max));
      change(u, c, -1);
      return ok;
    };
    const options = (u) => {
      const home = p.draft[u.members[0]], empty = new Set(), can = [];
      for (const c of [home, ...order.filter((x) => x !== home)]) {
        if (!fits(u, c)) continue;
        // 아무도 없고 남녀 자리 수가 같은 반은 서로 똑같으므로 하나만 해 본다
        if (!used[c][0] && !used[c][1]) {
          const key = p.cap[c].join();
          if (empty.has(key)) continue;
          empty.add(key);
        }
        can.push(c);
      }
      return can;
    };
    const search = () => {
      if (place.size === list.length) return 'ok';
      if (++nodes > limit) return 'unknown';
      let best = null, can = null;
      for (const u of list) {
        if (place.has(u)) continue;
        const x = options(u);
        if (!x.length) return 'impossible';
        if (!can || x.length < can.length || (x.length === can.length && u.members.length > best.members.length)) { best = u; can = x; }
      }
      for (const c of can) {
        change(best, c, 1); place.set(best, c);
        const r = search();
        if (r !== 'impossible') return r;
        change(best, c, -1); place.delete(best);
      }
      return 'impossible';
    };
    return { status: search(), place };
  }

  /** 서로 모두 분리할 학생이 나눌 수 있는 반보다 많은 곳을 찾는다. 하나씩 앉혀 보면 오래 걸려 먼저 센다. */
  function findCrowd(p) {
    const near = new Map();
    for (const s of p.seps) if (s.must && s.max === 1) for (const i of s.ids) for (const j of s.ids) {
      const [a, b] = [p.unitOf[i], p.unitOf[j]];
      if (a !== b) near.set(a, (near.get(a) || new Set()).add(b));
    }
    const order = [...near.keys()].sort((a, b) => near.get(b).size - near.get(a).size);
    let worst = null;
    for (const first of order) {
      const list = [first];
      for (const u of order) if (list.every((x) => near.get(x).has(u))) list.push(u);
      const open = p.cap.filter((c) => list.some((u) => [0, 1].every((g) => p.units[u].count[g] <= c[g]))).length;
      if (list.length > open && (!worst || list.length > worst.list.length)) worst = { list, open };
    }
    if (!worst) return null;
    // 묶음이면 분리 조건이 걸린 학생만 적는다
    const all = new Set(worst.list), ids = new Set();
    for (const s of p.seps) if (s.must && s.max === 1) for (const i of s.ids) {
      if (all.has(p.unitOf[i]) && s.ids.some((j) => p.unitOf[j] !== p.unitOf[i] && all.has(p.unitOf[j]))) ids.add(p.students[i].id);
    }
    return { ids: [...ids], count: worst.list.length, classes: worst.open };
  }

  /** 함께 두면 풀 수 없는 최소한의 "반드시" 조건 묶음. -1은 동명이인 분리다. */
  function findConflict(students, rules, opt) {
    let core = rules.map((_, i) => i).filter((i) => ['together', 'special'].includes(rules[i].type) || rules[i].level === 'must');
    if (opt.separateSameName) core.unshift(-1);
    for (const i of [...core]) {
      const rest = core.filter((x) => x !== i), only = rest.filter((x) => x >= 0).map((x) => rules[x]);
      if (placeBound(prepare(students, only, { ...opt, separateSameName: rest.includes(-1) }), makeRandom(1), 20000).status === 'impossible') core = rest;
    }
    return core;
  }

  /** 앉힌 학생에 맞춰 나머지를 채운다. 자리가 넘치는 반에서만 다른 반으로 보낸다. */
  function fillRest(p, place, rnd) {
    const cls = [...p.draft];
    for (const [u, c] of place) for (const i of u.members) cls[i] = c;
    for (const g of [0, 1]) {
      const left = p.cap.map((c) => c[g]);
      cls.forEach((c, i) => { if (p.sex[i] === g) left[c]--; });
      for (const i of shuffle([...Array(p.n).keys()], rnd)) {
        if (p.sex[i] !== g || p.units[p.unitOf[i]].bound || left[cls[i]] >= 0) continue;
        const to = left.findIndex((x) => x > 0);
        left[cls[i]]++; left[to]--; cls[i] = to;
      }
    }
    return cls;
  }

  /** 반별 집계를 들고 있으면서 옮길 때마다 바뀐 반만 고친다. */
  function makeState(p, cls) {
    const rows = (w) => Array.from({ length: p.k }, () => new Array(w).fill(0));
    const st = { cls, mem: rows(0), sep: rows(p.seps.length), group: rows(p.groups.length), tag: rows(p.tagWeight.length), sum: new Array(p.k).fill(0), sq: new Array(p.k).fill(0), scored: new Array(p.k).fill(0), moved: new Array(p.k).fill(0), tier: rows(4) };
    const base = { tier: null, sum: new Array(p.k).fill(0), sq: new Array(p.k).fill(0), scored: new Array(p.k).fill(0) };
    if (p.fresh) {
      // z점수는 전체 평균이 0, 분산이 1이므로 모든 반이 합 0, 제곱합은 성적 있는 학생 수가 되면 같아진다
      const rate = average(p.scored) || 0;
      p.cap.forEach((c, i) => { base.scored[i] = base.sq[i] = (c[0] + c[1]) * rate; });
      const share = (t) => p.tier.filter((x) => x === t).length / p.n;
      base.tier = p.cap.map((c) => [0, 1, 2].map((t) => (c[0] + c[1]) * share(t)));
      // 한 성별만 있는 반이 있으면 전체 평균에는 맞출 수 없다. 남학생 반은 남학생 평균에, 섞인 반은 남녀 비율만큼 맞춘다
      if (p.cap.some((c) => !c[0] || !c[1])) {
        const per = (f) => [0, 1].map((g) => average([...Array(p.n).keys()].filter((i) => p.sex[i] === g).map(f)) || 0);
        const sum = per((i) => p.z[i]), sq = per((i) => p.z[i] ** 2), scored = per((i) => p.scored[i]);
        p.cap.forEach((c, i) => { base.sum[i] = c[0] * sum[0] + c[1] * sum[1]; base.sq[i] = c[0] * sq[0] + c[1] * sq[1]; base.scored[i] = c[0] * scored[0] + c[1] * scored[1]; });
        const tier = [0, 1, 2].map((t) => per((i) => (p.tier[i] === t ? 1 : 0)));
        base.tier = p.cap.map((c) => tier.map((x) => c[0] * x[0] + c[1] * x[1]));
      }
    } else p.draft.forEach((c, i) => { base.sum[c] += p.z[i]; base.sq[c] += p.z[i] ** 2; base.scored[c] += p.scored[i]; });
    const shift = (i, c, d) => {
      st.sum[c] += d * p.z[i]; st.sq[c] += d * p.z[i] ** 2; st.scored[c] += d * p.scored[i];
      st.tier[c][p.tier[i]] += d;
      if (p.draft[i] !== c) st.moved[c] += d;
      for (const t of p.tags[i]) st.tag[c][t] += d;
      for (const si of p.sepsOf[i]) st.sep[c][si] += d;
      for (const gi of p.groupsOf[i]) st.group[c][gi] += d;
    };
    st.move = (i, to) => {
      const from = cls[i], m = st.mem[from];
      shift(i, from, -1); m[m.indexOf(i)] = m[m.length - 1]; m.pop();
      shift(i, to, 1); st.mem[to].push(i); cls[i] = to;
    };
    st.hard = (c) => { let v = 0; p.seps.forEach((s, si) => { if (s.must) v += Math.max(0, st.sep[c][si] - s.max); }); return v; };
    st.cost = (c) => {
      let v = p.weight.moved * st.moved[c] + p.weight.mean * Math.abs(st.sum[c] - base.sum[c])
        + p.weight.spread * Math.abs(st.sq[c] - base.sq[c]) + p.weight.noScore * Math.abs(st.scored[c] - base.scored[c]);
      if (base.tier) for (let t = 0; t < 3; t++) v += p.weight.tier * (st.tier[c][t] - base.tier[c][t]) ** 2;
      p.seps.forEach((s, si) => { if (!s.must) v += p.weight.soft * Math.max(0, st.sep[c][si] - s.max); });
      p.groups.forEach((g, gi) => { v += p.weight.group * Math.max(0, st.group[c][gi] - g.high[c], g.low[c] - st.group[c][gi]); });
      for (let q = 0; q < p.tagWeight.length; q++) v += p.tagWeight[q] * st.tag[c][q] ** 2;
      return v;
    };
    cls.forEach((c, i) => { shift(i, c, 1); st.mem[c].push(i); });
    return st;
  }

  /** 성별이 같은 학생끼리 맞바꾸며, 조건을 지키면서 옮긴 학생 수를 줄인다. */
  function improve(p, st, rnd, iterations) {
    const focus = p.units.filter((u) => u.members.some((i) => p.sepsOf[i].length || p.groupsOf[i].length));
    const single = (i) => p.units[p.unitOf[i]].members.length === 1;
    const any = (list) => list[Math.floor(rnd() * list.length)];
    let cur = 0;
    for (let c = 0; c < p.k; c++) cur += st.cost(c);
    let best = cur, bestCls = [...st.cls];
    for (let it = 0; it < iterations; it++) {
      const temp = 4 * 0.005 ** (it / iterations);
      let u = null;
      const pick = rnd();
      if (pick < 0.45 && !p.fresh) { // 이미 옮긴 학생을 되돌릴 수 있는지 자주 본다
        const c = Math.floor(rnd() * p.k), i = any(st.mem[c]);
        for (const j of [i, ...st.mem[c]]) if (p.draft[j] !== c) { u = p.units[p.unitOf[j]]; if (rnd() < 0.5) break; }
      } else if (pick < 0.85 && focus.length) u = any(focus);
      if (!u) u = any(p.units);
      const a = st.cls[u.members[0]], home = p.draft[u.members[0]];
      const b = !p.fresh && home !== a && rnd() < 0.6 ? home : Math.floor(rnd() * p.k);
      if (a === b) continue;
      const partners = [];
      for (const i of u.members) {
        let found = -1, score = Infinity;
        for (let t = 0; t < 10; t++) {
          const j = any(st.mem[b]);
          if (p.sex[j] !== p.sex[i] || !single(j) || partners.includes(j)) continue;
          // 가배정 반으로 돌아가는 학생을 먼저, 그다음은 성적이 비슷한 학생
          const v = Math.abs(p.z[j] - p.z[i]) + (p.fresh ? rnd() : (p.draft[j] === a ? -2 : p.draft[j] === b ? 0 : -0.5) + rnd() * 0.3);
          if (v < score) { score = v; found = j; }
        }
        if (found < 0) break;
        partners.push(found);
      }
      if (partners.length < u.members.length) continue;
      const before = st.cost(a) + st.cost(b), hard = st.hard(a) + st.hard(b);
      u.members.forEach((i) => st.move(i, b));
      partners.forEach((j) => st.move(j, a));
      const delta = st.cost(a) + st.cost(b) - before;
      if (st.hard(a) + st.hard(b) <= hard && (delta <= 0 || rnd() < Math.exp(-delta / temp))) {
        cur += delta;
        if (cur < best - 1e-9) { best = cur; bestCls = [...st.cls]; }
      } else {
        u.members.forEach((i) => st.move(i, a));
        partners.forEach((j) => st.move(j, b));
      }
    }
    bestCls.forEach((c, i) => { if (st.cls[i] !== c) st.move(i, c); });
    return best;
  }

  /**
   * 가배정을 조건에 맞게 고친다.
   * 성공: { ok: true, assignment: { id: 반 } }  실패: { ok: false, errors, conflictRules? }
   */
  function adjust(students, rules, options) {
    const opt = { ...DEFAULTS, ...options };
    const errors = validate(students, rules);
    if (errors.length) return { ok: false, errors };
    const p = prepare(students, rules, opt);
    const crowd = findCrowd(p);
    if (crowd) {
      const within = (r) => (r.type === 'special' || (r.type === 'separate' && r.level === 'must')) && r.ids.filter((id) => crowd.ids.includes(id)).length > 1;
      return { ok: false, errors: [], crowd, conflictRules: rules.map((_, i) => i).filter((i) => within(rules[i])) };
    }
    let best = null;
    for (let r = 0; r < opt.restarts; r++) {
      const rnd = makeRandom(opt.seed * 1000 + r);
      const start = placeBound(p, rnd, 10000);
      if (start.status === 'impossible') return { ok: false, errors: ['"반드시" 조건끼리 부딪쳐 어떤 방법으로도 나눌 수 없어요.'], conflictRules: findConflict(students, rules, opt) };
      if (start.status !== 'ok') continue;
      const st = makeState(p, fillRest(p, start.place, rnd));
      const cost = improve(p, st, rnd, opt.iterations * (p.fresh ? 4 : 1));
      if (!best || cost < best.cost - 1e-9) best = { cost, cls: [...st.cls] };
    }
    if (!best) return { ok: false, errors: ['"반드시" 조건이 너무 많아 나눌 방법을 찾지 못했어요. 조건을 줄여 주세요.'] };
    return { ok: true, assignment: Object.fromEntries(students.map((s, i) => [s.id, p.classes[best.cls[i]]])) };
  }

  /** 배치 하나를 처음부터 세어 통계와 어긋난 조건을 낸다. 가배정·결과·손으로 고친 것에 같이 쓴다. */
  function evaluate(students, rules, assignment, options) {
    const opt = { ...DEFAULTS, ...options };
    const scoresOf = (list) => list.map((s) => s.score).filter((x) => x !== null);
    const all = scoresOf(students), mean = average(all);
    const classes = classList(students).map((classNo) => {
      const own = students.filter((s) => assignment[s.id] === classNo), v = scoresOf(own), m = average(v);
      const male = own.filter((s) => s.gender === 'M').length;
      return { classNo, total: own.length, male, female: own.length - male, mean: m, diff: m === null ? null : m - mean, sd: deviation(v), noScore: own.length - v.length };
    });
    const broken = [];
    const crowd = (ids, max, extra, among) => {
      for (const { classNo } of classes) {
        if (among && !among.includes(classNo)) continue;
        const here = ids.filter((id) => assignment[id] === classNo);
        if (here.length > max) broken.push({ ...extra, classNo, ids: here });
      }
    };
    rules.forEach((r, ruleIndex) => {
      const nos = r.ids.map((id) => assignment[id]);
      if (r.type === 'separate') crowd(r.ids, r.max || 1, { ruleIndex, must: r.level === 'must' });
      if (r.type === 'together' && new Set(nos).size > 1) broken.push({ ruleIndex, must: true, ids: [...r.ids] });
      if (isSpread(r) || r.type === 'special') {
        const must = r.type === 'special';
        const max = must && evenMax(students, r.ids);
        for (const x of evenShare(students, r.ids)) {
          const counts = x.classes.map((c) => nos.filter((no) => no === c).length), before = broken.length;
          crowd(r.ids, max || x.high, { ruleIndex, must }, x.classes);
          if (broken.length === before && Math.max(...counts) - Math.min(...counts) > 1) broken.push({ ruleIndex, must, ids: [...r.ids], counts });
        }
      }
    });
    if (opt.separateSameName) for (const ids of sameNames(students)) crowd(ids, 1, { ruleIndex: -1, must: true });
    const means = classes.map((c) => c.mean).filter((x) => x !== null);
    return { classes, broken, mean, sd: deviation(all), gap: means.length ? Math.max(...means) - Math.min(...means) : 0 };
  }
  /** 이름이 같은 학생 묶음(학생 id). */
  function sameNames(students) {
    const byName = new Map();
    students.forEach((s) => byName.set(s.name, [...(byName.get(s.name) || []), s.id]));
    return [...byName.values()].filter((ids) => ids.length > 1);
  }

  /** 이미 못 지키던 조건은 그대로이거나 걸린 학생이 줄어드는 것까지 괜찮다. */
  const knownBreak = (now) => (x) => now.broken.some((b) => b.ruleIndex === x.ruleIndex && b.classNo === x.classNo && x.ids.every((i) => b.ids.includes(i)) && String(b.counts) === String(x.counts));
  const NEAR = 0.25; // 기준성적이 비슷하다고 보는 차이(전체 표준편차의 몇 배)
  /**
   * id와 맞바꾸기 좋은 다른 반 학생. 성별이 같고 기준성적이 비슷하며, 맞바꿔도 못 지키는 조건이 새로 생기지 않는 학생을 반마다 성적이 가까운 순으로 두 명까지 낸다.
   * 성적이 없는 학생은 성적이 없는 학생끼리만 짝짓는다. list: [{ id, classNo, diff }] (diff = 그 학생 성적 − id의 성적)
   */
  function suggest(students, rules, assignment, id, options) {
    const me = students.find((s) => s.id === id), now = evaluate(students, rules, assignment, options), limit = now.sd * NEAR;
    const known = knownBreak(now);
    const near = students.filter((s) => s.gender === me.gender && assignment[s.id] !== assignment[id] && (s.score === null) === (me.score === null))
      .map((s) => ({ id: s.id, classNo: assignment[s.id], diff: s.score === null ? 0 : s.score - me.score })).filter((x) => Math.abs(x.diff) <= limit)
      .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff));
    const list = [];
    for (const x of near) {
      if (list.filter((y) => y.classNo === x.classNo).length >= 2) continue;
      if (evaluate(students, rules, { ...assignment, [id]: x.classNo, [x.id]: assignment[id] }, options).broken.every(known)) list.push(x);
    }
    return { limit, list };
  }

  /** 신입생을 count개 반에 나눠 담은 출발 배정. 반별 인원과 남녀 수는 많아야 한 명 차이 난다. 번호는 가나다순이다. */
  function deal(students, count) {
    const order = (g) => students.filter((s) => s.gender === g).sort((a, b) => a.school.localeCompare(b.school, 'ko'));
    const boys = order('M'), at = new Map();
    // 여학생은 남학생이 끝난 다음 반부터 이어 담아야 합친 인원도 고르다
    [...boys, ...order('F')].forEach((s, i) => at.set(s.id, i % count + 1));
    const out = students.map((s) => ({ ...s, classNo: at.get(s.id) })), next = {};
    [...out].sort((a, b) => a.name.localeCompare(b.name, 'ko')).forEach((s) => { s.number = next[s.classNo] = (next[s.classNo] || 0) + 1; });
    return out;
  }
  /**
   * 기준성적 순으로 학년 전체를 셋으로 나눈다: id → 0(상위)·1(중위)·2(하위)·3(성적 없음).
   * 동점은 갈라지지 않게 모두 앞 등수를 쓰므로, 경계에 동점이 있으면 세 무리의 인원이 조금 다를 수 있다.
   */
  function tiers(students) {
    const scores = students.map((s) => s.score).filter((v) => v !== null).sort((a, b) => b - a), rank = new Map();
    scores.forEach((v, i) => { if (!rank.has(v)) rank.set(v, i); });
    return new Map(students.map((s) => [s.id, s.score === null ? 3 : Math.floor(rank.get(s.score) * 3 / scores.length)]));
  }
  /** 출신초마다 반별 인원. fair는 고르게 나눴을 때 한 반의 최대 인원이고, 그보다 많으면 몰린 것이다. */
  function schools(students, assignment) {
    const nos = classList(students);
    return [...new Set(students.map((s) => s.school))].sort((a, b) => a.localeCompare(b, 'ko')).map((name) => {
      const own = students.filter((s) => s.school === name), boys = own.filter((s) => s.gender === 'M').length, fair = Math.ceil(own.length / nos.length);
      return { name, total: own.length, boys, girls: own.length - boys, fair,
        cells: nos.map((classNo) => { const here = own.filter((s) => assignment[s.id] === classNo), m = here.filter((s) => s.gender === 'M').length; return { classNo, total: here.length, boys: m, girls: here.length - m, many: here.length > fair }; }) };
    });
  }
  /**
   * 신입생에서 id와 맞바꾸기 좋은 다른 반 학생. 성별이 같고, 옮겨 온 반에 그 학생의 출신초가 몰리지 않고, 조건을 새로 어기지 않는 학생을
   * 출신초가 고르게 남는 순으로 반마다 두 명까지 낸다. 고른 학생의 출신초는 일부러 모을 수도 있으므로 막지 않는다.
   */
  function suggestSchool(students, rules, assignment, id, options) {
    const me = students.find((s) => s.id === id), home = assignment[id], now = evaluate(students, rules, assignment, options), k = classList(students).length;
    const count = (school, classNo, sex) => students.filter((s) => s.school === school && assignment[s.id] === classNo && (!sex || s.gender === sex)).length;
    // 한 명이 from에서 to로 갈 때 제곱합이 늘어나는 만큼. 작을수록 고르다
    const step = (school, from, to) => SCHOOL * (count(school, to) - count(school, from) + 1) + SCHOOL_SEX * (count(school, to, me.gender) - count(school, from, me.gender) + 1);
    const known = knownBreak(now), list = [];
    const near = students.filter((s) => s.gender === me.gender && assignment[s.id] !== home)
      .map((s) => ({ id: s.id, classNo: assignment[s.id], same: s.school === me.school, diff: s.school === me.school ? 0 : step(me.school, home, assignment[s.id]) + step(s.school, assignment[s.id], home), school: s.school }))
      .filter((x) => x.same || count(x.school, home) + 1 <= Math.ceil(students.filter((s) => s.school === x.school).length / k)).sort((a, b) => a.diff - b.diff);
    for (const x of near) {
      if (list.filter((y) => y.classNo === x.classNo).length >= 2) continue;
      if (evaluate(students, rules, { ...assignment, [id]: x.classNo, [x.id]: home }, options).broken.every(known)) list.push(x);
    }
    return { list };
  }

  /** 가배정과 반이 달라진 학생. broken은 가배정에서 이 학생이 걸려 있던 조건, partner는 자리를 맞바꾼 학생. */
  function changes(students, rules, assignment, options) {
    const report = evaluate(students, rules, draftOf(students), options);
    const list = students.filter((s) => assignment[s.id] !== s.classNo)
      .map((s) => ({ id: s.id, gender: s.gender, from: s.classNo, to: assignment[s.id], broken: report.broken.filter((b) => b.ids.includes(s.id)), partner: null }));
    for (const x of list) {
      if (x.partner) continue;
      const y = list.find((o) => o !== x && !o.partner && o.gender === x.gender && o.from === x.to && o.to === x.from);
      if (y) { x.partner = y.id; y.partner = x.id; }
    }
    return list;
  }

  /**
   * 결과의 번호. 가배정이 가나다순(또는 성별로 나눈 가나다순)이면 같은 방식으로 다시 매기고,
   * 알 수 없는 순서면 남은 학생 번호는 두고 옮겨 온 학생만 빈 번호를 받는다.
   */
  function numbers(students, assignment) {
    const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
    const sexFirst = (first) => (a, b) => (a.gender !== b.gender ? (a.gender === first ? -1 : 1) : byName(a, b));
    const inDraft = (c) => students.filter((s) => s.classNo === c).sort((a, b) => a.number - b.number);
    const classes = classList(students);
    const rule = [byName, sexFirst('M'), sexFirst('F')].find((cmp) => classes.every((c) => inDraft(c).every((s, i, l) => !i || cmp(l[i - 1], s) <= 0)));
    const out = {};
    for (const c of classes) {
      const own = students.filter((s) => assignment[s.id] === c);
      const seats = inDraft(c).map((s) => s.number);
      if (rule) own.sort((a, b) => rule(a, b) || a.classNo - b.classNo || a.number - b.number).forEach((s, i) => { out[s.id] = seats[i]; });
      else {
        const stay = own.filter((s) => s.classNo === c), taken = new Set(stay.map((s) => s.number));
        stay.forEach((s) => { out[s.id] = s.number; });
        const open = inDraft(c).filter((s) => !taken.has(s.number));
        for (const s of own.filter((x) => x.classNo !== c)) {
          const at = Math.max(0, open.findIndex((o) => o.gender === s.gender));
          out[s.id] = open.splice(at, 1)[0].number;
        }
      }
    }
    return out;
  }
  return { RULE_TITLE, ties, clash, evenMax, evenShare, validate, adjust, evaluate, suggest, suggestSchool, deal, tiers, schools, changes, numbers, draftOf, classList, sameNames };
});
