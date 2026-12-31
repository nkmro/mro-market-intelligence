// 시황 리포트 7-가-2 시험: Code.gs의 SunSirs 기사 제목·항목 이름 목록 수집. 2026-12-31 (네트워크·실제 시트 0건)
// 실행: node tests/sunsirs_lists_tests.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const code = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'apps-script', 'Code.gs'), 'utf8');
let pass = 0, fail = 0; const J = JSON.stringify;
function t(n, ok, x) { ok ? pass++ : fail++; if (!ok) console.log('FAIL ' + n + (x === undefined ? '' : '  -> ' + J(x).slice(0, 600))); }
const p2 = n => String(n).padStart(2, '0');
const day = ms => { const k = new Date(ms + 9 * 36e5); return k.getUTCFullYear() + '-' + p2(k.getUTCMonth() + 1) + '-' + p2(k.getUTCDate()); };
const fn = n => { const i = code.indexOf('\nfunction ' + n + '('); const r = code.slice(i + 1); return r.slice(0, r.indexOf('\n}\n') + 3); };
const BLOCK = code.slice(code.indexOf('const MP_NEWS_SHEET_'));
const BOT = '<html><head><meta name="robots" content="noindex"></head><script>document.cookie = "HW_CHECK" + "=" + 1;</script></html>';
// 12/31에 본 실제 모양: 이미지 링크 → 제목 링크 → 날짜. 옆 칸 추천 기사는 날짜가 없음
const art = (id, d, title) => `<div class="shl-news-item"><a href="https://www.sunsirs.com/commodity-news/petail-${id}.html"><img src="x"/></a><div class="shl-news-sellname"><a target="_blank" href="https://www.sunsirs.com/commodity-news/petail-${id}.html">${title}</a></div><div class="shl-news-selldate">${d} 15:06:06 SunSirs</div></div>`;
const side = '<div class="hot"><a href="https://www.sunsirs.com/commodity-news/petail-1.html">Side</a></div>';
const item = (id, n, s, v) => `<li data_id="${id}" data_name="x"><a href="y"><p>${n}</p><p>${s}</p><p>1</p><p>${v}</p><p>0%</p></a></li>`;
const ITEMS = '<!-- ' + item(999999, 'Old', 'x', '1') + ' -->' + Array.from({ length: 320 }, (_, i) => item(1000 + i, 'Item ' + i, i % 2 ? 'Chemical' : 'Rubber &amp; plastics', '1,234.50')).join('') + item(5, '', 'Chemical', '9') + item(1000, 'dup', 'x', '1');
function sheet(name) {
  const g = { name, rows: [], max: 1000, writes: 0, fmts: [] };
  g.s = { getLastRow: () => { let n = g.rows.length; while (n && !(g.rows[n - 1] || []).some(x => x !== '' && x !== undefined)) n--; return n; }, getMaxRows: () => g.max, insertRowsAfter: (r, n) => { if (r !== g.max) throw new Error('ins'); g.max += n; }, setFrozenRows() {},
    getRange: (r, c, nr, nc) => { nr = nr || 1; nc = nc || 1; if (r + nr - 1 > g.max) throw new Error('범위가 시트 밖'); return { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, k) => { const x = (g.rows[r - 1 + i] || [])[c - 1 + k]; return x === undefined ? '' : x; })),
      setValues: v => { if (g.failWrite) throw new Error('쓰기 실패'); if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('크기'); g.writes++; v.forEach((row, i) => { while (g.rows.length < r + i) g.rows.push([]); row.forEach((x, k) => { g.rows[r - 1 + i][c - 1 + k] = x; }); }); return { setFontWeight() {} }; },
      setNumberFormat: f => { g.fmts.push([c, f]); }, clearContent: () => { for (let i = 0; i < nr; i++) g.rows[r - 1 + i] = []; } }; } };
  return g;
}
// site: 기사 배열(새것부터), 1쪽 20건, 마지막 쪽 뒤로는 마지막 쪽을 되풀이(실제 사이트와 같음)
function env(o) {
  const e = { sheets: {}, urls: [], logs: [], mails: [], props: {}, now: Date.parse(o.now || '2026-12-31T02:10:00+09:00'), site: o.site, items: ITEMS, last: o.last || 100, clock: 0, slept: 0 };
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(e.now + e.clock); } static now() { return e.now + e.clock; } }
  const ss = { getSheetByName: n => e.sheets[n] ? e.sheets[n].s : null, insertSheet: n => { e.sheets[n] = sheet(n); return e.sheets[n].s; } };
  const ctx = { JSON, String, Number, Object, Array, Math, Date: D, isNaN, Error, ADMIN_EMAIL: 'a@b', getSS_: () => ss, Logger: { log: x => e.logs.push(String(x)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => e.props[k] || null, setProperty: (k, v) => { e.props[k] = v; }, deleteProperty: k => { delete e.props[k]; } }) },
    Utilities: { formatDate: d => day(d.getTime()), sleep: ms => { e.slept += ms; e.clock += ms; } }, MailApp: { sendEmail: (a, s, b) => e.mails.push(s + '\n' + b) },
    UrlFetchApp: { fetch: u => { e.urls.push(u); e.clock += 1300; const h = e.answer && e.answer(u); if (h) return { getResponseCode: () => h.code || 200, getContentText: () => h.html || '' };
      const m = /commodity-news\/list-(\d+)/.exec(u), pages = Math.min(Math.ceil(e.site.length / 20), e.last);
      const p = m && Math.min(Number(m[1]), pages); return { getResponseCode: () => 200, getContentText: () => m ? side + e.site.slice((p - 1) * 20, p * 20).map(a => art(...a)).join('') + '<!-- ' + art(77, '2026-01-01', 'c') + ' -->' : e.items }; } } };
  vm.createContext(ctx); vm.runInContext("const MP_LIST_URL_ = 'https://www.sunsirs.com/commodity-price/list-';\n" + fn('mpNum_') + BLOCK + '\nthis.setup = mpSetupLists; this.daily = mpCollectLists_; this.parse = mpParseNewsList_;', ctx);
  e.ctx = ctx; e.D = D; e.rows = n => (e.sheets[n] ? e.sheets[n].rows.slice(1).filter(r => r.length) : []);
  return e;
}
const N0 = Date.parse('2026-12-30T12:00:00+09:00'), mk = (n, from, perDay) => Array.from({ length: n }, (_, i) => [from - i, day(N0 - Math.floor(i / perDay) * 864e5), 'SunSirs: Title ' + (from - i)]);

let e = env({ site: mk(2000, 38896, 26) }); e.ctx.setup();
let R = e.rows('시황-기사');
t('S1 준비: 사이트 끝(100쪽)까지 1번에, 끝을 알아채고 멈춤', R.length === 2000 && e.urls.filter(u => /news/.test(u)).length === 101, [R.length, e.urls.length]);
t('S2 새 기사부터·날짜는 글자 서식·1,000줄 넘으면 시트를 늘림', R[0][0] === 38896 && R[1999][0] === 36897 && R[0][1] === '2026-12-30' && e.sheets['시황-기사'].fmts.some(f => f[0] === 2 && f[1] === '@') && e.sheets['시황-기사'].max === 2001, e.sheets['시황-기사'].max);
t('S3 6분 한도 안(한 장 1.3초 + 쉬는 0.7초)', e.clock < 280000, e.clock);
t('S4 옆 칸 추천 기사·주석은 안 들어감', !R.some(r => r[0] === 1 || r[0] === 77));
let I = e.rows('시황-항목');
t('S5 항목: 이름 빈 것·중복·주석 빼고 320개, 값은 숫자, &amp; 풀기', I.length === 320 && J(I[0]) === J([1000, 'Item 0', 'Rubber & plastics', 1234.5, '2026-12-31', '2026-12-31']), I[0]);
const w0 = R.length; e.ctx.setup(); t('S6 다시 실행해도 중복 없음', e.rows('시황-기사').length === w0 && e.rows('시황-항목').length === 320);

e.now += 864e5; e.clock = 0; e.urls.length = 0; e.site = mk(30, 38926, 26).map(a => [a[0], '2026-12-31', a[2]]).concat(e.site); e.ctx.daily();
R = e.rows('시황-기사');
t('D1 매일: 새 기사 30건만, 2쪽에서 멈춤 + 항목 1장', R.length === 2030 && R[0][0] === 38926 && J(e.urls.map(u => u.split('/').pop())) === '["list-1.html","list-2.html","list-rubber-plastics.html"]', e.urls);
e.urls.length = 0; const wr = e.sheets['시황-기사'].writes; e.ctx.daily();
t('D2 새 기사가 없으면 1쪽만 보고 시트에 안 씀', e.urls.length === 2 && e.sheets['시황-기사'].writes === wr);
I = e.rows('시황-항목'); t('D3 항목: 처음 본 날은 그대로, 마지막 본 날만 바뀜', I[0][4] === '2026-12-31' && I[0][5] === '2027-01-01', I[0]);
e.items = ITEMS.replace(item(1001, 'Item 1', 'Chemical', '1,234.50'), '') + item(2222, 'Chrome ore', 'Non-ferrous metals', '3,000'); e.now += 864e5; e.ctx.daily(); I = e.rows('시황-항목');
t('D4 새 항목 추가, 사라진 항목은 남기고 마지막 본 날로 구분', I.length === 321 && I.find(r => r[0] === 2222)[4] === '2027-01-02' && I.find(r => r[0] === 1001)[5] === '2027-01-01');
e.items = item(1, 'a', 'b', '1'); e.ctx.daily(); t('D5 항목이 300개보다 적으면 쓰지 않음', e.rows('시황-항목').length === 321 && e.props.MP_LISTS_FAIL === '1|2027-01-02', e.props);
e.items = ITEMS; e.now += 60 * 864e5; e.ctx.daily(); R = e.rows('시황-기사');
const keep = day(e.now - 100 * 864e5); t('D6 100일 지난 기사는 지움, 남은 줄에 찌꺼기 없음', R.length < 2030 && R.every(r => r[1] >= keep && r.length === 3) && !e.props.MP_LISTS_FAIL, [R.length, keep]);
R.forEach(r => { r[1] = new e.D(Date.parse(r[1] + 'T00:00:00+09:00')); }); e.site = [[39999, day(e.now), 'New']].concat(e.site); e.ctx.daily(); t('D7 날짜 칸이 시트 날짜로 바뀌어 있어도 글자로 되돌림', e.rows('시황-기사').every(r => /^\d{4}-\d\d-\d\d$/.test(r[1])) && e.rows('시황-기사')[0][0] === 39999);

e = env({ site: mk(400, 38896, 26) }); e.answer = () => ({ html: BOT }); e.ctx.daily();
t('B1 로봇 확인 페이지 → 1번만 부르고 그날은 멈춤, 시트에 안 씀, 메일 없음', e.urls.length === 1 && !e.rows('시황-기사').length && !e.rows('시황-항목').length && !e.mails.length && e.props.MP_LISTS_FAIL === '1|2026-12-31', [e.urls, e.props]);
e.ctx.daily(); t('B2 같은 날 다시 돌아도 하루로 셈', e.props.MP_LISTS_FAIL === '1|2026-12-31');
for (let i = 0; i < 4; i++) { e.now += 864e5; e.ctx.daily(); }
t('B3 3일째에 메일 1통만(4·5일째는 안 보냄)', e.mails.length === 1 && /3일째 못 받음/.test(e.mails[0]) && /로봇 확인/.test(e.mails[0]), e.mails);
e.answer = null; e.ctx.daily(); t('B4 다시 받아지면 횟수 지움·이어서 저장', !e.props.MP_LISTS_FAIL && e.rows('시황-기사').length === 300, e.rows('시황-기사').length);
t('B5 우회하는 코드 없음(쿠키·브라우저 흉내 없음)', !/document\.cookie|User-Agent|Cookie/i.test(BLOCK));
e = env({ site: mk(400, 38896, 26) }); e.answer = u => /news\/list-3/.test(u) ? { code: 500 } : null; e.ctx.daily();
t('B6 도중에 실패해도 받은 2쪽은 저장, 항목은 계속', e.rows('시황-기사').length === 40 && e.rows('시황-항목').length === 320 && !!e.props.MP_LISTS_FAIL);
e.answer = u => /news/.test(u) ? { html: '<html>new design</html>' } : null; e.now += 864e5; e.ctx.daily(); t('B7 모양이 바뀌면 실패로 셈, 예전 기사는 그대로', e.rows('시황-기사').length === 40 && /^2\|/.test(e.props.MP_LISTS_FAIL));
e.sheets['시황-기사'].failWrite = true; e.answer = null; e.site = mk(10, 39900, 26).concat(e.site); e.ctx.daily(); t('B8 쓰기 실패 → 예전 내용 남음', e.rows('시황-기사').length === 40);

const col = fn('collectMarketPrices'), iw = col.indexOf('mpCollectLists_()');
t('C1 시세 저장·메일·예약이 모두 끝난 뒤에, 따로 감싸서 부름', iw > col.indexOf('mpAiFailDigest_()') && iw > col.indexOf('.setValues(out)') && /try \{ mpCollectLists_\(\); \} catch/.test(col));
t('C2 시세 목록에 로봇 확인 페이지가 오면 다시 시도·메일로 이어지는 문구', /로봇 확인 페이지가 와서 읽지 못함\(목록 모양 아님\)/.test(col) && /HTTP\|모양\|모든 항목/.test(col));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
