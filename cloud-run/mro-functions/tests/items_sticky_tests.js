// node tests/items_sticky_tests.js — 2026-11-30 품목 관리: 스크롤해도 검색줄·표 머리글 고정(feed.html CSS) 시험
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
t('S1 검색줄: 보라 머리글 바로 아래에 붙음(sticky, 바탕색으로 아래 글자 가림)', H.indexOf('.items-toolbar { position: sticky; top: var(--header-stack-h, 0px); z-index: 4; background: var(--bg);') > 0);
t('S2 표 상자: 화면 높이 안에서 세로로 스크롤(확정·주간 실적 .wk-scroll과 같은 방식)', H.indexOf('.items-table-wrap { max-height: calc(100vh - var(--header-stack-h, 0px) - 130px); overflow: auto; }') > 0);
t('S3 표 머리글: 상자 위에 고정, 바탕색·아래 선', H.indexOf('.items-table thead th { position: sticky; top: 0; z-index: 2; background: var(--card); box-shadow: 0 1px 0 var(--border); }') > 0);
t('S4 머리글이 thead 안에 있음(고정 대상)', H.indexOf('<table class="items-table">\n<thead><tr><th>자재코드</th>') > 0);
t('S5 팀·상태 선택은 검색칸 바로 옆(마지막 상태 선택칸이 margin-right: auto), [+ 신규 등록]만 오른쪽 끝', H.indexOf('#items-status-filter { margin-right: auto; }') > 0 && H.indexOf('.items-toolbar select { padding: 8px 12px; border: 1px solid var(--border); border-radius: 6px; font-size: 13px; background: #fff; }') > 0);
// 상태 선택(2026-11-30): renderItemsTable의 거르기 줄을 그대로 꺼내 실행
const f0 = H.indexOf("const st = itemsState.filterStatus;"), f1 = H.indexOf('\n', H.indexOf("if (st) list = list.filter", f0));
const run = (st) => new Function('itemsState', 'list', H.slice(f0, f1) + '\nreturn list;')({ filterStatus: st }, [{ status: '활성' }, { status: '비활성' }, { status: '' }, { status: '활성' }]).length;
t('S6 상태: 기본 활성(2) / 비활성 = 활성 아닌 것 전부(2) / 전체(4)', /filterStatus: '활성'/.test(H) && run('활성') === 2 && run('비활성') === 2 && run('') === 4);
t('S7 상태 선택칸: 팀장·담당 모두 보임, 활성·비활성·전체 상태', H.indexOf('<select id="items-status-filter" onchange="onItemsStatusFilterChange()">') > 0 && H.indexOf("[['활성', '활성'], ['비활성', '비활성'], ['', '전체 상태']]") > 0);
console.log('items_sticky_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
