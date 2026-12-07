// 재고·선매출 시안 (가짜 데이터) — 실제 feed.html 화면 틀 위에 그림
const {chromium}=require('playwright');
const MP=k=>'A1000'+String(k).slice(-6).padStart(6,'0');
const N=n=>n===0?'0':(n==null?'':Math.round(n).toLocaleString('ko-KR'));
const COLS=['아이템키','시트구분','구분','고객사','매출월','매입월','구매사-통합','구매사담당','품목담당','PO_NO','mp자재코드','구매사발주번호','주문품명','규격','공급사','매입단위','매입수량','매출단위','매출수량','매입단가','매입금액','매출단가','매출금액','소분류','담당자','이익금','이익율','재고소진 아이템키'];
const NUMC=new Set(['매입수량','매출수량','매입단가','매입금액','매출단가','매출금액','이익금']);
const SUP=['(주)대왕상사','한빛산업','동성베어링','(주)유니테크','세원안전','우진유압'];
function rec(k,g,b,c,m,nm,sp,q,amt,mgr,sub,extra){
 const st=g==='재고'; const buy=st?amt:Math.round(amt*0.88), sell=st?Math.round(amt*1.1):amt;
 return Object.assign({'아이템키':k,'시트구분':st?'재고':'당월매출','구분':st?'매출없는매입':'매입없는매출','고객사':c,'매출월':st?'':m,'매입월':st?m:'','구매사-통합':b,'구매사담당':mgr,'품목담당':'신은지','PO_NO':'17'+k.slice(-5)+'-1','mp자재코드':MP(k),'구매사발주번호':b.replace(/\(주\)|주식회사/g,'').slice(0,4)+'-'+k.slice(-4),'주문품명':nm,'규격':sp,'공급사':SUP[Number(k.slice(-1))%SUP.length],'매입단위':'EA','매입수량':q,'매출단위':'EA','매출수량':q,'매입단가':Math.round(buy/q),'매입금액':buy,'매출단가':Math.round(sell/q),'매출금액':sell,'소분류':sub,'담당자':'신은지','이익금':sell-buy,'이익율':((sell-buy)/sell*100).toFixed(1)+'%','재고소진 아이템키':'',_g:g},extra||{});
}
const MY=[
 rec('5601123','재고','가산정밀(주)','가산정밀 1공장','2611월','O-링 세트','NBR 70 P-50',50,412000,'박도윤','패킹,씰',{}),
 rec('5590871','재고','가산정밀(주)','가산정밀(주)','2610월','베어링','6205ZZ',40,236000,'김하늘','베어링',{lock:['11월 예정분',1],reason:'고객사 라인 정지(11/20~)로 입고 보류',how:'납품 대기',mon:'27년01월',note:'라인 정지로 입고 연기'}),
 rec('5584410','재고','마루베스틸(주)','마루베스틸 2공장','2609월','작동유','ISO VG46 200L',4,1280000,'박도윤','윤활유',{lock:['11월 예정분',2]}),
 rec('5602290','선매출','마루베스틸(주)','마루베스틸(주)','2611월','인서트 팁','CNMG120408',100,640000,'박도윤','절삭공구',{how:'입고 예정',mon:'26년12월',note:'12/10 입고'}),
 rec('5603015','재고','바른라인(주)','바른라인(주)','2611월','필터 카트리지','10인치 5μm',60,158270,'김하늘','필터',{how:'납품 대기',mon:'27년01월'}),
 rec('5603102','재고','세진계열','세진정밀','2611월','안전장갑','NBR 코팅 L',500,1144661,'박도윤','안전보호구',{how:'납품 대기',mon:'26년12월',note:'12월 1주 납품'})];
const AW=[150,84,92,190]; const KEYW=92;
const MONTHS=['26년12월','27년01월','27년02월','27년03월'];
// 구매사별 보고서 (원) — 전월재고, 전월정산, 당월신규, 예정월별
const stock=[
 ['가산정밀(주)',10309890,5433890,1444266,[1510266,261000,2438800,620000]],
 ['나래스틸계열',26724578,21086588,28665270,[28732260,5566000,5000,0]],
 ['다온시스텍(주)',5798146,5509896,3321857,[3321857,0,288250,0]],
 ['라온특수강(주)',14051485,1811485,1836000,[14076000,0,0,0]],
 ['마루베스틸(주)',89234151,25267500,30749350,[49905882,17392119,24417000,3001000]],
 ['바른라인(주)',219650,61380,0,[0,158270,0,0]],
 ['세진계열',3355089,3355089,1144661,[1144661,0,0,0]],
 ['한결산업(주)',240532,240532,328350,[328350,0,0,0]]];
const pre=[
 ['동해산업(주)',35300,0,0,[35300,0,0,0]],
 ['라온특수강(주)',6678000,0,1335600,[8013600,0,0,0]],
 ['나래스틸계열',99000,0,1045200,[1144200,0,0,0]],
 ['에코머티리얼(주)',87080000,36180000,0,[0,50900000,0,0]],
 ['마루베스틸(주)',129800,0,0,[0,129800,0,0]]];
const items=[ // 나래스틸계열 × 27년01월 (재고만)
 ['5590004','재고','나래스틸(주)','2610월','에어원터치피팅','PC8-02',120,3322800,'곽민수','납품 대기','27년01월','1월 정기 보수용'],
 ['5586648','재고','나래스틸(주)','2610월','호스밴드-독일식','12~22mm',400,1536000,'곽민수','납품 대기','27년01월',''],
 ['5566778','재고','나래스틸(주)','2609월','크립받침판','SS400 200×300',10,707200,'이지훈','현장 보관','27년01월','설비 일정 연기']];
const css=`
.iv-tabs{display:flex;gap:6px;margin:10px 0 8px}.iv-tabs button{border:1px solid var(--border);background:var(--card);border-radius:999px;padding:6px 14px;font:inherit;font-size:13px}.iv-tabs button.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.iv-t td,.iv-t th{white-space:nowrap}.iv-t td.cl{cursor:pointer;color:var(--accent);text-decoration:underline dotted;text-underline-offset:3px}.iv-t td.cl.on{background:#efe6fb;font-weight:700;text-decoration:none;box-shadow:inset 0 0 0 2px var(--accent)}
.iv-t td.z{color:#c9c6c0}.iv-sub td{background:#faf8fd!important;padding:0!important}.iv-sub .box{display:block;width:0;min-width:100%;box-sizing:border-box;overflow-x:auto;padding:10px 12px 12px 22px;border-left:4px solid var(--accent)}
.iv-sub .box h5{margin:0 0 6px;font-size:13px}.iv-mini{border-collapse:collapse;font-size:12px;width:100%}.iv-mini th{background:#efeaf7;color:#3a2f6e;padding:5px 8px;text-align:left}.iv-mini td{border-bottom:1px solid #eeece6;padding:5px 8px;text-align:left}.iv-mini td.r{text-align:right;padding-right:18px}
.iv-k{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:1px 8px}.iv-k.s{background:#e8f0fb;color:#2b5aa0}.iv-k.p{background:#fff1d6;color:#9a5b00}
.iv-lock{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:700;color:#b3413a;background:#fdecea;border-radius:6px;padding:3px 8px}.iv-lock.n2{background:#b3413a;color:#fff}
.iv-in{font:inherit;font-size:12.5px;padding:4px 6px;border:1px solid #c9c5d8;border-radius:6px;background:#fff}.iv-in.m{width:92px}.iv-in.w{width:180px}.iv-in.t{width:120px}.iv-in.req{border-color:#d9534f;background:#fff7f6}.iv-in.ok{border-color:var(--accent);background:#faf7ff}
.wk-t td.iv-key{font-weight:700;color:var(--accent);min-width:80px}.iv-nt{margin-top:12px;border:1px solid var(--border);border-bottom:none}.iv-nt .notif-tab{flex:0 0 auto;min-width:150px;padding:10px 18px 9px}.iv-panel{background:var(--card);border:1px solid var(--border);border-top:none;border-radius:0 0 12px 12px;padding:12px;margin-bottom:10px}.iv-panel .wk-scroll{margin:0}.notif-tab .iv-red{background:#d9534f;color:#fff;border-radius:10px;padding:1px 7px;font-size:11px;margin-left:2px}.wk-t th.iv-ah{background:#e6def5}.wk-t td.iv-ans{background:#fcfbfe}.wk-t .iv-stk{position:sticky;z-index:1;white-space:normal}.wk-t th.iv-stk{z-index:3}.wk-t td.iv-stk{background:#f7f3fd}.iv-upbtn{white-space:nowrap}.iv-listscroll{overflow-x:auto;padding-bottom:4px}.iv-listscroll::-webkit-scrollbar{height:10px}.iv-listscroll::-webkit-scrollbar-thumb{background:#c9c3dc;border-radius:5px}.iv-listscroll::-webkit-scrollbar-track{background:#f1eff6;border-radius:5px}.iv-mini th,.iv-mini td{white-space:nowrap;padding:6px 12px!important}.iv-mini td:not(.l){text-align:right}.iv-mini th{text-align:center!important}.iv-mini th.iv-ah{background:#e6def5}.iv-wide{margin-left:auto}.iv-paste{font-size:12px;background:#eef6ff;color:#2b5aa0;border-radius:8px;padding:6px 10px}
.iv-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0}
.iv-t tr.late td{background:#fff8f7}.iv-t tr.late td.sticky{background:#fff3f1}
.iv-set label{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border:1px solid var(--border);border-radius:10px;margin:6px 0;font-size:13px}.iv-set label.on{border-color:var(--accent);background:#faf7ff}.iv-set label small{display:block;color:var(--text-muted);font-size:12px}
.iv-mgr td,.iv-mgr th{text-align:right;padding:8px 12px}.iv-mgr td.l,.iv-mgr th.l{text-align:left}
`;
function NT(list,on){return `<div class="notif-tabs iv-nt">${list.map((t,i)=>`<button class="notif-tab ${i===on?'active':''}" style="position:relative">${t[0]} <span class="notif-tab-count">${t[1]}</span>${t[2]?`<span class="iv-red">${t[2]}</span>`:''}</button>`).join('')}</div>`;}
function frame(label,view,inner,wide){return {label,view,inner,wide};}
function steps(cur,sub){const t=['① 전사 파일 올리기','② 담당 답변 입력','③ 팀장 최종 확정'];return `<div class="wk-steps">${t.map((x,i)=>`<button class="wk-step ${i<cur?'past':i===cur?'cur':'fut'}" disabled><i></i><b>${x}</b><span>${sub[i]}</span></button>`).join('')}</div>`;}
function teamCards(list){return `<div class="wk-teams">${list.map(([t,st,em,sm])=>`<div class="wk-team ${st}"><span class="ico">${st==='done'?'✓':st==='ing'?'✎':'·'}</span><div style="min-width:0"><b>${t}</b><em>${em}</em><small>${sm}</small></div></div>`).join('')}</div>`;}
function head(up){return `<div class="wk-card"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div class="settings-row-title" style="font-size:16px">재고·선매출</div><select class="iv-in" style="width:auto"><option>2026년 11월</option></select>${up?`<button class="pf-btn pri iv-upbtn" style="margin-left:auto">📤 전사 파일 올리기</button>`:''}</div>`;}
function report(rows,label,openName,openIdx){
 let h=`<div class="pf-tablewrap wk-scroll"><table class="pf-t wk-t iv-t"><tr class="wk-h1"><th class="sticky" rowspan="2">구매사-통합 <small>(원본 H열)</small></th><th rowspan="2">10월 ${label}</th><th rowspan="2">10월 정산</th><th rowspan="2">11월 신규</th><th rowspan="2">11월 ${label}</th><th colspan="${MONTHS.length}" class="grp">처리 예정월 <small>(숫자를 누르면 품목 목록)</small></th><th rowspan="2">예정월 지남</th></tr><tr class="wk-h2">${MONTHS.map(m=>`<th>${m}</th>`).join('')}</tr>`;
 const tot=[0,0,0,0,[0,0,0,0]];
 rows.forEach(([nm,a,b,c,ms],ri)=>{const cur=a-b+c; tot[0]+=a;tot[1]+=b;tot[2]+=c;ms.forEach((v,i)=>tot[4][i]+=v);
  const late=ri===1?'<span class="cf-tag">2건 · 1,812,000</span>':ri===4?'<span class="cf-tag">1건 · 640,000</span>':'';
  h+=`<tr><td class="l sticky"><b>${nm}</b></td><td>${N(a)}</td><td>${N(b)}</td><td>${N(c)}</td><td><b>${N(cur)}</b></td>${ms.map((v,i)=>`<td class="${v?'cl':'z'}${nm===openName&&i===openIdx?' on':''}">${v?N(v):'–'}</td>`).join('')}<td style="text-align:left">${late}</td></tr>`;
  if(nm===openName){h+=`<tr class="iv-sub"><td colspan="${6+MONTHS.length}"><div class="box"><h5>${nm} · ${MONTHS[openIdx]} 처리 예정 재고 — 3건 <span class="pf-mut" style="font-weight:400">· 다시 누르면 접혀요</span></h5>${listTable(items.map(x=>Object.assign(rec(x[0],"재고","나래스틸계열",x[2],x[3],x[4],x[5],x[6],x[7],x[8],"공압부품"),{how:x[9],mon:x[10]})))}</div></td></tr>`;}
 });
 const tc=tot[0]-tot[1]+tot[2];
 h+=`<tr><td class="l tot sticky">동부 합계 <span class="wi-totn">${rows.length}곳</span></td><td class="tot">${N(tot[0])}</td><td class="tot">${N(tot[1])}</td><td class="tot">${N(tot[2])}</td><td class="tot">${N(tc)}</td>${tot[4].map(v=>`<td class="tot">${N(v)}</td>`).join('')}<td class="tot" style="text-align:left">3건 · 2,452,000</td></tr></table></div>`;
 return h;}
const S1=frame('관리자 화면 (주재홍 · 동부 팀장) — 재고 보고서, 숫자를 누르면 그 품목 목록이 펼쳐짐','',
 head(true)+`<span class="wk-due wk-due-late">팀장 [최종 확정] 차례</span></div>
${steps(2,['12/02 전사 파일 올림 · 4팀 자동 생성','8 / 8명 입력 완료','확정 전'])}
<hr class="wk-hr"><div class="wk-ph"><span>팀별 진행</span><span style="color:var(--accent)">전사 4팀</span></div>
${teamCards([['동부','done','답변 완료','재고 248건 · 선매출 21건'],['서부','ing','답변 중 5/7명','재고 131건 · 선매출 12건'],['중부','ing','답변 중 2/4명','재고 64건 · 선매출 9건'],['영업지원','none','메일 보냄','재고 22건 · 선매출 8건']])}</div>
<div class="pf-mycard wk-sum"><div><div class="pf-mut">11월 재고 (원)</div><div class="pf-big">${N(176325200)}</div><div class="pf-mut">10월 ${N(149933521)} · <span class="wk-down">+17.6%</span></div></div>
<div><div class="pf-mut">11월 선매출 (원)</div><div class="pf-big">${N(60222700)}</div><div class="pf-mut">10월 ${N(94022100)} · <span class="wk-up">−35.9%</span></div></div>
<div class="pf-bars cf-facts"><div class="pf-mut" style="margin-bottom:4px">한눈에 <small>· 누르면 그 줄만</small></div><button class="cf-fact">재고 <b>248건</b> <i>›</i></button><button class="cf-fact">선매출 <b>21건</b> <i>›</i></button><button class="cf-fact">예정월 지남 <b class="bad">3건</b> <i>›</i></button><button class="cf-fact">처리 예정월 빈칸 <b>0건</b></button></div></div>
<div style="display:flex;justify-content:flex-end;margin-top:10px" class="cf-bar"><button class="pf-btn">📄 PDF</button><button class="pf-btn">📊 엑셀</button><button class="pf-btn">⤢ 넓게 보기</button></div>${NT([["재고 보고서","8곳"],["선매출 보고서","5곳"],["품목 목록","269"],["예정월 지남","3"]],0)}<div class="iv-panel">
${report(stock,'재고','나래스틸계열',1)}</div>
<div class="cf-bar"><button class="pf-btn pri">최종 확정</button><button class="pf-btn">전사 파일 다시 올리기</button><span class="pf-mut">최종 확정하면 이 달 답변이 다음 달 "약속"으로 저장돼요</span></div>`);

function cell(r,c){ const v=r[c]; if(c==='아이템키') return `<td class="l sticky iv-key" style="min-width:${KEYW}px;max-width:${KEYW}px">${v}</td>`; if(c==='주문품명') return `<td class="l"><b>${v}</b></td>`; return `<td class="${NUMC.has(c)||c==='이익율'?'':'l'}">${NUMC.has(c)?N(v):(v===''?'<span class="pf-mut">–</span>':v)}</td>`; }
function stk(i,mode){ if(mode!=='view'||i>=AW.length) return ''; let l=KEYW; for(let k=0;k<i;k++) l+=AW[k]; return ` iv-stk" style="left:${l}px;min-width:${AW[i]}px;max-width:${AW[i]}px${i===AW.length-1?';box-shadow:inset -2px 0 0 #b9a9dc':''}`; }
function ansCells(r,mode){
 const lk=r.lock?`<span class="iv-lock ${r.lock[1]>1?'n2':''}">🔒 ${r.lock[0]}${r.lock[1]>1?' · '+r.lock[1]+'번째 밀림':''}</span>`:'<span class="pf-mut">–</span>';
 if(mode==='view') return `<td class="l iv-ans${stk(0,mode)}">${lk}</td><td class="iv-ans${stk(1,mode)}">${r.mon||''}</td><td class="l iv-ans${stk(2,mode)}">${r.how||''}</td><td class="l iv-ans${stk(3,mode)}">${r.reason||'<span class="pf-mut">–</span>'}</td>`;
 const reason=r.lock?`<input class="iv-in w ${r.reason?'ok':'req'}" value="${r.reason||''}" placeholder="미처리 원인 (필수)">`:'<span class="pf-mut">–</span>';
 return `<td class="l iv-ans">${lk}</td><td class="l iv-ans"><input class="iv-in m ${r.mon?'ok':'req'}" value="${r.mon||''}" placeholder="예: 26년12월"></td><td class="l iv-ans"><input class="iv-in t ${r.how?'ok':'req'}" value="${r.how||''}" placeholder="처리 방법"></td><td class="l iv-ans">${reason}</td>`;}
function fullTable(rows,mode){ const AH=['지난 약속 <small>🔒 수정 불가</small>','처리 예정월','처리 방법','미처리 원인'];
 return `<div class="pf-tablewrap wk-scroll" style="max-height:none"><table class="pf-t wk-t iv-t"><tr class="wk-h1"><th class="sticky" style="min-width:${KEYW}px;max-width:${KEYW}px">아이템키</th>${AH.map((h,i)=>`<th class="iv-ah${stk(i,mode)}">${h}</th>`).join('')}${COLS.filter(c=>c!=='아이템키').map(c=>`<th>${c}</th>`).join('')}</tr>${rows.map(r=>`<tr class="${r.lock?'late':''}">${cell(r,'아이템키')}${ansCells(r,mode)}${COLS.filter(c=>c!=='아이템키').map(c=>cell(r,c)).join('')}</tr>`).join('')}</table></div>`;}
function listTable(rows){ // 보고서 펼침 목록: 원본 정보 먼저, 고정 칸 없이 가로 스크롤
 const FIRST=['아이템키','mp자재코드','구매사-통합','주문품명','규격','고객사','공급사','매입월','매입수량','매입금액'];
 const REST=COLS.filter(c=>FIRST.indexOf(c)<0);
 const td=(r,c)=>{const v=r[c]; if(c==='아이템키') return `<td class="l" style="font-weight:700;color:var(--accent)">${v}</td>`; if(c==='주문품명') return `<td class="l"><b>${v}</b></td>`; return `<td class="${NUMC.has(c)||c==='이익율'?'':'l'}">${NUMC.has(c)?N(v):(v===''?'<span class="pf-mut">–</span>':v)}</td>`;};
 return `<div class="iv-listscroll"><table class="iv-mini"><tr>${FIRST.map(c=>`<th>${c}</th>`).join('')}<th class="iv-ah">지난 약속</th><th class="iv-ah">처리 예정월</th><th class="iv-ah">처리 방법</th><th class="iv-ah">미처리 원인</th>${REST.map(c=>`<th>${c}</th>`).join('')}</tr>${rows.map(r=>`<tr>${FIRST.map(c=>td(r,c)).join('')}<td class="l">${r.lock?'🔒 '+r.lock[0]:'<span class="pf-mut">–</span>'}</td><td>${r.mon||''}</td><td class="l">${r.how||''}</td><td class="l">${r.reason||'<span class="pf-mut">–</span>'}</td>${REST.map(c=>td(r,c)).join('')}</tr>`).join('')}</table></div>`;}
function inputTable(kind='재고'){ return fullTable(MY.filter(r=>r._g===kind),'input'); }
const S2=frame('담당 화면 (박도윤 · 동부 대구 사무소) — 내 답변 입력, 지난달 약속을 못 지킨 줄은 🔒 표시','',
 head()+`<span class="wk-due wk-due-late">12/09(화)까지 답변</span></div>
${steps(1,['12/02 전사 파일 올림','내 답변 4 / 6건','예정'])}</div>
<div class="pf-mycard wk-sum"><div><div class="pf-mut">내 재고·선매출</div><div class="pf-big">6건</div><div class="pf-mut">${N(3870931)}원</div></div><div><div class="pf-mut">예정월 지남</div><div class="pf-big" style="color:var(--danger)">2건</div><div class="pf-mut">원인 입력 필수</div></div><div><div class="pf-mut">답변 안 한 줄</div><div class="pf-big">2건</div><div class="pf-mut">빨간 칸</div></div></div>
${NT([["재고","5","미입력 2"],["선매출","1"]],0)}<div class="iv-panel"><div class="iv-top" style="margin-top:0"><span class="iv-paste">📋 엑셀에서 [처리 예정월 · 처리 방법] 2칸을 여러 줄 복사 → 첫 칸에 붙여넣기 하면 한 번에 채워져요</span><button class="pf-btn iv-wide">⤢ 넓게 보기</button></div>
${inputTable()}</div>
<div class="cf-bar"><button class="pf-btn">저장</button><button class="pf-btn pri" disabled>입력 완료</button><span class="pf-mut">빨간 칸 2곳을 채우면 [입력 완료]를 누를 수 있어요</span></div>`);
const S3=frame('담당 화면 (박도윤) — [⤢ 넓게 보기]를 누른 뒤: 왼쪽 메뉴가 접히고 표가 화면 끝까지, 제목 줄·품목 칸은 고정','',
 `<div class="iv-top"><b style="font-size:15px">재고·선매출 · 2026년 11월 · 내 답변</b><span class="pf-mut">4 / 6건</span><button class="pf-btn iv-wide">⤡ 원래 크기</button></div>${NT([["재고","5","미입력 2"],["선매출","1"]],0)}<div class="iv-panel">${inputTable()}</div>`,true);
const S4=frame('팀장 화면 (주재홍 · 동부) — [예정월 지남] 탭: 약속한 달에 처리 못 한 품목을 담당별로','',
 head(true)+`<span class="wk-due wk-due-late">팀장 [최종 확정] 차례</span></div></div>
<div style="display:flex;justify-content:flex-end;margin-top:10px" class="cf-bar"><button class="pf-btn">⤢ 넓게 보기</button></div>${NT([["재고 보고서","8곳"],["선매출 보고서","5곳"],["품목 목록","269"],["예정월 지남","3"]],3)}<div class="iv-panel">
<div class="cf-panel"><div class="cf-ph"><b>담당별 "약속 못 지킨" 기록</b><span class="cf-pn">최근 3개월</span></div>
<table class="cf-link iv-mgr" style="width:100%;margin-top:8px"><tr class="cf-lh"><th class="l">담당</th><th>11월</th><th>10월</th><th>9월</th><th>2번 이상 밀린 품목</th><th>지금 남은 금액(원)</th></tr>
<tr><td class="l"><b>박도윤</b> <small class="pf-mut">대구</small></td><td><span class="cf-tag">2건</span></td><td>1건</td><td>0건</td><td><span class="iv-lock n2">1건</span></td><td>${N(1516000)}</td></tr>
<tr><td class="l"><b>곽민수</b> <small class="pf-mut">포항</small></td><td><span class="cf-tag">1건</span></td><td>0건</td><td>1건</td><td>–</td><td>${N(640000)}</td></tr>
<tr><td class="l"><b>이지훈</b> <small class="pf-mut">창원</small></td><td>0건</td><td>2건</td><td>0건</td><td>–</td><td>0</td></tr></table></div>
${fullTable([Object.assign(rec("5584410","재고","마루베스틸(주)","마루베스틸 2공장","2609월","작동유","ISO VG46 200L",4,1280000,"박도윤","윤활유"),{lock:["10월 예정 → 11월 예정",2],reason:"설비 교체 일정 변경, 고객사 확인 중",how:"납품 대기",mon:"27년01월"}),Object.assign(rec("5590871","재고","가산정밀(주)","가산정밀(주)","2610월","베어링","6205ZZ",40,236000,"김하늘","베어링"),{lock:["11월 예정분",1],reason:"고객사 라인 정지(11/20~)로 입고 보류",how:"납품 대기",mon:"27년01월"}),Object.assign(rec("5596220","재고","마루베스틸(주)","마루베스틸(주)","2610월","인서트 팁","TNMG160404",80,640000,"곽민수","절삭공구"),{lock:["11월 예정분",1],reason:"수입 지연(선적 12/3)",how:"입고 예정",mon:"26년12월"})],"view")}</div>`);

const S0=frame('파일 올리는 사람 화면 (권한 받은 팀장 · 예: 김서준 · 서부) — [📤 전사 파일 올리기]를 누르고 파일을 고른 뒤 확인 단계','',
 head(true)+`<span class="wk-due wk-due-late">11월 자료 올리기 전</span></div>
${steps(0,['전사 파일 기다리는 중','예정','예정'])}</div>
<div class="cf-panel"><div class="cf-ph"><b>📤 전사 파일 올리기</b><span class="cf-pn">실적자료_회계</span></div>
<div class="cf-pd" style="margin:6px 0 10px">전사 파일 <b>실적자료_회계_202611.xlsx</b>를 받은 그대로 올리세요. 앱이 4팀 재고·선매출만 골라 목록을 만들고 답변할 사람에게 메일을 보내요. 원본 파일은 저장하지 않아요.</div>
<div style="border:2px dashed #c9c3dc;border-radius:10px;padding:14px;background:#faf8fd;display:flex;align-items:center;gap:12px"><span style="font-size:26px">📄</span><div><b>실적자료_회계_202611.xlsx</b> <span class="pf-mut">· 6.1MB · 실적 시트 9,081줄 읽음</span><div class="pf-mut" style="font-size:12px">매출월 2611월 확인 ✓ · 실적부서·시트구분·구분 칸 확인 ✓</div></div><button class="pf-btn" style="margin-left:auto">다른 파일</button></div>
<table class="cf-link iv-mgr" style="width:100%;margin-top:12px"><tr class="cf-lh"><th class="l">팀</th><th>재고</th><th>재고 금액(원)</th><th>선매출</th><th>선매출 금액(원)</th><th>답변할 사람</th><th class="l">확인할 점</th></tr>
<tr><td class="l"><b>동부</b></td><td>248건</td><td>${N(176325200)}</td><td>21건</td><td>${N(60222700)}</td><td>8명</td><td class="l"><span class="pf-mut">–</span></td></tr>
<tr><td class="l"><b>서부</b></td><td>131건</td><td>${N(98412300)}</td><td>12건</td><td>${N(21004500)}</td><td>7명</td><td class="l"><span class="cf-tag">앱 미가입 1명</span> <small class="pf-mut">→ 서부 팀장에게 대신 감</small></td></tr>
<tr><td class="l"><b>중부</b></td><td>64건</td><td>${N(41230800)}</td><td>9건</td><td>${N(12880000)}</td><td>4명</td><td class="l"><span class="pf-mut">–</span></td></tr>
<tr><td class="l"><b>영업지원</b></td><td>22건</td><td>${N(9871200)}</td><td>8건</td><td>${N(3410000)}</td><td>3명</td><td class="l"><span class="pf-mut">–</span></td></tr></table>
<div class="cf-bar" style="margin-top:12px"><button class="pf-btn pri">목록 만들고 메일 보내기</button><button class="pf-btn">취소</button><span class="pf-mut">지난달(10월) 답변은 아이템키로 자동으로 이어 붙여요</span></div></div>`);
const S6=frame('관리자 화면 (주재홍) — 관리 › 사용자 현황: [전사 파일 올리기] 권한 = 시트 사용자팀마스터 새 칸 값을 그대로 보여 줌(시트 먼저)','',
 `<div class="settings-row-title" style="font-size:16px;margin:12px 0 8px">사용자 현황</div>__USERS__`);
const S5=frame('팀장 화면 (주재홍 · 동부) — 실적 설정 › 재고·선매출 답변 받는 사람 (팀마다 팀장이 정함)','',
 `<div class="wk-card"><div class="settings-row-title" style="font-size:16px">실적 설정 · 재고·선매출</div>
<div class="cf-pd" style="margin:6px 0 8px">전사 파일의 <b>I열 "구매사담당"</b>을 보고 누구에게 답변을 받을지 정해요. 다음 달 자료부터 적용돼요.</div>
<div class="iv-set"><div style="font-weight:700;margin:10px 0 4px">동부 <small class="pf-mut" style="font-weight:400">· 내 팀</small></div>
<label class="on"><input type="radio" checked> <span><b>사무소 소장 방식</b><small>구매사담당이 일반 직원이면 그 사무소의 담당(소장)에게 요구 · 담당이면 본인에게</small></span></label>
<label><input type="radio"> <span><b>고객사 담당 방식</b><small>구매사담당(I열)에게 바로 요구</small></span></label>
<div style="font-weight:700;margin:14px 0 4px;color:var(--text-muted)">다른 팀 (그 팀 팀장이 정함 · 관리자는 모두 볼 수 있음)</div>
<table class="cf-link" style="width:100%"><tr class="cf-lh"><th style="text-align:left">팀</th><th style="text-align:left">방식</th><th style="text-align:left">답변 기한</th></tr><tr><td>서부</td><td>고객사 담당 방식</td><td>올린 날 + 5일</td></tr><tr><td>중부</td><td>고객사 담당 방식</td><td>올린 날 + 5일</td></tr><tr><td>영업지원</td><td>고객사 담당 방식</td><td>올린 날 + 5일</td></tr></table></div>
<div class="cf-bar"><button class="pf-btn pri">저장</button></div></div>`);
(async()=>{const b=await chromium.launch(); const out=process.argv[2];
 for (const [i,F] of [S0,S1,S2,S3,S4,S5,S6].entries()) {
  const W=F.wide?3100:1280;
  const p=await b.newPage({viewport:{width:W,height:900},deviceScaleFactor:1.5});
  await p.route('**/*',r=>{ const x=r.request().url(); if(x.startsWith('file:')||/fonts\.g/.test(x)) return r.continue(); return r.fulfill({status:200,contentType:'application/json',body:'{"ok":false}'}); });
  await p.addInitScript(()=>{ localStorage.setItem('mro_session',JSON.stringify({sessionToken:'x',email:'admin@nkmro.com',name:'주재홍',role:'팀장',team:'동부',expiresAt:Date.now()+3600e3})); });
  await p.goto('file:///home/claude/work/s42/feed.html',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1500);
  await p.evaluate(([F,css])=>{ ['generic-loading-overlay','auth-loading-overlay'].forEach(i=>{const e=document.getElementById(i); if(e) e.style.display='none';});
   const st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);
   const m=document.querySelector('.main'); [...m.children].forEach(c=>c.style.display='none'); m.classList.add('main-wide');
   document.getElementById('nav-group-sales').style.display=''; ['nav-weekly','nav-confirmed','nav-sales-settings'].forEach(i=>document.getElementById(i).style.display='flex');
   const conf=document.getElementById('nav-confirmed'); const nv=conf.cloneNode(true); nv.id='nav-inv'; nv.querySelector('.ic').nextSibling ? null : null;
   [...nv.childNodes].forEach(n=>{ if(n.nodeType===3) n.remove(); }); [...nv.children].slice(1).forEach(c=>c.remove()); nv.append(' 재고·선매출'); conf.after(nv);
   const isSet=F.label.includes('실적 설정'), isUsr=F.label.includes('사용자 현황');
   document.querySelectorAll('.nav-item').forEach(n=>n.classList.toggle('active',n.id===(isUsr?'nav-users':isSet?'nav-sales-settings':'nav-inv')));
   const v=document.createElement('div'); v.className='pf-wrap'; let inner=F.inner; if(inner.includes('__USERS__')){ const nu=document.getElementById('nav-users'); if(nu){nu.style.display='flex'; let g=nu.closest('.nav-group'); if(g) g.style.display='';} const us=[{row:2,email:'jh.joo@example.com',name:'주재홍',role:'팀장',team:'동부',status:'활성',lastAccessMs:Date.now()-3600e3,inv:true},{row:5,email:'sj.kim@example.com',name:'김서준',role:'팀장',team:'서부',status:'활성',lastAccessMs:Date.now()-86400e3,inv:true},{row:7,email:'mj.jung@example.com',name:'정민재',role:'팀장',team:'중부',extraTeams:'영업지원',status:'활성',lastAccessMs:Date.now()-7200e3,inv:false},{row:9,email:'dy.park@example.com',name:'박도윤',role:'담당',team:'동부',status:'활성',lastAccessMs:Date.now()-1800e3,inv:false}]; inner=inner.replace('__USERS__','<div class="notif-panel">'+us.map(u=>renderUserRow(u).replace('<button class="user-save-btn"','<label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;border:1px solid '+(u.inv?'var(--accent)':'var(--border)')+';border-radius:7px;padding:5px 9px;background:'+(u.inv?'#faf7ff':'#fff')+'"><input type="checkbox" '+(u.inv?'checked':'')+'> 전사 파일 올리기</label><button class="user-save-btn"')).join('')+'</div>'); } v.innerHTML=inner; m.appendChild(v);
   const bn=document.createElement('div'); bn.textContent='👁 '+F.label; bn.style.cssText='background:#2b2340;color:#fff;font-weight:700;padding:8px 14px;border-radius:8px;margin:10px 0 0;font-size:14px'; v.prepend(bn);
   if(F.wide){ const sb=document.querySelector('.sidebar'); if(sb) sb.style.display='none'; m.style.maxWidth='none'; m.style.marginLeft='0'; m.style.width='auto'; document.body.style.paddingLeft='0'; v.style.maxWidth='none'; v.querySelectorAll('.pf-tablewrap').forEach(w=>{w.style.width='100%';}); v.querySelectorAll('table.iv-t').forEach(t=>t.style.width='100%'); let e=m; while(e&&e!==document.body){ e.style.maxWidth='none'; e=e.parentElement; } }
  },[F,css]);
  await p.waitForTimeout(400);
  const H=await p.evaluate(()=>Math.ceil(document.querySelector('.main .pf-wrap').getBoundingClientRect().bottom+window.scrollY+24));
  await p.setViewportSize({width:W,height:Math.max(700,H)}); await p.waitForTimeout(250);
  await p.screenshot({path:out+'/inv'+(i)+'.png'}); await p.close(); }
 await b.close();})().catch(e=>{console.error(e);process.exit(1)});
