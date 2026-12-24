"""
정사 GeoTIFF → (혼합 CRS warp) → XYZ JPEG → MBTiles → PMTiles

- 2019처럼 파일별 CRS가 다르면 0004=5186, 나머지=5187
- srcnodata=0 으로 검정 여백이 합본을 덮지 않게 함
- MBTiles 적재 시 tiny(검정) JPEG 는 제외 → 빈 타일로 덮어쓰지 않음
- 기본 출력: E:\\안동 정사영상\\pmtiles\\{name}.pmtiles
- G: 등 원격 경로는 이 스크립트가 복사하지 않음

사용 예:
  D:\\workspace\\ggnr_v7\\python\\env\\python.exe scripts/ortho-to-pmtiles.py --year=2019
  ... --bbox=128.72,36.40,128.78,36.82          # 이음새만 (빠름)
  ... --skip-warp                               # 기존 work 의 warp 재사용
  ... --out=E:\\temp\\satellite_2019.pmtiles

의존: QGIS gdalwarp/gdalbuildvrt, 프로젝트 conda gdal2tiles(JPEG), go-pmtiles, pyproj
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import subprocess
import sys
import time
from pathlib import Path

from pyproj import Transformer

PROJECT = Path(r"D:\workspace\ggnr_v7")
SERIES_ROOT = Path(
    r"\\192.168.127.14\ftp_안동시\2011~2023 시계열 항공영상 (국토지리정보원, 안동시, 25cm)"
)
DATA_ROOT = Path(r"E:\안동 정사영상")
WORK_ROOT = Path(r"E:\temp\ortho_pmtiles_work")
PMTILES_BIN = Path(r"E:\temp\pmtiles_test\pmtiles_bin\pmtiles.exe")
QGIS_BIN = Path(r"C:\Program Files\QGIS 3.36.1\bin")
CONDA = PROJECT / "python" / "env"
XYZ_TO_MB = PROJECT / "scripts" / "xyz_to_mbtiles.py"

FILE_CRS_OVERRIDE = {
    "2019": {"0004": "EPSG:5186"},
}
DEFAULT_CRS = {
    "2012": "EPSG:5186",
}


def log(msg: str) -> None:
    print(f"[ortho-pmtiles] {msg}", flush=True)


def detect_crs_from_origin(tif: Path) -> str | None:
    """TFW/Origin X로 중부(5186)·동부(5187) 추정. 경산 2013(X≈35만)=5186, 타 연도(X≈17만)=5187."""
    ext = extent_tfw(tif)
    if not ext:
        return None
    cx = (ext[0] + ext[2]) / 2
    if cx >= 280_000:
        return "EPSG:5186"
    if 50_000 <= cx < 280_000:
        return "EPSG:5187"
    return None


def file_crs(year: str, name: str, tif: Path | None = None) -> str:
    ov = FILE_CRS_OVERRIDE.get(year, {})
    for token, crs in ov.items():
        if f"_{token}_" in name:
            return crs
    if tif is not None:
        detected = detect_crs_from_origin(tif)
        if detected:
            return detected
    return DEFAULT_CRS.get(year, "EPSG:5187")


def tiff_size(path: Path) -> tuple[int, int] | None:
    with path.open("rb") as f:
        endian = f.read(2)
        fmt = "<" if endian == b"II" else (">" if endian == b"MM" else None)
        if not fmt:
            return None
        if struct.unpack(fmt + "H", f.read(2))[0] != 42:
            return None
        f.seek(struct.unpack(fmt + "I", f.read(4))[0])
        n = struct.unpack(fmt + "H", f.read(2))[0]
        w = h = None
        for _ in range(n):
            tag, typ, cnt, val = struct.unpack(fmt + "HHII", f.read(12))
            if tag == 256:
                w = val
            if tag == 257:
                h = val
        return (int(w), int(h)) if w and h else None


def extent_tfw(tif: Path) -> tuple[float, float, float, float] | None:
    tfw = tif.with_suffix(".tfw")
    if not tfw.exists():
        return None
    a = [float(x) for x in tfw.read_text(encoding="utf-8", errors="ignore").split()]
    if len(a) < 6:
        return None
    wh = tiff_size(tif)
    if not wh:
        return None
    px, py, cx, cy = a[0], a[3], a[4], a[5]
    w, h = wh
    minx = cx - px / 2
    maxy = cy - py / 2
    maxx = minx + w * px
    miny = maxy + h * py
    if miny > maxy:
        miny, maxy = maxy, miny
    return minx, miny, maxx, maxy


def intersects_wgs(
    ext: tuple[float, float, float, float],
    crs: str,
    bbox: tuple[float, float, float, float],
    tr: dict[str, Transformer],
) -> bool:
    west, south, east, north = bbox
    t = tr[crs]
    corners = [
        t.transform(ext[0], ext[1]),
        t.transform(ext[0], ext[3]),
        t.transform(ext[2], ext[1]),
        t.transform(ext[2], ext[3]),
    ]
    lons = [c[0] for c in corners]
    lats = [c[1] for c in corners]
    return not (max(lons) < west or min(lons) > east or max(lats) < south or min(lats) > north)


def bbox_3857(bbox: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    t = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
    x0, y0 = t.transform(bbox[0], bbox[1])
    x1, y1 = t.transform(bbox[2], bbox[3])
    return min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)


def run(cmd: list[str], env: dict[str, str]) -> None:
    log("RUN " + " ".join(str(c) for c in cmd[:10]) + (" ..." if len(cmd) > 10 else ""))
    p = subprocess.run(cmd, env=env)
    if p.returncode != 0:
        raise RuntimeError(f"exit={p.returncode}: {cmd[0]}")


def qgis_env() -> dict[str, str]:
    env = os.environ.copy()
    env["PATH"] = str(QGIS_BIN) + os.pathsep + env.get("PATH", "")
    gdal_data = Path(r"C:\Program Files\QGIS 3.36.1\apps\gdal\share\gdal")
    proj = Path(r"C:\Program Files\QGIS 3.36.1\share\proj")
    if gdal_data.exists():
        env["GDAL_DATA"] = str(gdal_data)
    if proj.exists():
        env["PROJ_LIB"] = str(proj)
        env["PROJ_DATA"] = str(proj)
    return env


def conda_env(base: dict[str, str] | None = None) -> dict[str, str]:
    env = (base or os.environ).copy()
    bin_dir = CONDA / "Library" / "bin"
    scripts = CONDA / "Scripts"
    env["PATH"] = str(bin_dir) + os.pathsep + str(scripts) + os.pathsep + env.get("PATH", "")
    proj = CONDA / "Library" / "share" / "proj"
    gdal_data = CONDA / "Library" / "share" / "gdal"
    if proj.exists():
        env["PROJ_LIB"] = str(proj)
        env["PROJ_DATA"] = str(proj)
    if gdal_data.exists():
        env["GDAL_DATA"] = str(gdal_data)
    return env


def ensure_xyz_to_mb() -> Path:
    if XYZ_TO_MB.exists():
        return XYZ_TO_MB
    # fallback copy next to work
    raise FileNotFoundError(f"xyz_to_mbtiles.py 없음: {XYZ_TO_MB}")


def select_tifs(
    src: Path, year: str, bbox: tuple[float, float, float, float] | None
) -> dict[str, list[Path]]:
    tr = {
        "EPSG:5186": Transformer.from_crs("EPSG:5186", "EPSG:4326", always_xy=True),
        "EPSG:5187": Transformer.from_crs("EPSG:5187", "EPSG:4326", always_xy=True),
    }
    selected: dict[str, list[Path]] = {}
    for tif in sorted(src.glob("*.tif")):
        crs = file_crs(year, tif.name, tif)
        if bbox:
            ext = extent_tfw(tif)
            if not ext or not intersects_wgs(ext, crs, bbox, tr):
                continue
        selected.setdefault(crs, []).append(tif)
    return selected


def warp_mixed(
    work: Path,
    selected: dict[str, list[Path]],
    te: tuple[float, float, float, float] | None,
    env: dict[str, str],
) -> Path:
    parts: list[tuple[float, str, Path]] = []
    gdalwarp = QGIS_BIN / "gdalwarp.exe"
    gdalbuildvrt = QGIS_BIN / "gdalbuildvrt.exe"
    gdalinfo = QGIS_BIN / "gdalinfo.exe"

    for crs, files in selected.items():
        tag = crs.replace("EPSG:", "")
        list_path = work / f"input_{tag}.txt"
        list_path.write_text("\n".join(str(p) for p in files) + "\n", encoding="utf-8")
        part_vrt = work / f"part_{tag}.vrt"
        part_warp = work / f"warp_{tag}_3857.tif"
        # ERDAS/unnamed/null WKT가 섞여도 좌표는 동일 CRS인 경우가 많음(경산 2013).
        # 없으면 gdalbuildvrt가 대부분 Skipping → 결과물 구멍.
        run(
            [
                str(gdalbuildvrt),
                "-overwrite",
                "-allow_projection_difference",
                "-srcnodata",
                "0",
                "-vrtnodata",
                "0",
                "-input_file_list",
                str(list_path),
                str(part_vrt),
            ],
            env,
        )
        cmd = [
            str(gdalwarp),
            "-overwrite",
            "-of",
            "GTiff",
            "-s_srs",
            crs,
            "-t_srs",
            "EPSG:3857",
            "-r",
            "bilinear",
            "-srcnodata",
            "0 0 0",
            "-dstnodata",
            "0 0 0",
            "-multi",
            "-wo",
            "NUM_THREADS=ALL_CPUS",
            "-co",
            "TILED=YES",
            "-co",
            "COMPRESS=DEFLATE",
            "-co",
            "BIGTIFF=YES",
            "-co",
            "NUM_THREADS=ALL_CPUS",
        ]
        if te:
            cmd += ["-te", str(te[0]), str(te[1]), str(te[2]), str(te[3]), "-te_srs", "EPSG:3857"]
        cmd += [str(part_vrt), str(part_warp)]
        t0 = time.time()
        run(cmd, env)
        log(f"warp {crs} {time.time()-t0:.0f}s size={part_warp.stat().st_size/1e9:.2f}GB")

        west_x = te[0] if te else 0.0
        try:
            gi = subprocess.run(
                [str(gdalinfo), "-json", str(part_warp)], capture_output=True, env=env
            )
            if gi.returncode == 0:
                j = json.loads(gi.stdout.decode("utf-8", errors="replace"))
                xs = []
                for k in ("upperLeft", "lowerLeft"):
                    c = (j.get("cornerCoordinates") or {}).get(k)
                    if c:
                        xs.append(float(c[0]))
                if xs:
                    west_x = min(xs)
        except Exception as e:
            log(f"westX warn: {e}")
        parts.append((west_x, crs, part_warp))

    # 동(서쪽끝 X 큼) → 서
    parts.sort(key=lambda t: t[0], reverse=True)
    log("mosaic " + " → ".join(f"{c}@{wx:.0f}" for wx, c, _ in parts))
    mosaic_list = work / "input_3857.txt"
    mosaic_vrt = work / "mosaic_3857.vrt"
    mosaic_list.write_text("\n".join(str(p) for _, _, p in parts) + "\n", encoding="utf-8")
    run(
        [
            str(gdalbuildvrt),
            "-overwrite",
            "-srcnodata",
            "0",
            "-vrtnodata",
            "0",
            "-input_file_list",
            str(mosaic_list),
            str(mosaic_vrt),
        ],
        env,
    )
    return mosaic_vrt


def work_temp_env(work: Path, base: dict[str, str] | None = None) -> dict[str, str]:
    """C: AppData\\Local\\Temp 대신 work 하위 tmp 사용 (pmtiles·gdal 임시 대용량 방지)."""
    env = conda_env(base)
    tmp = work / "tmp"
    tmp.mkdir(parents=True, exist_ok=True)
    env["TEMP"] = str(tmp)
    env["TMP"] = str(tmp)
    env["TMPDIR"] = str(tmp)
    return env


def tile_xyz(
    mosaic: Path, tiles_dir: Path, zmin: int, zmax: int, processes: int, env: dict[str, str]
) -> None:
    if tiles_dir.exists():
        shutil.rmtree(tiles_dir)
    tiles_dir.mkdir(parents=True)
    py = CONDA / "python.exe"
    t0 = time.time()
    run(
        [
            str(py),
            "-m",
            "osgeo_utils.gdal2tiles",
            "--profile=mercator",
            "--xyz",
            "--tilesize=512",
            f"--zoom={zmin}-{zmax}",
            "--webviewer=none",
            "--tiledriver=JPEG",
            "--jpeg-quality=85",
            f"--processes={processes}",
            str(mosaic),
            str(tiles_dir),
        ],
        work_temp_env(tiles_dir.parent, env),
    )
    log(f"gdal2tiles {time.time()-t0:.0f}s")


def pack_pmtiles(
    tiles_dir: Path, mbtiles: Path, pmtiles: Path, zmin: int, zmax: int, min_bytes: int
) -> None:
    """tiny JPEG 제외하고 MBTiles → PMTiles."""
    work = tiles_dir.parent
    env = work_temp_env(work)
    # filter copy
    filtered = work / "tiles_filtered"
    if filtered.exists():
        shutil.rmtree(filtered)
    kept = skipped = 0
    for f in tiles_dir.rglob("*.jpg"):
        rel = f.relative_to(tiles_dir)
        if f.stat().st_size < min_bytes:
            skipped += 1
            continue
        out = filtered.joinpath(*rel.parts)
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, out)
        kept += 1
    log(f"filter tiles kept={kept} skipped_tiny={skipped}")
    if kept == 0:
        raise RuntimeError("유효 JPEG 타일이 없습니다")

    py = CONDA / "python.exe"
    if mbtiles.exists():
        mbtiles.unlink()
    run(
        [
            str(py),
            str(ensure_xyz_to_mb()),
            str(filtered),
            str(mbtiles),
            "--zmin",
            str(zmin),
            "--zmax",
            str(zmax),
            "--tile-size",
            "512",
        ],
        env,
    )
    if pmtiles.exists():
        pmtiles.unlink()
    # go-pmtiles 기본은 %TEMP%에 pmtilesNNNN 생성 → C: 잔여. --tmpdir 으로 work에 두고 끝나면 삭제
    pm_tmp = work / "pmtiles_tmp"
    if pm_tmp.exists():
        shutil.rmtree(pm_tmp, ignore_errors=True)
    pm_tmp.mkdir(parents=True, exist_ok=True)
    try:
        run(
            [
                str(PMTILES_BIN),
                "convert",
                f"--tmpdir={pm_tmp}",
                str(mbtiles),
                str(pmtiles),
            ],
            env,
        )
        run([str(PMTILES_BIN), "verify", str(pmtiles)], env)
        run([str(PMTILES_BIN), "show", str(pmtiles)], env)
    finally:
        shutil.rmtree(pm_tmp, ignore_errors=True)


def parse_bbox(s: str) -> tuple[float, float, float, float]:
    # west,south,east,north
    a = [float(x.strip()) for x in s.split(",")]
    if len(a) != 4:
        raise ValueError("bbox=west,south,east,north")
    return a[0], a[1], a[2], a[3]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", default="2019")
    ap.add_argument("--source-dir", default="")
    ap.add_argument("--bbox", default="", help="west,south,east,north WGS84; 없으면 연도 전체")
    ap.add_argument("--out", default="")
    ap.add_argument("--work", default="")
    ap.add_argument("--zmin", type=int, default=6)
    ap.add_argument("--zmax", type=int, default=19)
    ap.add_argument("--processes", type=int, default=2)
    ap.add_argument("--min-bytes", type=int, default=3000, help="이보다 작은 JPEG는 PMTiles에 넣지 않음")
    ap.add_argument("--skip-warp", action="store_true", help="work/mosaic_3857.vrt 재사용")
    ap.add_argument("--skip-tiles", action="store_true", help="work/tiles_staging 재사용")
    args = ap.parse_args()

    if not PMTILES_BIN.exists():
        log(f"pmtiles 없음: {PMTILES_BIN}")
        return 1

    year = args.year
    src = Path(args.source_dir) if args.source_dir else SERIES_ROOT / year
    if not src.is_dir():
        log(f"원본 없음: {src}")
        return 1

    bbox = parse_bbox(args.bbox) if args.bbox.strip() else None
    work = Path(args.work) if args.work else WORK_ROOT / f"{year}_{'bbox' if bbox else 'full'}"
    work.mkdir(parents=True, exist_ok=True)

    # 서비스 경로: tiles_jpg/{id}.pmtiles (XYZ 폴더와 배타·폴백)
    tiles_jpg = DATA_ROOT / "tiles_jpg"
    tiles_jpg.mkdir(parents=True, exist_ok=True)

    env = qgis_env()
    mosaic = work / "mosaic_3857.vrt"
    tiles = work / "tiles_staging"
    selected: dict[str, list[Path]] | None = None

    if not args.skip_warp:
        selected = select_tifs(src, year, bbox)
        for crs, files in selected.items():
            log(f"{crs}: {len(files)} TIF")
        if not selected:
            log("선택된 TIF 없음")
            return 1
    elif not mosaic.exists():
        log(f"--skip-warp 인데 mosaic 없음: {mosaic}")
        return 1
    else:
        log(f"reuse mosaic {mosaic}")

    # 산출명: 실제 사용 CRS (경산 2013=5186 등)
    if selected:
        primary_crs = max(selected.items(), key=lambda kv: len(kv[1]))[0]
        epsg = primary_crs.replace("EPSG:", "")
    else:
        epsg = "5186" if year == "2012" else "5187"
    name = f"satellite_{year}_{epsg}"
    if bbox:
        name = f"{name}_seam"
    out = Path(args.out) if args.out else tiles_jpg / f"{name}.pmtiles"

    log(f"year={year} src={src}")
    log(f"bbox={bbox or 'FULL'}")
    log(f"work={work}")
    log(f"out={out}")

    if not args.skip_warp:
        assert selected is not None
        te = bbox_3857(bbox) if bbox else None
        mosaic = warp_mixed(work, selected, te, env)

    if not args.skip_tiles:
        tile_xyz(mosaic, tiles, args.zmin, args.zmax, args.processes, env)
    elif not tiles.exists():
        log(f"--skip-tiles 인데 staging 없음: {tiles}")
        return 1
    else:
        log(f"reuse tiles {tiles}")

    mb = work / f"{name}.mbtiles"
    pack_pmtiles(tiles, mb, out, args.zmin, args.zmax, args.min_bytes)
    log(f"DONE {out} ({out.stat().st_size/1e9:.2f} GB)")
    log("보기: pmtiles.io 에 드래그 또는")
    log(f'  {PMTILES_BIN} serve {out.parent}')
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
