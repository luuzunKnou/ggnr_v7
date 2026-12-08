#!/usr/bin/env python3
"""
소규모 공공시설 SHP 6종에 후보지평가 4컬럼을 채운다.

출처: file_data/small_public/{관리번호}/후보지_YYYY/*후보지평가*
평가일: 같은 관리번호 루트(또는 후보지 폴더)의 대장 PDF «작성일»
없으면: 후보지_YYYY → YYYY-01-01
평가자·비고: 비움
선정결과: SHP CANDIDATE 가 «제외»면 선정제외, 후보지평가 첨부가 있으면 선정, 없으면 빈 값

  python scripts/enrich-small-public-shp-eval.py --data-dir G:/ggnr_data_dir/ggnr_sy
  python scripts/enrich-small-public-shp-eval.py --data-dir G:/ggnr_data_dir/ggnr_sy --apply
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

import shapefile  # pyshp

MNG_DIR_RE = re.compile(r"^SSF\d{2}FAC\d{5}$", re.I)
EVAL_DIR_RE = re.compile(r"^후보지_(\d{4})$")
LEDGER_DATE_RE = re.compile(
    r"작성일\s*(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일"
)

SHP_NAMES = ("세천", "소교량", "낙차공", "취입보", "마을진입로", "농로")

# DBF 필드명 최대 10자
EVAL_FIELDS = (
    ("EVAL_DATE", "C", 254),  # 후보지평가일
    ("EVAL_NAME", "C", 254),  # 후보지평가자
    ("EVAL_RSLT", "C", 254),  # 후보지선정결과
    ("EVAL_NOTE", "C", 254),  # 비고
)


def parse_ledger_date(text: str) -> str | None:
    m = LEDGER_DATE_RE.search(text)
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (2000 <= y <= 2100 and 1 <= mo <= 12 and 1 <= d <= 31):
        return None
    return f"{y:04d}-{mo:02d}-{d:02d}"


def read_ledger_date(pdf: Path) -> str | None:
    try:
        r = subprocess.run(
            ["pdftotext", "-enc", "UTF-8", "-raw", "-l", "1", str(pdf), "-"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            check=False,
        )
        return parse_ledger_date(r.stdout or "")
    except (OSError, subprocess.TimeoutExpired):
        return None


def find_ledger_pdf(mng_dir: Path, mng: str) -> Path | None:
    cands: list[Path] = []
    for p in mng_dir.iterdir():
        if not p.is_file():
            continue
        n = p.name
        if not n.lower().endswith(".pdf"):
            continue
        if "소규모공공시설대장" in n or "대장" in n:
            cands.append(p)
    if not cands:
        return None
    preferred = [p for p in cands if p.name.startswith(mng)]
    return (preferred or cands)[0]


def scan_eval_attachments(
    root: Path,
    *,
    from_ledger: bool,
) -> dict[str, dict[str, str | None]]:
    """관리번호 → { year, eval_date, has_eval_file }"""
    out: dict[str, dict[str, str | None]] = {}
    print("[scan] list dirs…", flush=True)
    dirs = [d for d in root.iterdir() if d.is_dir() and MNG_DIR_RE.match(d.name)]
    print(f"[scan] facility dirs={len(dirs)}", flush=True)
    for i, d in enumerate(dirs, 1):
        if i % 500 == 0:
            print(f"[scan] {i}/{len(dirs)} hits={len(out)}", flush=True)
        year_dirs: list[tuple[int, Path]] = []
        try:
            children = list(d.iterdir())
        except OSError:
            continue
        for child in children:
            if not child.is_dir():
                continue
            m = EVAL_DIR_RE.match(child.name)
            if not m:
                continue
            year_dirs.append((int(m.group(1)), child))
        year_dirs.sort(key=lambda x: x[0], reverse=True)

        chosen_year: int | None = None
        has_file = False
        for y, yd in year_dirs:
            try:
                files = [p for p in yd.iterdir() if p.is_file() and "후보지평가" in p.name]
            except OSError:
                files = []
            if files:
                chosen_year = y
                has_file = True
                break

        # 루트에 후보지평가 파일이 있는 예전 배치도 허용
        if not has_file:
            root_files = [p for p in children if p.is_file() and "후보지평가" in p.name]
            if root_files:
                has_file = True
                chosen_year = None

        if not has_file:
            continue

        eval_date: str | None = None
        if from_ledger:
            ledger = find_ledger_pdf(d, d.name)
            eval_date = read_ledger_date(ledger) if ledger else None
        if not eval_date and chosen_year is not None:
            eval_date = f"{chosen_year:04d}-01-01"

        out[d.name.upper()] = {
            "year": str(chosen_year) if chosen_year is not None else None,
            "eval_date": eval_date,
            "has_eval_file": "1",
        }
    return out


def field_index(fields: list, name: str) -> int | None:
    # pyshp fields: [DeletionFlag, (name, type, size, dec), ...]
    for i, f in enumerate(fields):
        if i == 0:
            continue
        if str(f[0]).upper() == name.upper():
            return i - 1  # record index
    return None


def enrich_one_shp(
    shp_path: Path,
    out_path: Path,
    eval_by_cons: dict[str, dict[str, str | None]],
) -> dict[str, int]:
    r = shapefile.Reader(str(shp_path), encoding="cp949")
    fields = list(r.fields)
    # drop DeletionFlag for Writer
    attr_fields = fields[1:]

    existing = {str(f[0]).upper() for f in attr_fields}
    to_add = [f for f in EVAL_FIELDS if f[0] not in existing]

    cons_i = field_index(fields, "CONS_CODE")
    cand_i = field_index(fields, "CANDIDATE")
    if cons_i is None:
        raise RuntimeError(f"{shp_path.name}: CONS_CODE 없음")

    # existing eval field indices (if re-run)
    eval_idx = {name: field_index(fields, name) for name, _, _ in EVAL_FIELDS}

    w = shapefile.Writer(str(out_path), encoding="cp949")
    w.shapeType = r.shapeType
    for f in attr_fields:
        w.field(*f)
    for name, typ, size in to_add:
        w.field(name, typ, size)

    stats = {"rows": 0, "filled": 0, "no_attach": 0, "no_date": 0}

    for sr in r.iterShapeRecords():
        rec = list(sr.record)
        cons = str(rec[cons_i] or "").strip().upper()
        cand = str(rec[cand_i] or "").strip() if cand_i is not None else ""
        info = eval_by_cons.get(cons)

        eval_date = ""
        eval_name = ""
        eval_result = ""
        eval_remark = ""

        if info:
            eval_date = str(info.get("eval_date") or "")
            if not eval_date:
                stats["no_date"] += 1
            eval_result = "선정제외" if cand == "제외" else "선정"
            stats["filled"] += 1
        else:
            stats["no_attach"] += 1

        # overwrite or append eval columns
        values_by_name = {
            "EVAL_DATE": eval_date,
            "EVAL_NAME": eval_name,
            "EVAL_RSLT": eval_result,
            "EVAL_NOTE": eval_remark,
        }

        new_rec = list(rec)
        for name, _, _ in EVAL_FIELDS:
            idx = eval_idx.get(name)
            if idx is not None:
                new_rec[idx] = values_by_name[name]
            else:
                new_rec.append(values_by_name[name])

        w.shape(sr.shape)
        w.record(*new_rec)
        stats["rows"] += 1

    w.close()

    # copy sidecars
    for ext in (".prj", ".cpg", ".qpj"):
        src = shp_path.with_suffix(ext)
        if src.exists():
            shutil.copy2(src, out_path.with_suffix(ext))
    # ensure cpg hints cp949
    cpg = out_path.with_suffix(".cpg")
    cpg.write_text("CP949", encoding="ascii")

    r.close()
    return stats


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", required=True, help="GGNR_DATA_DIR (…/ggnr_sy)")
    ap.add_argument("--apply", action="store_true", help="백업 후 shp 덮어쓰기")
    ap.add_argument(
        "--from-ledger",
        action="store_true",
        help="대장 PDF 작성일을 평가일로 사용 (느림). 기본은 후보지_YYYY → YYYY-01-01",
    )
    ap.add_argument(
        "--out-dir",
        default="",
        help="미리보기 출력 폴더 (기본: …/shp_eval_preview)",
    )
    args = ap.parse_args()

    data_dir = Path(args.data_dir)
    attach_root = data_dir / "file_data" / "small_public"
    shp_dir = attach_root / "shp"
    if not shp_dir.is_dir():
        print(f"SHP 폴더 없음: {shp_dir}", file=sys.stderr)
        return 1

    print(f"[scan] attachments under {attach_root}", flush=True)
    eval_by_cons = scan_eval_attachments(attach_root, from_ledger=args.from_ledger)
    with_date = sum(1 for v in eval_by_cons.values() if v.get("eval_date"))
    print(f"[scan] eval attachments={len(eval_by_cons)} with_date={with_date}", flush=True)

    out_dir = Path(args.out_dir) if args.out_dir else attach_root / "shp_eval_preview"
    bak: Path | None = None
    if args.apply:
        bak = attach_root / "shp_bak_before_eval"
        if bak.exists():
            print(f"백업 폴더가 이미 있음: {bak} (수동 확인 후 삭제)", file=sys.stderr)
            return 1
        print(f"[apply] backup {shp_dir} → {bak}")
        shutil.copytree(shp_dir, bak)
        out_dir = shp_dir
    else:
        if out_dir.exists():
            shutil.rmtree(out_dir)
        out_dir.mkdir(parents=True)
        print(f"[preview] write to {out_dir}")

    for name in SHP_NAMES:
        read_from = (bak / f"{name}.shp") if (args.apply and bak) else (shp_dir / f"{name}.shp")
        if not read_from.exists():
            print(f"[skip] {name}.shp 없음")
            continue
        dst = out_dir / f"{name}.shp"
        if args.apply:
            for ext in (".shp", ".shx", ".dbf"):
                p = out_dir / f"{name}{ext}"
                if p.exists():
                    p.unlink()
        print(f"[enrich] {name} …")
        stats = enrich_one_shp(read_from, dst, eval_by_cons)
        print(
            f"  rows={stats['rows']} filled={stats['filled']} "
            f"no_attach={stats['no_attach']} no_date={stats['no_date']}"
        )

    if not args.apply:
        print("[preview] 확인 후 --apply 로 원본 shp 덮어쓰기")
    else:
        print(f"[done] 원본 백업: {bak}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
