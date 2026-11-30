// node tests/wk_gamagam_notice_tests.js — 2026-11-30 가마감 주차 입력 안내 팝업(feed.html wkGamagamNotice_, A안 = 들어올 때마다) 시험. 가짜 화면만.
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const HTML = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const a0 = HTML.indexOf('function wkGamagamNotice_('), code = HTML.slice(a0, HTML.indexOf('\n}\n', a0) + 3);
function makeEnv() {
  const added = [];
  const document = {
    getElementById: (id) => added.find((o) => o.id === id && !o.removed) || null,
    createElement: () => ({ className: '', id: '', innerHTML: '', onclick: null, remove() { this.removed = true; } }),
    body: { appendChild: (o) => added.push(o) }
  };
  const box = { arm: false };
  const api = new Function('document', 'escapeHtml', 'box', 'var wkGmgArm_ = false;\n' + code + '\nreturn { show: wkGamagamNotice_, arm: function () { wkGmgArm_ = true; }, armed: function () { return wkGmgArm_; } };')(document, (s) => String(s), box);
  return { api, added };
}
const D = { gamagam: true, canEdit: true, isCurrent: true, year: 2026, month: 11 };
let e = makeEnv();
e.api.arm(); e.api.show(D);
t('G1 들어올 때(메뉴·탭) + 가마감·입력 가능 → 팝업, 문구 그대로', e.added.length === 1 && e.added[0].id === 'wk-gmg-pop' && e.added[0].innerHTML.indexOf('이번 주 실적은 <b>가마감 실적</b>을 기입하는 주입니다!<br>최대한 <b>입고를 감안하여</b> 입력 바랍니다!') > 0 && e.added[0].innerHTML.indexOf('11월 가마감 실적 입력 주') > 0, e.added);
e.added[0].remove(); e.api.show(D);
t('G2 같은 화면에서 저장·팀 바꾸기로 다시 그려도 안 뜸', e.added.length === 1 && e.api.armed() === false);
e.api.arm(); e.api.show(D);
t('G3 다시 들어오면(메뉴·탭) 또 뜸 = 들어올 때마다', e.added.length === 2);
e = makeEnv();
[{ gamagam: false }, { canEdit: false }, { isCurrent: false }].forEach(function (x) { e.api.arm(); e.api.show(Object.assign({}, D, x)); });
t('G4 가마감 아님·입력 불가([입력 완료]·[팀 확정]으로 잠김)·지난 주차 → 안 뜸', e.added.length === 0);
e = makeEnv(); e.api.arm(); e.api.show(D); e.api.arm(); e.api.show(D);
t('G5 이미 떠 있으면 겹쳐 띄우지 않음', e.added.filter((o) => !o.removed).length === 1);
const ov = makeEnv(); ov.api.arm(); ov.api.show(D); const o = ov.added[0]; o.onclick({ target: o });
t('G6 바깥(회색) 누르면 닫힘', o.removed === true);
t('G7 wkRenderInput_ 끝에서 부름 · 메뉴(weekly)와 [우리 팀 입력] 탭에서 켬', HTML.slice(HTML.indexOf('function wkRenderInput_('), a0).indexOf('wkGamagamNotice_(d);') > 0
  && /if \(view === 'weekly'\) \{\nwkGmgArm_ = true;/.test(HTML) && HTML.indexOf("function wkSetTab_(t) { wkTab_ = t; if (t === 'in') wkGmgArm_ = true;") >= 0);
t('G8 var 선언(앞쪽 메뉴 코드가 먼저 실행돼도 오류 없음)', /\nvar wkGmgArm_ = false;/.test(HTML));
console.log('wk_gamagam_notice_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
