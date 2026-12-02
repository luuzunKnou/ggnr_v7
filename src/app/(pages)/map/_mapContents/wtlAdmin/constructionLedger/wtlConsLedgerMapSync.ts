import { getConsLedgerVariant, type ConsLedgerKind } from '@/lib/consLedgerVariant'

type SetVisible = ((updater: (prev: Set<string>) => Set<string>) => void) | undefined

/** 범례·지도클릭 identify 에 올리는 레이어 — 본표만 (개별은 클릭 모달 제외) */
function visibleWmsIdsForKind(kind: ConsLedgerKind): string[] {
  const id = String(getConsLedgerVariant(kind).mainTable ?? '')
    .trim()
    .toLowerCase()
  return id ? [id] : []
}

/** 패널 종료 시 끌 레이어 — 본표 + 개별(이전에 켜 둔 잔여 포함) */
function clearWmsIdsForKind(kind: ConsLedgerKind): string[] {
  const v = getConsLedgerVariant(kind)
  return [v.mainTable, v.soloTable]
    .map((id) => String(id ?? '').trim().toLowerCase())
    .filter(Boolean)
}

/**
 * 공사대장 메뉴 진입 시 본표 WMS만 표시.
 * 개별(solo)은 identify 쪽에서 제외(레이어선택 모달). 여기서 setState 로 끄지 않음 —
 * visible ↔ 지하시설물 sync 와 싸우면 Maximum update depth 가 난다.
 */
export function ensureWtlConsLedgerWmsLayersVisible(
  kind: ConsLedgerKind,
  setVisibleLayerNames?: SetVisible
): void {
  if (!setVisibleLayerNames) return
  const ids = visibleWmsIdsForKind(kind)
  if (ids.length === 0) return
  setVisibleLayerNames((prev) => {
    let changed = false
    const next = new Set(prev)
    for (const id of ids) {
      if (!next.has(id)) {
        next.add(id)
        changed = true
      }
    }
    return changed ? next : prev
  })
}

/** 패널 종료 시에만 끔. 공사·사업 선택 중에는 호출하지 않음 */
export function clearWtlConsLedgerWmsLayers(
  kind: ConsLedgerKind,
  setVisibleLayerNames?: SetVisible
): void {
  if (!setVisibleLayerNames) return
  const ids = clearWmsIdsForKind(kind)
  if (ids.length === 0) return
  setVisibleLayerNames((prev) => {
    let changed = false
    const next = new Set(prev)
    for (const id of ids) {
      if (next.delete(id)) changed = true
    }
    return changed ? next : prev
  })
}
