// 일반 직원 읽기 화면 시안(2026-12-09): stage4 시안 도구를 그대로 돌린 뒤 김하늘(동부 일반 · 대구) 화면을 찍음 — 내가 구매사담당인 줄만 읽기
// 실행: cd cloud-run/mro-functions && NODE_PATH=$(npm root -g):$(pwd)/node_modules node ../../tools/mockups/stock_presales_viewonly.js <저장소> <출력폴더> <가짜 회계 파일.xlsx>
const path = require('path'), fs = require('fs');
const src = fs.readFileSync(path.join(__dirname, 'stock_presales_stage4.js'), 'utf8');
const tail = `
  const H = { email: 'hn.kim@example.com', name: '김하늘', role: '일반', team: '동부' };
  const vv = await callIdx('getWeeklySalesTest', H.email, { sessionToken: 'x', view: 'stock', team: '동부', ym: '2026-11' });
  console.log('VIEWONLY ' + JSON.stringify([vv.ok, vv.error, vv.viewOnly, vv.leadView, vv.data && vv.data.items.length, vv.data && vv.data.reports]));
  p = await open(b, H); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-input');
  await band(p, '김하늘(동부 일반 · 대구) 11월 — 내가 구매사담당인 품목을 읽기로(답변은 대구 소장)');
  await shot(p, 'v1_general_view.png', '#stock-view'); await p.close();
  p = await open(b, H, 390); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-input');
  await p.evaluate(function () { document.querySelectorAll('.header-stack').forEach(function (h) { h.style.position = 'static'; }); });
  await p.screenshot({ path: path.join(OUT, 'v2_general_mobile.png'), fullPage: true }); console.log('shot v2'); await p.close();
  await b.close();`;
const code = src.replace(/\n  await b\.close\(\);\n\}\)\(\)/, tail + '\n})()');
if (code === src) throw new Error('stage4 끝을 못 찾음');
const M = require('module'), m = new M(path.join(__dirname, 'stock_presales_stage4.js'), module); m.filename = path.join(__dirname, 'stock_presales_stage4.js'); m.paths = M._nodeModulePaths(__dirname); m._compile(code, m.filename);
