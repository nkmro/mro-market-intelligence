// [DELIVERY] cloud-run/mro-functions/lib/reportView.js 신규 — GitHub 커밋본이 곧 gcloud 배포 소스(단일본).
// 2026-12-28 시황 리포트 5-가-2b (설계서 v1.16 §5-1): 「시황 리포트」 화면 응답의 계산 부분(시트·네트워크 없음). 읽기·관리자 확인은 index.js getReportsTest.
//
// 한 주(월~금)의 리포트 게시물 전부 + 요일 탭 + 기초 원료 1주 띠. 게시물 모양은 피드와 같은 shapeEntryAsPost(품목·담당 묶음·댓글)에
// 리포트 칸(시세·원가 사슬·근거)을 더한다. 시세는 그 게시물의 시세 기준일(G열)까지의 값으로 계산 — 지난주 카드에 오늘 값이 섞이지 않게.

const feedEngine = require('./feedEngine');
const feedResponses = require('./feedResponses');
const reportPost = require('./reportPost');
const { rowsToPostsAll } = require('./sheetsClient');

const STRIP_MAX = 6;       // 기초 원료 1주 띠 칸 수
const CHAIN_MAX = 2;       // 원가 사슬 칩(기초 원료 1·2순위)
const SPARK_DAYS = 90, SPARK_MAX = 30; // 작은 추이 차트: 최근 90일, 점 30개까지
const VAT_KR = 1.1;        // 국내 부가세 10%(원화·부가세 포함 줄만)
const SPARK_DAYS_MONTHLY = 370; // 월 1회 자료는 최근 1년(13점)
const VAT = 1.13;          // 중국 부가세 13%(설계서 3장: 원래 값 ÷ 1.13 ÷ 그날 환율)

function text_(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function splitNames_(v) { return text_(v).split(',').map(function (s) { return s.trim(); }).filter(Boolean); }
function isDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s); }
// 시세 기준일(G열): 글자 'yyyy-mm-dd' 또는 시트 날짜 숫자. 못 읽으면 ''.
function pubDate_(v) { const s = text_(v); return isDate_(s) ? s : (typeof v === 'number' ? reportPost.serialToKstDate(v) : ''); }

// 「시황-시세」 줄의 통화·부가세·환율(priceIndex에는 없는 칸) → { '날짜|원자재명|항목번호': { cur, vat, fx } }
function moneyIndex_(priceRows) {
  const m = {};
  (priceRows || []).forEach(function (r) { m[text_(r[0]) + '|' + text_(r[1]) + '|' + text_(r[3])] = { cur: text_(r[6]), vat: text_(r[8]).toUpperCase() === 'Y', fx: Number(r[9]) }; });
  return m;
}
// 부가세 제외 달러. 위안이 아니거나 환율이 없으면 null(화면은 원래 값만).
function usdOf_(s, money) {
  const k = money[s.date + '|' + s.name + '|' + s.id];
  if (!k || k.cur !== 'CNY' || !isFinite(k.fx) || k.fx <= 0) return null;
  return Math.round(s.value / (k.vat ? VAT : 1) / k.fx * 100) / 100;
}
// 원화 시세의 부가세 제외 값(0.1원까지). 원화가 아니면 null
function netKrw_(s, money) {
  const k = money[s.date + '|' + s.name + '|' + s.id];
  return k && k.cur === 'KRW' ? Math.round(s.value / (k.vat ? VAT_KR : 1) * 10) / 10 : null;
}
function cutIndex_(pidx, asOf) {
  if (!asOf) return pidx;
  const out = {};
  Object.keys(pidx).forEach(function (n) { const a = pidx[n].filter(function (p) { return p.date <= asOf; }); if (a.length) out[n] = a; });
  return out;
}
function spark_(rows, id, latest) {
  const from = reportPost.addDays(latest, -(reportPost.isMonthly(rows.find(function (p) { return p.id === id; })) ? SPARK_DAYS_MONTHLY : SPARK_DAYS));
  const s = rows.filter(function (p) { return p.id === id && p.date >= from; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  if (s.length <= SPARK_MAX) return s.map(function (p) { return [p.date, p.value]; });
  const out = [];
  for (let i = 0; i < SPARK_MAX; i++) { const p = s[Math.round(i * (s.length - 1) / (SPARK_MAX - 1))]; out.push([p.date, p.value]); }
  return out;
}
// 시세 이름들 → 카드 시세 띠 값(1주~1년 등락은 원래 값끼리, 자료 없는 기간은 null)
function prices_(cut, money, names, withSpark) {
  return reportPost.priceStats(cut, names).map(function (s) {
    const rows = cut[s.name].filter(function (p) { return p.id === s.id; });
    const latest = { date: s.date, value: s.value };
    const src = rows.find(function (p) { return p.date === s.date; });
    const o = { name: s.name, item: s.item, itemNo: s.id, source: (src && src.source) || '', date: s.date, value: s.value, unit: s.unit, usd: usdOf_(s, money),
      w1: s.w1, m1: s.m1, m3: s.m3, m6: reportPost.pctChange(rows, latest, 180), y1: reportPost.pctChange(rows, latest, 365) };
    if (s.monthly) { o.monthly = true; o.net = netKrw_(s, money); }
    if (withSpark) { const k = money[s.date + '|' + s.name + '|' + s.id]; o.fx = k && isFinite(k.fx) && k.fx > 0 ? k.fx : null; o.spark = spark_(cut[s.name], s.id, s.date); }
    return o;
  });
}
function chip_(cut, money, name) { return cut[name] ? prices_(cut, money, [name], false)[0] || null : null; }

// 글을 쓸 때 쓴 시세(F열 링크의 항목번호)를 카드 큰 값으로. 게시한 뒤 원자재마스터 I열이 바뀌어도 글과 카드가 어긋나지 않게
// 지금 이름에 있으면 맨 앞으로, 없으면 그때 시세만. 번호를 못 찾으면 지금 이름 그대로
function writtenFirst_(names, cut, link) {
  const id = reportPost.linkItemId(link); if (!id) return names;
  const has = function (n) { return !!cut[n] && cut[n].some(function (p) { return p.id === id; }); };
  const cur = names.find(has); if (cur) return [cur].concat(names.filter(function (n) { return n !== cur; }));
  const old = Object.keys(cut).find(has); return old ? [old] : names;
}

// 활성 품목 수(주원자재 = F열 첫 이름 기준)
function itemCounts_(items) {
  const c = {};
  items.forEach(function (it) { if (it.status !== '활성') return; const m = feedEngine.mainMaterial(it.materials); if (m) c[m] = (c[m] || 0) + 1; });
  return c;
}

// 기초 원료 1주 띠: 활성 품목이 가장 많이 쓰는 1순위 기초 원료 6개(「시황-출처」 사용=Y이고 시세가 있는 것만).
// 품목 수가 같으면 그 기초 원료를 쓰는 원자재가 많은 것, 그다음 이름 순.
function baseStrip(rawRows, items, sourceRows, cut, money) {
  const cnt = itemCounts_(items), use = {}, on = {}, seen = {};
  (sourceRows || []).forEach(function (r) { if (text_(r[0]) && text_(r[12]).toUpperCase() === 'Y') on[text_(r[0])] = true; });
  (rawRows || []).forEach(function (r) {
    const n = text_(r[1]), b = splitNames_(r[5])[0];
    if (!n || seen[n]) return; seen[n] = true;
    if (!b || !cnt[n]) return;
    const u = use[b] || (use[b] = { name: b, items: 0, mats: 0 });
    u.items += cnt[n]; u.mats++;
  });
  return Object.keys(use).map(function (k) { return use[k]; }).filter(function (u) { return on[u.name] && cut[u.name]; })
    .sort(function (a, b) { return b.items - a.items || b.mats - a.mats || (a.name < b.name ? -1 : 1); })
    .filter(function (u) { return !chip_(cut, money, u.name).monthly; }) // 「기초 원료 1주」 띠라 월 1회 자료는 뺌
    .slice(0, STRIP_MAX).map(function (u) { const p = chip_(cut, money, u.name); return { name: u.name, items: u.items, item: p.item, source: p.source, date: p.date, value: p.value, unit: p.unit, w1: p.w1 }; });
}

// 원가 사슬(설계서 v1.16 5-1). 주원자재 카드: 「X의 기초 원료 [1순위][2순위]」. 기초 원료 카드(주원자재 시세 없음): 연결된 주원자재들의 2순위.
// 시세가 있는 원료만. 하나도 없으면 raws = [](화면은 띠를 안 그림).
function chainOf_(name, d, rawRows, cnt, cut, money) {
  const isMain = !!(d && !d.skip && d.postName === name);
  const raws = [];
  const add = function (n, rank) { if (!n || n === name || raws.length >= CHAIN_MAX || raws.some(function (x) { return x.name === n; })) return; const p = chip_(cut, money, n); if (p) raws.push({ rank: rank, name: n, price: p }); };
  if (isMain) {
    const rr = rawRows.find(function (r) { return text_(r[1]) === name; });
    splitNames_(rr[5]).slice(0, CHAIN_MAX).forEach(function (n, i) { add(n, i + 1); });
  } else {
    rawRows.filter(function (r) { const n = text_(r[1]); if (!cnt[n]) return false; const x = reportPost.decideTarget(r, cut); return !x.skip && x.kind === 'base' && x.postName === name; })
      .sort(function (a, b) { return cnt[text_(b[1])] - cnt[text_(a[1])]; }).forEach(function (r) { add(splitNames_(r[5])[1], 2); });
  }
  return { kind: isMain ? 'main' : 'base', name: name, raws: raws };
}

// K열 → 근거 칩. '숫자만…'이면 numbersOnly. 깨진 값은 빈 목록.
function refsOf(k) {
  const s = text_(k);
  if (s.indexOf(reportPost.NUMBERS_ONLY) === 0) return { numbersOnly: true, refs: [] };
  let a = [];
  try { a = JSON.parse(s || '[]'); } catch (e) { a = []; }
  return { numbersOnly: false, refs: (Array.isArray(a) ? a : []).filter(function (x) { return x && /^https?:\/\//i.test(text_(x.u)); }).map(function (x) { return { t: text_(x.t) || text_(x.u), u: text_(x.u) }; }) };
}

// p = { viewer, postRows(A2:K), items, comments, users, leadScope, rawRows, priceRows, sourceRows, week('yyyy-mm-dd' 아무 날, 없으면 이번 주), nowMs }
function buildReportsResponse(p) {
  const today = reportPost.kstParts(p.nowMs).date, thisWeek = reportPost.weekStart(today);
  const wk = isDate_(text_(p.week)) && !isNaN(Date.parse(p.week)) ? reportPost.weekStart(text_(p.week)) : thisWeek;
  const rawRows = p.rawRows || [], pidx = reportPost.priceIndex(p.priceRows), money = moneyIndex_(p.priceRows);
  const rawMap = feedEngine.rawMaterialLinkMap(rawRows), cnt = itemCounts_(p.items);
  const teamByEmail = feedEngine.buildTeamByEmail(p.users), byPost = feedEngine.groupCommentsByPost(p.comments);
  const weeks = {}, list = [];
  weeks[thisWeek] = true;
  rowsToPostsAll(p.postRows || []).forEach(function (post, i) {
    if (post.kind !== reportPost.REPORT_KIND || !text_(post.id)) return;
    const day = reportPost.serialToKstDate(post.createdAtRaw); if (!day) return;
    const w = reportPost.weekStart(day); weeks[w] = true;
    if (w === wk) list.push({ post: post, day: day, wd: new Date(day + 'T00:00:00Z').getUTCDay(), k: p.postRows[i][10], i: i });
  });
  const posts = list.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : a.i - b.i; }).map(function (x) {
    const post = x.post, name = text_(post.materialName), asOf = pubDate_(post.pubDate) || x.day, cut = cutIndex_(pidx, asOf);
    const rr = rawRows.find(function (r) { return text_(r[1]) === name; }), d = rr ? reportPost.decideTarget(rr, cut) : null;
    const chain = chainOf_(name, d, rawRows, cnt, cut, money);
    // 10일 규칙: 게시한 날 기준으로 오래된 시세는 카드에서도 뺌(제목·요약과 같은 시세가 큰 값). 모두 오래됐으면 그대로
    const fr = chain.kind === 'main' ? reportPost.freshNames(d.priceNames, cut, x.day) : [name], names = writtenFirst_(fr.length ? fr : d.priceNames, cut, post.link);
    // 볼 수 있는 품목이 없어도 카드는 보여 준다(관리자 확인 화면) — 품목 상자만 비움
    const e = feedEngine.buildFeedEntry(p.viewer, post, p.items, byPost, p.leadScope, teamByEmail, rawMap) || { post: post, items: [], confirmedCount: 0, totalCount: 0, needsAttention: false };
    const groups = {}; e.items.forEach(function (s) { groups[s.repItemId] = !!s.confirmed; });
    const g = Object.keys(groups), rf = refsOf(x.k);
    return Object.assign(feedResponses.shapeEntryAsPost(e), { pubDate: asOf, kind: post.kind, ready: !!post.ready, date: x.day, weekday: x.wd, series: reportPost.WEEKDAY_SERIES[x.wd] || (rr ? text_(rr[6]) : ''),
      groupCount: g.length, confirmedGroups: g.filter(function (id) { return groups[id]; }).length,
      numbersOnly: rf.numbersOnly, refs: rf.refs, prices: prices_(cut, money, names, true), chain: chain });
  });
  const days = [1, 2, 3, 4, 5].map(function (n) {
    const date = reportPost.addDays(wk, n - 1), mine = posts.filter(function (x) { return x.weekday === n; });
    return { weekday: n, date: date, series: reportPost.WEEKDAY_SERIES[n], isToday: date === today, future: date > today, posts: mine.length,
      groups: mine.reduce(function (a, x) { return a + x.groupCount; }, 0), confirmedGroups: mine.reduce(function (a, x) { return a + x.confirmedGroups; }, 0) };
  });
  const all = Object.keys(weeks).sort(), end = reportPost.addDays(wk, 6);
  return { ok: true, today: today, week: { start: wk, end: reportPost.addDays(wk, 4), isCurrent: wk === thisWeek,
    prev: all.filter(function (w) { return w < wk; }).pop() || null, next: all.find(function (w) { return w > wk; }) || null },
  days: days, strip: baseStrip(rawRows, p.items, p.sourceRows, cutIndex_(pidx, end < today ? end : today), money), posts: posts };
}

module.exports = { buildReportsResponse, baseStrip, refsOf, STRIP_MAX, CHAIN_MAX, SPARK_MAX };
