// 2026-12-23 시황 리포트 4-나 시험 — lib/reportPost.js + index.js reportBatchTest 모양(원본 글 확인)
// 실행: node tests/report_post_tests.js   (네트워크·시트 없음. 값은 모두 가짜 예시)
const fs = require('fs');
const path = require('path');
const R = require('../lib/reportPost');

let pass = 0, fail = 0;
function t(name, ok, extra) { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 400) : '')); } }
const KST = 9 * 3600 * 1000;
const at = (date, h, m) => Date.parse(date + 'T00:00:00Z') - KST + (h || 0) * 3600000 + (m || 0) * 60000; // 서울 시각 → ms

(async () => {
  // 1) 시각·요일
  {
    const mon6 = at('2026-12-28', 6, 2), mon5 = at('2026-12-28', 5, 2);
    const d1 = R.dueState(mon6, {}), d0 = R.dueState(mon5, {});
    t('D1 설정 없음 → 6시 기본 · 월 6:02 = DUE · 계열 수지', d1.reportHour === 6 && d1.state === 'DUE' && d1.series === '수지', d1);
    t('D2 월 5:02 = NOT_YET', d0.state === 'NOT_YET', d0);
    t('D3 설정 8 → 7:02 NOT_YET, 8:02 DUE', R.dueState(at('2026-12-28', 7, 2), { 리포트게시시각: '8' }).state === 'NOT_YET' && R.dueState(at('2026-12-28', 8, 2), { 리포트게시시각: 8 }).state === 'DUE');
    t('D4 잘못된 값(25·abc·빈칸) → 6', ['25', 'abc', '', '6.5'].every(v => R.dueState(mon6, { 리포트게시시각: v }).reportHour === 6));
    const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].map(d => R.dueState(at(d, 6, 2), {}).series);
    t('D5 월 수지·화 용제·화학·수 금속·목 기초 화학품·금 목재·천연물·토일 없음', JSON.stringify(days) === JSON.stringify(['수지', '용제·화학', '금속', '기초 화학품', '목재·천연물', null, null]), days);
    t('D6 주 시작(월) — 수 12/30 → 12/28, 일 1/3 → 12/28, 월 12/28 → 12/28', R.weekStart('2026-12-30') === '2026-12-28' && R.weekStart('2027-01-03') === '2026-12-28' && R.weekStart('2026-12-28') === '2026-12-28');
    const ser = R.msToSerial(at('2026-12-28', 6, 3));
    t('D7 시리얼 ↔ 서울 날짜', R.serialToKstDate(ser) === '2026-12-28' && R.serialToKstDate('') === '' && R.serialToKstDate('abc') === '');
  }

  // 2) 대상 고르기 (원자재마스터 [코드, 이름, 키워드, 상태, 등록일, F, G, H, I])
  const raw = [
    ['RM005', 'PP', '', '활성', '', '프로필렌', '수지', 'AI제안', 'PP(섬유용), PP(연신용)'],
    ['RM008', '폴리에틸렌', '', '활성', '', '나프타', '수지', 'AI제안', 'LLDPE, LDPE'],
    ['RM090', '폴리머', '', '활성', '', '나프타', '수지', 'AI제안', '없음'],
    ['RM055', '재생 폴리에틸렌', '', '활성', '', '', '수지', '해당 없음', '없음'],
    ['RM091', '폴리올', '', '활성', '', '프로필렌', '수지', 'AI제안', '없음'],
    ['RM092', '소석회류', '', '활성', '', '', '수지', '해당 없음', '소석회'],          // 시세 이름은 있으나 시세 줄 없음(사용=N)
    ['RM093', '안쓰는수지', '', '활성', '', '', '수지', '', 'PP(섬유용)'],             // 관련 품목 없음
    ['RM094', '비활성수지', '', '비활성', '', '', '수지', '', 'PP(섬유용)'],
    ['RM009', '철', '', '활성', '', '철광석, 고철', '금속', 'AI제안', '선재, 열연강판'],
    ['RM095', '나프타', '', '활성', '', '', '기초 화학품', '', '나프타']
  ];
  const items = [
    ['I1', '', 'PP 포대', '', '동부', 'PP', '활성'], ['I2', '', 'PP 끈', '', '동부', 'PP, 폴리에틸렌', '활성'],
    ['I3', '', 'PE 봉투', '', '동부', '폴리에틸렌', '활성'], ['I4', '', '폴리머 A', '', '동부', '폴리머', '활성'],
    ['I5', '', '재생 PE 봉투', '', '동부', '재생 폴리에틸렌', '활성'], ['I6', '', '폴리올 B', '', '동부', '폴리올', '활성'],
    ['I7', '', '석회', '', '동부', '소석회류', '활성'], ['I8', '', '옛 품목', '', '동부', '안쓰는수지', '비활성'],
    ['I9', '', '비활성 원자재 품목', '', '동부', '비활성수지', '활성'], ['I10', '', '철선', '', '동부', '철', '활성']
  ];
  const P = (d, n, id, item, v) => [d, n, 'SunSirs', id, item, v, 'CNY', '위안/톤', 'Y', '', ''];
  const prices = [
    P('2026-12-14', 'PP(섬유용)', '1001', 'PP fiber', 7000), P('2026-12-21', 'PP(섬유용)', '1001', 'PP fiber', 7140), P('2026-12-22', 'PP(섬유용)', '1001', 'PP fiber', 7210),
    P('2026-12-22', 'PP(연신용)', '1002', 'PP drawing', 7300),
    P('2026-12-22', 'LLDPE', '435', 'LLDPE', 9300), P('2026-12-22', '나프타', '882', 'Naphtha', 7800),
    P('2026-12-22', '프로필렌', '263', 'Propylene', 6900), P('2026-12-22', '선재', '740', 'Wire Rod', 3500),
    ['날짜아님', 'PP(섬유용)', 'SunSirs', '1001', 'PP fiber', 1, 'CNY', '위안/톤', 'Y', '', ''], P('2026-12-22', 'PP(섬유용)', '1001', 'PP fiber', '')
  ];
  {
    const pk = R.pickTargets(raw, items, prices, '수지', '2026-12-28');
    const names = pk.targets.map(x => x.postName + ':' + x.kind);
    t('T1 수지 대상 = PP(주원자재)·폴리에틸렌(주원자재)·나프타(폴리머의 기초 원료)·프로필렌(폴리올의 기초 원료)', JSON.stringify(names) === JSON.stringify(['PP:main', '폴리에틸렌:main', '나프타:base', '프로필렌:base']), names);
    const pp = pk.targets[0], pe = pk.targets[1];
    t('T2 PP 시세 이름 2개 · 관련 품목 2개(주원자재 = F 첫 이름)', pp.priceNames.join() === 'PP(섬유용),PP(연신용)' && pp.items === 2, pp);
    t('T3 폴리에틸렌: 시세가 있는 이름만(LDPE는 시세 줄 없음 → 뺌)', pe.priceNames.join() === 'LLDPE' && pe.items === 1, pe);
    const sk = pk.skipped.map(x => x.material + ':' + x.why).sort();
    t('T4 건너뜀 = 재생 PE(시세·기초 원료 없음), 소석회류(시세 이름은 있으나 시세 줄 없음)', JSON.stringify(sk) === JSON.stringify(['소석회류:NO_PRICE_DATA', '재생 폴리에틸렌:NO_PRICE_NO_BASE']), sk);
    t('T5 관련 품목 없음·비활성 원자재는 대상도 건너뜀 목록도 아님', !names.some(n => /안쓰는|비활성/.test(n)) && !sk.some(n => /안쓰는|비활성/.test(n)));
    const nap = pk.targets.find(x => x.postName === '나프타');
    t('T6 기초 원료 게시물 코드 = 원자재마스터에 그 이름이 있으면 그 코드(나프타 RM095)', nap.code === 'RM095' && nap.from.join() === '폴리머', nap);
    const pro = pk.targets.find(x => x.postName === '프로필렌');
    t('T7 원자재마스터에 없는 기초 원료면 원래 원자재 코드(폴리올 RM091)', pro.code === 'RM091', pro);
    const pk2 = R.pickTargets(raw, items.concat([['I11', '', '폴리머 B', '', '동부', '폴리머', '활성']]), prices, '수지', '2026-12-28');
    t('T8 같은 게시물 이름은 1건', pk2.targets.filter(x => x.postName === '나프타').length === 1);
    const pk3 = R.pickTargets(raw, items, prices, '금속', '2026-12-28');
    t('T9 금속: 철 → 선재(시세 있는 이름만, 열연강판 없음)', pk3.targets.length === 1 && pk3.targets[0].postName === '철' && pk3.targets[0].priceNames.join() === '선재', pk3.targets);
    t('T10 날짜·값이 이상한 시세 줄은 안 씀', R.priceIndex(prices)['PP(섬유용)'].length === 3);
  }

  // 3) 등락
  {
    const pidx = R.priceIndex(prices);
    const st = R.priceStats(pidx, ['PP(섬유용)', 'PP(연신용)']);
    t('S1 최신값 12/22 7210 · 1주(12/15 이전 가장 가까운 12/14 7000) +3%', st[0].value === 7210 && st[0].date === '2026-12-22' && st[0].w1 === 3, st[0]);
    t('S2 기간 자료 없음 → null(1개월·3개월, 연신용 1주)', st[0].m1 === null && st[0].m3 === null && st[1].w1 === null, st);
    t('S3 숫자 표기 7,210 / 9,291.67 / +3% / -0.4%', R.fmtNum(7210) === '7,210' && R.fmtNum(9291.666) === '9,291.67' && R.fmtPct(3) === '+3%' && R.fmtPct(-0.4) === '-0.4%');
    const pr = R.buildPrompt({ postName: 'PP' }, st);
    t('S4 프롬프트: 원자재명·값·날짜·JSON 요청만 · 고객사·품목·담당 없음', /PP\(섬유용\)/.test(pr) && /7,210/.test(pr) && /2026-12-22/.test(pr) && /"title"/.test(pr) && !/포대|PP 끈|동부|I1|고객사/.test(pr), pr); // '구매 담당자에게'라는 역할 말만 있음(이름·품목·고객사 없음)
  }

  // 4) 응답 읽기·근거
  const resp = (text, anns, searches, sources) => ({ output: [].concat(Array.from({ length: searches || 0 }, () => ({ type: 'web_search_call', action: { type: 'search', sources: (sources || []).map(u => ({ type: 'url', url: u })) } })))
    .concat([{ type: 'message', content: [{ type: 'output_text', text: text, annotations: anns || [] }] }]), usage: { total_tokens: 1800 } });
  const ANS = '```json\n{"title":"**PP 1주 +3%**","summary":"PP 섬유용은 7,210위안으로 1주 3% 올랐습니다. 원료 프로필렌 강세 영향입니다."}\n```';
  const cite = (u, title) => ({ type: 'url_citation', url: u, title: title || 'T', start_index: 0, end_index: 1 });
  {
    const rd = R.readResponses(resp(ANS, [cite('https://a.com/1', '기사1'), cite('https://a.com/1', '같은 주소'), cite('https://b.com/2', '기사2')], 3));
    t('C1 검색 수·근거 읽기', rd.searches === 3 && rd.citations.length === 3, rd);
    const k = JSON.parse(R.citationsK(rd));
    t('C2 K: 같은 주소 1번 · {t,u}', k.length === 2 && k[0].t === '기사1' && k[0].u === 'https://a.com/1', k);
    const many = Array.from({ length: 8 }, (_, i) => cite('https://x' + i + '.com/' + i)); // 12/25: url_citation도 사이트 1개 → 서로 다른 사이트 8개로(최대 5개 시험 그대로)
    t('C3 K 최대 5개', JSON.parse(R.citationsK(R.readResponses(resp(ANS, many, 1)))).length === 5);
    const k2 = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 2, ['https://news.example.com/a', 'https://news.example.com/a', 'ftp://bad']))));
    t('C4 url_citation 없음 → 검색 결과 주소(제목 = 사이트 이름), 이상한 주소 뺌', k2.length === 1 && k2[0].t === 'news.example.com' && k2[0].u === 'https://news.example.com/a', k2);
    t('C5 검색 0회·근거 없음 → K = []', R.citationsK(R.readResponses(resp(ANS, [], 0))) === '[]');
    const a = R.parseAnswer(ANS);
    t('C6 답: 코드 울타리·꾸밈 글자(**) 제거', a.ok && a.title === 'PP 1주 +3%' && /7,210위안/.test(a.summary), a);
    t('C7 답 형식 오류 → ok:false', !R.parseAnswer('그냥 글').ok && !R.parseAnswer('{"title":""}').ok && !R.parseAnswer('{bad json}').ok);
    const long = R.parseAnswer(JSON.stringify({ title: 'x'.repeat(100), summary: 'y'.repeat(500) }));
    t('C8 제목 60자·요약 300자 자름', long.title.length === 60 && long.summary.length === 300);
  }

  // 5) 예외 4가지 (makeText) — callAi를 가짜로
  const stats = R.priceStats(R.priceIndex(prices), ['PP(섬유용)']);
  const T = { postName: 'PP' };
  const mk = (seq) => { let i = 0; const calls = []; return { calls, fn: async (p, to) => { calls.push(to); const r = seq[Math.min(i, seq.length - 1)]; i++; return typeof r === 'function' ? r() : r; } }; };
  const opt = (f, extra) => Object.assign({ deadlineMs: 1e15, reserveMs: 15000, callTimeoutMs: 120000, callAi: f.fn, now: () => 0 }, extra || {});
  {
    const f = mk([{ httpStatus: 200, ms: 30000, tokens: 1800, json: resp(ANS, [cite('https://a.com/1')], 3) }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E0 정상: AI 제목·요약 · K 근거 JSON · 1번 호출', r.mode === 'ai' && r.status === 'ok' && JSON.parse(r.k).length === 1 && r.searches === 3 && f.calls.length === 1 && r.ms === 30000, r);
  }
  {
    const f = mk([{ httpStatus: 200, ms: 10, json: resp(ANS, [], 0) }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E1 검색 0회 → 실패 아님 · AI 답 그대로 · K = []', r.mode === 'ai' && r.k === '[]' && r.searches === 0, r);
  }
  {
    const f = mk([{ httpStatus: 200, ms: 10, json: resp(ANS, [], 2, ['https://s.com/pp-fiber']) }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E2 url_citation 없음 → 검색 결과 주소로 K', r.mode === 'ai' && JSON.parse(r.k)[0].u === 'https://s.com/pp-fiber', r);
  }
  for (const code of [403, 401]) {
    const f = mk([{ httpStatus: code, ms: 50, error: 'HTTP_' + code }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E3 ' + code + ' → 다시 안 함(1번) · 숫자만 · status forbidden', r.mode === 'numbers' && r.status === 'forbidden' && f.calls.length === 1 && r.k === '숫자만' && r.error === 'HTTP_' + code, r);
  }
  {
    const f = mk([{ httpStatus: 0, ms: 120000, error: 'TIMEOUT' }, { httpStatus: 200, ms: 20000, json: resp(ANS, [cite('https://a.com/1')], 1) }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E4a 시간 초과 → 1번 더 → 성공', r.mode === 'ai' && f.calls.length === 2 && r.tries === 2 && r.ms === 140000, r);
  }
  for (const bad of [{ httpStatus: 0, error: 'TIMEOUT' }, { httpStatus: 0, error: 'NETWORK' }, { httpStatus: 503 }, { httpStatus: 429 }]) {
    const f = mk([bad]);
    const r = await R.makeText(T, stats, opt(f));
    t('E4b ' + (bad.error || bad.httpStatus) + ' 2번 → 숫자만(그 이상 안 함)', r.mode === 'numbers' && r.status === 'retry' && f.calls.length === 2, r);
  }
  {
    const f = mk([{ httpStatus: 400, ms: 5, error: 'HTTP_400' }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E5 400 등 → 다시 안 함 · 숫자만 · status bad', r.mode === 'numbers' && r.status === 'bad' && f.calls.length === 1, r);
  }
  {
    const f = mk([{ httpStatus: 200, ms: 5, json: resp('JSON 아님', [], 1) }]);
    const r = await R.makeText(T, stats, opt(f));
    t('E6 답 형식 오류 → 다시 안 묻고 숫자만', r.mode === 'numbers' && r.status === 'bad' && /PARSE_/.test(r.error) && f.calls.length === 1, r);
  }
  {
    let clock = 0;
    const f = mk([() => { clock += 100000; return { httpStatus: 0, error: 'TIMEOUT', ms: 100000 }; }]);
    const r = await R.makeText(T, stats, opt(f, { deadlineMs: 130000, now: () => clock }));
    t('E7 남은 시간이 모자라면 두 번째는 안 함 · 호출 대기 = 남은 시간 이하', r.mode === 'numbers' && f.calls.length === 1 && f.calls[0] === 115000, { r, calls: f.calls });
    const f2 = mk([{ httpStatus: 200, json: {} }]);
    const r2 = await R.makeText(T, stats, opt(f2, { deadlineMs: 10000 }));
    t('E8 처음부터 시간 없음 → 호출 0번 · 숫자만(NO_TIME)', r2.mode === 'numbers' && f2.calls.length === 0 && r2.error === 'NO_TIME', r2);
  }
  {
    const n = R.numbersOnly({ postName: 'PP' }, stats);
    t('N1 숫자만: 제목 "PP 1주 +3%" · 요약에 값·기준일·등락', n.title === 'PP 1주 +3%' && /7,210 위안\/톤\(2026-12-22 기준, 1주 \+3%\)/.test(n.summary), n);
    const z = R.numbersOnly({ postName: '나프타' }, R.priceStats(R.priceIndex(prices), ['나프타']));
    t('N2 등락 자료 없음 → "이번 주 시세"', z.title === '나프타 이번 주 시세' && !/1주/.test(z.summary), z);
    const two = R.numbersOnly({ postName: 'PP' }, R.priceStats(R.priceIndex(prices), ['PP(섬유용)', 'PP(연신용)']));
    t('N3 이름 2개면 둘 다(항목 이름 함께)', /PP\(섬유용\)\(PP fiber\)/.test(two.summary) && /PP\(연신용\)/.test(two.summary), two);
  }

  // 6) 링크·줄·중복·다시 채우기
  {
    t('L1 SunSirs 주소 모양(petail-이름-번호.html)', R.sunsirsLink([{ item: 'PVC', id: '107' }]) === 'https://www.sunsirs.com/commodity-price/petail-PVC-107.html'
      && R.sunsirsLink([{ item: 'Calcium carbide', id: '640' }]) === 'https://www.sunsirs.com/commodity-price/petail-Calcium-carbide-640.html' && R.sunsirsLink([]) === '');
    const row = R.buildRow({ id: 'id1', code: 'RM005', postName: 'PP', title: 'T', summary: 'S', link: 'L', pubDate: '2026-12-22', createdSerial: 46019.25, k: '[]' });
    t('L2 A~K 11칸 · I=리포트 · J=준비(4-가 숨김 대상) · H=시리얼', row.length === 11 && row[8] === '리포트' && row[9] === '준비' && row[7] === 46019.25 && row[6] === '2026-12-22', row);
    const ser = d => R.msToSerial(at(d, 6, 3));
    const posts = [
      ['p1', 'RM005', 'PP', '', '', '', '', ser('2026-12-28'), '리포트', '준비', '[]'],
      ['p2', 'RM008', '폴리에틸렌', '', '', '', '', ser('2026-12-21'), '리포트', '준비', '[]'],   // 지난주
      ['p3', 'RM001', '고무', '', '', '', '', ser('2026-12-29'), '', '', ''],                        // 뉴스
      ['p4', 'RM009', '철', '', '', '', '', ser('2026-12-29'), '리포트', '공개', '숫자만'],
      ['p5', 'RM010', '구리', '', '', '', '', ser('2026-12-28'), '리포트', '준비', '숫자만·재시도1'],
      ['p6', 'RM011', '아연', '', '', '', '', ser('2026-12-27'), '리포트', '준비', '숫자만·재시도2'],
      ['p7', 'RM012', '니켈', '', '', '', '', ser('2026-12-21'), '리포트', '준비', '숫자만'],       // 7일 넘음(12/30 기준 9일)
      ['p8', 'RM013', '주석', '', '', '', '', ser('2026-12-30'), '리포트', '준비', '숫자만']        // 오늘 만듦
    ];
    const wk = R.reportedThisWeek(posts, '2026-12-30');
    t('W1 이번 주(12/28~) 리포트 이름만 · 지난주·뉴스 제외', wk.PP && wk['철'] && wk['구리'] && wk['주석'] && !wk['폴리에틸렌'] && !wk['고무'] && !wk['아연'], wk);
    const rf = R.pickRefills(posts, '2026-12-30');
    t('W2 다시 채울 것 = 철(0번)·구리(1번) — 2번 다 쓴 아연, 7일 넘은 니켈, 오늘 만든 주석, 뉴스는 제외', JSON.stringify(rf.map(x => x.postName + x.tries + '@' + x.rowNumber)) === JSON.stringify(['철0@5', '구리1@6']), rf);
    t('W3 재시도 표시: 숫자만 → ·재시도1 → ·재시도2, 근거 JSON은 -1', R.nextNumbersK('숫자만') === '숫자만·재시도1' && R.nextNumbersK('숫자만·재시도1') === '숫자만·재시도2' && R.refillCount('[]') === -1 && R.refillCount('숫자만·재시도2') === 2);
  }

  // 7) index.js·dispatch 원본 확인
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
    const h = src.slice(src.indexOf('exports.reportBatchTest'));
    const call = src.slice(src.indexOf('async function callReportAi_'), src.indexOf('function makeReportText_'));
    t('X1 요청 본문: Responses · web_search external_web_access:false · store:false · 기본 모델 gpt-6-luna', /tools: \[\{ type: 'web_search', external_web_access: false \}\]/.test(call) && /store: false/.test(call) && R.REPORT_MODEL_DEFAULT === 'us.openai.gpt-6-luna' && /\/openai\/v1\/responses$/.test(R.REPORT_URL_DEFAULT));
    t('X2 키는 환경변수 OPENAI_API_KEY(값을 로그에 안 냄)', /process\.env\.OPENAI_API_KEY/.test(call) && !/console\.[a-z]+\([^)]*apiKey/.test(call));
    t('X3 NOT_YET·DONE_TODAY·dryRun은 쓰기 전에 끝남', h.indexOf("'NOT_YET'") < h.indexOf(':append') && h.indexOf("'DONE_TODAY'") < h.indexOf(':append') && h.indexOf('if (dryRun) {') < h.indexOf(':append'));
    t('X4 쓰기 직전 시황게시물 다시 읽어 이번 주 중복 확인', /const doneNow = reportPost\.reportedThisWeek\(postNow/.test(h) && h.indexOf('doneNow') < h.indexOf(':append'));
    t('X5 새 줄은 한 번에 append(A:K, RAW) + H 서식', /SHEET_POST_NAME \+ '!A:K'\) \+ ':append\?valueInputOption=RAW/.test(h) && /DATE_TIME/.test(h));
    t('X6 다시 채우기: ID로 줄 찾고 재시도 수가 같을 때만 D·E·K', /refillCount\(\(postNow\[i\] \|\| \[\]\)\[10\]\) !== x\.job\.r\.tries/.test(h) && /'!D' \+ row \+ ':E' \+ row/.test(h));
    t('X7 403 메일 하루 1번(reportAlerts 문서 create)', /collection\(REPORT_ALERTS\)\.doc\(today \+ '_forbidden'\)/.test(src) && /ref\.create\(/.test(src));
    t('X8 새 게시물 먼저, 다시 채우기는 그다음', /fresh\.map\(function \(t\) \{ return \{ type: 'new'/.test(h) && /\.concat\(refills\.map/.test(h));
    const d = require('../lib/dispatch');
    t('X9 dispatch: 매시 2분(slot 0)에 report 호출 · 290초', d.planTargets(2).keys.includes('report') && !d.planTargets(7).keys.includes('report') && d.DISPATCH_TIMEOUT_MS.report === 290000);
  }

  // 8) Apps Script: 설정 두 줄 · 수집 시각 · 재시도 끝 시각 (Code.gs 함수를 그대로 꺼내 실행)
  {
    const vm = require('vm');
    const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'apps-script', 'Code.gs'), 'utf8');
    const fn = name => { const st = code.indexOf('\nfunction ' + name + '('); if (st < 0) throw new Error('없음 ' + name); const rest = code.slice(st + 1); const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ =====|const [A-Z_]+ =)/); return m < 0 ? rest : rest.slice(0, m + 1); };
    const cst = name => { const m = new RegExp('\\nconst ' + name + (name === 'MP_SETTING_ROWS_' ? ' = \\[[\\s\\S]*?\\n\\];\\n' : ' = [^\\n]+\\n')).exec(code); if (!m) throw new Error('상수 없음 ' + name); return m[0]; };
    const CONSTS = ['SHEET_SETTING', 'ADMIN_EMAIL', 'MP_SECTORS_', 'MP_LIST_URL_', 'MP_SRC_HEAD_', 'MP_PRICE_HEAD_', 'MP_SRC_SHEET_', 'MP_PRICE_SHEET_', 'MP_RETRY_PROP_', 'MP_LAST_PROP_', 'MP_RUNNING_PROP_', 'MP_PRICE_HOUR_KEY_', 'MP_REPORT_HOUR_KEY_', 'MP_PRICE_HOUR_DEFAULT_', 'MP_REPORT_HOUR_DEFAULT_', 'MP_TRIGGER_HOUR_PROP_', 'MP_SETTING_ROWS_'];
    function env(opts) {
      const e = { rows: (opts.settings || []).map(r => r.slice()), props: Object.assign({}, opts.props || {}), triggers: [], deleted: 0, mails: [], logs: [], installs: 0, inval: 0 };
      const sheet = {
        getLastRow: () => e.rows.length,
        getRange: (r, c, nr, nc) => ({ getValues: () => e.rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)), setValues: v => { v.forEach((x, i) => { e.rows[r - 1 + i] = x; }); } })
      };
      e.ctx = {
        JSON, String, Number, Object, Array, Math, Date, isNaN,
        Logger: { log: s => e.logs.push(String(s)) },
        PropertiesService: { getScriptProperties: () => ({ getProperty: k => e.props[k] === undefined ? null : e.props[k], setProperty: (k, v) => { e.props[k] = v; }, deleteProperty: k => { delete e.props[k]; } }) },
        Utilities: { formatDate: (dt, tz, f) => f === 'H' ? String(opts.hour) : '12-28 0' + opts.hour + ':06' },
        ScriptApp: {
          newTrigger: h => ({ timeBased: () => ({ after: ms => ({ create: () => { e.triggers.push({ h, after: ms }); return { getUniqueId: () => 'R' }; } }),
            atHour: hr => ({ everyDays: () => ({ inTimezone: () => ({ create: () => { e.triggers.push({ h, atHour: hr }); return {}; } }) }) }) }) }),
          getProjectTriggers: () => [], deleteTrigger: () => { e.deleted++; }
        },
        MailApp: { sendEmail: (to, subj, body) => e.mails.push(subj + ' / ' + body) },
        getSS_: () => { if (opts.ssThrows) throw new Error('시트 열기 실패 흉내'); // 정상 흐름: 받을 항목 0개(빈 시트) → 실패 없음
          const empty = { getLastRow: () => 1, getRange: () => ({ getValues: () => [], setValues: () => {}, setNumberFormat: () => {}, setValue: () => {} }) };
          return { getSheetByName: () => empty }; },
        UrlFetchApp: { fetchAll: reqs => reqs.map(() => ({ getResponseCode: () => 200, getContentText: () => '' })) },
        mpFx_: () => 7.1, mpKecoCollect_: () => [], mpParseList_: () => ({ dates: ['2026-12-26', '2026-12-27'], rows: { '1': [1, 2] } }),
        getSheetObj_: () => sheet,
        getSetting_: k => { const r = e.rows.find(x => x[0] === k); return r ? r[1] : null; },
        invalidateSheetCache_: () => { e.inval++; },
        mpClearRetry_: () => {}, mpAiFailDigest_: () => {}
      };
      vm.runInNewContext(CONSTS.map(cst).join('') + ['mpEnsureSettings_', 'mpHour_', 'mpHours_', 'installPriceCollectionTrigger', 'collectMarketPrices'].map(fn).join('\n')
        + '\nthis.__ens = mpEnsureSettings_; this.__hours = mpHours_; this.__inst = installPriceCollectionTrigger; this.__col = collectMarketPrices;', e.ctx);
      return e;
    }
    const HEAD = [['키', '값', '설명', '구분'], ['트리거시각', '1', '뉴스', '자재시황']];
    let e = env({ settings: HEAD, hour: 2 });
    const added = e.ctx.__ens();
    t('A1 두 줄 없으면 맨 아래 추가(시세수집시각 2 · 리포트게시시각 6 · 구분 자재시황) + 캐시 비움', added.join() === '시세수집시각,리포트게시시각' && e.rows.length === 4
      && e.rows[2][0] === '시세수집시각' && e.rows[2][1] === '2' && e.rows[3][0] === '리포트게시시각' && e.rows[3][1] === '6' && e.rows[3][3] === '자재시황' && e.inval === 1, e.rows);
    e = env({ settings: HEAD.concat([['리포트게시시각', '7', '내가 바꾼 설명', '자재시황']]), hour: 2 });
    e.ctx.__ens();
    t('A2 있는 줄(리포트게시시각 7)은 값·설명 그대로, 없는 줄만 추가 · 다시 해도 추가 없음', e.rows.length === 4 && e.rows[2][1] === '7' && e.rows[2][2] === '내가 바꾼 설명' && e.rows[3][0] === '시세수집시각' && e.ctx.__ens().length === 0 && e.rows.length === 4, e.rows);
    const H = (a, b) => env({ settings: HEAD.concat([['시세수집시각', a], ['리포트게시시각', b]]), hour: 2 }).ctx.__hours();
    t('A3 시각 읽기: 3·7 그대로 / 잘못된 값 → 기본 / 수집 ≥ 리포트 → 둘 다 기본(2·6) + 메모', H('3', '7').price === 3 && H('3', '7').report === 7 && H('x', '').price === 2 && H('x', '').report === 6
      && H('6', '6').price === 2 && H('6', '6').report === 6 && /맞지 않음/.test(H('7', '6').note) && JSON.stringify(env({ settings: HEAD, hour: 2 }).ctx.__hours()) === JSON.stringify({ price: 2, report: 6, note: '' }));
    e = env({ settings: HEAD.concat([['시세수집시각', '3'], ['리포트게시시각', '7']]), hour: 2 });
    e.ctx.__inst();
    t('A4 예약 등록 = 설정 시각(3시) + 걸린 시각 기록', e.triggers.length === 1 && e.triggers[0].atHour === 3 && e.props.MP_PRICE_TRIGGER_HOUR === '3', { tr: e.triggers, props: e.props });
    // 수집 실행(시트 오류로 실패 흉내) — 재시도 끝 = 리포트 시각 1시간 전
    e = env({ settings: HEAD.concat([['시세수집시각', '2'], ['리포트게시시각', '8']]), hour: 6, ssThrows: true, props: { MP_PRICE_TRIGGER_HOUR: '2' } });
    e.ctx.__col();
    t('A5 리포트 8시면 6시 실패도 1시간 뒤 다시(예전엔 5시까지만)', e.triggers.some(x => x.after === 3600000) && e.mails.length === 0, { tr: e.triggers, mails: e.mails });
    e = env({ settings: HEAD.concat([['시세수집시각', '2'], ['리포트게시시각', '6']]), hour: 5, ssThrows: true, props: { MP_PRICE_TRIGGER_HOUR: '2' } });
    e.ctx.__col();
    t('A6 리포트 6시면 5시 실패 → 다시 안 하고 메일("5시까지 … 내일 2시")', !e.triggers.some(x => x.after) && e.mails.length === 1 && /5시까지 다시 시도/.test(e.mails[0]) && /내일 2시에/.test(e.mails[0]), e.mails);
    e = env({ settings: HEAD.concat([['시세수집시각', '2'], ['리포트게시시각', '6']]), hour: 4, ssThrows: true, props: { MP_PRICE_TRIGGER_HOUR: '3' } });
    e.ctx.__col();
    t('A7 다시 하기 예약을 건 날은 수집 예약을 바꾸지 않음', e.triggers.length === 1 && e.triggers[0].after === 3600000 && e.props.MP_PRICE_TRIGGER_HOUR === '3', { tr: e.triggers, props: e.props });
    e = env({ settings: HEAD, hour: 2, props: {} });
    e.ctx.__col();
    t('A8 첫 실행: 두 줄을 만들고 · 걸린 시각 기록이 없으니 예약을 2시로 다시 걸고 기록', e.rows.length === 4 && e.triggers.some(x => x.atHour === 2) && e.props.MP_PRICE_TRIGGER_HOUR === '2', { rows: e.rows.length, tr: e.triggers, props: e.props });
    e = env({ settings: HEAD.concat([['시세수집시각', '1'], ['리포트게시시각', '6']]), hour: 2, props: { MP_PRICE_TRIGGER_HOUR: '2' } });
    e.ctx.__col();
    t('A9 설정을 1시로 바꾸면 다음 수집 끝에 예약을 1시로(내일부터)', e.triggers.some(x => x.atHour === 1) && e.props.MP_PRICE_TRIGGER_HOUR === '1', { tr: e.triggers });
    e = env({ settings: HEAD.concat([['시세수집시각', '2'], ['리포트게시시각', '6']]), hour: 2, props: { MP_PRICE_TRIGGER_HOUR: '2' } });
    e.ctx.__col();
    t('A10 설정과 예약이 같으면 예약을 건드리지 않음', e.triggers.length === 0 && e.deleted === 0, { tr: e.triggers });
    t('A11 리포트 시각 키·기본값이 Cloud Run과 같음', /MP_REPORT_HOUR_KEY_ = '리포트게시시각'/.test(code) && R.REPORT_HOUR_KEY === '리포트게시시각' && /MP_REPORT_HOUR_DEFAULT_ = 6;/.test(code) && R.REPORT_HOUR_DEFAULT === 6);
  }

  // 2026-12-24 ①·② 근거 보완: 근거(url_citation·검색 주소)가 없을 때만 요약에서 지운 링크를 K열로
  {
    const LNK = '{"title":"염산, 1주 상승","summary":"염산은 톤당 486위안으로 1주 2% 올랐다. ([sunsirs.com](https://www.sunsirs.com/es/prodetail-1234.html)) 자세히는 https://news.example.cn/a/88."}';
    const k1 = JSON.parse(R.citationsK(R.readResponses(resp(LNK, [], 2)), R.parseAnswer(LNK).strippedUrls));
    t('K1 근거 0개 + 요약에 링크 → K에 지운 주소 2개, 제목 = 사이트 이름({t,u} 모양 그대로)', k1.length === 2 && k1[0].t === 'www.sunsirs.com' && k1[0].u === 'https://www.sunsirs.com/es/prodetail-1234.html' && k1[1].u === 'https://news.example.cn/a/88' && k1.every(x => Object.keys(x).join() === 't,u'), k1);
    t('K2 요약 글에는 링크가 남지 않음', !/https?:|\]\(/.test(R.parseAnswer(LNK).summary), R.parseAnswer(LNK).summary);
    const ODD = '{"title":"형석 보합","summary":"형석은 보합. 출처 [x](https://totally-made-up-source.xyz/price?id=1)"}';
    const k3 = JSON.parse(R.citationsK(R.readResponses(resp(ODD, [], 1)), R.parseAnswer(ODD).strippedUrls));
    t('K3 이상한(지어낸 듯한) 도메인이라도 근거가 0개면 K에 넣음(사용자 결정 12/24)', k3.length === 1 && k3[0].u === 'https://totally-made-up-source.xyz/price?id=1' && k3[0].t === 'totally-made-up-source.xyz', k3);
    const k4 = JSON.parse(R.citationsK(R.readResponses(resp(LNK, [cite('https://real.com/1', '기사')], 1)), R.parseAnswer(LNK).strippedUrls));
    t('K4 url_citation이 있으면 지운 링크는 안 씀', k4.length === 1 && k4[0].u === 'https://real.com/1', k4);
    const k5 = JSON.parse(R.citationsK(R.readResponses(resp(LNK, [], 1, ['https://src.com/9'])), R.parseAnswer(LNK).strippedUrls));
    t('K5 검색 주소가 있으면 지운 링크는 안 씀', k5.length === 1 && k5[0].u === 'https://src.com/9', k5);
    t('K6 링크도 근거도 없으면 K = [] (예전 그대로)', R.citationsK(R.readResponses(resp(ANS, [], 2)), R.parseAnswer(ANS).strippedUrls) === '[]');
    t('K7 기존 호출(두 번째 값 없이)은 예전과 같은 결과', R.citationsK(R.readResponses(resp(ANS, [], 2, ['https://src.com/9']))) === JSON.stringify([{ t: 'src.com', u: 'https://src.com/9' }]));
    t('K8 근거 출처 표시: citation / search / text / none', R.kSource(R.readResponses(resp(ANS, [cite('https://a.com/1')], 1)), []) === 'citation' && R.kSource(R.readResponses(resp(ANS, [], 1, ['https://b.com/1'])), []) === 'search'
      && R.kSource(R.readResponses(resp(ANS, [], 1)), ['https://c.com/1']) === 'text' && R.kSource(R.readResponses(resp(ANS, [], 1)), []) === 'none');
    const st = [{ name: '염산', item: 'Hydrochloric acid', id: '1234', value: 486, unit: '위안/톤', date: '2026-12-23', w1: 2, m1: null, m3: null }];
    const mk = await R.makeText({ postName: '염산' }, st, { deadlineMs: Date.now() + 200000, callTimeoutMs: 1000, now: Date.now,
      callAi: async () => ({ httpStatus: 200, ms: 5, json: resp(LNK, [], 3), tokens: 10 }) });
    t('K9 makeText ②: searches 3 · cites 0 · sources 0 · kFrom text · 지운 링크 2개 중 그 원자재 것 1개(12/30 이름 규칙 — 항목번호 1234)', mk.mode === 'ai' && mk.searches === 3 && mk.cites === 0 && mk.sources === 0 && mk.kFrom === 'text' && mk.kCount === 1 && /-1234\.html$/.test(JSON.parse(mk.k)[0].u), mk);
  }

  // 2026-12-24 다안: K열 근거 사이트 목록(화이트리스트)
  {
    const A = R.allowList({}).list;
    t('W1 설정 줄 없음 → 기본 목록(sunsirs.com 포함, 15곳)', R.allowList({}).from === 'default' && A.indexOf('sunsirs.com') >= 0 && A.length === 15, A);
    const s1 = R.allowList({ '리포트근거사이트': ' https://www.ICIS.com/x , sunsirs.com\nlme.com; 잘못된값 ' });
    t('W2 설정 B칸 → 소문자·www·주소 꼬리 정리, 잘못된 값 버림', s1.from === 'sheet' && JSON.stringify(s1.list) === '["icis.com","sunsirs.com","lme.com"]', s1);
    t('W3 B칸이 비면 기본 목록', R.allowList({ '리포트근거사이트': '  ' }).from === 'default');
    t('W4 하위 주소 허용(corp.sunsirs.com) · 닮은 주소 거절(xsunsirs.com·sunsirs.com.evil.cn)', R.isAllowed_('https://corp.sunsirs.com/a', A) && R.isAllowed_('https://www.icis.com/p', A)
      && !R.isAllowed_('https://xsunsirs.com/a', A) && !R.isAllowed_('https://sunsirs.com.evil.cn/a', A) && !R.isAllowed_('ftp://sunsirs.com', A));
    const pulp = ['https://biz.chunichi.co.jp/a', 'https://sugar-rinsan.stores.jp/b', 'https://jwba.or.jp/c', 'https://shopping.yahoo.co.jp/d', 'https://corp.sunsirs.com/e'];
    const kp = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 4, pulp)), [], A));
    t('W5 검색 주소는 목록에 있는 것만(펄프 시험 5개 → sunsirs 1개)', kp.length === 1 && kp[0].t === 'corp.sunsirs.com', kp);
    const kc = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [cite('https://blog.example.jp/x', '블로그')], 1, pulp)), [], A));
    t('W6 url_citation은 목록과 상관없이 그대로(목록 밖 사이트여도)', kc.length === 1 && kc[0].u === 'https://blog.example.jp/x', kc);
    const kt = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 2, ['https://shopping.yahoo.co.jp/d'])), ['https://www.chemanalyst.com/n/1', 'https://made-up.xyz/p'], A));
    t('W7 검색 주소가 다 걸러지면 → 지운 링크 중 목록에 있는 것', kt.length === 1 && kt[0].u === 'https://www.chemanalyst.com/n/1' && R.kSource(R.readResponses(resp(ANS, [], 2, ['https://shopping.yahoo.co.jp/d'])), ['https://www.chemanalyst.com/n/1'], A) === 'text', kt);
    t('W8 다 걸러지면 K = [] · 근거 출처 none', R.citationsK(R.readResponses(resp(ANS, [], 2, ['https://shopping.yahoo.co.jp/d'])), ['https://made-up.xyz/p'], A) === '[]'
      && R.kSource(R.readResponses(resp(ANS, [], 2, ['https://shopping.yahoo.co.jp/d'])), ['https://made-up.xyz/p'], A) === 'none');
    t('W9 목록을 안 주면(예전 호출) 거르지 않음 — K3(이상한 도메인)·C 시험과 같은 결과', JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 1, pulp)))).length === 5);
    const mk = await R.makeText({ postName: '펄프' }, [{ name: '펄프', item: 'Pulp', id: '1', value: 5000, unit: '위안/톤', date: '2026-12-23', w1: 1, m1: null, m3: null }],
      { deadlineMs: Date.now() + 200000, callTimeoutMs: 1000, now: Date.now, allow: A, callAi: async () => ({ httpStatus: 200, ms: 5, json: resp(ANS, [], 4, pulp.slice(0, 4).concat('https://corp.sunsirs.com/pulp-e')), tokens: 10 }) });
    t('W10 makeText: 검색 4번×5주소 = sources 20 · 목록 통과 4(같은 주소 반복 포함 — 5-가-1과 같은 세는 법) · kFrom search · K 1개(같은 주소 1번)', mk.sources === 20 && mk.sourcesAllowed === 4 && mk.kFrom === 'search' && mk.kCount === 1, mk);
  }

  // 2026-12-24 나안: 같은 사이트는 K열에 1개만(검색 주소·지운 링크). url_citation은 그대로.
  {
    const A = R.allowList({}).list;
    const pp = ['https://www.ptonline.com/a', 'https://tradingeconomics.com/b', 'https://www.sunsirs.com/c', 'https://sunsirs.com/d', 'https://corp.sunsirs.com/e', 'https://www.ptonline.com/f', 'https://shopping.example.jp/g'];
    const k1 = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 3, pp)), [], A));
    t('S1 같은 사이트 여러 페이지 → 처음 1개만(sunsirs 3곳·ptonline 2곳 → 각 1), 다른 사이트는 유지 · 순서 그대로', k1.length === 3
      && k1.map(x => x.u).join() === 'https://www.ptonline.com/a,https://tradingeconomics.com/b,https://www.sunsirs.com/c', k1);
    t('S2 www·하위 주소도 같은 사이트로 봄(www.sunsirs.com·corp.sunsirs.com → sunsirs.com)', R.siteKey_('https://www.sunsirs.com/x', A) === 'sunsirs.com' && R.siteKey_('https://corp.sunsirs.com/x', A) === 'sunsirs.com'
      && R.siteKey_('https://jp.tradingeconomics.com/x', A) === 'tradingeconomics.com' && R.siteKey_('https://www.other.org/x', null) === 'other.org');
    const k3 = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [cite('https://www.icis.com/1', '기사1'), cite('https://www.icis.com/2', '기사2')], 1, pp)), [], A));
    t('S3 (12/25 ①) url_citation도 같은 사이트 1개만(icis 2곳 → 처음 1개)', k3.length === 1 && k3[0].u === 'https://www.icis.com/1', k3);
    const k3b = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [cite('https://sunsirs.com/a', 'SunSirs A'), cite('https://www.sunsirs.com/b', 'SunSirs B'), cite('https://www.met-magazine.example/x', '기사')], 2, pp)), [], A));
    t('S3b (12/25 펄프 모양) url_citation sunsirs 2개 + 목록 밖 기사 → sunsirs 1개 + 기사 1개(목록 밖도 그대로)', k3b.length === 2 && k3b[0].u === 'https://sunsirs.com/a' && k3b[1].u === 'https://www.met-magazine.example/x' && k3b[1].t === '기사', k3b);
    const k3c = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [cite('https://blog.example.jp/1', '블로그1'), cite('https://www.blog.example.jp/2', '블로그2'), cite('https://other.example/3', '다른')], 1, pp)), [], A));
    t('S3c 목록 밖 url_citation끼리도 같은 사이트(www만 다름)면 1개 · 다른 사이트는 유지', k3c.length === 2 && k3c.map(x => x.u).join() === 'https://blog.example.jp/1,https://other.example/3', k3c);
    const k4 = JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 1, ['https://shopping.example.jp/g'])), ['https://www.chemanalyst.com/1', 'https://chemanalyst.com/2', 'https://icis.com/3'], A));
    t('S4 지운 링크(text)에도 사이트 1개 규칙', k4.length === 2 && k4[0].u === 'https://www.chemanalyst.com/1' && k4[1].u === 'https://icis.com/3', k4);
    const many = ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com'].map(d => 'https://' + d + '/p');
    t('S5 사이트가 6곳이면 최대 5개(K_MAX 그대로)', JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 1, many)))).length === 5);
    t('S6 목록 없이 부른 예전 호출도 같은 사이트 1개(www만 뺀 이름 기준)', JSON.parse(R.citationsK(R.readResponses(resp(ANS, [], 1, ['https://www.x.com/1', 'https://x.com/2', 'https://y.com/3'])))).length === 2);
  }

  // 2026-12-29 5-가-3: 사이트 첫 화면 주소는 K열에 안 씀(첫 화면 빼기 → 사이트 1개 → 최대 5개)
  {
    const A = R.allowList({}).list;
    const us = function (cites, urls, extra) { return JSON.parse(R.citationsK(R.readResponses(resp(ANS, cites, 2, urls)), extra || [], A)).map(x => x.u); };
    const src = function (cites, urls, extra) { return R.kSource(R.readResponses(resp(ANS, cites, 2, urls)), extra || [], A); };
    const H = 'https://www.sunsirs.com/', A1 = 'https://www.sunsirs.com/uk/article-1.html', A2 = 'https://www.sunsirs.com/uk/article-2.html', P = 'https://www.procurementresource.com/resource-center/toluene-price-trends';
    const homes = ['https://www.sunsirs.com', H, 'http://sunsirs.com/#news', 'https://www.sunsirs.com/en/', 'https://www.sunsirs.com/uk', 'https://x.com/zh-cn/', 'https://x.com/index.html', 'https://x.com/en/index.php', 'https://x.com/?utm_source=openai'];
    const pages = [A1, P, 'https://x.com/?p=123', 'https://x.com/en/news', 'https://x.com/commodity/toluene', 'https://x.com/news', 'https://x.com/pp', 'https://x.com/news/index.html', 'https://tradingeconomics.com/commodity/naphtha?utm_source=openai'];
    t('H1 첫 화면으로 보는 주소(비었음·/·#·언어·지역·첫 파일·광고 꼬리표)', homes.every(R.isHome_), homes.filter(u => !R.isHome_(u)));
    t('H2 첫 화면이 아닌 주소(기사·?p=123·/en/news·/pp·/news/index.html)', !pages.some(R.isHome_), pages.filter(R.isHome_));
    t('H3 첫 화면만 → K []·근거 출처 none', us([], [H]).length === 0 && src([], [H]) === 'none');
    t('H4 첫 화면 + 기사 → 기사(첫 화면이 먼저 나와도)', us([], [H, A1]).join() === A1);
    t('H5 첫 화면 + 기사 + 기사 → 처음 기사 1개', us([], [H, A1, A2]).join() === A1);
    t('H6 여러 사이트가 모두 첫 화면 → K []', us([], [H, 'https://www.icis.com/', 'https://www.chemanalyst.com/en/']).length === 0);
    t('H7 (12/29 톨루엔 모양) 기사 1곳 + sunsirs 첫 화면 → 기사 1개만', us([], [P, H]).join() === P);
    t('H8 url_citation도 첫 화면은 뺌 · 첫 화면뿐이면 검색 주소로', us([cite(H, 'SunSirs'), cite(A1, '기사')], [P]).join() === A1 && us([cite(H, 'SunSirs')], [P]).join() === P && src([cite(H, 'SunSirs')], [P]) === 'search');
    t('H9 검색 주소가 첫 화면뿐이면 지운 링크로 · 지운 링크도 첫 화면은 뺌', us([], [H], [P]).join() === P && src([], [H], [P]) === 'text' && us([], [H], ['https://icis.com/']).length === 0);
    t('H10 첫 화면 5개가 앞에 있어도 최대 5개를 기사로 채움', us([], ['icis.com', 'lme.com', 'ptonline.com', 'chemanalyst.com', 'sunsirs.com'].map(d => 'https://' + d + '/').concat(['icis.com', 'lme.com', 'ptonline.com', 'chemanalyst.com', 'sunsirs.com', 'mysteel.net'].map(d => 'https://' + d + '/a/1'))).length === 5);
  }

  // 2026-12-23 첫 실제 실행 대응: summary 안 출처 링크 제거
  {
    const RP = require('../lib/reportPost');
    const a = RP.parseAnswer(JSON.stringify({ title: '알루미늄, 약세', summary: '하락 흐름을 보였다. 낮은 재고가 하락 폭을 제한했다. ([sunsirs.com](https://www.sunsirs.com/es/prodetail-482.html), [mysteel.net](https://www.mysteel.net/analysis/1))' }));
    t('L1 summary 끝 "([사이트](주소), …)" 묶음 제거', a.ok && a.summary === '하락 흐름을 보였다. 낮은 재고가 하락 폭을 제한했다.', a);
    t('L2 글 속 [글](주소) → 글, 맨 주소 제거', RP.stripLinks_('시세 [SMM](https://x.com/a) 기준 https://y.com/b') === '시세 SMM 기준 ');
    t('L3 링크 아닌 괄호(등락)는 그대로', RP.stripLinks_('19,716.67 위안/톤(1주 -0.6%)') === '19,716.67 위안/톤(1주 -0.6%)');
    t('L4 프롬프트에 "출처 링크·사이트 주소는 summary에 넣지 마"', /출처 링크·사이트 주소는 summary에 넣지 마/.test(RP.buildPrompt({ postName: 'PP' }, [])));
  }

  // 2026-12-30: 검색 주소는 그 원자재 이야기일 때만(12/23~12/30 실제 K열 주소로 시험)
  {
    const A = R.SOURCE_ALLOW_DEFAULT, M = (...x) => R.nameMatch_(x.map((y) => ({ item: y[0], id: y[1] })));
    const K = (urls, m, cites, strip) => JSON.parse(R.citationsK(R.readResponses(resp(ANS, cites || [], 1, urls)), strip || [], A, m)).map((x) => x.u);
    const zinc = M(['Zinc ingot', '431']), pp = M(['PP', '1311'], ['PP', '718']);
    const Z = ['https://www.stats.gov.cn/zwfwck/sjfb/202612/t20261214_1966062.html', 'https://sunsirs.com/jp/detail_news-38288.html', 'https://jp.tradingeconomics.com/commodity/lead'];
    t('M1 12/30 아연: 납 페이지·번호만 있는 주소는 빠짐 → 0개', K(Z, zinc).length === 0, K(Z, zinc));
    t('M2 납 뒤에 아연 페이지가 있으면 그것을 씀(이름 → 사이트 1개 순서)', K(Z.concat('https://tradingeconomics.com/commodity/zinc'), zinc).join() === 'https://tradingeconomics.com/commodity/zinc');
    t('M3 텅스텐(항목명 Ammonium paratungstate): 루테늄은 빠지고 tungsten은 남음', K(['https://www.chemanalyst.com/n/china-ruthenium-prices-46140', 'https://www.fastmarkets.com/n/tungsten-apt-price'], M(['Ammonium paratungstate', '1767'])).join() === 'https://www.fastmarkets.com/n/tungsten-apt-price');
    t('M4 PP: polypropylene·pp는 맞고 propylene은 아님', K(['https://tradingeconomics.com/commodity/polypropylene'], pp).length === 1 && K(['https://www.icis.com/a/hdpe-pp-and-naphtha'], pp).length === 1 && K(['https://www.icis.com/a/propylene-price'], pp).length === 0);
    t('M5 프로필렌: polypropylene·propylene-oxide는 다른 물질, propylene-price는 맞음', ['polypropylene-price', 'propylene-oxide-price'].every((x) => K(['https://www.icis.com/' + x], M(['Propylene', '505'])).length === 0) && K(['https://www.icis.com/propylene-price'], M(['Propylene', '505'])).length === 1);
    t('M6 SunSirs 품목 페이지는 항목번호로(431=아연 O, 482=알루미늄 X)', K(['https://www.sunsirs.com/fr/prodetail-431.html'], zinc).length === 1 && K(['https://www.sunsirs.com/fr/prodetail-482.html'], zinc).length === 0 && K(['https://www.sunsirs.com/commodity-price/petail-Zinc-ingot-431.html'], zinc).length === 1);
    t('M7 철(선재·열연강판): steel은 맞음', K(['https://www.mysteel.net/analysis/5154423-daily-chinas-steel-prices-lose-more-ground'], M(['Wire Rod', '740'], ['Hot rolled coil', '195'])).length === 1);
    t('M8 url_citation은 이름과 상관없이 그대로', K(Z, zinc, [cite('https://www.mysteel.net/h/ferrous/', '철강')]).join() === 'https://www.mysteel.net/h/ferrous/');
    t('M9 두 글자 항목명(PC·BR)은 풀어 쓴 이름만 — /br/(브라질) 같은 주소에 안 걸림', K(['https://www.icis.com/br/coffee'], M(['BR', '358'])).length === 0 && K(['https://www.icis.com/butadiene-rubber-price'], M(['BR', '358'])).length === 1);
    t('M10 지운 링크에도 같은 규칙 · 항목명이 없으면 거르지 않음', K([], zinc, [], ['https://www.icis.com/lead', 'https://www.icis.com/zinc']).join() === 'https://www.icis.com/zinc' && R.nameMatch_([{ item: '' }]) === null && K(Z, null).length === 3);
    t('M5b polypropylene-glycol은 PP도 프로필렌도 아님', K(['https://www.icis.com/polypropylene-glycol'], pp).length === 0 && K(['https://www.icis.com/polypropylene-glycol'], M(['Propylene', '505'])).length === 0);
    const nm = R.nameMiss_(['https://www.icis.com/a/bhkp-price?x=1#k', 'https://www.icis.com/pulp-price', 'https://www.icis.com/', 'https://news.metal.com/z'], A, M(['Wood pulp', '1']));
    t('N1 이름에서 빠진 주소만 남김(맞는 주소·첫 화면·목록 밖은 아님), ? 뒤는 뗌', nm.join() === 'https://www.icis.com/a/bhkp-price', nm);
    t('N2 최대 8개·한 주소 120자', (() => { const r = R.nameMiss_(Array.from({ length: 12 }, (_, i) => 'https://www.icis.com/' + i + 'q'.repeat(200)), A, M(['Wood pulp', '1'])); return r.length === 8 && r.every((u) => u.length === 120); })());
    t('N3 이름 규칙이 없으면 빈 목록', R.nameMiss_(['https://www.icis.com/a/b'], A, null).length === 0);
    t('M11 목록 밖 사이트 이름을 많이 나온 순으로', R.offSites_(['https://news.metal.com/a', 'https://www.yahoo.com/1', 'https://news.metal.com/b', 'https://sunsirs.com/x'], A).join() === 'news.metal.com,yahoo.com' && R.offSites_(['https://a.com'], null).length === 0);
    const z = await R.makeText({ postName: '아연' }, [{ name: '아연', item: 'Zinc ingot', id: '431', value: 24140, unit: '위안/톤', date: '2026-12-29', w1: 0, m1: null, m3: null }],
      { deadlineMs: 1e15, callTimeoutMs: 1000, now: () => 0, allow: A, callAi: async () => ({ httpStatus: 200, ms: 5, json: resp(ANS, [], 1, Z.concat('https://www.sunsirs.com/', 'https://news.metal.com/zinc')), tokens: 1 }) });
    t('M12 makeText 기록: 목록 통과 4 · 첫 화면 1 · 쓸 수 있는 것 0 · 목록 밖 1 · none', z.k === '[]' && z.sourcesAllowed === 4 && z.sourcesHome === 1 && z.sourcesUsable === 0 && z.offSites.join() === 'news.metal.com' && z.nameMiss.length === 3 && z.kFrom === 'none', z);
    // v1.28(7-가-2): 번호만 있는 SunSirs 기사는 「시황-기사」 표의 제목·날짜로(12/30 펄프 시험의 실제 기사 제목·날짜)
    const W = M(['Wood pulp', '1']), jp = (i) => 'https://sunsirs.com/jp/detail_news-' + i + '.html', NOW = Date.parse('2026-12-30T00:00:00Z');
    const B = R.newsBook([[37875, '2026-11-23', 'SunSirs: China Wood Pulp Prices Remain Weak; Expected to Fluctuate at Low Levels in the Near Term'], ['38049', '2026-11-30', 'SunSirs: China Wood Pulp Prices Rebound in November'],
      [30981, 46085, 'SunSirs: Pulp Price Hike Triggers Price Increases in Speciality Paper Sector'], [35620, '2026-12-01', 'SunSirs: China Corrugated Paper Prices Dip Slightly in August'], ['', '', ''], ['x', '2026-12-01', 'a'], [5, '12/1', 'a'], [6, '2026-12-01', ''], [7]]);
    t('P1 기사 번호: 언어판·petail은 같은 번호, 품목 페이지·다른 사이트는 아님', ['https://sunsirs.com/jp/detail_news-37875.html', 'https://www.sunsirs.com/commodity-news/petail-37875.html'].every((u) => R.newsId_(u) === '37875')
      && ['https://www.sunsirs.com/uk/prodetail-482.html', 'https://www.sunsirs.com/commodity-price/petail-Zinc-ingot-431.html', 'https://evil.com/uk/detail_news-1.html', 'https://sunsirs.com.evil.com/uk/detail_news-1.html'].every((u) => R.newsId_(u) === ''));
    t('P2 표 읽기: 숫자·글자 번호, 숫자로 바뀐 날짜, 모자란 줄은 버림', Object.keys(B).join() === '30981,35620,37875,38049' && B[30981].date === '2026-03-04' && B[38049].date === '2026-11-30' && !Object.keys(R.newsBook(null)).length, B);
    t('P3 판정: ok·old·name·none', ['37875', '30981', '35620', '99999'].map((i) => R.newsState_(B[i], W, '2026-12-30')).join() === 'ok,old,name,none');
    t('P4 90일째는 씀, 91일째는 오래됨', R.newsState_({ title: 'Pulp', date: '2026-10-01' }, W, '2026-12-30') === 'ok' && R.newsState_({ title: 'Pulp', date: '2026-09-30' }, W, '2026-12-30') === 'old');
    const run = async (urls, news, cites) => R.makeText({ postName: '펄프' }, [{ name: '펄프', item: 'Wood pulp', id: '1', value: 5000, unit: '위안/톤', date: '2026-12-29', w1: 1, m1: null, m3: null }],
      { deadlineMs: NOW + 200000, callTimeoutMs: 1000, now: () => NOW, allow: A, news, callAi: async () => ({ httpStatus: 200, ms: 5, json: resp(ANS, cites || [], 1, urls), tokens: 1 }) });
    const r1 = await run([35620, 30981, 37875, 38049, 37875, 99].map(jp), B);
    t('P5 맞는 기사만 근거로(영어판 주소·사이트 1개 — 2027-01-01부터 가장 최근 것), 결과 기록', JSON.parse(r1.k).map((x) => x.u).join() === 'https://www.sunsirs.com/uk/detail_news-38049.html' && r1.kFrom === 'search' && r1.news.join() === '99:none,30981:old,35620:name,37875:ok,38049:ok', r1);
    for (const [n, bk] of [['표가 비었어도', {}], ['표를 안 줘도', undefined]]) { const r3 = await run([jp(37875), 'https://www.icis.com/pulp-price'], bk);
      t('P6 ' + n + ' 리포트는 그대로, 그 기사만 뺌', r3.mode === 'ai' && JSON.parse(r3.k).map((x) => x.u).join() === 'https://www.icis.com/pulp-price' && r3.news.join() === '37875:none', r3); }
    const r5 = await run([jp(37875)], B, [cite('https://www.icis.com/pulp', 'x')]);
    t('P7 url_citation이 있으면 그것만', r5.kFrom === 'citation' && r5.news.length === 0, r5);
    const r6 = await run(Array.from({ length: 14 }, (_, i) => jp(100 + i)), B); t('P8 기록은 새 번호 10개까지', r6.news.length === 10 && r6.news[9] === '113:none', r6.news);
    // 기사가 아닌 안내 페이지(12/31 실제 주소)
    const BAD = ['https://www.sunsirs.com/china-suppliers/265/Sodium-sulfate-59014.html', 'https://www.sunsirs.com/serch-news-1-caustic%20soda.html', 'https://www.fastmarkets.com/industry-events/shanghai-pulp-week-2026/', 'https://www.icis.com/events/pulp-2026?x=1'];
    const GOOD = ['https://www.sunsirs.com/pt/prodetail-89.html', 'https://www.fastmarkets.com/insights/pulp-prices/', 'https://www.chemanalyst.com/Pricing-data/oxalic-acid-1556', 'https://www.mysteel.net/news/market-events-lift-steel', 'https://www.sunsirs.com/uk/detail_news-1.html', 'https://www.procurementresource.com/resource-center/lpg-price-trends', 'https://www.icis.com/a?u=/events/'];
    t('Q1 업체 소개·검색 결과·행사 안내는 기사 아님, 나머지는 그대로', BAD.every(R.isNotArticle_) && !GOOD.some(R.isNotArticle_), [BAD.map(R.isNotArticle_), GOOD.map(R.isNotArticle_)]);
    t('Q2 근거에서 빠짐(검색 주소·url_citation 모두)', K([BAD[2], 'https://www.fastmarkets.com/insights/pulp-prices/'], W).join() === 'https://www.fastmarkets.com/insights/pulp-prices/' && K([], W, [cite(BAD[2], 'a'), cite('https://www.icis.com/pulp', 'b')]).join() === 'https://www.icis.com/pulp');
    const idx = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.js'), 'utf8');
    t('Q3 서버가 SunSirs를 직접 열지 않음 · 표는 따로 읽어 실패해도 계속', !/fetchNewsPage_|fetch\([^)]*sunsirs/i.test(idx) && /readNewsBook_\(client\) \{\n  try \{/.test(idx) && !/시황-기사/.test(idx.slice(idx.indexOf('const REPORT_READ_RANGES'), idx.indexOf('const REPORT_READ_RANGES') + 400)));
  }

console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
