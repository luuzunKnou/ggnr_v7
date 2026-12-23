'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'
import { createPortal } from 'react-dom'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileLock,
  Plus,
  RotateCcw,
  Settings2,
  X,
} from 'lucide-react'
import { call } from '@/lib/api'
import { dataRequestNavHref, getBasePath, withBasePath, withBasePathNav } from '@/lib/basePath'
import { getOpenedKeyForSerEng } from '@/lib/mapServiceOpened'
import { scrubMapSearchParamsOnSystemSwitch } from '@/lib/mapSystemSwitch'
import { openShapeEditorMapWindow } from '@/lib/shapeEditorWindow'
import { openIntegratedEditorMapWindow } from '@/lib/integratedEditorWindow'
import { useSystemAccessGate } from '@/hooks/useSystemAccessGate'
import { ResourceAccessDeniedDialog } from '@/app/(pages)/_components/AccessRequest'

type Props = {
  onClosePanel: () => void
  /** 바로가기 설정 옆 칸이 열려 있을 때 닫기용 */
  suppressSettings?: boolean
  onOpenSettings?: () => void
  matchHeightPx?: number | null
  /** 바깥 막에서 내 정보 칸을 빼 단추가 눌리게 함 */
  overlayClipPath?: string
  /** 시스템 불편신고 플로팅 모달 */
  onOpenSystemFeedback?: () => void
  /** 데이터 업로드 요청 플로팅 모달 */
  onOpenDataUploadRequest?: () => void
  /** 처리 대기 승인요청 건수 (내 메뉴 배너) */
  pendingApproveCount?: number
  /** 배너 클릭 → 승인요청 탭 */
  onOpenApproveTab?: () => void
}

type ServiceItem = {
  ser_eng: string
  ser_kor: string
  ser_svg: string | null
}

type SystemItem = {
  sys_key: string
  sys_kor: string
  serviceList: string[]
  sys_is_private?: boolean | null
}

const FAVORITES_STORAGE_KEY = 'ggnr.proto.moreFavorites'
const ALWAYS_SHOW_ENGS_BASE = [
  'notice',
  'board',
  'dataRequest',
  'dataUploadRequest',
  'systemFeedback',
] as const
const SYSTEM_FEEDBACK_ENG = 'systemFeedback'
const DATA_REQUEST_ENG = 'dataRequest'
const DATA_UPLOAD_REQUEST_ENG = 'dataUploadRequest'

type FavItem = ServiceItem & { token: string }

function settingFavToken(groupKey: string, eng: string) {
  return groupKey === 'basic' ? eng : `${groupKey}:${eng}`
}

function parseFavToken(token: string): { sysKey: string | null; eng: string } {
  const i = token.indexOf(':')
  if (i <= 0) return { sysKey: null, eng: token }
  return { sysKey: token.slice(0, i), eng: token.slice(i + 1) }
}

function migrateFavoriteTokens(tokens: string[], systems: SystemItem[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const token of tokens) {
    const { sysKey, eng } = parseFavToken(token)
    if (!eng) continue
    const next = sysKey
      ? token
      : eng === 'notice' ||
          eng === 'board' ||
          eng === SYSTEM_FEEDBACK_ENG ||
          eng === DATA_REQUEST_ENG ||
          eng === DATA_UPLOAD_REQUEST_ENG
        ? eng
        : (() => {
            const first = systems.find((s) => s.serviceList.includes(eng))
            return first ? `${first.sys_key}:${eng}` : ''
          })()
    if (!next || seen.has(next)) continue
    seen.add(next)
    out.push(next)
  }
  return out
}
const SERVICE_ICON_ALIASES: Record<string, string> = {
  radiationShelter: 'radiation',
}
const PORTAL_LINKS: Record<string, string> = {
  notice: '/notice',
  board: '/library',
  dataRequest: '/data-request',
  dataRequestApprove: '/data-request',
}

/** BASE_PATH(/uav_us)로 프로젝트 추정 — API 응답 전에 공통 메뉴가 비지 않게 */
function projectHintFromBasePath(): string {
  const base = getBasePath().replace(/^\/+|\/+$/g, '')
  return base || ''
}

/** 추가 단추 테두리까지 포함한 칸 높이 — 비었을 때·로딩·있을 때 동일 */
const FAVORITE_ROW_H = 'h-[78px]'
/** 메뉴 버튼 — 좌우 패딩 + 라벨·아이콘에 맞춰 너비 자동 */
const FAVORITE_SLOT =
  `box-border ${FAVORITE_ROW_H} flex w-auto shrink-0 flex-col items-center justify-start gap-0.5 rounded-sm border px-2.5 pt-1.5 pb-1`
/** 즐겨찾기 비어 있을 때 «추가» — 행 전체 너비 */
const FAVORITE_EMPTY_SLOT =
  `box-border ${FAVORITE_ROW_H} flex w-full flex-col items-center justify-start gap-0.5 rounded-sm border px-2.5 pt-1.5 pb-1`
/** 로딩 스켈레톤 칸 너비 (내용 자동 너비와 비슷한 감각) */
const FAVORITE_SKELETON_W = 'w-14'
const ICON_LABEL =
  'whitespace-pre-line text-center text-[11px] font-normal leading-tight text-muted-foreground'
/**
 * 메뉴 아이콘 stroke — 공통 인라인·즐겨찾기 serviceListIcon(stroke-width 1) 통일.
 * 마스크 url SVG는 파일 속성으로만 굵기 결정(CSS stroke 불가).
 */
const MENU_ICON_STROKE = 1
/** 즐겨찾기·공통 아이콘 색 — 파일 마스크(더 진한 검정) 기준 */
const MENU_ICON_COLOR = 'text-foreground'
const MENU_ICON_BOX = 'h-5 w-5 shrink-0'
/**
 * public/image/serviceListIcon/*.svg 가 있는 ser_eng.
 * 인라인 ser_svg보다 파일 마스크를 우선해 아이콘 색·굵기를 통일한다.
 */
const SERVICE_FILE_SVG = new Set([
  'aerialDrone',
  'aerialManage',
  'aerialOrtho',
  'aerialPanorama',
  'aerialSatellite',
  'aerialView',
  'bikeRoad',
  'buildInfra',
  'buildPublicLand',
  'changeHistory',
  'dataQuery',
  'developmentCharge',
  'hospital',
  'jsjWaterLevel',
  'nsrWaterLevel',
  'parcelAnalysis',
  'publicNglFeeList',
  'publicOccupationLedger',
  'publicPropertyPermit',
  'radiation',
  'riverBasicPlan',
  'riverConstructionLedger',
  'riverCrossSection',
  'riverIllegalOccupation',
  'riverLongSection',
  'riverTax',
  'riverUseLedger',
  'roadCCTV',
  'roadDoc',
  'roadFlow',
  'roadFMS',
  'roadFrontageBuilding',
  'roadFrontageMarker',
  'roadInfra',
  'roadLedger',
  'roadLighting',
  'localRoadLedger',
  'roadNglFeeList',
  'roadOccupationLedger',
  'roadReward',
  'roadTax',
  'roadUseLedger',
  'roadWorkHandbook',
  'safetyBedState',
  'safetyFac',
  'safetyInfo',
  'safetyMap',
  'safetyWater',
  'shootingApproval',
  'shootingRequest',
  'smallRiverBasicPlan',
  'smallRiverCrossSection',
  'smallRiverLongSection',
  'steepSlopeSafety',
  'tifManager',
  'underWaterUse',
  'unpaidLandCompensation',
  'usageDataAs',
  'useFee',
  'useFeeProto',
  'useLedgerProto',
  'userAccount',
  'villagePatrol',
  'waterNglFeeList',
  'waterOccupationLedger',
  'waterPlaySign',
])

/** 공통·즐겨찾기 라벨 줄바꿈 (한 줄이 너무 긴 항목) */
const MENU_LABEL_BREAK: Record<string, string> = {
  [DATA_REQUEST_ENG]: '데이터\n다운로드 요청',
  [DATA_UPLOAD_REQUEST_ENG]: '데이터\n업로드 요청',
  [SYSTEM_FEEDBACK_ENG]: '시스템\n불편신고',
}

function menuLabelText(eng: string, kor: string) {
  return MENU_LABEL_BREAK[eng] ?? kor
}

function loadFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return []
    return parsed.map((v) => String(v ?? '').trim()).filter(Boolean)
  } catch {
    return []
  }
}

function saveFavorites(next: string[]) {
  window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next))
}

function IconStrip({
  items,
  onOpen,
  labelPrev,
  labelNext,
  keyOf,
}: {
  items: ServiceItem[]
  onOpen: (token: string) => void
  labelPrev: string
  labelNext: string
  keyOf: (item: ServiceItem, index: number) => string
}) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef({ active: false, startX: 0, startScroll: 0, moved: false })
  const [edge, setEdge] = useState({ left: false, right: false })

  const syncEdge = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    setEdge({
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    })
  }, [])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    syncEdge()
    const ro = new ResizeObserver(syncEdge)
    ro.observe(el)
    el.addEventListener('scroll', syncEdge, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', syncEdge)
    }
  }, [items, syncEdge])

  const scrollPage = (dir: -1 | 1) => {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ left: dir * el.clientWidth, behavior: 'smooth' })
  }

  return (
    <div className={`relative min-w-0 ${FAVORITE_ROW_H}`}>
      {edge.left ? (
        <button
          type="button"
          aria-label={labelPrev}
          onClick={() => scrollPage(-1)}
          className="absolute left-0 top-1/2 z-[1] flex h-7 w-5 -translate-y-1/2 items-center justify-center rounded-sm bg-background/90 text-muted-foreground shadow-sm hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      ) : null}
      {edge.right ? (
        <button
          type="button"
          aria-label={labelNext}
          onClick={() => scrollPage(1)}
          className="absolute right-0 top-1/2 z-[1] flex h-7 w-5 -translate-y-1/2 items-center justify-center rounded-sm bg-background/90 text-muted-foreground shadow-sm hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      ) : null}
      <div
        ref={scrollerRef}
        className="flex w-full min-w-0 cursor-grab touch-pan-x overflow-x-auto overflow-y-hidden scrollbar-hide active:cursor-grabbing"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const el = scrollerRef.current
          if (!el) return
          dragRef.current = { active: true, startX: e.clientX, startScroll: el.scrollLeft, moved: false }
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return
          const el = scrollerRef.current
          if (!el) return
          const dx = e.clientX - dragRef.current.startX
          if (Math.abs(dx) <= 4) return
          if (!dragRef.current.moved) {
            dragRef.current.moved = true
            el.setPointerCapture(e.pointerId)
          }
          el.scrollLeft = dragRef.current.startScroll - dx
        }}
        onPointerUp={(e) => {
          if (dragRef.current.moved) {
            scrollerRef.current?.releasePointerCapture(e.pointerId)
          }
          dragRef.current.active = false
        }}
        onPointerCancel={(e) => {
          if (dragRef.current.moved) {
            scrollerRef.current?.releasePointerCapture(e.pointerId)
          }
          dragRef.current.active = false
        }}
        onWheel={(e) => {
          if (e.deltaY === 0) return
          const el = scrollerRef.current
          if (!el) return
          el.scrollLeft += e.deltaY
          e.preventDefault()
        }}
      >
        {items.map((item, index) => {
          const token = keyOf(item, index)
          return (
            <button
              key={token}
              type="button"
              onClick={() => {
                if (dragRef.current.moved) return
                onOpen(token)
              }}
              className={`${FAVORITE_SLOT} select-none border-transparent text-foreground hover:bg-muted/50`}
              title={item.ser_kor}
            >
              <span className={`flex h-8 w-8 items-center justify-center ${MENU_ICON_COLOR}`}>
                <ServiceGlyph item={item} />
              </span>
              <span className={ICON_LABEL}>{menuLabelText(item.ser_eng, item.ser_kor)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function FavoriteStrip({
  items,
  onOpen,
}: {
  items: FavItem[]
  onOpen: (token: string) => void
}) {
  return (
    <IconStrip
      items={items}
      onOpen={onOpen}
      labelPrev="이전 즐겨찾기"
      labelNext="다음 즐겨찾기"
      keyOf={(item) => (item as FavItem).token}
    />
  )
}

type CommonStrokeIconProps = {
  className?: string
  strokeWidth?: number
}

/** Lucide FileDatabase — 패키지에 없어 동일 path 로컬 정의 */
function FileDatabaseIcon({
  className,
  strokeWidth = MENU_ICON_STROKE,
}: CommonStrokeIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <ellipse cx="6" cy="12" rx="3" ry="1" />
      <path d="M3 12v4c0 .6 1.3 1 3 1s3-.4 3-1v-4" />
      <path d="M3 16v4c0 .6 1.3 1 3 1s3-.4 3-1v-4" />
    </svg>
  )
}

/** 공지사항 — Downloads megaphone 원본 path, strokeWidth로 굵기 제어 */
function NoticeIcon({ className, strokeWidth = MENU_ICON_STROKE }: CommonStrokeIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M3 11L21 6V18L3 14V11Z" />
      <path d="M11.5997 16.4C11.4947 16.7808 11.3156 17.1372 11.0728 17.4489C10.83 17.7605 10.5282 18.0213 10.1847 18.2163C9.84108 18.4113 9.46245 18.5367 9.07041 18.5854C8.67836 18.6341 8.28056 18.605 7.89973 18.5C7.51889 18.3949 7.16248 18.2159 6.85084 17.9731C6.5392 17.7303 6.27844 17.4285 6.08343 17.0849C5.88843 16.7413 5.76301 16.3627 5.71433 15.9707C5.66565 15.5786 5.69467 15.1808 5.79973 14.8" />
    </svg>
  )
}

/** 자료실 — Downloads Frame 원본 path */
function BoardIcon({ className, strokeWidth = MENU_ICON_STROKE }: CommonStrokeIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M14 2H6C5.46957 2 4.96086 2.21071 4.58579 2.58579C4.21071 2.96086 4 3.46957 4 4V20C4 20.5304 4.21071 21.0391 4.58579 21.4142C4.96086 21.7893 5.46957 22 6 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V8L14 2Z" />
      <path d="M14 2V8H20" />
      <path d="M12 11V18" />
      <path d="M14.9983 14.5L12.01 18L8.99829 14.5" />
    </svg>
  )
}

/** 시스템 불편신고 — 말풍선+느낌표 stroke (마스크 fill 경로 대신 strokeWidth 통일) */
function SystemFeedbackIcon({
  className,
  strokeWidth = MENU_ICON_STROKE,
}: CommonStrokeIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      <path d="M12 7v4" />
      <path d="M12 15h.01" />
    </svg>
  )
}

/** 공통 메뉴 — 전부 인라인 stroke (마스크 아님) */
const COMMON_MENU_INLINE: Record<
  string,
  (props: CommonStrokeIconProps) => ReactElement
> = {
  notice: NoticeIcon,
  board: BoardIcon,
  [SYSTEM_FEEDBACK_ENG]: SystemFeedbackIcon,
  [DATA_REQUEST_ENG]: ({ className, strokeWidth }) => (
    <FileLock
      className={className}
      strokeWidth={strokeWidth ?? MENU_ICON_STROKE}
      aria-hidden
    />
  ),
  [DATA_UPLOAD_REQUEST_ENG]: FileDatabaseIcon,
}

/** 파일 마스크 아이콘 — 마스크 알파로 모양만 쓰고 색은 불투명 검정 */
function MaskGlyph({ src }: { src: string }) {
  return (
    <span
      className={`inline-block ${MENU_ICON_BOX} bg-foreground [mask-mode:alpha] [-webkit-mask-source-type:alpha]`}
      style={{
        WebkitMaskImage: `url(${src})`,
        maskImage: `url(${src})`,
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
      }}
      aria-hidden
    />
  )
}

function ServiceGlyph({ item }: { item: ServiceItem }) {
  const CommonIcon = COMMON_MENU_INLINE[item.ser_eng]
  if (CommonIcon) {
    return (
      <CommonIcon
        className={`${MENU_ICON_BOX} ${MENU_ICON_COLOR}`}
        strokeWidth={MENU_ICON_STROKE}
      />
    )
  }
  const iconKey = SERVICE_ICON_ALIASES[item.ser_eng] ?? item.ser_eng
  // 파일 아이콘이 있으면 인라인보다 마스크 우선 — 필지분석·변동이력과 동일 검정
  if (SERVICE_FILE_SVG.has(iconKey) || SERVICE_FILE_SVG.has(item.ser_eng)) {
    return <MaskGlyph src={withBasePath(`/image/serviceListIcon/${iconKey}.svg`)} />
  }
  const svgRaw = item.ser_svg?.trim() ?? ''
  if (svgRaw.startsWith('<')) {
    return (
      <span
        className={`${MENU_ICON_BOX} ${MENU_ICON_COLOR} [&_svg]:h-full [&_svg]:w-full [&_svg]:fill-none [&_svg]:stroke-current [&_svg]:[stroke-width:1] [&_svg_*]:[stroke-width:1]`}
        dangerouslySetInnerHTML={{ __html: svgRaw }}
      />
    )
  }
  return <MaskGlyph src={withBasePath(`/image/serviceListIcon/${iconKey}.svg`)} />
}

/** 내 정보 패널 — 더보기(즐겨찾기·검색·기능 목록) */
export function UserAccountMoreTab({
  onClosePanel,
  suppressSettings = false,
  onOpenSettings,
  matchHeightPx = null,
  overlayClipPath,
  onOpenSystemFeedback,
  onOpenDataUploadRequest,
  pendingApproveCount = 0,
  onOpenApproveTab,
}: Props) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const systemKey = String(searchParams.get('system') ?? '').trim()

  const [services, setServices] = useState<ServiceItem[]>([])
  const [systems, setSystems] = useState<SystemItem[]>([])
  const [bootProject, setBootProject] = useState(projectHintFromBasePath)
  const [favorites, setFavorites] = useState<string[]>(() =>
    typeof window !== 'undefined' ? loadFavorites() : []
  )
  const [menuReady, setMenuReady] = useState(false)
  const [settingOpen, setSettingOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const { ensureSystemAccess, deniedOpen, setDeniedOpen, deniedSysKey } =
    useSystemAccessGate(systems)

  const alwaysShowEngs = useMemo(() => [...ALWAYS_SHOW_ENGS_BASE], [])

  useEffect(() => {
    setFavorites(loadFavorites())
  }, [])

  useEffect(() => {
    if (!systems.length) return
    setFavorites((prev) => {
      const next = migrateFavoriteTokens(prev, systems)
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) return prev
      saveFavorites(next)
      return next
    })
  }, [systems])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      call('', 'POST', { service: 'configService', action: 'getServiceList', params: {} }),
      call('', 'POST', { service: 'configService', action: 'getSystemList', params: {} }),
      call('', 'POST', { service: 'configService', action: 'getBootProject', params: {} }),
    ])
      .then(([serRes, sysRes, bootRes]) => {
        if (cancelled) return
        const serData = serRes?.data ?? serRes
        const ser = Array.isArray(serData?.ser) ? serData.ser : []
        setServices(
          ser
            .map((s: { ser_eng?: string; ser_kor?: string; ser_svg?: string | null }) => ({
              ser_eng: String(s.ser_eng ?? '').trim(),
              ser_kor: String(s.ser_kor ?? '').trim(),
              ser_svg: s.ser_svg ?? null,
            }))
            .filter((s: ServiceItem) => s.ser_eng)
        )
        const sysData = sysRes?.data ?? sysRes
        const rows = Array.isArray(sysData?.systems) ? sysData.systems : []
        setSystems(
          rows.map(
            (s: {
              sys_key?: string
              sys_kor?: string
              serviceList?: string[]
              sys_is_private?: boolean | null
            }) => ({
              sys_key: String(s.sys_key ?? '').trim(),
              sys_kor: String(s.sys_kor ?? '').trim() || String(s.sys_key ?? '').trim(),
              serviceList: Array.isArray(s.serviceList)
                ? s.serviceList.map((k) => String(k).trim())
                : [],
              sys_is_private: s.sys_is_private === true ? true : s.sys_is_private === false ? false : null,
            })
          )
        )
        const boot = bootRes?.data ?? bootRes
        setBootProject(String(boot?.project ?? '').trim())
        setMenuReady(true)
      })
      .catch(() => {
        if (!cancelled) {
          setServices([])
          setSystems([])
          setMenuReady(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const serviceMap = useMemo(() => {
    const map = new Map(services.map((s) => [s.ser_eng, s]))
    if (!map.has('notice')) {
      map.set('notice', { ser_eng: 'notice', ser_kor: '공지사항', ser_svg: null })
    }
    if (!map.has('board')) {
      map.set('board', { ser_eng: 'board', ser_kor: '자료실', ser_svg: null })
    }
    if (!map.has(SYSTEM_FEEDBACK_ENG)) {
      map.set(SYSTEM_FEEDBACK_ENG, {
        ser_eng: SYSTEM_FEEDBACK_ENG,
        ser_kor: '시스템 불편신고',
        ser_svg: null,
      })
    }
    if (!map.has(DATA_UPLOAD_REQUEST_ENG)) {
      map.set(DATA_UPLOAD_REQUEST_ENG, {
        ser_eng: DATA_UPLOAD_REQUEST_ENG,
        ser_kor: '데이터 업로드 요청',
        ser_svg: null,
      })
    }
    const dataReqExisting = map.get(DATA_REQUEST_ENG)
    map.set(DATA_REQUEST_ENG, {
      ser_eng: DATA_REQUEST_ENG,
      ser_kor: '데이터 다운로드 요청',
      ser_svg: dataReqExisting?.ser_svg ?? null,
    })
    return map
  }, [services, bootProject])

  const homeSysByEng = useMemo(() => {
    const map = new Map<string, string>()
    for (const sys of systems) {
      for (const eng of sys.serviceList) {
        if (eng && !map.has(eng)) map.set(eng, sys.sys_key)
      }
    }
    return map
  }, [systems])

  const visibleEng = useCallback(
    (eng: string) => {
      if (!eng) return false
      if (bootProject === 'build_uj' && eng === 'riverUseLedger') return false
      return serviceMap.has(eng)
    },
    [bootProject, serviceMap]
  )

  const basicItems = useMemo(() => {
    const items = alwaysShowEngs.map((eng) => serviceMap.get(eng)).filter(
      (s): s is ServiceItem => s != null
    )
    return items
  }, [serviceMap, bootProject, alwaysShowEngs])

  const settingGroups = useMemo(() => {
    const groups: { key: string; title: string; items: ServiceItem[] }[] = []
    const basics = [
      ...alwaysShowEngs
        .map((eng) => serviceMap.get(eng))
        .filter((s): s is ServiceItem => s != null),
    ]
    if (basics.length) {
      groups.push({ key: 'basic', title: '공통', items: basics })
    }
    for (const sys of systems) {
      const seenInSystem = new Set<string>()
      const items: ServiceItem[] = []
      for (const eng of sys.serviceList) {
        if (!visibleEng(eng) || seenInSystem.has(eng)) continue
        const item = serviceMap.get(eng)
        if (!item) continue
        seenInSystem.add(eng)
        items.push(item)
      }
      if (!items.length) continue
      groups.push({ key: sys.sys_key, title: sys.sys_kor, items })
    }
    return groups
  }, [serviceMap, systems, visibleEng, bootProject, alwaysShowEngs])

  useEffect(() => {
    if (suppressSettings) setSettingOpen(false)
  }, [suppressSettings])

  const openSettings = () => {
    if (settingOpen) {
      setSettingOpen(false)
      return
    }
    onOpenSettings?.()
    setDraft(favorites)
    setSettingOpen(true)
  }

  const toggleDraft = (token: string) => {
    setDraft((prev) => (prev.includes(token) ? prev.filter((v) => v !== token) : [...prev, token]))
  }

  const confirmDraft = () => {
    setFavorites(draft)
    saveFavorites(draft)
    setSettingOpen(false)
  }

  const openService = (token: string) => {
    void (async () => {
      const { sysKey, eng } = parseFavToken(token)
      if (eng === SYSTEM_FEEDBACK_ENG) {
        onClosePanel()
        onOpenSystemFeedback?.()
        return
      }
      if (eng === DATA_UPLOAD_REQUEST_ENG) {
        onClosePanel()
        onOpenDataUploadRequest?.()
        return
      }
      const portal = PORTAL_LINKS[eng]
      if (portal) {
        onClosePanel()
        if (eng === 'dataRequest' || eng === 'dataRequestApprove') {
          window.location.assign(dataRequestNavHref())
          return
        }
        window.location.assign(withBasePathNav(portal))
        return
      }
      const home = sysKey || homeSysByEng.get(eng) || systemKey
      if (!(await ensureSystemAccess(home))) return
      if (eng === 'shapeEditor') {
        onClosePanel()
        openShapeEditorMapWindow(home || null)
        return
      }
      if (eng === 'integratedEditor') {
        onClosePanel()
        openIntegratedEditorMapWindow(home || null)
        return
      }
      const current = new URLSearchParams(Array.from(searchParams.entries()))
      const target = systems.find((s) => s.sys_key === home)
      if (home && home !== systemKey) {
        current.set('system', home)
        scrubMapSearchParamsOnSystemSwitch(current, home, target?.serviceList ?? [])
      }
      current.set('opened', getOpenedKeyForSerEng(eng))
      onClosePanel()
      router.push(`/map?${current.toString()}`)
    })()
  }

  const favoriteItems = favorites.flatMap((token) => {
    const { sysKey, eng } = parseFavToken(token)
    const svc = serviceMap.get(eng)
    if (!svc) return []
    if (!sysKey) return [{ ...svc, token }]
    const sys = systems.find((s) => s.sys_key === sysKey)
    if (!sys || !sys.serviceList.includes(eng)) return []
    return [{ ...svc, token }]
  })

  const settingsModal =
    settingOpen && typeof document !== 'undefined'
      ? createPortal(
          <>
            <button
              type="button"
              className="fixed inset-0 z-[120] bg-transparent"
              style={overlayClipPath ? { clipPath: overlayClipPath } : undefined}
              aria-label="바로가기 설정 닫기"
              onClick={() => setSettingOpen(false)}
            />
            <div
              className="fixed bottom-[7px] left-[419px] z-[130] flex w-[400px] flex-col overflow-hidden rounded-[5px] border border-border bg-background shadow-2xl dark_v2:bg-card"
              style={matchHeightPx ? { height: matchHeightPx } : undefined}
              role="dialog"
              aria-label="바로가기 설정"
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-2.5 py-2 dark_v2:bg-muted/60">
                <p className="text-xs font-medium text-foreground">바로가기 설정</p>
                <span className="text-xs tabular-nums text-muted-foreground">{draft.length}개</span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin px-3 py-1.5">
                {settingGroups.map((group) => (
                  <section key={group.key} className="mb-2 last:mb-0">
                    <h3 className="py-1 text-[11px] font-medium text-muted-foreground">{group.title}</h3>
                    <ul className="grid grid-cols-2 gap-x-1">
                      {group.items.map((item) => {
                        const token = settingFavToken(group.key, item.ser_eng)
                        const checked = draft.includes(token)
                        return (
                          <li key={token}>
                            <label className="flex cursor-pointer items-center gap-2 rounded-sm px-1 py-1 text-[11px] hover:bg-muted/50">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDraft(token)}
                                className="h-3.5 w-3.5 shrink-0 dark_v2:accent-sky-400"
                              />
                              <span className="truncate">{item.ser_kor}</span>
                            </label>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
              </div>
              <div className="flex shrink-0 items-center justify-between gap-1 border-t border-border px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => setDraft([])}
                  className="inline-flex items-center gap-1 rounded-sm border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground dark_v2:bg-muted/40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  초기화
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={confirmDraft}
                    className="inline-flex items-center gap-1 rounded-sm border border-foreground bg-foreground px-2 py-1 text-[11px] text-background dark_v2:border-sky-400/70 dark_v2:bg-sky-400/15 dark_v2:text-sky-200 dark_v2:hover:bg-sky-400/25"
                  >
                    <Check className="h-3.5 w-3.5" />
                    확인
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingOpen(false)}
                    className="inline-flex items-center gap-1 rounded-sm border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground dark_v2:bg-muted/40"
                  >
                    <X className="h-3.5 w-3.5" />
                    취소
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body
        )
      : null

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {settingsModal}
      <ResourceAccessDeniedDialog
        open={deniedOpen}
        onOpenChange={setDeniedOpen}
        resource="system"
        sysKey={deniedSysKey}
      />
      {pendingApproveCount > 0 ? (
        <div className="shrink-0 border-b border-border p-[10px]">
          <button
            type="button"
            title="승인요청 탭 열기"
            onClick={() => onOpenApproveTab?.()}
            className="flex w-full items-center justify-between gap-2 rounded-[4px] border border-border px-2.5 py-2 text-left text-[10px] text-muted-foreground hover:bg-muted/40"
          >
            <span className="min-w-0 flex-1">
              처리 대기 중인 승인요청이 {pendingApproveCount}건 있습니다.
            </span>
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </div>
      ) : null}
      <div className="shrink-0 border-b border-border px-2.5 pb-1.5 pt-1.5">
        <div className="mb-1 flex items-center justify-between">
          <p className="text-[11px] font-medium text-muted-foreground">즐겨찾기</p>
          <button
            type="button"
            onClick={openSettings}
            className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            title="바로가기 설정"
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
        {!menuReady ? (
          <div
            className={`${FAVORITE_ROW_H} flex w-full items-stretch gap-0`}
            aria-busy
            aria-label="즐겨찾기 불러오는 중"
          >
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className={`${FAVORITE_SLOT} ${FAVORITE_SKELETON_W} border-transparent`}
                aria-hidden
              >
                <span className="h-8 w-8 animate-pulse rounded bg-muted" />
                <span className="h-2.5 w-10 animate-pulse rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : favoriteItems.length === 0 ? (
          <button
            type="button"
            onClick={openSettings}
            className={`${FAVORITE_EMPTY_SLOT} border-dashed border-border text-muted-foreground hover:bg-muted/40`}
          >
            <span className="flex h-8 w-8 items-center justify-center">
              <Plus className="h-5 w-5" />
            </span>
            <span className={ICON_LABEL}>추가</span>
          </button>
        ) : (
          <FavoriteStrip items={favoriteItems} onOpen={openService} />
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-b border-border">
        <div className="shrink-0 px-2.5 pb-1.5 pt-1.5">
          <p className="mb-1 text-[11px] font-medium text-muted-foreground">공통</p>
          {basicItems.length === 0 ? (
            <p className={`${FAVORITE_ROW_H} flex items-center justify-center text-center text-xs text-muted-foreground`}>
              표시할 기능이 없습니다.
            </p>
          ) : (
            <IconStrip
              items={basicItems}
              onOpen={(token) => openService(token)}
              labelPrev="이전 공통"
              labelNext="다음 공통"
              keyOf={(item) => item.ser_eng}
            />
          )}
        </div>
      </div>
    </div>
  )
}
