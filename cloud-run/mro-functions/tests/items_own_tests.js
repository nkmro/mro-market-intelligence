// node tests/items_own_tests.js — 2026-12-09 품목 관리: 담당은 자기 품목만(getItemsTest). 사람·품목은 모두 가짜
const path = require('path'), fs = require('fs');
let pass = 0, fail = 0;
function t(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); } }
const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const i = src.indexOf('function itemsOwnOnly_('), j = src.indexOf('\n}\n', i) + 3;
const own = new Function(src.slice(i, j) + '; return itemsOwnOnly_;')();
const items = [{ itemId: 'A1', manager: '박태영', team: '동부' }, { itemId: 'A2', manager: ' 박태영 ', team: '동부' }, { itemId: 'A3', manager: '최상철', team: '동부' }, { itemId: 'A4', manager: '', team: '동부' }];
t('T1 담당 박태영 → 담당 칸이 박태영인 품목만(빈칸 앞뒤 무시) · 최상철·빈 담당 품목은 안 보임', own(items, { name: '박태영' }).map(function (x) { return x.itemId; }).join() === 'A1,A2');
t('T2 이름이 비면 아무것도 안 보임', own(items, { name: ' ' }).length === 0 && own(items, null).length === 0);
const g = src.slice(src.indexOf('exports.getItemsTest'), src.indexOf('exports.getCustomersTest'));
t('T3 getItemsTest: 담당(관리자 아님)은 itemsOwnOnly_ · 팀장 범위 규칙은 그대로', g.indexOf("if (viewer.role === '담당' && !isAdmin) {") > 0 && g.indexOf('resultItems = itemsOwnOnly_(items, viewer);') > 0 && g.indexOf("const scope = settings['팀장_열람범위'];") > 0);
console.log('items_own_tests: ' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
