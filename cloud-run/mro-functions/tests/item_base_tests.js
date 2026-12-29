// node tests/item_base_tests.js — 2026-12-29 시황 리포트 6단계: 품목 관리 주원자재 | 기초 원료(8단계 전까지 관리자만). 사람·품목은 모두 가짜, 인터넷·운영 시트 없음
const path = require('path'), fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(x))); };
const FN = path.join(__dirname, '..');
const row = (code, name, f, h) => [code, name, '', '활성', '', f, '', h, ''];
const RAW = [row('RM1', '폴리에틸렌', '나프타, 에틸렌', 'AI제안'), row('RM2', '가성소다', '염', 'AI제안'), row('RM3', '알루미늄', '', '해당 없음'), row('RM4', '실리콘', '', 'AI 실패'), row('RM5', '우레탄', '', ''), row('RM6', '철', '철광석, 고철, 석탄', '직접'), row('RM7', '폴리에틸렌', '다른값', 'AI제안')];
const S = (n, src, on) => [n, '', src, '', '', '', '', '', '', '', '', '', on];
const SRC = [S('나프타', 'SunSirs', 'Y'), S('에틸렌', 'SunSirs', 'Y'), S('염', 'SunSirs', 'Y'), S('철광석', 'SunSirs', 'Y'), S('고철', '한국환경공단', 'N')];
const B = require(path.join(FN, 'lib', 'baseMaterial.js')), info = B.itemRawInfo(RAW, SRC);
t('R1 2개 = 순위 순서 + 출처', JSON.stringify(info['폴리에틸렌']) === '{"bases":[{"name":"나프타","source":"SunSirs"},{"name":"에틸렌","source":"SunSirs"}],"none":false}', info['폴리에틸렌']);
t('R2 1개', info['가성소다'].bases.length === 1 && info['가성소다'].bases[0].name === '염');
t('R3 해당 없음과 미지정(AI 실패·빈칸)을 구분', info['알루미늄'].none === true && info['실리콘'].none === false && info['우레탄'].none === false && !info['실리콘'].bases.length);
t('R4 3개여도 앞 2개만 · 사용=N 출처는 쓰지 않음', info['철'].bases.map((b) => b.name + ':' + b.source).join() === '철광석:SunSirs,고철:', info['철']);
t('R5 같은 이름이 두 줄이면 첫 줄 · 빈 자료도 안전', info['폴리에틸렌'].bases[0].name === '나프타' && JSON.stringify(B.itemRawInfo(null, null)) === '{}');

// 서버 getItemsTest를 실제로 실행(시트·로그인만 가짜)
let me = '', asked = [];
const stub = (rel, exp) => { const f = require.resolve(path.join(FN, rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports: exp }; };
const U = (email, name, role) => [email, name, role, '동부', '활성', '', '', '', '', '', '', '', ''];
const users = [U('jhjoo@nkmro.com', '한지훈', '팀장'), U('lead@x', '김서준', '팀장'), U('park@x', '박도윤', '담당'), U('ceo@x', '최임원', '임원')];
const itemRows = [['A1', '한빛정밀', '방청비닐', '박도윤', '동부', '폴리에틸렌', '활성', '', ''], ['A2', '미래산업', '육각볼트', '이지훈', '동부', '철, 아연', '활성', '', '']];
stub('lib/auth.js', { authenticateSession: async () => ({ ok: true, email: me, timings: {} }) });
const real = require(path.join(FN, 'lib', 'sheetsClient.js'));
stub('lib/sheetsClient.js', Object.assign({}, real, { getSheetsClient: async () => ({}), batchGetValues: async (c, id, ranges) => { asked = ranges.map(decodeURIComponent); return asked.map((r) => ({ values: /^사용자/.test(r) ? users : /^품목마스터/.test(r) ? itemRows : /^설정/.test(r) ? [] : /^원자재마스터/.test(r) ? RAW : /^시황-출처/.test(r) ? SRC : [] })); } }));
const idx = require(path.join(FN, 'index.js'));
const call = async (email) => { me = email; let o = null; const res = { set() { return res; }, setHeader() {}, status() { return res; }, json(x) { o = x; }, send() {} }; await idx.getItemsTest({ method: 'POST', body: { sessionToken: 'x' }, headers: {} }, res); return JSON.parse(JSON.stringify(o)); };
(async () => {
  let a = await call('jhjoo@nkmro.com');
  t('S1 관리자: 품목 + rawInfo, 같은 요청 1번에 5개 범위', a.ok && a.items.length === 2 && a.rawInfo['폴리에틸렌'].bases.length === 2 && asked.length === 5, [a, asked]);
  t('S2 저장된 원자재 값은 그대로 보냄', a.items[1].materials === '철, 아연');
  for (const e of ['lead@x', 'park@x', 'ceo@x']) { const x = await call(e); t('S3 ' + e + ': rawInfo 없음 · 원자재 시트를 읽지도 않음', !('rawInfo' in x) && asked.length === 3 && (e === 'ceo@x' ? x.error === 'FORBIDDEN' : x.ok), [x, asked]); }

  // 화면
  const H = fs.readFileSync(path.join(FN, '..', '..', 'feed.html'), 'utf8');
  // 이 파일은 들여쓰기가 없어, 문법이 맞을 때까지 닫는 괄호를 늘려 함수 하나를 잘라 냄
  const grab = (n) => { const m = new RegExp('\\n(async )?function ' + n + '\\(').exec(H), a = H.slice(m.index + 1); let k = 0; for (;;) { k = a.indexOf('}\n', k) + 1; const c = a.slice(0, k); try { new vm.Script(c); return c; } catch (e) { if (!k) throw e; } } };
  const el = {}, ctx = { itemsState: { rawInfo: a.rawInfo, items: [], filterTeam: '', filterStatus: '', searchQuery: '', selectedMaterials: [] }, escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), syncItemsScrollTop() {}, document: { getElementById: (i) => el[i] || null } };
  vm.createContext(ctx); ['itemRaw_', 'itemBaseSrc_', 'itemRawCells_', 'renderItemBase_', 'renderItemsTable'].forEach((n) => vm.runInContext(grab(n), ctx));
  const cell = (m) => ctx.itemRawCells_({ materials: m }), txt = (h) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  t('U1 2개: 1 나프타 2 에틸렌 SunSirs', txt(cell('폴리에틸렌')) === '폴리에틸렌 1 나프타 2 에틸렌 SunSirs', txt(cell('폴리에틸렌')));
  t('U2 1개: 순위 숫자 없음', txt(cell('가성소다')) === '가성소다 염 SunSirs', txt(cell('가성소다')));
  t('U3 해당 없음 = 회색(ib-none), 노란색 아님', /class="ib-none">해당 없음/.test(cell('알루미늄')) && !/ib-unset/.test(cell('알루미늄')));
  t('U4 AI 실패·빈칸·마스터에 없는 이름 = 노란 미지정', ['실리콘', '우레탄', '없는이름', 'constructor'].every((m) => /class="ib-unset">기초 원료 미지정/.test(cell(m))));
  t('U5 원자재 2개: 첫 번째만 굵게 + 외 1(전체 이름은 title)', /<b>철<\/b><span class="ib-more" title="철, 아연">외 1<\/span>/.test(cell('철, 아연')) && (cell('철, 아연').match(/<b>/g) || []).length === 1, cell('철, 아연'));
  t('U6 원자재 빈칸이면 두 칸 모두 비움 · 글자 이스케이프', cell('') === '<td></td><td></td>' && /<b>&lt;b&gt;<\/b>/.test(cell('<b>')));
  el['items-table-wrap'] = {}; ctx.itemsState.items = [{ itemId: 'A1', materials: '철, 아연', status: '활성' }]; ctx.renderItemsTable(); const on = el['items-table-wrap'].innerHTML; ctx.itemsState.rawInfo = null; ctx.renderItemsTable(); const off = el['items-table-wrap'].innerHTML;
  t('U7 관리자 표 = 8칸(주원자재 | 기초 원료)', (on.match(/<th>/g) || []).length === 8 && /<th>주원자재<\/th><th>기초 원료/.test(on) && (on.match(/<td>/g) || []).length === 8);
  t('U8 rawInfo가 없으면(다른 직원·예전 경로) 예전 7칸 · 원자재 값 전체', (off.match(/<th>/g) || []).length === 7 && /<th>원자재<\/th>/.test(off) && /<td>철, 아연<\/td>/.test(off) && !/기초 원료/.test(off));
  ctx.itemsState.rawInfo = a.rawInfo; const box = el['item-base-box'] = { style: {} }; const form = (m) => { ctx.itemsState.selectedMaterials = m; ctx.renderItemBase_(); return txt(box.innerHTML || ''); };
  t('U9 수정 창: 주원자재가 바뀌면 상자도 바뀜', /^폴리에틸렌 의 기초 원료 준비 1순위 나프타 2순위 에틸렌 시세 출처 SunSirs/.test(form(['폴리에틸렌'])) && /^가성소다 의 기초 원료 준비 염/.test(form(['가성소다'])) && /해당 없음/.test(form(['알루미늄'])) && /미지정/.test(form(['실리콘'])));
  form([]); t('U10 주원자재를 지우면 상자 숨김', box.style.display === 'none');
  t('U11 수정 창 상자는 rawInfo가 있을 때만 · 저장 함수는 rawInfo를 쓰지 않음', H.indexOf("${itemsState.rawInfo ? '<div id=\"item-base-box\"") > 0 && !/rawInfo/.test(grab('saveItemForm')) && /renderItemBase_\(\);\n\}$/.test(grab('renderMaterialTags')));
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
