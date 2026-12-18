/**
 * 사진(첨부) 없는 관리카드 — 관리번호 폴더에 지도 캡처 위치도 저장
 */
import type MapType from "ol/Map";
import { captureLocationMapWithPoint } from "../../road/roadFrontageBuilding/roadFrontageBuildingLocationCapture";
import {
  RIVER_ILLEGAL_OCCUPATION_FILE_LAYER,
  RIVER_ILLEGAL_OCCUPATION_FILE_SER_ENG,
} from "./riverIllegalOccupationConfig";
import { riverIllegalFileKey, riverIllegalNamedPhotoFile } from "./riverIllegalOccupationFiles";
import type { RiverIllegalOccupationCard } from "./riverIllegalOccupationModel";

export function normalizeRiverIllegalMgmtKey(mgmtNo: string | null | undefined): string {
  return String(mgmtNo ?? "").trim().toUpperCase();
}

export type FillLocationMapProgress = {
  done: number;
  total: number;
  currentMgmtNo: string;
};

export type FillLocationMapResult = {
  ok: number;
  skipNoCoord: number;
  fail: number;
};

type UploadChunked = (args: {
  file: File;
  serEng: string;
  layerSegment: string;
  keyValue: string;
}) => Promise<{ error?: string } | null | undefined>;

function parseLonLat(card: RiverIllegalOccupationCard): { lon: number; lat: number } | null {
  const lon = Number(String(card.lon ?? "").trim());
  const lat = Number(String(card.lat ?? "").trim());
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
  if (lon === 0 && lat === 0) return null;
  return { lon, lat };
}

export function cardsMissingPhotoFolder(
  cards: RiverIllegalOccupationCard[],
  photoKeys: ReadonlySet<string>
): RiverIllegalOccupationCard[] {
  return cards.filter((c) => {
    const key = normalizeRiverIllegalMgmtKey(c.mgmtNo);
    if (!key) return false;
    return !photoKeys.has(key) && !photoKeys.has(key.replace(/_/g, ""));
  });
}

/**
 * 첨부 폴더가 없는 건만 순회 — 좌표 있으면 지도 캡처 → 위치도 업로드(폴더 자동 생성).
 */
export async function fillMissingLocationMaps(opts: {
  cards: RiverIllegalOccupationCard[];
  photoKeys: ReadonlySet<string>;
  map: MapType;
  backgroundId?: string | null;
  uploadChunked: UploadChunked;
  onProgress?: (p: FillLocationMapProgress) => void;
  shouldCancel?: () => boolean;
}): Promise<FillLocationMapResult> {
  const targets = cardsMissingPhotoFolder(opts.cards, opts.photoKeys);
  const result: FillLocationMapResult = { ok: 0, skipNoCoord: 0, fail: 0 };
  const total = targets.length;

  for (let i = 0; i < targets.length; i++) {
    if (opts.shouldCancel?.()) break;
    const card = targets[i]!;
    const mgmtKey = riverIllegalFileKey(card.mgmtNo);
    opts.onProgress?.({
      done: i,
      total,
      currentMgmtNo: mgmtKey || String(card.mgmtNo ?? ""),
    });

    if (!mgmtKey) {
      result.fail += 1;
      continue;
    }
    const lonLat = parseLonLat(card);
    if (!lonLat) {
      result.skipNoCoord += 1;
      continue;
    }

    try {
      const raw = await captureLocationMapWithPoint(
        opts.map,
        lonLat,
        opts.backgroundId ?? undefined
      );
      if (!raw) {
        result.fail += 1;
        continue;
      }
      const named = riverIllegalNamedPhotoFile(raw, mgmtKey, "locationMapUrl");
      const up = await opts.uploadChunked({
        file: named,
        serEng: RIVER_ILLEGAL_OCCUPATION_FILE_SER_ENG,
        layerSegment: RIVER_ILLEGAL_OCCUPATION_FILE_LAYER,
        keyValue: mgmtKey,
      });
      if (up?.error) {
        result.fail += 1;
        continue;
      }
      result.ok += 1;
    } catch {
      result.fail += 1;
    }
  }

  opts.onProgress?.({
    done: total,
    total,
    currentMgmtNo: "",
  });
  return result;
}
