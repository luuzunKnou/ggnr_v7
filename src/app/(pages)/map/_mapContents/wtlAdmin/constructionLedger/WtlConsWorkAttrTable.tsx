'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { call } from '@/lib/api'
import { getConsLedgerVariant, type ConsLedgerKind } from '@/lib/consLedgerVariant'
import { useSerWriteAccess } from '@/hooks/useSerWriteAccess'
import { cn } from '@/lib/utils'
import {
  getDefineFieldDisplayLabel,
  isDefineFieldFlagTrue,
  selectDefineLayerDetailFields,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
import { WTL_CONS_FIELD_LABEL, type WtlConsWork } from './wtlConsUtils'

/** DB 컬럼명 → 공사 행 값 */
const WORK_FIELD_VALUE: Record<string, (work: WtlConsWork) => string> = {
  cons_code: (w) => w.consCode,
  cons_name: (w) => w.name,
  cons_locat: (w) => w.location,
  cons_volum: (w) => w.volume,
  amount_pre: (w) => w.amountPre,
  amount_var: (w) => w.amountVar,
  amount_cha: (w) => w.amountCha,
  amount_aft: (w) => w.amountAft,
  cont_date: (w) => w.contDate,
  start_date: (w) => w.startDate,
  done_date: (w) => w.doneDate,
  sdone_date: (w) => w.sdoneDate,
  busin_name: (w) => w.company,
  ceo_name: (w) => w.ceo,
  busin_addr: (w) => w.companyAddr,
  busin_phon: (w) => w.companyPhone,
  direct_pos: (w) => w.directorPos,
  direct_nam: (w) => w.directorName,
  reason: (w) => w.reason,
  descript: (w) => w.descript,
}

const SKIP_DETAIL_NAMES = new Set(['ogc_fid', 'gid', 'id', 'geom'])

/** 레이어 속성 모달과 동일 — 최대길이 100 이상이면 한 줄 전체 */
const FULL_WIDTH_MAX_LENGTH = 100

type AttrItem = { name: string; label: string; value: string; maxLength: number }

type LayoutBlock =
  | { type: 'row'; item: AttrItem }
  | { type: 'pair'; left: AttrItem; right: AttrItem }

function parseFieldMaxLength(raw: unknown): number {
  const n = parseInt(String(raw ?? '').trim(), 10)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function displayOrDash(value: string | undefined | null): string {
  const s = String(value ?? '').trim()
  return s || '—'
}

function isFieldEditable(field: DefineFieldLike): boolean {
  const name = String(field.define_field_name ?? '').trim()
  if (!name || SKIP_DETAIL_NAMES.has(name.toLowerCase())) return false
  if (!WORK_FIELD_VALUE[name]) return false
  if (
    isDefineFieldFlagTrue(
      (field as DefineFieldLike & { define_field_is_key?: unknown }).define_field_is_key
    )
  ) {
    return false
  }
  if (
    isDefineFieldFlagTrue(
      (field as DefineFieldLike & { define_field_read_only?: unknown })
        .define_field_read_only
    )
  ) {
    return false
  }
  return true
}

export function workToHistoryRecord(work: WtlConsWork): Record<string, unknown> {
  return {
    cons_code: work.consCode,
    cons_name: work.name,
    cons_locat: work.location,
    cons_volum: work.volume,
    amount_pre: work.amountPre,
    amount_var: work.amountVar,
    amount_cha: work.amountCha,
    amount_aft: work.amountAft,
    cont_date: work.contDate,
    start_date: work.startDate,
    done_date: work.doneDate,
    sdone_date: work.sdoneDate,
    busin_name: work.company,
    ceo_name: work.ceo,
    busin_addr: work.companyAddr,
    busin_phon: work.companyPhone,
    direct_pos: work.directorPos,
    direct_nam: work.directorName,
    reason: work.reason,
    descript: work.descript,
  }
}

function applyDraftToWork(
  work: WtlConsWork,
  draft: Record<string, string>
): WtlConsWork {
  const next = { ...work }
  for (const [key, raw] of Object.entries(draft)) {
    const v = String(raw ?? '')
    switch (key) {
      case 'cons_name':
        next.name = v
        break
      case 'cons_locat':
        next.location = v
        break
      case 'cons_volum':
        next.volume = v
        break
      case 'amount_pre':
        next.amountPre = v
        break
      case 'amount_var':
        next.amountVar = v
        break
      case 'amount_cha':
        next.amountCha = v
        break
      case 'amount_aft':
        next.amountAft = v
        break
      case 'cont_date':
        next.contDate = v
        break
      case 'start_date':
        next.startDate = v
        break
      case 'done_date':
        next.doneDate = v
        break
      case 'sdone_date':
        next.sdoneDate = v
        break
      case 'busin_name':
        next.company = v
        break
      case 'ceo_name':
        next.ceo = v
        break
      case 'busin_addr':
        next.companyAddr = v
        break
      case 'busin_phon':
        next.companyPhone = v
        break
      case 'direct_pos':
        next.directorPos = v
        break
      case 'direct_nam':
        next.directorName = v
        break
      case 'reason':
        next.reason = v
        break
      case 'descript':
        next.descript = v
        break
      default:
        break
    }
  }
  return next
}

function AttrRow({
  label,
  value,
  editing,
  fieldName,
  draftValue,
  onDraftChange,
}: {
  label: string
  value: string
  editing?: boolean
  fieldName?: string
  draftValue?: string
  onDraftChange?: (name: string, value: string) => void
}) {
  return (
    <div className="grid grid-cols-[96px_1fr] border-b border-border text-[11px] last:border-b-0">
      <div className="bg-muted/50 px-2 py-1.5 font-medium text-muted-foreground">{label}</div>
      <div className="break-words px-2 py-1.5 text-foreground">
        {editing && fieldName && onDraftChange ? (
          <input
            type="text"
            className="w-full rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            title={label}
            aria-label={label}
            value={draftValue ?? ''}
            onChange={(e) => onDraftChange(fieldName, e.target.value)}
          />
        ) : (
          displayOrDash(value)
        )}
      </div>
    </div>
  )
}

function AttrPairRow({
  leftLabel,
  leftValue,
  rightLabel,
  rightValue,
  editing,
  leftName,
  rightName,
  leftDraft,
  rightDraft,
  onDraftChange,
}: {
  leftLabel: string
  leftValue: string
  rightLabel: string
  rightValue: string
  editing?: boolean
  leftName?: string
  rightName?: string
  leftDraft?: string
  rightDraft?: string
  onDraftChange?: (name: string, value: string) => void
}) {
  return (
    <div className="grid grid-cols-2 border-b border-border text-[11px] last:border-b-0">
      <div className="grid min-w-0 grid-cols-[96px_1fr] border-r border-border">
        <div className="bg-muted/50 px-2 py-1.5 font-medium text-muted-foreground">{leftLabel}</div>
        <div className="break-words px-2 py-1.5 text-foreground">
          {editing && leftName && onDraftChange ? (
            <input
              type="text"
              className="w-full rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              title={leftLabel}
              aria-label={leftLabel}
              value={leftDraft ?? ''}
              onChange={(e) => onDraftChange(leftName, e.target.value)}
            />
          ) : (
            displayOrDash(leftValue)
          )}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-[96px_1fr]">
        <div className="bg-muted/50 px-2 py-1.5 font-medium text-muted-foreground">{rightLabel}</div>
        <div className="break-words px-2 py-1.5 text-foreground">
          {editing && rightName && onDraftChange ? (
            <input
              type="text"
              className="w-full rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              title={rightLabel}
              aria-label={rightLabel}
              value={rightDraft ?? ''}
              onChange={(e) => onDraftChange(rightName, e.target.value)}
            />
          ) : (
            displayOrDash(rightValue)
          )}
        </div>
      </div>
    </div>
  )
}

function toAttrItem(field: DefineFieldLike, work: WtlConsWork): AttrItem | null {
  const name = String(field.define_field_name ?? '').trim()
  if (!name || SKIP_DETAIL_NAMES.has(name.toLowerCase())) return null
  const getter = WORK_FIELD_VALUE[name]
  if (!getter) return null
  return {
    name,
    label: getDefineFieldDisplayLabel(name, field.define_field_kor_name) || name,
    value: getter(work),
    maxLength: parseFieldMaxLength(field.define_field_max_length),
  }
}

/**
 * define 상세 필드(idx 순) → 단건/2열 블록.
 * 레이어 속성 모달과 동일: 최대길이 ≥100 → 한 줄 전체, 아니면 연속 2칸 묶음.
 */
export function buildWorkAttrLayout(fields: DefineFieldLike[], work: WtlConsWork): LayoutBlock[] {
  const items = fields
    .map((f) => toAttrItem(f, work))
    .filter((x): x is AttrItem => Boolean(x))
  const blocks: LayoutBlock[] = []
  let pending: AttrItem | null = null
  const flushPending = () => {
    if (!pending) return
    blocks.push({ type: 'row', item: pending })
    pending = null
  }
  for (const cur of items) {
    if (cur.maxLength >= FULL_WIDTH_MAX_LENGTH) {
      flushPending()
      blocks.push({ type: 'row', item: cur })
      continue
    }
    if (pending) {
      blocks.push({ type: 'pair', left: pending, right: cur })
      pending = null
      continue
    }
    pending = cur
  }
  flushPending()
  return blocks
}

function fallbackItem(
  name: string,
  label: string,
  value: string,
  maxLength = 0
): AttrItem {
  return { name, label, value, maxLength }
}

/** defineLayer 로드 실패 시 — 기존 고정 순서(속성 모달과 비슷한 2열 묶음) */
function fallbackLayout(work: WtlConsWork): LayoutBlock[] {
  const L = WTL_CONS_FIELD_LABEL
  return [
    { type: 'row', item: fallbackItem('cons_name', L.name, work.name, FULL_WIDTH_MAX_LENGTH) },
    { type: 'row', item: fallbackItem('cons_locat', L.location, work.location, FULL_WIDTH_MAX_LENGTH) },
    { type: 'row', item: fallbackItem('cons_volum', L.volume, work.volume, FULL_WIDTH_MAX_LENGTH) },
    {
      type: 'pair',
      left: fallbackItem('amount_pre', L.amountPre, work.amountPre),
      right: fallbackItem('amount_var', L.amountVar, work.amountVar),
    },
    {
      type: 'pair',
      left: fallbackItem('amount_cha', L.amountCha, work.amountCha),
      right: fallbackItem('amount_aft', L.amountAft, work.amountAft),
    },
    {
      type: 'pair',
      left: fallbackItem('cont_date', L.contDate, work.contDate),
      right: fallbackItem('start_date', L.startDate, work.startDate),
    },
    {
      type: 'pair',
      left: fallbackItem('done_date', L.doneDate, work.doneDate),
      right: fallbackItem('sdone_date', L.sdoneDate, work.sdoneDate),
    },
    {
      type: 'pair',
      left: fallbackItem('busin_name', L.company, work.company),
      right: fallbackItem('ceo_name', L.ceo, work.ceo),
    },
    {
      type: 'pair',
      left: fallbackItem('busin_addr', L.companyAddr, work.companyAddr),
      right: fallbackItem('busin_phon', L.companyPhone, work.companyPhone),
    },
    {
      type: 'pair',
      left: fallbackItem('direct_pos', L.directorPos, work.directorPos),
      right: fallbackItem('direct_nam', L.directorName, work.directorName),
    },
    { type: 'row', item: fallbackItem('reason', L.reason, work.reason, FULL_WIDTH_MAX_LENGTH) },
    { type: 'row', item: fallbackItem('descript', L.descript, work.descript, FULL_WIDTH_MAX_LENGTH) },
  ]
}

export function useConsDetailFields(tableName: string) {
  const [fields, setFields] = useState<DefineFieldLike[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const name = tableName.trim()
    if (!name) {
      setFields([])
      setLoading(false)
      return
    }
    setLoading(true)
    void fetch(`/api/config/defineLayer/fields/${encodeURIComponent(name)}`)
      .then((r) => r.json() as Promise<{ success?: boolean; data?: DefineFieldLike[] } | DefineFieldLike[]>)
      .then((body) => {
        if (cancelled) return
        const raw = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : []
        setFields(selectDefineLayerDetailFields(raw))
      })
      .catch(() => {
        if (!cancelled) setFields([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [tableName])

  return { fields, loading }
}

/** 부모(알림설정 옆 등)에 수정 버튼을 둘 때 */
export type WtlConsWorkEditActions = {
  canEdit: boolean
  editing: boolean
  saving: boolean
  beginEdit: () => void
  cancelEdit: () => void
  save: () => void
}

type Props = {
  work: WtlConsWork
  kind?: ConsLedgerKind
  /** 급수구역 등 — 속성 표 위쪽 배치 */
  header?: ReactNode
  /** 저장·되돌리기 후 부모 목록·상세 갱신 */
  onUpdated?: (work: WtlConsWork) => void
  /** define 필드 로드 완료 — 데이터 이력관리 탭용 */
  onFieldsReady?: (fields: DefineFieldLike[]) => void
  /** 수정·저장·취소 핸들 — 부모가 알림설정 옆 등에 배치 */
  onEditActionsChange?: (actions: WtlConsWorkEditActions | null) => void
}

/**
 * 공사정보 속성 표 — defineLayer show_detail·idx·한글명·최대길이 연동.
 * 쓰기 권한 있으면 수정·저장. 칸 배치: 최대길이 ≥100 → 한 줄, 아니면 2칸.
 * 수정 버튼은 부모(알림설정 옆)에서 onEditActionsChange로 배치.
 */
export function WtlConsWorkAttrTable({
  work,
  kind = 'wtl',
  header,
  onUpdated,
  onFieldsReady,
  onEditActionsChange,
}: Props) {
  const variant = getConsLedgerVariant(kind)
  const tableName = variant.mainTable
  const canWrite = useSerWriteAccess(variant.serEng)
  const { fields, loading } = useConsDetailFields(tableName)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  useEffect(() => {
    onFieldsReady?.(fields)
  }, [fields, onFieldsReady])

  useEffect(() => {
    setEditing(false)
    setDraft({})
    setEditError(null)
  }, [work.id, work.consCode])

  const editableNames = useMemo(() => {
    const set = new Set<string>()
    for (const f of fields) {
      if (isFieldEditable(f)) {
        const name = String(f.define_field_name ?? '').trim()
        if (name) set.add(name)
      }
    }
    return set
  }, [fields])

  const blocks = useMemo(() => {
    const fromDefine = buildWorkAttrLayout(fields, work)
    if (fromDefine.length > 0) return fromDefine
    if (loading) return []
    return fallbackLayout(work)
  }, [fields, work, loading])

  const beginEdit = useCallback(() => {
    if (!canWrite) return
    const next: Record<string, string> = {}
    for (const name of editableNames) {
      const getter = WORK_FIELD_VALUE[name]
      next[name] = getter ? getter(work) : ''
    }
    if (Object.keys(next).length === 0) return
    setDraft(next)
    setEditError(null)
    setEditing(true)
  }, [canWrite, editableNames, work])

  const cancelEdit = useCallback(() => {
    setEditing(false)
    setDraft({})
    setEditError(null)
  }, [])

  const onDraftChange = useCallback((name: string, value: string) => {
    setDraft((prev) => ({ ...prev, [name]: value }))
  }, [])

  const handleSave = useCallback(async () => {
    if (!canWrite || !work.consCode.trim()) return
    setSaving(true)
    setEditError(null)
    try {
      const res = await call('', 'POST', {
        service: 'layerRowService',
        action: 'updateTableRowByKey',
        params: {
          table: tableName,
          schema: 'layer',
          keyValue: work.consCode,
          keyField: 'cons_code',
          changes: draft,
          includeHiddenDetail: false,
        },
      })
      const data = res?.data ?? res
      if (data?.error || data?.success === false) {
        setEditError(String(data?.error ?? '수정에 실패했습니다.'))
        return
      }
      const updated = applyDraftToWork(work, draft)
      onUpdated?.(updated)
      setEditing(false)
      setDraft({})
    } catch (e: unknown) {
      setEditError(e instanceof Error ? e.message : '수정에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }, [canWrite, work, tableName, draft, onUpdated])

  const canEdit = canWrite && editableNames.size > 0

  useEffect(() => {
    if (!onEditActionsChange) return
    if (!canEdit) {
      onEditActionsChange(null)
      return
    }
    onEditActionsChange({
      canEdit,
      editing,
      saving,
      beginEdit,
      cancelEdit,
      save: () => {
        void handleSave()
      },
    })
  }, [
    onEditActionsChange,
    canEdit,
    editing,
    saving,
    beginEdit,
    cancelEdit,
    handleSave,
  ])

  useEffect(() => {
    return () => {
      onEditActionsChange?.(null)
    }
  }, [onEditActionsChange])

  return (
    <div className="overflow-hidden rounded border border-border">
      {header}
      {editError ? (
        <p className="border-b border-border px-2 py-1 text-[11px] text-destructive" role="alert">
          {editError}
        </p>
      ) : null}
      {loading && blocks.length === 0 ? (
        <p className="px-2 py-3 text-center text-[11px] text-muted-foreground">속성 불러오는 중…</p>
      ) : (
        blocks.map((block, index) =>
          block.type === 'pair' ? (
            <AttrPairRow
              key={`p-${block.left.name}-${block.right.name}-${index}`}
              leftLabel={block.left.label}
              leftValue={block.left.value}
              rightLabel={block.right.label}
              rightValue={block.right.value}
              editing={editing}
              leftName={editableNames.has(block.left.name) ? block.left.name : undefined}
              rightName={editableNames.has(block.right.name) ? block.right.name : undefined}
              leftDraft={draft[block.left.name]}
              rightDraft={draft[block.right.name]}
              onDraftChange={onDraftChange}
            />
          ) : (
            <AttrRow
              key={`r-${block.item.name}-${index}`}
              label={block.item.label}
              value={block.item.value}
              editing={editing && editableNames.has(block.item.name)}
              fieldName={
                editing && editableNames.has(block.item.name) ? block.item.name : undefined
              }
              draftValue={draft[block.item.name]}
              onDraftChange={onDraftChange}
            />
          )
        )
      )}
      {editing ? (
        <p className={cn('px-2 py-1 text-[10px] text-muted-foreground')}>
          공사코드 등 키·읽기전용 필드는 수정할 수 없습니다.
        </p>
      ) : null}
    </div>
  )
}
