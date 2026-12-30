"""
의성 하수도 자산관리 시스템 등록양식(엑셀) -> layer.swl_eqp_* / layer.swl_ast_* 적재.

  python load_swl_assets.py            # 드라이런: 엑셀만 읽고 DDL(swl_assets_ddl.sql)·건수 출력. DB 접속 없음
  python load_swl_assets.py --apply    # DB에 테이블 생성 + 적재 (한 트랜잭션, 건수가 안 맞으면 롤백)

접속 정보는 환경변수: PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD (코드에 넣지 않음)
테이블: 설비 26종 layer.swl_eqp_<코드>(코드는 src/lib/swlAsset/swlAsset.ts SWL_EQUIP_TYPES),
        건물·구축물·토지 layer.swl_ast_bld / swl_ast_str / swl_ast_lnd
이미 있는 테이블은 건드리지 않고 중단한다. 적재 뒤 swl_assets_owner_col.sql(소속시설 칸)을 이어서 실행한다.
"""
import datetime
import os
import re
import sys
import warnings
from collections import OrderedDict, defaultdict

import openpyxl

warnings.filterwarnings('ignore')
sys.stdout.reconfigure(encoding='utf-8')

BASE = os.environ.get(
    'SWL_ASSET_DIR',
    'D:/hansaem/00_문서/03_업무진행/06_의성v7/2026_12_11_자산관리/20251119 하수도 자산관리 시스템 등록양식_의성',
)
ASSET_MOCK_TS = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'lib', 'swlAsset', 'swlAsset.ts')
DDL_PATH = os.path.join(os.path.dirname(__file__), 'swl_assets_ddl.sql')

# 처리장(자산 양식 이름) -> layer.swl_dran_ps.ftr_idn. 덕은(012)은 DRAN_0000000002 와의 중복 여부 확인 전.
PLANT_FTR = {
    '다인': 'DRAN_0000000001', '비안동부': 'DRAN_0000000003', '춘산옥정': 'DRAN_0000000005',
    '봉양': 'DRAN_0000000006', '옥산입암': 'DRAN_0000000007', '의성': 'DRAN_0000000008',
    '금성': 'DRAN_0000000010', '덕은': 'DRAN_0000000012', '사곡양지': 'DRAN_0000000013',
    '빙계': 'DRAN_0000000014', '천동': 'DRAN_0000000015',
}
ASSET_TABLES = {'건물': 'bld', '구축물': 'str', '토지': 'lnd'}
DATE_COLS = {'설치일자', '제작년월'}


def equip_codes():
    src = open(ASSET_MOCK_TS, encoding='utf-8').read()
    return {m.group(2): m.group(1) for m in re.finditer(r"\{ code: '(\w+)', kor: '([^']+)'", src)}


def table_of(kind, codes):
    if kind in ASSET_TABLES:
        return f'swl_ast_{ASSET_TABLES[kind]}'
    if kind in codes:
        return f'swl_eqp_{codes[kind]}'
    return None


def norm(v, col):
    if v is None:
        return None
    if isinstance(v, datetime.datetime):
        return v.strftime('%Y-%m-%d')
    if isinstance(v, bool):
        return str(v)
    if isinstance(v, (int, float)):
        if col in DATE_COLS and float(v) == int(v) and 20000 < int(v) < 60000:
            return (datetime.datetime(1899, 12, 30) + datetime.timedelta(days=int(v))).strftime('%Y-%m-%d')
        if isinstance(v, float) and v == int(v):
            return str(int(v))
        return repr(v)
    s = str(v).strip()
    return s if s else None


def colname(h):
    return re.sub(r'\s+', '', str(h).replace('*', '').strip())


def read_all(codes):
    """-> {table: {'kind':, 'cols': [..], 'rows': [(plant, src_file, src_row, {col: val})]}}"""
    out = {}
    unknown = set()
    files = []
    for r, _, fs in os.walk(BASE):
        for f in fs:
            m = re.match(r'자산 일괄등록 양식\(시설-(.+)\)\.xlsx$', f)
            if m:
                files.append((os.path.join(r, f), m.group(1)))
    for path, kind in sorted(files):
        rel = os.path.relpath(path, BASE)
        top = rel.split(os.sep)
        if top[0].startswith('1.'):
            plant = '의성'
        else:
            pm = re.match(r'\d\d\. (\S+)', os.path.basename(os.path.dirname(path)))
            plant = pm.group(1) if pm else None
        if plant not in PLANT_FTR:
            raise SystemExit(f'처리장 매핑 없음: {rel} -> {plant}')
        table = table_of(kind, codes)
        if not table:
            unknown.add(kind)
            continue
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        ws = wb['data'] if 'data' in wb.sheetnames else wb.worksheets[0]
        rows = list(ws.iter_rows(values_only=True))
        hi = next((i for i, row in enumerate(rows) if any(colname(c) == '시스템' for c in row if c)), None)
        if hi is None:
            raise SystemExit(f'머리글 행 없음: {rel}')
        hdr = [colname(c) if c else '' for c in rows[hi]]
        t = out.setdefault(table, {'kind': kind, 'cols': [], 'rows': []})
        for h in hdr:
            if h and h not in t['cols']:
                t['cols'].append(h)
        for n, row in enumerate(rows[hi + 1:], start=hi + 2):
            rec = {h: norm(v, h) for h, v in zip(hdr, row) if h}
            if all(v is None for v in rec.values()):
                continue
            t['rows'].append((plant, rel.replace(os.sep, '/'), n, rec))
    if unknown:
        raise SystemExit(f'테이블 매핑 없는 설비 종류: {sorted(unknown)}')
    return out


def ddl_for(table, t):
    for c in t['cols']:
        if len(c.encode('utf-8')) > 63:
            raise SystemExit(f'칸 이름이 너무 김: {c}')
    cols = ',\n'.join(f'  "{c}" text' for c in t['cols'])
    return (
        f'CREATE TABLE layer.{table} (\n'
        f'  ogc_fid serial PRIMARY KEY,\n'
        f'  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)\n'
        f'  plant_nam varchar(30),  -- 양식의 처리장 이름\n'
        f'  src_file text,\n'
        f'  src_row integer,\n{cols}\n);\n'
        f"COMMENT ON TABLE layer.{table} IS '하수도 자산 등록양식 - {t['kind']} (2025-11-19, 의성)';\n"
        f'CREATE INDEX {table}_dran_idx ON layer.{table}(dran_idn);\n'
    )


def main():
    apply = '--apply' in sys.argv
    codes = equip_codes()
    assert len(codes) == 26, f'설비 종류 {len(codes)}'
    data = read_all(codes)
    order = sorted(data, key=lambda k: (not k.startswith('swl_eqp_'), k))
    ddl = '\n'.join(ddl_for(k, data[k]) for k in order)
    open(DDL_PATH, 'w', encoding='utf-8').write(ddl)
    tot = 0
    per_plant = defaultdict(int)
    for k in order:
        n = len(data[k]['rows'])
        tot += n
        for p, *_ in data[k]['rows']:
            per_plant[p] += 1
        print(f'{k:16} {data[k]["kind"]:10} {n:5}건 칸 {len(data[k]["cols"])}')
    print('합계', tot, '| 설비 종류 표', sum(k.startswith('swl_eqp_') for k in order), '+ 자산 표', sum(k.startswith('swl_ast_') for k in order))
    print('처리장별', dict(per_plant))
    print('DDL:', DDL_PATH)
    if not apply:
        return
    import psycopg2
    from psycopg2.extras import execute_values

    c = psycopg2.connect(
        host=os.environ['PGHOST'], port=os.environ['PGPORT'], dbname=os.environ['PGDATABASE'],
        user=os.environ['PGUSER'], password=os.environ['PGPASSWORD'], connect_timeout=8,
    )
    try:
        cur = c.cursor()
        cur.execute("select table_name from information_schema.tables where table_schema='layer' and table_name = any(%s)", (order,))
        exist = [r[0] for r in cur.fetchall()]
        if exist:
            raise SystemExit(f'이미 있는 테이블: {exist} — 중단')
        cur.execute("select ftr_idn from layer.swl_dran_ps")
        have = {r[0] for r in cur.fetchall()}
        miss = {v for v in PLANT_FTR.values()} - have
        if miss:
            raise SystemExit(f'swl_dran_ps 에 없는 처리장 관리번호: {miss}')
        cur.execute(ddl)
        for k in order:
            t = data[k]
            cols = ['dran_idn', 'plant_nam', 'src_file', 'src_row'] + [f'"{x}"' for x in t['cols']]
            vals = [
                (PLANT_FTR[p], p, f, n) + tuple(rec.get(x) for x in t['cols'])
                for p, f, n, rec in t['rows']
            ]
            execute_values(cur, f'INSERT INTO layer.{k} ({",".join(cols)}) VALUES %s', vals, page_size=500)
            cur.execute(f'select count(*) from layer.{k}')
            got = cur.fetchone()[0]
            if got != len(vals):
                raise SystemExit(f'{k} 건수 불일치 {got} != {len(vals)}')
        # '소속시설' 칸 추가·채움 (설비관리 소속시설 선택용)
        cur.execute(open(os.path.join(os.path.dirname(__file__), 'swl_assets_owner_col.sql'), encoding='utf-8').read())
        c.commit()
        print('커밋 완료')
    except BaseException:
        c.rollback()
        raise
    finally:
        c.close()


if __name__ == '__main__':
    main()
