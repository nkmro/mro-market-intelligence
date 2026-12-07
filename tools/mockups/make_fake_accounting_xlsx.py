# 재고·선매출 화면 확인용 가짜 회계 파일 만들기 (2026-12-05) — 회사·품목·금액 모두 가짜(실제 회계 숫자 아님)
# 실행: python3 make_fake_accounting_xlsx.py <출력폴더>  → 실적자료_회계_202611.xlsx
# 모양: 실적 시트(1~7행 제목, 8행 머리글 29칸, 9행부터 자료) · 재고 시트·선매출 시트(B열부터, 3행 머리글: 실적부서·구매사·2610월 재고·2610월 정산·2611월 신규·2611월 재고 /
#   선매출은 '10월 선매출'·'10월 정산'처럼 두 자리, 팀 이름은 첫 줄에만, 총 계·팀 계·0원 칸막이 줄 있음 — 2026-09 실제 파일과 같은 꼴)
import sys, random, os
from openpyxl import Workbook

random.seed(7)
COLS = ['아이템키', '실적부서', '시트구분', '구분', '고객사', '매출월', '매입월', '구매사-통합', '구매사담당', '품목담당', 'PO_NO', 'mp자재코드', '구매사발주번호', '주문품명', '규격', '공급사', '매입단위', '매입수량', '매출단위', '매출수량', '매입단가', '매입금액', '매출단가', '매출금액', '소분류', '담당자', '이익금', '이익율', '재고소진 아이템키']
GOODS = [('베어링', '6205ZZ', '베어링'), ('O-링 세트', 'NBR 70 P-50', '패킹,씰'), ('작동유', 'ISO VG46 200L', '윤활유'), ('필터 카트리지', '10인치 5μm', '필터'), ('안전장갑', 'NBR 코팅 L', '안전보호구'),
         ('에어원터치피팅', 'PC8-02', '공압부품'), ('호스밴드-독일식', '12~22mm', '배관부품'), ('인서트 팁', 'CNMG120408', '절삭공구'), ('크립받침판', 'SS400 200×300', '철구조물'), ('V벨트', 'B-52', '동력전달')]
SUP = ['(주)대왕상사', '한빛산업', '동성베어링', '(주)유니테크', '세원안전', '우진유압']
TEAMS = {
    '동부지역': {'재고': [('가산정밀(주)', 4, ['박도윤', '김하늘']), ('나래스틸계열', 5, ['곽민수', '이지훈']), ('다온시스텍(주)', 2, ['박도윤']), ('라온특수강(주)', 3, ['이지훈']),
                       ('마루베스틸(주)', 6, ['박도윤', '곽민수']), ('바른라인(주)', 1, ['김하늘']), ('세진계열', 2, ['박도윤']), ('한결산업(주)', 1, ['곽민수'])],
             '선매출': [('동해산업(주)', 1, ['이지훈']), ('라온특수강(주)', 2, ['이지훈']), ('나래스틸계열', 1, ['곽민수']), ('에코머티리얼(주)', 2, ['박도윤']), ('마루베스틸(주)', 1, ['곽민수'])]},
    '서부지역': {'재고': [('서해산업(주)', 3, ['최유나']), ('군산기공(주)', 2, ['최유나'])], '선매출': [('새만금화학(주)', 1, ['한지성'])]},
    '중부지역': {'재고': [('청주정밀(주)', 2, ['오세린'])], '선매출': [('충주메탈(주)', 1, ['오세린'])]},
    '영업지원': {'재고': [('온라인몰 고객', 1, ['문다은'])], '선매출': [('본사 일괄구매', 1, ['문다은'])]},
}
key = 5560000
rows, sums = [], {}
def item(dept, kind, buyer, mgr):
    global key
    key += random.randint(37, 911)
    g = random.choice(GOODS); q = random.choice([4, 10, 20, 40, 60, 100, 120, 400])
    unit = random.choice([2289, 2638, 5900, 8240, 27690, 3840, 1600, 320000 // 40])
    buy = q * unit; sell = round(buy * 1.1)
    m = random.choice(['2609월', '2610월', '2611월'])
    st = kind == '재고'
    r = {'아이템키': str(key), '실적부서': dept, '시트구분': '재고' if st else '당월매출', '구분': '매출없는매입' if st else '매입없는매출', '고객사': buyer.replace('(주)', '') + (' 1공장' if random.random() < .4 else '(주)'),
         '매출월': '' if st else m, '매입월': m if st else '', '구매사-통합': buyer, '구매사담당': mgr, '품목담당': '신은지', 'PO_NO': '17%05d-1' % (key % 100000), 'mp자재코드': 'A1000%06d' % (key % 1000000),
         '구매사발주번호': buyer.replace('(주)', '')[:4] + '-%04d' % (key % 10000), '주문품명': g[0], '규격': g[1], '공급사': SUP[key % len(SUP)], '매입단위': 'EA', '매입수량': q, '매출단위': 'EA', '매출수량': q,
         '매입단가': unit, '매입금액': buy, '매출단가': round(sell / q), '매출금액': sell, '소분류': g[2], '담당자': '신은지', '이익금': sell - buy, '이익율': round((sell - buy) / sell, 3), '재고소진 아이템키': ''}
    return r
for dept, kinds in TEAMS.items():
    for kind, buyers in kinds.items():
        for buyer, n, mgrs in buyers:
            amt = 0
            for i in range(n):
                r = item(dept, kind, buyer, mgrs[i % len(mgrs)]); rows.append(r); amt += r['매입금액'] if kind == '재고' else r['매출금액']
            sums.setdefault(kind, []).append((dept, buyer, amt))
# 고르지 않아야 하는 줄(정상 매출·본사 재고)
for i in range(30):
    r = item('동부지역', '재고', '가산정밀(주)', '박도윤'); r['시트구분'] = '당월매출'; r['구분'] = '정상'; rows.append(r)
r = item('본사', '재고', '본사 비품', '관리'); rows.append(r)
random.shuffle(rows)

wb = Workbook(); ws = wb.active; ws.title = '실적'
ws['A1'] = '2026년 11월 실적자료(회계)'; ws['A3'] = '작성: 회계팀'
for j, c in enumerate(COLS): ws.cell(row=8, column=j + 1, value=c)
for i, r in enumerate(rows): [ws.cell(row=9 + i, column=j + 1, value=r[c]) for j, c in enumerate(COLS)]
for kind in ['재고', '선매출']:
    # 2026-12-05 실제 파일(2026-09) 모양: A열 비움 · 3행 머리글 · 선매출 시트는 전월 칸이 두 자리('10월 선매출') · 4행 '총 계' · 팀 끝에 'OO지역 계' · 0원 칸막이 줄
    s = wb.create_sheet(kind); s['B1'] = '▣ 26년 11월 %s 현황' % kind; s['G2'] = '(단위 : 원)'
    pre = '10월 ' if kind == '선매출' else '2610월 '
    for j, h in enumerate(['실적부서', '구매사', pre + kind, pre + '정산', '2611월 신규', '2611월 ' + kind, '재고-정산+신규=당월재고' if kind == '재고' else None]):
        if h: s.cell(row=3, column=2 + j, value=h)
    rows_out = []; tot = [0, 0, 0, 0]
    by_dept = {}
    for dept, buyer, cur in sums[kind]: by_dept.setdefault(dept, []).append((buyer, cur))
    for dept, lst in by_dept.items():
        dt = [0, 0, 0, 0]
        for i, (buyer, cur) in enumerate(lst):
            add = round(cur * random.choice([0, .2, .35, .5])); settle = round(cur * random.choice([.1, .3, .6])); prev = cur + settle - add
            vals = [prev, settle, add, cur]; dt = [a + b for a, b in zip(dt, vals)]
            rows_out.append([dept if i == 0 else None, buyer] + vals)
        rows_out.append([None, None, 0, None, None, 0])  # 0원 칸막이 줄
        rows_out.append([None, dept + ' 계'] + dt); tot = [a + b for a, b in zip(tot, dt)]
    rows_out.insert(0, [None, '총 계'] + tot)
    for i, r in enumerate(rows_out):
        for j, v in enumerate(r):
            if v is not None: s.cell(row=4 + i, column=2 + j, value=v)
out = os.path.join(sys.argv[1] if len(sys.argv) > 1 else '.', '실적자료_회계_202611.xlsx')
wb.save(out); print(out, len(rows), 'rows')
