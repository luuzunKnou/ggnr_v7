'use client';

/**
 * 나의지도 레이어 추가 마법사.
 * 단계 구성·화면은 dev 레이어관리의 Excel 업로드 마법사(ExlWizardModal)를 따른다.
 *  1. 파일 업로드        — SHP 세트 / Excel / CSV 선택
 *  2. 지도에 표현할 값 선택 — 필드명 행, 위치 지정(X·Y / 주소), 폴리곤·포인트, 주소 열
 *  3. 영문·한글 필드명     — 레이어명, Key, 필드 한글·영문명·목록
 *  4. 데이터 처리         — 진행률·처리 로그
 * 저장은 myMapService(소유자 확인)로만 한다. dev 전용 기능(대장·물건지·필지 테이블 분리·이력·정합성 검토)은 없다.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Info, Loader2, Upload, X } from 'lucide-react';
import { call } from '@/lib/api';
import { withBasePath } from '@/lib/basePath';
import { cn } from '@/lib/utils';
import {
  isAmbiguousJibunAddress,
  isLikelyMultiParcelAddress,
  isRoadAddressOnly,
  normalizeAddressLocal,
  normalizeAddressRows,
  normalizeRawAddressesWithGpt,
  rewriteAmbiguousJibunAsBubun,
} from '@/lib/addressBatchNormalize';
import {
  createSplitAddressBuilder,
  EMPTY_SPLIT_ADDRESS_CONFIG,
  isSplitAddressConfigReady,
  suggestionToSplitConfig,
  suggestSplitAddressColumns,
  type SplitAddressConfig,
} from '@/lib/addressSplitColumns';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import {
  PREVIEW_MAP_FEATURE_LIMIT,
  UPLOAD_CRS_OPTIONS,
  type UploadCrsCode,
} from '../userDataUpload/userDataUploadConfig';
import { useUploadCrsCandidates } from '../userDataUpload/useUploadCrsCandidates';
import {
  analyzeExcelLocation,
  parseCoordNumber,
  autoPickExcelColumns,
  coordColumnsLookUsable,
  buildExcelPreviewGeometries,
  collectUploadSources,
  detectDbfEncoding,
  detectUploadKind,
  readDbfPreview,
  readExcelWorkbook,
  readShpMeta,
  readShpPreviewGeometries,
  type RawPreviewGeometry,
  type ShpDataset,
  type TablePreview,
} from '../userDataUpload/userDataUploadParse';
import {
  EMPTY_PREVIEW,
  preparePreview,
  type UploadPreviewLayerStatus,
} from '../userDataUpload/useUserDataUploadPreviewLayer';
import { getCenter } from 'ol/extent';
import { isSqlReservedWord } from '@/lib/sqlReservedWords';
import { MyMapPreviewMap, type PreviewAdminBoundaries } from './MyMapPreviewMap';
import { CheckBox, RadioDot } from './MyMapFieldsModal';
import {
  buildGridTable,
  headerRowOptions,
  pickDefaultSheet,
  readSheetGrid,
  suggestHeader,
  type SheetGrid,
} from './myMapSheetParse';
import type * as XLSX from 'xlsx';
import { useParcelAnalysisSigunguBoundary } from '../../_mapComponents/analysisArea';

type Step = 'file' | 'confirm' | 'map' | 'fields' | 'process';
/** 빠른 올리기: 자동으로 읽은 결과를 한 번 확인하고 바로 올린다. 위치·스타일·필드는 올린 뒤 설정에서 바꾼다 */
const QUICK_STEPS: Step[] = ['file', 'confirm', 'process'];
/** 자세히 설정: 지도 표현 값·레이어명·필드명을 올리기 전에 직접 정한다 */
const DETAIL_STEPS: Step[] = ['file', 'map', 'fields', 'process'];
const STEP_LABELS: Record<Step, string> = {
  file: '파일 업로드',
  confirm: '올리기 전 확인',
  map: '위치',
  fields: '이름·필드',
  process: '데이터 처리',
};
type CoorStand = 'XY' | 'ADDR' | 'geometry';
type ConflictMode = 'drop';
type GeometryChoice = 'Polygon' | 'Point';
type KeyMode = 'auto' | 'single';

/** 3단계 필드 표 한 줄. col = 원본 머리글(또는 dbf 필드명), eng = DB 컬럼명 */
type FieldDef = {
  col: string;
  kor: string;
  eng: string;
  showList: boolean;
  /** ogc_fid(테이블 PK) 행 — 영문명 변경 불가 */
  system?: boolean;
};

function isLayerExistsError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' && /이미 존재/.test(err);
  }
  const o = err as { message?: string; error?: string; httpStatus?: number; code?: string; status?: number };
  const msg = String(o.message ?? o.error ?? '');
  return (
    o.httpStatus === 409 ||
    o.status === 409 ||
    o.code === 'LAYER_EXISTS' ||
    /이미 존재/.test(msg)
  );
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object') {
    const o = err as { message?: string; error?: string };
    return String(o.message ?? o.error ?? '오류가 발생했습니다.');
  }
  return String(err ?? '오류가 발생했습니다.');
}

type Props = {
  open: boolean;
  onClose: () => void;
  /**
   * 생성 완료 — tableName을 넘기면 지도에 해당 레이어를 켠다.
   * opts.zoom: 그 레이어 범위로 지도 이동 · opts.openSettings: 레이어 설정 창 열기
   */
  onCreated: (tableName?: string, opts?: { zoom?: boolean; openSettings?: boolean }) => void;
  /** 지도 드롭·외부에서 넘긴 파일 — 마운트 시 바로 해석 */
  initialFiles?: File[] | null;
};

function pickCreatedTableName(payload: unknown): string | undefined {
  const root = (payload as { data?: unknown })?.data ?? payload;
  const layer = (root as { layer?: { tableName?: unknown } })?.layer;
  const name = String(layer?.tableName ?? (root as { tableName?: unknown })?.tableName ?? '').trim();
  return name || undefined;
}

const OGC_FID = 'ogc_fid';
/** 테이블 시스템 컬럼 — 엑셀 컬럼 영문명으로 쓰지 않는다 */
const RESERVED_COLUMN_NAMES = new Set(['id', 'gid', OGC_FID, 'geom', 'parcel_address']);
const MAX_COLUMN_NAME_LEN = 55;
const ENG_NAME_RE = /^[a-z_][a-z0-9_]*$/;
/**
 * 엑셀 머리글 → DB 컬럼 영문명 (dev 엑셀 위저드와 같은 규칙).
 * 영문·숫자 머리글은 그대로, 한글 등은 한글→영문 사전 → 없으면 value_001 형식. 중복·예약어는 _2, _3 을 붙인다.
 */
function buildEngColumnNames(headers: string[], dict: Record<string, string>): string[] {
  const toSafe = (v: string) =>
    v
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase();
  const used = new Set(RESERVED_COLUMN_NAMES);
  return headers.map((h, i) => {
    const t = String(h ?? '').trim();
    let base = /^[A-Za-z0-9_\s-]+$/.test(t) ? toSafe(t) : '';
    if (!base && dict[t]) base = toSafe(dict[t]);
    if (!base) base = `value_${String(i + 1).padStart(3, '0')}`;
    if (/^\d/.test(base)) base = `c_${base}`;
    // «case»·«row»·«order» 같은 SQL 예약어는 컬럼 이름으로 쓸 수 없다 → «case_col»
    if (isSqlReservedWord(base)) base = `${base}_col`;
    base = base.slice(0, MAX_COLUMN_NAME_LEN);
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
    used.add(name);
    return name;
  });
}
/** 서버로 함께 보내는 원본 엑셀 행 번호 키 (저장하지 않음, 실패 목록 표시용) */
const ROW_NO_KEY = '__rowNo';
type AddrFailReason = 'empty' | 'no_jibun' | 'parse' | 'ambiguous_ri' | 'ambiguous_jibun' | 'road_address' | 'no_parcel';
const ADDR_FAIL_LABELS: Record<AddrFailReason, string> = {
  empty: '주소 없음',
  no_jibun: '지번 없음',
  parse: '읍면·리를 찾지 못함',
  ambiguous_ri: '같은 이름의 리가 여러 읍면에 있음',
  ambiguous_jibun: '지번 표기가 모호함',
  road_address: '도로명 주소를 지번으로 바꾸지 못함',
  no_parcel: '해당 지번의 필지 없음',
};
const ADDR_FAIL_ORDER: AddrFailReason[] = ['parse', 'ambiguous_ri', 'ambiguous_jibun', 'road_address', 'no_parcel', 'no_jibun', 'empty'];
/** 나눠진 주소 컬럼을 합친 값을 담는 가상 컬럼명 (서버 속성에는 저장되지 않음) */
const UNIFIED_ADDR_KEY = '__unifiedAddr';
/** X·Y 방식에서 숫자로 정리(콤마·단위 제거, 경위도 순서 보정)한 좌표를 담는 가상 컬럼명 (저장하지 않음) */
const XY_X_KEY = '__xyX';
const XY_Y_KEY = '__xyY';
/**
 * 경위도(EPSG:4326)에서 X가 위도 범위, Y가 경도 범위에 있으면 순서가 바뀐 행으로 보고 맞바꾼다.
 * 한국의 경도(120~135)와 위도(30~45)는 범위가 겹치지 않아 값만으로 확정할 수 있다.
 */
function resolveXyPair(rawX: string | undefined, rawY: string | undefined, fixLonLat: boolean) {
  const x = parseCoordNumber(rawX);
  const y = parseCoordNumber(rawY);
  if (x == null || y == null) return { x, y, swapped: false };
  if (fixLonLat && x >= 30 && x <= 45 && y >= 120 && y <= 135) return { x: y, y: x, swapped: true };
  return { x, y, swapped: false };
}
/** 주소 방식 미리보기: 지도에 도형을 그리는 앞쪽 행 수 (서버 ADDR_PREVIEW_GEOM_MAX_ROWS 이하) */
const ADDR_PREVIEW_ROWS = 50;
/** 규칙으로 필지를 못 찾은 행을 원문 그대로 OpenAI 로 정규화하는 최대 건수: 미리보기 / 저장 */
const GPT_RETRY_MAX_PREVIEW = 60;
const GPT_RETRY_MAX_SAVE = 500;
/** 주소 방식 미리보기: 매칭 건수를 세는 최대 행 수 (서버 ADDR_PREVIEW_MAX_ROWS 이하) */
const ADDR_PREVIEW_COUNT_MAX = 5000;
/** 컬럼 선택 옆에 보여 줄 샘플 값 개수 */
const SAMPLE_VALUE_COUNT = 4;
const ACCEPT = '.zip,.shp,.shx,.dbf,.prj,.cpg,.xlsx,.xls,.csv';
/** 모달이 처음 뜨는 위치(px) */
const DEFAULT_TOP = 65;
const DEFAULT_LEFT = 242;
/** 1단계(파일 업로드) 모달 너비 — 단계 표시줄(1~4단계)이 한 줄에 들어가는 폭 */
const PANEL_WIDTH = 760;
/** 2~4단계 모달 너비 (2·3단계는 오른쪽에 미리보기 지도) */
const PANEL_WIDTH_WIDE = 1500;
const FALLBACK_PANEL_HEIGHT = 600;

function safeKey(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
    .slice(0, 40);
}

function MapPreviewStatus({ status, hasCrs }: { status: UploadPreviewLayerStatus; hasCrs: boolean }) {
  if (!hasCrs) {
    return <p className="text-xs text-muted-foreground">좌표계를 고르면 지도에 미리보기가 표시됩니다.</p>;
  }
  if (status.drawn === 0 && status.failed === 0) {
    return <p className="text-xs text-muted-foreground">미리보기할 도형이 없습니다.</p>;
  }
  return (
    <p className={cn('text-xs', status.outOfKorea ? 'text-amber-600' : 'text-muted-foreground')}>
      지도 미리보기 {status.drawn}건
      {status.failed > 0 ? ` · 실패 ${status.failed}` : ''}
      {status.outOfKorea ? ' · 국내 범위 밖 — 좌표계를 확인해 주세요' : ''}
    </p>
  );
}

export function MyMapCreatePanel({ open, onClose, onCreated, initialFiles = null }: Props) {
  useParcelAnalysisSigunguBoundary(open);

  const [step, setStep] = useState<Step>('file');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 같은 영문명 레이어가 이미 있을 때 — 3단계 영문명 칸 아래 안내 */
  const [keyConflict, setKeyConflict] = useState<{ layerKey: string; existingName: string } | null>(null);
  /** true: 자세히 설정(지금까지의 4단계). false: 빠른 올리기(확인 한 번) */
  const [detailMode, setDetailMode] = useState(false);
  const flowSteps = detailMode ? DETAIL_STEPS : QUICK_STEPS;
  /**
   * 간단히 올리기 확인 화면에서 지금 확인 중인 칸: 0 레이어 이름 → 1 자동으로 읽은 내용 → 2 올리기.
   * 확인 중인 칸만 밝게, 나머지는 흐리게 그린다. 흐린 칸을 누르면 그 칸으로 돌아간다.
   */
  const [confirmStage, setConfirmStage] = useState<0 | 1 | 2>(0);
  /** 1번 칸 [확인]: 영문명 중복을 미리 검사하는 중 */
  const [checkingKey, setCheckingKey] = useState(false);
  /** 2번 칸: 필지를 못 찾은 행 목록 펼침 */
  const [showFailedRows, setShowFailedRows] = useState(false);
  const layerKeyInputRef = useRef<HTMLInputElement | null>(null);

  const [kind, setKind] = useState<'shp' | 'excel' | null>(null);
  const [shpDataset, setShpDataset] = useState<ShpDataset | null>(null);
  const [table, setTable] = useState<TablePreview | null>(null);
  /** 엑셀·CSV: 시트 선택, 병합 채운 시트 값, 머리글 시작 행(rows 인덱스)·줄 수, 행별 엑셀 행 번호 */
  const workbookRef = useRef<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sheetName, setSheetName] = useState('');
  const [grid, setGrid] = useState<SheetGrid | null>(null);
  const [headerStart, setHeaderStart] = useState(0);
  const [headerLines, setHeaderLines] = useState<1 | 2 | 3>(1);
  const [rowNos, setRowNos] = useState<number[]>([]);
  const [summaryExcluded, setSummaryExcluded] = useState(0);
  const [shpGeoms, setShpGeoms] = useState<RawPreviewGeometry[]>([]);
  /** 한글→영문 필드명 사전 (dev 엑셀 업로드와 공유) */
  const fieldNameDictRef = useRef<Record<string, string>>({});

  const [coorStand, setCoorStand] = useState<CoorStand>('geometry');
  const [geometryChoice, setGeometryChoice] = useState<GeometryChoice>('Polygon');
  const [coorX, setCoorX] = useState('');
  const [coorY, setCoorY] = useState('');
  const [coorAddr, setCoorAddr] = useState('');
  /** 주소 입력 형태: 한 컬럼 / 시도·시군구·읍면동·리·지번 컬럼 구분 */
  const [addrMode, setAddrMode] = useState<'single' | 'split'>('single');
  const [splitCfg, setSplitCfg] = useState<SplitAddressConfig>(EMPTY_SPLIT_ADDRESS_CONFIG);
  const [sourceEpsg, setSourceEpsg] = useState<UploadCrsCode>('5181');

  const [layerGroup, setLayerGroup] = useState('나의지도');
  const [layerKey, setLayerKey] = useState('');
  const [layerName, setLayerName] = useState('');
  const [stroke, setStroke] = useState('#2563eb');
  const [fill, setFill] = useState('#93c5fd');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [fillOpacity, setFillOpacity] = useState(0.5);
  /** 3단계에서 색을 직접 고른 뒤에만 미리보기에 그 색을 쓴다 (그 전에는 눈에 잘 띄는 강조색) */
  const [styleTouched, setStyleTouched] = useState(false);

  const [fieldDefs, setFieldDefs] = useState<FieldDef[]>([]);
  const [keyMode, setKeyMode] = useState<KeyMode>('auto');
  /** keyMode === 'single' 일 때 Key 열(FieldDef.col) */
  const [keyCol, setKeyCol] = useState('');

  const [processLog, setProcessLog] = useState<string[]>([]);
  const [processProgress, setProcessProgress] = useState(0);
  const [processDone, setProcessDone] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [createdTableName, setCreatedTableName] = useState<string | undefined>(undefined);
  const logScrollRef = useRef<HTMLDivElement | null>(null);

  const initialConsumedRef = useRef(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ top: DEFAULT_TOP, left: DEFAULT_LEFT });
  const dragRef = useRef({
    isDragging: false,
    startX: 0,
    startY: 0,
    startTop: 0,
    startLeft: 0,
  });

  const columns = useMemo(() => table?.columns ?? [], [table]);
  /** 컬럼의 앞쪽 값(빈 값 제외, 최대 n개) */
  const columnSamples = useCallback(
    (col: string, n = SAMPLE_VALUE_COUNT): string[] => {
      const idx = col ? columns.indexOf(col) : -1;
      if (idx < 0 || !table) return [];
      const out: string[] = [];
      for (const r of table.rows) {
        const v = String(r[idx] ?? '').trim();
        if (v) out.push(v);
        if (out.length >= n) break;
      }
      return out;
    },
    [columns, table]
  );
  /** 엑셀 컬럼명·샘플 값 기준 X/Y/주소 추천 */
  const excelRecommend = useMemo(() => {
    if (!table?.columns?.length) {
      return { x: '', y: '', address: '' };
    }
    const pick = autoPickExcelColumns(table.columns, table.rows);
    return {
      x: pick.x >= 0 ? table.columns[pick.x]! : '',
      y: pick.y >= 0 ? table.columns[pick.y]! : '',
      address: pick.address >= 0 ? table.columns[pick.address]! : '',
    };
  }, [table]);
  const splitRecommend = useMemo(
    () => (table ? suggestSplitAddressColumns(table.columns, table.rows) : null),
    [table]
  );
  /**
   * 열 구분 주소 조합기. 산 여부 열의 숫자 코드(1·2, 0·1)의 뜻을 열 전체 값으로 정하므로 표 전체로 만든다.
   * 본번·부번 열이 나뉘면 «123-4», 산 여부가 산이면 «산123-4» 로 합친다.
   */
  const splitBuilder = useMemo(() => {
    const idx = splitCfg.sanCol && table ? table.columns.indexOf(splitCfg.sanCol) : -1;
    const sanValues = idx >= 0 && table ? table.rows.map((r) => String(r[idx] ?? '')) : [];
    return createSplitAddressBuilder(splitCfg, sanValues);
  }, [splitCfg, table]);

  const clampPosition = useCallback((top: number, left: number) => {
    const el = panelRef.current;
    const w = el?.offsetWidth ?? PANEL_WIDTH;
    const h = el?.offsetHeight ?? FALLBACK_PANEL_HEIGHT;
    const maxLeft = Math.max(8, window.innerWidth - w - 8);
    const maxTop = Math.max(8, window.innerHeight - h - 8);
    return {
      top: Math.min(Math.max(8, top), maxTop),
      left: Math.min(Math.max(8, left), maxLeft),
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setPosition({ top: DEFAULT_TOP, left: DEFAULT_LEFT });
    // 화면이 작아 기본 위치가 넘치면 화면 안으로만 보정
    const id = requestAnimationFrame(() => {
      setPosition(clampPosition(DEFAULT_TOP, DEFAULT_LEFT));
    });
    return () => cancelAnimationFrame(id);
  }, [open, clampPosition]);

  const handleDragPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return;
      dragRef.current = {
        isDragging: true,
        startX: e.clientX,
        startY: e.clientY,
        startTop: position.top,
        startLeft: position.left,
      };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    [position]
  );

  useEffect(() => {
    if (!open) return;
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current.isDragging) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setPosition(
        clampPosition(dragRef.current.startTop + dy, dragRef.current.startLeft + dx)
      );
    };
    const onUp = () => {
      dragRef.current.isDragging = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [open, clampPosition]);

  useEffect(() => {
    const el = logScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [processLog]);

  const excelPick = useMemo(
    () => ({
      x: Math.max(0, columns.indexOf(coorX)),
      y: Math.max(0, columns.indexOf(coorY)),
      address: Math.max(0, columns.indexOf(coorAddr)),
      wkt: -1,
    }),
    [columns, coorX, coorY, coorAddr]
  );

  /** X·Y 열 지정 시 좌표계 추천 (지역 경계 일치율 → 좌표 범위 추정 순) */
  const [crsManual, setCrsManual] = useState(false);
  /** 경위도에서 경도·위도 순서가 바뀐 행을 자동으로 맞바꿀지 */
  const [autoSwapXY, setAutoSwapXY] = useState(true);
  const xyStats = useMemo(() => {
    if (kind !== 'excel' || coorStand !== 'XY' || !table || !coorX || !coorY) return null;
    const x = columns.indexOf(coorX);
    const y = columns.indexOf(coorY);
    if (x < 0 || y < 0) return null;
    return analyzeExcelLocation(table.rows, 'coords', { x, y, address: -1, wkt: -1 });
  }, [kind, coorStand, table, columns, coorX, coorY]);
  const crsCheck = useUploadCrsCandidates(
    xyStats && xyStats.crsGuess !== '4326' ? xyStats.extent : null
  );
  const crsCandidates = crsCheck.candidates;
  const recommendedCrs = useMemo<{ code: UploadCrsCode; source: 'boundary' | 'extent' } | null>(() => {
    if (!xyStats) return null;
    if (crsCandidates && crsCandidates.length > 0) return { code: crsCandidates[0]!.code, source: 'boundary' };
    if (xyStats.crsGuess) return { code: xyStats.crsGuess, source: 'extent' };
    return null;
  }, [xyStats, crsCandidates]);
  useEffect(() => {
    setCrsManual(false);
    setAutoSwapXY(true);
  }, [table, coorX, coorY]);
  useEffect(() => {
    if (crsManual || crsCheck.loading || !recommendedCrs) return;
    setSourceEpsg(recommendedCrs.code);
  }, [crsManual, crsCheck.loading, recommendedCrs]);

  /** 미리보기 지도를 쓰는 단계 */
  const showMapPane =
    (step === 'confirm' || step === 'map' || step === 'fields') && (kind === 'shp' || kind === 'excel');

  /** 주소 방식 미리보기: 앞쪽 행 주소 → 서버에서 필지 면 조회 (등록 전 매칭 확인용) */
  const [addrPreview, setAddrPreview] = useState<AddrPreviewState>(EMPTY_ADDR_PREVIEW);
  /** 모호한 지번(«9 2», «180~1»)을 부번(9-2, 180-1)으로 볼지. 사용자가 직접 켠다 (기본 꺼짐 = 실패 처리) */
  const [ambiguousAsBubun, setAmbiguousAsBubun] = useState(false);
  useEffect(() => {
    setAmbiguousAsBubun(false);
  }, [table]);
  const addrPreviewReqRef = useRef(0);
  /** OpenAI 키 (한 번 받아 두고 다시 쓴다. 없으면 '') */
  const openaiKeyRef = useRef<string | null>(null);
  const getOpenAiKey = async (): Promise<string> => {
    if (openaiKeyRef.current != null) return openaiKeyRef.current;
    try {
      const r = await call('', 'POST', { service: 'configService', action: 'getMapConfig', params: {} });
      openaiKeyRef.current = String((r?.data ?? r)?.OPENAI_API_KEY ?? '').trim();
    } catch {
      openaiKeyRef.current = '';
    }
    return openaiKeyRef.current;
  };
  /** 미리보기: 규칙으로 필지를 못 찾은 행을 원문 그대로 OpenAI 가 정리한 결과 (원문 → 주소 목록) */
  const gptRawMapRef = useRef(new Map<string, string[]>());
  /** OpenAI 정리를 이미 시도한 원문 (같은 행을 반복해서 보내지 않는다) */
  const gptTriedRef = useRef(new Set<string>());
  const gptBusyRef = useRef(false);
  /** OpenAI 정리 결과가 바뀌면 미리보기를 다시 계산한다 */
  const [gptTick, setGptTick] = useState(0);
  const scheduleGptRetry = (failedRaws: string[]) => {
    if (gptBusyRef.current) return;
    const todo = [...new Set(failedRaws.map((t) => t.trim()).filter((t) => t && !gptTriedRef.current.has(t)))].slice(
      0,
      GPT_RETRY_MAX_PREVIEW
    );
    if (todo.length === 0) return;
    gptBusyRef.current = true;
    void (async () => {
      try {
        todo.forEach((t) => gptTriedRef.current.add(t));
        const key = await getOpenAiKey();
        if (!key) return;
        const { lists } = await normalizeRawAddressesWithGpt(todo, { openaiKey: key });
        let changed = false;
        lists.forEach((list, i) => {
          gptRawMapRef.current.set(todo[i]!, list);
          changed = true;
        });
        if (changed) setGptTick((n) => n + 1);
      } finally {
        gptBusyRef.current = false;
      }
    })();
  };
  /**
   * 정리된 주소 → 서버 매칭 결과 캐시 (모달이 열려 있는 동안).
   * 필지 선택 방식·주소 열을 바꿨다 되돌리면 다시 조회하지 않고, 바뀐 주소만 서버에 보낸다.
   */
  const addrResultCacheRef = useRef(
    // 행 하나 = 필지 목록. parcels: 필지 수, found: 찾은 필지 수,
    // wkts: 찾은 필지 도형 (undefined = 도형을 받지 않음, 매칭 여부만 확인)
    new Map<string, { parcels: number; found: number; wkts: string[] | undefined; reason: AddrFailReason | null }>()
  );
  const addrPreviewActive =
    open &&
    showMapPane &&
    kind === 'excel' &&
    coorStand === 'ADDR' &&
    !!table &&
    (addrMode === 'single' ? !!coorAddr : isSplitAddressConfigReady(splitCfg));
  /**
   * 미리보기용 행별 주소 원문 (최대 ADDR_PREVIEW_COUNT_MAX). 주소를 만드는 방식은 저장(runProcess)과 같다.
   * 부번 해석 옵션을 켜면 모호한 지번(«9 2», «180~1»)을 부번(9-2, 180-1)으로 바꾼다
   */
  const addrRawTexts = useMemo(() => {
    if (!addrPreviewActive || !table) return [] as string[];
    const addrIdx = columns.indexOf(coorAddr);
    const raws: string[] = [];
    for (const r of table.rows) {
      if (raws.length >= ADDR_PREVIEW_COUNT_MAX) break;
      if (addrMode === 'single') {
        raws.push(String(r[addrIdx] ?? '').trim());
      } else {
        const obj: Record<string, unknown> = {};
        columns.forEach((c, k) => {
          obj[c] = r[k] ?? '';
        });
        raws.push(splitBuilder.build(obj));
      }
    }
    return raws;
  }, [addrPreviewActive, table, columns, coorAddr, addrMode, splitBuilder]);
  /** 지번 없이 도로명만 있는 행 수 (VWorld 로 지번을 조회한다는 안내용) */
  const roadOnlyCount = useMemo(
    () => addrRawTexts.reduce((n, t) => n + (isRoadAddressOnly(t) ? 1 : 0), 0),
    [addrRawTexts]
  );
  /** 부번 구분이 모호한 행 수 (옵션 체크박스 표시용, 옵션 적용 전 원문 기준) */
  const ambiguousJibunCount = useMemo(
    () => addrRawTexts.reduce((n, t) => n + (isAmbiguousJibunAddress(t) ? 1 : 0), 0),
    [addrRawTexts]
  );
  useEffect(() => {
    if (!addrPreviewActive || !table) {
      setAddrPreview(EMPTY_ADDR_PREVIEW);
      return;
    }
    const reqId = ++addrPreviewReqRef.current;
    // 전체 행(최대 ADDR_PREVIEW_COUNT_MAX)을 규칙 정리(GPT 미사용)해 매칭 건수를 세고,
    // 도형은 앞쪽 ADDR_PREVIEW_ROWS 행만 받아 그린다
    const raws = ambiguousAsBubun ? addrRawTexts.map(rewriteAmbiguousJibunAsBubun) : addrRawTexts;
    if (raws.length === 0) {
      setAddrPreview(EMPTY_ADDR_PREVIEW);
      return;
    }
    const truncated = table.rows.length > raws.length;
    const EMPTY_KEY = '[]';
    // 규칙으로 못 찾은 행은 원문 그대로 OpenAI 가 정리한 결과가 있으면 그것을 쓴다
    const gptMap = gptRawMapRef.current;
    const candidatesOf = (t: string) => (t.trim() ? (gptMap.get(t.trim()) ?? normalizeAddressLocal(t)) : []);
    const keys = raws.map((t) => JSON.stringify(candidatesOf(t)));
    const geomKeys = new Set(keys.slice(0, ADDR_PREVIEW_ROWS));
    const cache = addrResultCacheRef.current;
    const show = () => {
      let matched = 0;
      let partial = 0;
      const failedSamples: NonNullable<AddrPreviewState['failedSamples']> = [];
      const reasons: Partial<Record<AddrFailReason, number>> = {};
      const geoms: RawPreviewGeometry[] = [];
      keys.forEach((k, i) => {
        const x =
          k === EMPTY_KEY ? { parcels: 0, found: 0, wkts: [] as string[], reason: 'empty' as const } : cache.get(k);
        if (!x) return;
        if (x.found > 0) {
          if (x.found >= x.parcels) matched++;
          else partial++;
          if (i < ADDR_PREVIEW_ROWS) {
            for (const w of x.wkts ?? []) {
              const t = String(w ?? '').trim();
              if (t) geoms.push({ type: 'WKT', text: t.replace(/^\s*SRID=\d+;/i, '') });
            }
          }
        } else if (x.reason) {
          reasons[x.reason] = (reasons[x.reason] ?? 0) + 1;
          // 확인 화면 «못 찾은 행 보기»용 앞쪽 몇 건 (엑셀 행 번호·원문·사유)
          if (failedSamples.length < FAILED_SAMPLE_MAX) {
            failedSamples.push({ row: rowNos[i] ?? i + 1, text: raws[i]!.trim(), reason: x.reason });
          }
        }
      });
      setAddrPreview({
        loading: false,
        tried: raws.length,
        matched,
        partial,
        geoms,
        error: null,
        reasons,
        truncated,
        failedSamples,
      });
      // 규칙·도로명 조회로도 못 찾은 행 → 원문 그대로 OpenAI 정규화를 한 번 시도 (모호한 지번은 추정하지 않는다)
      const failedRaws: string[] = [];
      keys.forEach((k, i) => {
        const x = cache.get(k);
        const t = raws[i]!.trim();
        if (k !== EMPTY_KEY && x && x.found === 0 && t && !isAmbiguousJibunAddress(t) && !gptMap.has(t)) failedRaws.push(t);
      });
      if (failedRaws.length > 0) scheduleGptRetry(failedRaws);
    };
    // 캐시에 없는 주소, 또는 도형이 필요한데 매칭 여부만 받아 둔 주소만 서버에 보낸다
    const needsFetch = (k: string) => {
      if (k === EMPTY_KEY) return false;
      const c = cache.get(k);
      if (!c) return true;
      return geomKeys.has(k) && c.found > 0 && c.wkts === undefined;
    };
    const missing = [...new Set(keys.filter(needsFetch))];
    if (missing.length === 0) {
      show();
      return;
    }
    const timer = window.setTimeout(() => {
      setAddrPreview((p) => ({ ...p, loading: true, error: null }));
      const missingAddresses = missing.map((k) => JSON.parse(k) as string[]);
      const geomIndexes = missing.flatMap((k, i) => (geomKeys.has(k) ? [i] : []));
      void call('', 'POST', {
        service: 'myMapService',
        action: 'previewAddressGeoms',
        params: { addresses: missingAddresses, geomIndexes },
      })
        .then((res) => {
          const results = ((res?.data ?? res)?.results ?? []) as Array<{
            parcels?: number;
            found?: number;
            wkts?: string[];
            reason?: AddrFailReason | null;
          }>;
          missing.forEach((k, i) => {
            const x = results[i];
            if (!x) return;
            const withGeom = geomKeys.has(k);
            cache.set(k, {
              parcels: Number(x.parcels) || 0,
              found: Number(x.found) || 0,
              wkts: withGeom ? (Array.isArray(x.wkts) ? x.wkts : []) : cache.get(k)?.wkts,
              reason: x.reason ?? null,
            });
          });
          if (reqId !== addrPreviewReqRef.current) return;
          show();
        })
        .catch((e) => {
          if (reqId !== addrPreviewReqRef.current) return;
          setAddrPreview({
            ...EMPTY_ADDR_PREVIEW,
            tried: raws.length,
            error: e instanceof Error ? e.message : String(e),
          });
        });
    }, 300);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- scheduleGptRetry 는 ref 만 쓴다
  }, [addrPreviewActive, table, addrRawTexts, ambiguousAsBubun, gptTick]);

  const previewGeometries = useMemo((): RawPreviewGeometry[] => {
    if (kind === 'shp') return shpGeoms;
    if (kind === 'excel' && coorStand === 'ADDR') return addrPreview.geoms;
    if (kind === 'excel' && coorStand === 'XY' && coorX && coorY && table) {
      const fix = sourceEpsg === '4326' && autoSwapXY;
      const rows = fix
        ? table.rows.map((row) => {
            const p = resolveXyPair(row[excelPick.x], row[excelPick.y], true);
            if (!p.swapped) return row;
            const next = [...row];
            next[excelPick.x] = String(p.x);
            next[excelPick.y] = String(p.y);
            return next;
          })
        : table.rows;
      return buildExcelPreviewGeometries(rows, 'coords', excelPick, PREVIEW_MAP_FEATURE_LIMIT);
    }
    return [];
  }, [kind, shpGeoms, coorStand, coorX, coorY, table, excelPick, addrPreview.geoms, sourceEpsg, autoSwapXY]);

  const previewEnabled = open && showMapPane && previewGeometries.length > 0;
  // 미리보기 지도는 모달 안에 그린다 (메인 지도는 움직이지 않는다)
  const previewCrs: UploadCrsCode | '' =
    // 주소 방식은 서버가 돌려준 지적 도형(EPSG:5181) 기준
    kind === 'excel' && coorStand === 'ADDR' ? '5181' : sourceEpsg;
  const preparedPreview = useMemo(
    () =>
      previewEnabled && previewCrs && previewGeometries.length > 0
        ? preparePreview(previewGeometries, previewCrs)
        : EMPTY_PREVIEW,
    [previewEnabled, previewCrs, previewGeometries]
  );
  const mapPreview: UploadPreviewLayerStatus = {
    drawn: preparedPreview.drawn,
    failed: preparedPreview.failed,
    outOfKorea: preparedPreview.outOfKorea,
  };

  /** 이 시스템의 시군 경계 (미리보기 지도에 표시, 열 때 1회) */
  const [adminBoundaries, setAdminBoundaries] = useState<PreviewAdminBoundaries | null>(null);
  useEffect(() => {
    if (!open || adminBoundaries) return;
    let cancelled = false;
    void call('', 'POST', { service: 'myMapService', action: 'previewAdminBoundaries', params: {} })
      .then((res) => {
        if (cancelled) return;
        const d = (res?.data ?? res) as Partial<PreviewAdminBoundaries>;
        setAdminBoundaries({ sgg: Array.isArray(d?.sgg) ? d.sgg : [] });
      })
      .catch(() => {
        if (!cancelled) setAdminBoundaries({ sgg: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [open, adminBoundaries]);

  /** 도형이 이 시스템 시군 안/밖 어디에 그려지는지 — 좌표계가 맞는지 판단하는 핵심 정보 */
  const [regionSummary, setRegionSummary] = useState<RegionSummary | null>(null);
  const regionReqRef = useRef(0);
  useEffect(() => {
    const geoms = preparedPreview.geometries4326;
    if (!showMapPane || geoms.length === 0) {
      setRegionSummary(null);
      return;
    }
    const reqId = ++regionReqRef.current;
    setRegionSummary((p) => (p ? { ...p, loading: true } : { loading: true, total: 0, systemSgg: [], regions: [], outside: 0, available: true }));
    const timer = window.setTimeout(() => {
      // 도형마다 범위 중심점 1개 (최대 500개 — 서버 REGION_SUMMARY_MAX_POINTS)
      const points = geoms.slice(0, 500).map((g) => getCenter(g.getExtent()));
      void call('', 'POST', { service: 'myMapService', action: 'previewRegionSummary', params: { points } })
        .then((res) => {
          if (reqId !== regionReqRef.current) return;
          const d = (res?.data ?? res) as Partial<RegionSummary>;
          setRegionSummary({
            loading: false,
            available: d?.available !== false,
            total: Number(d?.total ?? points.length),
            systemSgg: Array.isArray(d?.systemSgg) ? d.systemSgg : [],
            regions: Array.isArray(d?.regions) ? d.regions : [],
            outside: Number(d?.outside ?? 0),
          });
        })
        .catch(() => {
          if (reqId !== regionReqRef.current) return;
          setRegionSummary(null);
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [showMapPane, preparedPreview.geometries4326]);

  /** 3단계 필드 표 초기값 (ogc_fid 행 + 각 컬럼) */
  const buildFieldDefs = (cols: string[], forShp: boolean): FieldDef[] => {
    const engs = forShp ? cols : buildEngColumnNames(cols, fieldNameDictRef.current);
    const listCount = Math.min(3, cols.length);
    const rows: FieldDef[] = cols.map((c, i) => ({
      col: c,
      kor: c,
      eng: engs[i]!,
      showList: i < listCount,
    }));
    const hasOgc = cols.some((c) => c.toLowerCase() === OGC_FID);
    return hasOgc
      ? rows.map((r) => (r.col.toLowerCase() === OGC_FID ? { ...r, system: true, eng: OGC_FID } : r))
      : [{ col: OGC_FID, kor: '고유번호', eng: OGC_FID, showList: false, system: true }, ...rows];
  };

  /** 머리글(시작 행·줄 수) 기준으로 표·컬럼 추천·필드 기본값을 다시 만든다 */
  /** @returns 위치(주소 열 또는 X·Y 열)를 자동으로 찾았는지 */
  const applyExcelTable = (g: SheetGrid, start: number, lines: 1 | 2 | 3): boolean => {
    const built = buildGridTable(g, start, lines);
    const preview: TablePreview = { columns: built.columns, rows: built.rows, totalCount: built.totalCount };
    setHeaderStart(start);
    setHeaderLines(lines);
    setRowNos(built.rowNos);
    setSummaryExcluded(built.excludedSummary);
    setTable(preview);
    const pick = autoPickExcelColumns(preview.columns, preview.rows);
    // X·Y 열은 이름만이 아니라 값이 실제 좌표일 때만 위치로 쓴다 (값이 비었거나 1·2 같은 번호면 주소를 쓴다)
    const hasXyNames = pick.x >= 0 && pick.y >= 0;
    const preferXy = hasXyNames && coordColumnsLookUsable(preview.rows, pick.x, pick.y);
    const splitSuggest = suggestionToSplitConfig(suggestSplitAddressColumns(preview.columns, preview.rows));
    const splitReady = isSplitAddressConfigReady(splitSuggest);
    // 주소 한 컬럼이 없고 읍면동·지번 컬럼이 있으면 컬럼 구분 모드로 시작
    // 열 구분(읍면동·지번 열)이 있고, 한 열 주소가 «주소·소재지» 같은 이름으로 분명하지 않으면 열 구분으로 시작
    // («지번» 열 하나나 데이터로만 고른 열은 완전한 주소가 아니다)
    const pickedAddrName = pick.address >= 0 ? preview.columns[pick.address]! : '';
    const addrNamedFull = /주소|소재지|도로명|위치|address|addr|location/i.test(pickedAddrName);
    // 주소 열과 따로 «지번» 열이 있으면 열 구분으로 시작한다: 주소 열은 읍면동 칸, 지번 열은 지번 칸 (소재지 + 지번 으로 나뉜 엑셀)
    const addrColName = pick.address >= 0 ? preview.columns[pick.address]! : '';
    const sepJibunCol =
      preview.columns.find((c) => c !== addrColName && /지번|번지/.test(c) && !/도로명/.test(c)) ?? '';
    const splitByNames = !preferXy && splitReady && !addrNamedFull;
    const jibunSeparate = !preferXy && pick.address >= 0 && !!sepJibunCol && !splitByNames;
    const useSplit = splitByNames || jibunSeparate;
    setSplitCfg(
      jibunSeparate ? { ...EMPTY_SPLIT_ADDRESS_CONFIG, emdCol: addrColName, jibunCol: sepJibunCol } : splitSuggest
    );
    setAddrMode(useSplit ? 'split' : 'single');
    setCoorStand(preferXy ? 'XY' : pick.address >= 0 || useSplit ? 'ADDR' : 'XY');
    // 주소를 쓰는데 좌표 열 이름만 있는 경우, 자세히 설정에서 바꿀 수 있게 열은 그대로 채워 둔다
    setCoorX(pick.x >= 0 ? preview.columns[pick.x]! : '');
    setCoorY(pick.y >= 0 ? preview.columns[pick.y]! : '');
    const addrCol = pick.address >= 0 ? preview.columns[pick.address]! : '';
    setCoorAddr(addrCol);
    setFieldDefs(buildFieldDefs(preview.columns, false));
    // 기본 고유값은 DB PK(ogc_fid). 원하면 3단계에서 기존 열로 바꾼다
    setKeyMode('auto');
    setKeyCol('');
    return preferXy || pick.address >= 0 || (useSplit && splitReady);
  };

  /** 시트를 읽고 머리글을 추천해 표를 만든다. @returns 위치를 자동으로 찾았는지 */
  const loadSheet = (wb: XLSX.WorkBook, name: string): boolean => {
    const g = readSheetGrid(wb, name);
    setSheetName(name);
    setGrid(g);
    const h = suggestHeader(g);
    return applyExcelTable(g, h.start, h.lines);
  };

  /** 이미 있는 레이어 영문명과 겹치지 않게 «_2», «_3» … 을 붙인다 (조회에 실패하면 그대로) */
  const uniqueLayerKey = async (base: string): Promise<string> => {
    try {
      const res = await call('', 'POST', { service: 'myMapService', action: 'listMyLayers', params: { q: '' } });
      const used = new Set(
        ((res?.data ?? res)?.layers ?? []).map((l: { layerKey?: string }) => String(l.layerKey ?? '').toLowerCase())
      );
      if (!used.has(base.toLowerCase())) return base;
      for (let n = 2; n < 1000; n++) {
        const next = safeKey(`${base}_${n}`);
        if (!used.has(next.toLowerCase())) return next;
      }
    } catch {
      /* 서버의 중복 검사(409)에 맡긴다 */
    }
    return base;
  };

  const resetProcess = () => {
    setProcessLog([]);
    setProcessProgress(0);
    setProcessDone(false);
    setProcessError(null);
    setCreatedTableName(undefined);
  };

  const onPickFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || (Array.isArray(fileList) ? fileList.length === 0 : fileList.length === 0)) return;
    setError(null);
    setBusy(true);
    resetProcess();
    try {
      const files = Array.from(fileList);
      const sources = await collectUploadSources(files);
      const detected = detectUploadKind(sources);
      if (detected.kind === 'none') {
        setError(detected.message || '지원하지 않는 파일입니다.');
        return;
      }
      if (detected.kind === 'shp') {
        const ds = detected.datasets[0];
        if (!ds?.parts.shp || !ds.parts.shx || !ds.parts.dbf) {
          setError('shp·shx·dbf가 모두 필요합니다.');
          return;
        }
        setKind('shp');
        setShpDataset(ds);
        setCoorStand('geometry');
        setLayerKey(await uniqueLayerKey(safeKey(ds.name)));
        setLayerName(ds.name);
        const preview = await readDbfPreview(ds.parts.dbf, await detectDbfEncoding(ds), 50);
        setTable(preview);
        // SHP 테이블 PK(ogc_fid)를 기본 key로 — 속성 고유값은 3단계·필드설정에서 변경 가능
        setFieldDefs(buildFieldDefs(preview.columns, true));
        setKeyMode('auto');
        setKeyCol('');
        const geoms = await readShpPreviewGeometries(ds, PREVIEW_MAP_FEATURE_LIMIT);
        setShpGeoms(geoms);
        let crsKnown = false;
        try {
          const meta = await readShpMeta(ds);
          if (meta.crs) {
            setSourceEpsg(meta.crs);
            crsKnown = true;
          }
        } catch {
          /* keep default */
        }
        // 좌표계 파일(.prj)로 좌표계를 알면 바로 확인 단계, 모르면 직접 고르게 한다
        setDetailMode(!crsKnown);
        setConfirmStage(0);
        setStep(crsKnown ? 'confirm' : 'map');
        return;
      }
      setKind('excel');
      setShpDataset(null);
      setShpGeoms([]);
      // 한글 머리글 → 영문 컬럼명 사전 (없거나 실패하면 value_NNN)
      try {
        const r = await call('', 'POST', { service: 'excelUploadService', action: 'readExcelFieldNameMap', params: {} });
        const m = (r?.data ?? r)?.map;
        fieldNameDictRef.current = m && typeof m === 'object' ? (m as Record<string, string>) : {};
      } catch {
        fieldNameDictRef.current = {};
      }
      const wb = await readExcelWorkbook(detected.file);
      if (wb.SheetNames.length === 0) {
        setError('시트가 없습니다.');
        return;
      }
      workbookRef.current = wb;
      setSheetNames(wb.SheetNames);
      const locationFound = loadSheet(wb, pickDefaultSheet(wb));
      const baseName = detected.file.name.replace(/\.[^.]+$/, '');
      setLayerKey(await uniqueLayerKey(safeKey(baseName)));
      setLayerName(baseName);
      // 위치(주소·X·Y 열)를 자동으로 찾았으면 확인 한 번으로 올리고, 못 찾았으면 직접 고르는 단계로
      setDetailMode(!locationFound);
      setConfirmStage(0);
      setStep(locationFound ? 'confirm' : 'map');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) {
      initialConsumedRef.current = false;
      return;
    }
    if (initialConsumedRef.current) return;
    if (!initialFiles?.length) return;
    initialConsumedRef.current = true;
    void onPickFiles(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 드롭 직후 1회만
  }, [open, initialFiles]);

  /** 2단계 → 3단계 */
  const goFields = () => {
    setError(null);
    if (kind === 'excel') {
      if (coorStand === 'XY' && (!coorX || !coorY)) {
        setError('X·Y 좌표 열을 선택하세요.');
        return;
      }
      if (coorStand === 'ADDR' && addrMode === 'single' && !coorAddr) {
        setError('주소 열을 선택하세요.');
        return;
      }
      if (coorStand === 'ADDR' && addrMode === 'split' && !isSplitAddressConfigReady(splitCfg)) {
        setError('읍면동·지번 열을 선택하세요.');
        return;
      }
    }
    setStep('fields');
  };

  /** 3단계 입력 검사. 문제 없으면 null */
  const validateFields = (): string | null => {
    if (!layerGroup.trim() || !layerKey.trim() || !layerName.trim()) {
      return '그룹명·레이어 영문명·한글명을 입력하세요.';
    }
    if (!fieldDefs.some((f) => f.showList)) return '목록·검색 필드를 하나 이상 선택하세요.';
    if (keyMode === 'single' && !keyCol) return 'Key로 쓸 열을 선택하세요.';
    if (kind === 'excel') {
      const seen = new Map<string, string>();
      for (const f of fieldDefs) {
        if (f.system) continue;
        const eng = f.eng.trim();
        if (!ENG_NAME_RE.test(eng) || eng.length > MAX_COLUMN_NAME_LEN) {
          return `영문명 «${eng || '(빈 값)'}»(${f.kor || f.col})은 영문 소문자·숫자·_ 만, 영문으로 시작해 ${MAX_COLUMN_NAME_LEN}자 이내로 입력하세요.`;
        }
        if (RESERVED_COLUMN_NAMES.has(eng)) return `영문명 «${eng}»은 시스템 컬럼이라 쓸 수 없습니다.`;
        if (isSqlReservedWord(eng)) {
          return `영문명 «${eng}»(${f.kor || f.col})은 데이터베이스 예약어라 쓸 수 없습니다. 예: ${eng}_col`;
        }
        const prev = seen.get(eng);
        if (prev) return `영문명 «${eng}»이 겹칩니다 (${prev}, ${f.kor || f.col}).`;
        seen.set(eng, f.kor || f.col);
      }
      // 단일 Key 열: 빈 값·중복 검사 (dev 위저드의 Key 중복 검사와 같은 목적)
      if (keyMode === 'single' && table) {
        const idx = columns.indexOf(keyCol);
        if (idx >= 0) {
          const seenVals = new Set<string>();
          let blank = 0;
          let dup = 0;
          for (const r of table.rows) {
            const v = String(r[idx] ?? '').trim();
            if (!v) blank++;
            else if (seenVals.has(v)) dup++;
            else seenVals.add(v);
          }
          if (blank > 0 || dup > 0) {
            return `Key 열 «${keyCol}»에 빈 값 ${blank}건, 중복 ${dup}건이 있습니다. 다른 열을 고르거나 «고유번호 자동 부여»를 쓰세요.`;
          }
        }
      }
    }
    return null;
  };

  /** 주소 열을 정규화해 행마다 후보 주소(__normAddrs)를 붙인다. OpenAI 호출은 브라우저에서 직접 수행 */
  const attachNormalizedAddresses = async (
    rows: Record<string, unknown>[],
    addrCol: string,
    log: (line: string) => void
  ): Promise<Record<string, unknown>[]> => {
    const originals = rows.map((r) => String(r[addrCol] ?? ''));
    const ambiguousRows = originals.filter(isAmbiguousJibunAddress).length;
    const raws = ambiguousAsBubun ? originals.map(rewriteAmbiguousJibunAsBubun) : originals;
    if (ambiguousRows > 0) {
      log(
        ambiguousAsBubun
          ? `  지번 표기가 모호한 ${ambiguousRows}행: 숫자 사이 공백·~를 부번(-)으로 보고 처리`
          : `  지번 표기가 모호한 ${ambiguousRows}행: 추정하지 않고 실패로 남김`
      );
    }
    let openaiKey = '';
    // 규칙으로 처리되지 않는 복수 필지 의심 행이 있을 때만 키를 받아 온다
    const needGpt = raws.some((t) => t.trim() && isLikelyMultiParcelAddress(t));
    if (needGpt) {
      try {
        const r = await call('', 'POST', { service: 'configService', action: 'getMapConfig', params: {} });
        openaiKey = String((r?.data ?? r)?.OPENAI_API_KEY ?? '').trim();
      } catch {
        openaiKey = '';
      }
    }
    const { rows: norm, summary } = await normalizeAddressRows(raws, {
      openaiKey,
      onProgress: (d, t) => setProcessProgress(25 + Math.round((d / Math.max(1, t)) * 20)),
    });
    log(`주소 ${summary.total}건 정규화 (규칙 정리)`);
    if (summary.multi > 0) log(`  복수 필지 의심 ${summary.multi}행`);
    if (summary.gptOk > 0) log(`  GPT 처리 ${summary.gptOk}행`);
    if (summary.noKey > 0) log(`  OpenAI 키 없음 — 규칙 정리만 적용 ${summary.noKey}행`);
    if (summary.gptFallback > 0) {
      log(`  GPT 실패로 규칙 정리 대체 ${summary.gptFallback}행${summary.gptError ? ` (${summary.gptError})` : ''}`);
    }
    // 규칙으로 필지를 못 찾은 행은 규칙 정리 없이 원문 그대로 OpenAI 로 정규화해 다시 시도한다
    const retried = await retryUnresolvedWithGpt(raws, norm, log);
    return rows.map((r, i) => ({ ...r, __normAddrs: retried.get(i) ?? norm[i] ?? [] }));
  };

  /**
   * 지금 규칙·도로명 조회로 필지를 못 찾는 행을 가려, 그 행의 원문을 OpenAI 로 정규화한 주소 목록을 돌려준다.
   * (모호한 지번·빈 주소는 제외, GPT 가 입력에 없는 숫자·읍면을 만들면 버린다)
   */
  const retryUnresolvedWithGpt = async (
    raws: string[],
    norm: string[][],
    log: (line: string) => void
  ): Promise<Map<number, string[]>> => {
    const out = new Map<number, string[]>();
    const key = await getOpenAiKey();
    if (!key) return out;
    // 1) 지금 결과로 필지를 찾는지 서버에 물어본다 (도형은 받지 않는다)
    const found: number[] = new Array(raws.length).fill(-1);
    const CHUNK = 1000;
    try {
      for (let b = 0; b < raws.length; b += CHUNK) {
        const res = await call('', 'POST', {
          service: 'myMapService',
          action: 'previewAddressGeoms',
          params: { addresses: norm.slice(b, b + CHUNK), geomIndexes: [] },
        });
        const results = ((res?.data ?? res)?.results ?? []) as Array<{ found?: number }>;
        results.forEach((r, k) => {
          found[b + k] = Number(r?.found) || 0;
        });
      }
    } catch {
      return out;
    }
    const failedIdx: number[] = [];
    raws.forEach((t, i) => {
      const text = t.trim();
      if (text && found[i] === 0 && !isAmbiguousJibunAddress(text)) failedIdx.push(i);
    });
    if (failedIdx.length === 0) return out;
    // 같은 원문은 한 번만 보낸다
    const uniqTexts = [...new Set(failedIdx.map((i) => raws[i]!.trim()))];
    const sendTexts = uniqTexts.slice(0, GPT_RETRY_MAX_SAVE);
    log(`규칙으로 필지를 못 찾은 주소 ${failedIdx.length}행 → 원문 그대로 OpenAI 로 정규화 (${sendTexts.length}건)`);
    if (uniqTexts.length > sendTexts.length) {
      log(`  한 번에 ${GPT_RETRY_MAX_SAVE}건까지만 보냅니다. 나머지 ${uniqTexts.length - sendTexts.length}건은 규칙 정리 결과를 씁니다.`);
    }
    const { lists, summary } = await normalizeRawAddressesWithGpt(sendTexts, { openaiKey: key });
    const byText = new Map<string, string[]>();
    lists.forEach((list, k) => byText.set(sendTexts[k]!, list));
    for (const i of failedIdx) {
      const list = byText.get(raws[i]!.trim());
      if (list) out.set(i, list);
    }
    log(`  OpenAI 정규화 ${summary.ok}건 반영${summary.rejected ? ` · 입력에 없는 숫자·읍면이 섞여 버림 ${summary.rejected}건` : ''}${summary.fallback ? ` · 결과 없음 ${summary.fallback}건` : ''}`);
    if (summary.error) log(`  OpenAI 오류: ${summary.error}`);
    return out;
  };

  /** 같은 영문명 레이어가 있으면 3단계로 돌아가 영문명 칸에 포커스하고 안내한다 */
  const showKeyConflict = (existingName: string) => {
    setKeyConflict({ layerKey, existingName });
    // 간단히 올리기면 레이어 이름 칸으로 돌아가 영문명을 고치게 한다
    setConfirmStage(0);
    setStep(detailMode ? 'fields' : 'confirm');
  };
  /** 간단히 올리기 1번 칸 [확인] — 영문명 중복을 이 자리에서 미리 검사한다 (올리기 직전에 되돌아오지 않게) */
  const confirmLayerName = async () => {
    setCheckingKey(true);
    try {
      const res = await call('', 'POST', { service: 'myMapService', action: 'listMyLayers', params: { q: '' } });
      const layers = ((res?.data ?? res)?.layers ?? []) as Array<{ layerKey?: string; layerName?: string }>;
      const dup = layers.find((l) => String(l.layerKey ?? '').toLowerCase() === layerKey.toLowerCase());
      if (dup) {
        setKeyConflict({ layerKey, existingName: String(dup.layerName ?? '') });
        return;
      }
    } catch {
      /* 목록을 못 읽으면 올릴 때 서버의 중복 검사(409)에 맡긴다 */
    } finally {
      setCheckingKey(false);
    }
    setKeyConflict(null);
    setConfirmStage(1);
  };
  useEffect(() => {
    if (!keyConflict || (step !== 'fields' && step !== 'confirm')) return;
    const id = requestAnimationFrame(() => {
      const el = layerKeyInputRef.current;
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus();
      el.select();
    });
    return () => cancelAnimationFrame(id);
  }, [keyConflict, step]);

  /** 3단계 «데이터 처리» → (영문명 중복 확인) → 4단계로 넘어가 저장 실행 */
  const startProcess = async (conflictMode?: ConflictMode) => {
    setError(null);
    const msg = validateFields();
    if (msg) {
      setError(msg);
      return;
    }
    if (!conflictMode) {
      try {
        const res = await call('', 'POST', { service: 'myMapService', action: 'listMyLayers', params: { q: '' } });
        const layers = ((res?.data ?? res)?.layers ?? []) as Array<{ layerKey?: string; layerName?: string }>;
        const dup = layers.find((l) => String(l.layerKey ?? '').toLowerCase() === layerKey.toLowerCase());
        if (dup) {
          showKeyConflict(String(dup.layerName ?? ''));
          return;
        }
      } catch {
        /* 목록을 못 읽으면 서버의 중복 검사(409)에 맡긴다 */
      }
    }
    setKeyConflict(null);
    setStep('process');
    void runProcess(conflictMode);
  };

  const runProcess = async (conflictMode?: ConflictMode) => {
    resetProcess();
    setBusy(true);
    const lines: string[] = [];
    const log = (line: string) => {
      lines.push(line);
      setProcessLog([...lines]);
    };
    try {
      const style = { stroke, fill, strokeWidth, fillOpacity };
      const ogcDef = fieldDefs.find((f) => f.system);
      const ogcFid = { korName: ogcDef?.kor || '고유번호', showList: !!ogcDef?.showList };
      log(`레이어: ${layerGroup} / ${layerName} (${layerKey})`);
      if (kind === 'excel' && table) {
        setProcessProgress(5);
        // 2단계에서 만든 표가 시트 전체 (병합 채움·합계 행 제외 완료)
        let allRows = table.rows.map((row, ri) => {
          const obj: Record<string, unknown> = { [ROW_NO_KEY]: rowNos[ri] ?? ri + 1 };
          columns.forEach((c, i) => {
            obj[c] = row[i] ?? '';
          });
          return obj;
        });
        const headerFrom = (grid?.rowOffset ?? 0) + headerStart + 1;
        log(
          `파일 읽기: «${sheetName}» 시트 ${allRows.length}행 · 필드 ${columns.length}개 (머리글 ${headerFrom}행${
            headerLines > 1 ? `~${headerFrom + headerLines - 1}행 합침` : ''
          })`
        );
        if (summaryExcluded > 0) log(`  합계·소계 행 ${summaryExcluded}건 제외`);
        setProcessProgress(20);
        let addrColForServer = coorAddr;
        if (coorStand === 'ADDR') {
          if (addrMode === 'split') {
            // 나눠진 컬럼을 한 주소로 합쳐 가상 컬럼에 담는다 (속성 컬럼에는 저장되지 않음)
            allRows = allRows.map((r) => ({ ...r, [UNIFIED_ADDR_KEY]: splitBuilder.build(r) }));
            addrColForServer = UNIFIED_ADDR_KEY;
            log('주소: 시도·시군구·읍면동·리·지번 열을 합쳐 사용');
          } else {
            log(`주소: «${coorAddr}» 열 사용`);
          }
          allRows = await attachNormalizedAddresses(allRows, addrColForServer, log);
          log(geometryChoice === 'Polygon' ? '표현: 필지 모양(폴리곤)' : '표현: 점(필지 중심)');
        } else {
          log(`좌표: X «${coorX}», Y «${coorY}» · EPSG:${sourceEpsg}`);
          const fix = sourceEpsg === '4326' && autoSwapXY;
          const swappedRowNos: number[] = [];
          allRows = allRows.map((r) => {
            const p = resolveXyPair(String(r[coorX] ?? ''), String(r[coorY] ?? ''), fix);
            if (p.swapped) swappedRowNos.push(Number(r[ROW_NO_KEY]) || 0);
            // 서버는 Number() 로 읽으므로 좌표가 없으면 NaN 이 되는 문자열을 보낸다
            return { ...r, [XY_X_KEY]: p.x ?? 'NaN', [XY_Y_KEY]: p.y ?? 'NaN' };
          });
          if (swappedRowNos.length > 0) {
            const head = swappedRowNos.slice(0, 20).join(', ');
            log(
              `  경도·위도 순서가 바뀐 ${swappedRowNos.length}행을 맞바꿔 저장 (엑셀 행 ${head}${swappedRowNos.length > 20 ? ' …' : ''})`
            );
          }
        }
        setProcessProgress(50);
        // 원본 머리글 → 3단계에서 정한 영문 컬럼명
        const engOf = new Map(fieldDefs.filter((f) => !f.system).map((f) => [f.col, f.eng.trim()]));
        const toEng = (c: string) => engOf.get(c) ?? c;
        const colDefs = fieldDefs
          .filter((f) => !f.system)
          .map((f) => ({
            define_field_name: f.eng.trim(),
            define_field_kor_name: f.kor.trim() || f.col,
            define_field_is_key: keyMode === 'single' && f.col === keyCol,
            define_field_show_list: f.showList,
            define_field_show_search: f.showList,
          }));
        const engRows = allRows.map((r) => {
          const o: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(r)) o[engOf.has(k) ? toEng(k) : k] = v;
          return o;
        });
        log(`Key: ${keyMode === 'auto' ? '고유번호 자동 부여(ogc_fid)' : `«${keyCol}» → ${toEng(keyCol)}`}`);
        log('서버에 테이블 생성·데이터 저장 중…');
        setProcessProgress(60);
        const res = await call('', 'POST', {
          service: 'myMapService',
          action: 'createFromExcel',
          params: {
            layerKey,
            layerName,
            layerGroup,
            keyField: keyMode === 'auto' ? OGC_FID : toEng(keyCol),
            ogcFid,
            columns: colDefs,
            rows: engRows,
            coorStand: coorStand === 'ADDR' ? 'ADDR' : 'XY',
            coorX: coorStand === 'XY' ? XY_X_KEY : toEng(coorX),
            coorY: coorStand === 'XY' ? XY_Y_KEY : toEng(coorY),
            coorAddr: addrColForServer === UNIFIED_ADDR_KEY ? addrColForServer : toEng(addrColForServer),
            sourceEpsg: Number(sourceEpsg),
            // 올린 뒤 «위치 설정» 창이 기본값으로 쓰는 위치 지정 설정 (DB 컬럼명 기준)
            locationConfig:
              coorStand === 'XY'
                ? { kind: 'XY', xCol: toEng(coorX), yCol: toEng(coorY), sourceEpsg: Number(sourceEpsg), autoSwap: autoSwapXY }
                : addrMode === 'split'
                  ? {
                      kind: 'ADDR',
                      mode: 'split',
                      ambiguousAsBubun,
                      split: {
                        sidoCol: splitCfg.sidoCol ? toEng(splitCfg.sidoCol) : '',
                        sidoFixed: splitCfg.sidoFixed,
                        sigunguCol: splitCfg.sigunguCol ? toEng(splitCfg.sigunguCol) : '',
                        sigunguFixed: splitCfg.sigunguFixed,
                        emdCol: splitCfg.emdCol ? toEng(splitCfg.emdCol) : '',
                        riCol: splitCfg.riCol ? toEng(splitCfg.riCol) : '',
                        jibunCol: splitCfg.jibunCol ? toEng(splitCfg.jibunCol) : '',
                        bubunCol: splitCfg.bubunCol ? toEng(splitCfg.bubunCol) : '',
                        sanCol: splitCfg.sanCol ? toEng(splitCfg.sanCol) : '',
                      },
                    }
                  : {
                      kind: 'ADDR',
                      mode: 'single',
                      addrCol: toEng(coorAddr),
                      ambiguousAsBubun,
                    },
            geomType: coorStand === 'ADDR' && geometryChoice === 'Polygon' ? 'POLYGON' : 'POINT',
            style,
            ...(conflictMode ? { conflictMode } : {}),
          },
        });
        const data = (res?.data ?? res) as {
          rowCount?: number;
          geomFilled?: number;
          geomMissing?: number;
          addrFailCounts?: Partial<Record<AddrFailReason, number>>;
          addrFailures?: Array<{ row: number; address: string; normalized: string; reason: AddrFailReason }>;
          parcelTotal?: number;
          parcelMatched?: number;
          partialRowCount?: number;
          partialRows?: Array<{ row: number; address: string; missing: string[] }>;
          roadStats?: { looked: number; converted: number; networkError: boolean };
        };
        log(`저장 완료: ${data?.rowCount ?? allRows.length}행`);
        if (typeof data?.geomFilled === 'number') {
          log(
            `  도형 생성 ${data.geomFilled}건${data.geomMissing ? ` · 도형 없음 ${data.geomMissing}건` : ''}`
          );
        }
        if (typeof data?.parcelTotal === 'number') {
          log(
            `  필지 목록: 필지 ${data.parcelTotal}개 중 ${data.parcelMatched ?? 0}개 찾음 (행마다 필지 목록 테이블에 저장)`
          );
        }
        if (data?.roadStats && data.roadStats.looked > 0) {
          log(`  도로명 주소 ${data.roadStats.looked}건을 VWorld 로 조회해 ${data.roadStats.converted}건의 지번 주소를 받음`);
          if (data.roadStats.networkError) log('  VWorld 에 연결하지 못한 도로명 주소가 있습니다 (연결·API 키 확인). 해당 행은 위치 없이 저장됩니다.');
        }
        if (data?.partialRowCount) {
          log(`한 셀의 여러 필지 중 일부만 찾은 행 ${data.partialRowCount}건 (찾은 필지만 도형으로 저장)`);
          for (const p of (data.partialRows ?? []).slice(0, 20)) {
            log(`  ${p.row}행 «${p.address}» · 못 찾은 필지: ${p.missing.join(', ')}`);
          }
        }
        const failCounts = data?.addrFailCounts ?? {};
        const failTotal = Object.values(failCounts).reduce((a, b) => a + (b ?? 0), 0);
        if (failTotal > 0) {
          log(`주소로 필지를 찾지 못한 행 ${failTotal}건 (도형 없이 저장)`);
          for (const r of ADDR_FAIL_ORDER) {
            if (failCounts[r]) log(`  ${ADDR_FAIL_LABELS[r]} ${failCounts[r]}건`);
          }
          const list = data?.addrFailures ?? [];
          if (list.length > 0) {
            log(`실패 행 (앞 ${Math.min(20, list.length)}건)`);
            for (const f of list.slice(0, 20)) {
              const addr = String(f.address ?? '').replace(/\s+/g, ' ').trim() || '(빈 칸)';
              const norm = f.normalized ? ` → ${f.normalized}` : '';
              log(`  ${f.row}행 · ${ADDR_FAIL_LABELS[f.reason] ?? f.reason} · ${addr}${norm}`);
            }
          }
        }
        setCreatedTableName(pickCreatedTableName(res));
      } else if (kind === 'shp' && shpDataset) {
        setProcessProgress(10);
        const keyField = keyMode === 'auto' ? OGC_FID : keyCol;
        const form = new FormData();
        form.set('layerKey', layerKey);
        form.set('layerName', layerName);
        form.set('layerGroup', layerGroup);
        form.set('sourceSrsOverride', `EPSG:${sourceEpsg}`);
        form.set('keyField', keyField);
        form.set(
          'columnsJson',
          JSON.stringify(
            fieldDefs.map((f) => ({
              name: f.eng,
              korName: f.kor || (f.system ? '고유번호' : f.col),
              isKey: f.col === keyField,
              showList: f.showList,
            }))
          )
        );
        form.set('styleJson', JSON.stringify(style));
        if (conflictMode) form.set('conflictMode', conflictMode);
        for (const ext of ['shp', 'shx', 'dbf', 'prj', 'cpg'] as const) {
          const part = shpDataset.parts[ext];
          if (!part) continue;
          const bytes = await part.read();
          form.append('file', new File([new Uint8Array(bytes)], part.name), part.name);
        }
        log(`SHP 세트 준비: ${shpDataset.name} · EPSG:${sourceEpsg}`);
        log('서버에 업로드·변환 중…');
        setProcessProgress(40);
        const res = await fetch(withBasePath('/api/myMap/upload'), {
          method: 'POST',
          body: form,
          credentials: 'include',
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = {
            ...(typeof json === 'object' && json ? json : {}),
            httpStatus: res.status,
            message: (json as { error?: string })?.error || `업로드 실패 (${res.status})`,
          };
          throw err;
        }
        log('저장 완료');
        setCreatedTableName(pickCreatedTableName(json));
      } else {
        throw new Error('파일이 없습니다.');
      }
      setProcessProgress(100);
      log('지도 레이어를 만들었습니다. «닫기»를 누르면 나의지도 목록에 표시됩니다.');
      setProcessDone(true);
    } catch (e) {
      if (!conflictMode && isLayerExistsError(e)) {
        // 미리 확인 이후 다른 창에서 같은 영문명을 만든 경우 등 — 3단계로 돌아가 영문명 칸에 안내
        showKeyConflict('');
        return;
      }
      const msg = errorMessage(e);
      log(`오류: ${msg}`);
      setProcessError(msg);
    } finally {
      setBusy(false);
    }
  };

  const finish = (opts?: { zoom?: boolean; openSettings?: boolean }) => {
    onCreated(createdTableName, opts);
  };

  if (!open || typeof document === 'undefined') return null;

  const stepIndex = flowSteps.indexOf(step);
  /**
   * 데이터 처리 단계 표시 — runProcess 의 진행률 구간과 맞춘다.
   * Excel: 5~20 파일 읽기 · 20~50 주소/좌표 정리 · 60~ 저장(필지 찾기)·지도 게시 · 100 완료
   * SHP: 10 파일 보내기 · 40~ 저장·지도 게시 · 100 완료
   */
  const processPhases: Array<{ label: string; from: number }> =
    kind === 'shp'
      ? [
          { label: '파일 보내기', from: 0 },
          { label: '저장·지도 게시', from: 40 },
        ]
      : [
          { label: '파일 읽기', from: 0 },
          { label: coorStand === 'ADDR' ? '주소 정리' : '좌표 정리', from: 20 },
          { label: coorStand === 'ADDR' ? '필지 찾기·저장·지도 게시' : '저장·지도 게시', from: 60 },
        ];
  const currentPhase = processPhases.reduce((acc, p, i) => (processProgress >= p.from ? i : acc), 0);
  /** 주소 방식: 필지를 하나도 못 찾은 행 수 (일부 필지만 찾은 행은 빼고) */
  const addrFailedCount = Math.max(0, addrPreview.tried - addrPreview.matched - (addrPreview.partial ?? 0));
  /**
   * 간단히 올리기 2번 칸 «확인 필요» 건수 — 주소: 못 찾은 행 + 일부 필지만 찾은 행 / 좌표·SHP: 이 지역 밖에 그려지는 도형
   */
  const confirmWarnCount =
    kind === 'excel' && coorStand === 'ADDR'
      ? addrFailedCount + (addrPreview.partial ?? 0)
      : regionSummary && regionSummary.available
        ? regionSummary.outside
        : 0;
  /** 위치 설정이 올릴 수 있는 상태인지 (자세히 설정에서 확인 화면으로 돌아갈 수 있는 조건) */
  const locationReady =
    kind === 'shp'
      ? true
      : kind === 'excel'
        ? coorStand === 'XY'
          ? Boolean(coorX && coorY)
          : addrMode === 'split'
            ? isSplitAddressConfigReady(splitCfg)
            : Boolean(coorAddr)
        : false;
  /** 같은 영문명 레이어가 있을 때 안내 + «지우고 새로 올리기» (확인 단계·3단계 공용) */
  const renderKeyConflict = (indentClass: string, retryLabel: string) =>
    keyConflict && (
      <div
        className={cn(
          'space-y-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
          indentClass
        )}
      >
        <p>
          영문명 «{keyConflict.layerKey}»
          {keyConflict.existingName ? ` (${keyConflict.existingName})` : ''} 레이어가 이미 있습니다.
          <br />
          영문명을 바꾼 뒤 {retryLabel}를 다시 눌러 주세요.
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="text-amber-800/80 dark:text-amber-200/80">기존 레이어를 바꾸려면</span>
          <button
            type="button"
            className="underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  `기존 레이어 «${keyConflict.existingName || keyConflict.layerKey}»의 데이터를 모두 지우고 새로 올립니다. 계속할까요?`
                )
              ) {
                startProcess('drop');
              }
            }}
          >
            기존 레이어 지우고 새로 올리기
          </button>
        </div>
      </div>
    );
  const splitRec = splitRecommend ?? { sido: '', sigungu: '', emd: '', ri: '', jibun: '', bubun: '', san: '' };

  return createPortal(
    <>
    <div className="pointer-events-none fixed inset-0 z-[60]">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-label="나의지도 레이어 추가"
        className={cn(
          'pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-lg dark:shadow-none dark:ring-1 dark:ring-border',
          // 1단계(파일 선택)는 내용 높이만큼. 2~4단계는 높이 고정 — 선택에 따라 내용이 바뀌어도 모달 크기는 그대로, 본문만 스크롤
          step === 'file' ? 'max-h-[min(calc(100vh-88px),860px)]' : 'h-[min(calc(100vh-88px),860px)]'
        )}
        style={{
          position: 'fixed',
          top: position.top,
          left: position.left,
          width: step === 'file' ? PANEL_WIDTH : PANEL_WIDTH_WIDE,
          maxWidth: '95vw',
        }}
      >
        <div
          role="button"
          tabIndex={0}
          onPointerDown={handleDragPointerDown}
          className="flex shrink-0 cursor-grab select-none items-center justify-between gap-2 border-b border-border px-4 py-3 active:cursor-grabbing hover:bg-muted/30"
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') e.preventDefault();
          }}
        >
          <span className="truncate text-sm font-semibold">
            나의지도 레이어 추가 - {STEP_LABELS[step]} ({stepIndex + 1}/{flowSteps.length})
          </span>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={onClose} disabled={busy && step === 'process'}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-nowrap gap-1 overflow-x-auto whitespace-nowrap border-b border-border px-4 py-2 text-xs">
          {flowSteps.map((s, i) => (
            <span
              key={s}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-full px-2 py-0.5',
                step === s ? 'bg-primary/15 font-medium text-primary' : i < stepIndex ? 'text-foreground/70' : 'text-muted-foreground'
              )}
            >
              {i + 1}. {STEP_LABELS[s]}
            </span>
          ))}
        </div>

        <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-auto px-4 py-3 text-sm">
          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-destructive">
              {error}
            </p>
          )}

          {step === 'file' && (
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-10 hover:bg-muted/50">
              <Upload className="h-6 w-6 text-muted-foreground" />
              <span className="font-medium">SHP 세트, Excel 또는 CSV 선택</span>
              <span className="text-xs text-muted-foreground">shp+shx+dbf · xlsx/xls/csv · zip</span>
              <input
                type="file"
                className="hidden"
                accept={ACCEPT}
                multiple
                onChange={(e) => void onPickFiles(e.target.files)}
              />
              {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            </label>
          )}

          {step === 'confirm' && (
            <div className="space-y-3">
              <ConfirmStageBox stage={0} current={confirmStage} onActivate={setConfirmStage}>
              <Section title="1. 레이어 이름">
                <div className="space-y-2">
                  <FormRow label="한글명">
                    <Input className="h-8 text-sm" value={layerName} onChange={(e) => setLayerName(e.target.value)} />
                  </FormRow>
                  <FormRow label={<InfoLabel text="영문명" />}>
                    <Input
                      ref={layerKeyInputRef}
                      className="h-8 font-mono text-sm"
                      aria-invalid={keyConflict ? true : undefined}
                      value={layerKey}
                      onChange={(e) => {
                        setLayerKey(safeKey(e.target.value));
                        setKeyConflict(null);
                      }}
                    />
                  </FormRow>
                  {renderKeyConflict('ml-[calc(4.5rem+0.5rem)]', '«올리기»')}
                  {confirmStage === 0 && (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        className="h-8"
                        disabled={!layerName.trim() || !layerKey.trim() || checkingKey}
                        onClick={() => void confirmLayerName()}
                      >
                        {checkingKey && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                        확인
                      </Button>
                    </div>
                  )}
                </div>
              </Section>
              </ConfirmStageBox>

              <ConfirmStageBox stage={1} current={confirmStage} onActivate={setConfirmStage}>
              <Section
                title={
                  <span className="flex flex-1 items-center gap-2">
                    2. 자동으로 읽은 내용
                    {confirmWarnCount > 0 && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-px text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                        title="아래 안내 문구를 확인해 주세요. 확인 후 그대로 올릴 수 있습니다."
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
                        확인 필요 {confirmWarnCount.toLocaleString()}건
                      </span>
                    )}
                  </span>
                }
              >
                <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1.5">
                  {kind === 'excel' && (
                    <>
                      <dt className="text-muted-foreground">파일</dt>
                      <dd>
                        시트 «{sheetName}» · 데이터 {(table?.rows.length ?? 0).toLocaleString()}행 · 필드{' '}
                        {fieldDefs.filter((f) => !f.system).length}개
                      </dd>
                      <dt className="text-muted-foreground">위치</dt>
                      <dd>
                        {coorStand === 'XY' ? (
                          <>
                            X «{coorX}» · Y «{coorY}» 열의 좌표
                            <span className="block text-xs text-muted-foreground">
                              {crsCheck.loading
                                ? '좌표계 확인 중…'
                                : `좌표계 ${UPLOAD_CRS_OPTIONS.find((o) => o.code === sourceEpsg)?.label ?? ''} · EPSG:${sourceEpsg}`}
                            </span>
                            {xyStats && sourceEpsg === '4326' && xyStats.swappedRows > 0 && (
                              <span className="block text-xs text-amber-600">
                                경도·위도 순서가 바뀐 {xyStats.swappedRows}행은 자동으로 맞바꿉니다.
                              </span>
                            )}
                          </>
                        ) : addrMode === 'split' ? (
                          <>
                            주소 열 구분: 읍면동 «{splitCfg.emdCol}» · 리 «{splitCfg.riCol || '없음'}» · 지번 «
                            {splitCfg.jibunCol}»
                            <span className="block text-xs text-muted-foreground">
                              필지({geometryChoice === 'Polygon' ? '면' : '점'})로 표시
                            </span>
                          </>
                        ) : (
                          <>
                            주소 열 «{coorAddr}»
                            <span className="block text-xs text-muted-foreground">
                              필지({geometryChoice === 'Polygon' ? '면' : '점'})로 표시
                            </span>
                          </>
                        )}
                      </dd>
                    </>
                  )}
                  {kind === 'shp' && (
                    <>
                      <dt className="text-muted-foreground">파일</dt>
                      <dd>
                        SHP «{shpDataset?.name}» · 좌표계 EPSG:{sourceEpsg} (좌표계 파일 기준)
                      </dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">고유번호</dt>
                  <dd>{keyMode === 'single' && keyCol ? `«${keyCol}» 열` : '자동 부여 (ogc_fid)'}</dd>
                  <dt className="text-muted-foreground">그룹·스타일</dt>
                  <dd>
                    그룹 «{layerGroup}» · {styleTouched ? '직접 고른 색상' : '기본 색상'}
                  </dd>
                </dl>
                {kind === 'excel' && coorStand === 'ADDR' && addrPreview.tried > 0 && (
                  <p
                    className={cn(
                      'text-xs',
                      addrPreview.matched + (addrPreview.partial ?? 0) === 0 ? 'text-destructive' : 'text-muted-foreground'
                    )}
                  >
                    {addrPreview.matched + (addrPreview.partial ?? 0) === 0
                      ? '필지를 하나도 찾지 못했습니다. 이대로 올리면 위치 없이 속성만 올라갑니다. 주소 열을 바꾸려면 «자세히 설정»을, 올린 뒤에는 설정의 «위치» 탭을 쓰세요.'
                      : `주소 ${addrPreview.tried.toLocaleString()}행 중 ${(addrPreview.matched + (addrPreview.partial ?? 0)).toLocaleString()}행에서 필지를 찾았습니다.`}
                  </p>
                )}
                {kind === 'excel' && coorStand === 'ADDR' && (addrPreview.failedSamples?.length ?? 0) > 0 && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      className="text-xs text-primary underline underline-offset-2"
                      onClick={() => setShowFailedRows((v) => !v)}
                    >
                      {showFailedRows ? '못 찾은 행 숨기기' : `못 찾은 행 보기 (${addrFailedCount.toLocaleString()}건)`}
                    </button>
                    {showFailedRows && (
                      <div className="max-h-48 overflow-auto rounded border border-border bg-background">
                        <table className="w-full table-fixed text-xs">
                          <colgroup>
                            <col className="w-14" />
                            <col />
                            <col className="w-44" />
                          </colgroup>
                          <thead className="sticky top-0 bg-muted">
                            <tr className="h-7">
                              <th className="px-2 text-left align-middle font-medium">행</th>
                              <th className="px-2 text-left align-middle font-medium">주소 (원문)</th>
                              <th className="px-2 text-left align-middle font-medium">사유</th>
                            </tr>
                          </thead>
                          <tbody>
                            {addrPreview.failedSamples!.map((f, i) => (
                              <tr key={`${f.row}-${i}`} className="h-7 border-t border-border/60">
                                <td className="px-2 align-middle tabular-nums text-muted-foreground">{f.row}</td>
                                <td className="truncate px-2 align-middle" title={f.text || '(빈 칸)'}>
                                  {f.text || <span className="text-muted-foreground">(빈 칸)</span>}
                                </td>
                                <td className="truncate px-2 align-middle text-amber-700 dark:text-amber-300" title={ADDR_FAIL_LABELS[f.reason]}>
                                  {ADDR_FAIL_LABELS[f.reason] ?? f.reason}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {addrFailedCount > (addrPreview.failedSamples?.length ?? 0) && (
                          <p className="border-t border-border px-2 py-1 text-xs text-muted-foreground">
                            앞 {addrPreview.failedSamples!.length}건만 보여 줍니다. 전체 목록은 올린 뒤 처리 로그에 남습니다.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {!(kind === 'excel' && coorStand === 'ADDR') && confirmWarnCount > 0 && regionSummary && (
                  <p className="text-xs text-amber-600">
                    미리보기 도형 중 {confirmWarnCount.toLocaleString()}건이{' '}
                    {regionSummary.systemSgg.join('·') || '이 지역'} 밖에 그려집니다. 좌표계가 맞는지 오른쪽 지도에서 확인해
                    주세요.
                  </p>
                )}
                {kind === 'excel' && coorStand === 'ADDR' && roadOnlyCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    지번 없이 도로명만 있는 {roadOnlyCount.toLocaleString()}행은 VWorld(외부 지도 서비스)로 지번을 조회해
                    위치를 찾습니다. 조회하지 못하면 위치 없이 올라갑니다.
                  </p>
                )}
                {kind === 'excel' && coorStand === 'ADDR' && ambiguousJibunCount > 0 && (
                  <p className="text-xs text-amber-600">
                    지번 표기가 모호한 {ambiguousJibunCount.toLocaleString()}행(예: «9 2», «180~1»)은 위치를 추정하지
                    않고 도형 없이 올립니다. 부번(-)으로 보려면 «자세히 설정»에서 고를 수 있습니다.
                  </p>
                )}
                {confirmStage === 1 && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8"
                      onClick={() => {
                        // 확인을 마치면 펼쳐 둔 «못 찾은 행» 표를 접는다
                        setShowFailedRows(false);
                        setConfirmStage(2);
                      }}
                    >
                      확인
                    </Button>
                  </div>
                )}
              </Section>
              </ConfirmStageBox>

              <ConfirmStageBox stage={2} current={confirmStage} onActivate={setConfirmStage}>
              <Section title="3. 올리기">
                <p className="text-xs text-muted-foreground">
                  아래 «올리기»를 누르면 레이어를 만듭니다. 위치 열·좌표계, 색상·굵기, 필드 한글명·목록 표시·Key는 올린 뒤
                  나의지도 목록의 설정에서 바꿀 수 있습니다.
                </p>
              </Section>
              </ConfirmStageBox>
            </div>
          )}

          {step === 'map' && kind === 'shp' && (
            <Section title="좌표계">
              <select
                className={selectClass}
                value={sourceEpsg}
                onChange={(e) => setSourceEpsg(e.target.value as UploadCrsCode)}
              >
                {UPLOAD_CRS_OPTIONS.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.label} · EPSG:{o.code}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                .prj 로 찾은 좌표계를 기본으로 골랐습니다. 지도 미리보기 위치가 맞지 않으면 바꿔 주세요.
              </p>
            </Section>
          )}

          {step === 'map' && kind === 'excel' && (
            <>
              {/* 위치 방식을 먼저 고른다. 아래에는 고른 방식에 필요한 칸만 나온다 */}
              <Section title="위치 지정 방식">
                <RadioRow
                  name="coorStand"
                  value={coorStand}
                  options={[
                    ['ADDR', '주소(지번) → 필지'],
                    ['XY', 'X·Y 좌표 열'],
                  ]}
                  onChange={(v) => setCoorStand(v as CoorStand)}
                />
                {coorStand === 'ADDR' && (
                  <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                    <span className="text-muted-foreground">표현</span>
                    <RadioRow
                      name="geomChoice"
                      value={geometryChoice}
                      options={[
                        ['Polygon', '필지 모양(면)'],
                        ['Point', '필지 중심(점)'],
                      ]}
                      onChange={(v) => setGeometryChoice(v as GeometryChoice)}
                    />
                  </div>
                )}
              </Section>

              <Section title="필드명 행 선택">
                <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                  {sheetNames.length > 1 && (
                    <>
                      <span className="text-muted-foreground">시트</span>
                      <select
                        className={selectClass}
                        value={sheetName}
                        onChange={(e) => workbookRef.current && loadSheet(workbookRef.current, e.target.value)}
                      >
                        {sheetNames.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                  <span className="text-muted-foreground">시작 행</span>
                  <select
                    className={selectClass}
                    value={headerStart}
                    onChange={(e) => grid && applyExcelTable(grid, Number(e.target.value), headerLines)}
                  >
                    {(grid ? headerRowOptions(grid) : []).map((o) => (
                      <option key={o.index} value={o.index}>
                        {o.rowNo}행{o.preview ? ` · ${o.preview}` : ' · (빈 행)'}
                      </option>
                    ))}
                  </select>
                  <span className="text-muted-foreground">줄 수</span>
                  <RadioRow
                    name="headerLines"
                    value={String(headerLines)}
                    options={[
                      ['1', '1행 (한 줄)'],
                      ['2', '2행 합침'],
                      ['3', '3행 합침'],
                    ]}
                    onChange={(v) => grid && applyExcelTable(grid, headerStart, Number(v) as 1 | 2 | 3)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  필드명: {columns.slice(0, 8).join(', ')}
                  {columns.length > 8 ? ` 외 ${columns.length - 8}개` : ''} · 데이터 {table?.totalCount ?? 0}행
                  {summaryExcluded > 0 ? ` · 합계·소계 행 ${summaryExcluded}건 제외` : ''}
                </p>
              </Section>

              {coorStand === 'XY' && (
                <Section title="X·Y 좌표 열 지정">
                  {(
                    [
                      ['X 좌표(경도)', coorX, setCoorX, excelRecommend.x],
                      ['Y 좌표(위도)', coorY, setCoorY, excelRecommend.y],
                    ] as const
                  ).map(([label, value, setValue, rec]) => (
                    <div key={label} className="grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2">
                      <span className="pt-1.5 text-muted-foreground">{label}</span>
                      <select className={selectClass} value={value} onChange={(e) => setValue(e.target.value)}>
                        <option value="">선택</option>
                        {columns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                            {rec === c ? '  [추천]' : ''}
                          </option>
                        ))}
                      </select>
                      <SampleValues values={columnSamples(value)} />
                    </div>
                  ))}
                  <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-2">
                    <span className="pt-1.5 text-muted-foreground">좌표계</span>
                    <div className="min-w-0 space-y-1">
                      <select
                        className={selectClass}
                        value={sourceEpsg}
                        onChange={(e) => {
                          setCrsManual(true);
                          setSourceEpsg(e.target.value as UploadCrsCode);
                        }}
                      >
                        {crsCandidates && crsCandidates.length > 0 && (
                          <optgroup label="우리 지역과 겹침">
                            {crsCandidates.map((c) => {
                              const o = UPLOAD_CRS_OPTIONS.find((v) => v.code === c.code);
                              return (
                                <option key={c.code} value={c.code}>
                                  {o?.label ?? c.code} · EPSG:{c.code} · 일치 {Math.round(c.overlapRatio * 100)}%
                                  {recommendedCrs?.code === c.code ? ' (추천)' : ''}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        <optgroup label={crsCandidates && crsCandidates.length > 0 ? '지역 밖·기타' : '좌표계'}>
                          {UPLOAD_CRS_OPTIONS.filter((o) => !crsCandidates?.some((c) => c.code === o.code)).map((o) => (
                            <option key={o.code} value={o.code}>
                              {o.label} · EPSG:{o.code}
                              {recommendedCrs?.code === o.code ? ' (추천)' : ''}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      {xyStats && (
                        <div className="text-xs text-muted-foreground">
                          {crsCheck.loading
                            ? '좌표계 확인 중…'
                            : crsManual
                              ? '직접 선택'
                              : recommendedCrs?.source === 'boundary'
                                ? '자동 추천 · 지역 경계 일치'
                                : recommendedCrs
                                  ? '자동 추천 · 좌표 범위로 추정'
                                  : ''}
                          {crsManual && recommendedCrs && recommendedCrs.code !== sourceEpsg && (
                            <button
                              type="button"
                              className="ml-2 underline"
                              onClick={() => {
                                setCrsManual(false);
                                setSourceEpsg(recommendedCrs.code);
                              }}
                            >
                              추천으로 되돌리기
                            </button>
                          )}
                        </div>
                      )}
                      {xyStats && sourceEpsg === '4326' && xyStats.swappedRows > 0 && (
                        <label className="flex items-center gap-1.5 text-xs text-amber-600">
                          <input
                            type="checkbox"
                            checked={autoSwapXY}
                            onChange={(e) => setAutoSwapXY(e.target.checked)}
                          />
                          경도·위도 순서가 바뀐 {xyStats.swappedRows}행을 자동으로 맞바꿈
                        </label>
                      )}
                      {xyStats &&
                        !crsCheck.loading &&
                        crsCheck.candidates !== null &&
                        crsCheck.candidates.length === 0 && (
                          <div className="text-xs text-amber-600">어느 좌표계로도 우리 지역과 겹치지 않습니다.</div>
                        )}
                    </div>
                  </div>
                </Section>
              )}

              {coorStand === 'ADDR' && (
                <Section title="필지(주소) 선택 방식">
                  <RadioRow
                    name="addrMode"
                    value={addrMode}
                    options={[
                      ['single', '한 열에 주소(통합 입력)'],
                      ['split', '시도·시군구·읍면동·리·지번 열 구분'],
                    ]}
                    onChange={(v) => setAddrMode(v as 'single' | 'split')}
                  />
                  {addrMode === 'split' && (
                    <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
                      <p className="text-xs text-muted-foreground">
                        시도·시군구는 열을 지정하거나, 고정으로 직접 입력할 수 있습니다(열 값이 비면 고정값 사용). 읍면동·지번 열은 필수입니다.
                      </p>
                      {(
                        [
                          ['시도', 'sidoCol', 'sidoFixed', '고정 시도', 'sido'],
                          ['시군구', 'sigunguCol', 'sigunguFixed', '고정 시군구', 'sigungu'],
                        ] as const
                      ).map(([label, colKey, fixedKey, ph, role]) => (
                        <div key={colKey} className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)] items-start gap-2">
                          <span className="pt-1.5 text-muted-foreground">{label}</span>
                          <select
                            className={selectClass}
                            value={splitCfg[colKey]}
                            onChange={(e) => setSplitCfg((p) => ({ ...p, [colKey]: e.target.value }))}
                          >
                            <option value="">선택</option>
                            {columns.map((c) => (
                              <option key={c} value={c}>
                                {c}
                                {splitRec[role] === c ? '  [추천]' : ''}
                              </option>
                            ))}
                          </select>
                          <Input
                            className="h-8 text-sm"
                            placeholder={ph}
                            value={splitCfg[fixedKey]}
                            onChange={(e) => setSplitCfg((p) => ({ ...p, [fixedKey]: e.target.value }))}
                          />
                          <SampleValues values={columnSamples(splitCfg[colKey])} />
                        </div>
                      ))}
                      {(
                        [
                          ['읍면동', 'emdCol', true, 'emd'],
                          ['리', 'riCol', false, 'ri'],
                          ['본번(지번)', 'jibunCol', true, 'jibun'],
                          ['부번', 'bubunCol', false, 'bubun'],
                          ['산여부', 'sanCol', false, 'san'],
                        ] as const
                      ).map(([label, colKey, required, role]) => (
                        <div key={colKey} className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2">
                          <span className="pt-1.5 text-muted-foreground">
                            {label}
                            {required ? <span className="text-destructive"> *</span> : null}
                          </span>
                          <select
                            className={selectClass}
                            value={splitCfg[colKey]}
                            onChange={(e) => setSplitCfg((p) => ({ ...p, [colKey]: e.target.value }))}
                          >
                            <option value="">선택</option>
                            {columns.map((c) => (
                              <option key={c} value={c}>
                                {c}
                                {splitRec[role] === c ? '  [추천]' : ''}
                              </option>
                            ))}
                          </select>
                          <SampleValues values={columnSamples(splitCfg[colKey])} />
                        </div>
                      ))}
                      {isSplitAddressConfigReady(splitCfg) && table ? (
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <p className="font-medium text-foreground/80">합친 주소 미리보기</p>
                          {table.rows.slice(0, 3).map((r, i) => {
                            const obj: Record<string, unknown> = {};
                            columns.forEach((c, k) => {
                              obj[c] = r[k] ?? '';
                            });
                            return <p key={i}>· {splitBuilder.build(obj) || '(빈 주소)'}</p>;
                          })}
                          {splitBuilder.unknownSanValues.length > 0 && (
                            <p className="text-amber-700 dark:text-amber-300">
                              산여부 열에서 해석하지 못한 값(일반 지번으로 처리):{' '}
                              {splitBuilder.unknownSanValues.slice(0, 6).map((v) => `«${v}»`).join(' ')}
                            </p>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}
                  {(ambiguousJibunCount > 0 || ambiguousAsBubun) && (
                    <label className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={ambiguousAsBubun}
                        onChange={(e) => setAmbiguousAsBubun(e.target.checked)}
                      />
                      <span>
                        지번 표기가 모호한 {ambiguousJibunCount.toLocaleString()}행의 숫자 사이 공백·~를 부번(-)으로 보기
                        (예: 9 2 → 9-2, 180~1 → 180-1). 끄면 이 행들은 실패로 남습니다.
                      </span>
                    </label>
                  )}
                </Section>
              )}

              {coorStand === 'ADDR' && addrMode === 'single' && (
                <Section title="주소 열 지정">
                  <div className="max-h-[min(300px,40vh)] min-h-[10rem] overflow-y-auto rounded-md border border-border bg-background/60">
                    {columns.map((h, idx) => {
                      const sampleLine = columnSamples(h, 3).join(' · ');
                      return (
                        <label
                          key={`addr-col-${idx}`}
                          className={cn(
                            'grid min-h-[2.5rem] cursor-pointer grid-cols-[1.125rem_minmax(0,11rem)_minmax(0,1fr)] items-center gap-x-3 border-b border-border px-3 py-2 last:border-b-0 hover:bg-muted/40',
                            coorAddr === h && 'bg-primary/5'
                          )}
                        >
                          <input
                            type="radio"
                            name="addrColumn"
                            className="shrink-0"
                            checked={coorAddr === h}
                            onChange={() => setCoorAddr(h)}
                          />
                          <span className="flex min-w-0 items-center gap-1 font-medium" title={h}>
                            <span className="truncate">{h}</span>
                            {excelRecommend.address === h ? (
                              <span className="shrink-0 rounded bg-teal-600/15 px-1 text-[11px] font-semibold leading-tight text-teal-700 dark:bg-teal-500/20 dark:text-teal-300">
                                추천
                              </span>
                            ) : null}
                          </span>
                          <span
                            className="min-w-0 truncate border-l border-border/60 pl-3 text-left text-xs leading-snug text-muted-foreground"
                            title={sampleLine || undefined}
                          >
                            {sampleLine}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    지번이 다른 열에 있으면 위에서 «시도·시군구·읍면동·리·지번 열 구분»을 고르세요.
                  </p>
                </Section>
              )}
            </>
          )}

          {step === 'fields' && (
            <div className="flex min-h-0 flex-col gap-3">
              <Section title="레이어명 및 스타일">
                <div className="space-y-2">
                  <FormRow label="그룹">
                    <Input className="h-8 text-sm" value={layerGroup} onChange={(e) => setLayerGroup(e.target.value)} />
                  </FormRow>
                  <FormRow label="한글명">
                    <Input className="h-8 text-sm" value={layerName} onChange={(e) => setLayerName(e.target.value)} />
                  </FormRow>
                  <FormRow label={<InfoLabel text="영문명" />}>
                    <Input
                      ref={layerKeyInputRef}
                      className="h-8 font-mono text-sm"
                      aria-invalid={keyConflict ? true : undefined}
                      value={layerKey}
                      onChange={(e) => {
                        setLayerKey(safeKey(e.target.value));
                        setKeyConflict(null);
                      }}
                    />
                  </FormRow>
                  {renderKeyConflict('ml-[calc(4.5rem+0.5rem)]', '«데이터 처리»')}
                  {/* 선·면을 위아래 묶음으로 — 좁은 설정 영역에서도 입력칸이 겹치지 않게 */}
                  {/* 선 색상 | 선 굵기 / 면 색상 | 면 투명도 — 각 50% */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                    <FormRow label="선 색상">
                      <Input
                        type="color"
                        className="h-8 w-14 p-0.5"
                        value={stroke}
                        onChange={(e) => {
                          setStroke(e.target.value);
                          setStyleTouched(true);
                        }}
                      />
                    </FormRow>
                    <FormRow label="선 굵기">
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Input
                          type="number"
                          min={0.5}
                          max={10}
                          step={0.5}
                          className="h-8 w-16 px-2 text-sm"
                          value={strokeWidth}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) setStrokeWidth(Math.min(10, Math.max(0.5, v)));
                            setStyleTouched(true);
                          }}
                        />
                        px
                      </label>
                    </FormRow>
                    <FormRow label="면 색상">
                      <Input
                        type="color"
                        className="h-8 w-14 p-0.5"
                        value={fill}
                        onChange={(e) => {
                          setFill(e.target.value);
                          setStyleTouched(true);
                        }}
                      />
                    </FormRow>
                    <FormRow label="면 투명도">
                      <OpacityInput
                        value={fillOpacity}
                        onChange={(v) => {
                          setFillOpacity(v);
                          setStyleTouched(true);
                        }}
                      />
                    </FormRow>
                  </div>
                </div>
              </Section>

              <Section title="Key(식별자) 설정">
                <RadioRow
                  name="keyMode"
                  value={keyMode}
                  options={[
                    ['auto', '고유번호 자동 부여 (ogc_fid)'],
                    ['single', '기존 열을 Key로 사용 (단일)'],
                  ]}
                  onChange={(v) => {
                    setKeyMode(v as KeyMode);
                    if (v === 'auto') setKeyCol('');
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {keyMode === 'auto'
                    ? '행마다 1, 2, 3 … 고유번호를 붙여 Key로 씁니다.'
                    : '아래 표에서 Key 열을 하나 고르세요. 빈 값이나 중복이 있으면 처리 전에 알려 줍니다.'}
                </p>
              </Section>

              <div className="flex min-h-[220px] flex-1 flex-col gap-1.5 rounded-md border border-border bg-muted/30 p-2">
                <p className="flex shrink-0 items-center gap-2 text-xs font-medium text-foreground">
                  <Check className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                  필드 한글·영문명 및 목록·Key
                </p>
                <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border bg-background/60">
                  {/* 올린 뒤 설정 창(레이어·필드 탭)의 표와 같은 모양: 12px · 가운데 정렬 · 직접 그린 체크박스 */}
                  <table className="w-full table-fixed border-collapse text-[12px]">
                    <colgroup>
                      <col className="w-[36%]" />
                      <col className="w-[36%]" />
                      <col className="w-24" />
                      <col className="w-14" />
                    </colgroup>
                    <thead>
                      <tr className="sticky top-0 z-[1] h-8 border-b border-border bg-muted">
                        <th className="border-r border-border px-2 text-left align-middle font-semibold leading-none">한글명</th>
                        <th className="border-r border-border px-2 text-left align-middle font-semibold leading-none">
                          <span className="inline-flex items-center gap-1">
                            영문명
                            <span className="inline-flex cursor-help text-amber-600" title="올린 뒤에는 바꿀 수 없습니다">
                              <Info className="h-3.5 w-3.5" aria-label="올린 뒤에는 바꿀 수 없습니다" />
                            </span>
                          </span>
                        </th>
                        <th className="border-r border-border px-1 align-middle font-semibold leading-none">
                          <label className="flex h-8 cursor-pointer items-center justify-center gap-1.5" title="목록·검색 전체 선택/해제">
                            <CheckBox
                              label="목록·검색 전체 선택"
                              checked={fieldDefs.length > 0 && fieldDefs.every((f) => f.showList)}
                              indeterminate={fieldDefs.some((f) => f.showList)}
                              disabled={fieldDefs.length === 0}
                              onChange={() => {
                                const next = !fieldDefs.every((f) => f.showList);
                                setFieldDefs((prev) => prev.map((f) => ({ ...f, showList: next })));
                              }}
                            />
                            <span>목록·검색</span>
                          </label>
                        </th>
                        <th
                          className={cn(
                            'px-1 text-center align-middle font-semibold leading-none',
                            keyMode === 'auto' && 'text-muted-foreground'
                          )}
                          title={keyMode === 'auto' ? '고유번호 자동 부여 중에는 열 Key를 고를 수 없습니다.' : '단일 Key 열을 하나 선택하세요.'}
                        >
                          Key
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {fieldDefs.map((f, idx) => {
                        const keyDisabled = keyMode === 'auto' || !!f.system;
                        const keyChecked = f.system ? keyMode === 'auto' : keyMode === 'single' && keyCol === f.col;
                        return (
                          <tr key={`${idx}:${f.col}`} className="h-9 border-b border-border last:border-b-0 hover:bg-muted/40">
                            <td className="border-r border-border p-0 align-middle">
                              <Input
                                className="h-9 w-full rounded-none border-0 bg-transparent px-2 py-0 text-[12px] focus-visible:ring-1"
                                value={f.kor}
                                onChange={(e) =>
                                  setFieldDefs((prev) => prev.map((x, i) => (i === idx ? { ...x, kor: e.target.value } : x)))
                                }
                              />
                            </td>
                            <td className="border-r border-border p-0 align-middle">
                              <Input
                                className="h-9 w-full rounded-none border-0 bg-transparent px-2 py-0 font-mono text-[12px] !text-muted-foreground focus-visible:ring-1 disabled:opacity-70"
                                value={f.eng}
                                disabled={!!f.system || kind === 'shp'}
                                title={f.system ? '테이블 고유번호(PK)' : kind === 'shp' ? 'SHP 필드명은 바꿀 수 없습니다.' : `원본 머리글: ${f.col}`}
                                onChange={(e) =>
                                  setFieldDefs((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, eng: e.target.value.toLowerCase() } : x))
                                  )
                                }
                              />
                            </td>
                            <td className="border-r border-border align-middle">
                              <div className="flex h-9 items-center justify-center">
                                <CheckBox
                                  label="목록·검색에 표시"
                                  checked={f.showList}
                                  onChange={(checked) =>
                                    setFieldDefs((prev) => prev.map((x, i) => (i === idx ? { ...x, showList: checked } : x)))
                                  }
                                />
                              </div>
                            </td>
                            <td className={cn('align-middle', keyDisabled && 'bg-muted/50')}>
                              <div className="flex h-9 items-center justify-center">
                                <RadioDot
                                  name="keyColumn"
                                  label="Key로 사용"
                                  disabled={keyDisabled}
                                  checked={keyChecked}
                                  onChange={() => setKeyCol(f.col)}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {step === 'process' && (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <Section title="4. 데이터 처리">
                <p className="text-muted-foreground">
                  데이터를 처리하고 지도 레이어를 만듭니다. 자세한 진행 상황은 아래 로그에 남습니다.
                </p>
                {/* 지금 무엇을 하는지 한 줄로 (진행률 구간으로 단계를 정한다) */}
                <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
                  {processPhases.map((p, i) => {
                    const state = processDone
                      ? 'done'
                      : processError && i === currentPhase
                        ? 'error'
                        : i < currentPhase
                          ? 'done'
                          : i === currentPhase
                            ? 'active'
                            : 'todo';
                    return (
                      <li key={p.label} className="flex items-center gap-1.5">
                        {i > 0 && <span className="text-muted-foreground/50">→</span>}
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
                            state === 'done' && 'text-teal-700 dark:text-teal-300',
                            state === 'active' && 'bg-primary/10 font-medium text-primary',
                            state === 'error' && 'bg-destructive/10 font-medium text-destructive',
                            state === 'todo' && 'text-muted-foreground'
                          )}
                        >
                          {state === 'done' && <Check className="h-3 w-3" />}
                          {state === 'active' && busy && <Loader2 className="h-3 w-3 animate-spin" />}
                          {p.label}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <div className="h-2 w-full rounded bg-muted">
                  <div className="h-2 rounded bg-primary transition-all" style={{ width: `${processProgress}%` }} />
                </div>
                {processError && <p className="text-destructive">{processError}</p>}
                {processDone && (
                  <p className="text-foreground">
                    레이어를 만들었습니다. 아래 «지도에서 보기»로 바로 확인하거나, «설정 열기»로 위치·색상·필드를 바꿀 수
                    있습니다.
                  </p>
                )}
              </Section>
              <div
                ref={logScrollRef}
                className="min-h-[240px] flex-1 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-relaxed"
              >
                {processLog.map((line, i) => (
                  <div
                    key={i}
                    className={cn(
                      'whitespace-pre-wrap',
                      line.startsWith('오류') && 'text-destructive',
                      line.startsWith('  ') && 'text-muted-foreground'
                    )}
                  >
                    {line}
                  </div>
                ))}
                {busy && (
                  <div className="mt-1 flex items-center gap-1 text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" /> 처리 중…
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        {showMapPane && (
          <aside className="flex w-[940px] shrink-0 flex-col gap-2 border-l border-border bg-muted/10 p-3">
            {/* 상태 줄·위치 요약 높이를 고정해 문구가 바뀌어도 지도 크기가 변하지 않게 한다 */}
            <div className="flex h-6 shrink-0 items-center justify-between gap-3 overflow-hidden whitespace-nowrap">
              <span className="shrink-0 text-sm font-medium text-foreground/80">지도 미리보기</span>
              {coorStand === 'ADDR' && kind === 'excel' ? (
                <AddrPreviewStatus state={addrPreview} active={addrPreviewActive} />
              ) : (
                <MapPreviewStatus status={mapPreview} hasCrs={!!sourceEpsg} />
              )}
            </div>
            {/* 위치 요약은 지도 위에 겹쳐 보여 준다 (없을 때 빈 칸이 생기지 않고 지도 크기도 일정) */}
            <div className="relative min-h-0 flex-1">
            <div className="pointer-events-none absolute left-2 right-2 top-2 z-10">
              <RegionSummaryLine summary={regionSummary} />
            </div>
            <MyMapPreviewMap
              className="h-full w-full"
              topInset={44}
              geometries4326={preparedPreview.geometries4326}
              boundaries={adminBoundaries}
              stroke={styleTouched ? stroke : undefined}
              fill={styleTouched ? fill : undefined}
              strokeWidth={styleTouched ? strokeWidth : undefined}
              fillOpacity={styleTouched ? fillOpacity : undefined}
            />
            </div>
          </aside>
        )}
        </div>

        {step !== 'file' && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-4 py-3">
            <div>
              {(step === 'confirm' || step === 'map' || step === 'fields' || (step === 'process' && processError)) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setKeyConflict(null);
                    if (step === 'process') setStep(detailMode ? 'fields' : 'confirm');
                    else setStep(step === 'fields' ? 'map' : 'file');
                  }}
                >
                  이전
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {detailMode && (step === 'map' || step === 'fields') && locationReady && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={busy}
                  title="지금까지 고른 값을 유지한 채 확인 화면으로 돌아갑니다"
                  onClick={() => {
                    setError(null);
                    setKeyConflict(null);
                    setDetailMode(false);
                    setConfirmStage(0);
                    setStep('confirm');
                  }}
                >
                  간단히 올리기
                </Button>
              )}
              {step === 'confirm' && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setDetailMode(true);
                      setStep('map');
                    }}
                  >
                    자세히 설정
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8"
                    onClick={() => void startProcess()}
                    disabled={
                      busy || confirmStage < 2 || (kind === 'excel' && coorStand === 'XY' && crsCheck.loading)
                    }
                    title={confirmStage < 2 ? '위의 칸을 차례로 확인하면 올릴 수 있습니다' : undefined}
                  >
                    올리기
                  </Button>
                </>
              )}
              {step === 'map' && (
                <Button type="button" size="sm" className="h-8" onClick={goFields} disabled={busy}>
                  다음
                </Button>
              )}
              {step === 'fields' && (
                <Button type="button" size="sm" className="h-8" onClick={() => void startProcess()} disabled={busy}>
                  데이터 처리
                </Button>
              )}
              {step === 'process' && processError && (
                <Button type="button" size="sm" className="h-8" onClick={() => void runProcess()} disabled={busy}>
                  다시 시도
                </Button>
              )}
              {step === 'process' && processDone && (
                <>
                  <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => finish()}>
                    닫기
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={!createdTableName}
                    onClick={() => finish({ openSettings: true })}
                    title="필드·위치·스타일을 바로 바꿉니다"
                  >
                    설정 열기
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8"
                    disabled={!createdTableName}
                    onClick={() => finish({ zoom: true })}
                    title="새 레이어를 켜고 그 범위로 지도를 옮깁니다"
                  >
                    지도에서 보기
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
    </>,
    document.body
  );
}

type RegionSummary = {
  loading: boolean;
  available: boolean;
  total: number;
  systemSgg: string[];
  regions: Array<{ sgg: string; count: number }>;
  outside: number;
};

/** 미리보기 도형이 그려진 행정구역 요약 */
function RegionSummaryLine({ summary }: { summary: RegionSummary | null }) {
  if (!summary || summary.loading || !summary.available || summary.total === 0) return null;
  const area = summary.systemSgg.join('·') || '시스템 지역';
  const inside = summary.total - summary.outside;
  const allOutside = inside === 0;
  const mostlyOutside = !allOutside && summary.outside > inside;
  const warn = allOutside || mostlyOutside;
  return (
    <div
      className={cn(
        'flex h-9 items-center gap-x-4 overflow-hidden rounded-md border px-3 text-sm shadow-sm',
        allOutside
          ? 'border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
          : mostlyOutside
            ? 'border-amber-300 bg-amber-50/60 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
            : 'border-border bg-background/90 text-foreground'
      )}
    >
      {/* 이 시스템 시군은 이름별로, 그 밖은 «○○군 외» 하나로 묶는다 */}
      <div className="flex shrink-0 items-baseline gap-x-2 whitespace-nowrap">
        <span className="font-medium">그려진 위치</span>
        {summary.regions.map((r) => (
          <span key={r.sgg} className="whitespace-nowrap">
            {r.sgg} <span className="tabular-nums">{r.count}</span>
          </span>
        ))}
        {summary.outside > 0 && (
          <span className="whitespace-nowrap">
            {summary.regions.length > 0 ? '· ' : ''}
            {area} 외 <span className="tabular-nums">{summary.outside}</span>
          </span>
        )}
      </div>
      {warn && (
        <p
          className="min-w-0 flex-1 truncate text-xs"
          title={allOutside ? `모든 도형이 ${area} 밖에 그려집니다.` : `절반 이상이 ${area} 밖에 그려집니다.`}
        >
          {allOutside
            ? `모든 도형이 ${area} 밖에 그려집니다. 좌표계를 확인해 보세요.`
            : `절반 이상이 ${area} 밖에 그려집니다. 좌표계를 확인해 보세요.`}
        </p>
      )}
    </div>
  );
}
/** dev 엑셀 위저드의 구역 상자 (제목 + 체크 아이콘) */
function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
        {title}
      </p>
      {children}
    </div>
  );
}

function RadioRow({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: string;
  options: ReadonlyArray<readonly [string, string]>;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-6 text-sm">
      {options.map(([v, label]) => (
        <label key={v} className="flex cursor-pointer items-center gap-2">
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
          {label}
        </label>
      ))}
    </div>
  );
}

/** 라벨(왼쪽 고정폭) + 입력 */
/**
 * 간단히 올리기 확인 칸. 지금 확인 중인 칸만 밝게(테두리 강조), 나머지는 흐리게 그린다.
 * 흐린 칸을 누르면 그 칸으로 돌아가 다시 확인한다 (뒤 칸은 다시 확인해야 한다).
 */
function ConfirmStageBox({
  stage,
  current,
  onActivate,
  children,
}: {
  stage: 0 | 1 | 2;
  current: 0 | 1 | 2;
  onActivate: (stage: 0 | 1 | 2) => void;
  children: ReactNode;
}) {
  const active = stage === current;
  // 이미 확인한 앞 칸만 눌러서 돌아갈 수 있다. 아직 차례가 아닌 뒤 칸은 건너뛸 수 없게 막는다
  const done = stage < current;
  return (
    <div
      className={cn(
        'rounded-md transition-opacity duration-200',
        active && 'opacity-100 ring-2 ring-primary/40',
        done && 'cursor-pointer opacity-45 hover:opacity-70',
        !active && !done && 'pointer-events-none select-none opacity-35'
      )}
      onClickCapture={done ? () => onActivate(stage) : undefined}
      aria-current={active ? 'step' : undefined}
    >
      {children}
    </div>
  );
}
/** 라벨 오른쪽 안내(i) 아이콘 — 올린 뒤 바꿀 수 없다는 설명은 마우스를 올리면 보인다 */
function InfoLabel({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {text}
      <span
        className="inline-flex cursor-help text-amber-600"
        title="올린 뒤에는 바꿀 수 없습니다"
        aria-label="올린 뒤에는 바꿀 수 없습니다"
      >
        <Info className="h-3.5 w-3.5" />
      </span>
    </span>
  );
}
function FormRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-2">
      <span className="pt-1.5 text-sm text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** 투명도 입력 — 0~100(%) 숫자, 5 단위. 내부 값은 0~1. 0% = 완전 투명, 100% = 불투명 */
function OpacityInput({
  label,
  value,
  onChange,
}: {
  label?: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {label}
      <Input
        type="number"
        min={0}
        max={100}
        step={5}
        className="h-8 w-16 px-2 text-sm"
        value={Math.round(value * 100)}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.min(100, Math.max(0, n)) / 100);
        }}
      />
      %
    </label>
  );
}

type AddrPreviewState = {
  loading: boolean;
  tried: number;
  matched: number;
  geoms: RawPreviewGeometry[];
  error: string | null;
  reasons?: Partial<Record<AddrFailReason, number>>;
  /** 행이 ADDR_PREVIEW_COUNT_MAX 보다 많아 앞쪽만 셌는지 */
  truncated?: boolean;
  /** 한 셀의 여러 필지 중 일부만 찾은 행 수 (matched 에는 모든 필지를 찾은 행만 센다) */
  partial?: number;
  /** 필지를 못 찾은 행 앞쪽 몇 건 (엑셀 행 번호·원문·사유) */
  failedSamples?: Array<{ row: number; text: string; reason: AddrFailReason }>;
};
/** 확인 화면에서 보여 주는 못 찾은 행 최대 수 */
const FAILED_SAMPLE_MAX = 30;
const EMPTY_ADDR_PREVIEW: AddrPreviewState = { loading: false, tried: 0, matched: 0, geoms: [], error: null };

/** 주소 방식 미리보기 결과 (필지 찾음/못 찾음 + 사유) */
function AddrPreviewStatus({ state, active }: { state: AddrPreviewState; active: boolean }) {
  if (!active) {
    return <p className="text-xs text-muted-foreground">주소 열을 고르면 필지를 찾아 지도에 미리 보여 줍니다.</p>;
  }
  if (state.loading) {
    return (
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> 필지 찾는 중…
      </p>
    );
  }
  if (state.error) {
    return <p className="text-xs text-destructive">미리보기 실패: {state.error}</p>;
  }
  if (state.tried === 0) {
    return <p className="text-xs text-muted-foreground">미리보기할 주소가 없습니다.</p>;
  }
  const partial = state.partial ?? 0;
  const missed = state.tried - state.matched - partial;
  const reasonText =
    missed > 0 && state.reasons
      ? ADDR_FAIL_ORDER.filter((r) => state.reasons?.[r])
          .map((r) => `${ADDR_FAIL_LABELS[r]} ${state.reasons![r]}`)
          .join(' · ')
      : '';
  const text = `${state.truncated ? '앞' : '전체'} ${state.tried.toLocaleString()}행 · 필지 찾음 ${state.matched.toLocaleString()}건${
    partial > 0 ? ` · 일부 필지만 찾음 ${partial.toLocaleString()}건` : ''
  }${missed > 0 ? ` · 못 찾음 ${missed.toLocaleString()}건` : ''}${reasonText ? ` (${reasonText})` : ''}`;
  return (
    <p
      className={cn('min-w-0 truncate text-xs', missed > 0 || partial > 0 ? 'text-amber-600' : 'text-muted-foreground')}
      title={`${text}\n지도에는 앞 ${ADDR_PREVIEW_ROWS}행의 필지만 그립니다.`}
    >
      {text}
    </p>
  );
}

/** 선택한 컬럼의 앞쪽 값 몇 개를 작게 보여 준다 */
function SampleValues({ values }: { values: string[] }) {
  if (values.length === 0) {
    return <div className="pt-1.5 text-xs text-muted-foreground/60">—</div>;
  }
  return (
    <div className="min-w-0 space-y-1 rounded border border-dashed border-border bg-muted/20 px-2 py-1.5 text-xs leading-[1.4] text-muted-foreground">
      {values.map((v, i) => (
        <div key={i} className="truncate" title={v}>
          {v}
        </div>
      ))}
    </div>
  );
}

const selectClass =
  'h-8 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground focus:border-primary focus:outline-none';
