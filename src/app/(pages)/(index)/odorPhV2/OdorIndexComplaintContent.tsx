'use client'

import { useCallback, useEffect, useState } from 'react'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import {
  ensureOdorComplaintHistoriesForStatus,
  type OdorComplaintLinkMock,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { buildOdorComplaintSeedItems } from '@/app/(pages)/(index)/odorPhV2/odorComplaintSeed'
import { getOdorIndexMenuDescription } from '@/app/(pages)/(index)/odorPhV2/odorIndexMenus'
import { OdorComplaintFormModal, type OdorComplaintEditor } from '@/app/(pages)/map/_mapContents/odorComplaintV2/OdorComplaintFormModal'
import { OdorComplaintListPanel } from '@/app/(pages)/map/_mapContents/odorComplaintV2/OdorComplaintListPanel'
import { odorComplaintNumericKey } from '@/app/(pages)/map/_mapContents/odorComplaintV2/odorComplaintConfig'

type Props = {
  sensors?: OdorSensorListItem[]
  onGoActionHistory?: () => void
  /** 통합 현황 «민원 현황»에서 넘어온 민원 — 해당 민원 선택 + 상세 모달 열기 */
  openComplaintSignal?: { id: string; nonce: number } | null
  /** 신호를 처리한 뒤 호출 (재마운트 시 재실행 방지) */
  onOpenComplaintHandled?: () => void
}

/**
 * 콘솔 «민원 관리» — 목록 + 등록/수정 모달 (지도 메뉴와 동일 UX).
 */
export function OdorIndexComplaintContent({
  sensors = [],
  onGoActionHistory,
  openComplaintSignal = null,
  onOpenComplaintHandled,
}: Props) {
  const [items, setItems] = useState<OdorComplaintLinkMock[]>(() => buildOdorComplaintSeedItems())
  const [selectedId, setSelectedId] = useState<string | null>(openComplaintSignal?.id ?? null)
  const [editor, setEditor] = useState<OdorComplaintEditor | null>(
    openComplaintSignal ? { mode: 'edit', id: openComplaintSignal.id } : null
  )
  useEffect(() => {
    if (!openComplaintSignal) return
    setSelectedId(openComplaintSignal.id)
    setEditor({ mode: 'edit', id: openComplaintSignal.id })
    onOpenComplaintHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openComplaintSignal?.nonce])

  const handleSave = useCallback((row: OdorComplaintLinkMock) => {
    const normalized: OdorComplaintLinkMock = {
      ...row,
      histories: ensureOdorComplaintHistoriesForStatus(row.status, row.histories, {
        receivedAt: row.receivedAt,
        seedKey: odorComplaintNumericKey(row.id),
      }),
    }
    setItems((prev) => {
      const idx = prev.findIndex((c) => c.id === normalized.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = normalized
        return next
      }
      return [normalized, ...prev]
    })
    setSelectedId(normalized.id)
    setEditor({ mode: 'edit', id: normalized.id })
  }, [])

  const handleDelete = useCallback((id: string) => {
    setItems((prev) => prev.filter((c) => c.id !== id))
    setSelectedId(null)
    setEditor(null)
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden">
      <p className="shrink-0 text-[12px] text-muted-foreground">
        {getOdorIndexMenuDescription('complaintManage')}
      </p>
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-card">
        <OdorComplaintListPanel
          items={items}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id)
            setEditor({ mode: 'edit', id })
          }}
          onAdd={() => {
            setSelectedId(null)
            setEditor({ mode: 'create' })
          }}
        />
      </div>

      <OdorComplaintFormModal
        editor={editor}
        items={items}
        sensors={sensors}
        onClose={() => setEditor(null)}
        onSave={handleSave}
        onDelete={handleDelete}
        onGoActionHistory={onGoActionHistory}
      />
    </div>
  )
}
