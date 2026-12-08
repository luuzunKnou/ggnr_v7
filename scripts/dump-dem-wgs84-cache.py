"""dem_wgs84.tif → dem_wgs84.f32 + dem_wgs84.meta.json"""
from __future__ import annotations

import json
import sys

from osgeo import gdal

gdal.UseExceptions()


def main() -> int:
    if len(sys.argv) < 5:
        print("usage: dump-dem-wgs84-cache.py <tif> <meta.json> <out.f32> <name>", file=sys.stderr)
        return 2
    path, meta_out, f32_out, name = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    ds = gdal.Open(path)
    band = ds.GetRasterBand(1)
    w, h = ds.RasterXSize, ds.RasterYSize
    gt = ds.GetGeoTransform()
    arr = band.ReadAsArray().astype("float32")
    nd = band.GetNoDataValue()
    arr.tofile(f32_out)
    west = float(gt[0])
    north = float(gt[3])
    xres = float(gt[1])
    yres = float(gt[5])
    east = west + w * xres
    south = north + h * yres
    mn, mx = band.ComputeRasterMinMax(True)
    meta = {
        "name": name,
        "west": west,
        "south": min(south, north),
        "east": east,
        "north": max(south, north),
        "width": int(w),
        "height": int(h),
        "xRes": xres,
        "yRes": yres,
        "nodata": None if nd is None else float(nd),
        "elevationMin": float(mn),
        "elevationMax": float(mx),
    }
    with open(meta_out, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)
    print("ok", w, h)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
