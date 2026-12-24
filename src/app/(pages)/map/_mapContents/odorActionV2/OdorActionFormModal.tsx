'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ensureOdorComplaintHistoriesForStatus,
  type OdorComplaintHistoryMock,
  type OdorComplaintLinkMock,
  type OdorComplaintStatus,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { useOdorComplaintActionStore } from './odorComplaintActionStore'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import { MapFloatingPanel } from '@/app/(pages)/map/_mapComponents/MapFloatingPanel'
import {
  COMPLAINT_DETAIL_PANEL_DEFAULT_TOP,
  COMPLAINT_DETAIL_PANEL_MAX_HEIGHT,
  COMPLAINT_DETAIL_PANEL_WIDTH,
} from '@/app/(pages)/map/_mapComponents/complaint/complaintPanelLayout'
import { HistoryList } from '@/app/(pages)/map/_mapComponents/complaint/history-list'
import { FileList } from '@/app/(pages)/map/_mapComponents/complaint/file-list'
import type { CompdUI } from '@/app/(pages)/map/_mapComponents/complaint/types'
import type { HistoryAddFormData } from '@/app/(pages)/map/_mapComponents/complaint/history-add-dialog'
import { AddressSearchPanel } from '@/app/(pages)/map/_mapComponents/addressSearch/AddressSearchPanel'
import { useMapPointPick } from '@/app/(pages)/map/_mapComponents/addressSearch/useMapPointPick'
import { Button } from '@/app/shadcnComponents/ui/button'
import { SER_FILE_ENG } from '@/lib/serviceFileDataSerEng'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { cn } from '@/lib/utils'
import { fromLonLat } from 'ol/proj'
import {
  ODOR_ACTION_FILE_LAYER,
  ODOR_ACTION_HISTORY_STATE_OPTIONS,
  ODOR_ACTION_TYPE_OPTIONS,
  odorActionNumericKey,
} from './odorActionConfig'
import { OdorComplaintDateTimeField } from '@/app/(pages)/map/_mapContents/odorComplaintV2/OdorComplaintDateTimeField'
import {
  Calendar,
  Check,
  ChevronDown,
  ClipboardList,
  Crosshair,
  FileText,
  Gauge,
  MapPin,
  Paperclip,
  Phone,
  Tag,
  User,
  X,
} from 'lucide-react'

type SelectOption = { value: string; label: string }

type FormState = {
  receivedAt: string
  dueAt: string
  type: string
  relatedComplaintId: string
  complainant: string
  phone: string
  emdNm: string
  sensorLabel: string
  locationNote: string
  title: string
  content: string
  status: OdorComplaintStatus
  lon: number | null
  lat: number | null
}

type DetailTab = 'history' | 'files'

const TYPE_OPTIONS = ODOR_ACTION_TYPE_OPTIONS

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

function fromDatetimeLocalValue(local: string): string {
  if (!local) return ''
  const d = new Date(local)
  if (Number.isNaN(d.getTime())) return local
  return d.toISOString()
}

function rowToForm(row: OdorComplaintLinkMock): FormState {
  return {
    receivedAt: toDatetimeLocalValue(row.receivedAt),
    dueAt: row.dueAt ? toDatetimeLocalValue(row.dueAt) : '',
    type: row.type ?? ODOR_ACTION_TYPE_OPTIONS[0],
    relatedComplaintId: row.relatedComplaintId ?? '',
    complainant: row.complainant ?? '',
    phone: row.phone ?? '',
    emdNm: row.emdNm,
    sensorLabel: row.sensorLabel ?? '',
    locationNote: row.locationNote ?? '',
    title: row.title,
    content: row.content ?? '',
    status: row.status,
    lon: row.lon ?? null,
    lat: row.lat ?? null,
  }
}

function emptyForm(): FormState {
  return {
    receivedAt: toDatetimeLocalValue(new Date().toISOString()),
    /* 처리기한은 접수 시 비워 둠 — 담당자가 확인 후 입력 (저장 시 빈 값 = 미지정) */
    dueAt: '',
    type: ODOR_ACTION_TYPE_OPTIONS[0],
    relatedComplaintId: '',
    complainant: '',
    phone: '',
    emdNm: '',
    sensorLabel: '',
    locationNote: '',
    title: '',
    content: '',
    status: '접수',
    lon: null,
    lat: null,
  }
}

function mapHistoryStateToStatus(state: string): OdorComplaintStatus | null {
  if (state === '접수') return '접수'
  if (state === '완료') return '완료'
  if (state === '지연') return '지연'
  if (state === '처리중' || state === '점검') return '처리중'
  return null
}

/** 이력 중 가장 마지막(일자·등록순) 이력의 상태 — 민원·조치 상태는 이력으로만 바뀐다 */
function statusFromHistories(list: OdorComplaintHistoryMock[]): OdorComplaintStatus | null {
  const sorted = [...list].sort(
    (a, b) =>
      String(a.compdDate ?? '').localeCompare(String(b.compdDate ?? '')) ||
      a.compdKey - b.compdKey
  )
  for (let i = sorted.length - 1; i >= 0; i--) {
    const s = mapHistoryStateToStatus(sorted[i].compdState ?? '')
    if (s) return s
  }
  return null
}

/** 접수는 한 번만 등록 */
const SINGLE_HISTORY_STATES = ['접수'] as const

/** 이력 추가 기본 상태 — 접수만 있으면 처리중, 그 이후 단계가 있으면 완료 */
function nextHistoryState(list: CompdUI[]): string | undefined {
  if (!list.some((h) => h.compdState === '접수')) return '접수'
  return list.some((h) => h.compdState && h.compdState !== '접수') ? '완료' : '처리중'
}

function toCompdUI(
  histories: OdorComplaintHistoryMock[],
  compKey: number
): CompdUI[] {
  return histories.map((h) => ({
    compdKey: h.compdKey,
    compKey,
    compdDate: h.compdDate,
    compdCu: h.compdCu,
    compdCt: h.compdCt,
    compdCg: h.compdCg,
    compdState: h.compdState,
    compdContents: h.compdContent ?? null,
    compdExtra: h.compdContent ? { content: h.compdContent } : null,
    compdContent: h.compdContent ?? undefined,
  }))
}

/** 필수 항목 표시 — 필수 입력 관례인 빨강(테마 destructive 토큰) */
function RequiredMark() {
  /* 라벨 글자 가운데보다 2px 위 — 인라인 요소라 margin-bottom 대신 relative top 으로 올림 */
  return (
    <span className="relative -top-0.5 ml-1 inline-block text-destructive" aria-hidden title="필수">
      *
    </span>
  )
}

function InfoItemWithInput({
  icon,
  label,
  value,
  onChange,
  type = 'text',
  readOnly = false,
  required = false,
}: {
  icon: ReactNode
  label: string
  value: string
  onChange?: (value: string) => void
  type?: string
  readOnly?: boolean
  /** 필수 — 라벨 옆 * */
  required?: boolean
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 shrink-0 items-center text-muted-foreground/80">{icon}</span>
      <span className="w-14 shrink-0 truncate text-[12px] text-muted-foreground/90" title={required ? `${label} (필수)` : label}>
        {label}
        {required ? <RequiredMark /> : null}
      </span>
      <input
        type={type}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        readOnly={readOnly || !onChange}
        tabIndex={readOnly ? -1 : undefined}
        aria-readonly={readOnly || undefined}
        placeholder="-"
        className={cn(
          'standard-detail-input h-8 min-w-0 flex-1 px-2 text-[12px] placeholder:text-muted-foreground',
          readOnly && 'pointer-events-none select-none bg-muted/40 text-muted-foreground'
        )}
      />
    </div>
  )
}

/** 관제 지점(CheckboxSelectDropdown)과 동일 — bg-background / text-foreground 패널 */
function OdorActionSelect({
  value,
  onChange,
  options,
  placeholder = '선택',
  title,
}: {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const selectedLabel =
    options.find((o) => o.value === value)?.label ?? (value ? value : placeholder)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="standard-detail-input flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-1 px-2 text-left text-[12px]"
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-muted-foreground',
            open && 'rotate-180'
          )}
        />
      </button>
      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+2px)] z-50 flex max-h-56 flex-col overflow-hidden rounded border border-border bg-background shadow-md"
        >
          <div className="min-h-0 flex-1 overflow-auto py-1">
            {options.length === 0 ? (
              <p className="px-2 py-2 text-[12px] text-muted-foreground">
                선택 항목이 없습니다.
              </p>
            ) : (
              options.map((opt) => {
                const active = opt.value === value
                return (
                  <button
                    key={opt.value || '__empty'}
                    type="button"
                    role="option"
                    aria-selected={active}
                    title={opt.label}
                    onClick={() => {
                      onChange(opt.value)
                      setOpen(false)
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-center px-2 py-1.5 text-left text-[12px] text-foreground hover:bg-muted/60',
                      active && 'bg-muted text-primary'
                    )}
                  >
                    <span className="min-w-0 truncate">{opt.label}</span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function InfoItemWithSelect({
  icon,
  label,
  value,
  onChange,
  options,
  required = false,
}: {
  icon: ReactNode
  label: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  /** 필수 — 라벨 옆 * */
  required?: boolean
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 shrink-0 items-center text-muted-foreground/80">{icon}</span>
      <span className="w-14 shrink-0 truncate text-[12px] text-muted-foreground/90" title={required ? `${label} (필수)` : label}>
        {label}
        {required ? <RequiredMark /> : null}
      </span>
      <OdorActionSelect
        value={value}
        onChange={onChange}
        options={options}
        title={label}
        placeholder={label}
      />
    </div>
  )
}

export type OdorActionEditor =
  | { mode: 'create' }
  | { mode: 'edit'; id: string }

type Props = {
  editor: OdorActionEditor | null
  items: OdorComplaintLinkMock[]
  sensors: OdorSensorListItem[]
  onClose: () => void
  onSave: (row: OdorComplaintLinkMock) => void
  onDelete?: (id: string) => void
  /** 입력한 위치와 선택된 측정지점 — 지도 연결선 표시용(없으면 null) */
  onLinkChange?: (link: { lon: number; lat: number; sensorLabel: string } | null) => void
  /** @deprecated 조치 등록은 이력 탭으로 통합 */
  onGoActionHistory?: () => void
}

/** 대략 거리² (WGS84) — 최근접 비교용 */
function dist2(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const x = (lon1 - lon2) * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180))
  const y = lat1 - lat2
  return x * x + y * y
}

function nearestSensorLabel(
  list: OdorSensorListItem[],
  lon: number,
  lat: number
): string | null {
  let bestLabel: string | null = null
  let bestD = Number.POSITIVE_INFINITY
  for (const s of list) {
    if (s.lon == null || s.lat == null) continue
    if (!Number.isFinite(s.lon) || !Number.isFinite(s.lat)) continue
    const label = (s.sensorKorNm || s.sensorNm || '').trim()
    if (!label) continue
    const d = dist2(lon, lat, s.lon, s.lat)
    if (d < bestD) {
      bestD = d
      bestLabel = label
    }
  }
  return bestLabel
}

/** 조치 등록·수정 — 민원 관리 상세와 동일 형태(이력·첨부 포함) */
export function OdorActionFormModal({
  editor,
  items,
  sensors,
  onClose,
  onSave,
  onDelete,
  onLinkChange,
}: Props) {
  const mapContext = useMapContext()
  const floatingLeftPx = (mapContext?.mapPaddingLeft ?? 0) + 20
  const vworldApiKey = mapContext?.vworldApiKey ?? ''
  const [form, setForm] = useState<FormState>(emptyForm)
  const [msg, setMsg] = useState<string | null>(null)
  const [msgTone, setMsgTone] = useState<'ok' | 'err'>('ok')
  const [focusToken, setFocusToken] = useState(0)
  const [activeTab, setActiveTab] = useState<DetailTab>('history')

  const editRow =
    editor?.mode === 'edit' ? items.find((c) => c.id === editor.id) ?? null : null
  const isAdd = editor?.mode === 'create'
  const numericKey = editRow ? odorActionNumericKey(editRow.id) : 0
  /** 화면 표시·저장 — 현재 상태에 맞는 필수 이력 보완 */
  const histories = editRow
    ? ensureOdorComplaintHistoriesForStatus(
        form.status,
        editRow.histories,
        {
          receivedAt: form.receivedAt || editRow.receivedAt,
          seedKey: numericKey,
        }
      )
    : []

  const flyTo = useCallback(
    (lon: number, lat: number) => {
      const map = mapContext?.mapInstanceRef?.current
      if (!map || !Number.isFinite(lon) || !Number.isFinite(lat)) return
      const view = map.getView()
      view.animate({
        center: fromLonLat([lon, lat]),
        zoom: Math.max(view.getZoom() ?? 14, 16),
        duration: 350,
      })
    },
    [mapContext?.mapInstanceRef]
  )

  const applyLocation = useCallback(
    (lon: number, lat: number, address?: string) => {
      const nearest = nearestSensorLabel(sensors, lon, lat)
      setForm((prev) => ({
        ...prev,
        locationNote: address?.trim() ? address : prev.locationNote,
        lon,
        lat,
        sensorLabel: nearest ?? prev.sensorLabel,
        emdNm:
          nearest
            ? sensors.find(
                (s) => (s.sensorKorNm || s.sensorNm || '').trim() === nearest
              )?.emdNm?.trim() || prev.emdNm
            : prev.emdNm,
      }))
      setMsgTone('ok')
      if (nearest) {
        setMsg(
          address
            ? `해당 주소와 가장 가까운 측정지점 «${nearest}»을(를) 선택했습니다.`
            : `위치를 반영하고 가까운 측정지점 «${nearest}»을(를) 선택했습니다.`
        )
      } else {
        setMsg(
          address
            ? '주소를 위치로 반영했습니다. 저장하면 지도에 남습니다.'
            : '지도에서 위치를 지정했습니다. 저장하면 반영됩니다.'
        )
      }
      flyTo(lon, lat)
    },
    [sensors, flyTo]
  )

  const { pickMode, startPick, stopPick, clearDraftPoint } = useMapPointPick({
    vworldApiKey,
    onPicked: ({ lon, lat, address }) => {
      applyLocation(lon, lat, address || undefined)
    },
  })

  useEffect(() => {
    if (!onLinkChange) return
    const label = form.sensorLabel.trim()
    if (!editor || form.lon == null || form.lat == null || !label) {
      onLinkChange(null)
      return
    }
    onLinkChange({ lon: form.lon, lat: form.lat, sensorLabel: label })
  }, [editor, form.lon, form.lat, form.sensorLabel, onLinkChange])
  useEffect(() => () => onLinkChange?.(null), [onLinkChange])
  const editorKey =
    editor == null
      ? null
      : editor.mode === 'create'
        ? 'create'
        : `edit:${editor.id}`

  useEffect(() => {
    if (!editor || editorKey == null) {
      stopPick()
      return
    }
    setMsg(null)
    setActiveTab('history')
    setFocusToken((n) => n + 1)
    stopPick()
    if (editor.mode === 'create') {
      setForm(emptyForm())
      return
    }
    const row = items.find((c) => c.id === editor.id)
    if (row) setForm(rowToForm(row))
    // editor 전환 시에만 폼·탭 초기화 (이력 저장으로 items가 바뀌어도 리셋하지 않음)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- editorKey 기준
  }, [editorKey, stopPick])

  const sensorOptions = useMemo(() => {
    const labels = new Set<string>()
    for (const s of sensors) {
      const label = (s.sensorKorNm || s.sensorNm || '').trim()
      if (label) labels.add(label)
    }
    for (const c of items) {
      if (c.sensorLabel) labels.add(c.sensorLabel)
    }
    return [...labels].sort((a, b) => a.localeCompare(b, 'ko'))
  }, [sensors, items])

  /** 민원 조치 유형에서 고를 수 있는 민원 목록 — 접수 최신순 */
  const { complaints } = useOdorComplaintActionStore()
  const complaintOptions = useMemo(
    () =>
      [...complaints]
        .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
        .map((c) => ({
          value: c.id,
          label: `#${c.id.replace(/^cp-/, '')} ${c.title} · ${c.emdNm}`,
        })),
    [complaints]
  )
  /** 관련 민원 선택 — 위치·행정동·민원인·연락처·측정지점을 민원 값으로 채운다 */
  const handleSelectRelatedComplaint = (id: string) => {
    const src = id ? complaints.find((c) => c.id === id) : undefined
    if (!src) {
      patch('relatedComplaintId', id)
      return
    }
    setForm((prev) => ({
      ...prev,
      relatedComplaintId: id,
      emdNm: src.emdNm || prev.emdNm,
      complainant: src.complainant ?? prev.complainant,
      phone: src.phone ?? prev.phone,
      sensorLabel: src.sensorLabel ?? prev.sensorLabel,
      locationNote: src.locationNote ?? prev.locationNote,
      lon: src.lon ?? prev.lon,
      lat: src.lat ?? prev.lat,
    }))
    if (src.lon != null && src.lat != null) flyTo(src.lon, src.lat)
    setMsgTone('ok')
    setMsg(`민원 #${src.id.replace(/^cp-/, '')}의 위치·행정동·민원인·연락처·측정지점을 반영했습니다.`)
  }
  const buildRow = useCallback(
    (
      nextForm: FormState,
      id: string,
      nextHistories: OdorComplaintHistoryMock[]
    ): OdorComplaintLinkMock => ({
      id,
      title: nextForm.title.trim(),
      emdNm: nextForm.emdNm.trim() || '미지정',
      status: nextForm.status,
      receivedAt: fromDatetimeLocalValue(nextForm.receivedAt),
      dueAt: nextForm.dueAt ? fromDatetimeLocalValue(nextForm.dueAt) : undefined,
      sensorLabel: nextForm.sensorLabel.trim() || undefined,
      type: nextForm.type.trim() || undefined,
      relatedComplaintId:
        nextForm.type === ODOR_ACTION_TYPE_OPTIONS[0] && nextForm.relatedComplaintId
          ? nextForm.relatedComplaintId
          : undefined,
      complainant: nextForm.complainant.trim() || undefined,
      phone: nextForm.phone.trim() || undefined,
      content: nextForm.content.trim() || undefined,
      locationNote: nextForm.locationNote.trim() || undefined,
      lon: nextForm.lon,
      lat: nextForm.lat,
      histories: nextHistories,
    }),
    []
  )

  if (!editor) return null

  const patch = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleSave = () => {
    if (!form.title.trim()) {
      setMsgTone('err')
      setMsg('조치 제목을 입력하세요.')
      return
    }
    if (!form.receivedAt) {
      setMsgTone('err')
      setMsg('접수일을 입력하세요.')
      return
    }
    if (!form.type.trim()) {
      setMsgTone('err')
      setMsg('유형을 선택하세요.')
      return
    }
    /* 주소는 좌표까지 필수 — 지도 표시·측정지점 연결에 쓰인다 */
    if (
      form.lon == null ||
      form.lat == null ||
      !Number.isFinite(form.lon) ||
      !Number.isFinite(form.lat)
    ) {
      setMsgTone('err')
      setMsg('주소를 검색해 선택하거나 지도에서 위치를 지정하세요.')
      return
    }
    const id = editor.mode === 'edit' ? editor.id : `ac-${Date.now()}`
    const seedKey = odorActionNumericKey(id)
    const nextHistories = ensureOdorComplaintHistoriesForStatus(
      form.status,
      editor.mode === 'edit' ? editRow?.histories : [],
      { receivedAt: fromDatetimeLocalValue(form.receivedAt), seedKey }
    )
    onSave(buildRow(form, id, nextHistories))
    clearDraftPoint()
  }

  const persistHistories = (
    nextHistories: OdorComplaintHistoryMock[],
    nextStatus?: OdorComplaintStatus
  ) => {
    if (editor.mode !== 'edit' || !editRow) return
    const status = nextStatus ?? form.status
    if (nextStatus && nextStatus !== form.status) {
      setForm((prev) => ({ ...prev, status: nextStatus }))
    }
    onSave(buildRow({ ...form, status }, editRow.id, nextHistories))
  }

  const handleAddHistory = async (data: HistoryAddFormData) => {
    const next: OdorComplaintHistoryMock = {
      compdKey: Date.now(),
      compdDate: data.compdDate,
      compdCu: data.compdCu || null,
      compdCt: data.compdCt || null,
      compdCg: data.compdCg || null,
      compdState: data.compdState,
      compdContent: data.compdContent || null,
    }
    persistHistories(
      [...histories, next],
      statusFromHistories([...histories, next]) ?? undefined
    )
  }

  const handleEditHistory = async (
    compdKey: number,
    data: HistoryAddFormData
  ) => {
    const next = histories.map((h) =>
      h.compdKey === compdKey
        ? {
            ...h,
            compdDate: data.compdDate,
            compdCu: data.compdCu || null,
            compdCt: data.compdCt || null,
            compdCg: data.compdCg || null,
            compdState: data.compdState,
            compdContent: data.compdContent || null,
          }
        : h
    )
    persistHistories(next, statusFromHistories(next) ?? undefined)
  }

  const handleDeleteHistory = async (compdKey: number) => {
    const remain = histories.filter((h) => h.compdKey !== compdKey)
    persistHistories(remain, statusFromHistories(remain) ?? '접수')
  }

  const handleDelete = () => {
    if (editor.mode !== 'edit' || !onDelete) return
    if (!window.confirm('이 조치 내역을 삭제하시겠습니까?')) return
    onDelete(editor.id)
    clearDraftPoint()
  }

  const handleClose = () => {
    stopPick()
    clearDraftPoint()
    onClose()
  }

  const headerId =
    editor.mode === 'create' ? '조치 등록' : `조치 #${editor.id.replace(/^ac-/, '')}`

  return (
    <MapFloatingPanel
      viewport
      zLayer="detailFloating"
      focusToken={focusToken}
      width={COMPLAINT_DETAIL_PANEL_WIDTH}
      maxHeight={COMPLAINT_DETAIL_PANEL_MAX_HEIGHT}
      defaultPosition={{ top: COMPLAINT_DETAIL_PANEL_DEFAULT_TOP, left: floatingLeftPx }}
      header={
        <>
          <span className="text-xs font-medium text-muted-foreground">{headerId}</span>
          <button
            type="button"
            title="닫기"
            onClick={handleClose}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            aria-label="닫기"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <div
          className={cn(
            'p-4',
            isAdd ? 'min-h-0 flex-1 overflow-y-auto pb-4' : 'flex-shrink-0 pb-2'
          )}
        >
          <div className="rounded-xl border border-border bg-card px-3 pb-[15px] pt-3">
            <div className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 gap-y-3.5 sm:grid-cols-2 sm:gap-x-4">
                <InfoItemWithInput
                  icon={<FileText className="h-3.5 w-3.5" />}
                  label="제목"
                  required
                  value={form.title}
                  onChange={(v) => patch('title', v)}
                />
                <InfoItemWithSelect
                  icon={<Tag className="h-3.5 w-3.5" />}
                  label="유형"
                  required
                  value={form.type}
                  onChange={(v) => patch('type', v)}
                  options={TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                />
                {form.type === ODOR_ACTION_TYPE_OPTIONS[0] ? (
                  <div className="sm:col-span-2">
                    <InfoItemWithSelect
                      icon={<ClipboardList className="h-3.5 w-3.5" />}
                      label="관련 민원"
                      value={form.relatedComplaintId}
                      onChange={handleSelectRelatedComplaint}
                      options={[
                        { value: '', label: '선택 안 함' },
                        ...complaintOptions,
                      ]}
                    />
                  </div>
                ) : null}
                <div className="flex items-center gap-2">
                  <span className="flex h-8 shrink-0 items-center text-muted-foreground/80">
                    <Calendar className="h-3.5 w-3.5" />
                  </span>
                  <span className="w-14 shrink-0 text-[12px] text-muted-foreground/90">
                    접수일
                    <RequiredMark />
                  </span>
                  <OdorComplaintDateTimeField
                    title="접수일"
                    value={form.receivedAt}
                    onChange={(v) => patch('receivedAt', v)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="flex h-8 shrink-0 items-center text-muted-foreground/80">
                    <Calendar className="h-3.5 w-3.5" />
                  </span>
                  <span className="w-14 shrink-0 text-[12px] text-muted-foreground/90">
                    처리기한
                  </span>
                  <OdorComplaintDateTimeField
                    title="처리기한"
                    value={form.dueAt}
                    onChange={(v) => patch('dueAt', v)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-y-3.5 sm:grid-cols-2 sm:gap-x-4">
                <InfoItemWithInput
                  icon={<User className="h-3.5 w-3.5" />}
                  label="민원인"
                  value={form.complainant}
                  onChange={(v) => patch('complainant', v)}
                />
                <InfoItemWithInput
                  icon={<Phone className="h-3.5 w-3.5" />}
                  label="연락처"
                  value={form.phone}
                  onChange={(v) => patch('phone', v)}
                />
                <InfoItemWithInput
                  icon={<MapPin className="h-3.5 w-3.5" />}
                  label="행정동"
                  value={form.emdNm}
                  onChange={(v) => patch('emdNm', v)}
                />
                <InfoItemWithSelect
                  icon={<Gauge className="h-3.5 w-3.5" />}
                  label="측정지점"
                  value={form.sensorLabel}
                  onChange={(v) => patch('sensorLabel', v)}
                  options={[
                    { value: '', label: '선택 안 함' },
                    ...sensorOptions.map((s) => ({ value: s, label: s })),
                  ]}
                />
                {/* 상태는 직접 수정할 수 없고, 아래 이력 추가·수정으로만 바뀐다 */}
                <InfoItemWithInput
                  icon={<Tag className="h-3.5 w-3.5" />}
                  label="상태"
                  value={form.status === '완료' ? '처리완료' : form.status}
                  readOnly
                />
              </div>

              <div className="flex items-start gap-2">
                <span className="flex h-8 shrink-0 items-center text-muted-foreground/80">
                  <MapPin className="h-3.5 w-3.5" />
                </span>
                <span className="flex h-8 w-14 shrink-0 items-center text-[12px] text-muted-foreground/90">
                  주소
                  <RequiredMark />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <div
                      className={cn(
                        'min-w-0 flex-1',
                        // form·input 모두 다른 입력과 동일 배경 (shadcn Input dark:bg-input/30 무력화)
                        '[&_form]:!h-8 [&_form]:!rounded [&_form]:!border-border [&_form]:!bg-background [&_input]:!bg-transparent dark:[&_input]:!bg-transparent'
                      )}
                    >
                      <AddressSearchPanel
                        layout="field"
                        includePlace
                        vworldApiKey={vworldApiKey}
                        initialQuery={form.locationNote}
                        placeholder="주소/지번/장소 검색"
                        onQueryChange={(q) => patch('locationNote', q)}
                        onSelect={(item) => {
                          const adr =
                            (item.roadAddress ?? '').trim() ||
                            (item.jibunAddress ?? '').trim() ||
                            (item.title ?? '').trim() ||
                            (item.address ?? '').trim()
                          const lon = Number(item.point?.x)
                          const lat = Number(item.point?.y)
                          if (Number.isFinite(lon) && Number.isFinite(lat)) {
                            applyLocation(lon, lat, adr || undefined)
                            return
                          }
                          setForm((prev) => ({
                            ...prev,
                            locationNote: adr || prev.locationNote,
                            lon: null,
                            lat: null,
                          }))
                          setMsgTone('err')
                          setMsg('주소 좌표를 찾지 못했습니다. 다른 주소를 선택해 주세요.')
                        }}
                        onClear={() =>
                          setForm((prev) => ({
                            ...prev,
                            locationNote: '',
                            lon: null,
                            lat: null,
                          }))
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      title={pickMode ? '위치 지정 취소' : '지도에서 위치 찍기'}
                      aria-label={pickMode ? '위치 지정 취소' : '지도에서 위치 찍기'}
                      onClick={pickMode ? stopPick : startPick}
                      className={cn(
                        'h-8 w-8 shrink-0 p-0 shadow-none',
                        pickMode
                          ? 'border-orange-400/50 bg-orange-500/15 text-orange-300 hover:bg-orange-500/20 dark:border-orange-400/40 dark:bg-orange-500/15 dark:text-orange-300'
                          : 'border-border !bg-background text-muted-foreground hover:border-primary hover:!bg-primary/15 hover:text-primary dark:!bg-background dark:hover:!bg-primary/15'
                      )}
                    >
                      {pickMode ? (
                        <X className="h-3.5 w-3.5" />
                      ) : (
                        <Crosshair className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                  {pickMode ? (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      지도를 클릭해 조치 위치를 지정하세요.
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex items-start gap-2">
                <span className="flex h-5 shrink-0 items-center text-muted-foreground/80">
                  <FileText className="h-3.5 w-3.5" />
                </span>
                <span className="flex h-5 w-14 shrink-0 items-center text-[12px] text-muted-foreground/90">
                  내용
                </span>
                <textarea
                  value={form.content}
                  onChange={(e) => patch('content', e.target.value)}
                  placeholder="-"
                  rows={6}
                  className="standard-detail-input min-h-[5.5rem] min-w-0 flex-1 resize-none px-3 py-2 text-[12px] placeholder:text-muted-foreground"
                />
              </div>
            </div>

            {msg ? (
              <p
                className={cn(
                  'mt-3 text-[12px] font-medium',
                  msgTone === 'err' ? 'text-destructive' : 'text-emerald-600'
                )}
              >
                {msg}
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {!isAdd && onDelete ? (
                <Button
                  size="sm"
                  variant="outline"
                  title="삭제"
                  onClick={handleDelete}
                  className="h-[26px] min-h-[26px] cursor-pointer gap-1 border border-border bg-muted/50 px-2.5 text-[12px] font-light text-muted-foreground hover:border-destructive hover:bg-destructive/15 hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                  삭제
                </Button>
              ) : null}
              <Button
                size="sm"
                title="저장"
                onClick={handleSave}
                className="h-[26px] min-h-[26px] cursor-pointer gap-1 border border-border bg-muted/50 px-2.5 text-[12px] font-light text-muted-foreground hover:border-primary hover:bg-primary/15 hover:text-primary"
              >
                <Check className="h-3 w-3" />
                저장
              </Button>
              <Button
                size="sm"
                variant="outline"
                title="닫기"
                onClick={handleClose}
                className="h-[26px] min-h-[26px] cursor-pointer gap-1 border border-border bg-muted/50 px-2.5 text-[12px] font-light text-muted-foreground hover:border-border hover:bg-muted/50 hover:text-foreground"
              >
                <X className="h-3 w-3" />
                닫기
              </Button>
            </div>
          </div>
        </div>

        {!isAdd && editRow ? (
          <div className="flex min-h-[10rem] flex-1 flex-col px-4 pb-4">
            <div className="flex shrink-0 overflow-x-auto border-b border-border">
              <button
                type="button"
                title="이력관리"
                onClick={() => setActiveTab('history')}
                className={cn(
                  'flex shrink-0 cursor-pointer items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors',
                  activeTab === 'history'
                    ? 'border-b-2 border-primary bg-primary/5 text-primary'
                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                )}
              >
                <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                이력관리
              </button>
              <button
                type="button"
                title="첨부파일"
                onClick={() => setActiveTab('files')}
                className={cn(
                  'flex shrink-0 cursor-pointer items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors',
                  activeTab === 'files'
                    ? 'border-b-2 border-primary bg-primary/5 text-primary'
                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                )}
              >
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                첨부파일
              </button>
            </div>

            <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden">
              {activeTab === 'history' ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
                  <HistoryList
                    histories={toCompdUI(histories, numericKey)}
                    compKey={numericKey}
                    onAddHistory={handleAddHistory}
                    onEditHistory={handleEditHistory}
                    onDeleteHistory={handleDeleteHistory}
                    stateOptions={ODOR_ACTION_HISTORY_STATE_OPTIONS}
                    singleStates={SINGLE_HISTORY_STATES}
                    resolveDefaultState={nextHistoryState}
                  />
                </div>
              ) : null}
              {activeTab === 'files' ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
                  <FileList
                    compKey={numericKey}
                    serEng={SER_FILE_ENG.odorActionV2}
                    layer={ODOR_ACTION_FILE_LAYER}
                  />
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </MapFloatingPanel>
  )
}
