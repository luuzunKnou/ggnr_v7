"""
XYZ (z/x/y.jpg) directory -> MBTiles (TMS row).
Optional: --zmin/--zmax and optional bbox in tile coords at --bbox-zoom.
"""
from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


def xyz_to_tms_y(z: int, y: int) -> int:
    return (1 << z) - 1 - y


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("xyz_dir")
    ap.add_argument("out_mbtiles")
    ap.add_argument("--zmin", type=int, default=0)
    ap.add_argument("--zmax", type=int, default=22)
    ap.add_argument("--tile-size", type=int, default=512)
    ap.add_argument("--format", default="jpg", choices=["jpg", "jpeg", "png", "webp"])
    # limit to x/y range at a reference zoom (XYZ), applied to all zooms by scaling
    ap.add_argument("--xmin", type=int, default=None)
    ap.add_argument("--xmax", type=int, default=None)
    ap.add_argument("--ymin", type=int, default=None)
    ap.add_argument("--ymax", type=int, default=None)
    ap.add_argument("--bbox-zoom", type=int, default=None, help="zoom of xmin..ymax")
    # 네트워크 드라이브(SMB)는 순차 읽기가 매우 느림 → 동시 읽기
    ap.add_argument("--workers", type=int, default=1)
    args = ap.parse_args()

    root = Path(args.xyz_dir)
    out = Path(args.out_mbtiles)
    if out.exists():
        out.unlink()

    fmt = "jpg" if args.format == "jpeg" else args.format
    ext = f".{fmt}" if fmt != "jpg" else ".jpg"
    # also accept .jpeg
    exts = {".jpg", ".jpeg"} if fmt == "jpg" else {ext}

    con = sqlite3.connect(str(out))
    cur = con.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode=OFF;
        PRAGMA synchronous=OFF;
        CREATE TABLE metadata (name text, value text);
        CREATE TABLE tiles (
          zoom_level integer,
          tile_column integer,
          tile_row integer,
          tile_data blob
        );
        CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
        """
    )

    def in_bbox(z: int, x: int, y: int) -> bool:
        if args.bbox_zoom is None or args.xmin is None:
            return True
        bz = args.bbox_zoom
        if z == bz:
            return args.xmin <= x <= args.xmax and args.ymin <= y <= args.ymax
        if z > bz:
            scale = 1 << (z - bz)
            return (
                args.xmin * scale <= x <= (args.xmax + 1) * scale - 1
                and args.ymin * scale <= y <= (args.ymax + 1) * scale - 1
            )
        # coarser zoom: include parent tiles that cover the bbox
        scale = 1 << (bz - z)
        px0, px1 = args.xmin // scale, args.xmax // scale
        py0, py1 = args.ymin // scale, args.ymax // scale
        return px0 <= x <= px1 and py0 <= y <= py1

    def iter_x_dirs():
        for z_dir in sorted(root.iterdir(), key=lambda p: int(p.name) if p.name.isdigit() else 999):
            if not z_dir.is_dir() or not z_dir.name.isdigit():
                continue
            z = int(z_dir.name)
            if z < args.zmin or z > args.zmax:
                continue
            for x_dir in z_dir.iterdir():
                if x_dir.is_dir() and x_dir.name.isdigit():
                    yield z, int(x_dir.name), x_dir

    def read_x_dir(item):
        z, x, x_dir = item
        out_rows = []
        for f in x_dir.iterdir():
            if f.suffix.lower() not in exts or not f.stem.isdigit():
                continue
            y = int(f.stem)
            if not in_bbox(z, x, y):
                continue
            out_rows.append((z, x, y, f.read_bytes()))
        return out_rows

    n = 0
    bytes_sum = 0
    zmin_seen = None
    zmax_seen = None
    next_report = 2000
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for rows in pool.map(read_x_dir, iter_x_dirs()):
            for z, x, y, data in rows:
                cur.execute(
                    "INSERT OR REPLACE INTO tiles VALUES (?,?,?,?)",
                    (z, x, xyz_to_tms_y(z, y), data),
                )
                n += 1
                bytes_sum += len(data)
                zmin_seen = z if zmin_seen is None else min(zmin_seen, z)
                zmax_seen = z if zmax_seen is None else max(zmax_seen, z)
            if n >= next_report:
                con.commit()
                print(f"... {n} tiles", flush=True)
                next_report = n + 2000

    if n == 0:
        print("no tiles matched", file=sys.stderr)
        con.close()
        if out.exists():
            out.unlink()
        return 1

    meta = {
        "name": out.stem,
        "format": fmt,
        "type": "overlay",
        "version": "1.1",
        "description": f"from {root}",
        "minzoom": str(zmin_seen),
        "maxzoom": str(zmax_seen),
        "tilesize": str(args.tile_size),
        # scheme noted for readers; pmtiles convert expects standard MBTiles TMS
        "scheme": "tms",
    }
    cur.executemany("INSERT INTO metadata VALUES (?,?)", list(meta.items()))
    con.commit()
    con.close()
    print(
        f"wrote {out} tiles={n} bytes={bytes_sum} z={zmin_seen}-{zmax_seen} tilesize={args.tile_size}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
