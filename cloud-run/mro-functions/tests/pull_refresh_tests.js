// node tests/pull_refresh_tests.js — 2026-11-30 설치한 앱(아이폰 홈 화면) 끌어서 새로고침(feed.html ptrSetup_ 묶음). 가짜 객체만, 네트워크 없음.
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const a = H.indexOf('const PTR_PULL_PX'), b = H.indexOf('\nptrSetup_();', a);
const CODE = H.slice(a, b);
function load(env) {
  const listeners = {};
  const scrolling = { scrollTop: env.scrollTop || 0 };
  const pill = { classList: { toggle() {} }, style: {} };
  const document = {
    scrollingElement: scrolling, documentElement: scrolling, body: { appendChild() {} }, activeElement: env.active || null,
    getElementById: (id) => (id === 'sidebar' ? { classList: { contains: () => !!env.sidebarOpen } } : id === 'ptr-pill' ? pill : null),
    addEventListener: (type, fn) => { listeners[type] = fn; }, createElement: () => pill
  };
  const nav = { standalone: env.standalone };
  const win = { matchMedia: () => ({ matches: false }) };
  const loc = { pathname: '/mro-market-intelligence/feed.html', replaced: null, replace(u) { this.replaced = u; } };
  const fns = new Function('document', 'navigator', 'window', 'location', 'currentView', 'wkInDirty_', 'perfInDirty_', 'setTimeout',
    CODE + '\nreturn { ptrCanStart_, ptrReloadUrl_, ptrDirty_, ptrSetup_, ptrStandalone_ };')(
    document, nav, win, loc, env.view || 'feed', () => !!env.wkDirty, () => !!env.perfDirty, () => {});
  return { fns, listeners, loc, pill };
}
const el = (cls, parent, scrollTop) => ({ matches: (sel) => sel.split(', ').some((s) => s === '.' + cls), parentElement: parent || null, scrollTop: scrollTop || 0 });
const inp = { matches: (sel) => sel.indexOf('input') >= 0 };
let x = load({ standalone: true });
t('P1 맨 위·아무것도 안 열림 → 시작 가능', x.fns.ptrCanStart_(el('card')) === true);
t('P2 화면이 조금이라도 내려가 있으면 안 함', load({ standalone: true, scrollTop: 5 }).fns.ptrCanStart_(el('card')) === false);
t('P3 왼쪽 메뉴 열림 / 입력 중(키보드) → 안 함', load({ standalone: true, sidebarOpen: true }).fns.ptrCanStart_(el('card')) === false && load({ standalone: true, active: inp }).fns.ptrCanStart_(el('card')) === false);
t('P4 품목 표처럼 안쪽 상자가 스크롤돼 있으면 안 함 / 맨 위면 함', x.fns.ptrCanStart_(el('cell', el('items-table-wrap', null, 30))) === false && x.fns.ptrCanStart_(el('cell', el('items-table-wrap', null, 0))) === true);
t('P5 등록 창(.item-form-overlay)·메뉴 안에서는 안 함', x.fns.ptrCanStart_(el('x', el('item-form-overlay'))) === false && x.fns.ptrCanStart_(el('sidebar')) === false);
t('U1 주간·확정 실적·성과평가는 같은 화면으로(?view=), 나머지는 첫 화면', load({ view: 'weekly' }).fns.ptrReloadUrl_() === '/mro-market-intelligence/feed.html?view=weekly'
  && load({ view: 'confirmed' }).fns.ptrReloadUrl_().endsWith('?view=confirmed') && load({ view: 'perf' }).fns.ptrReloadUrl_().endsWith('?view=perf') && load({ view: 'items' }).fns.ptrReloadUrl_() === '/mro-market-intelligence/feed.html');
// 손가락 흉내: 시작 → 내리기 → 떼기
function drag(env, dist) {
  const z = load(env); z.fns.ptrSetup_();
  if (!z.listeners.touchstart) return { z, none: true };
  z.listeners.touchstart({ touches: [{ clientY: 100 }], target: el('card') });
  z.listeners.touchmove({ touches: [{ clientY: 100 + dist }] });
  z.listeners.touchend({});
  return { z };
}
t('D1 설치한 앱: 160px 끌고 놓으면 새로고침', drag({ standalone: true }, 160).z.loc.replaced === '/mro-market-intelligence/feed.html');
t('D2 100px(절반 50 < 60)만 끌면 새로고침 안 함', drag({ standalone: true }, 100).z.loc.replaced === null);
const d3 = drag({ standalone: true, view: 'weekly', wkDirty: true }, 160);
t('D3 주간 실적에 저장 안 한 값 → 새로고침 안 하고 안내', d3.z.loc.replaced === null && d3.z.pill.textContent === '저장하지 않은 값이 있어 새로고침하지 않았어요');
t('D4 성과평가 저장 안 한 값도 같음', drag({ standalone: true, view: 'perf', perfDirty: true }, 160).z.loc.replaced === null);
t('D5 Safari·PC 브라우저(설치 앱 아님) → 아무 동작도 안 붙임(Safari 자체 기능 그대로)', drag({ standalone: false }, 160).none === true);
t('H1 ptrSetup_() 한 번 호출, 이벤트는 모두 passive(스크롤 막지 않음)', (H.match(/\nptrSetup_\(\);\n/g) || []).length === 1 && (CODE.match(/\{ passive: true \}/g) || []).length === 4);
console.log('pull_refresh_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
