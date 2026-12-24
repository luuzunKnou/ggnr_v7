"""
이음새 패치 staging → 로컬 XYZ만 안전 반영 (G: 미터치).

- 유효 타일(size >= MIN_BYTES): E: DEST 에 덮어쓰기
- 검정/빈 타일(size < MIN_BYTES): E: 에서 삭제 (이전에 잘못 덮인 검정 제거)
"""
from __future__ import annotations

import sys
from pathlib import Path

STAGING = Path(r"E:\temp\ortho_seam_patch_2019\tiles_staging")
DEST = Path(r"E:\안동 정사영상\tiles_jpg\satellite_2019_5187")
MIN_BYTES = 3000


def log(msg: str) -> None:
    print(f"[safe-merge-local] {msg}", flush=True)


def main() -> int:
    if not STAGING.is_dir():
        log(f"staging missing: {STAGING}")
        return 1
    if not DEST.is_dir():
        log(f"dest missing: {DEST}")
        return 1

    wrote = deleted = skipped_missing = 0
    for f in STAGING.rglob("*.jpg"):
        rel = f.relative_to(STAGING)
        # expect z/x/y.jpg
        parts = rel.parts
        if len(parts) != 3:
            continue
        target = DEST.joinpath(*parts)
        sz = f.stat().st_size
        if sz >= MIN_BYTES:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(f.read_bytes())
            wrote += 1
            if wrote % 5000 == 0:
                log(f"wrote {wrote}...")
        else:
            if target.exists():
                target.unlink()
                deleted += 1
                if deleted % 2000 == 0:
                    log(f"deleted black {deleted}...")
            else:
                skipped_missing += 1

    log(f"DONE wrote_ok={wrote} deleted_black={deleted} black_already_absent={skipped_missing}")
    log(f"DEST={DEST} (G: untouched)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
