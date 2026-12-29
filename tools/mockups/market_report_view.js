// 시황 리포트 시안 그리기 (가짜 데이터) — market_report_mock.js가 feed.html 화면 틀 위에 이 파일을 넣어 그림
// 화면 이름: rpost4(시황 리포트 확정 시안) · rpost3(출처 전환 예시) · src3(자료 출처) · items/itemform(품목 관리)
// 시황 리포트 시안 — 실제 feed.html 안에 끼워 넣어 그리는 코드(가짜 값만). window.__rpDraw(screen) : 'week' | 'detail' | 'src'
(function () {
  const CSS = `
  .rp { max-width: 1240px; margin: 0 auto; padding: 4px 0 30px; color: var(--text); }
  .rp * { box-sizing: border-box; }
  .rp-card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; }
  .rp-h { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
  .rp-h b { font-size: 15px; color: var(--accent); } .rp-h small { font-size: 11.5px; color: var(--text-muted); }
  .rp-up { color: #c0392b; } .rp-dn { color: #1f5fbf; } .rp-flat { color: #6b6880; } .rp-mut { color: var(--text-muted); }
  .rp-tag { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: #efeaf8; color: #5a4a9a; white-space: nowrap; }
  .rp-tag.d { background: #e6f4ec; color: #1d6b43; } .rp-tag.m { background: #fdf3dc; color: #946a0a; } .rp-tag.x { background: #f1f1f4; color: #6b6880; } .rp-tag.r { background: #fbe9e7; color: #b3413a; }
  .rp-num { font-variant-numeric: tabular-nums; }
  /* 머리 */
  .rp-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .rp-title { display: flex; align-items: center; gap: 10px; } .rp-title h2 { margin: 0; font-size: 21px; font-weight: 800; letter-spacing: -.01em; }
  .rp-prep { font-size: 11px; font-weight: 800; color: #fff; background: #7c5aa8; border-radius: 5px; padding: 2px 7px; }
  .rp-wk { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: 9px; padding: 6px 10px; font-size: 13px; font-weight: 700; background: #fff; }
  .rp-wk .ar { color: var(--text-muted); font-weight: 400; padding: 0 2px; cursor: pointer; }
  .rp-days { display: grid; grid-template-columns: repeat(5, minmax(0,1fr)); gap: 8px; margin-top: 14px; }
  .rp-day { border: 1px solid var(--border); border-radius: 11px; padding: 9px 11px; background: #fff; cursor: pointer; position: relative; }
  .rp-day .w { font-size: 11.5px; color: var(--text-muted); font-weight: 700; } .rp-day .n { font-size: 14px; font-weight: 800; margin-top: 2px; } .rp-day .s { font-size: 11px; color: var(--text-muted); margin-top: 3px; }
  .rp-day.on { border-color: #7c5aa8; background: #f6f2fd; box-shadow: inset 0 -3px 0 #7c5aa8; } .rp-day.on .n { color: var(--accent); }
  .rp-day.later { opacity: .55; } .rp-day .today { position: absolute; top: 8px; right: 9px; font-size: 10px; font-weight: 800; color: #fff; background: #e0533d; border-radius: 4px; padding: 0 5px; }
  /* 급변 띠 */
  .rp-alert { display: flex; align-items: center; gap: 10px; margin-top: 12px; padding: 10px 14px; border-radius: 11px; background: #fdecea; border: 1px solid #f3c4be; font-size: 13px; }
  .rp-alert b { color: #b3413a; } .rp-alert .go { margin-left: auto; font-size: 12px; font-weight: 700; color: #b3413a; white-space: nowrap; }
  /* 요약 */
  .rp-sum { display: grid; grid-template-columns: 1.6fr 1fr; gap: 12px; margin-top: 12px; }
  .rp-sum ul { margin: 0; padding-left: 18px; font-size: 13.5px; line-height: 1.75; } .rp-sum li b { font-weight: 700; }
  .rp-cnt { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .rp-cnt div { border-radius: 10px; padding: 10px 12px; background: #faf9fc; border: 1px solid #efedf3; } .rp-cnt small { display: block; font-size: 11px; color: var(--text-muted); } .rp-cnt b { font-size: 20px; }
  .rp-asof { margin-top: 8px; font-size: 11px; color: var(--text-muted); }
  /* 뿌리판 */
  .rp-roots { display: grid; grid-template-columns: repeat(6, minmax(0,1fr)); gap: 10px; }
  .rp-root { border: 1px solid var(--border); border-radius: 12px; padding: 11px 12px 9px; background: #fff; }
  .rp-root .n { font-size: 12.5px; font-weight: 700; } .rp-root .n small { display: block; font-weight: 400; color: var(--text-muted); font-size: 10.5px; margin-top: 1px; }
  .rp-root .v { font-size: 17px; font-weight: 800; margin-top: 6px; } .rp-root .c { font-size: 12px; font-weight: 700; }
  .rp-root svg { display: block; margin-top: 4px; width: 100%; height: 30px; }
  .rp-root .ft { display: flex; justify-content: space-between; align-items: center; margin-top: 4px; font-size: 10.5px; color: var(--text-muted); }
  /* 원자재 카드 */
  .rp-mats { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px; }
  .rp-mat { border: 1px solid var(--border); border-radius: 13px; padding: 13px 15px 12px; background: #fff; cursor: pointer; transition: border-color .15s, box-shadow .15s; }
  .rp-mat:hover { border-color: #b9aee0; box-shadow: 0 4px 14px rgba(58,47,110,.10); }
  .rp-mat .hd { display: flex; align-items: center; gap: 8px; } .rp-mat .hd .nm { font-size: 15.5px; font-weight: 800; } .rp-mat .hd .sig { margin-left: auto; font-size: 12px; font-weight: 800; padding: 3px 9px; border-radius: 999px; white-space: nowrap; }
  .sig.up { background: #fdecea; color: #b3413a; } .sig.dn { background: #e8f0fc; color: #1f5fbf; } .sig.fl { background: #f1f1f4; color: #6b6880; }
  .rp-chain { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 8px; font-size: 11.5px; }
  .rp-chain span { background: #f4f2f8; border-radius: 6px; padding: 2px 7px; color: #4b4566; } .rp-chain span.me { background: #3a2f6e; color: #fff; font-weight: 700; } .rp-chain i { font-style: normal; color: #b4aec6; }
  .rp-mat .mid { display: flex; align-items: flex-end; gap: 12px; margin-top: 10px; }
  .rp-mat .chg small { display: block; font-size: 11px; color: var(--text-muted); } .rp-mat .chg b { font-size: 19px; } .rp-mat .chg em { font-style: normal; font-size: 11px; color: var(--text-muted); margin-left: 4px; }
  .rp-mat .mid svg { margin-left: auto; }
  .rp-mat .why { margin-top: 8px; font-size: 12.5px; line-height: 1.55; color: #3d3a4f; }
  .rp-mat .ft { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 9px; border-top: 1px dashed #ebe8f2; font-size: 11.5px; color: var(--text-muted); flex-wrap: wrap; }
  .rp-mat .ft b { color: var(--text); font-weight: 700; } .rp-mat .ft .cm { margin-left: auto; }
  .rp-more { text-align: center; margin-top: 12px; font-size: 13px; font-weight: 700; color: var(--accent); }
  .rp-sec { margin-top: 16px; } .rp-sec > .rp-h { margin-bottom: 9px; }
  /* 상세 */
  .rp-back { font-size: 12.5px; color: var(--accent); font-weight: 700; cursor: pointer; }
  .rp-dh { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 8px; } .rp-dh h2 { margin: 0; font-size: 22px; font-weight: 800; }
  .rp-kpi { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 10px; margin-top: 12px; }
  .rp-kpi div { border: 1px solid var(--border); border-radius: 11px; padding: 10px 12px; background: #fff; } .rp-kpi small { display: block; font-size: 11px; color: var(--text-muted); } .rp-kpi b { font-size: 18px; } .rp-kpi em { font-style: normal; font-size: 11px; color: var(--text-muted); }
  .rp-two { display: grid; grid-template-columns: 1.45fr 1fr; gap: 12px; margin-top: 12px; }
  .rp-leg { display: flex; gap: 14px; font-size: 11.5px; color: var(--text-muted); flex-wrap: wrap; } .rp-leg i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; vertical-align: 3px; margin-right: 5px; }
  .rp-why { list-style: none; margin: 0; padding: 0; } .rp-why li { padding: 9px 0; border-top: 1px solid #f0eef4; font-size: 13px; line-height: 1.6; } .rp-why li:first-child { border-top: none; padding-top: 2px; }
  .rp-why .src { display: block; margin-top: 3px; font-size: 11px; color: var(--text-muted); }
  .rp-map { display: flex; align-items: stretch; gap: 0; margin-top: 4px; overflow-x: auto; }
  .rp-node { flex: 1; min-width: 132px; border: 1px solid var(--border); border-radius: 11px; padding: 10px 11px; background: #fff; }
  .rp-node.me { border-color: #3a2f6e; background: #f6f2fd; } .rp-node .k { font-size: 10.5px; color: var(--text-muted); font-weight: 700; } .rp-node .n { font-size: 14px; font-weight: 800; margin-top: 2px; }
  .rp-node .c { font-size: 12.5px; font-weight: 700; margin-top: 3px; } .rp-node p { margin: 5px 0 0; font-size: 11.5px; color: #55516a; line-height: 1.5; }
  .rp-arw { display: grid; place-items: center; width: 26px; flex: none; color: #b4aec6; font-size: 16px; }
  .rp-tbl { width: 100%; border-collapse: collapse; font-size: 13px; } .rp-tbl th { text-align: left; font-size: 11.5px; color: var(--text-muted); font-weight: 700; padding: 6px 8px; border-bottom: 1px solid var(--border); background: #faf9fc; }
  .rp-tbl td { padding: 8px; border-bottom: 1px solid #f0eef4; } .rp-tbl td.r, .rp-tbl th.r { text-align: right; } .rp-tbl tr:last-child td { border-bottom: none; }
  .rp-cmt { display: flex; gap: 10px; padding: 9px 0; border-top: 1px solid #f0eef4; font-size: 13px; } .rp-cmt:first-of-type { border-top: none; }
  .rp-av { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: #e9e4f6; color: #4d3f8f; font-weight: 800; font-size: 12px; flex: none; }
  .rp-cmt small { color: var(--text-muted); font-size: 11px; margin-left: 6px; }
  /* 자료 출처 */
  .rp-src { width: 100%; border-collapse: collapse; font-size: 13px; } .rp-src th { text-align: left; font-size: 11.5px; color: var(--text-muted); font-weight: 700; padding: 8px 10px; border-bottom: 1px solid var(--border); background: #faf9fc; white-space: nowrap; }
  .rp-src td { padding: 11px 10px; border-bottom: 1px solid #f0eef4; vertical-align: top; } .rp-src td .s { display: block; font-size: 11.5px; color: var(--text-muted); margin-top: 2px; }
  .rp-src tr.open td { background: #fbfaff; } .rp-src .ok { color: #1d6b43; font-weight: 700; } .rp-src .pri { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; background: #3a2f6e; color: #fff; font-size: 11.5px; font-weight: 800; }
  .rp-src .pri.b { background: #8d84b0; }
  .rp-items { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 2px; } .rp-items span { font-size: 11.5px; border: 1px solid #e6e2ef; border-radius: 6px; padding: 2px 7px; background: #fff; } .rp-items span em { font-style: normal; color: var(--text-muted); margin-left: 4px; font-size: 10.5px; }
  .rp-note { margin-top: 12px; font-size: 12px; color: var(--text-muted); line-height: 1.65; }

  /* v2: 품목 중심 */
  .rp-post .rts { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; font-size: 12px; } .rp-post .rts em { font-style: normal; font-size: 10.5px; color: var(--text-muted); background: #f4f2f8; border-radius: 4px; padding: 0 4px; margin-right: 2px; }
  .rp-post .rsrc { margin-top: 5px; font-size: 10.5px; color: var(--text-muted); }
  .rp-strip .sr { font-size: 11px; color: var(--text-muted); white-space: nowrap; }
  .rp-strip { display: flex; align-items: center; gap: 14px; overflow-x: auto; padding: 10px 14px; margin-top: 12px; }
  .rp-strip .lb { font-size: 12px; font-weight: 800; color: var(--accent); white-space: nowrap; }
  .rp-strip .it { white-space: nowrap; font-size: 12.5px; } .rp-strip .it b { font-weight: 700; margin-right: 4px; }
  .rp-strip .mo { margin-left: auto; font-size: 12px; color: var(--accent); font-weight: 700; white-space: nowrap; }
  .rp-prog { display: flex; align-items: center; gap: 12px; margin-top: 12px; flex-wrap: wrap; }
  .rp-prog .bar { flex: 1; min-width: 160px; height: 8px; border-radius: 99px; background: #ece9f3; overflow: hidden; } .rp-prog .bar i { display: block; height: 100%; background: #7c5aa8; border-radius: 99px; }
  .rp-prog .tx { font-size: 13px; } .rp-prog .tx b { color: var(--accent); }
  .rp-prog .me { font-size: 12.5px; font-weight: 700; color: #b3413a; background: #fdecea; border-radius: 99px; padding: 3px 10px; white-space: nowrap; }
  .rp-seg2 { display: inline-flex; background: #f1eef9; border-radius: 8px; padding: 2px; } .rp-seg2 span { font-size: 12px; padding: 4px 11px; border-radius: 6px; color: var(--text-muted); cursor: pointer; white-space: nowrap; } .rp-seg2 span.on { background: #fff; color: var(--accent); font-weight: 700; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
  .rp-post { margin-top: 12px; padding: 0; overflow: hidden; }
  .rp-post .ph { padding: 14px 18px 12px; display: grid; grid-template-columns: 1fr auto; gap: 6px 16px; align-items: start; }
  .rp-post .ph .nm { font-size: 17px; font-weight: 800; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .rp-post .ph .rt { text-align: right; } .rp-post .ph .rt small { display: block; font-size: 11px; color: var(--text-muted); } .rp-post .ph .rt b { font-size: 18px; }
  .rp-post .why2 { grid-column: 1 / -1; font-size: 13px; line-height: 1.6; color: #3d3a4f; background: #faf9fc; border: 1px solid #f0eef4; border-radius: 10px; padding: 9px 12px; }
  .rp-post .why2 .src { margin-left: 6px; }
  .rp-post .why2 .lk { display: block; margin-top: 4px; font-size: 12px; font-weight: 700; color: var(--accent); }
  .rp-rows .hd2, .rp-rows .row { display: grid; grid-template-columns: 0.9fr 3fr 0.9fr; gap: 10px; align-items: center; padding: 9px 18px; font-size: 13px; }
  .rp-rows .hd2 { font-size: 11.5px; color: var(--text-muted); font-weight: 700; background: #faf9fc; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
  .rp-rows .row { border-bottom: 1px solid #f0eef4; cursor: pointer; } .rp-rows .row:hover { background: #faf9fc; } .rp-rows .row.ck { background: #f7f4fd; }
  .rp-rows .row .cu { font-weight: 600; } .rp-rows .row .st { display: flex; align-items: center; gap: 6px; justify-content: flex-end; font-size: 12.5px; }
  .rp-rows .row .dot { width: 18px; height: 18px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 11px; font-weight: 800; border: 1.5px solid #c9c3da; color: #c9c3da; }
  .rp-per { border-collapse: collapse; font-size: 12px; margin-left: auto; } .rp-per th { font-size: 10.5px; color: var(--text-muted); font-weight: 600; padding: 0 0 3px 12px; text-align: right; }
  .rp-per td { padding: 3px 0 3px 12px; text-align: right; white-space: nowrap; } .rp-per td:first-child { text-align: left; padding-left: 0; } .rp-per tbody tr:first-child td { border-bottom: 1px solid #eeebf4; padding-bottom: 5px; }
  .rp-per small { font-size: 10.5px; color: var(--text-muted); } .rp-per em { font-style: normal; font-size: 10px; color: var(--text-muted); background: #f4f2f8; border-radius: 4px; padding: 0 4px; margin-right: 4px; }
  .rp-rows .row .inm { font-weight: 600; color: #2b2840; }
  .rp-ch { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 5px; font-size: 11.5px; color: #55516a; }
  .rp-ch .m { background: #efe9fa; color: #5a3d8a; border-radius: 6px; padding: 2px 7px; font-weight: 700; }
  .rp-ch .r { background: #f3f2f6; border-radius: 6px; padding: 2px 7px; }
  .rp-ch .ar { color: #a39cb8; font-weight: 700; } .rp-ch .lb { color: #8a849c; font-size: 11px; }
  .rp-rows .row.ck .dot { background: #7c5aa8; border-color: #7c5aa8; color: #fff; }
  .fc { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 700; border-radius: 7px; padding: 3px 8px; white-space: nowrap; }
  .fc.up { background: #fdecea; color: #b3413a; } .fc.dn { background: #e8f0fc; color: #1f5fbf; } .fc.fl { background: #f1f1f4; color: #5f5b73; } .fc.no { background: #fff; color: #a29db5; border: 1px dashed #d6d1e3; font-weight: 600; }
  .fc em { font-style: normal; font-weight: 400; opacity: .8; }
  .rp-th { background: #fcfbfe; border-bottom: 1px solid #f0eef4; padding: 12px 18px 14px 18px; }
  .rp-form { border: 1px solid #ddd5ef; border-radius: 12px; background: #fff; padding: 12px 14px; }
  .rp-form .q { font-size: 12.5px; font-weight: 800; color: var(--accent); margin-bottom: 8px; }
  .rp-form .opts { display: flex; gap: 6px; flex-wrap: wrap; } .rp-form .opts span { font-size: 13px; border: 1px solid var(--border); border-radius: 8px; padding: 6px 11px; cursor: pointer; background: #fff; }
  .rp-form .opts span.on { border-color: #b3413a; background: #fdecea; color: #b3413a; font-weight: 800; }
  .rp-form .row2 { display: flex; gap: 8px; margin-top: 9px; flex-wrap: wrap; align-items: center; } .rp-form select, .rp-form .ta { border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; font-size: 13px; background: #fff; font-family: inherit; }
  .rp-form .ta { flex: 1; min-width: 200px; color: #3d3a4f; }
  .rp-form .btn { margin-left: auto; background: #3a2f6e; color: #fff; border-radius: 8px; padding: 7px 14px; font-size: 13px; font-weight: 700; white-space: nowrap; }
  .rp-form .hint { margin-top: 7px; font-size: 11.5px; color: var(--text-muted); }
  .rp-agg { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
  .rp-post .more { padding: 9px 18px 11px; font-size: 12.5px; color: var(--accent); font-weight: 700; }
  @media (max-width: 820px) {
    .rp-rows .hd2 { display: none; } .rp-rows .row { grid-template-columns: 1fr auto; gap: 4px 10px; padding: 10px 14px; }
    .rp-rows .row .it2 { grid-column: 1 / -1; } .rp-rows .row .st { grid-row: 1; grid-column: 2; }
    .rp-post .ph { grid-template-columns: 1fr; padding: 13px 14px 10px; } .rp-post .ph .rt { text-align: left; } .rp-th { padding: 12px 14px; }
  }
  @media (max-width: 820px) {
    .rp-days { grid-template-columns: repeat(5, minmax(104px, 1fr)); overflow-x: auto; } .rp-sum, .rp-two { grid-template-columns: 1fr; }
    .rp-roots { grid-template-columns: repeat(2, minmax(0,1fr)); } .rp-mats { grid-template-columns: 1fr; } .rp-kpi { grid-template-columns: repeat(2, minmax(0,1fr)); }
    .rp-title h2 { font-size: 18px; } .rp-dh h2 { font-size: 19px; } .rp-map { flex-direction: column; } .rp-arw { width: auto; height: 20px; transform: rotate(90deg); }
    .rp-node { min-width: 0; } .rp-src .hide-m { display: none; } .rp-card { padding: 14px 13px; }
  }`;
  function spark(a, w, h) {
    w = w || 120; h = h || 30;
    const mn = Math.min.apply(null, a), mx = Math.max.apply(null, a), sx = w / (a.length - 1);
    const pts = a.map(function (v, i) { return (i * sx).toFixed(1) + ',' + (h - 3 - (v - mn) / ((mx - mn) || 1) * (h - 6)).toFixed(1); }).join(' ');
    const up = a[a.length - 1] >= a[a.length - 2 >= 0 ? a.length - 5 : 0], c = up ? '#c0392b' : '#1f5fbf';
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline fill="none" stroke="${c}" stroke-width="1.7" stroke-linejoin="round" points="${pts}"/></svg>`;
  }
  function pct(c) { if (Math.abs(c) <= 0.05) return '<span class="rp-flat rp-num">– 0.0%</span>'; const cls = c > 0.05 ? 'rp-up' : c < -0.05 ? 'rp-dn' : 'rp-flat'; return `<span class="${cls} rp-num">${c > 0.05 ? '▲' : c < -0.05 ? '▼' : '–'}${Math.abs(c).toFixed(1)}%</span>`; }
  const DAYS = [['월', '수지', '12/14', 'on'], ['화', '용제·화학', '12/15', ''], ['수', '금속', '12/16', 'today'], ['목', '기초 화학품', '12/17', 'later'], ['금', '목재·천연물', '12/18', 'later']];
  function head(sub) {
    return `<div class="rp-card"><div class="rp-top"><div class="rp-title"><h2>시황 리포트</h2><span class="rp-prep">준비 중 · 관리자만 보임</span></div>
      <div class="rp-wk"><span class="ar">◀</span>2026년 12월 3주차<span class="ar">▶</span></div></div>
      ${sub === false ? '' : `<div class="rp-days">${DAYS.map(function (d) { return `<div class="rp-day ${d[3] === 'on' ? 'on' : d[3] === 'later' ? 'later' : ''}">${d[3] === 'today' ? '<span class="today">오늘</span>' : ''}<div class="w">${d[0]} · ${d[2]}</div><div class="n">${d[1]}</div><div class="s">${d[3] === 'later' ? '예정' : d[0] === '월' ? '원자재 12개' : d[0] === '화' ? '원자재 12개' : '원자재 13개'}</div></div>`; }).join('')}</div>`}</div>`;
  }
  const RP_CSS2 = `
  .rq-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:0 0 14px; }
  .rq-head h2 { font-size:18px; margin:0; } .rq-head .pr { font-size:11px; font-weight:700; color:#7a5b00; background:#fff4d6; border:1px solid #f0d58a; border-radius:10px; padding:1px 8px; }
  .rq-head .wk { margin-left:auto; font-size:12.5px; color:var(--text-muted); }
  .rq-kind { font-size:11px; font-weight:700; color:#5a3d8a; background:#efe9fa; border-radius:10px; padding:2px 8px; }
  .rq-price { border:1px solid var(--border); border-radius:10px; padding:12px 14px; margin:4px 0 12px; display:grid; grid-template-columns: auto 1fr; gap:6px 18px; align-items:center; }
  .rq-price .now { font-size:20px; font-weight:800; } .rq-price .now small { font-size:12px; font-weight:500; color:var(--text-muted); margin-left:4px; }
  .rq-price table { border-collapse:collapse; font-size:13px; justify-self:end; } .rq-price th { font-size:11px; color:var(--text-muted); font-weight:600; padding:0 0 2px 16px; text-align:right; } .rq-price td { padding:0 0 0 16px; text-align:right; font-weight:700; }
  .rq-price .src { grid-column:1/-1; font-size:11.5px; color:var(--text-muted); border-top:1px dashed var(--border); padding-top:7px; }
  .rq-uses { font-size:12.5px; color:var(--text-muted); margin:-2px 0 14px; } .rq-uses b { color:var(--text); }
  .item-row.rq { grid-template-columns: 1fr 2.6fr 0.9fr; }
  .rq-ch { display:flex; flex-wrap:wrap; align-items:center; gap:4px; margin-top:4px; font-size:11.5px; color:var(--text-muted); }
  .rq-ch .m { background:#efe9fa; color:#5a3d8a; border-radius:6px; padding:1px 7px; font-weight:700; }
  .rq-ch .r { background:#f3f2f6; border-radius:6px; padding:1px 7px; color:#55516a; } .rq-ch .r.cur { background:var(--blue-soft); color:var(--blue); font-weight:700; border:1px solid #c9d9f7; }
  .rq-ch .ar { color:#a39cb8; font-weight:700; }
  .rq-nm { font-weight:600; }
  .rq-ch .rk { cursor:pointer; border:1px solid #dcd8e6; background:#fff; } .rq-ch .rk.cur { border-color:#c9d9f7; } .rq-ch .rk.on { background:#3d2f6b; color:#fff; border-color:#3d2f6b; }
  .rq-pop { margin-top:6px; border:1px solid #d8d2e8; background:#fff; border-radius:8px; padding:8px 10px; box-shadow:0 2px 8px rgba(40,30,80,.08); max-width:360px; font-size:12.5px; }
  .rq-pop .t { display:flex; align-items:center; gap:6px; } .rq-pop .t small { color:var(--text-muted); } .rq-pop .x { margin-left:auto; color:var(--text-muted); cursor:pointer; }
  .rq-pop .g { display:flex; gap:14px; margin-top:4px; font-weight:700; } .rq-pop .s { margin-top:4px; font-size:11px; color:var(--text-muted); }
  .rq-kind, #rp-view .material-badge { white-space:nowrap; }
  @media (max-width: 700px) {
    #rp-view .post-head .bot-name { display:none; } #rp-view .material-badge { font-size:15px; }
    .item-row.rq { grid-template-columns: 1fr auto; gap:3px 10px; } .item-row.rq .rq-it { grid-column:1/-1; grid-row:2; } .item-row.rq .status { grid-row:1; grid-column:2; }
    .rq-price { grid-template-columns:1fr; } .rq-price table { justify-self:start; } .rq-price th, .rq-price td { padding-left:0; padding-right:16px; text-align:left; }
  }`;
  function rqCmt(av, role, name, time, text, depth, parent, first) {
    return `<div class="comment-item" style="margin-left:${depth * 24}px;"><div class="avatar role-${role}">${av}</div><div class="comment-body">
      ${parent ? `<div class="reply-to">↳ ${parent}에게 답장</div>` : ''}<div class="comment-head"><span class="name">${name}</span><span class="role">${role}</span>${first ? '<span class="role">· 최초 댓글</span>' : ''}<span class="time">· ${time}</span></div>
      <div class="comment-text">${text}</div><div class="comment-actions"><button class="comment-reply-btn">답장</button></div></div></div>`;
  }
  const SRC2_CSS = `
  .s2-seg { display:inline-flex; background:#f1eef9; border-radius:8px; padding:2px; } .s2-seg span { font-size:12px; padding:4px 10px; border-radius:6px; color:var(--text-muted); white-space:nowrap; cursor:pointer; }
  .s2-seg span.on { background:#fff; color:var(--accent); font-weight:700; box-shadow:0 1px 3px rgba(0,0,0,.08); } .s2-seg span.off { color:#c3bed2; cursor:not-allowed; }
  .s2-add { font-size:12px; color:var(--accent); font-weight:700; border:1px dashed #c9c0e0; border-radius:7px; padding:3px 9px; background:#fff; white-space:nowrap; cursor:pointer; }
  .s2-cnt { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; } .s2-cnt span { font-size:12px; background:#f6f5f9; border-radius:8px; padding:5px 10px; } .s2-cnt b { color:var(--text); }
  .s2-tbl td.v { white-space:nowrap; text-align:right; } .s2-tbl td.v small { display:block; font-size:11px; color:var(--text-muted); font-weight:400; }
  .s2-tbl tr.chg td { background:#fffbea; } .s2-save { display:flex; align-items:center; gap:10px; justify-content:flex-end; margin-top:12px; font-size:12.5px; color:var(--text-muted); }
  .s2-save .b { background:var(--accent); color:#fff; font-weight:700; border-radius:8px; padding:8px 16px; font-size:13px; }
  .s2-flt { display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin-bottom:10px; }
  @media (max-width:700px){ .s2-tbl .hide-m { display:none; } }`;
  const IT_CSS = `
  .it-root { font-size:12px; color:#55516a; } .it-root .nm { background:#f3f2f6; border-radius:6px; padding:1px 7px; }
  .it-none { font-size:11.5px; font-weight:700; color:#946a0a; background:#fdf3dc; border-radius:6px; padding:1px 7px; white-space:nowrap; }
  .it-src { display:block; font-size:10.5px; color:var(--text-muted); margin-top:2px; }
  .it-chain { border:1px solid var(--border); border-radius:10px; padding:10px 12px; background:#fbfaff; font-size:12.5px; margin-top:8px; }
  .it-chain .row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; } .it-chain .lb { color:var(--text-muted); font-size:11.5px; width:62px; }
  .it-chain .ar { color:#a39cb8; font-weight:700; margin-left:62px; font-size:11px; }
  .it-chain .hint { color:var(--text-muted); font-size:11px; margin-top:6px; line-height:1.5; }
  .it-one .material-tag { font-weight:700; }`;
  function items() {
    const L = [
      ['A1000213457', '한빛정밀', '방청 청비닐 봉투', '박도윤', '동부', '폴리에틸렌', '에틸렌', 'OilPriceAPI', '활성'],
      ['A1000213462', '한빛정밀', 'PE 포대 25kg용', '박도윤', '동부', '폴리에틸렌', '에틸렌', 'OilPriceAPI', '활성'],
      ['A1000198821', '대성기공', 'PVC 호스 25A', '박도윤', '동부', 'PVC', '에틸렌', 'OilPriceAPI', '활성'],
      ['A1000187310', '대성기공', '폴리에스터 슬링벨트 2t', '박도윤', '동부', '폴리에스터', '파라자일렌', '생의사', '활성'],
      ['A1000176502', '세화산업', '골판지 박스 (대)', '곽민수', '동부', '골판지', '폐지', '한국환경공단', '활성'],
      ['A1000169944', '세화산업', '절삭유 수용성 20L', '곽민수', '동부', '광물유', null, null, '활성'],
      ['A1000154218', '가온테크', 'PP 결속끈 (백색)', '김하늘', '동부', 'PP', '프로필렌', '생의사', '활성'],
      ['A1000140075', '미래산업', '가성소다 25kg', '이지훈', '동부', '가성소다', '공업용 소금', '생의사', '활성']];
    const rows = L.map(function (r) { return `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td><b>${r[5]}</b></td>
      <td>${r[6] ? `<span class="it-root"><span class="nm">${r[6]}</span></span><span class="it-src">${r[7]}</span>` : '<span class="it-none">뿌리 미지정</span>'}</td><td><span class="item-status-badge active">${r[8]}</span></td></tr>`; }).join('');
    return `<div class="items-toolbar"><input type="text" class="items-search-input" placeholder="자재코드, 고객사, 품목명, 담당 검색"><select><option>동부</option></select><select><option>활성</option></select><button class="item-new-btn">+ 신규 등록</button></div>
      <div class="items-table-wrap"><table class="items-table"><thead><tr><th>자재코드</th><th>고객사</th><th>품목명</th><th>담당</th><th>팀</th><th>주원자재</th><th>뿌리 원료</th><th>상태</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function itemForm() {
    return `<div class="item-form-overlay" id="rp-itf"><div class="item-form-card">
      <div class="item-form-head"><div>📦 품목 수정</div><span class="team-lead-badge">팀장 전용</span></div>
      <div class="form-group"><label class="form-label">고객사</label><input class="form-input" value="한빛정밀"></div>
      <div class="form-group"><label class="form-label">품목명</label><input class="form-input" value="방청 청비닐 봉투"></div>
      <div class="form-group"><label class="form-label">MP자재코드 <span class="item-code-hint">(등록 후 수정 불가)</span></label><input class="form-input" value="A1000213457" readonly></div>
      <div class="form-row"><div class="form-group"><label class="form-label">담당</label><select class="form-input"><option>박도윤</option></select></div><div class="form-group"><label class="form-label">팀 / 지역</label><input class="form-input" value="동부" disabled></div></div>
      <div class="form-group it-one"><label class="form-label">주원자재 (원가 비중 1위 · 1개)</label><div class="material-tags"><span class="material-tag">폴리에틸렌 <span class="material-tag-remove">×</span></span></div>
        <button type="button" class="ai-suggest-btn">✨ AI 추천 다시 받기</button><div class="form-hint">품목명을 바꾸면 자동으로 다시 추천됩니다</div>
        <div class="it-chain"><div class="row"><span class="lb">주원자재</span><b>폴리에틸렌</b><span class="it-src" style="display:inline;margin:0">· 시세 있음 (생의사)</span></div>
          <div class="ar">↑</div><div class="row"><span class="lb">뿌리 원료</span><span class="it-root"><span class="nm">에틸렌</span></span><span class="it-src" style="display:inline;margin:0">· OilPriceAPI</span></div>
          <div class="hint">뿌리 원료는 원자재마스터에서 자동으로 가져옵니다. 바꾸려면 「자료 출처」 메뉴에서 원자재별로 정합니다.<br>이 품목은 주원자재 시세가 있어서 「폴리에틸렌」 게시물에 달립니다.</div></div></div>
      <div class="form-group"><label class="form-label">상태</label><label style="margin-right:16px;"><input type="radio" checked> 활성</label><label><input type="radio"> 비활성</label></div>
      <div class="item-form-actions"><button class="btn-secondary">취소</button><button class="btn-primary">저장</button></div></div></div>`;
  }
  // ── 2026-12-16 출처 우선순위 + 카드 출처 구별 ──
  const V3_CSS = `
  .sb { display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:800; border-radius:8px; padding:5px 11px; margin:2px 0 10px; }
  .sb small { font-weight:600; font-size:11.5px; opacity:.85; }
  .sb.kr { background:#e3f1ff; color:#0b4f9c; border:1.5px solid #8fbdf0; } .sb.cn { background:#fdeaea; color:#a12323; border:1.5px solid #f0a5a5; } .sb.old { background:#f1f1f4; color:#5d5a70; border:1.5px dashed #b9b5c8; }
  .rt-tk { display:flex; background:#1d1840; color:#fff; border-radius:12px; overflow:hidden; margin:2px 0 12px; }
  .rt-tk .lb { padding:8px 14px; font-size:12px; font-weight:800; display:flex; flex-direction:column; justify-content:center; white-space:nowrap; min-width:118px; }
  .rt-tk .lb small { font-weight:600; font-size:10.5px; opacity:.85; margin-top:2px; }
  .rt-tk .lb.kr { background:#2f6fd6; } .rt-tk .lb.cn { background:#e0533d; } .rt-tk .lb.old { background:#77738a; }
  .rt-tk .it { padding:8px 16px; border-left:1px solid rgba(255,255,255,.10); white-space:nowrap; display:flex; flex-direction:column; justify-content:center; }
  .rt-tk .it b { font-size:15px; font-variant-numeric:tabular-nums; } .rt-tk .it b.big { font-size:18px; } .rt-tk .it b small { font-size:11px; font-weight:500; opacity:.7; margin-left:3px; }
  .rt-tk .it > small { opacity:.7; font-size:10.5px; } .rt-tk .up { color:#ff8a7a; } .rt-tk .dn { color:#7fb0ff; } .rt-tk .fl { color:#c9c5d8; }
  .rt-tk .tm { margin-left:auto; padding:0 14px; font-size:10.5px; opacity:.6; display:flex; align-items:center; white-space:normal; max-width:230px; text-align:right; line-height:1.4; }
  .rt-tk.old { background:#3a3650; }
  @media (max-width:700px) { .rt-tk { flex-wrap:wrap; } .rt-tk .lb { width:100%; flex-direction:row; gap:8px; align-items:center; padding:7px 12px; } .rt-tk .it { padding:7px 12px; flex:1 1 auto; } .rt-tk .it:nth-child(2) { border-left:0; } .rt-tk .tm { width:100%; max-width:none; text-align:left; padding:6px 12px 8px; border-top:1px solid rgba(255,255,255,.10); } }
  .rq-price.old { background:#fafafb; } .rq-price.old .now { color:#6b6880; }
  .pr-l { display:flex; flex-direction:column; gap:4px; } .pr-i { display:flex; align-items:center; gap:6px; font-size:12.5px; white-space:nowrap; }
  .pr-i .n { width:20px; height:20px; border-radius:6px; display:inline-grid; place-items:center; font-size:11px; font-weight:800; color:#fff; background:#3a2f6e; } .pr-i .n.b { background:#8d84b0; }
  .pr-i .mv { font-size:11px; color:var(--text-muted); border:1px solid var(--border); border-radius:5px; padding:0 5px; background:#fff; }
  .pr-i .none { color:var(--text-muted); font-size:12px; }
  .pr-i .ksb { font-size:10.5px; font-weight:800; border-radius:5px; padding:1px 6px; } .ksb.kr { background:#e3f1ff; color:#0b4f9c; } .ksb.cn { background:#fdeaea; color:#a12323; } .ksb.gl { background:#f1f1f4; color:#5d5a70; }`;
  function src3() {
    const M = [
      ['고철', '기초 원료', [['kr', '한국환경공단', '철스크랩 (중량A) · 월간'], ['cn', 'SunSirs(생의사)', 'Steel scrap · 매일']], '418 원/kg · 11월분'],
      ['폐지', '기초 원료', [['kr', '한국환경공단', '폐지 (골판지) · 월간'], ['cn', 'SunSirs(생의사)', 'Wastepaper · 매일']], '96 원/kg · 11월분'],
      ['폐플라스틱 (PE)', '기초 원료', [['kr', '한국환경공단', '폐PE (압축) · 월간']], '410 원/kg · 11월분'],
      ['폴리에틸렌', '주원자재', [['cn', 'SunSirs(생의사)', 'LDPE · 매일']], '10,400 위안/t · 12/15'],
      ['PP', '주원자재', [['cn', 'SunSirs(생의사)', 'PP · 매일']], '10,150 위안/t · 12/15'],
      ['가성소다', '주원자재', [['cn', 'SunSirs(생의사)', 'Caustic soda · 매일']], '598 위안/t · 12/15'],
      ['펄프', '기초 원료', [['cn', 'SunSirs(생의사)', 'Wood pulp · 매일']], '4,683 위안/t · 12/15'],
      ['나프타', '기초 원료', [['cn', 'SunSirs(생의사)', 'Naphtha · 매일']], '7,843 위안/t · 12/15'],
      ['카바이드', '기초 원료', [['cn', 'SunSirs(생의사)', 'Calcium carbide · 매일']], '2,850 위안/t · 12/15']];
    const KN = { kr: '국내', cn: '중국', gl: '국제' };
    const rows = M.map(function (r) {
      const pl = r[2].map(function (p, i) { return `<div class="pr-i"><span class="n ${i ? 'b' : ''}">${i + 1}</span><span class="ksb ${p[0]}">${KN[p[0]]}</span><b>${p[1]}</b><span class="rp-mut" style="font-size:11.5px">${p[2]}</span>${r[2].length > 1 ? `<span class="mv">${i ? '▲' : '▼'}</span>` : ''}</div>`; }).join('');
      const tail = r[2].length > 1 ? '' : (r[2][0][0] === 'kr' ? '<div class="pr-i"><span class="none">2순위 없음 → 새 자료 없는 주는 지난 국내 값 표시</span></div>' : '<div class="pr-i"><span class="s2-add">+ 출처 추가</span></div>');
      return `<tr><td><b>${r[0]}</b><span class="s">${r[1]}</span></td><td><div class="pr-l">${pl}${tail}</div></td><td class="v">${r[3].split(' · ')[0]}<small>${r[3].split(' · ')[1]}</small></td></tr>`; }).join('');
    return `<div class="rp"><div class="rp-card"><div class="rp-top"><div class="rp-title"><h2>자료 출처</h2><span class="rp-prep">준비 중 · 관리자만 보임</span></div><span class="rp-mut" style="font-size:12px">시트: 시황-출처</span></div>
      <div class="rp-note" style="margin-top:8px">원칙: 원자재마다 <b>1순위·2순위</b>를 둡니다. 그 주에 <b>1순위의 새 자료</b>가 나왔으면 1순위, 없으면 2순위로 리포트를 만듭니다. 등락은 <b>같은 출처끼리만</b> 계산합니다. 출처를 하나만 둔 원자재는 그 출처만 씁니다.</div></div>
      <div class="rp-card" style="margin-top:12px"><div class="rp-top"><div class="rp-title"><h2 style="font-size:16px">원자재별 출처 순위</h2></div><span class="rp-mut" style="font-size:12px">주원자재·기초 원료 30개</span></div>
        <div style="overflow-x:auto;margin-top:10px"><table class="rp-src s2-tbl"><thead><tr><th>원자재</th><th>출처 순위</th><th style="text-align:right">최근 값</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="rp-more" style="margin-top:6px">21개 더 보기 ⌄</div>
        <div class="rp-note" style="margin-top:10px">[▲▼]로 순위를 바꾸고, [+ 출처 추가]로 국내 출처를 나중에 붙일 수 있습니다. 이미 등록된 출처(한국환경공단)의 다른 항목은 고르기만 하면 되고, <b>새 사이트</b>는 수집 기능을 따로 만들어야 합니다.</div>
        <div class="s2-save"><span>바꾼 내용은 「시황-출처」 시트에 저장되고, 다음 수집부터 적용됩니다.</span><span class="b">저장</span></div></div></div>`;
  }
  function rpost3() {
    const th = rqCmt('곽', '담당', '곽민수', '12/14 09:40', '△△자원 통화 — 11월 고철 매입가 kg당 10원 올렸고, 12월은 보합 예상이라고 함.', 0, '', true);
    function card(tk, title, nm, summary, rowsHtml, head, old, day) {
      return `<div class="post-card" style="margin-top:16px"><div class="post-head"><div class="bot-icon"><img src="bot-icon.png" alt=""></div><span class="material-badge">${nm}</span><span class="rq-kind">뿌리 원료</span><div class="bot-name">AI 시황봇</div><span class="post-time">${day}</span></div>
        ${tk}<div class="post-title">${title}</div>
        <button type="button" class="report-prompt-btn">📝 AI 보고서 프롬프트 생성</button>
        <div class="post-summary">${summary}</div><div class="items-box"><div class="items-box-head">${head}</div>${rowsHtml}</div></div>`; }
    function pc(v) { if (v === null) return '<span class="fl">—</span>'; const c = v > 0 ? 'up' : v < 0 ? 'dn' : 'fl'; return `<span class="${c}">${v > 0 ? '▲' : v < 0 ? '▼' : '–'}${Math.abs(v).toFixed(1)}%</span>`; }
    function tk(cls, lb, sub, now, unit, cells, tm, old) { return `<div class="rt-tk ${old ? 'old' : ''}"><div class="lb ${cls}">${lb}<small>${sub}</small></div><div class="it"><small>현재 값</small><b class="big">${now}<small>${unit}</small></b></div>${cells.map(function (c) { return `<div class="it"><small>${c[0]}</small><b>${pc(c[1])}</b></div>`; }).join('')}<div class="tm">${tm}</div></div>`; }
    function r1(cu, it, m, root, mgr, ok, t) { return `<div><div class="item-row rq ${ok ? 'checked' : 'unchecked'}"><div class="customer">${cu}</div><div class="rq-it"><div class="rq-nm">${it}</div><div class="rq-ch"><span>주원자재</span><span class="m">${m}</span><span class="ar">←</span><span>뿌리</span><span class="r rk cur">${root} ›</span></div></div><div class="status ${ok ? 'checked' : 'unchecked'}"><span class="status-dot">${ok ? '✓' : '○'}</span><span>${mgr}</span></div></div>${t ? `<div class="comment-thread open">${t}</div>` : ''}</div>`; }
    const tbl = function (a, b, c, l) { return `<table><thead><tr><th>${l[0]}</th><th>${l[1]}</th><th>${l[2]}</th></tr></thead><tbody><tr><td>${a}</td><td>${b}</td><td>${c}</td></tr></tbody></table>`; };
    const c1 = card(tk('kr', '국내 · 한국환경공단', '11월분 · 12/10 발표', '418', '원/kg', [['전월 대비', 2.4], ['2개월', 3.7], ['3개월', null]], '철스크랩 중량A · 월간 조사 · 공공누리 1유형'),
      '고철, 11월 국내 매입가 전월보다 2.4% 올라', '고철', '겨울철 수집량이 줄면서 국내 고철 매입가가 두 달째 오르고 있습니다.', r1('세화산업', '스틸 드럼 200L', '철강', '고철', '곽민수', true, th) + r1('대성기공', '앵글 50×50 6m', '철강', '고철', '박도윤', false), '📊 이 원자재를 쓰는 품목 2건 · 확인 1/2', false, '12/14(월) 08:00');
    const c2 = card(tk('cn', '중국 · 생의사', '국내 새 자료 없는 주 · 2순위', '2,255', '위안/t', [['1주', -0.4], ['1개월', -1.2], ['3개월', -2.0]], 'Steel scrap · 12/18 종가 · 매일 수집'),
      '고철, 중국 내수 한 주 새 0.4% 하락', '고철', '중국 철강 비수기로 고철 수요가 약해졌습니다. 국내 매입가에는 보통 몇 주 늦게 반영됩니다.', r1('세화산업', '스틸 드럼 200L', '철강', '고철', '곽민수', false) + r1('대성기공', '앵글 50×50 6m', '철강', '고철', '박도윤', false), '📊 이 원자재를 쓰는 품목 2건 · 확인 0/2', false, '12/21(월) 08:00');
    const c3 = card(tk('old', '이번 주 새 자료 없음', '11월분 기준 · 한국환경공단', '410', '원/kg', [['전월 대비', 0], ['2개월', -0.5], ['3개월', null]], '다음 발표 예정 1월 10일 전후 · 2순위 출처 없음', true),
      '폐플라스틱(PE), 새 자료 없음 — 11월분 기준 보합', '폐플라스틱 (PE)', '국내 조사는 한 달에 한 번 나옵니다. 이번 주는 새 값이 없어 11월분을 그대로 보여 드립니다.', r1('가온테크', '재생 PE 마대', '재생 폴리에틸렌', '폐플라스틱 (PE)', '김하늘', false), '📊 이 원자재를 쓰는 품목 1건 · 확인 0/1', true, '12/21(월) 08:00');
    return `<div class="rq-head"><h2>시황 리포트</h2><span class="pr">준비 중 · 관리자만 보임</span><span class="wk">출처 표시 예시 3가지</span></div>
      <div class="rp-mut" style="font-size:12px;margin:-6px 0 0">① 12/14 리포트 — 국내 11월분 발표(12/10) 후 첫 주 → 국내 ② 12/21 리포트 — 국내 새 자료 없음 → 2순위 중국 ③ 12/21 리포트 — 2순위가 없는 폐플라스틱</div>${c1}${c2}${c3}`;
  }
  // ── 2026-12-16 v4: 기초 원료 용어 · SunSirs 표기 · 달러(부가세 제외) · 기간 펼침 · 미니 차트 · 상단 요일 탭/원료 띠 ──
  const V4_CSS = `
  .t4 { display:flex; align-items:stretch; background:#1d1840; color:#fff; border-radius:12px; overflow:hidden; margin:2px 0 12px; }
  .t4 .lb { padding:8px 14px; font-size:12px; font-weight:800; display:flex; flex-direction:column; justify-content:center; white-space:nowrap; min-width:112px; }
  .t4 .lb small { font-weight:600; font-size:10.5px; opacity:.85; margin-top:2px; }
  .t4 .lb.kr { background:#2f6fd6; } .t4 .lb.cn { background:#e0533d; } .t4 .lb.old { background:#77738a; }
  .t4 .it { padding:8px 14px; border-left:1px solid rgba(255,255,255,.10); white-space:nowrap; display:flex; flex-direction:column; justify-content:center; text-align:right; }
  .t4 .it.now { text-align:left; } .t4 .it b { font-size:15px; font-variant-numeric:tabular-nums; } .t4 .it.now b { font-size:18px; } .t4 .it b small { font-size:11px; font-weight:500; opacity:.7; margin-left:3px; }
  .t4 .it > small { opacity:.7; font-size:10.5px; } .t4 .it .sub { opacity:.55; font-size:10px; margin-top:1px; }
  .t4 .up { color:#ff8a7a; } .t4 .dn { color:#7fb0ff; } .t4 .fl { color:#c9c5d8; }
  .t4 .it.more { cursor:pointer; } .t4 .it.more > small::after { content:' ▸'; color:#ffd27a; opacity:1; } .t4 .it.more.open > small::after { content:' ◂'; }
  .t4 .it.ext { background:rgba(255,255,255,.06); }
  .t4 .sp { padding:6px 12px; border-left:1px solid rgba(255,255,255,.10); display:flex; flex-direction:column; justify-content:center; margin-left:auto; }
  .t4 .sp small { font-size:10px; opacity:.6; }
  .t4.old { background:#3a3650; }
  .t4 .mn { padding:9px 14px; display:flex; flex-direction:column; justify-content:center; min-width:150px; white-space:nowrap; }
  .t4 .mn b { font-size:17px; font-weight:800; } .t4 .mn small { font-size:10.5px; opacity:.6; margin:1px 0 5px; }
  .t4 .mn .pill { align-self:flex-start; font-size:11px; font-weight:800; border-radius:6px; padding:2px 8px; } .t4 .mn .pill.cn { background:#e0533d; } .t4 .mn .pill.kr { background:#2f6fd6; } .t4 .mn .pill.old { background:#77738a; }
  .t4 .mn em { font-style:normal; font-size:10px; opacity:.55; margin-top:3px; }
  .t4.hasx { border-radius:12px 12px 0 0; margin-bottom:0; }
  .t4x { display:flex; align-items:center; gap:18px; flex-wrap:wrap; background:#2a2452; color:#fff; border-radius:0 0 12px 12px; padding:7px 14px; margin:0 0 12px; font-size:12px; }
  .t4x .l { font-size:10.5px; opacity:.65; } .t4x b { font-size:14px; margin-left:3px; } .t4x .h { margin-left:auto; font-size:10.5px; opacity:.5; }
  .t4x .up { color:#ff8a7a; } .t4x .dn { color:#7fb0ff; }
  .t4-src { font-size:11.5px; color:var(--text-muted); margin:-6px 0 10px; } .t4-src a { color:var(--accent); font-weight:700; text-decoration:none; }
  .ai4 { font-size:14px; line-height:1.7; color:#2f2c40; margin:4px 0 6px; } .ai4 b { font-weight:inherit; }
  .ai4-src { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 12px; font-size:11.5px; } .ai4-src span { background:#f4f2f8; border-radius:6px; padding:2px 8px; color:#55516a; } .ai4-src em { font-style:normal; color:var(--text-muted); }
  @media (max-width:700px) {
    .t4 .mn { width:100%; flex-direction:row; align-items:center; justify-content:flex-start; text-align:left; gap:8px; flex-wrap:wrap; padding:8px 12px; border-bottom:1px solid rgba(255,255,255,.10); } .t4 .mn small { margin:0; } .t4 .mn em { margin:0; }
    .t4x .h { margin-left:0; width:100%; }
    .t4 { flex-wrap:wrap; } .t4 .lb { width:100%; flex-direction:row; gap:8px; align-items:center; padding:7px 12px; }
    .t4 .it { padding:7px 10px; flex:1 1 22%; } .t4 .it.now { flex:1 1 100%; text-align:left; border-left:0; border-bottom:1px solid rgba(255,255,255,.10); display:flex; flex-direction:row; align-items:center; justify-content:space-between; }
    .t4 .it:nth-child(3) { border-left:0; } .t4 .sp { width:100%; margin:0; border-left:0; border-top:1px solid rgba(255,255,255,.10); flex-direction:row; align-items:center; gap:10px; } }`;
  function sp4(pts, w, h) { const mn = Math.min.apply(null, pts), mx = Math.max.apply(null, pts), r = mx - mn || 1;
    const xy = pts.map(function (v, i) { return [(i / (pts.length - 1)) * (w - 4) + 2, h - 3 - ((v - mn) / r) * (h - 6)]; });
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${xy.map(function (p) { return p.join(','); }).join(' ')}" fill="none" stroke="#ffd27a" stroke-width="1.8" stroke-linejoin="round"/><circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="2.6" fill="#ffd27a"/></svg>`; }
  function pc4(v) { if (v === null || v === undefined) return '<span class="fl">—</span>'; const c = v > 0 ? 'up' : v < 0 ? 'dn' : 'fl'; return `<span class="${c}">${v > 0 ? '▲' : v < 0 ? '▼' : '–'}${Math.abs(v).toFixed(1)}%</span>`; }
  function t4(o) {
    const cells = o.cells.map(function (c, i) { const last = i === o.cells.length - 1 && o.ext; return `<div class="it ${last ? 'more' + (o.open ? ' open' : '') : ''}"><small>${c[0]}</small><b>${pc4(c[1])}</b></div>`; }).join('');
    const ext = o.open ? `<div class="t4x"><span class="l">펼친 기간</span>${o.ext.map(function (c) { return `<span>${c[0]} <b>${pc4(c[1])}</b></span>`; }).join('')}<span class="h">데이터가 쌓인 기간만 보입니다</span></div>` : '';
    return `<div class="t4 ${o.old ? 'old' : ''} ${o.open ? 'hasx' : ''}">${o.nm ? `<div class="mn"><b>${o.nm}</b><small>${o.kind}</small><span class="pill ${o.cls}">${o.lb}</span><em>${o.sub}</em></div>` : `<div class="lb ${o.cls}">${o.lb}<small>${o.sub}</small></div>`}
      <div class="it now"><small>현재 값</small><div><b>${o.now}<small>${o.unit}</small></b>${o.raw ? `<div class="sub">${o.raw}</div>` : ''}</div></div>${cells}
      ${o.sp ? `<div class="sp"><small>${o.spl}</small>${sp4(o.sp, 96, 30)}</div>` : ''}</div>${ext}`; }
  function rpost4() {
    const th = rqCmt('박', '담당', '박도윤', '12/14 10:12', '○○화학 영업 담당 통화 — 1월 출하분부터 kg당 50원 인상 검토 중. 한빛정밀 1월 발주분 이번 주 확정 권유 예정.', 0, '', true);
    function r4(cu, it, m, root, mgr, ok, t) { const ch = Array.isArray(root) ? (m ? `<span>주원자재</span><span class="m">${m}</span><span class="ar">←</span><span>기초 원료</span>${root.map(function (r, i) { return `<span class="r rk ${i === 0 ? 'cur' : ''}">${r} ›</span>`; }).join('')}` : `<span>기초 원료</span><span class="r rk cur">${root[0]} ›</span>`) : `<span>기초 원료 2순위</span><span class="r rk cur">${root.b} ›</span>`;
      return `<div><div class="item-row rq ${ok ? 'checked' : 'unchecked'}"><div class="customer">${cu}</div><div class="rq-it"><div class="rq-nm">${it}</div><div class="rq-ch">${ch}</div></div><div class="status ${ok ? 'checked' : 'unchecked'}"><span class="status-dot">${ok ? '✓' : '○'}</span><span>${mgr}</span></div></div>${t ? `<div class="comment-thread open">${t}</div>` : ''}</div>`; }
    function card(o) { return `<div class="post-card" style="margin-top:16px"><div class="post-head"><div class="bot-icon"><img src="bot-icon.png" alt=""></div><div class="bot-name">AI 시황봇</div><span class="post-time">${o.day}</span></div>
      ${t4(Object.assign({ nm: o.nm, kind: o.kind }, o.tk))}<div class="t4-src">${o.src}</div><div class="post-title">${o.title}</div>
      <button type="button" class="report-prompt-btn">📝 AI 보고서 프롬프트 생성</button>
      <div class="ai4">${o.ai}</div><div class="ai4-src"><em>요약 근거</em>${o.refs.map(function (r) { return `<span>${r}</span>`; }).join('')}</div>
      <div class="items-box"><div class="items-box-head">${o.head}</div>${o.rows}</div></div>`; }
    const c1 = card({ nm: '폴리에틸렌', kind: '주원자재', day: '12/14(월) 08:00',
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/11 종가 · 매일 수집', now: '1,339', unit: '달러/t', raw: '부가세 제외 · 원래 10,150위안', cells: [['1주', 2.3], ['1개월', 5.1], ['3개월', 8.7]], ext: [['6개월', 11.4], ['1년', 6.2]], open: true, sp: [9320, 9340, 9300, 9410, 9480, 9450, 9560, 9620, 9700, 9690, 9840, 9905, 10010, 10150], spl: '3개월 추이' },
      src: '출처: <a>SunSirs</a> LDPE (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준 · 환율 1달러 = 6.7061위안',
      title: '폴리에틸렌, 한 주 새 2.3% 상승 — 설비 보수로 공급 줄어',
      ai: '기초 원료 나프타는 한 주 새 1.4% 내렸지만, 동북아 설비 정기보수로 공급이 줄며 중국 내수 LDPE가 2.3% 올랐습니다. PE 필름·포대류는 보통 2~4주 뒤 공급사 단가에 반영되니 1월 발주분 단가 확인을 권합니다.',
      refs: ['SunSirs 시황 기사 12/11', '업계 보도 1건 (웹 검색)', '시세 기록 (우리 시트)'],
      head: '📊 이 원자재를 쓰는 품목 5건 · 확인 4/5',
      rows: r4('한빛정밀', '방청 청비닐 봉투', '폴리에틸렌', ['나프타', '에틸렌'], '박도윤', true, th) + r4('한빛정밀', 'PE 포대 25kg용', '폴리에틸렌', ['나프타', '에틸렌'], '박도윤', true) + r4('가온테크', 'PE 지퍼백 대형', '폴리에틸렌', ['나프타', '에틸렌'], '김하늘', false) });
    const c2 = card({ nm: '고철', kind: '기초 원료 · 1순위', day: '12/14(월) 08:00',
      tk: { cls: 'kr', lb: '국내 · 한국환경공단', sub: '11월분 · 12/10 발표', now: '418', unit: '원/kg', raw: '철스크랩 중량A', cells: [['전월 대비', 2.4], ['2개월', 3.7], ['3개월', null]], ext: null, sp: [398, 402, 404, 408, 418], spl: '최근 5개월' },
      src: '출처: <a>한국환경공단</a> 재활용가능자원 가격조사 (월간) · 공공누리 1유형',
      title: '고철, 11월 국내 매입가 전월보다 2.4% 올라',
      ai: '겨울철 수집량이 줄면서 11월 국내 철스크랩 매입가가 kg당 418원으로 전월보다 2.4% 올랐습니다. 드럼·앵글 등 철강 소모품 단가에는 보통 1~2개월 늦게 반영됩니다.',
      refs: ['한국환경공단 11월 조사', '업계 보도 1건 (웹 검색)'],
      head: '📊 이 원자재를 쓰는 품목 2건 · 확인 1/2',
      rows: r4('세화산업', '스틸 드럼 200L', '', { b: '철광석' }, '곽민수', true) + r4('대성기공', '앵글 50×50 6m', '', { b: '철광석' }, '박도윤', false) });
    const strip = `<div class="rp-card rp-strip"><span class="lb">기초 원료 1주</span>${[['원유', -2.1], ['나프타', -1.4], ['프로필렌', 0.6], ['파라자일렌', -2.6], ['메탄올', 3.6]].map(function (r) { return `<span class="it"><b>${r[0]}</b>${pct(r[1])}</span>`; }).join('')}<span class="sr">출처: SunSirs · 12/11</span><span class="mo">자세히 ›</span></div>`;
    return `<div class="rp">${head()}${strip}</div>${c1}${c2}`;
  }
  const G_CSS = `
  .g-row { display:grid; grid-template-columns: 1fr auto; gap:4px 12px; align-items:center; padding:12px 18px; border-top:1px solid var(--border); }
  .g-row.checked { background:#f4eef9; } .g-who { display:flex; align-items:center; gap:9px; font-weight:700; font-size:14px; }
  .g-who .cnt { font-size:12px; font-weight:700; color:#5a3d8a; background:#efe9fa; border-radius:10px; padding:1px 8px; }
  .g-st { display:flex; align-items:center; gap:6px; font-size:13px; justify-self:end; } .g-st .dot { width:18px; height:18px; border-radius:50%; display:inline-grid; place-items:center; font-size:11px; font-weight:800; border:1.5px solid #c9c3da; color:#c9c3da; }
  .g-row.checked .g-st .dot { border-color:#5a3d8a; color:#5a3d8a; } .g-row.checked .g-st { color:#5a3d8a; font-weight:700; }
  .g-its { grid-column:1/-1; display:flex; flex-direction:column; gap:3px; margin:2px 0 0 39px; }
  .g-its .it { font-size:13px; display:flex; gap:8px; align-items:baseline; } .g-its .it .cu { color:var(--text-muted); font-size:12px; min-width:62px; } .g-its .it .ok { margin-left:auto; color:#5a3d8a; font-size:11.5px; }
  .g-ch { grid-column:1/-1; margin-left:39px; }
  .g-hint { grid-column:1/-1; margin-left:39px; font-size:12px; color:var(--text-muted); }
  .g-hint b { color:#5a3d8a; }
  .g-av { width:30px; height:30px; border-radius:50%; display:grid; place-items:center; background:#3d2f6b; color:#fff; font-weight:800; font-size:12px; flex:none; }
  .g-av.n { background:#d9d4e6; color:#4d3f8f; }
  .items-box-head .sub { font-weight:400; color:var(--text-muted); margin-left:6px; }
  .g-chain { display:flex; align-items:center; gap:12px; flex-wrap:wrap; padding:12px 18px; background:#ece5fa; border-top:1px solid #d9cdf2; border-bottom:1px solid #d9cdf2; border-left:5px solid #5a3d8a; font-size:13.5px; }
  .g-chain .rq-ch { font-size:13.5px; color:#3d2f6b; } .g-chain .rq-ch .m, .g-chain .rq-ch .r { font-size:13px; padding:3px 10px; } .g-chain .rq-ch .m { background:#5a3d8a; color:#fff; } .g-chain .rq-ch .ar { color:#5a3d8a; font-size:15px; }
  .g-chain .lb { font-size:12.5px; font-weight:800; color:#fff; background:#3d2f6b; border-radius:6px; padding:4px 10px; } .g-chain .rq-ch { margin-top:0; } .g-chain .nt { margin-left:auto; color:#5a3d8a; font-size:11.5px; font-weight:600; }
  .g-thread { margin-left:57px !important; border-left:2px solid #d9d0ec; padding-left:6px !important; background:transparent !important; }
  .g-thread::before { content:'💬 이 담당의 댓글 (품목별 답변 권장)'; display:block; font-size:11px; font-weight:700; color:#5a3d8a; margin:2px 0 4px 10px; }
  @media (max-width:700px){ .g-thread { margin:0 12px 12px 12px !important; } .g-row, .g-row.checked { padding:12px 12px 8px; } .g-chain { display:grid; grid-template-columns:auto 1fr; align-items:center; padding:10px 12px; } .g-chain .lb { grid-column:1; grid-row:1; } .g-chain .nt { grid-column:2; grid-row:1; } .g-chain .rq-ch { grid-column:1 / -1; grid-row:2; } .items-box-head { display:block !important; } .items-box-head .sub { display:block; margin-left:0; margin-top:2px; } .g-chain .lb { font-size:11.5px; padding:3px 8px; } .g-chain .nt { margin-left:8px; font-size:11px; } .g-chain .rq-ch { display:flex; flex-wrap:nowrap; white-space:nowrap; overflow-x:auto; margin-top:2px; font-size:12.5px; gap:5px; } .g-chain .rq-ch .m, .g-chain .rq-ch .r { font-size:12.5px; padding:3px 8px; } }
  .g-grp { border-top:6px solid #f1eef7; } .g-grp:first-of-type { border-top:0; }
  .g-row, .g-row.checked { background:#fff !important; border-top:0; padding:14px 18px 10px; }
  .g-row.checked .g-who .g-av { background:#3d2f6b; }
  .g-its { background:#f6f5f9; border:1px solid #ebe8f1; border-radius:9px; padding:8px 12px 9px; gap:4px; }
  .g-its-lb { font-size:11px; font-weight:800; color:#7a7590; margin-bottom:2px; }
  .g-thread { margin:0 18px 14px 57px !important; border:1px solid #ddd3f0 !important; border-left:4px solid #5a3d8a !important; border-radius:10px; padding:8px 10px 4px 6px !important; background:#fdfcff !important; }
  .g-thread::before { margin:2px 0 6px 6px !important; }
  .items-box-head .sub::before { content:'— '; }
  @media (max-width:700px){ .items-box-head .sub::before { content:''; } .items-box-head .sub { font-size:11.5px; color:#5a3d8a; font-weight:600; }
    #rp-view .comment-thread.g-thread { margin:0 12px 12px 12px !important; } #rp-view .g-thread .comment-item { margin-left:0 !important; } #rp-view .g-thread .comment-item + .comment-item { margin-left:18px !important; } }
  #rp-view .g-grp { margin:14px 16px; border:1.5px solid #d6cdea; border-radius:14px; overflow:hidden; background:#fff; box-shadow:0 1px 4px rgba(60,40,110,.07); }
  #rp-view .g-grp:first-of-type { border-top:1.5px solid #d6cdea; }
  #rp-view .g-grp .g-row { background:#f5f1fc !important; border-bottom:1px solid #e6def5; padding:13px 16px 13px; }
  #rp-view .g-grp.ok { border-color:#8f7ac4; } #rp-view .g-grp .g-its { background:#fff; }
  #rp-view .g-grp .comment-thread.g-thread { margin:12px 14px 12px 57px !important; }
  #rp-view .items-box { padding-bottom:4px; }
  @media (max-width:700px){
    #rp-view .g-grp { margin:12px 10px; border:1.5px solid #d6cdea; border-radius:14px; overflow:hidden; background:#fff; box-shadow:0 1px 4px rgba(60,40,110,.07); }
    #rp-view .g-grp:first-of-type { border-top:1.5px solid #d6cdea; }
    #rp-view .g-grp .g-row { background:#f5f1fc !important; border-bottom:1px solid #e6def5; padding:11px 12px 12px; }
    #rp-view .g-grp.ok { border-color:#8f7ac4; }
    #rp-view .g-grp .g-its { background:#fff; }
    #rp-view .g-grp .comment-thread.g-thread { margin:10px 10px 10px 10px !important; }
    #rp-view .items-box .g-grp + .g-grp { margin-top:14px; }
    #rp-view .items-box { padding-bottom:4px; } }
  .rp-band { background:#2b2340; color:#fff; font-weight:700; padding:9px 14px; border-radius:9px; font-size:13.5px; margin-bottom:12px; }
  @media (max-width:700px){ .g-its, .g-ch, .g-hint { margin-left:0; } .g-its .it .cu { min-width:0; } }`;
  function rpost5() {
    const th = rqCmt('박', '담당', '박도윤', '12/14 10:12', '○○화학 영업 담당 통화 — 1월 출하분부터 kg당 50원 인상 검토 중. 한빛정밀·대성기공 1월 발주분 이번 주 확정 권유 예정.', 0, '', true)
      + rqCmt('한', '팀장', '한지훈', '12/14 11:40', '두 곳 다 1월 물량 미리 잡아 두는 게 좋겠습니다. 단가 확정되면 공유해 주세요.', 1, '박도윤', false);
    const th2 = rqCmt('곽', '담당', '곽민수', '12/16 09:20', '선재 가격 거의 그대로라 이번 달 철선·와이어류 단가는 그대로 유지 예상. 세화산업 2월 견적 때 다시 확인.', 0, '', true);
    function grp(av, name, items, ok, chain, t, me) {
      const its = items.map(function (x) { return `<div class="it"><span class="cu">${x[0]}</span><span>${x[1]}</span>${ok ? '<span class="ok">✓</span>' : ''}</div>`; }).join('');
      return `<div class="g-grp ${ok ? 'ok' : ''}"><div class="g-row ${ok ? 'checked' : 'unchecked'}"><div class="g-who"><div class="g-av ${ok ? '' : 'n'}">${av}</div>${name}<span class="cnt">품목 ${items.length}건</span></div>
        <div class="g-st"><span class="dot">${ok ? '✓' : '○'}</span><span>${ok ? '확인' : '아직'}</span></div>
        <div class="g-its"><div class="g-its-lb">📦 품목</div>${its}</div>
        ${ok ? '' : `<div class="g-hint">${me ? '<b>댓글 1번</b>이면 위 품목 ' + items.length + '건이 모두 확인됩니다' : '첫 댓글 전'}</div>`}</div>${t ? `<div class="comment-thread open g-thread">${t}</div>` : ''}</div>`; }
    const pe = '<span>주원자재</span><span class="m">폴리에틸렌</span><span class="ar">←</span><span>기초 원료</span><span class="r rk cur">나프타 ›</span>';
    const fe = '<span>주원자재</span><span class="m">철</span><span class="ar">←</span><span>기초 원료</span><span class="r rk cur">철광석 ›</span><span class="r rk">고철 ›</span>';
    function card(o) { return `<div class="post-card" style="margin-top:16px"><div class="post-head"><div class="bot-icon"><img src="bot-icon.png" alt=""></div><div class="bot-name">AI 시황봇</div><span class="post-time">${o.day}</span></div>
      ${t4(Object.assign({ nm: o.nm, kind: o.kind }, o.tk))}<div class="t4-src">${o.src}</div><div class="post-title">${o.title}</div>
      <button type="button" class="report-prompt-btn">📝 AI 보고서 프롬프트 생성</button>
      <div class="ai4">${o.ai}</div><div class="ai4-src"><em>요약 근거</em>${o.refs.map(function (r) { return `<span>${r}</span>`; }).join('')}</div>
      <div class="items-box"><div class="items-box-head">${o.head}</div><div class="g-chain"><span class="lb">원가 사슬</span><span class="rq-ch">${o.chain}</span><span class="nt">이 게시물의 모든 품목 공통</span></div>${o.rows}</div></div>`; }
    const c1 = card({ nm: '폴리에틸렌', kind: '주원자재', day: '12/14(월) 06:02',
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/11 종가 · 매일 수집', now: '1,339', unit: '달러/t', raw: '부가세 제외 · 원래 9,240위안', cells: [['1주', -0.6], ['1개월', 1.2], ['3개월', null]], ext: null, sp: [9180, 9220, 9300, 9291, 9466, 9300, 9240], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> LLDPE (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준',
      title: '폴리에틸렌 1주 -0.6% — 연말 수요 둔화',
      ai: 'LLDPE는 톤당 9,240위안으로 1주 0.6% 내렸습니다. 연말 포장재 수요가 줄며 중국 내 재고가 늘었다는 보도가 있습니다. PE 필름·포대류 공급사 단가는 당분간 보합 가능성이 큽니다.',
      refs: ['업계 보도 2건 (웹 검색)', '시세 기록 (우리 시트)'],
      chain: pe, head: '📊 이 원자재를 쓰는 품목 5건 · 담당 2명 · 확인 1/2<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp('박', '박도윤', [['한빛정밀', '방청 청비닐 봉투'], ['한빛정밀', 'PE 포대 25kg용'], ['대성기공', 'PE 필름 롤 0.05mm'], ['대성기공', '비닐 커버 대형']], true, pe, th)
        + grp('김', '김하늘', [['가온테크', 'PE 지퍼백 대형']], false, pe, '', true) });
    const c2 = card({ nm: '철', kind: '주원자재', day: '12/16(수) 06:02',
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/15 종가 · 매일 수집', now: '494', unit: '달러/t', raw: '선재 · 원래 3,310위안', cells: [['1주', 0.3], ['1개월', null], ['3개월', null]], ext: null, sp: [3300, 3320, 3310, 3305, 3310], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> 선재(Wire Rod) · 열연강판(Hot rolled coil) — 시세 칸에 정한 2개',
      title: '철 1주 +0.3% — 선재 소폭 상승, 열연 제자리',
      ai: '선재는 톤당 3,310위안으로 1주 0.3% 올랐고, 열연강판은 3,116위안으로 1주 전과 같습니다. 중국 철강 비수기로 거래가 적어 움직임이 작았습니다.',
      refs: ['업계 보도 1건 (웹 검색)'],
      chain: fe, head: '📊 이 원자재를 쓰는 품목 6건 · 담당 2명 · 확인 1/2<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp('곽', '곽민수', [['세화산업', '아연도 철선 2.0mm'], ['세화산업', 'CO2 WIRE 1.2'], ['세화산업', '철밴드 19mm']], true, fe, th2)
        + grp('박', '박도윤', [['대성기공', 'BAND SAW 블레이드'], ['대성기공', 'ㄷ형강 75×40'], ['한빛정밀', 'CUT WIRE 0.8']], false, fe, '', true) });
    const band = '<div class="rp-band">👁 재홍님(관리자) 화면 — 바뀐 점: 같은 원자재 게시물 안에서 품목을 <u>담당별로 묶음</u> · 담당은 댓글 1번으로 자기 품목 전부 확인(✓)</div>';
    return `${band}<div class="rp">${head()}</div>${c1}${c2}`;
  }
  // ───── 5단계 시안 v1(12/23) — rp6list · rp6open · rp6mgr · rp6view (가짜 값, 12/28 주) ─────
  const R6_CSS = `
  .r6-days { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:8px; margin-top:14px; }
  .r6-day { border:1px solid var(--border); border-radius:11px; padding:9px 11px; background:#fff; position:relative; }
  .r6-day .w { font-size:11.5px; color:var(--text-muted); font-weight:700; } .r6-day .n { font-size:14px; font-weight:800; margin-top:2px; } .r6-day .s { font-size:11px; color:var(--text-muted); margin-top:3px; }
  .r6-day.on { border-color:#7c5aa8; background:#f6f2fd; box-shadow:inset 0 -3px 0 #7c5aa8; } .r6-day.on .n { color:var(--accent); } .r6-day.later { opacity:.55; }
  .r6-day .today { position:absolute; top:8px; right:9px; font-size:10px; font-weight:800; color:#fff; background:#e0533d; border-radius:4px; padding:0 5px; }
  .r6-day .s b { color:#5a3d8a; }
  .r6-strip { display:flex; align-items:center; gap:8px 16px; flex-wrap:wrap; padding:10px 14px; margin-top:12px; }
  .r6-strip .lb { font-size:12px; font-weight:800; color:var(--accent); white-space:nowrap; } .r6-strip .it { white-space:nowrap; font-size:12.5px; } .r6-strip .it b { font-weight:700; margin-right:5px; }
  .r6-strip .sr { margin-left:auto; font-size:11px; color:var(--text-muted); white-space:nowrap; }
  .r6-pin { margin-top:12px; background:var(--danger-soft); border-radius:12px; padding:10px 14px; }
  .r6-pin .t { font-size:13px; font-weight:800; color:var(--danger); margin-bottom:6px; } .r6-pin .r { font-size:13px; line-height:1.6; display:flex; gap:10px; align-items:flex-start; } .r6-pin .r .tx { flex:1; } .r6-pin .r .m, .r6-pin .r .a { white-space:nowrap; }
  .r6-pin .r .m { font-weight:800; color:#2b2840; } .r6-pin .r .a { color:var(--text-muted); } .r6-pin .r .x { margin-left:auto; font-size:11.5px; color:var(--text-muted); border:1px solid #e8c9c4; border-radius:6px; padding:0 7px; background:#fff; white-space:nowrap; }
  .r6-note { margin-top:12px; font-size:12.5px; color:#5a3d8a; background:#f3eefc; border:1px solid #e1d7f5; border-radius:10px; padding:8px 12px; }
  .r6-pop { margin:0 18px 12px; border:1px solid #d8d2e8; background:#fff; border-radius:10px; padding:10px 12px; box-shadow:0 2px 8px rgba(40,30,80,.08); font-size:12.5px; }
  .r6-pop .t { display:flex; align-items:center; gap:8px; } .r6-pop .t b { font-size:13.5px; } .r6-pop .t small { color:var(--text-muted); } .r6-pop .t .x { margin-left:auto; color:var(--text-muted); }
  .r6-pop .g { display:flex; gap:16px; margin-top:6px; font-weight:700; flex-wrap:wrap; } .r6-pop .g span small { font-weight:400; color:var(--text-muted); margin-right:3px; }
  .r6-pop .s { margin-top:6px; font-size:11px; color:var(--text-muted); }
  .r6-cmp { margin:0 14px 12px 57px; border:1px solid #cfc3ea; border-radius:10px; background:#fff; padding:10px 12px; }
  .r6-cmp .ta { border:1px solid var(--border); border-radius:8px; min-height:62px; padding:8px 10px; font-size:13px; color:#2f2c40; line-height:1.55; }
  .r6-cmp .ft { display:flex; align-items:center; gap:8px; margin-top:8px; font-size:11.5px; color:#5a3d8a; } .r6-cmp .ft .b { white-space:nowrap; flex:none; margin-left:auto; background:var(--accent); color:#fff; font-weight:700; border-radius:8px; padding:6px 14px; font-size:13px; }
  .g-start { font-size:12.5px; font-weight:700; color:var(--accent); border:1px dashed #c9c0e0; border-radius:8px; padding:5px 12px; background:#fff; justify-self:start; grid-column:1/-1; margin-left:39px; }
  .r6-cnt { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; font-size:12px; } .r6-cnt span { background:#f6f5f9; border-radius:8px; padding:4px 10px; } .r6-cnt b { color:var(--accent); }
  @media (max-width:700px){
    .r6-days { grid-template-columns:repeat(5,minmax(96px,1fr)); overflow-x:auto; } .r6-strip .sr { margin-left:0; }
    .r6-cmp { margin:0 10px 12px 10px; } #rp-view .g-chain .rq-ch { flex-wrap:wrap; row-gap:6px; } .r6-day .today { position:static; display:inline-block; margin-bottom:3px; } .g-start { margin-left:0; } .r6-pop { margin:0 10px 12px; } .rp-title h2 { font-size:18px; } .rp-wk { font-size:12px; padding:5px 8px; } }`;
  const D6 = [['월', '수지', '12/28', 'on', '7건 · 담당 확인 <b>3/9</b>'], ['화', '용제·화학', '12/29', 'today', '2건 · 06:02 게시'], ['수', '금속', '12/30', 'later', '06:02 예정'], ['목', '기초 화학품', '12/31', 'later', '06:02 예정'], ['금', '목재·천연물', '1/1', 'later', '06:02 예정']];
  // ───── 5-나 시안 v2(12/28) — rp7list · rp7base · rp7cmt (가짜 값) ─────
  const R7_CSS = `
  .r7-src span { display:inline-flex; max-width:300px; gap:4px; } .r7-src span i { font-style:normal; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
  .r7-num { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; font-size:12.5px; color:#7a5a0c; background:#fdf6e3; border:1px solid #f0dfae; border-radius:9px; padding:7px 12px; margin:4px 0 8px; } .r7-num b { font-weight:800; }
  .r7-err { display:flex; align-items:center; gap:10px; margin-top:8px; font-size:12.5px; color:#b3413a; background:#fdecea; border:1px solid #f3c4be; border-radius:8px; padding:8px 12px; line-height:1.5; } .r7-err .b { margin-left:auto; flex:none; white-space:nowrap; font-weight:700; border:1px solid #e3a9a2; background:#fff; border-radius:7px; padding:4px 10px; }
  .r7-start { font-size:12.5px; color:var(--text-muted); grid-column:1/-1; margin-left:39px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; } .r7-start .b { font-weight:700; color:var(--accent); border:1px dashed #c9c0e0; border-radius:8px; padding:5px 12px; background:#fff; }
  .r7-t2 { display:flex; align-items:center; flex-wrap:wrap; gap:4px 18px; margin:-6px 0 14px; background:#2a2350; color:#fff; border-radius:10px; padding:9px 16px; font-size:12.5px; } .r7-t2 .n { font-weight:700; font-size:13.5px; } .r7-t2 .v { margin-left:auto; } .r7-t2 .v b { font-size:15px; } .r7-t2 .w { color:#cfc9e6; } .r7-t2 .u { color:#ff8f80; } .r7-t2 .d { color:#7fb0ff; }
  .r7-hn { margin-top:10px; border:2px dashed #b9aede; border-radius:10px; padding:8px 14px; font-size:13px; line-height:1.6; background:#fbfaff; } .r7-hn div { display:flex; gap:10px; padding:3px 0; } .r7-hn b { flex:none; width:170px; } .r7-hn .bad b, .r7-hn .bad span { color:#b3413a; } .r7-hn .ok span { color:#2f6b45; } @media (max-width:700px){ .r7-hn div { display:block; } }
  .r7-ft { color:var(--text-muted) !important; }
  @media (max-width:700px){ .r7-src span { max-width:100%; } .r7-start { margin-left:0; } .r7-err { flex-wrap:wrap; } }`;
  const D7B = [['월', '수지', '12/21', '', '7건 · 담당 확인 9/9'], ['화', '용제·화학', '12/22', '', '2건 · 담당 확인 2/2'], ['수', '금속', '12/23', '', '5건 · 담당 확인 5/6'], ['목', '기초 화학품', '12/24', 'on', '24건 · 담당 확인 <b>18/26</b>'], ['금', '목재·천연물', '12/25', '', '3건 · 담당 확인 3/3']];
  function strip7() { return `<div class="rp-card r6-strip"><span class="lb">기초 원료 1주</span>${[['나프타', -1.4], ['프로필렌', 0.6], ['철광석', 1.2], ['황산', -0.5], ['황', 2.1], ['가성소다', -0.9]].map(function (r) { return `<span class="it"><b>${r[0]}</b>${pct(r[1])}</span>`; }).join('')}<span class="sr">출처: SunSirs · 12/24 기준</span></div>`; }
  function cardBase() {
    return card6({ nm: '가성소다', kind: '기초 원료', day: '12/24(목) 06:02',
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/23 기준 · 매일 수집', now: '118', unit: '달러/t', raw: '부가세 제외 · 원래 894위안', cells: [['1주', -0.9], ['1개월', null], ['3개월', null]], ext: null, sp: [905, 902, 900, 896, 894], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> 가성소다 (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준',
      title: '가성소다, 1주 0.9% 하락 — 연말 거래 한산', ai: '가성소다는 톤당 894위안으로 1주 0.9% 내렸습니다. 연말 거래가 줄면서 공장 출고가가 조금씩 내려가는 흐름입니다. 규산나트륨 등 가성소다를 쓰는 품목은 1월 견적 때 인하 여지를 확인해 볼 만합니다.',
      refs: ['sunsirs.com'], chainB: { base: true, main: '가성소다', raws: [['소다애시', 0.4]], on: -1 }, head: '📊 이 원자재를 쓰는 품목 2건 · 담당 1명 · 확인 1/1<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp6('김', '김하늘', [['가온테크', '규산나트륨 25kg'], ['미래산업', '가성소다 flake 98%']], true, rqCmt('김', '담당', '김하늘', '12/24 10:05', '두 품목 모두 1월 견적 때 단가 다시 받아 보겠습니다.', 0, '', true), {}) });
  }
  function cardTwo() {
    return card6({ nm: 'PP', kind: '주원자재 · 사출용', day: '12/28(월) 06:02',
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/24 기준 · 매일 수집', now: '1,042', unit: '달러/t', raw: '부가세 제외 · 원래 7,890위안', cells: [['1주', -0.8], ['1개월', null], ['3개월', null]], ext: null, sp: [7950, 7940, 7920, 7900, 7890], spl: '최근 2주' }, tk2: ['PP · 섬유용', '1,058', 0.3],
      src: '출처: <a>SunSirs</a> PP 사출용·섬유용 (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준',
      title: 'PP 사출용 0.8% 하락, 섬유용은 보합', ai: 'PP 사출용은 톤당 7,890위안으로 1주 0.8% 내렸고 섬유용은 0.3% 올랐습니다. 결속끈·마대류 단가는 당분간 보합 가능성이 큽니다.',
      refs: ['sunsirs.com'], chainB: { main: 'PP', raws: [['프로필렌', 0.6]], on: -1 }, head: '📊 이 원자재를 쓰는 품목 2건 · 담당 1명 · 확인 0/1<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp6('김', '김하늘', [['가온테크', 'PP 결속끈 (백색)'], ['미래산업', 'PP 마대 50kg']], false, '', { admin: true }) });
  }
  function cardHome(refs, notes) {
    const c = card6({ nm: '톨루엔', kind: '주원자재', day: '12/29(화) 06:02',
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/28 기준 · 매일 수집', now: '742', unit: '달러/t', raw: '부가세 제외 · 원래 5,620위안', cells: [['1주', 1.2], ['1개월', null], ['3개월', null]], ext: null, sp: [5550, 5560, 5580, 5600, 5620], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> 톨루엔 (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준', title: '톨루엔 1주 상승',
      ai: '톨루엔은 톤당 5,620위안으로 1주 1.2% 올랐습니다. 공급이 빠듯하다는 보도가 있어 신너류 단가를 확인해 볼 만합니다.', refs: refs, chainB: { main: '톨루엔', raws: [['나프타', -1.4]], on: -1 }, head: '', rows: '' });
    const d = document.createElement('div'); d.innerHTML = c; const src = d.querySelector('.r7-src');
    while (src.nextSibling) src.nextSibling.remove();
    src.insertAdjacentHTML('afterend', `<div class="r7-hn">${notes.map(function (n) { return `<div class="${n[0]}"><b>${n[1]}</b><span>${n[2]}</span></div>`; }).join('')}</div>`);
    return d.innerHTML;
  }
  function cardNum() {
    return card6({ nm: '황산', kind: '주원자재', day: '12/24(목) 06:02', numOnly: true,
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/23 기준 · 매일 수집', now: '125', unit: '달러/t', raw: '부가세 제외 · 원래 947위안', cells: [['1주', -0.5], ['1개월', null], ['3개월', null]], ext: null, sp: [955, 953, 952, 950, 947], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> 황산 (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준',
      title: '황산 1주 -0.5%', ai: '황산은 톤당 947위안(12/23 기준)으로 1주 0.5% 내렸습니다.',
      refs: [], chainB: { main: '황산', raws: [['황', 2.1]], on: -1 }, head: '📊 이 원자재를 쓰는 품목 1건 · 담당 1명 · 확인 0/1<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp6('박', '박도윤', [['한빛정밀', '황산 98% 공업용']], false, '', { admin: true }) });
  }
  function head6(pub, days, wk) {
    return `<div class="rp-card"><div class="rp-top"><div class="rp-title"><h2>시황 리포트</h2>${pub ? '' : '<span class="rp-prep">준비 중 · 관리자만 보임</span>'}</div>
      <div class="rp-wk"><span class="ar">◀</span>${wk || '2026년 12월 5주차 (12/28~1/1)'}<span class="ar">▶</span></div></div>
      <div class="r6-days">${(days || D6).map(function (d) { return `<div class="r6-day ${d[3] === 'on' ? 'on' : d[3] === 'later' ? 'later' : ''}">${d[3] === 'today' ? '<span class="today">오늘</span>' : ''}<div class="w">${d[0]} · ${d[2]}</div><div class="n">${d[1]}</div><div class="s">${d[4]}</div></div>`; }).join('')}</div></div>`;
  }
  function strip6() { return `<div class="rp-card r6-strip"><span class="lb">기초 원료 1주</span>${[['나프타', -1.4], ['에틸렌', 0.8], ['프로필렌', 0.6], ['파라자일렌', -2.6], ['메탄올', 3.6]].map(function (r) { return `<span class="it"><b>${r[0]}</b>${pct(r[1])}</span>`; }).join('')}<span class="sr">출처: SunSirs · 12/24 기준</span></div>`; }
  function pin6() { return `<div class="r6-pin"><div class="t">📌 이슈 댓글</div><div class="r"><span class="tx"><span class="m">폴리에틸렌</span> <span class="a">(박도윤 담당)</span> : ○○화학 1월 출하분부터 kg당 50원 인상 검토 중 — 한빛정밀·대성기공 1월 발주분 이번 주 확정 권유 예정</span><span class="x">해제</span></div></div>`; }
  const PE6 = '<span>주원자재</span><span class="m">폴리에틸렌</span><span class="ar">←</span><span>기초 원료</span><span class="r rk cur">나프타 ›</span><span class="r rk">에틸렌 ›</span>';
  const PE6_ON = '<span>주원자재</span><span class="m">폴리에틸렌</span><span class="ar">←</span><span>기초 원료</span><span class="r rk on">나프타 ›</span><span class="r rk">에틸렌 ›</span>';
  const PP6 = '<span>주원자재</span><span class="m">PP</span><span class="ar">←</span><span>기초 원료</span><span class="r rk cur">프로필렌 ›</span>';
  function grp6(av, name, items, ok, t, opt) {
    opt = opt || {};
    const its = items.map(function (x) { return `<div class="it"><span class="cu">${x[0]}</span><span>${x[1]}</span>${ok ? '<span class="ok">✓</span>' : ''}</div>`; }).join('');
    const hint = ok ? '' : opt.mine ? '' : `<div class="g-hint">${'첫 댓글 전'}</div>`;
    const start = (!ok && opt.mine && !opt.compose) ? `<div class="g-start">💬 첫 댓글 남기기 — 댓글 1번이면 위 품목 ${items.length}건 모두 확인</div>` : '';
    if (opt.admin && !ok && !opt.err) return grp6(av, name, items, ok, t, {}).replace('<div class="g-hint">첫 댓글 전</div>', `<div class="r7-start"><span class="b">💬 시험 댓글 쓰기</span>관리자 댓글로는 ✓가 되지 않습니다 (${name} 담당 댓글만)</div>`);
    const cmp = opt.err ? `<div class="r6-cmp"><div class="ta">1월 견적 받을 때 이 단가 기준으로 비교 부탁드립니다.</div><div class="r7-err">이 품목은 이 리포트와 연결이 바뀌어 댓글을 남길 수 없습니다. 새로고침한 뒤 다시 확인해 주세요.<span class="b">새로고침</span></div><div class="ft r7-ft">관리자 댓글로는 ✓가 되지 않습니다<span class="b">등록</span></div></div>` : opt.compose ? `<div class="r6-cmp"><div class="ta">한빛정밀 PE 포대는 공급사 재고 충분해 1월도 현재 단가 유지 예정입니다. 청비닐 봉투는 다음 주 견적 다시 받겠습니다.</div><div class="ft">✓ 등록하면 위 품목 ${items.length}건이 모두 확인됩니다<span class="b">등록</span></div></div>` : '';
    return `<div class="g-grp ${ok ? 'ok' : ''}"><div class="g-row ${ok ? 'checked' : 'unchecked'}"><div class="g-who"><div class="g-av ${ok ? '' : 'n'}">${av}</div>${name}<span class="cnt">품목 ${items.length}건</span></div>
      <div class="g-st"><span class="dot">${ok ? '✓' : '○'}</span><span>${ok ? '확인' : '아직'}</span></div>
      <div class="g-its"><div class="g-its-lb">📦 품목</div>${its}</div>${hint}${start}</div>${t ? `<div class="comment-thread open g-thread">${t}</div>` : ''}${cmp}</div>`;
  }
  // B안(12/23 재홍님 선택): 주원자재 / 기초 원료 두 줄 표
  function chainB(c) {
    const chip = (r, i) => `<span class="chip${c.on === i ? ' on' : ''}">${c.raws.length > 1 ? `<em>${i + 1}순위</em>` : ''}${r[0]}<i class="${r[1] > 0 ? 'up6' : 'dn6'}">${r[1] > 0 ? '▲' : '▼'}${Math.abs(r[1])}%</i></span>`;
    // 12/23 재홍님: "주원자재" 글자 빼고 한 줄로 — 「PP 기초 원료 [프로필렌 ▲0.6% ›]」
    return `<div class="f1"><span class="fbm">${c.main}<span class="k2">${c.base ? '와 함께 쓰는 원료' : '의 기초 원료'}</span></span>${c.raws.map(chip).join('')}</div>`;
  }
  function card6(o) {
    const items = o.noItems ? '' : `<div class="items-box"><div class="items-box-head">${o.head}</div>${o.chainB ? chainB(o.chainB) : `<div class="g-chain"><span class="lb">원가 사슬</span><span class="rq-ch">${o.chain}</span><span class="nt">이 게시물의 모든 품목 공통</span></div>`}${o.pop || ''}${o.rows}</div>`;
    return `<div class="post-card" style="margin-top:16px"><div class="post-head"><div class="bot-icon"><img src="bot-icon.png" alt=""></div><span class="material-badge">${o.nm}</span><div class="bot-name">AI 시황봇</div><span class="post-time">${o.day}</span></div>
      ${t4(Object.assign({ nm: o.nm, kind: o.kind }, o.tk))}${o.tk2 ? `<div class="r7-t2"><span class="n">${o.tk2[0]}</span><span class="v"><b>${o.tk2[1]}</b> 달러/t</span><span class="w">1주 <b class="${o.tk2[2] > 0 ? 'u' : 'd'}">${o.tk2[2] > 0 ? '▲' : '▼'}${Math.abs(o.tk2[2])}%</b></span><span class="w">1개월 —</span><span class="w">3개월 —</span></div>` : ''}<div class="t4-src">${o.src}</div><div class="post-title">${o.title}</div>
      <button type="button" class="report-prompt-btn">📝 AI 보고서 프롬프트 생성</button>
      ${o.numOnly ? '<div class="r7-num"><b>AI 요약 준비 중</b>시세 숫자만 먼저 올렸습니다. 다음 날 아침에 AI 요약을 다시 만듭니다.</div>' : ''}<div class="ai4">${o.ai}</div>${o.refs.length ? `<div class="ai4-src r7-src"><em>요약 근거</em>${o.refs.map(function (r) { return `<span title="${r}"><i>${r}</i> ↗</span>`; }).join('')}</div>` : ''}${items}</div>`;
  }
  const TH_PE = () => rqCmt('박', '담당', '박도윤', '12/28 09:40', '○○화학 1월 출하분부터 kg당 50원 인상 검토 중. 한빛정밀·대성기공 1월 발주분 이번 주 확정 권유 예정입니다.', 0, '', true)
    + rqCmt('한', '팀장', '한지훈', '12/28 10:15', '두 곳 다 1월 물량 미리 잡아 두는 게 좋겠습니다. 단가 확정되면 공유해 주세요.', 1, '박도윤', false);
  function cardPE(opt) {
    opt = opt || {};
    return card6({ nm: '폴리에틸렌', kind: '주원자재', day: '12/28(월) 06:02', noItems: opt.noItems,
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/24 기준 · 매일 수집', now: '1,251', unit: '달러/t', raw: '부가세 제외 · 원래 9,466위안', cells: [['1주', 1.9], ['1개월', null], ['3개월', null]], ext: opt.open ? [['6개월', null], ['1년', null]] : null, open: !!opt.open, sp: [9291, 9300, 9350, 9380, 9420, 9466], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> LLDPE (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준 · 환율 1달러 = 6.7051위안',
      title: '폴리에틸렌, 이번 주 소폭 상승',
      ai: 'LLDPE는 톤당 9,466위안으로 1주 1.9% 올랐습니다. 연말 재고 조정이 끝나고 포장재용 주문이 다시 늘었다는 보도가 있습니다. PE 필름·포대류 공급사 단가는 1월 발주분부터 반영될 수 있습니다.',
      refs: opt.v7 ? ['China LLDPE prices edge up as packaging makers restock ahead of the New Year holiday', 'mysteel.net'] : ['news.metal.com', 'mysteel.net'],
      chain: opt.pop ? PE6_ON : PE6, chainB: { main: '폴리에틸렌', raws: [['나프타', -1.4], ['에틸렌', 0.8]], on: opt.pop ? 0 : -1 },
      pop: opt.pop ? `<div class="r6-pop"><div class="t"><b>나프타</b><small>기초 원료 1순위 · SunSirs · 12/24 기준</small><span class="x">닫기 ✕</span></div><div class="g"><span><small>현재</small>7,286위안/t</span><span><small>1주</small>${pct(-1.4)}</span><span><small>1개월</small><span class="rp-flat">—</span></span></div><div class="s">1개월·3개월은 시세 기록이 쌓이면 보입니다(12/16부터 수집)</div></div>` : '',
      head: '📊 이 원자재를 쓰는 품목 5건 · 담당 2명 · 확인 1/2<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp6('박', '박도윤', [['한빛정밀', '방청 청비닐 봉투'], ['한빛정밀', 'PE 포대 25kg용'], ['대성기공', 'PE 필름 롤 0.05mm'], ['대성기공', '비닐 커버 대형']], !opt.mgr, opt.mgr ? '' : TH_PE(), { mine: !!opt.mgr, compose: !!opt.mgr })
        + grp6('김', '김하늘', [['가온테크', 'PE 지퍼백 대형']], false, '', { admin: !!opt.v7, err: !!opt.err }) });
  }
  function cardPP(opt) {
    opt = opt || {};
    return card6({ nm: 'PP', kind: '주원자재', day: '12/28(월) 06:02', noItems: opt.noItems,
      tk: { cls: 'cn', lb: '중국 · SunSirs', sub: '12/24 기준 · 매일 수집', now: '1,042', unit: '달러/t', raw: '부가세 제외 · 원래 7,890위안', cells: [['1주', -0.8], ['1개월', null], ['3개월', null]], ext: null, sp: [7950, 7940, 7920, 7900, 7890], spl: '최근 2주' },
      src: '출처: <a>SunSirs</a> PP(섬유용) (중국 내수 공장 출고가) · 등락은 원래 위안 값 기준',
      title: 'PP, 1주 0.8% 하락 — 연말 수요 둔화',
      ai: 'PP(섬유용)는 톤당 7,890위안으로 1주 0.8% 내렸습니다. 중국 내 신규 설비 가동으로 공급이 늘었다는 보도가 있습니다. 결속끈·마대류 단가는 당분간 보합 가능성이 큽니다.',
      refs: opt.v7 ? [] : ['sunsirs.com', 'news.metal.com'],
      chain: PP6, chainB: { main: 'PP', raws: [['프로필렌', 0.6]], on: -1 }, head: '📊 이 원자재를 쓰는 품목 2건 · 담당 1명 · 확인 0/1<span class="sub">담당별로 묶어 댓글 1번</span>',
      rows: grp6('김', '김하늘', [['가온테크', 'PP 결속끈 (백색)'], ['미래산업', 'PP 마대 50kg']], false, '', { admin: !!opt.v7 }) });
  }
  // 원가 사슬 띠 다시 그리기 — 시안 3가지(12/23 재홍님 "한눈에 안 들어옴")
  const CH_CSS = `
  .cv { margin:14px 0 22px; } .cv-t { font-size:13px; font-weight:800; color:#2b2340; margin:0 0 6px; } .cv-t small { font-weight:500; color:var(--text-muted); margin-left:6px; }
  .cv-box { border:1px solid var(--border); border-radius:12px; overflow:hidden; background:#fff; }
  .cv-head { padding:10px 16px; font-size:13px; color:var(--text-muted); background:#faf9fc; border-bottom:1px solid var(--border); }
  /* A 흐름: 원료 → 주원자재 → 품목 */
  .fa { display:flex; align-items:stretch; gap:0; padding:12px 16px; background:#f6f2fd; border-left:5px solid #5a3d8a; }
  .fa .nd { display:flex; flex-direction:column; justify-content:center; padding:8px 14px; border-radius:10px; background:#fff; border:1.5px solid #d9cdf2; min-width:0; }
  .fa .nd small { font-size:11px; color:#7a7590; font-weight:700; } .fa .nd b { font-size:16px; color:#2b2340; margin-top:1px; white-space:nowrap; }
  .fa .nd .v { font-size:12px; font-weight:700; margin-top:2px; white-space:nowrap; }
  .fa .nd.raw { cursor:pointer; } .fa .nd.raw b::after { content:' ›'; color:#5a3d8a; }
  .fa .nd.main { background:#5a3d8a; border-color:#5a3d8a; } .fa .nd.main small { color:#d9cdf2; } .fa .nd.main b { color:#fff; } .fa .nd.main .v { color:#ffd9d2; }
  .fa .nd.item { background:transparent; border:1.5px dashed #c9bde6; } .fa .nd.item b { font-size:14px; }
  .fa .ar { display:grid; place-items:center; padding:0 8px; color:#5a3d8a; font-size:20px; font-weight:800; }
  .fa .alt { display:flex; flex-direction:column; gap:6px; }
  .fa .alt .nd { padding:5px 12px; } .fa .alt .nd b { font-size:14px; }
  /* B 두 줄 표 */
  .fb { padding:10px 16px; background:#f6f2fd; border-left:5px solid #5a3d8a; display:grid; grid-template-columns:auto 1fr; gap:6px 14px; align-items:center; font-size:14px; }
  .fb .k { font-size:12px; font-weight:800; color:#5a3d8a; white-space:nowrap; } .fb .vv { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .fb .fbm { font-weight:800; color:#2b2340; font-size:15px; } .fb .chip { border:1px solid #cdbfee; background:#fff; border-radius:8px; padding:3px 10px; font-weight:700; color:#2b2340; cursor:pointer; white-space:nowrap; }
  .fb .chip em { font-style:normal; font-size:11px; color:#7a7590; font-weight:600; margin-right:4px; } .fb .chip i { font-style:normal; font-size:12px; margin-left:6px; } .fb .chip::after { content:' ›'; color:#5a3d8a; } .fb .chip.on { background:#3d2f6b; border-color:#3d2f6b; color:#fff; } .fb .chip.on em, .fb .chip.on::after { color:#d9cdf2; } .fb .chip.on i { color:#ffd27a; } .fb .nt6 { margin-left:auto; font-size:11.5px; font-weight:600; color:#5a3d8a; } #rp-view .items-box .fb { border-top:1px solid #d9cdf2; border-bottom:1px solid #d9cdf2; } @media (max-width:700px){ .fb { align-items:start; } .fb .k { padding-top:4px; } .fb .nt6 { margin-left:0; width:100%; } }
  /* C 한 문장 */
  .fc2 { padding:11px 16px; background:#f6f2fd; border-left:5px solid #5a3d8a; font-size:14px; line-height:1.7; color:#2b2340; }
  .fc2 b { font-weight:800; } .fc2 .lk { display:inline-block; margin-left:6px; font-size:13px; font-weight:700; color:#5a3d8a; border-bottom:1px solid #b9a8e2; cursor:pointer; white-space:nowrap; }
  .f1 { display:flex; align-items:center; flex-wrap:wrap; gap:6px 10px; padding:11px 16px; background:#f6f2fd; border-left:5px solid #5a3d8a; border-top:1px solid #d9cdf2; border-bottom:1px solid #d9cdf2; font-size:14px; }
  .f1 .fbm { font-weight:800; color:#2b2340; font-size:15px; } .f1 .k2 { font-size:13.5px; font-weight:600; color:#5a3d8a; margin-left:1px; } .f1 .k { font-size:12.5px; font-weight:700; color:#5a3d8a; margin-right:-2px; }
  .f1 .chip { border:1px solid #cdbfee; background:#fff; border-radius:8px; padding:3px 10px; font-weight:700; color:#2b2340; cursor:pointer; white-space:nowrap; }
  .f1 .chip em { font-style:normal; font-size:11px; color:#7a7590; font-weight:600; margin-right:4px; } .f1 .chip i { font-style:normal; font-size:12px; margin-left:6px; } .f1 .chip::after { content:' ›'; color:#5a3d8a; }
  .f1 .chip.on { background:#3d2f6b; border-color:#3d2f6b; color:#fff; } .f1 .chip.on em, .f1 .chip.on::after { color:#d9cdf2; } .f1 .chip.on i { color:#ffd27a; }
  .f1 .nt6 { margin-left:auto; font-size:11.5px; font-weight:600; color:#5a3d8a; }
  @media (max-width:700px){ .f1 { padding:10px 12px; row-gap:8px; } .f1 .fbm { width:100%; } .f1 .chip { padding:3px 7px; font-size:13px; } .f1 .chip i { font-size:11px; margin-left:4px; } .f1 .chip em { font-size:10.5px; margin-right:3px; } .f1 .nt6 { display:none; } }
  .up6 { color:#c0392b; } .dn6 { color:#1f5fbf; }
  @media (max-width:700px){ .fa { flex-wrap:wrap; row-gap:6px; padding:10px 12px; } .fa .ar { padding:0 4px; font-size:16px; } .fa .nd { padding:6px 10px; } .fa .nd b { font-size:14px; } .fb { padding:10px 12px; gap:6px 10px; } .fc2 { padding:10px 12px; } }`;
  function chainVariants() {
    const head = (n, d) => `<div class="cv-head">📊 이 원자재를 쓰는 품목 ${n}건 · 담당 ${d}명 · 확인 1/${d}</div>`;
    const A = (main, mv, raws, n) => `<div class="fa">${raws.length > 1 ? `<div class="alt">${raws.map(r => `<div class="nd raw"><small>기초 원료 ${r[2]}</small><b>${r[0]}</b><span class="v ${r[1] > 0 ? 'up6' : 'dn6'}">1주 ${r[1] > 0 ? '▲' : '▼'}${Math.abs(r[1])}%</span></div>`).join('')}</div>` : `<div class="nd raw"><small>기초 원료</small><b>${raws[0][0]}</b><span class="v ${raws[0][1] > 0 ? 'up6' : 'dn6'}">1주 ${raws[0][1] > 0 ? '▲' : '▼'}${Math.abs(raws[0][1])}%</span></div>`}
      <div class="ar">→</div><div class="nd main"><small>주원자재</small><b>${main}</b><span class="v">1주 ${mv > 0 ? '▲' : '▼'}${Math.abs(mv)}%</span></div><div class="ar">→</div><div class="nd item"><small>우리 품목</small><b>${n}건</b></div></div>`;
    const B = (main, raws) => `<div class="fb"><span class="k">주원자재</span><span class="vv"><span class="fbm">${main}</span></span><span class="k">기초 원료</span><span class="vv">${raws.map(r => `<span class="chip">${raws.length > 1 ? `<em>${r[2]}</em>` : ''}${r[0]}<i class="${r[1] > 0 ? 'up6' : 'dn6'}">${r[1] > 0 ? '▲' : '▼'}${Math.abs(r[1])}%</i></span>`).join('')}</span></div>`;
    const C = (main, raws) => `<div class="fc2">🔗 <b>${main}</b>은(는) <b>${raws.map(r => r[0]).join('</b>·<b>')}</b>(으)로 만들어요 — 이번 주 ${raws.map(r => `${r[0]} <span class="${r[1] > 0 ? 'up6' : 'dn6'}">${r[1] > 0 ? '▲' : '▼'}${Math.abs(r[1])}%</span>`).join(', ')}${raws.map(r => `<span class="lk">${r[0]} 시세 보기 ›</span>`).join('')}</div>`;
    const PE = ['폴리에틸렌', 1.9, [['나프타', -1.4, '1순위'], ['에틸렌', 0.8, '2순위']], 5, 2];
    const PP = ['PP', -0.8, [['프로필렌', 0.6, '1순위']], 2, 1];
    const sec = (t, sub, fn) => `<div class="cv"><div class="cv-t">${t}<small>${sub}</small></div>${[PE, PP].map(x => `<div class="cv-box" style="margin-bottom:10px">${head(x[3], x[4])}${fn(x)}</div>`).join('')}</div>`;
    return band6('원가 사슬 띠 다시 그리기 — 3가지 안 (지금 모양 → A·B·C)') + `<div class="rp">`
      + `<div class="cv"><div class="cv-t">지금 모양<small>(한눈에 안 들어온다는 부분)</small></div>${[PE, PP].map(x => `<div class="cv-box" style="margin-bottom:10px">${head(x[3], x[4])}<div class="g-chain"><span class="lb">원가 사슬</span><span class="rq-ch">${x === PE ? PE6 : PP6}</span><span class="nt">이 게시물의 모든 품목 공통</span></div></div>`).join('')}</div>`
      + sec('A. 흐름 그림', '기초 원료 → 주원자재 → 우리 품목, 왼쪽에서 오른쪽으로 · 각 칸에 1주 등락', x => A(x[0], x[1], x[2], x[3]))
      + sec('B. 두 줄 표', '주원자재 / 기초 원료를 줄로 나눔 · 원료 칩에 1주 등락', x => B(x[0], x[2]))
      + sec('C. 한 문장', '말로 풀어 씀 · 시세 보기 링크', x => C(x[0], x[2])) + `</div>`;
  }
  function band6(t) { return `<div class="rp-band">👁 ${t}</div>`; }
  function rp6(screen) {
    if (screen === 'rp7list') return band6('재홍님(관리자) 화면 — 시황 리포트 [준비] · 월요일(수지) 탭 · 두 번째 카드(PP)는 근거가 없는 카드') + `<div class="rp">${head6()}${strip7()}${pin6()}</div>${cardPE({ v7: true })}${cardPP({ v7: true })}`;
    if (screen === 'rp7base') return band6('재홍님(관리자) 화면 — 지난주 목요일(기초 화학품) · 기초 원료 카드 + AI 요약이 아직 없는 카드') + `<div class="rp">${head6(false, D7B, '2026년 12월 4주차 (12/21~12/25)')}</div>${cardBase()}${cardNum()}`;
    if (screen === 'rp7home') return band6('① 지금 — 근거를 눌렀는데 기사가 아니라 사이트 첫 화면이 열림') + cardHome(['procurementresource.com', 'sunsirs.com'], [['ok', 'procurementresource.com', '누르면 → 톨루엔 가격 페이지가 열림'], ['bad', 'sunsirs.com', '누르면 → SunSirs 첫 화면이 열림. 톨루엔 내용을 직접 찾아야 함']])
      + band6('② 바꾼 뒤, 같은 사이트의 기사도 검색된 경우 — 첫 화면 대신 기사로 연결') + cardHome(['procurementresource.com', 'sunsirs.com'], [['ok', 'procurementresource.com', '누르면 → 톨루엔 가격 페이지가 열림'], ['ok', 'sunsirs.com', '누르면 → 톨루엔 기사가 바로 열림']])
      + band6('③ 바꾼 뒤, 첫 화면만 검색된 경우 — 그 근거는 표시하지 않음') + cardHome(['procurementresource.com'], [['ok', 'procurementresource.com', '누르면 → 톨루엔 가격 페이지가 열림']]);
    if (screen === 'rp7two') return band6('재홍님(관리자) 화면 — 시세가 2개인 카드(PP 사출용·섬유용)') + `<div class="rp">${head6()}</div>${cardTwo()}`;
    if (screen === 'rp7cmt') return band6('재홍님(관리자) 화면 — 댓글 쓰는 사이에 품목 연결이 바뀐 경우의 안내') + `<div class="rp">${head6()}</div>${cardPE({ v7: true, err: true })}`;
    if (screen === 'rp6chain') return chainVariants();
    if (screen === 'rp6list') return band6('재홍님(관리자) 화면 — 시황 리포트 [준비] · 월요일(수지) 탭') + `<div class="rp">${head6()}${strip6()}${pin6()}</div>${cardPE()}${cardPP()}`;
    if (screen === 'rp6open') return band6('재홍님(관리자) 화면 — [3개월 ◂] 펼침 + 기초 원료 [나프타 ›] 누름') + `<div class="rp">${head6()}</div>${cardPE({ open: true, pop: true })}`;
    if (screen === 'rp6mgr') return band6('박도윤(담당) 화면 — 자기 담당 카드에서 댓글 1번 쓰는 중 (5단계는 관리자만 · 8단계 공개 뒤 모습)') + `<div class="rp">${head6(true)}</div>${cardPE({ mgr: true })}`;
    if (screen === 'rp6view') return band6('이서준(남부 담당 · 우리 팀 등록 품목 0개) 화면 — 보기 전용 (8단계 공개 뒤 모습)') + `<div class="rp">${head6(true)}${strip6()}<div class="r6-note">ℹ️ 우리 팀 등록 품목이 없어 전체 리포트를 보기 전용으로 보여 드려요.</div></div>${cardPE({ noItems: true })}${cardPP({ noItems: true })}`;
    return '';
  }
  window.__rpDraw = function (screen) {
    let st = document.getElementById('rp-css'); if (!st) { st = document.createElement('style'); st.id = 'rp-css'; st.textContent = CSS + RP_CSS2 + SRC2_CSS + IT_CSS + V3_CSS + V4_CSS + G_CSS + R6_CSS + CH_CSS + R7_CSS; document.head.appendChild(st); }
    document.querySelectorAll('.main > div').forEach(function (d) { d.style.display = 'none'; });
    let v = document.getElementById('rp-view'); if (!v) { v = document.createElement('div'); v.id = 'rp-view'; document.querySelector('.main').appendChild(v); }
    v.style.display = ''; v.innerHTML = /^rp[67]/.test(screen) ? rp6(screen) : screen === 'src3' ? src3() : screen === 'rpost3' ? rpost3() : (screen === 'items' || screen === 'itemform') ? items() : screen === 'rpost5' ? rpost5() : rpost4();
    if (screen === 'itemform') { const d = document.createElement('div'); d.innerHTML = itemForm(); document.body.appendChild(d.firstElementChild); }
    if (screen !== 'rpost3' && screen !== 'rpost4' && screen !== 'rpost5' && !/^rp[67]/.test(screen)) document.querySelector('.main').classList.add('main-wide'); else { document.querySelector('.main').classList.remove('main-wide'); v.style.maxWidth = '760px'; }
    const tb = document.querySelector('.topbar'); if (tb) tb.style.display = 'none';
    const pa = document.getElementById('pinned-area'); if (pa) pa.style.display = 'none';
    // 사이드바: MRO 자재 시황 묶음에 새 메뉴 2개(관리자만) — 시황 설정 아래
    document.querySelectorAll('.nav-item.active').forEach(function (n) { n.classList.remove('active'); });
    const ref = document.getElementById('nav-settings');
    if (ref && !document.getElementById('nav-report')) {
      const mk = function (id, txt, icon) { const d = ref.cloneNode(true); d.id = id; d.removeAttribute('onclick'); d.style.display = 'flex'; d.innerHTML = `<span class="ic">${icon}</span> ${txt}`; return d; };
      const a = mk('nav-report', '시황 리포트 <span style="font-size:9.5px;font-weight:800;background:#7c5aa8;color:#fff;border-radius:4px;padding:0 4px;margin-left:4px">준비</span>', '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>');
      const b = mk('nav-sources', '자료 출처 <span style="font-size:9.5px;font-weight:800;background:#7c5aa8;color:#fff;border-radius:4px;padding:0 4px;margin-left:4px">준비</span>', '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>');
      ref.after(a); if (!/^rp[67]/.test(screen)) a.after(b); // v1.11: 자료 출처 메뉴 삭제 — 5단계 시안엔 시황 리포트만
    }
    const on = document.getElementById((screen === 'src' || screen === 'src2' || screen === 'src3') ? 'nav-sources' : (screen === 'items' || screen === 'itemform') ? 'nav-items' : 'nav-report'); if (on) on.classList.add('active');
    const od = v.querySelector('.r6-day.on'); if (od) od.parentElement.scrollLeft = Math.max(0, od.offsetLeft - od.parentElement.offsetLeft - 20);
    window.scrollTo(0, 0);
  };
})();
