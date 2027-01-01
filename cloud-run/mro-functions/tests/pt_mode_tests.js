// 2026-12-31 재홍님: PT모드(실적 회의용) — 확정 실적·재고·선매출. feed.html 실제 함수를 가짜 문서에서 실행. 네트워크 0건, 가짜 값만
// 실행: (cloud-run/mro-functions 폴더에서) node tests/pt_mode_tests.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(x))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const cut = (a, b) => { const i = H.indexOf(a); if (i < 0) throw new Error('못 찾음 ' + a); return H.slice(i, H.indexOf(b, i)); };
function world(o) {
  const cls = new Set(), on = {}, log = [], doc = { fullscreenElement: null, body: { classList: { contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c), toggle: (c, v) => { (v === undefined ? !cls.has(c) : v) ? cls.add(c) : cls.delete(c); } } },
    documentElement: o.noFs ? {} : { requestFullscreen() { log.push('fs+'); if (o.reject) return Promise.reject(new Error('막힘')); doc.fullscreenElement = {}; return Promise.resolve(); } }, exitFullscreen() { log.push('fs-'); doc.fullscreenElement = null; if (on.fullscreenchange) on.fullscreenchange(); return Promise.resolve(); },
    addEventListener: (k, f) => { on[k] = f; }, getElementById: id => ({ style: { display: (id === 'confirmed-view') === (o.view !== 'stock') ? 'block' : 'none' } }) };
  const win = {}, ctx = vm.createContext({ document: doc, window: { addEventListener: (k, f) => { win[k] = f; } }, sp_: { tab: o.tab || '재고', open: null }, spMp_: null, session: { role: '팀장' }, cfRender_: () => log.push('cf'), spRender_: () => log.push('sp') });
  vm.runInContext(cut('function spWide_()', '\n') + '\n' + cut('function spWideBtn_(', 'function spTab_('), ctx);
  return { cls, on, log, doc, win, ctx };
}
let w = world({});
t('P1 켜기: PT + 전체 화면 + 다시 그림 1번 · 두 번 눌러도 한 번만', (w.ctx.pt_(true), w.ctx.pt_(true), w.cls.has('pt-mode') && w.log.join() === 'fs+,cf'), w.log);
w.ctx.pt_(false); t('P2 끝내기: PT와 전체 화면이 같이 풀리고 다시 그림 1번', !w.cls.has('pt-mode') && !w.doc.fullscreenElement && w.log.join() === 'fs+,cf,fs-,cf', w.log);
w = world({ view: 'stock' }); w.ctx.pt_(true); w.doc.fullscreenElement = null; w.on.fullscreenchange(); t('P3 전체 화면에서 Esc(브라우저가 풀어 줌) → PT도 끝남', !w.cls.has('pt-mode') && w.log.join() === 'fs+,sp,sp', w.log);
w = world({ reject: true }); w.ctx.pt_(true); const esc = { key: 'Escape' }; const a1 = w.cls.has('pt-mode'); w.cls.add('sp-wide'); w.win.keydown(esc); const a2 = !w.cls.has('pt-mode') && w.cls.has('sp-wide'); w.win.keydown(esc);
t('P4 전체 화면이 거절돼도 PT는 켜짐 · Esc 한 번 = PT 끝, 한 번 더 = 원래 크기', a1 && a2 && !w.cls.has('sp-wide'), [a1, a2]);
w = world({ noFs: true }); w.ctx.pt_(true); t('P5 전체 화면 기능이 없는 기기에서도 오류 없이 켜짐', w.cls.has('pt-mode'));
w = world({ view: 'stock', tab: '내입력' }); w.ctx.pt_(true); t('P6 재고·선매출: 내 입력 탭에서 켜면 재고 보고서로', w.ctx.sp_.tab === '재고');
w.ctx.sp_.open = { a: 1 }; w.win.keydown(esc); const b1 = w.ctx.sp_.open === null && w.cls.has('pt-mode'); w.doc.fullscreenElement = null; w.win.keydown(esc); t('P7 펼친 품목이 있으면 Esc는 그것부터 접음', b1 && !w.cls.has('pt-mode'));
w = world({}); const off = [w.ctx.ptEnd_(), w.ctx.ptKpi_([['매출 실적', '1', '계획 2']])], btn = w.ctx.spWideBtn_(false, ''), btn2 = w.ctx.spWideBtn_(false, '', true); w.ctx.pt_(true);
t('P8 요약 줄·끝내기 단추는 PT일 때만', off.join('') === '' && /PT 끝내기/.test(w.ctx.ptEnd_()) && /매출 실적<\/span><b>1<\/b><small>계획 2/.test(w.ctx.ptKpi_([['매출 실적', '1', '계획 2']])));
t('P9 [넓게 보기] 오른쪽에 [PT모드] · 담당 입력 화면에는 없음', btn.indexOf('넓게 보기') < btn.indexOf('PT모드') && btn.indexOf('PT모드') > 0 && btn2.indexOf('PT모드') < 0);
t('P10 다른 메뉴로 가면 PT·전체 화면도 풀림', /if \(view !== 'stock' && view !== 'confirmed'\) \{ document\.body\.classList\.remove\('sp-wide'\); ptOff_\(\); \}/.test(H));
// PT = 보기만: 확정 전 달이어도 입력 칸이 안 나옴
const edit = (pt) => { const c = vm.createContext({ ptOn_: () => pt, cf_: { res: { isAdmin: true }, fix: { 'g:가산': true } }, session: { role: '팀장' } }); vm.runInContext(['cfCanEdit_', 'cfFixer_', 'cfFixOn_', 'cfCanNote_'].map(n => cut('function ' + n + '(', '\n')).join('\n'), c); const s = { mine: true, done: false }, d2 = { twoStep: true }, d3 = {}; return [c.cfCanEdit_(s, d2), c.cfCanEdit_(s, d3), c.cfFixer_(d3), c.cfCanNote_({ name: '가산', subs: [s] }, d2), c.cfCanNote_({ name: '가산', subs: [s] }, d3)].map(Boolean); };
t('P11 PT에서는 이익·비고 입력이 모두 닫힘, 평소에는 그대로', edit(true).every(x => !x) && edit(false).every(x => x), [edit(true), edit(false)]);
// 2027-01-01 재홍님: [내 입력]에서 켰다가 끝내면 [내 입력]으로 복원 — 그 사이 직접 다른 탭·팀·달을 고르면 그대로
const back = (mid, tab) => { const z = world({ view: 'stock', tab: tab || '내입력' }); vm.runInContext(cut('function spTab_(', '\n') + '\n' + cut('function spOnly_(', '\n'), z.ctx); Object.assign(z.ctx.sp_, { team: '동부', ym: '2026-11', only: '' }); z.ctx.pt_(true); const inPt = z.ctx.sp_.tab; if (mid) mid(z); if (z.ctx.ptOn_()) z.ctx.pt_(false); return inPt + '>' + z.ctx.sp_.tab; };
const bk = [back(), back(z => { z.doc.fullscreenElement = null; z.on.fullscreenchange(); }), back(z => z.ctx.ptOff_()), back(z => z.ctx.spTab_('선매출')), back(z => z.ctx.spTab_('재고')), back(z => z.ctx.spOnly_('late')), back(z => { z.ctx.sp_.team = '서부'; }), back(z => { z.ctx.sp_.ym = '2026-10'; }), back(null, '목록')];
t('P12 탭 복원: 끝내기·Esc·다른 메뉴 = 내 입력, 탭을 고르거나 팀·달을 바꾸면 그대로', bk.join() === '재고>내입력,재고>내입력,재고>내입력,재고>선매출,재고>재고,재고>목록,재고>재고,재고>재고,목록>목록', bk);
{ const z = world({ view: 'stock', tab: '내입력' }); Object.assign(z.ctx.sp_, { team: '동부', ym: '2026-11' }); z.ctx.pt_(true); z.ctx.pt_(false); z.ctx.sp_.tab = '목록'; z.ctx.ptOff_(); t('P13 한 번 복원한 뒤에는 탭을 다시 건드리지 않음', z.ctx.sp_.tab === '목록', z.ctx.sp_.tab); }
setTimeout(() => { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }, 30); // 전체 화면 거절을 처리하지 않으면 그 사이 오류로 끝나 실패
