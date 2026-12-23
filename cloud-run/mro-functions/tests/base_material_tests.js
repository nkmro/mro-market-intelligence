// cloud-run/mro-functions/tests/base_material_tests.js
// 시황 리포트 2-다(원자재마스터 기초 원료 F·G·H) 가짜 데이터 시험. 2026-12-21
// 실제 시트·Firestore·AI·메일은 쓰지 않는다(네트워크 호출 0건).
//   L그룹: lib/baseMaterial.js 순수 함수(후보·대상·프롬프트·답 검사·쓸 값·실패 기록 키)
//   P그룹: Code.gs 복사본(mpBase*_)과 lib 결과가 글자까지 같은지
//   W그룹: index.js materialSweepTest를 그대로 실행 — 품목 10줄 + 원자재마스터 별도 10줄, baseMaterialSweepFails 키, 재확인, 잠금
//   D그룹: Code.gs mpAiFailDigest_ — 하루 넘게·0개면 안 보냄·합산 개수·하루 1번·Firestore 오류
//   F그룹: Code.gs mpFillBaseMaterials(편집기 도구)
//   M그룹(2026-12-22 2-마): lib/priceName.js + index.js 시세 칸(원자재마스터 I열) — 같은 이름 바로·AI 최대 N줄·재확인·실패 키 · Code.gs 요약 메일 ③④
// 실행: (cloud-run/mro-functions 폴더에서) node tests/base_material_tests.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const dir = path.resolve(__dirname, '..');
const repo = path.resolve(dir, '..', '..');
const code = fs.readFileSync(path.join(repo, 'apps-script', 'Code.gs'), 'utf8');
const bm = require(path.join(dir, 'lib', 'baseMaterial.js'));
const ms = require(path.join(dir, 'lib', 'materialSuggest.js'));
const rc = require(path.join(dir, 'lib', 'rowClaim.js'));
const pn = require(path.join(dir, 'lib', 'priceName.js'));

let failures = 0, passes = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra).slice(0, 700)));
  if (cond) passes++; else failures++;
}
const J = s => JSON.stringify(s);
const sleep = t => new Promise(r => setTimeout(r, t));
function extractFn(name) {
  const start = code.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('Code.gs에서 못 찾음: ' + name);
  const rest = code.slice(start + 1);
  const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ =====|const [A-Z_]+ =)/);
  return m < 0 ? rest : rest.slice(0, m + 1);
}
function extractConst(name) {
  const m = new RegExp('\\nconst ' + name + ' = [^\\n]+\\n').exec(code);
  if (!m) throw new Error('Code.gs 상수 못 찾음: ' + name);
  return m[0];
}
const kst = ms_ => new Date(ms_ + 9 * 3600000);
function fmt(d, tz, f) { // Utilities.formatDate 흉내(Asia/Seoul만)
  const k = kst(d.getTime()), p = n => String(n).padStart(2, '0');
  return f.replace('yyyy', k.getUTCFullYear()).replace('MM', p(k.getUTCMonth() + 1)).replace('dd', p(k.getUTCDate())).replace('HH', p(k.getUTCHours())).replace('mm', p(k.getUTCMinutes()));
}

const SRC = [ // 「시황-출처」 A2:M (A 원자재명 … M 사용)
  ['나프타', '', 'SunSirs', '882', '', '', '', '', '', '', '', '', 'Y'],
  ['프로필렌', '', 'SunSirs', '1', '', '', '', '', '', '', '', '', 'Y'],
  ['카바이드', '', 'SunSirs', '640', '', '', '', '', '', '', '', '', 'y'],
  ['철광석', '', 'SunSirs', '2', '', '', '', '', '', '', '', '', 'Y'],
  ['고철', '', 'SunSirs', '3', '', '', '', '', '', '', '', '', 'Y'],
  ['알루미늄', '', 'SunSirs', '4', '', '', '', '', '', '', '', '', 'Y'],
  ['원유(A)', '', 'SunSirs', '5', '', '', '', '', '', '', '', '', 'N'],
  [' 나프타 ', '', 'SunSirs', '882', '', '', '', '', '', '', '', '', 'Y'],
  ['', '', '', '', '', '', '', '', '', '', '', '', 'Y']
];
const CANDS = ['나프타', '프로필렌', '카바이드', '철광석', '고철', '알루미늄'];

(async () => {
  // ═════════════════════════ L그룹 ═════════════════════════
  console.log('── L그룹: lib/baseMaterial.js ──');
  check('L1 후보 = 「시황-출처」 사용=Y(대소문자 무관) 원자재명, 공백 제거·같은 이름 1번·순서 그대로, 사용=N(원유) 빠짐', J(bm.baseCandidates(SRC)) === J(CANDS), bm.baseCandidates(SRC));
  const RAW = [
    ['RM001', '고무', 'k', '활성', 1, '', '', ''],
    ['RM002', 'PVC', 'k', '활성', 1, '카바이드, 나프타', '수지', 'AI제안'],
    ['RM003', '알루미늄', 'k', '활성', 1, '', '금속', '해당 없음'],
    ['RM004', '철', 'k', '활성', 1, '', '', 'AI 실패'],
    ['RM005', '면', 'k', '비활성', 1, '', '', ''],
    ['', '이름만', 'k', '활성', 1],
    ['RM007', 'PP', 'k', '활성', 1],
    ['RM008', '펄프', 'k', '활성', 1, '펄프(침엽수)', '목재·천연물', '사람이 쓴 값']
  ];
  const tg = bm.pickBaseTargets(RAW);
  check('L2 대상 = 코드 있음·활성·H 빈칸 또는 "AI 실패"(2·5·8행) — AI제안·해당 없음·비활성·코드 없음·다른 값은 제외', J(tg.map(t => t.rowNumber)) === '[2,5,8]' && tg[1].prevStatus === 'AI 실패' && tg[2].code === 'RM007', tg);
  const pr = bm.basePrompt('폴리에틸렌', CANDS);
  check('L3 프롬프트: 원자재 이름 + 후보 목록 + 계열 5개 + 최대 2개·자기 자신 제외·JSON 규칙(회사 숫자 없음)', pr.includes('[원자재]\n폴리에틸렌') && pr.includes(CANDS.join(', ')) && pr.includes('수지, 용제·화학, 금속, 기초 화학품, 목재·천연물') && pr.includes('최대 2개') && pr.includes('자기 자신') && pr.includes('{"bases"'));
  const P = (t, n) => bm.parseBaseAnswer(t, n || '폴리에틸렌', CANDS);
  check('L4 정상 2개 → AI제안, 순서 그대로', J(P('{"bases":["나프타","프로필렌"],"family":"수지"}')) === J({ ok: true, status: 'AI제안', bases: ['나프타', '프로필렌'], family: '수지' }));
  check('L5 후보에 없는 이름(에틸렌)은 버림 → 나프타만', J(P('{"bases":["나프타","에틸렌"],"family":"수지"}').bases) === '["나프타"]');
  check('L6 3개 이상이면 앞 2개만 · 같은 이름(공백 차이 포함) 1번만', J(P('{"bases":["나프타"," 나 프타","프로필렌","고철"],"family":"수지"}').bases) === '["나프타","프로필렌"]');
  check('L7 자기 자신은 버림(알루미늄 → 알루미늄) → 남는 게 없으면 "해당 없음", 계열은 씀', J(P('{"bases":["알루미늄"],"family":"금속"}', '알루미늄')) === J({ ok: true, status: '해당 없음', bases: [], family: '금속' }));
  check('L8 빈 목록 [] → 해당 없음', P('{"bases":[],"family":"기초 화학품"}').status === '해당 없음');
  check('L9 ```json 감싸기·앞뒤 설명 있어도 읽음, bases가 "a, b" 글자여도 읽음', P('답:\n```json\n{"bases":"나프타, 프로필렌","family":"수지"}\n```').bases.length === 2);
  check('L10 계열이 5개 밖 → 실패(BAD_FAMILY) / JSON 아님 → 실패 / 빈 답 → 실패', P('{"bases":["나프타"],"family":"플라스틱"}').why === 'BAD_FAMILY' && P('나프타요').why === 'NOT_JSON' && P('').why === 'EMPTY' && P('{"bases":5,"family":"수지"}').why === 'BAD_BASES');
  check('L11 쓸 값 [F,G,H]: AI제안 "나프타, 프로필렌"|수지|AI제안 · 해당 없음 ""|금속|해당 없음 · 실패 ""|""|AI 실패',
    J(bm.baseWriteValues(P('{"bases":["나프타","프로필렌"],"family":"수지"}'))) === J(['나프타, 프로필렌', '수지', 'AI제안'])
    && J(bm.baseWriteValues(P('{"bases":[],"family":"금속"}'))) === J(['', '금속', '해당 없음']) && J(bm.baseWriteValues({ ok: false })) === J(['', '', 'AI 실패']));
  check('L12 실패 기록 키: baseMaterialSweepFails/{날짜}_{원자재코드} — 품목 쪽(materialSweepFails/{날짜}_id:{자재코드})과 컬렉션·키 모양이 다름',
    bm.BASE_FAIL_COLLECTION === 'baseMaterialSweepFails' && bm.baseFailDocId('2026-12-21', 'RM081') === '2026-12-21_RM081' && ms.sweepFailDocId('2026-12-21', rc.claimKey({ itemId: 'RM081' })) === '2026-12-21_id:RM081');
  check('L14 실패로 세지 않는 결과: deferred(시간 부족으로 다음 회차)·stale(그새 바뀜)·written·none — 하루 3번 한도를 쓰지 않음',
    ['deferred', 'stale', 'written', 'none'].every(st => !ms.isSweepFailure(st)) && ['ai_failed', 'lock_timeout', 'error'].every(ms.isSweepFailure));
  check('L13 H 값은 3가지(AI제안 / 해당 없음 / AI 실패) — "확정" 없음', J(Object.values(bm.BASE_STATUS)) === J(['AI제안', '해당 없음', 'AI 실패']) && !J(bm).includes('확정'));

  // ═════════════════════════ P그룹: Code.gs 복사본 ═════════════════════════
  console.log('── P그룹: Code.gs 복사본과 lib가 같은지 ──');
  const gctx = { JSON, String, Array, Object };
  vm.runInNewContext([extractConst('MP_BASE_HEAD_'), extractConst('MP_BASE_FAMILIES_'), extractConst('MP_BASE_STATUS_')].join('')
    + ['mpBaseText_', 'mpBaseKey_', 'mpBaseCandidates_', 'mpPickBaseTargets_', 'mpBasePrompt_', 'mpBaseParse_', 'mpBaseWriteValues_'].map(extractFn).join('\n')
    + '\nthis.__c = { MP_BASE_HEAD_, MP_BASE_FAMILIES_, MP_BASE_STATUS_, mpBaseCandidates_, mpPickBaseTargets_, mpBasePrompt_, mpBaseParse_, mpBaseWriteValues_ };', gctx);
  const G = gctx.__c;
  check('P1 머리글·계열·H 값 3가지 같음', J(G.MP_BASE_HEAD_) === J(bm.BASE_HEAD) && J(G.MP_BASE_FAMILIES_) === J(bm.BASE_FAMILIES) && J(G.MP_BASE_STATUS_) === J(bm.BASE_STATUS));
  check('P2 후보 목록·대상 고르기 결과 같음', J(G.mpBaseCandidates_(SRC)) === J(bm.baseCandidates(SRC)) && J(G.mpPickBaseTargets_(RAW)) === J(bm.pickBaseTargets(RAW)));
  check('P3 프롬프트 글자까지 같음(여러 이름)', ['폴리에틸렌', ' PVC ', '스테인리스'].every(n => G.mpBasePrompt_(n, CANDS) === bm.basePrompt(n, CANDS)));
  const answers = ['{"bases":["나프타","프로필렌"],"family":"수지"}', '{"bases":["나프타","에틸렌","고철"],"family":"수지"}', '{"bases":["알루미늄"],"family":"금속"}',
    '```json\n{"bases":"나프타, 프로필렌","family":"수지"}\n```', '{"bases":[],"family":"플라스틱"}', '그냥 글', '', null, '{"bases":5,"family":"수지"}'];
  check('P4 답 검사·쓸 값 결과 같음(9가지 답 × 2개 이름)', answers.every(a => ['폴리에틸렌', '알루미늄'].every(n =>
    J(G.mpBaseParse_(a, n, CANDS)) === J(bm.parseBaseAnswer(a, n, CANDS)) && J(G.mpBaseWriteValues_(G.mpBaseParse_(a, n, CANDS))) === J(bm.baseWriteValues(bm.parseBaseAnswer(a, n, CANDS))))));

  // ═════════════════════════ W그룹: index.js materialSweepTest ═════════════════════════
  console.log('── W그룹: index.js materialSweepTest(품목 + 원자재마스터) ──');
  const CURRENT = { client: null };
  require.cache[require.resolve('google-auth-library', { paths: [dir] })] = {
    id: 'gal-stub', filename: 'gal-stub', loaded: true,
    exports: { GoogleAuth: class { async getClient() { if (!CURRENT.client) throw new Error('실제 Google 접속 시도 차단'); return CURRENT.client; } } }
  };
  // 실제 Firestore처럼 undefined 값이 있으면 거부(2026-12-21 운영 오류 "Cannot use undefined as a Firestore value" 재현용)
  function assertNoUndefined(v, where) {
    if (v === undefined) throw new Error('Cannot use "undefined" as a Firestore value (' + where + ')');
    if (v && typeof v === 'object') Object.keys(v).forEach(k => assertNoUndefined(v[k], where + '.' + k));
  }
  function makeFakeFirestore() {
    const store = {};
    function docRef(col, id) {
      const key = col + '/' + id;
      return {
        _key: key,
        get: async () => ({ exists: key in store, data: () => store[key] && JSON.parse(JSON.stringify(store[key])) }),
        set: async d => { assertNoUndefined(d, key); store[key] = JSON.parse(JSON.stringify(d)); },
        delete: async () => { delete store[key]; }
      };
    }
    return {
      store,
      collection: n => ({ doc: id => docRef(n, id) }),
      runTransaction: async fn => {
        const ops = [];
        const tx = { get: r => r.get(), set: (r, d) => ops.push(() => r.set(d)), delete: r => ops.push(() => r.delete()), update: (r, d) => ops.push(() => r.set(d)) };
        const out = await fn(tx);
        for (const op of ops) await op();
        return out;
      }
    };
  }
  const HEADER = ['원자재코드', '원자재명(한글)', '수집키워드(직접 수정)', '상태', '등록일', '기초원료', '계열', '기초원료상태'];
  function makeSheets(o) {
    const st = { raw: o.raw.map(r => r.slice()), items: o.items.map(r => r.slice()), src: o.src || SRC, settings: o.settings || [], requests: [], hooks: {}, baseReads: 0 };
    const colIdx = c => c.charCodeAt(0) - 65;
    st.client = {
      request: async ({ url, method, data }) => {
        const u = decodeURIComponent(url);
        st.requests.push({ method: method || 'GET', url: u, data: data && JSON.parse(JSON.stringify(data)) });
        if (u.includes('values:batchGet')) {
          const ranges = u.split('?')[1].split('&').filter(p => p.startsWith('ranges=')).map(p => p.slice(7));
          return { data: { valueRanges: ranges.map(r => {
            if (r.startsWith('설정!')) return { values: st.settings };
            if (r === '원자재마스터!A1:H') { st.baseReads++; if (st.hooks.beforeBaseRead) st.hooks.beforeBaseRead(st); return { values: [(st.header || HEADER).slice(0, 8)].concat(st.raw.map(x => x.slice(0, 8))) }; }
            if (r === '원자재마스터!A1:I') { st.priceReads = (st.priceReads || 0) + 1; if (st.hooks.beforePriceRead) st.hooks.beforePriceRead(st); return { values: [st.header || HEADER].concat(st.raw) }; }
            if (r === '시황-출처!A2:M') return { values: st.src };
            throw new Error('unexpected batchGet range ' + r);
          }) } };
        }
        if ((!method || method === 'GET') && u.includes('?fields=sheets.properties')) return { data: { sheets: [{ properties: { sheetId: 0, title: '품목마스터' } }] } };
        if ((!method || method === 'GET') && u.includes('/values/원자재마스터!A2:E')) return { data: { values: st.raw.map(r => r.slice(0, 5)) } };
        if ((!method || method === 'GET') && u.includes('/values/품목마스터!A2:I')) return { data: { values: st.items } };
        if (method === 'POST' && u.endsWith('/values:batchUpdate')) {
          if (st.hooks.failBaseWrite && data.data.some(d => d.range.startsWith('원자재마스터!'))) throw new Error('쓰기 실패 흉내');
          data.data.forEach(d => {
            let m = d.range.match(/^품목마스터!([A-I])(\d+)$/);
            if (m) { const r = +m[2] - 2; while (st.items.length <= r) st.items.push([]); st.items[r][colIdx(m[1])] = d.values[0][0]; return; }
            m = d.range.match(/^원자재마스터!I(\d+)$/);
            if (m) { const r = +m[1] - 2; if (r < 0) { st.header = (st.header || HEADER).slice(); st.header[8] = d.values[0][0]; } else st.raw[r][8] = d.values[0][0]; return; }
            m = d.range.match(/^원자재마스터!F(\d+):H(\d+)$/);
            if (!m || m[1] !== m[2]) throw new Error('범위 이상 ' + d.range);
            const r = +m[1] - 2; d.values[0].forEach((v, k) => { st.raw[r][5 + k] = v; });
          });
          return { data: {} };
        }
        if (method === 'POST' && u.endsWith(':batchUpdate')) return { data: {} };
        throw new Error('unexpected request ' + method + ' ' + u);
      }
    };
    return st;
  }
  function makeEnv(o) {
    const fs_ = o.fs || makeFakeFirestore();
    const sh = makeSheets(o);
    if (o.header) sh.header = o.header;
    const env = { fs: fs_, sh, logs: [], ai: [], baseAi: [], priceAi: [] };
    const fakeFetch = async (url, init) => {
      const p = JSON.parse(init.body).messages[0].content;
      const item = (/\[품목명\]\n(.+)/.exec(p) || [])[1];
      const base = (/\[원자재\]\n(.+)/.exec(p) || [])[1];
      await sleep(5);
      if (p.includes('같은 물질의 시세를')) { // 2-마 시세 질문 — 답이 없으면 빈 목록(→ "없음")
        env.priceAi.push(base);
        const a = (o.priceAnswers || {})[base];
        if (a && a.fail) return { status: 500, json: async () => ({}) };
        return { status: 200, json: async () => ({ choices: [{ message: { content: a || '{"prices":[]}' } }] }) };
      }
      if (item) { env.ai.push(item); return { status: 200, json: async () => ({ choices: [{ message: { content: J({ materials: [{ isNew: false, korean: '고무', keyword: '고무' }] }) } }] }) }; }
      env.baseAi.push(base);
      const a = (o.baseAnswers || {})[base];
      if (!a || a.fail) return { status: 500, json: async () => ({}) };
      return { status: 200, json: async () => ({ choices: [{ message: { content: a } }] }) };
    };
    CURRENT.client = sh.client;
    const stubs = { '@google-cloud/firestore': { Firestore: class { constructor() { return fs_; } }, FieldValue: { serverTimestamp: () => 'TS' } } };
    const req = n => stubs[n] || require(n.startsWith('.') ? path.join(dir, n) : n);
    const mod = { exports: {} };
    const penv = { AI_PROVIDER: 'DEEPSEEK', DEEPSEEK_API_KEY: 'sk-TESTKEY-x', SUGGEST_PROXY_TOKEN: 'T'.repeat(64) };
    const ctx = { require: req, module: mod, exports: mod.exports, console: { log: s => env.logs.push(String(s)), error: s => env.logs.push(String(s)) },
      process: { env: penv }, Buffer, setTimeout, clearTimeout, Date, URL, TextEncoder, fetch: fakeFetch, AbortController };
    vm.runInNewContext(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), ctx);
    const res = out => ({ set() {}, status: c => ({ json: x => { out.httpStatus = c; Object.assign(out, x); }, send() { out.httpStatus = c; } }) });
    env.sweep = async body => { const out = {}; await mod.exports.materialSweepTest({ method: 'POST', headers: {}, body: body || {} }, res(out)); return out; };
    env.baseWrites = () => sh.requests.filter(q => q.url.endsWith('/values:batchUpdate') && q.data.data.some(d => /^원자재마스터!F/.test(d.range)));
    env.priceWrites = () => sh.requests.filter(q => q.url.endsWith('/values:batchUpdate') && q.data.data.some(d => /^원자재마스터!I/.test(d.range)));
    return env;
  }
  const ITEM_OK = ['A1', '고객', '기존품목', '박', '동부', '고무', '활성', 46000, ''];
  const R = (code, name, h, f, g) => [code, name, name, '활성', 46000, f || '', g || '', h || ''];
  const TODAY = ms.kstDateStr(Date.now());
  // VCI 방청제는 답이 없음 → 가짜 AI가 HTTP 500(응답 실패)
  const ANS3 = { '폴리에틸렌': '{"bases":["나프타","에틸렌"],"family":"수지"}', '알루미늄': '{"bases":["알루미늄"],"family":"금속"}' };

  let e, r;
  // 머리글 없음
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌')], header: HEADER.slice(0, 5), baseAnswers: ANS3 });
  r = await e.sweep();
  check('W1 F1~H1 머리글이 아직 없음(편집기 도구 전) → 원자재마스터 쪽은 아무것도 안 함(base.skipped=NO_HEADER), AI 0·쓰기 0', r.ok && r.base.skipped === 'NO_HEADER' && e.baseAi.length === 0 && e.baseWrites().length === 0, r.base);

  // 정상 3줄: AI제안 / 해당 없음 / AI 실패
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌'), R('RM002', 'PVC', 'AI제안', '카바이드, 나프타', '수지'), R('RM003', '알루미늄'), R('RM031', 'VCI 방청제')], baseAnswers: ANS3 });
  r = await e.sweep();
  const raw = e.sh.raw;
  check('W2 폴리에틸렌 → F=나프타(에틸렌은 후보에 없어 버림) G=수지 H=AI제안', J(raw[0].slice(5, 8)) === J(['나프타', '수지', 'AI제안']), raw[0]);
  check('W3 알루미늄 → F 빈칸 G=금속 H=해당 없음 · VCI 방청제(AI 응답 실패) → F·G 빈칸 H=AI 실패', J(raw[2].slice(5, 8)) === J(['', '금속', '해당 없음']) && J(raw[3].slice(5, 8)) === J(['', '', 'AI 실패']), [raw[2], raw[3]]);
  check('W4 이미 AI제안인 PVC는 AI에 안 묻고 그대로', !e.baseAi.includes('PVC') && J(raw[1].slice(5, 8)) === J(['카바이드, 나프타', '수지', 'AI제안']));
  check('W5 회차 요약: base = 대상 3·처리 3·결과 개수(written 1·none 1·ai_failed 1)', J(r.base.counts) === J({ written: 1, none: 1, ai_failed: 1 }) && r.base.targets === 3 && r.base.batch === 3, r.base);
  const bf = e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM031'];
  check('W6 실패 기록은 baseMaterialSweepFails/{오늘}_RM031 한 건(count 1, firstAtMs 있음) — materialSweepFails에는 안 씀', bf && bf.count === 1 && bf.firstAtMs > 0 && bf.code === 'RM031' && !Object.keys(e.fs.store).some(k => k.startsWith('materialSweepFails/')), Object.keys(e.fs.store));
  check('W7 원자재마스터 쓰기는 한 번에(batchUpdate 1회), 쓴 뒤 공용 잠금 풀림', e.baseWrites().length === 1 && !e.fs.store['writeLocks/rawMaterialMaster']);
  const hist = Object.keys(e.fs.store).filter(k => k.startsWith('sweepRuns/material_'));
  check('W8 품목 쪽 처리 줄이 0이어도 원자재마스터 쪽 처리가 있으면 회차 기록 1건(baseRows 3줄)', hist.length === 1 && e.fs.store[hist[0]].baseRows.length === 3, hist);

  // 같은 실패가 또 나면: 시트는 안 건드리고 횟수만 +1, 첫 실패 시각 그대로
  const fsKeep = e.fs, firstAt = bf.firstAtMs;
  const e2 = makeEnv({ fs: fsKeep, items: [ITEM_OK], raw: e.sh.raw, baseAnswers: ANS3 });
  r = await e2.sweep();
  const bf2 = fsKeep.store['baseMaterialSweepFails/' + TODAY + '_RM031'];
  check('W9 다음 회차: AI 실패 줄(RM031)만 다시 물음 — 또 실패하면 시트 쓰기 없음, count 2, firstAtMs 그대로', J(e2.baseAi) === '["VCI 방청제"]' && e2.baseWrites().length === 0 && bf2.count === 2 && bf2.firstAtMs === firstAt, { ai: e2.baseAi, bf2 });

  // 10줄 분리
  {
    const items = [ITEM_OK]; for (let i = 0; i < 12; i++) items.push(['T' + i, '고객', '품목' + i, '', '', '', '', '', '']);
    const rawN = []; const ans = {}; for (let i = 0; i < 12; i++) { rawN.push(R('RM1' + String(i).padStart(2, '0'), '원자재' + i)); ans['원자재' + i] = '{"bases":["나프타"],"family":"수지"}'; }
    e = makeEnv({ items, raw: rawN, baseAnswers: ans });
    r = await e.sweep();
    check('W10 품목 F 빈칸 12줄 + 원자재 12줄 → 품목 10줄(남음 2) + 원자재 별도 10줄(남음 2) — 서로 한도를 나눠 쓰지 않음',
      r.batch === 10 && r.remaining === 2 && e.ai.length === 10 && r.base.batch === 10 && r.base.remaining === 2 && e.baseAi.length === 10 && e.sh.raw[9][7] === 'AI제안' && e.sh.raw[10][7] === '', { item: [r.batch, r.remaining], base: r.base });
    e = makeEnv({ items, raw: rawN, baseAnswers: ans, settings: [['원자재점검1회처리한도', 3, '']] });
    r = await e.sweep();
    check('W11 같은 설정 「원자재점검1회처리한도」=3 → 품목 3줄 + 원자재 3줄', r.batch === 3 && r.base.batch === 3 && r.base.remaining === 9 && e.baseAi.length === 3, r.base);
  }

  // 하루 실패 한도 — 키가 따로라 서로 영향 없음
  {
    const fsF = makeFakeFirestore();
    fsF.store['baseMaterialSweepFails/' + TODAY + '_RM031'] = { count: 3 };
    fsF.store['materialSweepFails/' + TODAY + '_id:RM001'] = { count: 3 }; // 품목 쪽 기록(키 모양이 다름)
    e = makeEnv({ fs: fsF, items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌'), R('RM031', 'VCI 방청제', 'AI 실패')], baseAnswers: ANS3 });
    r = await e.sweep();
    check('W12 RM031은 오늘 3번 실패 → 건너뜀(skippedFailLimit 1) · RM001은 품목 쪽 기록 이름이 겹쳐 보여도 영향 없이 처리', r.base.skippedFailLimit === 1 && J(e.baseAi) === '["폴리에틸렌"]' && e.sh.raw[0][7] === 'AI제안', { base: r.base, ai: e.baseAi });
    const fsY = makeFakeFirestore(); fsY.store['baseMaterialSweepFails/2000-01-01_RM031'] = { count: 9 };
    e = makeEnv({ fs: fsY, items: [ITEM_OK], raw: [R('RM031', 'VCI 방청제', 'AI 실패')], baseAnswers: { 'VCI 방청제': '{"bases":[],"family":"기초 화학품"}' } });
    r = await e.sweep();
    check('W13 다른 날짜의 실패 기록은 세지 않음 → 다시 묻고 이번엔 해당 없음으로 씀', r.base.batch === 1 && e.sh.raw[0][7] === '해당 없음', r.base);
  }

  // 재확인(stale)
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌'), R('RM003', '알루미늄')], baseAnswers: ANS3 });
  e.sh.hooks.beforeBaseRead = st => { if (st.baseReads === 2) { st.raw[0][5] = '나프타'; st.raw[0][7] = 'AI제안'; st.raw[1][1] = '알루미늄합금'; } };
  r = await e.sweep();
  const st1 = r.base.counts;
  check('W14 AI에 묻는 사이 사람이 H를 채움(RM001)·이름을 바꿈(RM003) → 둘 다 stale, 사람이 쓴 값 그대로', J(st1) === J({ stale: 2 }) && e.sh.raw[0][7] === 'AI제안' && e.sh.raw[1][7] === '' && e.baseWrites().length === 0, { st1, raw: e.sh.raw });

  // 공용 잠금을 못 잡음
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌')], baseAnswers: ANS3 });
  e.fs.store['writeLocks/rawMaterialMaster'] = { lockedAt: new Date(Date.now() + 60000).toISOString(), holderId: 'app' };
  r = await e.sweep();
  check('W15 원자재마스터 공용 잠금을 10초 안에 못 잡음 → lock_timeout, 시트 안 씀, 실패 1회로 셈, 앱 잠금은 그대로', J(r.base.counts) === J({ lock_timeout: 1 }) && e.sh.raw[0][7] === '' && e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM001'].count === 1 && e.fs.store['writeLocks/rawMaterialMaster'].holderId === 'app', r.base);

  // 시트 쓰기 실패
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌')], baseAnswers: ANS3 });
  e.sh.hooks.failBaseWrite = true;
  r = await e.sweep();
  check('W16 원자재마스터 쓰기 실패 → error로 세고(하루 한도로 비용 제한), 품목 쪽 결과·응답은 정상(200), 잠금 풀림', r.ok && r.httpStatus === 200 && J(r.base.counts) === J({ error: 1 }) && e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM001'].count === 1 && !e.fs.store['writeLocks/rawMaterialMaster'], r.base);

  // 시험 모드
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌'), R('RM031', 'VCI 방청제', 'AI 실패')], baseAnswers: ANS3 });
  r = await e.sweep({ dryRun: true });
  check('W17 시험 모드(dryRun): 원자재마스터 대상 2줄 목록만 — AI 0·시트 쓰기 0·Firestore 0', r.ok && J(r.base.rows.map(x => x.code)) === '["RM001","RM031"]' && e.baseAi.length === 0 && e.baseWrites().length === 0 && Object.keys(e.fs.store).length === 0, r.base);

  // 품목 쪽 실패 기록에 firstAtMs
  {
    const fsI = makeFakeFirestore();
    makeEnv({ fs: fsI, items: [ITEM_OK, ['TEST-003', '고객', '테스트 품목', '', '', '', '', '', '']], raw: [R('RM002', 'PVC', 'AI제안', '카바이드', '수지')], baseAnswers: {} }); // 가짜 시트 연결만
    // 품목 AI 실패 흉내: DEEPSEEK 키를 비우면 NO_API_KEY로 ai_failed
    const mod2 = { exports: {} };
    const ctx2 = { require: n => n === '@google-cloud/firestore' ? { Firestore: class { constructor() { return fsI; } }, FieldValue: { serverTimestamp: () => 'TS' } } : require(n.startsWith('.') ? path.join(dir, n) : n),
      module: mod2, exports: mod2.exports, console: { log() {}, error() {} }, process: { env: { AI_PROVIDER: 'DEEPSEEK', DEEPSEEK_API_KEY: '' } }, Buffer, setTimeout, clearTimeout, Date, URL, TextEncoder, fetch: async () => { throw new Error('no'); }, AbortController };
    vm.runInNewContext(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), ctx2);
    const out = {}; await mod2.exports.materialSweepTest({ method: 'POST', headers: {}, body: {} }, { set() {}, status: c => ({ json: x => { out.httpStatus = c; Object.assign(out, x); } }) });
    const d = fsI.store['materialSweepFails/' + TODAY + '_id:TEST-003'];
    check('W18 품목 쪽 실패 기록에도 firstAtMs(그날 첫 실패 시각)가 생김 — 하루 요약 메일이 씀', d && d.count === 1 && d.firstAtMs > 0 && d.lastStatus === 'ai_failed', d);
  }
  // 회차 끝 표시(lastRun 저장) — 운영 첫 회차(12/21 11:47)에서 실패했던 것
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM002', 'PVC', 'AI제안', '카바이드', '수지')], baseAnswers: {} });
  r = await e.sweep();
  let run = e.fs.store['sweepRuns/material'];
  check('W20 할 일 없음(원자재 대상 0) → 회차 끝 표시 성공(running=false), lastRun.base에 undefined 없이 저장, 끝 표시 실패 로그 없음',
    run && run.running === false && run.lastRun.base.targets === 0 && !('skipped' in run.lastRun.base) && !e.logs.some(l => l.includes('회차 끝 표시 실패')), { run, logs: e.logs.filter(l => l.includes('실패')) });
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌')], header: HEADER.slice(0, 5), baseAnswers: {} });
  r = await e.sweep();
  run = e.fs.store['sweepRuns/material'];
  check('W21 머리글 없음(NO_HEADER) → lastRun.base = {skipped:"NO_HEADER"}만, 회차 끝 표시 성공', run && run.running === false && J(run.lastRun.base) === J({ skipped: 'NO_HEADER' }), run && run.lastRun);
  e = makeEnv({ items: [ITEM_OK], raw: [R('RM001', '폴리에틸렌'), R('RM031', 'VCI 방청제')], baseAnswers: ANS3 });
  r = await e.sweep();
  const hk = Object.keys(e.fs.store).filter(k => k.startsWith('sweepRuns/material_'));
  check('W22 원자재 처리가 있는 회차 → 회차 기록(material_…)과 끝 표시 둘 다 저장 성공', hk.length === 1 && e.fs.store['sweepRuns/material'].running === false && !e.logs.some(l => l.includes('기록 실패') || l.includes('끝 표시 실패')), { hk, logs: e.logs.filter(l => l.includes('실패')) });
  check('W19 로그에 AI 키 없음', !e.logs.some(l => l.includes('sk-TESTKEY')));

  // ═════════════════════════ D그룹: 하루 요약 메일 ═════════════════════════
  console.log('── D그룹: Code.gs mpAiFailDigest_ ──');
  const NOW = Date.UTC(2026, 11, 21, 17, 6); // 서울 12/22 02:06
  const YDAY = '2026-12-21';
  function makeDigest(o) {
    const env = { mails: [], fetched: [], props: Object.assign({}, o.props || {}), logs: [] };
    const sheets = {
      '품목마스터': [['MP자재코드', '고객사', '품목명', '담당', '팀', '주요원자재']].concat(o.items || []),
      '원자재마스터': [HEADER].concat(o.raw || []),
      '시황-출처': [['원자재명']].concat(SRC)
    };
    const ctx = {
      JSON, String, Number, Object, Array, Math, Date, encodeURIComponent,
      Logger: { log: s => env.logs.push(String(s)) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => env.props[k] === undefined ? null : env.props[k], setProperty: (k, v) => { env.props[k] = v; } }) },
      Utilities: { formatDate: fmt },
      ScriptApp: { getOAuthToken: () => 'TOKEN' },
      MailApp: { sendEmail: (to, subj, body, opt) => { if (o.mailFail && env.mails.length === 0 && !env.failedOnce) { env.failedOnce = true; throw new Error('메일 한도'); } env.mails.push({ to, subj, body, opt }); } },
      UrlFetchApp: { fetchAll: reqs => reqs.map(q => {
        env.fetched.push(q.url);
        if (o.fsError) return { getResponseCode: () => 500, getContentText: () => '' };
        const id = decodeURIComponent(q.url.split('/documents/')[1].split('/').slice(1).join('/'));
        const col = q.url.split('/documents/')[1].split('/')[0];
        const doc = (o.docs || {})[col + '/' + id];
        if (!doc) return { getResponseCode: () => 404, getContentText: () => '{}' };
        const fields = {}; if (doc.firstAtMs) fields.firstAtMs = { integerValue: String(doc.firstAtMs) };
        return { getResponseCode: () => 200, getContentText: () => J({ fields }) };
      }) },
      getSS_: () => ({ getSheetByName: n => sheets[n] ? ({ getDataRange: () => ({ getValues: () => sheets[n].map(r => r.slice()) }) }) : null })
    };
    if (o.noSrc) delete sheets['시황-출처'];
    vm.runInNewContext(extractConst('ADMIN_EMAIL') + extractConst('GCP_PROJECT_ID') + extractConst('MP_BASE_STATUS_') + extractConst('MP_AIFAIL_DAY_PROP_') + extractConst('MP_AIFAIL_MAX_') + extractConst('MP_SRC_SHEET_')
      + ['mpBaseText_', 'mpBaseKey_', 'mpAiFailDigest_', 'mpAiFailOld_'].map(extractFn).join('\n') + '\nthis.__d = mpAiFailDigest_;', ctx);
    env.run = () => ctx.__d(NOW);
    return env;
  }
  const H25 = NOW - 25 * 3600000, H3 = NOW - 3 * 3600000;
  let d = makeDigest({ items: [ITEM_OK], raw: [R('RM002', 'PVC', 'AI제안', '카바이드', '수지')] });
  let out = d.run();
  check('D1 AI 실패 줄 0개 → 메일 안 보냄(Firestore도 안 읽음), 오늘 확인 표시는 남김', d.mails.length === 0 && d.fetched.length === 0 && out.sent === false && d.props.MP_AIFAIL_MAIL_DAY === '2026-12-22', out);
  const ITEMS_F = [ITEM_OK, ['B100', '고객', '방청비닐', '', '', '', '활성'], ['B200', '고객', '장갑', '', '', '', '활성'], ['B100', '고객', '방청비닐 중복', '', '', '', '활성']];
  const RAW_F = [R('RM031', 'VCI 방청제', 'AI 실패'), R('RM040', '실리카겔', 'AI 실패'), R('RM050', '면', 'AI 실패'), R('RM003', '알루미늄', '해당 없음', '', '금속')];
  const DOCS = {
    ['materialSweepFails/' + YDAY + '_id:B100']: { firstAtMs: H25 },   // 25시간 전부터 → 셈
    ['materialSweepFails/' + YDAY + '_id:B200']: { firstAtMs: H3 },    // 3시간 전 → 아직 안 셈
    ['baseMaterialSweepFails/' + YDAY + '_RM031']: { firstAtMs: H25 }, // 셈
    ['baseMaterialSweepFails/' + YDAY + '_RM040']: {}                  // 첫 시각 없는 옛 기록 → 어제 0시(26시간 전)로 봄 → 셈
    // RM050: 어제 기록 없음 → 안 셈
  };
  d = makeDigest({ items: ITEMS_F, raw: RAW_F, docs: DOCS });
  out = d.run();
  check('D2 하루 넘게 남은 줄 = 주원자재 1(B100) + 기초 원료 2(RM031·RM040) → 합산 3개, 메일 1통', d.mails.length === 1 && out.items === 1 && out.bases === 2, { out, mails: d.mails.map(m => m.subj) });
  check('D3 메일 제목 = "AI 실패가 하루 넘게 남은 줄 3개 (주원자재 1개 · 기초 원료 2개)", 받는 사람 = 관리자 메일', d.mails[0] && d.mails[0].subj === '[MRO 워크허브] AI 실패가 하루 넘게 남은 줄 3개 (주원자재 1개 · 기초 원료 2개)' && d.mails[0].to === 'jhjoo@nkmro.com', d.mails[0]);
  check('D4 본문에 줄 이름이 들어가고, 3시간 된 줄(장갑)·어제 기록 없는 줄(면)·해당 없음(알루미늄)은 안 들어감', /방청비닐 \(B100\)/.test(d.mails[0].body) && /VCI 방청제 \(RM031\)/.test(d.mails[0].body) && /실리카겔 \(RM040\)/.test(d.mails[0].body) && !/장갑|면 \(RM050\)|알루미늄/.test(d.mails[0].body));
  check('D5 같은 자재코드가 두 줄이면 첫 줄만(Cloud Run 15분 점검 대상과 같은 조건) — B100 문서는 1번만 읽음', d.fetched.filter(u => u.includes('B100')).length === 1);
  const want = 'materialSweepFails/' + encodeURIComponent(YDAY + '_' + rc.claimKey({ itemId: 'B100' }));
  check('D6 읽는 문서 이름이 Cloud Run이 쓰는 이름과 같음(어제 날짜_id:자재코드, baseMaterialSweepFails는 어제_원자재코드)', d.fetched.some(u => u.endsWith(want)) && d.fetched.some(u => u.endsWith('baseMaterialSweepFails/' + encodeURIComponent(YDAY + '_RM031'))), d.fetched.slice(0, 3));
  out = d.run();
  check('D7 같은 날 두 번째 실행(시세 수집 재시도 등) → 건너뜀, 메일 추가 없음', out.skipped === 'DONE_TODAY' && d.mails.length === 1);
  d = makeDigest({ items: ITEMS_F, raw: RAW_F, docs: DOCS, fsError: true });
  out = d.run();
  check('D8 Firestore를 못 읽음 → 메일 없음, 오늘 확인 표시도 안 남김(다음 실행에서 다시)', d.mails.length === 0 && out.error && !d.props.MP_AIFAIL_MAIL_DAY, out);
  d = makeDigest({ items: [ITEMS_F[0], ITEMS_F[2]], raw: [RAW_F[2]], docs: DOCS });
  out = d.run();
  check('D9 실패 줄은 있지만 하루가 안 됨(장갑 3시간, 면 기록 없음) → 0개, 메일 안 보냄', d.mails.length === 0 && out.sent === false && out.items === 0 && out.bases === 0, out);
  const cmp = extractFn('collectMarketPrices');
  check('D10 collectMarketPrices 끝에서 try 안에 mpAiFailDigest_ 호출(오류가 나도 시세 수집엔 영향 없음)', /try \{ mpAiFailDigest_\(\); \} catch \(e\)/.test(cmp) && cmp.lastIndexOf('mpAiFailDigest_') > cmp.lastIndexOf('MailApp.sendEmail'));
  // 비활성 품목
  d = makeDigest({ items: [ITEM_OK, ['B300', '고객', '단종 품목', '', '', '', '비활성'], ['B400', '고객', '상태 빈칸 품목', '', '', '', '']],
    docs: { ['materialSweepFails/' + YDAY + '_id:B300']: { firstAtMs: H25 }, ['materialSweepFails/' + YDAY + '_id:B400']: { firstAtMs: H25 } } });
  out = d.run();
  check('D11 F 빈칸·하루 넘은 실패 기록이 있어도 G(상태)가 활성이 아닌 품목(비활성·빈칸)은 세지 않음 → 메일 없음, Firestore도 안 읽음', d.mails.length === 0 && out.items === 0 && d.fetched.length === 0, { out, fetched: d.fetched });
  d = makeDigest({ items: [ITEM_OK, ['B300', '고객', '단종 품목', '', '', '', '비활성'], ['B100', '고객', '방청비닐', '', '', '', '활성']],
    docs: { ['materialSweepFails/' + YDAY + '_id:B300']: { firstAtMs: H25 }, ['materialSweepFails/' + YDAY + '_id:B100']: { firstAtMs: H25 } } });
  out = d.run();
  check('D12 활성·비활성이 섞이면 활성(B100)만 → 1개', d.mails.length === 1 && out.items === 1 && /방청비닐/.test(d.mails[0].body) && !/단종/.test(d.mails[0].body), out);
  // 메일 실패
  d = makeDigest({ items: ITEMS_F, raw: RAW_F, docs: DOCS, mailFail: true });
  out = d.run();
  check('D13 메일 보내기 실패 → "오늘 확인함" 표시를 안 남김', out.sent === false && out.error && !d.props.MP_AIFAIL_MAIL_DAY && d.mails.length === 0, { out, props: d.props });
  out = d.run();
  check('D14 같은 날 다음 실행(시세 수집 재시도 등) → 다시 보내고, 보낸 뒤에야 표시를 남김', out.sent === true && d.mails.length === 1 && d.props.MP_AIFAIL_MAIL_DAY === '2026-12-22', { out, props: d.props });
  // 시세 수집이 실패해도 요약이 도는지 — collectMarketPrices를 그대로 실행
  function runCollect(hour, ssThrows) {
    const env = { digest: 0, triggers: 0, mails: [], props: {} };
    const ctx = {
      JSON, String, Number, Object, Array, Math, Date,
      Logger: { log() {} },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => env.props[k] === undefined ? null : env.props[k], setProperty: (k, v) => { env.props[k] = v; }, deleteProperty: k => { delete env.props[k]; } }) },
      Utilities: { formatDate: (dt, tz, f) => f === 'H' ? String(hour) : '12-22 0' + hour + ':06' },
      ScriptApp: { newTrigger: () => ({ timeBased: () => ({ after: () => ({ create: () => { env.triggers++; return { getUniqueId: () => 'T' }; } }) }) }) },
      MailApp: { sendEmail: (to, subj) => env.mails.push(subj) },
      getSS_: () => { if (ssThrows) throw new Error('시트 열기 실패 흉내'); return { getSheetByName: () => null }; },
      mpClearRetry_: () => {},
      mpAiFailDigest_: () => { env.digest++; },
      mpEnsureSettings_: () => [], mpHours_: () => ({ price: 2, report: 6, note: '' }), installPriceCollectionTrigger: () => { env.props.MP_PRICE_TRIGGER_HOUR = '2'; } // 2026-12-23 4-나
    };
    vm.runInNewContext(['ADMIN_EMAIL', 'MP_SRC_SHEET_', 'MP_PRICE_SHEET_', 'MP_RETRY_PROP_', 'MP_LAST_PROP_', 'MP_RUNNING_PROP_', 'MP_PRICE_HOUR_DEFAULT_', 'MP_REPORT_HOUR_DEFAULT_', 'MP_TRIGGER_HOUR_PROP_'] /* 2026-12-23 4-나: 고정 5시 → 설정 시각 */.map(extractConst).join('') + cmp + '\nthis.__r = collectMarketPrices;', ctx);
    env.ctx = ctx;
    return env;
  }
  let cr = runCollect(2, true); cr.ctx.__r();
  check('D15 [시세 수집 실패 · 2시] 시트 오류로 수집 실패 → 1시간 뒤 재시도 예약 + 요약 확인은 그대로 1번 돎', cr.triggers === 1 && cr.digest === 1 && cr.mails.length === 0, cr);
  cr = runCollect(5, true); cr.ctx.__r();
  check('D16 [시세 수집 끝내 실패 · 5시] 실패 메일 + 요약 확인도 돎(수집 실패와 상관없이)', cr.triggers === 0 && cr.mails.length === 1 && /시세 수집 실패/.test(cr.mails[0]) && cr.digest === 1, cr);
  cr = runCollect(2, false); cr.props = {}; cr.ctx.__r();
  check('D17 [시세 수집 정상 흐름] 끝에서 요약 확인 1번', cr.digest === 1, cr);
  cr = runCollect(2, false); cr.props.MP_RUNNING_SINCE = String(Date.now() - 60000); cr.ctx.__r();
  check('D18 [이미 진행 중이라 건너뜀] 이 실행은 요약도 안 돎(진행 중인 실행이 돎 — 함수를 일찍 끝내는 곳은 여기 하나)', cr.digest === 0 && cr.triggers === 0, cr);

  // ═════════════════════════ F그룹: 편집기 도구 ═════════════════════════
  console.log('── F그룹: Code.gs mpFillBaseMaterials ──');
  function makeFill(o) {
    const env = { raw: [o.head || ['원자재코드', '원자재명(한글)', '수집키워드(직접 수정)', '상태', '등록일', '', '', '']].concat(o.raw.map(r => r.slice())), logs: [], reads: 0, fsLock: [], prompts: [] };
    const rawSheet = {
      getRange: (r, c, nr, nc) => ({
        getValues: () => [env.raw[r - 1].slice(c - 1, c - 1 + nc).map(v => v === undefined ? '' : v)],
        setValues: v => { for (let k = 0; k < nc; k++) env.raw[r - 1][c - 1 + k] = v[0][k]; return { setFontWeight() {} }; }
      }),
      getDataRange: () => ({ getValues: () => { env.reads++; if (o.beforeRead) o.beforeRead(env); return env.raw.map(r => { const x = r.slice(); while (x.length < 8) x.push(''); return x; }); } })
    };
    const srcSheet = { getLastRow: () => SRC.length + 1, getRange: () => ({ getValues: () => SRC.map(r => r.slice()) }) };
    const ctx = {
      JSON, String, Number, Object, Array, Math, Date,
      Logger: { log: s => env.logs.push(String(s)) }, console: { log() {}, error() {} },
      Utilities: { getUuid: () => 'U' },
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
      acquireRawMaterialFsLock_: () => { env.fsLock.push('acq'); return o.fsLock || 'acquired'; },
      releaseRawMaterialFsLock_: () => env.fsLock.push('rel'),
      callAIBatch_: prompts => { env.prompts = prompts; return { texts: prompts.map(p => (o.answers || {})[/\[원자재\]\n(.+)/.exec(p)[1]] || null), processedCount: prompts.length }; },
      getSS_: () => ({ getSheetByName: n => n === '원자재마스터' ? rawSheet : srcSheet })
    };
    vm.runInNewContext(extractConst('MP_SRC_SHEET_') + extractConst('MP_BASE_HEAD_') + extractConst('MP_BASE_FAMILIES_') + extractConst('MP_BASE_STATUS_')
      + ['mpBaseText_', 'mpBaseKey_', 'mpBaseCandidates_', 'mpPickBaseTargets_', 'mpPickBaseNoneTargets_', 'mpBasePrompt_', 'mpBaseParse_', 'mpBaseWriteValues_', 'mpFillBaseMaterials', 'mpRefillBaseNone', 'mpFillBase_'].map(extractFn).join('\n')
      + '\nthis.__f = mpFillBaseMaterials; this.__n = mpRefillBaseNone;', ctx);
    env.run = () => ctx.__f();
    env.runNone = () => ctx.__n();
    return env;
  }
  const F_RAW = [R('RM001', '폴리에틸렌').slice(0, 5), R('RM003', '알루미늄').slice(0, 5), R('RM031', 'VCI 방청제').slice(0, 5), ['RM005', '면', '면', '비활성', 1]];
  let f = makeFill({ raw: F_RAW, answers: { '폴리에틸렌': '{"bases":["나프타","프로필렌"],"family":"수지"}', '알루미늄': '{"bases":["알루미늄"],"family":"금속"}' } });
  f.run();
  check('F1 머리글이 비어 있으면 F1~H1 = 기초원료 / 계열 / 기초원료상태', J(f.raw[0].slice(5, 8)) === J(bm.BASE_HEAD), f.raw[0]);
  check('F2 활성 3줄만 AI에 물음(비활성 면 제외) → AI제안·해당 없음·AI 실패로 씀', f.prompts.length === 3 && J(f.raw[1].slice(5, 8)) === J(['나프타, 프로필렌', '수지', 'AI제안']) && J(f.raw[2].slice(5, 8)) === J(['', '금속', '해당 없음']) && J(f.raw[3].slice(5, 8)) === J(['', '', 'AI 실패']) && f.raw[4][7] === undefined, f.raw);
  check('F3 실행 기록: 개수 요약 + 해당 없음 목록 + AI 실패 목록, 공용 잠금 잡고 풀었음', f.logs.some(l => l.includes('AI제안 1 · 해당 없음 1 · AI 실패 1 · 건너뜀(그새 바뀜) 0')) && f.logs.some(l => l.startsWith('해당 없음: RM003 알루미늄(금속)')) && f.logs.some(l => l.startsWith('AI 실패') && l.includes('RM031')) && J(f.fsLock) === '["acq","rel"]', f.logs);
  f = makeFill({ raw: f.raw.slice(1), head: f.raw[0], answers: { 'VCI 방청제': '{"bases":[],"family":"기초 화학품"}' } });
  f.run();
  check('F4 다시 실행 → AI 실패 줄(RM031)만 다시 물음, AI제안·해당 없음 줄은 그대로', f.prompts.length === 1 && f.raw[3][7] === '해당 없음' && f.raw[1][7] === 'AI제안');
  f = makeFill({ raw: F_RAW, head: ['원자재코드', '원자재명(한글)', '수집키워드(직접 수정)', '상태', '등록일', '메모', '', ''] });
  f.run();
  check('F5 F1~H1에 다른 값이 있으면 멈춤 — AI 0회, 아무것도 안 씀', f.prompts.length === 0 && f.raw[0][5] === '메모' && f.logs.some(l => l.startsWith('멈춤: 원자재마스터 F1~H1')));
  f = makeFill({ raw: F_RAW, answers: { '폴리에틸렌': '{"bases":["나프타"],"family":"수지"}' }, beforeRead: env => { if (env.reads === 2) { env.raw[1][7] = 'AI제안'; env.raw[1][5] = '사람값'; } } });
  f.run();
  check('F6 AI에 묻는 사이 사람이 H를 채운 줄은 건너뜀(사람 값 그대로)', f.raw[1][5] === '사람값' && f.logs.some(l => l.includes('건너뜀(그새 바뀜) 1')), f.logs);
  f = makeFill({ raw: F_RAW, fsLock: 'timeout' });
  f.run();
  check('F7 공용 잠금을 못 잡으면 멈춤(아무것도 안 씀)', !f.raw[1][7] && !f.raw[2][7] && f.logs.some(l => l.includes('공용 잠금을 10초 안에 못 잡음')), f.logs);

  // 2-라(12/22): "해당 없음" 줄만 다시 묻기
  const N_RAW = [R('RM003', '알루미늄', '해당 없음', '', '금속').slice(0, 8), R('RM058', '페놀수지', '해당 없음', '', '수지').slice(0, 8), R('RM001', '고무', 'AI제안', '부타디엔', '수지').slice(0, 8), R('RM031', 'VCI 방청제', 'AI 실패').slice(0, 8)];
  f = makeFill({ raw: N_RAW, head: HEADER, answers: { '페놀수지': '{"bases":["나프타"],"family":"수지"}', '알루미늄': '{"bases":[],"family":"금속"}' } });
  f.runNone();
  check('F8 mpRefillBaseNone: H="해당 없음" 2줄만 다시 물음(AI제안·AI 실패 줄은 안 물음) → 후보에 있으면 AI제안으로 바뀜, 없으면 해당 없음 그대로',
    f.prompts.length === 2 && f.raw[2][7] === 'AI제안' && f.raw[2][5] === '나프타' && f.raw[1][7] === '해당 없음' && f.raw[3][5] === '부타디엔' && f.raw[4][7] === 'AI 실패'
    && f.logs.some(l => l.startsWith('기초 원료 다시 묻기("해당 없음" 줄): 대상 2줄')), { raw: f.raw.slice(1), logs: f.logs });
  f = makeFill({ raw: N_RAW, head: HEADER, answers: { '알루미늄': '{"bases":[],"family":"금속"}', '페놀수지': '{"bases":[],"family":"수지"}' }, beforeRead: env => { if (env.reads === 2) { env.raw[1][7] = '사람이 고침'; } } });
  f.runNone();
  check('F9 다시 묻는 사이 사람이 H를 고친 줄(알루미늄)은 건너뜀', f.raw[1][7] === '사람이 고침' && f.logs.some(l => l.includes('건너뜀(그새 바뀜) 1')), f.logs);
  f = makeFill({ raw: [R('RM001', '고무', 'AI제안', '부타디엔', '수지').slice(0, 8)], head: HEADER });
  f.runNone();
  check('F10 "해당 없음" 줄이 없으면 AI 0회, "할 일 없음" 기록', f.prompts.length === 0 && f.logs.some(l => l.includes('H가 "해당 없음"인 활성 원자재가 없습니다')));

  // ═════════════════════════ M그룹: 2-마 시세 칸(원자재마스터 I열) ═════════════════════════
  console.log('── M그룹: lib/priceName.js + index.js 시세 칸 + 요약 메일 ──');
  const PN = pn.priceNames(SRC);
  check('M1 시세 이름: 후보(AI용) = 사용=Y만(기초 원료 후보와 같음) · 전체(같은 이름 찾기·이름 검사용)에는 사용=N(원유(A))도 들어감',
    J(PN.candidates) === J(CANDS) && PN.all['원유(A)'] === '원유(A)' && PN.all['나프타'] === '나프타', PN);
  const PRAW = [
    [...R('RM003', '알루미늄'), ''],            // 같은 이름 있음 → AI 없이
    [...R('RM008', '폴리에틸렌'), ''],          // AI
    [...R('RM031', 'VCI 방청제'), 'AI 실패'],   // AI 다시
    [...R('RM001', '고무'), '천연고무'],        // 사람이 고친 값 → 안 건드림
    [...R('RM060', ' 원유(A) '), ''],          // 같은 이름(사용=N) → 그 이름 그대로
    ['RM005', '면', '면', '비활성', 46000, '', '', '', ''], // 비활성 → 제외
    ['', '이름만', '', '활성', 46000, '', '', '', '']];      // 코드 없음 → 제외
  const PT = pn.pickPriceTargets(PRAW, PN);
  check('M2 대상 = 코드 있음·활성·I가 빈칸/AI 실패 → 알루미늄·폴리에틸렌·VCI·원유(A) 4줄, 같은 이름은 direct(공백 무시, 시트 이름 그대로)',
    J(PT.map(t => [t.code, t.direct])) === J([['RM003', '알루미늄'], ['RM008', ''], ['RM031', ''], ['RM060', '원유(A)']]) && PT[2].prevValue === 'AI 실패' && PT[1].rowNumber === 3, PT);
  const pp = pn.pricePrompt('폴리에틸렌', CANDS);
  check('M3 질문 = 원자재 이름 + 후보 목록 + 같은 물질만·원료 제외·최대 2개·JSON 규칙(회사 숫자 없음), 기초 원료 질문과 글자가 다름',
    pp.includes('[원자재]\n폴리에틸렌') && pp.includes(CANDS.join(', ')) && pp.includes('같은 물질의 시세를') && pp.includes('원료·중간재처럼 다른 물질은 고르지 않습니다') && pp.includes('최대 2개') && !/\d{3,}/.test(pp) && pp !== bm.basePrompt('폴리에틸렌', CANDS));
  const PA = s => pn.parsePriceAnswer(s, CANDS);
  check('M4 답 검사: 후보 밖 버림·같은 이름 1번·앞 2개·공백 무시(후보 글자로)·문자열 목록도 됨·[] = 성공(빈 목록)',
    J(PA('{"prices":["LDPE","나프타","나프타","고철","철광석"]}')) === J({ ok: true, prices: ['나프타', '고철'] }) && J(PA('```json\n{"prices":" 나 프타 , 프로필렌"}\n```')) === J({ ok: true, prices: ['나프타', '프로필렌'] })
    && J(PA('{"prices":[]}')) === J({ ok: true, prices: [] }) && PA('그냥 글').why === 'NOT_JSON' && PA('{"prices":5}').why === 'BAD_PRICES' && PA('').why === 'EMPTY');
  check('M5 I열에 쓸 값: 이름 1~2개(쉼표) / 없음 / AI 실패',
    pn.priceWriteValue(PA('{"prices":["나프타","고철"]}')) === '나프타, 고철' && pn.priceWriteValue(PA('{"prices":[]}')) === '없음' && pn.priceWriteValue(PA('x')) === 'AI 실패');
  check('M6 목록에 없는 이름 찾기: 오타만 골라냄, 빈칸·없음·AI 실패는 검사 안 함, 사용=N 이름은 목록에 있는 것으로 봄',
    J(pn.unknownPriceNames('나프타, LDPEX', PN)) === '["LDPEX"]' && J(pn.unknownPriceNames('원유(A)', PN)) === '[]' && ['', '없음', 'AI 실패'].every(v => pn.unknownPriceNames(v, PN).length === 0));

  const PANS = { '폴리에틸렌': '{"prices":["나프타","LDPE"]}', 'VCI 방청제': { fail: true } };
  e = makeEnv({ items: [ITEM_OK], raw: PRAW.slice(0, 6), baseAnswers: ANS3, priceAnswers: PANS });
  r = await e.sweep();
  const prw = e.sh.raw;
  check('M7 15분 점검: 알루미늄=같은 이름(AI 안 물음) · 폴리에틸렌=나프타(후보 밖 LDPE 버림) · VCI=AI 실패 · 원유(A)=같은 이름 · 사람 값(고무)·비활성(면) 그대로',
    prw[0][8] === '알루미늄' && prw[1][8] === '나프타' && prw[2][8] === 'AI 실패' && prw[3][8] === '천연고무' && prw[4][8] === '원유(A)' && prw[5][8] === '' && J(e.priceAi.sort()) === J(['VCI 방청제', '폴리에틸렌']), { I: prw.map(x => x[8]), ai: e.priceAi });
  check('M8 I1이 빈칸이면 처음 쓸 때 "시세" 머리글을 같이 씀 · 시세 칸 쓰기는 한 번에(batchUpdate 1회) · 기초 원료(F·G·H) 쓰기와 따로',
    e.sh.header && e.sh.header[8] === '시세' && e.priceWrites().length === 1 && e.baseWrites().length === 1 && !e.priceWrites()[0].data.data.some(d => /^원자재마스터!F/.test(d.range)), e.sh.header);
  check('M9 회차 요약 price = 대상 4·같은 이름 2·AI 2·결과(direct 2·written 1·ai_failed 1), 실패 기록은 baseMaterialSweepFails/{오늘}_RM031_price(기초 원료 키와 다름)',
    r.price && r.price.targets === 4 && r.price.direct === 2 && r.price.batch === 2 && J(r.price.counts) === J({ direct: 2, written: 1, ai_failed: 1 })
    && e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM031_price'] && e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM031_price'].count === 1 && e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM031_price'].firstAtMs > 0, r.price);
  const hist2 = Object.keys(e.fs.store).filter(k => k.startsWith('sweepRuns/material_'));
  check('M10 회차 기록에 priceRows(6줄 중 대상 4줄), 끝 표시(lastRun.price)도 저장됨(undefined 없음)',
    hist2.length === 1 && e.fs.store[hist2[0]].priceRows.length === 4 && e.fs.store['sweepRuns/material'].lastRun.price.targets === 4, e.fs.store['sweepRuns/material'] && e.fs.store['sweepRuns/material'].lastRun);

  e = makeEnv({ items: [ITEM_OK], raw: PRAW.slice(0, 3), header: HEADER.concat(['메모']), baseAnswers: ANS3, priceAnswers: PANS });
  r = await e.sweep();
  check('M11 I1에 다른 글자(메모)가 있으면 시세 칸은 아무것도 안 함(price.skipped=NO_HEADER) — 기초 원료 쪽은 그대로 돎',
    r.price.skipped === 'NO_HEADER' && e.priceAi.length === 0 && e.priceWrites().length === 0 && r.base.batch === 3, r.price);

  {
    const rawN = []; const ans = {};
    for (let i = 0; i < 12; i++) { rawN.push([...R('RM2' + String(i).padStart(2, '0'), '원자재' + i, 'AI제안', '나프타', '수지'), '']); ans['원자재' + i] = '{"prices":["고철"]}'; }
    ['나프타', '프로필렌', '카바이드'].forEach((n, i) => rawN.push([...R('RM3' + i, n, '해당 없음', '', '기초 화학품'), '']));
    e = makeEnv({ items: [ITEM_OK], raw: rawN, priceAnswers: ans });
    r = await e.sweep();
    check('M12 같은 이름 3줄은 한도와 상관없이 한 회차에 모두, AI 줄은 설정 한도 10줄(남음 2)',
      r.price.direct === 3 && r.price.batch === 10 && r.price.remaining === 2 && e.priceAi.length === 10 && rawN.length === 15 && e.sh.raw.filter(x => x[8]).length === 13, r.price);
  }
  e = makeEnv({ items: [ITEM_OK], raw: PRAW.slice(0, 3), baseAnswers: ANS3, priceAnswers: PANS });
  e.sh.hooks.beforePriceRead = st => { if (st.priceReads === 2) st.raw[1][8] = 'HDPE'; };
  r = await e.sweep();
  check('M13 AI에 묻는 사이 사람이 I를 채운 줄(폴리에틸렌)은 stale — 사람 값 그대로', e.sh.raw[1][8] === 'HDPE' && r.price.counts.stale === 1 && e.sh.raw[0][8] === '알루미늄', { I: e.sh.raw.map(x => x[8]), c: r.price.counts });
  {
    const fsF = makeFakeFirestore();
    fsF.store['baseMaterialSweepFails/' + TODAY + '_RM031_price'] = { count: 3 };
    e = makeEnv({ fs: fsF, items: [ITEM_OK], raw: PRAW.slice(0, 3), baseAnswers: ANS3, priceAnswers: PANS });
    r = await e.sweep();
    check('M14 시세 칸 하루 실패 3번(RM031_price) → 그날 건너뜀(skippedFailLimit 1) · 기초 원료 쪽 RM031 키와 서로 영향 없음',
      r.price.skippedFailLimit === 1 && !e.priceAi.includes('VCI 방청제') && e.priceAi.includes('폴리에틸렌') && e.baseAi.includes('VCI 방청제'), { p: r.price, ai: e.priceAi, b: e.baseAi });
  }
  e = makeEnv({ items: [ITEM_OK], raw: PRAW.slice(0, 6), baseAnswers: ANS3, priceAnswers: PANS });
  r = await e.sweep({ dryRun: true });
  check('M15 시험 실행(dryRun) → 시세 칸 대상 목록만(대상 4·같은 이름 2), AI·쓰기 0', r.price.targets === 4 && r.price.direct === 2 && r.price.rows.length === 4 && e.priceAi.length === 0 && e.priceWrites().length === 0, r.price);
  e = makeEnv({ items: [ITEM_OK], raw: PRAW.slice(0, 3), baseAnswers: ANS3, priceAnswers: PANS });
  e.sh.hooks.failBaseWrite = true;
  r = await e.sweep();
  check('M16 시트 쓰기 실패 → AI로 물은 줄만 실패 횟수(_price) +1, 같은 이름 줄(알루미늄)은 실패 기록 없이 다음 회차에 다시', r.price.counts.error === 3 && e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM008_price'] && !e.fs.store['baseMaterialSweepFails/' + TODAY + '_RM003_price'], r.price);

  // 요약 메일 ③④
  const DOCS_P = Object.assign({}, DOCS, { ['baseMaterialSweepFails/' + YDAY + '_RM070_price']: { firstAtMs: H25 }, ['baseMaterialSweepFails/' + YDAY + '_RM071_price']: { firstAtMs: H3 } });
  const RAW_P = RAW_F.concat([[...R('RM070', '테프론', 'AI제안', 'R22', '수지'), 'AI 실패'], [...R('RM071', '안료', 'AI제안', '이산화티타늄', '수지'), 'AI 실패'],
    [...R('RM072', '폴리에틸렌', 'AI제안', '나프타', '수지'), '나프타, LDPEX'], [...R('RM073', '기유', '해당 없음', '', '용제·화학'), '없음'], [...R('RM074', 'PVC', 'AI제안', '카바이드', '수지'), ' 카바이드 ']]);
  d = makeDigest({ items: ITEMS_F, raw: RAW_P, docs: DOCS_P });
  out = d.run();
  check('M17 메일 제목: 하루 넘은 AI 실패 4(주원자재 1·기초 원료 2·시세 1 테프론)와 시세 이름 오류 1(폴리에틸렌 — LDPEX)을 나눠 씀',
    d.mails.length === 1 && out.prices === 1 && out.badNames === 1 && d.mails[0].subj === '[MRO 워크허브] AI 실패가 하루 넘게 남은 줄 4개 (주원자재 1개 · 기초 원료 2개 · 시세 1개) · 시세 이름 오류 1개', { out, s: d.mails[0] && d.mails[0].subj });
  check('M18 본문: 시세 두 묶음(I열 "AI 실패", 「시황-출처」에 없음 — LDPEX) · 3시간 된 실패(안료)·없음(기유)·맞는 이름(PVC)은 안 들어감 · 읽는 문서 = {어제}_RM070_price',
    /테프론 \(RM070\)/.test(d.mails[0].body) && /폴리에틸렌 \(RM072\) — LDPEX/.test(d.mails[0].body) && !/안료|기유|RM074/.test(d.mails[0].body) && d.fetched.some(u => u.endsWith('baseMaterialSweepFails/' + encodeURIComponent(YDAY + '_RM070_price'))), d.mails[0].body);
  d = makeDigest({ items: [ITEM_OK], raw: [[...R('RM072', '폴리에틸렌', 'AI제안', '나프타', '수지'), 'LDPEX']], noSrc: true });
  out = d.run();
  check('M19 「시황-출처」 탭을 못 찾으면 이름 검사는 건너뜀(오류 없음) → 해당 줄 0이면 메일 없음', out.sent === false && d.mails.length === 0, out);
  d = makeDigest({ items: [ITEM_OK], raw: [[...R('RM072', '폴리에틸렌', 'AI제안', '나프타', '수지'), 'LDPEX'], [...R('RM075', 'PP', 'AI제안', '프로필렌', '수지'), 'PPX, 프로필렌']] });
  out = d.run();
  check('M20 시세 이름 오류만 2개(AI 실패 0) → 제목에 "하루 넘게" 없이 「시세 이름 오류 2개 (원자재마스터 I열)」, 본문 첫 줄도 오류 안내',
    d.mails.length === 1 && d.mails[0].subj === '[MRO 워크허브] 시세 이름 오류 2개 (원자재마스터 I열)' && d.mails[0].body.startsWith('원자재마스터 I열(시세)에 「시황-출처」에 없는 이름이 있습니다.') && !/하루 넘게 남은 줄입니다/.test(d.mails[0].body) && /PP \(RM075\) — PPX/.test(d.mails[0].body), d.mails[0]);

  console.log('\n결과: PASS ' + passes + ' / FAIL ' + failures);
  process.exitCode = failures ? 1 : 0;
})().catch(err => { console.error('시험 실행 오류:', err); process.exitCode = 1; });
