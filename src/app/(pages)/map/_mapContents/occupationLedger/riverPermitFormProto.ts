/**
 * 하천점용 양식 — 추가속성 1건 틀 + 옛 JSON 프로토타입 키 정리.
 * 변동·조건 1:N 은 자식 테이블(occupationLedgerBinding.changeTable/conditionTable).
 */

import type { LayerExtraEditorItem } from '../../_mapComponents/layerExtra/LayerExtraFieldsEditor';

/** 예전 프로토타입이 extra 에 넣던 예약 키 — 조회·저장 시 숨기고 제거 */
export const RIVER_PERMIT_CHANGE_EXTRA_KEY = '__proto_river_changes';
export const RIVER_PERMIT_CONDITION_EXTRA_KEY = '__proto_river_conditions';

const RESERVED_EXTRA_KEYS = new Set([
  RIVER_PERMIT_CHANGE_EXTRA_KEY.toLowerCase(),
  RIVER_PERMIT_CONDITION_EXTRA_KEY.toLowerCase(),
]);

/** 양식 상단·서명란 — 1건짜리 하천 전용 (추가속성) */
export const RIVER_PERMIT_EXTRA_PRESETS: ReadonlyArray<{ fieldName: string; dataType: string }> = [
  { fieldName: '하천명칭', dataType: 'text' },
  { fieldName: '하천등급', dataType: 'text' },
  { fieldName: '생년월일(법인등록번호)', dataType: 'text' },
  { fieldName: '전화번호', dataType: 'text' },
  { fieldName: '점용료', dataType: 'text' },
  { fieldName: '부과일', dataType: 'date' },
  { fieldName: '징수일', dataType: 'date' },
  { fieldName: '복구검사일', dataType: 'date' },
  { fieldName: '현지조사자', dataType: 'text' },
  { fieldName: '확인자', dataType: 'text' },
  { fieldName: '감독자', dataType: 'text' },
  { fieldName: '복구검사자', dataType: 'text' },
];

export type RiverPermitChangeRow = {
  id: string;
  date: string;
  category: string;
  content: string;
};

export type RiverPermitConditionRow = {
  id: string;
  condition: string;
  status: string;
};

export function isRiverPermitExtraSerEng(serEng: string | undefined | null): boolean {
  return String(serEng ?? '').trim() === 'waterOccupationLedger';
}

/** @deprecated 이름 호환 — isRiverPermitExtraSerEng 와 동일 */
export function isRiverPermitProtoSerEng(serEng: string | undefined | null): boolean {
  return isRiverPermitExtraSerEng(serEng);
}

export function isRiverPermitReservedExtraKey(fieldName: string): boolean {
  return RESERVED_EXTRA_KEYS.has(String(fieldName ?? '').trim().toLowerCase());
}

function newRowId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `r${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createEmptyChangeRow(): RiverPermitChangeRow {
  return { id: newRowId(), date: '', category: '', content: '' };
}

export function createEmptyConditionRow(): RiverPermitConditionRow {
  return { id: newRowId(), condition: '', status: '' };
}

export function changeRowsFromItems(
  items: Array<{ date?: string; category?: string; content?: string }>
): RiverPermitChangeRow[] {
  return items.map((it, idx) => ({
    id: `chg_${idx + 1}_${newRowId()}`,
    date: String(it.date ?? '').trim(),
    category: String(it.category ?? '').trim(),
    content: String(it.content ?? '').trim(),
  }));
}

export function conditionRowsFromItems(
  items: Array<{ condition?: string; status?: string }>
): RiverPermitConditionRow[] {
  return items.map((it, idx) => ({
    id: `cnd_${idx + 1}_${newRowId()}`,
    condition: String(it.condition ?? '').trim(),
    status: String(it.status ?? '').trim(),
  }));
}

function parseJsonArray(raw: string): unknown[] {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  try {
    const parsed = JSON.parse(s) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 옛 JSON 프로토타입 → 행 (자식 표가 비어 있을 때 이관용) */
export function parseLegacyChangeRowsFromExtra(raw: string): RiverPermitChangeRow[] {
  return parseJsonArray(raw).map((item, idx) => {
    const rec =
      item && typeof item === 'object' && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : {};
    return {
      id: String(rec.id ?? '').trim() || `chg_legacy_${idx + 1}`,
      date: String(rec.date ?? '').trim(),
      category: String(rec.category ?? '').trim(),
      content: String(rec.content ?? '').trim(),
    };
  });
}

export function parseLegacyConditionRowsFromExtra(raw: string): RiverPermitConditionRow[] {
  return parseJsonArray(raw).map((item, idx) => {
    const rec =
      item && typeof item === 'object' && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : {};
    return {
      id: String(rec.id ?? '').trim() || `cnd_legacy_${idx + 1}`,
      condition: String(rec.condition ?? '').trim(),
      status: String(rec.status ?? '').trim(),
    };
  });
}

/** 추가속성에서 예약 키 분리·제거 */
export function stripRiverPermitReservedExtra(fields: LayerExtraEditorItem[]): {
  visibleExtras: LayerExtraEditorItem[];
  legacyChanges: RiverPermitChangeRow[];
  legacyConditions: RiverPermitConditionRow[];
} {
  const visibleExtras: LayerExtraEditorItem[] = [];
  let legacyChanges: RiverPermitChangeRow[] = [];
  let legacyConditions: RiverPermitConditionRow[] = [];

  for (const it of fields) {
    const name = String(it.fieldName ?? '').trim();
    const key = name.toLowerCase();
    if (key === RIVER_PERMIT_CHANGE_EXTRA_KEY.toLowerCase()) {
      legacyChanges = parseLegacyChangeRowsFromExtra(String(it.value ?? ''));
      continue;
    }
    if (key === RIVER_PERMIT_CONDITION_EXTRA_KEY.toLowerCase()) {
      legacyConditions = parseLegacyConditionRowsFromExtra(String(it.value ?? ''));
      continue;
    }
    visibleExtras.push(it);
  }

  return { visibleExtras, legacyChanges, legacyConditions };
}

/** 양식용 1건 칸이 없으면 틀만 앞에 채움 */
export function mergeRiverPermitExtraPresets(items: LayerExtraEditorItem[]): LayerExtraEditorItem[] {
  const byName = new Map(
    items
      .filter((it) => !isRiverPermitReservedExtraKey(it.fieldName))
      .map((it) => [String(it.fieldName).trim().toLowerCase(), it] as const)
  );

  const merged: LayerExtraEditorItem[] = [];
  let order = 1;
  for (const preset of RIVER_PERMIT_EXTRA_PRESETS) {
    const key = preset.fieldName.toLowerCase();
    const existing = byName.get(key);
    if (existing) {
      merged.push({
        ...existing,
        dataType: String(existing.dataType || preset.dataType).trim() || preset.dataType,
        sortOrder: order++,
      });
      byName.delete(key);
    } else {
      merged.push({
        fieldName: preset.fieldName,
        dataType: preset.dataType,
        value: '',
        sortOrder: order++,
      });
    }
  }
  for (const it of byName.values()) {
    merged.push({ ...it, sortOrder: order++ });
  }
  return merged;
}
