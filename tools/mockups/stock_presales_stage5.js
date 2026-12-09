// 5단계 시안: stage4 시안 도구를 그대로 돌린 뒤(같은 가짜 자료) 11월을 답·입력 완료·최종 확정 → 관리자 화면 [PDF·엑셀 출력] · PDF · 엑셀
// 실행: cd cloud-run/mro-functions && NODE_PATH=$(npm root -g):$(pwd)/node_modules node ../../tools/mockups/stock_presales_stage5.js <저장소> <출력폴더> <가짜 회계 파일.xlsx>
const path = require('path'), fs = require('fs');
const src = fs.readFileSync(path.join(__dirname, 'stock_presales_stage4.js'), 'utf8');
const tail = `
  await answerAll('2026-11', function (i, it) { return i % 7 === 0 ? { month: '2701', method: '반품', reason: '공급사 반품 협의 중(12/15 회신)' } : { month: '2612', method: it.kind === '재고' ? '보관 중' : '마감 예정', reason: it.kind === '재고' ? '대구 사무소 창고' : '공급사 계산서 12월 발행' }; });
  p = await open(b, A); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .notif-tabs');
  await p.evaluate(function () { spOutOpen_(true); }); await p.waitForTimeout(300);
  await band(p, '주재홍(관리자) 11월 최종 확정 뒤 — 관리 줄 [📄 PDF·엑셀 출력]을 누른 모습');
  await shot(p, 's5_1_out_panel.png', '#stock-view');
  const out = await p.evaluate(async function () {
    const r = sp_.res, info = { title: spYmLabel_(r.ym) + ' 재고·선매출 (' + r.team + ')', multi: false, skipped: [], stamp: '2026-12-16 10:05', ym: r.ym, finals: [r.team + ' ' + String(r.final.at).slice(5, 16).replace('-', '/')] };
    const html = spOutPrintHtml_(info, [r], 'x');
    const blob = spXlsx_(spOutSheets_(info, [r])), buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return { html: html, xlsx: btoa(bin) };
  });
  const fs = require('fs'); fs.writeFileSync(path.join(OUT, 's5_report.html'), out.html); fs.writeFileSync(path.join(OUT, 's5_재고선매출_202611_동부.xlsx'), Buffer.from(out.xlsx, 'base64'));
  const q = await b.newPage({ viewport: { width: 1123, height: 794 } }); await q.setContent(out.html); await q.pdf({ path: path.join(OUT, 's5_재고선매출_202611_동부.pdf'), format: 'A4', landscape: true, printBackground: true }); await q.close();
  console.log('shot s5 pdf/xlsx'); await p.close();
  await b.close();`;
const code = src.replace(/\n  await b\.close\(\);\n\}\)\(\)/, tail + '\n})()');
if (code === src) throw new Error('stage4 끝을 못 찾음');
const M = require('module'), m = new M(path.join(__dirname, 'stock_presales_stage4.js'), module); m.filename = path.join(__dirname, 'stock_presales_stage4.js'); m.paths = M._nodeModulePaths(__dirname); m._compile(code, m.filename);
