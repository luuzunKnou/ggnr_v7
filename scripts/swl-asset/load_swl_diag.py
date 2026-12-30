"""
기술진단 자료(src/lib/swlMock/swlAssetData.json 의 diag·diagInfo) -> layer.swl_diag_info / layer.swl_diag_asset 적재.
JSON 은 기술진단 엑셀(붙임2 시설 기술진단 등)에서 뽑은 것이라 엑셀과의 대조는 하지 않았다.

  python load_swl_diag.py            # 드라이런(건수만)
  python load_swl_diag.py --apply    # DB 생성·적재 (한 트랜잭션, 이미 있으면 중단)

접속 정보는 환경변수 PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD.
"""
import json
import os
import re
import sys

sys.stdout.reconfigure(encoding='utf-8')
SRC = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'lib', 'swlMock', 'swlAssetData.json')
PLANT_FTR = {
    '다인': 'DRAN_0000000001', '비안동부': 'DRAN_0000000003', '춘산옥정': 'DRAN_0000000005',
    '봉양': 'DRAN_0000000006', '옥산입암': 'DRAN_0000000007', '의성': 'DRAN_0000000008',
    '금성': 'DRAN_0000000010', '안계': 'DRAN_0000000011', '덕은': 'DRAN_0000000012',
    '사곡양지': 'DRAN_0000000013', '빙계': 'DRAN_0000000014', '천동': 'DRAN_0000000015',
}
DDL = """
CREATE TABLE layer.swl_diag_info (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn
  plant_nam varchar(30),  -- 양식의 사업소(처리장) 칸
  svc_name text,          -- 용역명
  period text,            -- 용역 기간
  amount text,            -- 금액
  contractor text,        -- 수행업체
  note text
);
COMMENT ON TABLE layer.swl_diag_info IS '하수처리장 기술진단 용역 이력';
CREATE INDEX swl_diag_info_dran_idx ON layer.swl_diag_info(dran_idn);
CREATE TABLE layer.swl_diag_asset (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),
  plant_nam varchar(30),
  asset_code text,        -- 진단표의 자산코드(원문)
  asset_key text,         -- 비교용 코드: 대문자, 'T-1'->'T-', 끝 '-NNN'->'_NNN' (자산 테이블 "자산Code" 와 같은 규칙)
  sheet text,             -- 진단표 시트(설비 종류)
  diag_at text,           -- 진단일 YYYY-MM-DD
  meas jsonb,             -- [[항목, 정격, 실측], ...]
  score jsonb             -- {"외관":[..], "가동":[..], "주변":[..]} 항목별 점수(100 만점)
);
COMMENT ON TABLE layer.swl_diag_asset IS '설비 기술진단표(진단일별)';
CREATE INDEX swl_diag_asset_dran_idx ON layer.swl_diag_asset(dran_idn);
CREATE INDEX swl_diag_asset_key_idx ON layer.swl_diag_asset(dran_idn, asset_key);
"""


def code_key(code):
    s = str(code or '').strip().upper()
    s = re.sub(r'^T-1', 'T-', s)
    return re.sub(r'-(\d+)$', r'_\1', s)


def main():
    d = json.load(open(SRC, encoding='utf-8'))
    info = [(PLANT_FTR[x['plant']], x['plant'], x['name'], x['period'], x['amount'], x['contractor'], x['note']) for x in d['diagInfo']]
    assets = []
    for k, lst in d['diag'].items():
        plant, code = k.split('|', 1)
        for e in lst:
            assets.append((PLANT_FTR[plant], plant, code, code_key(code), e['sheet'], e['at'],
                           json.dumps(e['meas'], ensure_ascii=False), json.dumps(e['score'], ensure_ascii=False)))
    print('swl_diag_info', len(info), '| swl_diag_asset', len(assets))
    if '--apply' not in sys.argv:
        return
    import psycopg2
    from psycopg2.extras import execute_values
    c = psycopg2.connect(host=os.environ['PGHOST'], port=os.environ['PGPORT'], dbname=os.environ['PGDATABASE'],
                         user=os.environ['PGUSER'], password=os.environ['PGPASSWORD'], connect_timeout=8)
    try:
        cur = c.cursor()
        cur.execute("select table_name from information_schema.tables where table_schema='layer' and table_name in ('swl_diag_info','swl_diag_asset')")
        if cur.fetchall():
            raise SystemExit('이미 있는 테이블 — 중단')
        cur.execute(DDL)
        execute_values(cur, 'INSERT INTO layer.swl_diag_info(dran_idn,plant_nam,svc_name,period,amount,contractor,note) VALUES %s', info)
        execute_values(cur, 'INSERT INTO layer.swl_diag_asset(dran_idn,plant_nam,asset_code,asset_key,sheet,diag_at,meas,score) VALUES %s', assets, page_size=500)
        for t, n in (('swl_diag_info', len(info)), ('swl_diag_asset', len(assets))):
            cur.execute(f'select count(*) from layer.{t}')
            if cur.fetchone()[0] != n:
                raise SystemExit(f'{t} 건수 불일치')
        c.commit()
        print('커밋 완료')
    except BaseException:
        c.rollback()
        raise
    finally:
        c.close()


if __name__ == '__main__':
    main()
