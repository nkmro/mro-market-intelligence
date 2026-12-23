// 2026-12-23 4-다(설계서 v1.15 §4-6): 이슈 댓글 메일 — 리포트 카드 「이번 주 값」·「출처 보기」, 안 보이는 게시물 제외, 담당 묶음 품목 줄 (가짜 값만)
const m = require('../lib/issueMail');
const fe = require('../lib/feedEngine');
let pass = 0, fail = 0; const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); };
const NOW = Date.UTC(2026, 11, 28, 8, 0); // 12/28 17:00 KST
const SER = ms => ms / 86400000 + 25569;
const PRICE = [ // 시황-시세 A~K
  ['2026-12-18', '알루미늄', 'SunSirs', '482', 'Aluminum', 19933.33, 'CNY', '위안/톤'],
  ['2026-12-21', '알루미늄', 'SunSirs', '482', 'Aluminum', 19826.67, 'CNY', '위안/톤'],
  ['2026-12-25', '알루미늄', 'SunSirs', '482', 'Aluminum', 19716.67, 'CNY', '위안/톤'],
  ['2026-12-25', 'LLDPE', 'SunSirs', '435', 'LLDPE', 9466.67, 'CNY', '위안/톤']];
const users = [{ name: '주재홍', email: 'lead@x', role: '팀장', team: '동부', status: '활성' }, { name: '박도윤', email: 'park@x', role: '담당', team: '동부', status: '활성' }];
const posts = [
  { id: 'R1', materialName: '알루미늄', title: '알루미늄, 약세', summary: '하락 흐름.', link: 'https://www.sunsirs.com/commodity-price/petail-Aluminum-482.html', kind: '리포트', createdAtRaw: SER(NOW - 3600e3) },
  { id: 'N1', materialName: '구리', title: '구리값 급등', summary: '4% 올랐다.', link: 'https://example.com/n1', kind: '', createdAtRaw: SER(NOW - 3600e3) }];
const items = [{ itemId: '9', customer: '가나', itemName: '알루미늄판', manager: '박도윤', team: '동부', materials: '알루미늄', status: '활성', registeredAtRaw: SER(Date.UTC(2026, 0, 1)) },
  { itemId: '12', customer: '다라', itemName: '알루미늄봉', manager: '박도윤', team: '동부', materials: '알루미늄', status: '활성', registeredAtRaw: SER(Date.UTC(2026, 0, 1)) }];
const comments = [{ commentId: 'C1', postId: 'R1', itemId: '9', authorName: '박도윤', authorRole: '담당', content: '이번 달 인상 예고' },
  { commentId: 'C2', postId: 'N1', itemId: '', authorName: '박도윤', authorRole: '담당', content: '재고 확인' },
  { commentId: 'C3', postId: 'R9', itemId: '9', authorName: '박도윤', authorRole: '담당', content: '준비 리포트 댓글' }];
const pin = (cid, pid, item, mm) => ({ commentId: cid, postId: pid, itemId: item, pinnedByEmail: 'lead@x', pinnedByName: '주재홍', pinnedAtMs: NOW - 3600e3 + mm * 60e3 });
const pins = [pin('C1', 'R1', '9', 1), pin('C2', 'N1', null, 2), pin('C3', 'R9', '9', 3)];

const w = m.reportWeekValue(posts[0].link, require('../lib/reportPost').priceIndex(PRICE));
t('W1 출처 링크 항목번호(482)로 시세 찾기 — 최신 12/25 19,716.67, 1주 −1.1%(12/18 대비)', w && w.value === 19716.67 && w.date === '2026-12-25' && w.w1 === -1.1, w);
t('W2 링크에 번호 없음·시세 없음 → null', m.reportWeekValue('https://example.com/a', {}) === null && m.reportWeekValue(posts[0].link, null) === null);
t('W3 1주 자료 없으면 "1주 등락 자료 아직 없음"', /1주 등락 자료 아직 없음/.test(m.weekValueText({ item: 'LLDPE', value: 9466.67, unit: '위안/톤', date: '2026-12-25', w1: null })));

const plan = m.planIssueMail({ nowMs: NOW, pins, allUsers: users, allPosts: posts, allItems: items, allComments: comments, priceRows: PRICE });
const ents = plan.recipients[0].entries;
t('X1 안 보이는 게시물(준비 리포트 R9 — rowsToPosts가 뺌)의 고정 댓글은 메일에서 빠짐(POST_NOT_VISIBLE)', ents.every(e => e.postId !== 'R9') && plan.excluded.some(x => x.commentId === 'C3' && x.reason === 'POST_NOT_VISIBLE'), plan.excluded);
const er = ents.find(e => e.postId === 'R1'), en = ents.find(e => e.postId === 'N1');
t('X2 리포트 entry: isReport·이번 주 값 / 뉴스 entry: isReport false·값 없음', er.isReport === true && er.weekValue && er.weekValue.value === 19716.67 && en.isReport === false && en.weekValue === null);
const html = m.buildHtml({ name: '박도윤', sendHour: 17, entries: ents }, { nowMs: NOW, botIconSrc: 'x' });
t('H1 리포트 카드: 「📈 이번 주 값 · Aluminum 19,716.67 위안/톤 (2026-12-25 기준, 1주 …)」', /📈 이번 주 값 · Aluminum 19,716\.67 위안\/톤 \(2026-12-25 기준, 1주 [-+]/.test(html));
t('H2 리포트는 「🔗 출처 보기 (SunSirs)」, 뉴스는 「🔗 기사 원문 보기」 그대로 — 각 1번', (html.match(/출처 보기 \(SunSirs\)/g) || []).length === 1 && (html.match(/기사 원문 보기/g) || []).length === 1);
const txt = m.buildText({ name: '박도윤', entries: ents });
t('T1 글자판: 리포트는 "이번 주 값:"·"출처 보기(SunSirs):", 뉴스는 "기사 원문:"', /이번 주 값: Aluminum 19,716\.67/.test(txt) && /출처 보기\(SunSirs\): https:\/\/www\.sunsirs\.com/.test(txt) && /기사 원문: https:\/\/example\.com\/n1/.test(txt), txt);
t('G1 지금(rawMap 연결 전) 품목 줄은 품목명만 — "외 n건" 없음', !/외 \d+건/.test(html));
const rawMap = fe.rawMaterialLinkMap([['RM003', '알루미늄', '', '활성', '', '보크사이트', '금속', 'AI제안', '알루미늄']]);
const plan2 = m.planIssueMail({ nowMs: NOW, pins, allUsers: users, allPosts: posts, allItems: items, allComments: comments, priceRows: PRICE, rawMap });
const h2 = m.buildHtml({ name: '박도윤', sendHour: 17, entries: plan2.recipients[0].entries }, { nowMs: NOW, botIconSrc: 'x' });
t('G2 rawMap을 주면(5단계) 리포트 품목 줄 = "알루미늄판 외 1건(박도윤 담당)"', /알루미늄판 외 1건\(박도윤 담당\)/.test(h2));
t('N1 뉴스 고정 댓글은 예전과 같은 칸(링크·요약)', en.link === 'https://example.com/n1' && en.postSummary === '4% 올랐다.' && en.groupText === '');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
