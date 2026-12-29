"""
swl_eqp_* / swl_ast_* 테이블을 레이어 설정에 등록한다 (DB 칸 목록을 읽어 생성).
  - src/config/defineLayer/fields/table_<테이블>.json  (칸 정의, 매번 덮어씀)
  - src/config/defineLayer/tables.json                 (없는 테이블만 끝에 덧붙임. 기존 서식·내용은 그대로)
  - src/config/wtlAdmin/adminTabs.json                 (swlEquipment 탭 = 설비 26종)
접속 정보는 환경변수 PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD.
"""
import json
import os
import re
import sys

import psycopg2

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
CFG = os.path.join(ROOT, 'src', 'config')
ASSET_MOCK_TS = os.path.join(ROOT, 'src', 'lib', 'swlAsset', 'swlAsset.ts')

KOR_AST = {'swl_ast_bld': '건물', 'swl_ast_str': '구축물', 'swl_ast_lnd': '토지'}
# 목업 화면에서 쓰던 이름 그대로
LABEL = {
    '세부시스템': '처리계통', '설비위치': '공정위치', '자산Code': '자산코드', '내용연수': '내용연수(년)',
    '실제사용연수': '실제사용연수(년)', '취득원가': '취득원가(원)', '설비no': '설비번호',
}
LIST_FIRST = ['자산명', '소속시설', '세부시스템', '설비위치', '세부기능', '자산Code', '설치일자']
HIDDEN = {'ogc_fid', 'dran_idn', 'plant_nam', 'src_file', 'src_row'}


def equip_types():
    src = open(ASSET_MOCK_TS, encoding='utf-8').read()
    return [(m.group(1), m.group(2)) for m in re.finditer(r"\{ code: '(\w+)', kor: '([^']+)'", src)]


def field(name, kor, idx, *, show_list=False, detail=True, title=False, key=False, typ='TEXT'):
    return {
        'define_field_name': name,
        'define_field_kor_name': kor,
        'define_field_is_required': 'false',
        'define_field_show_search': 'false',
        'define_field_show_list': 'true' if show_list else 'false',
        'define_field_show_detail': detail,
        'define_field_type': typ,
        'define_field_sel_list': '',
        'define_field_read_only': 'false',
        'define_field_is_key': 'true' if key else 'false',
        'define_field_show_search_detail': 'false',
        'define_field_max_length': '',
        'define_field_idx': str(idx),
        'define_field_sort_idx': '',
        'define_field_sort_type': 'ASC',
        'define_field_sel_table': '',
        'define_field_sel_query': '',
        'define_field_sel_url': '',
        'define_field_show_detail_list': 'false',
        'define_field_sel_key_field': '',
        'define_field_sel_label_field': '',
        'define_field_default_value': '',
        'define_field_show_title': 'true' if title else 'false',
    }


def fields_for(cols):
    visible = [c for c in cols if c not in HIDDEN]
    first = [c for c in LIST_FIRST if c in visible]
    ordered = first + [c for c in visible if c not in first]
    out = [field('ogc_fid', '일련번호', 0, detail=False, key=True, typ='integer')]
    for c in sorted(HIDDEN - {'ogc_fid'}):
        if c in cols:
            kor = {'dran_idn': '처리장 관리번호', 'plant_nam': '처리장', 'src_file': '원본 파일', 'src_row': '원본 행'}[c]
            out.append(field(c, kor, len(out), detail=False))
    for c in ordered:
        out.append(field(c, LABEL.get(c, c), len(out), show_list=c in first, title=(c == '자산명')))
    return out


def table_row(name, kor, idx):
    return {
        'define_table_name': name,
        'define_table_kor_name': kor,
        'define_table_shp_type': 'NONE',
        'define_table_read_share': 'P',
        'define_table_write_share': 'P',
        'define_table_group': '',
        'define_table_idx': str(idx),
        'define_table_etc': '하수도 자산 등록양식(2025-11-19, 의성) — 위치 없음',
        'define_table_schema': 'layer',
        'define_table_source': 'excel',
    }


def main():
    eq = equip_types()
    assert len(eq) == 26
    tables = [(f'swl_eqp_{c}', k) for c, k in eq] + list(KOR_AST.items())
    c = psycopg2.connect(
        host=os.environ['PGHOST'], port=os.environ['PGPORT'], dbname=os.environ['PGDATABASE'],
        user=os.environ['PGUSER'], password=os.environ['PGPASSWORD'], connect_timeout=8,
    )
    cur = c.cursor()
    for name, kor in tables:
        cur.execute(
            "select column_name from information_schema.columns where table_schema='layer' and table_name=%s order by ordinal_position",
            (name,),
        )
        cols = [r[0] for r in cur.fetchall()]
        assert cols, f'{name} 테이블 없음'
        path = os.path.join(CFG, 'defineLayer', 'fields', f'table_{name}.json')
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(fields_for(cols), f, ensure_ascii=False, indent=2)
            f.write('\n')
    c.close()

    # tables.json — 없는 것만 끝에 덧붙임 (기존 줄은 건드리지 않음)
    tpath = os.path.join(CFG, 'defineLayer', 'tables.json')
    raw = open(tpath, 'rb').read().decode('utf-8')
    have = {r['define_table_name'] for r in json.loads(raw)}
    add = [table_row(n, k, 6000 + i) for i, (n, k) in enumerate(tables) if n not in have]
    if add:
        body = ',\n'.join('  ' + json.dumps(r, ensure_ascii=False, indent=2).replace('\n', '\n  ') for r in add)
        end = raw.rstrip().rfind(']')
        head = raw[:end].rstrip()
        raw = head + ',\n' + body + '\n]' + raw[end + 1:]
        json.loads(raw)
        open(tpath, 'wb').write(raw.encode('utf-8'))
    print('tables.json 추가', len(add))

    # adminTabs.json — swlEquipment
    apath = os.path.join(CFG, 'wtlAdmin', 'adminTabs.json')
    a = open(apath, 'rb').read().decode('utf-8')
    names = [n for n, _ in tables[:26]]
    arr = '[\n' + ',\n'.join(f'    "{n}"' for n in names) + '\n  ]'
    new, n = re.subn(r'"swlEquipment":\s*\[[^\]]*\]', f'"swlEquipment": {arr}', a, count=1)
    assert n == 1
    json.loads(new)
    open(apath, 'wb').write(new.encode('utf-8'))
    print('adminTabs.json swlEquipment', len(names))


if __name__ == '__main__':
    main()
