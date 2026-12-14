"""
2019 정사 이음새(세로 검정띠) 부분 재타일 → 기존 tiles_jpg 에 덮어쓰기.

- 원본: NAS 2019 TIF (0003=EPSG:5187, 0004=EPSG:5186)
- 이음새 lon 부근만 warp/타일 (전체 재변환 아님)
- srcnodata=0 으로 검정 여백이 이웃을 덮지 않게 함
- 결과는 DEST XYZ 트리에 merge (폴더 통째 삭제 없음)

사용 (QGIS python):
  "C:\\Program Files\\QGIS 3.36.1\\bin\\python-qgis.bat" scripts/ortho-patch-2019-seam.py
"""
from __future__ import annotations

import math
import os
import struct
import subprocess
import sys
import time
from pathlib import Path

from pyproj import Transformer

# --- paths ---
SRC = Path(r"\\192.168.127.14\ftp_안동시\2011~2023 시계열 항공영상 (국토지리정보원, 안동시, 25cm)\2019")
DEST = Path(r"E:\안동 정사영상\tiles_jpg\satellite_2019_5187")
WORK = Path(r"E:\temp\ortho_seam_patch_2019")

QGIS_BIN = Path(r"C:\Program Files\QGIS 3.36.1\bin")
GDALWARP = QGIS_BIN / "gdalwarp.exe"
GDALBUILDVRT = QGIS_BIN / "gdalbuildvrt.exe"
GDALINFO = QGIS_BIN / "gdalinfo.exe"

# seam strip (WGS84). 0003 east ~128.751 / 0004 west ~128.74
BBOX = dict(west=128.720, east=128.780, south=36.400, north=36.820)
ZMIN, ZMAX = 6, 19
JPEG_Q = 85
TILE_SIZE = 512
PROCESSES = 2


def log(msg: str) -> None:
    print(f"[seam-patch] {msg}", flush=True)


def tiff_size(path: Path) -> tuple[int, int] | None:
    with path.open("rb") as f:
        endian = f.read(2)
        if endian == b"II":
            fmt = "<"
        elif endian == b"MM":
            fmt = ">"
        else:
            return None
        ver = struct.unpack(fmt + "H", f.read(2))[0]
        if ver != 42:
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
        if w and h:
            return int(w), int(h)
    return None


def extent_from_tfw(tif: Path) -> tuple[float, float, float, float] | None:
    tfw = tif.with_suffix(".tfw")
    if not tfw.exists():
        return None
    a = [float(x) for x in tfw.read_text(encoding="utf-8", errors="ignore").split()]
    if len(a) < 6:
        return None
    px, py, cx, cy = a[0], a[3], a[4], a[5]
    wh = tiff_size(tif)
    if not wh:
        return None
    w, h = wh
    minx = cx - px / 2
    maxy = cy - py / 2
    maxx = minx + w * px
    miny = maxy + h * py
    if miny > maxy:
        miny, maxy = maxy, miny
    return minx, miny, maxx, maxy


def file_crs(name: str) -> str:
    return "EPSG:5186" if "_0004_" in name else "EPSG:5187"


def intersects_wgs(
    ext: tuple[float, float, float, float],
    crs: str,
    bbox: dict[str, float],
    transformers: dict[str, Transformer],
) -> bool:
    minx, miny, maxx, maxy = ext
    t = transformers[crs]
    corners = [
        t.transform(minx, miny),
        t.transform(minx, maxy),
        t.transform(maxx, miny),
        t.transform(maxx, maxy),
    ]
    lons = [c[0] for c in corners]
    lats = [c[1] for c in corners]
    return not (
        max(lons) < bbox["west"]
        or min(lons) > bbox["east"]
        or max(lats) < bbox["south"]
        or min(lats) > bbox["north"]
    )


def bbox_to_3857(bbox: dict[str, float]) -> tuple[float, float, float, float]:
    t = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
    x0, y0 = t.transform(bbox["west"], bbox["south"])
    x1, y1 = t.transform(bbox["east"], bbox["north"])
    return min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)


def run(cmd: list[str], env: dict[str, str]) -> None:
    log("RUN " + " ".join(cmd[:8]) + (" ..." if len(cmd) > 8 else ""))
    p = subprocess.run(cmd, env=env)
    if p.returncode != 0:
        raise RuntimeError(f"exit={p.returncode}: {' '.join(cmd[:6])}")


def merge_tiles(src_root: Path, dest_root: Path, min_bytes: int = 3000) -> tuple[int, int]:
    """유효 타일만 덮어쓰고, 검정(tiny) 타일은 dest에서 삭제. (G: 등 다른 경로는 호출측에서 넣지 말 것)"""
    wrote = deleted = 0
    for zdir in src_root.iterdir():
        if not zdir.is_dir() or not zdir.name.isdigit():
            continue
        for xdir in zdir.iterdir():
            if not xdir.is_dir() or not xdir.name.isdigit():
                continue
            out_x = dest_root / zdir.name / xdir.name
            for f in xdir.glob("*.jpg"):
                target = out_x / f.name
                sz = f.stat().st_size
                if sz >= min_bytes:
                    out_x.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(f.read_bytes())
                    wrote += 1
                    if wrote % 2000 == 0:
                        log(f"merged ok {wrote}...")
                elif target.exists():
                    target.unlink()
                    deleted += 1
    return wrote, deleted


def main() -> int:
    if not SRC.exists():
        log(f"SRC missing: {SRC}")
        return 1
    if not DEST.exists():
        log(f"DEST missing: {DEST}")
        return 1
    if not GDALWARP.exists():
        log(f"gdalwarp missing: {GDALWARP}")
        return 1

    WORK.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["PATH"] = str(QGIS_BIN) + os.pathsep + env.get("PATH", "")
    gdal_data = Path(r"C:\Program Files\QGIS 3.36.1\apps\gdal\share\gdal")
    proj_lib = Path(r"C:\Program Files\QGIS 3.36.1\share\proj")
    if gdal_data.exists():
        env["GDAL_DATA"] = str(gdal_data)
    if proj_lib.exists():
        env["PROJ_LIB"] = str(proj_lib)
        env["PROJ_DATA"] = str(proj_lib)

    transformers = {
        "EPSG:5186": Transformer.from_crs("EPSG:5186", "EPSG:4326", always_xy=True),
        "EPSG:5187": Transformer.from_crs("EPSG:5187", "EPSG:4326", always_xy=True),
    }

    log(f"bbox={BBOX}")
    selected: dict[str, list[Path]] = {"EPSG:5186": [], "EPSG:5187": []}
    for tif in sorted(SRC.glob("*.tif")):
        crs = file_crs(tif.name)
        ext = extent_from_tfw(tif)
        if not ext:
            continue
        if intersects_wgs(ext, crs, BBOX, transformers):
            selected[crs].append(tif)

    for crs, files in selected.items():
        log(f"{crs}: {len(files)} TIF")
    if not any(selected.values()):
        log("no TIFs in bbox")
        return 1

    te = bbox_to_3857(BBOX)
    log(f"te_3857={te}")

    warp_parts: list[tuple[float, str, Path]] = []  # (westX, crs, path)
    for crs, files in selected.items():
        if not files:
            continue
        tag = crs.replace("EPSG:", "")
        list_path = WORK / f"input_{tag}.txt"
        list_path.write_text("\n".join(str(p) for p in files) + "\n", encoding="utf-8")
        part_vrt = WORK / f"part_{tag}.vrt"
        part_warp = WORK / f"warp_{tag}_3857.tif"

        run(
            [
                str(GDALBUILDVRT),
                "-overwrite",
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
        t0 = time.time()
        run(
            [
                str(GDALWARP),
                "-overwrite",
                "-of",
                "GTiff",
                "-s_srs",
                crs,
                "-t_srs",
                "EPSG:3857",
                "-te",
                str(te[0]),
                str(te[1]),
                str(te[2]),
                str(te[3]),
                "-te_srs",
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
                str(part_vrt),
                str(part_warp),
            ],
            env,
        )
        log(
            f"warp {crs} done in {time.time() - t0:.0f}s -> {part_warp} "
            f"({part_warp.stat().st_size / 1e9:.2f} GB)"
        )

        west_x = te[0]
        try:
            import json

            gi = subprocess.run(
                [str(GDALINFO), "-json", str(part_warp)],
                capture_output=True,
                env=env,
            )
            if gi.returncode == 0:
                j = json.loads(gi.stdout.decode("utf-8", errors="replace"))
                xs: list[float] = []
                for k in ("upperLeft", "lowerLeft"):
                    c = (j.get("cornerCoordinates") or {}).get(k)
                    if c:
                        xs.append(float(c[0]))
                if xs:
                    west_x = min(xs)
        except Exception as e:
            log(f"westX fallback: {e}")
        warp_parts.append((west_x, crs, part_warp))

    # 동쪽(서쪽 끝 X 큼) → 서쪽 순 — 이음새에서 서쪽이 마지막에 덮음
    warp_parts.sort(key=lambda t: t[0], reverse=True)
    log(
        "mosaic order east→west: "
        + " → ".join(f"{c} westX={wx:.1f}" for wx, c, _ in warp_parts)
    )

    mosaic_list = WORK / "input_3857.txt"
    mosaic_vrt = WORK / "mosaic_3857.vrt"
    mosaic_list.write_text(
        "\n".join(str(p) for _, _, p in warp_parts) + "\n", encoding="utf-8"
    )
    run(
        [
            str(GDALBUILDVRT),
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

    tiles_out = WORK / "tiles_staging"
    if tiles_out.exists():
        import shutil

        shutil.rmtree(tiles_out)
    tiles_out.mkdir(parents=True)

    # QGIS gdal2tiles 는 JPEG tiledriver 미지원 → 프로젝트 conda GDAL 사용
    py_proj = Path(r"D:\workspace\ggnr_v7\python\env\python.exe")
    env_tiles = env.copy()
    conda_bin = Path(r"D:\workspace\ggnr_v7\python\env\Library\bin")
    conda_scripts = Path(r"D:\workspace\ggnr_v7\python\env\Scripts")
    env_tiles["PATH"] = (
        str(conda_bin)
        + os.pathsep
        + str(conda_scripts)
        + os.pathsep
        + env_tiles.get("PATH", "")
    )
    proj_db = Path(r"D:\workspace\ggnr_v7\python\env\Library\share\proj")
    gdal_data_conda = Path(r"D:\workspace\ggnr_v7\python\env\Library\share\gdal")
    if proj_db.exists():
        env_tiles["PROJ_LIB"] = str(proj_db)
        env_tiles["PROJ_DATA"] = str(proj_db)
    if gdal_data_conda.exists():
        env_tiles["GDAL_DATA"] = str(gdal_data_conda)

    t0 = time.time()
    run(
        [
            str(py_proj),
            "-m",
            "osgeo_utils.gdal2tiles",
            "--profile=mercator",
            "--xyz",
            f"--tilesize={TILE_SIZE}",
            f"--zoom={ZMIN}-{ZMAX}",
            "--webviewer=none",
            "--tiledriver=JPEG",
            f"--jpeg-quality={JPEG_Q}",
            f"--processes={PROCESSES}",
            str(mosaic_vrt),
            str(tiles_out),
        ],
        env_tiles,
    )
    log(f"gdal2tiles done in {time.time() - t0:.0f}s")

    wrote, deleted = merge_tiles(tiles_out, DEST)
    log(f"DONE wrote_ok={wrote} deleted_black={deleted} into {DEST} (do not copy to G: blindly)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
