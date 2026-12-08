'use client';

import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/app/shadcnComponents/ui/dialog';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import { call } from '@/lib/api';
import { useSession } from 'next-auth/react';
import { useChunkedUpload, folderUploadOverallPercent } from '../useChunkedUpload';
import { Check, Loader2, X, ChevronLeft, ChevronRight, ChevronDown, Minus, AlertTriangle, Download } from 'lucide-react';
import { cn, copyTextToClipboard } from '@/lib/utils';
import { parseShpFolderName } from './parseShpFolderMeta';
import { shpTableNameFromRelPath } from '@/lib/shpTableName';
import { type FolderPickFile } from './pickShpFolderFiles';
import { SyncDetailModal } from './SyncDetailModal';
import { isShpSyncDetailModalTarget } from './shpModalLayers';
import { beginShpHistoryListHold, endShpHistoryListHold, requestShpHistoryRefresh } from '../layerManager/layerManagerUploadBridge';
import { ShpCrsCandidateModal, type ShpCrsCandidate } from './ShpCrsCandidateModal';
import {
  ShpExtraFieldsPicker,
  type ShpExtraFieldMapping,
} from './ShpExtraFieldsPicker';
import {
  ShpSchemaResolveModal,
  type SchemaResolveApplyInput,
  type SchemaResolvePayload,
} from './ShpSchemaResolveModal';
import { COORDINATE_SYSTEM_OPTIONS } from '@/app/(pages)/map/_mapComponents/landInfo/shared';
import { LayerAttrManager } from '../LayerAttrManager';
import * as XLSX from 'xlsx';
import { triggerBlobDownload } from '@/app/(pages)/dev/_components/layerManager/layerListDownload';

const KEY_FIELD_ERROR_MARKERS = [
  'key 필드가 설정되어 있지 않습니다',
  '테이블에 존재하지 않습니다',
  '에 빈 값이 있습니다',
];
function isKeyFieldFixableError(error?: string): boolean {
  return !!error && KEY_FIELD_ERROR_MARKERS.some((marker) => error.includes(marker));
}

type EpsgSource = 'prj' | 'folder' | 'candidate' | 'manual' | null;

type LayerRow = {
  name: string;
  size?: number;
  modified?: string;
  schemaStatus?: 'pending' | 'checking' | 'new' | 'ok' | 'mismatch' | 'error';
  schemaDetail?: string;
  /** 구조 불일치 상세 — 해소 모달용 */
  schemaCompare?: SchemaResolvePayload;
  /** DB 타입 유지·DB 전용 컬럼 유지 등 재검증 시 전달 */
  schemaWaivers?: {
    keepDbTypes?: string[];
    keepDbOnlyColumns?: boolean;
  };
  epsg?: number | null;
  epsgSource?: EpsgSource;
  /** 자동 탐지 시도가 끝났는지(성공/실패 무관). epsg가 null이어도 이 값이 true면 더 이상 로딩 중이 아니라 수동 입력 대기 상태다. */
  crsChecked?: boolean;
};


type ShpStatusRow = {
  sourceFile: string;
  pathOrResult: string;
  table: boolean;
  layer: boolean;
  style: boolean;
  define: boolean;
};

type LocalSource = { type: 'local'; files: FolderPickFile[]; folderName: string };
type ServerSource = { type: 'server'; relativePath: string; folderName: string };
type Source = LocalSource | ServerSource;

const TOTAL_STEPS = 4;
const WIZARD_FOOTER_BTN_CLASS = 'min-w-[7rem]';
const STEP_LABELS: Record<number, string> = {
  1: '폴더 선택',
  2: '레이어 구성요소 검사',
  3: '정합성 검증',
  4: '결과',
};

type ConsistencyRow = {
  sourceFile: string;
  pathOrResult: string;
  tableName: string;
  isNew: boolean;
  /** 최초 비교 결과 — 목록 표시용 (모달 반영 후에도 유지) */
  appendCount: number;
  conflictCount: number;
  removeCount: number;
  unchangedCount: number;
  /** 남은 미결 합계 — «반영·검토 필요» / 다음 단계 판정용 */
  pendingRemaining: number;
  error?: string;
};

function tableNameFromShpPath(pathOrResult: string, sourceFile: string): string {
  return shpTableNameFromRelPath(pathOrResult || sourceFile);
}

/** defineLayer 매칭용 — 서버 safeTableName과 동일 규칙 */
function defineTableNameFromShpFile(fileName: string): string {
  const leaf = fileName.split(/[/\\]/).pop() ?? fileName;
  const base = leaf.replace(/\.shp$/i, '');
  const s = base.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+|_+$/g, '') || 'layer_table';
  return s.toLowerCase();
}

function resolveSchemaFromDefineRows(
  shpFileNames: string[],
  defineByName: Map<string, 'layer' | 'public_layer'>,
): 'layer' | 'public_layer' | null {
  const found = new Set<'layer' | 'public_layer'>();
  for (const name of shpFileNames) {
    const key = defineTableNameFromShpFile(name);
    const schema = defineByName.get(key);
    if (schema) found.add(schema);
  }
  if (found.size === 0) return null;
  if (found.size === 1) return found.values().next().value ?? null;
  // 혼재 시 public_layer 우선(공용 레이어 오선택 방지보다, 기존 공용 유지)
  return found.has('public_layer') ? 'public_layer' : 'layer';
}

function lookupDhKey(
  map: Record<string, number>,
  tableName: string
): number | undefined {
  if (map[tableName] != null) return map[tableName];
  const lower = tableName.toLowerCase();
  for (const [k, v] of Object.entries(map)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function consistencyNeedsReview(row: ConsistencyRow): boolean {
  return !row.error && !row.isNew && row.pendingRemaining > 0;
}

type ReportRow = {
  sourceFile: string;
  tableName: string;
  pathOrResult: string;
  layerType: '신규' | '기존';
  table: boolean;
  layer: boolean;
  style: boolean;
  define: boolean;
  rowCount: number | null;
  oldRowCount: number | null;
  group: string;
  korName: string;
  syncAppend: number;
  syncUpdated: number;
  syncKept: number;
  syncRemoved: number;
  syncSummary: string;
  result: '성공' | '실패';
  remark: string;
};

async function fetchTableRowCount(tableName: string): Promise<number> {
  try {
    const res = await call('', 'POST', {
      service: 'devTestService',
      action: 'getLayerTableRowCount',
      params: { tableName },
    });
    const d = res?.data ?? res;
    return typeof d?.count === 'number' ? d.count : 0;
  } catch {
    return 0;
  }
}

function buildSyncSummary(append: number, updated: number, kept: number, removed: number): string {
  const parts: string[] = [];
  if (append > 0) parts.push(`추가 ${append}`);
  if (updated > 0) parts.push(`SHP 반영 ${updated}`);
  if (kept > 0) parts.push(`DB 유지 ${kept}`);
  if (removed > 0) parts.push(`삭제 ${removed}`);
  return parts.length > 0 ? parts.join(' · ') : '변경 없음';
}

function epsgSummaryText(layers: LayerRow[]): string {
  const withEpsg = layers.filter((l): l is LayerRow & { epsg: number } => l.epsg != null);
  if (withEpsg.length === 0) return '-';
  const uniq = Array.from(new Set(withEpsg.map((l) => l.epsg)));
  if (uniq.length === 1) return `EPSG:${uniq[0]}`;
  return `혼재 (${uniq.map((e) => `EPSG:${e}`).join(', ')})`;
}

function parseGeomMetaForReport(g: unknown): {
  hasGeom: boolean;
  type: string | null;
  hash: string | null;
  srs: string | null;
} {
  if (g == null) return { hasGeom: false, type: null, hash: null, srs: null };
  let obj: Record<string, unknown> | null = null;
  if (typeof g === 'string') {
    try { obj = JSON.parse(g) as Record<string, unknown>; } catch {
      return { hasGeom: false, type: null, hash: null, srs: null };
    }
  } else if (typeof g === 'object' && !Array.isArray(g)) {
    obj = g as Record<string, unknown>;
  }
  if (!obj) return { hasGeom: false, type: null, hash: null, srs: null };
  const type = typeof obj.type === 'string' ? obj.type.toUpperCase() : null;
  const hash = typeof obj.hash === 'string' ? obj.hash : null;
  const srs = typeof obj.srs === 'string' && obj.srs.trim() ? obj.srs.trim().toUpperCase() : null;
  const hasGeom =
    type != null
    || hash != null
    || obj._meta === true
    || 'coordinates' in obj
    || 'geometries' in obj;
  return { hasGeom, type, hash, srs };
}

function normalizeGeomForReportDiff(g: unknown): unknown {
  if (g == null || typeof g !== 'object' || Array.isArray(g)) return g;
  const obj = { ...(g as Record<string, unknown>) };
  delete obj.srs;
  return obj;
}

/** Key값 자연 정렬: "2" < "10" < "11", "A2" < "A10" */
function compareKeyValuesNatural(a: string, b: string): number {
  return String(a).localeCompare(String(b), 'ko', { numeric: true, sensitivity: 'base' });
}

/**
 * geom 메타 기반 변경 표시 (좌표 본문 없이).
 * 도형 추가·삭제 / 유형 변경 / 좌표 변경 / 좌표계만 변경 — 전·후 칸을 비대칭으로.
 */
function buildGeomDiffForReport(
  opLabel: string,
  keyField: string,
  keyValue: string,
  oldGeom: unknown,
  newGeom: unknown,
): SyncDiffRow | null {
  const o = parseGeomMetaForReport(oldGeom);
  const n = parseGeomMetaForReport(newGeom);
  if (!o.hasGeom && !n.hasGeom) return null;

  const base = { op: opLabel, keyField, keyValue, field: 'geom' as const };

  if (!o.hasGeom && n.hasGeom) {
    return {
      ...base,
      oldVal: '-',
      newVal: n.type ? `도형 추가 (${n.type})` : '도형 추가',
    };
  }
  if (o.hasGeom && !n.hasGeom) {
    return {
      ...base,
      oldVal: o.type ? `도형 삭제 (${o.type})` : '도형 삭제',
      newVal: '-',
    };
  }

  if (o.type && n.type && o.type !== n.type) {
    return { ...base, oldVal: o.type, newVal: n.type };
  }

  const contentChanged =
    JSON.stringify(normalizeGeomForReportDiff(oldGeom)) !==
    JSON.stringify(normalizeGeomForReportDiff(newGeom));
  const hashChanged = !!(o.hash && n.hash && o.hash !== n.hash);
  const srsChanged = (o.srs ?? '') !== (n.srs ?? '');

  if (hashChanged || contentChanged) {
    return { ...base, oldVal: '(기존)', newVal: '좌표 변경' };
  }
  if (srsChanged) {
    return {
      ...base,
      oldVal: o.srs ?? '(없음)',
      newVal: n.srs ? `${n.srs} (좌표계만 변경)` : '(없음) (좌표계만 변경)',
    };
  }
  return null;
}

function stringifyRowSummary(data: Record<string, unknown> | null): string {
  if (!data) return '-';
  const parts = Object.entries(data)
    .filter(([k]) => k !== 'ogc_fid' && k !== 'geom')
    .map(([k, v]) => `${k}=${v == null ? '' : String(v)}`);
  return parts.length > 0 ? parts.join(', ') : '-';
}

type SyncDiffRow = { op: string; keyField: string; keyValue: string; field: string; oldVal: string; newVal: string };

function buildSyncDiffRowsForReport(log: Record<string, unknown>): SyncDiffRow[] {
  const op = String(log.sl_operation ?? '');
  const keyField = String(log.sl_key_field ?? '');
  const keyValue = String(log.sl_key_value ?? '');
  const old = (log.sl_old_data as Record<string, unknown> | null) ?? null;
  const nw = (log.sl_new_data as Record<string, unknown> | null) ?? null;

  if (op === 'append') {
    return [{ op: '추가', keyField, keyValue, field: '(신규 행)', oldVal: '-', newVal: stringifyRowSummary(nw) }];
  }
  if (op === 'remove') {
    return [{ op: '삭제', keyField, keyValue, field: '(삭제 행)', oldVal: stringifyRowSummary(old), newVal: '-' }];
  }

  const opLabel = op === 'kept' ? 'DB 유지' : 'SHP 반영';
  const oldData = old ?? {};
  const newData = nw ?? {};
  const changed = Object.keys(oldData).filter(
    (k) => k !== 'ogc_fid' && k !== 'geom' && JSON.stringify(oldData[k]) !== JSON.stringify(newData[k])
  );
  const rows: SyncDiffRow[] = changed.map((f) => ({
    op: opLabel,
    keyField,
    keyValue,
    field: f,
    oldVal: oldData[f] == null ? '' : String(oldData[f]),
    newVal: newData[f] == null ? '' : String(newData[f]),
  }));
  const geomRow = buildGeomDiffForReport(opLabel, keyField, keyValue, oldData.geom, newData.geom);
  if (geomRow) rows.push(geomRow);
  if (rows.length === 0) {
    rows.push({ op: opLabel, keyField, keyValue, field: '-', oldVal: '-', newVal: '-' });
  }
  return rows;
}

function sanitizeSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || 'Sheet';
  let candidate = base;
  let i = 1;
  while (used.has(candidate)) {
    const suffix = `_${i}`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
    i++;
  }
  used.add(candidate);
  return candidate;
}

const SHP_EXTENSIONS = new Set([
  '.shp',
  '.shx',
  '.dbf',
  '.prj',
  '.cpg',
  '.sbn',
  '.sbx',
  '.fbn',
  '.fbx',
  '.ain',
  '.aih',
  '.ixs',
  '.mxs',
  '.atx',
  '.xml',
  '.qix',
]);

function isShpRelated(name: string) {
  const ext = name.lastIndexOf('.') >= 0 ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
  return SHP_EXTENSIONS.has(ext);
}

function formatSize(bytes: number) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function folderNameFromLocalFiles(files: FolderPickFile[]): string {
  const rel = files[0]?.webkitRelativePath?.replace(/\\/g, '/');
  if (rel) {
    const parts = rel.split('/').filter(Boolean);
    if (parts.length >= 2) return parts[0];
  }
  return 'uploaded_folder';
}

/** 선택한 폴더 기준 상대경로 (하위 폴더/파일.shp). 메타는 상위 폴더명만 사용 */
function shpRelFromLocalFile(file: FolderPickFile): string {
  const rel = file.webkitRelativePath?.replace(/\\/g, '/') ?? file.name;
  const parts = rel.split('/').filter(Boolean);
  if (parts.length >= 2) return parts.slice(1).join('/');
  return file.name;
}

function layerRelFromReadyPath(pathOrResult: string, ready: string | null): string {
  const p = pathOrResult.replace(/\\/g, '/');
  const prefix = (ready ?? '').replace(/\\/g, '/').replace(/\/$/, '');
  if (prefix && p.startsWith(`${prefix}/`)) return p.slice(prefix.length + 1);
  return p.split('/').pop() ?? p;
}

function StatusCell({ ok }: { ok: boolean }) {
  return ok ? (
    <Check className="mx-auto h-3.5 w-3.5 text-green-600" aria-label="존재" />
  ) : (
    <X className="mx-auto h-3.5 w-3.5 text-red-400" aria-label="없음" />
  );
}

function SchemaIconCell({ status }: { status?: LayerRow['schemaStatus'] }) {
  if (!status || status === 'pending') {
    return <Minus className="mx-auto h-3.5 w-3.5 text-muted-foreground/40" aria-label="대기" />;
  }
  if (status === 'checking') {
    return <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin text-blue-500" aria-label="검증 중" />;
  }
  if (status === 'ok' || status === 'new') {
    return <Check className="mx-auto h-3.5 w-3.5 text-green-600" aria-label="일치" />;
  }
  return <X className="mx-auto h-3.5 w-3.5 text-red-500" aria-label="불일치" />;
}

function schemaRemark(status?: LayerRow['schemaStatus'], detail?: string): string {
  if (status === 'mismatch') return detail ?? 'SHP 파일과 DB 테이블 구조가 일치하지 않습니다.';
  if (status === 'error') return detail ?? '구조 검증 중 오류가 발생했습니다.';
  return '';
}

/** 1단계에서 진행 가능한(일치·신규) SHP만 2단계 구성요소 검사에 남긴다. 폴더에 남은 다른 파일은 제외. */
function filterStatusRowsForLayers(rows: ShpStatusRow[], layerList: LayerRow[]) {
  const allowedNames = new Set(
    layerList
      .filter((l) => l.schemaStatus === 'ok' || l.schemaStatus === 'new')
      .map((l) => l.name.replace(/\\/g, '/').toLowerCase())
  );
  if (allowedNames.size === 0) return [];
  return rows.filter((r) =>
    allowedNames.has(String(r.sourceFile ?? '').replace(/\\/g, '/').toLowerCase())
  );
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  relativePath?: string;
  showServerPickButton?: boolean;
  onPickFromServer?: () => void;
  serverFolderSelection?: { relativePath: string; folderName: string } | null;
  onClearServerFolderSelection?: () => void;
  configureVisible?: boolean;
  onSuccess?: () => void;
};

export function ShpWizardModal({
  open,
  onOpenChange,
  relativePath = 'shp_data',
  showServerPickButton,
  onPickFromServer,
  serverFolderSelection,
  onClearServerFolderSelection,
  configureVisible = true,
  onSuccess,
}: Props) {
  const { data: session } = useSession();
  const operatorId = String(session?.user?.id ?? '').trim();
  const operatorName = String(session?.user?.name ?? '').trim();
  const operatorLabel = useMemo(() => {
    if (operatorId && operatorName) return `${operatorId}(${operatorName})`;
    return operatorId || operatorName || '';
  }, [operatorId, operatorName]);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const workNameRef = useRef('');
  const groupNameRef = useRef('');
  const consistencyStartedRef = useRef(false);
  /** 같은 테이블에 대한 정합성 검증(ogr2ogr import)이 겹쳐 실행되어 임시 테이블 락 대기로 멈추는 것을 방지 */
  const inFlightChecksRef = useRef<Map<string, Promise<ConsistencyRow>>>(new Map());
  const step1NextClickRef = useRef(0);
  const step3NextClickRef = useRef(0);
  const oldRowCountsRef = useRef<Record<string, number>>({});
  /** 최초 정합성 비교 건수. 목록 표시·이력 확정용 (모달 닫기 후 pending으로 덮지 않음) */
  const initialCompareCountsRef = useRef<
    Record<
      string,
      { appendCount: number; conflictCount: number; removeCount: number; unchangedCount: number }
    >
  >({});
  const syncLogsByTableRef = useRef<Record<string, Array<Record<string, unknown>>>>({});
  /** 이력(lh) row 키. 정합성 검증 시작 시 eager하게 생성되어 sync_log와 이력을 연결하는 데 쓰인다. */
  const wizardLhKeyRef = useRef<number | undefined>(undefined);
  /** 테이블명 → 상세 이력(dh) row 키. 정합성 검증 시작 시 statusRows 전체에 대해 eager하게 생성됨. */
  const dhKeyByTableRef = useRef<Record<string, number>>({});
  const { upload, reset, state: uploadState } = useChunkedUpload();

  const [step, setStep] = useState(1);
  const [source, setSource] = useState<Source | null>(null);
  const [workName, setWorkName] = useState('');
  /** 폴더명 3번째 세그먼트(그룹). 없으면 수동 입력 */
  const [groupName, setGroupName] = useState('');
  /** 업로드 대상 DB 스키마. layer=이력 full geom, public_layer=hash */
  const [targetDbSchema, setTargetDbSchema] = useState<'layer' | 'public_layer'>('layer');
  /** 사용자가 라디오를 직접 바꾼 뒤에는 define 자동선택을 덮어쓰지 않음 */
  const targetDbSchemaTouchedRef = useRef(false);
  /** 1단계 그룹명·저장 스키마 (상세 옵션) */
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [folderEpsg, setFolderEpsg] = useState<string | null>(null);
  type CrsDetectionResult = { candidates: ShpCrsCandidate[]; reference5181?: ShpCrsCandidate };
  const [crsCandidatesByFile, setCrsCandidatesByFile] = useState<Record<string, CrsDetectionResult>>({});
  const [crsModalOpen, setCrsModalOpen] = useState(false);
  const [crsModalTarget, setCrsModalTarget] = useState<string | null>(null);
  const [crsModalCurrentEpsg, setCrsModalCurrentEpsg] = useState<number | null>(null);
  const [crsCandidates, setCrsCandidates] = useState<ShpCrsCandidate[]>([]);
  const [crsReference5181, setCrsReference5181] = useState<ShpCrsCandidate | undefined>(undefined);
  const [crsCandidateGeojson, setCrsCandidateGeojson] = useState<Record<string, unknown> | null>(null);
  /** 좌표계 미리보기 로딩 중인 파일 경로(pathOrResult). null이면 대기 */
  const [crsModalLoadingPath, setCrsModalLoadingPath] = useState<string | null>(null);
  const crsDetectStartedRef = useRef(false);
  const [layers, setLayers] = useState<LayerRow[]>([]);
  const [layersLoading, setLayersLoading] = useState(false);
  const [layersError, setLayersError] = useState<string | null>(null);
  /** 신규(테이블 없음) SHP만 — pathOrResult → extra로 옮길 속성 */
  const [extraFieldsByPath, setExtraFieldsByPath] = useState<
    Record<string, ShpExtraFieldMapping[]>
  >({});
  /** 기존 테이블 — 추가속성 유지 / 다시 지정 */
  const [extraModeByPath, setExtraModeByPath] = useState<
    Record<string, 'keep' | 'respecify'>
  >({});

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ current: 0, total: 0 });
  const [uploadFileName, setUploadFileName] = useState('');
  const [schemaChecking, setSchemaChecking] = useState(false);
  const [schemaResolveOpen, setSchemaResolveOpen] = useState(false);
  const [schemaResolvePayload, setSchemaResolvePayload] = useState<SchemaResolvePayload | null>(null);
  const [schemaResolveBusy, setSchemaResolveBusy] = useState(false);
  const [schemaResolveError, setSchemaResolveError] = useState<string | null>(null);
  const [stepBusy, setStepBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 1000);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const [readyPath, setReadyPath] = useState<string | null>(null);
  const [statusRows, setStatusRows] = useState<ShpStatusRow[]>([]);
  const [consistencyRows, setConsistencyRows] = useState<ConsistencyRow[]>([]);
  const [consistencyChecking, setConsistencyChecking] = useState(false);
  const [consistencyDone, setConsistencyDone] = useState(false);
  const [keyFieldModalTable, setKeyFieldModalTable] = useState<string | null>(null);
  /** 누적 모드: 지난 연도 등 DB에만 있는 행을 삭제 후보로 올리지 않음 (소규모 공공시설 등) */
  const [accumulateMode, setAccumulateMode] = useState(false);
  const accumulateModeRef = useRef(false);
  const [componentSetupRunning, setComponentSetupRunning] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncModalTarget, setSyncModalTarget] = useState<{
    tableName: string;
    shpPath: string;
    sourceSrsOverride?: string;
  } | null>(null);
  const [reportRows, setReportRows] = useState<ReportRow[]>([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportLoaded, setReportLoaded] = useState(false);
  const [completing, setCompleting] = useState(false);

  const folderInputId = 'shp-wizard-folder-input';

  useEffect(() => {
    workNameRef.current = workName;
  }, [workName]);
  useEffect(() => {
    groupNameRef.current = groupName;
  }, [groupName]);
  const applyFolderMeta = useCallback((folderName: string) => {
    const meta = parseShpFolderName(folderName);
    const name = meta.workName ?? '';
    const group = String(meta.group ?? '').trim();
    workNameRef.current = name;
    groupNameRef.current = group;
    setWorkName(name);
    setGroupName(group);
    setFolderEpsg(meta.epsg ?? null);
    setCrsCandidatesByFile({});
    setCrsModalOpen(false);
    setCrsModalTarget(null);
    setCrsModalCurrentEpsg(null);
    setCrsCandidates([]);
    setCrsReference5181(undefined);
    setCrsCandidateGeojson(null);
    setCrsModalLoadingPath(null);
    crsDetectStartedRef.current = false;
    return name;
  }, []);

  const resetForm = useCallback(() => {
    setStep(1);
    setSource(null);
    setWorkName('');
    setGroupName('');
    setTargetDbSchema('layer');
    targetDbSchemaTouchedRef.current = false;
    setShowAdvancedOptions(false);
    workNameRef.current = '';
    groupNameRef.current = '';
    setFolderEpsg(null);
    setCrsCandidatesByFile({});
    setCrsModalOpen(false);
    setCrsModalTarget(null);
    setCrsModalCurrentEpsg(null);
    setCrsCandidates([]);
    setCrsReference5181(undefined);
    setCrsCandidateGeojson(null);
    setCrsModalLoadingPath(null);
    crsDetectStartedRef.current = false;
    setLayers([]);
    setLayersLoading(false);
    setLayersError(null);
    setExtraFieldsByPath({});
    setUploading(false);
    setUploadProgress({ current: 0, total: 0 });
    setUploadFileName('');
    setSchemaChecking(false);
    setStepBusy(false);
    setReadyPath(null);
    setStatusRows([]);
    setConsistencyRows([]);
    setConsistencyChecking(false);
    setConsistencyDone(false);
    setComponentSetupRunning(false);
    consistencyStartedRef.current = false;
    step1NextClickRef.current = 0;
    step3NextClickRef.current = 0;
    setSyncModalOpen(false);
    setSyncModalTarget(null);
    setReportRows([]);
    setReportLoading(false);
    setReportLoaded(false);
    oldRowCountsRef.current = {};
    initialCompareCountsRef.current = {};
    syncLogsByTableRef.current = {};
    wizardLhKeyRef.current = undefined;
    dhKeyByTableRef.current = {};
    reset();
  }, [reset]);

  useEffect(() => {
    if (!open) resetForm();
  }, [open, resetForm]);

  const uploadLocalFolder = useCallback(
    async (local: LocalSource): Promise<string> => {
      const shpRelated = local.files.filter((f) => isShpRelated(f.name));
      if (shpRelated.length === 0) throw new Error('shapefile 관련 파일이 없습니다.');

      setUploading(true);
      setUploadProgress({ current: 0, total: shpRelated.length });
      setUploadFileName('');

      try {
        for (let i = 0; i < shpRelated.length; i++) {
          const file = shpRelated[i];
          setUploadFileName(file.name);
          setUploadProgress({ current: i, total: shpRelated.length });
          let shpSavePath = file.name;
          const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
          if (rel) shpSavePath = rel.replace(/\\/g, '/');

          const uploadResult = await upload(file, 'shp', { shpSavePath });
          if (uploadResult?.error) throw new Error(uploadResult.error);
        }

        const slashPath = shpRelated[0]
          ? ((shpRelated[0] as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/\\/g, '/') ??
            shpRelated[0].name)
          : '';
        const parts = slashPath.split('/').filter(Boolean);
        if (parts.length > 0) {
          return `shp_data/${parts[0]}`;
        }
        const rp = relativePath.replace(/\\/g, '/').replace(/\/$/, '');
        return `${rp}/${local.folderName}`;
      } finally {
        setUploading(false);
        setUploadFileName('');
        setUploadProgress({ current: 0, total: 0 });
        reset();
      }
    },
    [upload, reset, relativePath]
  );

  const fetchStatusList = useCallback(async (path: string) => {
    const res = await call('', 'POST', {
      service: 'shpUploadService',
      action: 'getShpStatusList',
      params: { relativePath: path, recursive: true },
    });
    const data = res?.data ?? res;
    return (data?.rows ?? []) as ShpStatusRow[];
  }, []);

  /** 배치(lh) 이력 키가 없으면 생성 */
  const ensureWizardLhKey = useCallback(async (): Promise<number | undefined> => {
    if (wizardLhKeyRef.current) return wizardLhKeyRef.current;
    try {
      const contents = workNameRef.current || '';
      const histRes = await call('', 'POST', {
        service: 'layerHistoryService',
        action: 'createLayerHistory',
        params: {
          contents: contents.length > 500 ? contents.slice(0, 497) + '…' : contents,
          successCount: 0,
          failCount: 0,
          createUser: operatorLabel || undefined,
        },
      });
      const hd = histRes?.data ?? histRes;
      if (hd?.lhKey) {
        wizardLhKeyRef.current = hd.lhKey as number;
        return wizardLhKeyRef.current;
      }
    } catch {
      /* ignore */
    }
    return undefined;
  }, [operatorLabel]);

  /** 테이블별 상세이력 초안 — 유지/반영 시 sync_log에 dhKey가 붙도록 비교·모달 전에 확보 */
  const ensureDhKeyForTable = useCallback(async (params: {
    tableName: string;
    shpPath?: string;
    group?: string;
    korName?: string;
  }): Promise<number | undefined> => {
    const tableName = String(params.tableName ?? '').trim();
    if (!tableName) return undefined;
    const existing = lookupDhKey(dhKeyByTableRef.current, tableName);
    if (existing) return existing;
    const lhKey = await ensureWizardLhKey();
    if (!lhKey) return undefined;
    try {
      const draftRes = await call('', 'POST', {
        service: 'layerHistoryService',
        action: 'createLayerDetailHistoryDraft',
        params: {
          lhKey,
          name: tableName,
          type: '진행중',
          shpPath: params.shpPath,
          group: params.group,
          korName: params.korName,
        },
      });
      const dd = draftRes?.data ?? draftRes;
      if (dd?.dhKey) {
        const dhKey = dd.dhKey as number;
        dhKeyByTableRef.current[tableName] = dhKey;
        dhKeyByTableRef.current[tableName.toLowerCase()] = dhKey;
        return dhKey;
      }
    } catch {
      /* ignore */
    }
    return lookupDhKey(dhKeyByTableRef.current, tableName);
  }, [ensureWizardLhKey]);

  const performSingleRowCheck = useCallback(async (row: ShpStatusRow): Promise<ConsistencyRow> => {
    const tableName = tableNameFromShpPath(row.pathOrResult, row.sourceFile);
    if (!row.table) {
      return {
        sourceFile: row.sourceFile,
        pathOrResult: row.pathOrResult,
        tableName,
        isNew: true,
        appendCount: 0,
        conflictCount: 0,
        removeCount: 0,
        unchangedCount: 0,
        pendingRemaining: 0,
        error: '테이블 없음 — 2단계에서 구성요소를 먼저 생성하세요.',
      };
    }
    const layerRow = layers.find((l) => l.name.toLowerCase() === row.sourceFile.toLowerCase());
    // 신규는 적재 전 기준(0). 기존만 비교 직전 DB 행 수를 «이전»으로 스냅샷.
    if (!(row.pathOrResult in oldRowCountsRef.current)) {
      oldRowCountsRef.current[row.pathOrResult] =
        layerRow?.schemaStatus === 'new' ? 0 : await fetchTableRowCount(tableName);
    }
    // 비교 전 초안 확보 — 이후 유지 선택 시 sl_dh_key가 NULL로 남지 않음
    const wizardGroup = groupNameRef.current.trim() || undefined;
    const dhKeyBefore = await ensureDhKeyForTable({
      tableName,
      shpPath: row.pathOrResult,
      group: wizardGroup,
    });
    const res = await call('', 'POST', {
      service: 'shpUploadService',
      action: 'compareShpWithTable',
      params: {
        pathOrResult: row.pathOrResult,
        sourceSrsOverride: layerRow?.epsg != null ? `EPSG:${layerRow.epsg}` : undefined,
        ...(dhKeyBefore != null ? { dhKey: dhKeyBefore } : {}),
        ...(accumulateModeRef.current ? { accumulate: true } : {}),
      },
    });
    const d = res?.data ?? res;
    const resolvedTableName =
      typeof d?.tableName === 'string' && d.tableName ? d.tableName : tableName;
    // sync_log 테이블명(정규화)과 이력 name 불일치 방지
    if (resolvedTableName !== tableName && dhKeyBefore != null) {
      dhKeyByTableRef.current[resolvedTableName] = dhKeyBefore;
      dhKeyByTableRef.current[resolvedTableName.toLowerCase()] = dhKeyBefore;
    } else if (!lookupDhKey(dhKeyByTableRef.current, resolvedTableName)) {
      await ensureDhKeyForTable({
        tableName: resolvedTableName,
        shpPath: row.pathOrResult,
        group: wizardGroup,
      });
    }
    if (!d?.success) {
      return {
        sourceFile: row.sourceFile,
        pathOrResult: row.pathOrResult,
        tableName: resolvedTableName,
        isNew: false,
        appendCount: 0,
        conflictCount: 0,
        removeCount: 0,
        unchangedCount: 0,
        pendingRemaining: 0,
        error: typeof d?.error === 'string' ? d.error : '정합성 검증 실패',
      };
    }
    const appendCount = d.appendCount ?? 0;
    const conflictCount = d.conflictCount ?? 0;
    const removeCount = d.removeCount ?? 0;
    const unchangedCount = d.unchangedCount ?? 0;
    const pendingRemaining = appendCount + conflictCount + removeCount;
    const counts = { appendCount, conflictCount, removeCount, unchangedCount };
    initialCompareCountsRef.current[tableName] = counts;
    initialCompareCountsRef.current[resolvedTableName] = counts;
    initialCompareCountsRef.current[tableName.toLowerCase()] = counts;
    initialCompareCountsRef.current[resolvedTableName.toLowerCase()] = counts;

    // A: 비교 성공 즉시 상세이력에 이전·추가·변경·삭제 저장 (4단계/ref에만 의존하지 않음)
    const dhKey =
      dhKeyBefore
      ?? lookupDhKey(dhKeyByTableRef.current, resolvedTableName);
    if (dhKey) {
      const oldData = oldRowCountsRef.current[row.pathOrResult] ?? 0;
      try {
        await call('', 'POST', {
          service: 'layerHistoryService',
          action: 'updateDetailCounts',
          params: {
            dhKey,
            oldData,
            appendCount,
            conflictCount,
            removeCount,
          },
        });
      } catch { /* 이력 숫자 저장 실패가 비교 성공을 막지 않음 */ }
    }

    return {
      sourceFile: row.sourceFile,
      pathOrResult: row.pathOrResult,
      tableName: resolvedTableName,
      isNew: false,
      appendCount,
      conflictCount,
      removeCount,
      unchangedCount,
      pendingRemaining,
    };
  }, [layers, ensureDhKeyForTable]);

  const checkSingleRow = useCallback((row: ShpStatusRow): Promise<ConsistencyRow> => {
    const tableName = tableNameFromShpPath(row.pathOrResult, row.sourceFile);
    const existing = inFlightChecksRef.current.get(tableName);
    if (existing) return existing;
    const promise = performSingleRowCheck(row).finally(() => {
      inFlightChecksRef.current.delete(tableName);
    });
    inFlightChecksRef.current.set(tableName, promise);
    return promise;
  }, [performSingleRowCheck]);

  const runConsistencyCheck = useCallback(async () => {
    if (statusRows.length === 0 || consistencyChecking) return;
    setLayersError(null);
    setConsistencyChecking(true);
    setConsistencyDone(false);
    setConsistencyRows([]);
    try {
      // 3단계 진입 시 배치·상세 이력 초안을 먼저 만들어 유지/반영에 dhKey가 붙게 함
      await ensureWizardLhKey();
      const results: ConsistencyRow[] = [];
      for (const row of statusRows) {
        results.push(await checkSingleRow(row));
      }
      setConsistencyRows(results);
      setConsistencyDone(true);
    } catch (e: unknown) {
      setLayersError(e instanceof Error ? e.message : String(e));
    } finally {
      setConsistencyChecking(false);
    }
  }, [statusRows, checkSingleRow, consistencyChecking, ensureWizardLhKey]);

  const openSyncReview = useCallback(async (row: ConsistencyRow) => {
    const layerRow = layers.find((l) => l.name.toLowerCase() === row.sourceFile.toLowerCase());
    await ensureDhKeyForTable({
      tableName: row.tableName,
      shpPath: row.pathOrResult,
      group: groupNameRef.current.trim() || undefined,
    });
    setSyncModalTarget({
      tableName: row.tableName,
      shpPath: row.pathOrResult,
      sourceSrsOverride: layerRow?.epsg != null ? `EPSG:${layerRow.epsg}` : undefined,
    });
    setSyncModalOpen(true);
  }, [layers, ensureDhKeyForTable]);

  const recheckRowByTableName = useCallback(async (tableName: string) => {
    const statusRow = statusRows.find(
      (r) => tableNameFromShpPath(r.pathOrResult, r.sourceFile) === tableName
    );
    if (!statusRow) return;
    const updated = await checkSingleRow(statusRow);
    setConsistencyRows((prev) => {
      const next = prev.map((r) => (r.pathOrResult === updated.pathOrResult ? updated : r));
      const allOk = next.every((r) => !r.error && (r.isNew || !consistencyNeedsReview(r)));
      setConsistencyDone(allOk);
      return next;
    });
  }, [statusRows, checkSingleRow, consistencyRows]);

  /**
   * 정합성 모달 닫은 뒤 미결만 갱신.
   * 목록의 추가·변경·삭제·동일은 최초 비교 결과를 유지한다.
   */
  const refreshConsistencyRowFromLogs = useCallback(async (tableName: string) => {
    const countPending = async (op: 'new' | 'conflict' | 'delete') => {
      try {
        const res = await call('', 'POST', {
          service: 'shpUploadService',
          action: 'getSyncLogs',
          params: {
            tableName,
            pendingOnly: true,
            currentSessionOnly: true,
            countOnly: true,
            opFilters: [op],
            page: 1,
            limit: 1,
          },
        });
        const d = res?.data ?? res;
        return typeof d?.total === 'number' ? d.total : 0;
      } catch {
        return 0;
      }
    };
    const [pendingAppend, pendingConflict, pendingRemove] = await Promise.all([
      countPending('new'),
      countPending('conflict'),
      countPending('delete'),
    ]);
    const pendingRemaining = pendingAppend + pendingConflict + pendingRemove;
    const initial =
      initialCompareCountsRef.current[tableName]
      ?? initialCompareCountsRef.current[tableName.toLowerCase()];
    setConsistencyRows((prev) => {
      const next = prev.map((r) => {
        if (r.tableName.toLowerCase() !== tableName.toLowerCase()) return r;
        return {
          ...r,
          ...(initial
            ? {
                appendCount: initial.appendCount,
                conflictCount: initial.conflictCount,
                removeCount: initial.removeCount,
                unchangedCount: initial.unchangedCount,
              }
            : {}),
          pendingRemaining,
          error: undefined,
        };
      });
      const allOk = next.every((r) => !r.error && (r.isNew || !consistencyNeedsReview(r)));
      setConsistencyDone(allOk);
      return next;
    });
  }, []);

  const copyRemark = useCallback((text: string, key: string) => {
    if (!text) return;
    void copyTextToClipboard(text).then((ok) => {
      if (ok) setToastMsg('복사됨');
    });
  }, []);

  const loadReport = useCallback(async () => {
    if (statusRows.length === 0) {
      setReportRows([]);
      setReportLoaded(true);
      return;
    }
    setReportLoading(true);
    setLayersError(null);
    try {
      const defineMap = new Map<string, { group: string; korName: string }>();
      try {
        const defineRes = await call('', 'POST', {
          service: 'devTestService',
          action: 'getDefineLayerTables',
          params: {},
        });
        const dd = defineRes?.data ?? defineRes;
        if (dd?.success && Array.isArray(dd.tables)) {
          for (const t of dd.tables as Array<Record<string, unknown>>) {
            const name = String(t.define_table_name ?? '').trim();
            if (!name) continue;
            defineMap.set(name.toLowerCase(), {
              group: String(t.define_table_group ?? '').trim(),
              korName: String(t.define_table_kor_name ?? '').trim(),
            });
          }
        }
      } catch { /* ignore */ }

      const rows: ReportRow[] = [];
      for (const status of statusRows) {
        const pathTableName = tableNameFromShpPath(status.pathOrResult, status.sourceFile);
        const consistency = consistencyRows.find((r) => r.pathOrResult === status.pathOrResult);
        // 비교 API가 정규화한 테이블명 우선 (경로 basename과 다를 수 있음)
        const tableName = (consistency?.tableName?.trim() || pathTableName);
        const layerMeta = layers.find((l) => l.name.toLowerCase() === status.sourceFile.toLowerCase());
        const isNewLayer = layerMeta?.schemaStatus === 'new';
        const componentsOk = status.table && status.layer && status.style && status.define;

        let syncAppend = 0;
        let syncUpdated = 0;
        let syncKept = 0;
        let syncRemoved = 0;
        let pendingCount = 0;
        let hasCompareCounts = false;
        let compareDiffTotal = 0;
        let initial:
          | { appendCount: number; conflictCount: number; removeCount: number; unchangedCount: number }
          | undefined;
        if (!isNewLayer && status.table) {
          // 추가·변경·삭제 열(countPatch)용 최초 비교 건수. 업데이트 내용 문구는 실제 반영 결과(sync_log) 사용.
          initial =
            initialCompareCountsRef.current[tableName]
            ?? initialCompareCountsRef.current[tableName.toLowerCase()]
            ?? initialCompareCountsRef.current[pathTableName]
            ?? initialCompareCountsRef.current[pathTableName.toLowerCase()];
          if (initial) {
            hasCompareCounts = true;
            compareDiffTotal = initial.appendCount + initial.conflictCount + initial.removeCount;
          }

          const dhKey =
            lookupDhKey(dhKeyByTableRef.current, tableName)
            ?? lookupDhKey(dhKeyByTableRef.current, pathTableName);
          try {
            const syncRes = await call('', 'POST', {
              service: 'shpUploadService',
              action: 'getSyncLogs',
              params: {
                tableName,
                ...(dhKey ? { dhKey } : { currentSessionOnly: true }),
                includeCounts: true,
                page: 1,
                limit: 1,
                light: true,
                includeTotal: false,
              },
            });
            const syncData = syncRes?.data ?? syncRes;
            if (syncData?.success && syncData.counts) {
              const c = syncData.counts;
              pendingCount = c.pending ?? 0;
              const a = c.append ?? 0;
              const u = c.updated ?? 0;
              const k = c.kept ?? 0;
              const r = c.remove ?? 0;
              // 실제 의도/반영 건수가 있을 때만 sync_log 사용. 빈 counts는 fallback을 막지 않음
              if (a + u + k + r > 0) {
                syncAppend = a;
                syncUpdated = u;
                syncKept = k;
                syncRemoved = r;
              } else if (initial) {
                syncAppend = initial.appendCount;
                syncRemoved = initial.removeCount;
                if (pendingCount > 0) {
                  // 미결이면 충돌을 SHP 반영으로 오인하지 않음
                  syncUpdated = 0;
                  syncKept = 0;
                } else {
                  syncUpdated = initial.conflictCount;
                  syncKept = 0;
                }
              }
            } else if (initial) {
              syncAppend = initial.appendCount;
              syncUpdated = initial.conflictCount;
              syncRemoved = initial.removeCount;
            }
          } catch {
            if (initial) {
              syncAppend = initial.appendCount;
              syncUpdated = initial.conflictCount;
              syncRemoved = initial.removeCount;
            }
          }

          const appliedTotal = syncAppend + syncUpdated + syncKept + syncRemoved;
          const EXCEL_LOG_CAP = 2000;
          if (appliedTotal > 0 && appliedTotal <= EXCEL_LOG_CAP) {
            try {
              const listRes = await call('', 'POST', {
                service: 'shpUploadService',
                action: 'getSyncLogs',
                params: {
                  tableName,
                  ...(dhKey ? { dhKey } : { currentSessionOnly: true }),
                  light: true,
                  page: 1,
                  limit: Math.min(EXCEL_LOG_CAP, Math.max(appliedTotal, 1)),
                  includeTotal: false,
                },
              });
              const listData = listRes?.data ?? listRes;
              const logs: Array<Record<string, unknown>> = listData?.success ? (listData.rows ?? []) : [];
              syncLogsByTableRef.current[tableName] = logs.filter(
                (log) => !!log.sl_operation && log.sl_rolled_back !== true
              );
            } catch {
              syncLogsByTableRef.current[tableName] = [];
            }
          } else {
            syncLogsByTableRef.current[tableName] = [];
          }
        }

        const rowCount = componentsOk ? await fetchTableRowCount(tableName) : null;
        // 신규: 이전은 항상 0, 추가 = 적재 후 행 수 (일괄 import는 정합성 비교 건수가 없음)
        const oldRowCount = isNewLayer
          ? 0
          : (oldRowCountsRef.current[status.pathOrResult] ?? null);
        if (isNewLayer && rowCount != null && rowCount > 0) {
          syncAppend = rowCount;
        }
        const defineMeta = defineMap.get(tableName.toLowerCase());
        const wizardGroup = groupNameRef.current.trim();
        // 비교 추가·변경·삭제 0 → «변경 없음». 미결·비교 건수가 있으면 0으로 «변경 없음» 처리하지 않음.
        const appliedDiff = syncAppend + syncUpdated + syncRemoved;
        const syncSummary = isNewLayer
          ? '신규 레이어 import'
          : hasCompareCounts && compareDiffTotal === 0
            ? '변경 없음'
            : appliedDiff + syncKept > 0
              ? buildSyncSummary(syncAppend, syncUpdated, syncKept, syncRemoved)
              : pendingCount > 0
                ? `미결 ${pendingCount}`
                : compareDiffTotal > 0 && initial
                  ? buildSyncSummary(
                      initial.appendCount,
                      initial.conflictCount,
                      0,
                      initial.removeCount
                    )
                  : '변경 없음';
        const hasError = !!consistency?.error || !componentsOk;
        const remark = consistency?.error
          ?? (!componentsOk ? 'Table·Layer·Style·Define 구성 미완료' : '');

        rows.push({
          sourceFile: status.sourceFile,
          tableName,
          pathOrResult: status.pathOrResult,
          layerType: isNewLayer ? '신규' : '기존',
          table: status.table,
          layer: status.layer,
          style: status.style,
          define: status.define,
          rowCount,
          oldRowCount,
          group: wizardGroup || defineMeta?.group || '',
          korName: defineMeta?.korName ?? '',
          syncAppend,
          syncUpdated,
          syncKept,
          syncRemoved,
          syncSummary,
          result: hasError ? '실패' : '성공',
          remark,
        });
      }
      setReportRows(rows);
      setReportLoaded(true);
    } catch (e: unknown) {
      setLayersError(e instanceof Error ? e.message : String(e));
      setReportRows([]);
      setReportLoaded(false);
    } finally {
      setReportLoading(false);
    }
  }, [statusRows, consistencyRows, layers, groupName]);

  const syncTargetSchemaFromDefine = useCallback(async (shpFileNames: string[]) => {
    if (targetDbSchemaTouchedRef.current || shpFileNames.length === 0) return;
    try {
      const defineRes = await call('', 'POST', {
        service: 'devTestService',
        action: 'getDefineLayerTables',
        params: {},
      });
      const dd = defineRes?.data ?? defineRes;
      if (!dd?.success || !Array.isArray(dd.tables)) return;
      const defineByName = new Map<string, 'layer' | 'public_layer'>();
      for (const t of dd.tables as Array<Record<string, unknown>>) {
        const name = String(t.define_table_name ?? '').trim();
        if (!name) continue;
        const schema =
          String(t.define_table_schema ?? '').trim() === 'public_layer' ? 'public_layer' : 'layer';
        defineByName.set(name.toLowerCase(), schema);
      }
      const resolved = resolveSchemaFromDefineRows(shpFileNames, defineByName);
      if (resolved && !targetDbSchemaTouchedRef.current) {
        setTargetDbSchema(resolved);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const runSchemaValidation = useCallback(async (relPath: string) => {
    setSchemaChecking(true);
    const waiversByFile: Record<string, { keepDbTypes?: string[]; keepDbOnlyColumns?: boolean }> = {};
    setLayers((prev) => {
      for (const l of prev) {
        if (l.schemaWaivers) waiversByFile[l.name.toLowerCase()] = l.schemaWaivers;
      }
      return prev.map((l) => ({
        ...l,
        schemaStatus: 'checking' as const,
        schemaDetail: undefined,
        schemaCompare: undefined,
      }));
    });
    try {
      const res = await call('', 'POST', {
        service: 'shpUploadService',
        action: 'compareShpFolderSchema',
        params: {
          relativePath: relPath,
          dbSchema: targetDbSchema,
          waiversByFile,
          recursive: true,
        },
      });
      const d = res?.data ?? res;
      const results: Array<{
        sourceFile: string;
        pathOrResult?: string;
        tableName?: string;
        ok: boolean;
        isNew: boolean;
        message?: string;
        error?: string;
        success?: boolean;
        missingInDb?: string[];
        missingInShp?: string[];
        typeMismatches?: Array<{ name: string; shpType: string; dbType: string }>;
      }> = d?.results ?? [];

      const byFile = new Map(results.map((r) => [r.sourceFile.toLowerCase(), r]));
      let hasMismatch = false;

      setLayers((prev) =>
        prev.map((l) => {
          const r = byFile.get(l.name.toLowerCase());
          if (!r) {
            return {
              ...l,
              schemaStatus: 'error' as const,
              schemaDetail: '검증 결과 없음',
              schemaCompare: undefined,
            };
          }
          if (!r.success && r.error) {
            hasMismatch = true;
            return {
              ...l,
              schemaStatus: 'error' as const,
              schemaDetail: r.error,
              schemaCompare: undefined,
            };
          }
          if (r.isNew) {
            return {
              ...l,
              schemaStatus: 'new' as const,
              schemaDetail: '신규',
              schemaCompare: undefined,
              schemaWaivers: undefined,
            };
          }
          if (r.ok) {
            return {
              ...l,
              schemaStatus: 'ok' as const,
              schemaDetail: '구조 일치',
              schemaCompare: undefined,
            };
          }
          hasMismatch = true;
          const compare: SchemaResolvePayload = {
            sourceFile: r.sourceFile,
            pathOrResult: r.pathOrResult ?? '',
            tableName: r.tableName ?? '',
            missingInDb: r.missingInDb ?? [],
            missingInShp: r.missingInShp ?? [],
            typeMismatches: r.typeMismatches ?? [],
            message: r.message,
          };
          return {
            ...l,
            schemaStatus: 'mismatch' as const,
            schemaDetail: r.message ?? '구조 불일치',
            schemaCompare: compare,
          };
        })
      );

      // define에 있는 레이어 스키마로 저장 스키마 자동 선택 (사용자 미수정 시)
      const existingFiles = results
        .filter((r) => r.success && !r.isNew)
        .map((r) => r.sourceFile);
      await syncTargetSchemaFromDefine(
        existingFiles.length > 0 ? existingFiles : results.map((r) => r.sourceFile),
      );

      if (hasMismatch) {
        setLayersError(
          '일부 레이어의 SHP 파일과 DB 테이블 구조가 맞지 않습니다. 비고를 클릭해 스키마를 해소하거나 SHP·DB를 수정한 뒤 다시 검증하세요.'
        );
      } else {
        setLayersError((prev) =>
          prev?.includes('SHP 파일과 DB 테이블 구조가 맞지 않습니다') ? null : prev
        );
      }
    } catch (e: unknown) {
      setLayersError(e instanceof Error ? e.message : String(e));
      setLayers((prev) =>
        prev.map((l) => ({
          ...l,
          schemaStatus: 'error' as const,
          schemaDetail: '검증 실패',
          schemaCompare: undefined,
        }))
      );
    } finally {
      setSchemaChecking(false);
    }
  }, [syncTargetSchemaFromDefine, targetDbSchema]);

  const openSchemaResolve = useCallback((row: LayerRow) => {
    if (row.schemaStatus !== 'mismatch' || !row.schemaCompare) {
      const text = schemaRemark(row.schemaStatus, row.schemaDetail);
      if (text) void copyRemark(text, `layers-${row.name}`);
      return;
    }
    setSchemaResolveError(null);
    setSchemaResolvePayload(row.schemaCompare);
    setSchemaResolveOpen(true);
  }, [copyRemark]);

  const applySchemaResolve = useCallback(
    async (input: SchemaResolveApplyInput) => {
      if (!schemaResolvePayload?.pathOrResult || !readyPath) {
        setSchemaResolveError('파일 경로를 찾을 수 없습니다. 폴더를 다시 선택한 뒤 검증하세요.');
        return;
      }
      setSchemaResolveBusy(true);
      setSchemaResolveError(null);
      try {
        const res = await call('', 'POST', {
          service: 'shpUploadService',
          action: 'resolveShpSchemaMismatch',
          params: {
            pathOrResult: schemaResolvePayload.pathOrResult,
            dbSchema: targetDbSchema,
            mode: input.mode,
            typeChoices: input.typeChoices,
            createUser: operatorLabel || null,
          },
        });
        const d = (res?.data ?? res) as {
          success?: boolean;
          error?: string;
          backupTableName?: string;
          waivers?: LayerRow['schemaWaivers'];
          log?: string[];
        };
        if (d?.success !== true) {
          const detail =
            typeof d?.error === 'string' && d.error.trim()
              ? d.error
              : '스키마 해소에 실패했습니다.';
          const logTail =
            Array.isArray(d?.log) && d.log.length > 0 ? `\n(${d.log.join(' → ')})` : '';
          setSchemaResolveError(`${detail}${logTail}`);
          return;
        }
        const fileKey = schemaResolvePayload.sourceFile.toLowerCase();
        setLayers((prev) =>
          prev.map((l) => {
            if (l.name.toLowerCase() !== fileKey) return l;
            if (input.mode === 'recreate') {
              return { ...l, schemaWaivers: undefined };
            }
            return { ...l, schemaWaivers: d.waivers };
          })
        );
        setSchemaResolveOpen(false);
        setSchemaResolvePayload(null);
        requestShpHistoryRefresh();
        await runSchemaValidation(readyPath);
        if (d.backupTableName) {
          setToastMsg(`백업: ${d.backupTableName}`);
        } else {
          setToastMsg('스키마 해소 적용됨');
        }
      } catch (e: unknown) {
        setSchemaResolveError(e instanceof Error ? e.message : String(e));
      } finally {
        setSchemaResolveBusy(false);
      }
    },
    [
      schemaResolvePayload,
      readyPath,
      targetDbSchema,
      operatorLabel,
      runSchemaValidation,
    ]
  );

  const runComponentSetup = useCallback(async () => {
    if (!readyPath) return;
    setLayersError(null);
    setComponentSetupRunning(true);
    try {
      const shpPaths = statusRows.map((r) => r.pathOrResult);
      const sourceSrsByPath: Record<string, string> = {};
      const extraPayload: Record<string, ShpExtraFieldMapping[]> = {};
      for (const r of statusRows) {
        const pathKey = r.pathOrResult.replace(/\\/g, '/');
        const layerRow = layers.find((l) => l.name.toLowerCase() === r.sourceFile.toLowerCase());
        if (layerRow?.epsg != null) sourceSrsByPath[pathKey] = `EPSG:${layerRow.epsg}`;
        const maps = extraFieldsByPath[pathKey];
        if (!r.table && Array.isArray(maps) && maps.length > 0) {
          extraPayload[pathKey] = maps;
        }
      }
      // #region agent log
      fetch('http://127.0.0.1:7353/ingest/77cac651-6745-4e00-bb84-3f2a3e31b934', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '1c82ab' },
        body: JSON.stringify({
          sessionId: '1c82ab',
          runId: 'pre-fix',
          hypothesisId: 'A-E',
          location: 'ShpWizardModal.tsx:runComponentSetup:entry',
          message: 'component setup start',
          data: {
            readyPath,
            statusCount: statusRows.length,
            needBefore: statusRows.filter((r) => !r.table || !r.layer || !r.style || !r.define).length,
            sampleBefore: statusRows.slice(0, 3).map((r) => ({
              file: r.sourceFile,
              table: r.table,
              layer: r.layer,
              style: r.style,
              define: r.define,
            })),
          },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion
      const res = await call('', 'POST', {
        service: 'shpUploadService',
        action: 'processShpBatch',
        params: shpPaths.length > 0
          ? {
              relativePath: readyPath,
              shpPaths,
              sourceSrsByPath,
              extraFieldsByPath: Object.keys(extraPayload).length > 0 ? extraPayload : undefined,
              dbSchema: targetDbSchema,
              group: groupNameRef.current.trim() || undefined,
              createUser: operatorLabel || undefined,
            }
          : {
              relativePath: readyPath,
              sourceSrsByPath,
              extraFieldsByPath: Object.keys(extraPayload).length > 0 ? extraPayload : undefined,
              dbSchema: targetDbSchema,
              group: groupNameRef.current.trim() || undefined,
              createUser: operatorLabel || undefined,
            },
      });
      const d = res?.data ?? res;
      const batchResults: Array<{
        file: string;
        table: { success: boolean; error?: string; skipped?: boolean };
        layer: { success: boolean; error?: string; skipped?: boolean };
        style: { success: boolean; error?: string; skipped?: boolean };
        define: { success: boolean; error?: string; skipped?: boolean };
      }> = d?.results ?? [];

      const pathSet = new Set(statusRows.map((r) => r.pathOrResult.replace(/\\/g, '/')));
      const rows = (await fetchStatusList(readyPath)).filter((r) =>
        pathSet.has(r.pathOrResult.replace(/\\/g, '/'))
      );
      if (rows.length === 0) {
        throw new Error('상태를 확인할 SHP 파일이 없습니다.');
      }
      setStatusRows(rows);

      if (batchResults.length === 0 && statusRows.length > 0) {
        setLayersError(
          '후처리 결과가 비어 있습니다. 파일 경로·상태를 확인한 뒤 「시작」을 다시 눌러 주세요.'
        );
        return;
      }

      const needAfter = rows.filter((r) => !r.table || !r.layer || !r.style || !r.define);

      const failed = batchResults.filter(
        (r) => !r.table.success || !r.layer.success || !r.style.success || !r.define.success
      );
      if (failed.length > 0) {
        const stepFailMsg = (
          label: string,
          step: { success: boolean; error?: string; skipped?: boolean }
        ) => {
          if (step.success) return null;
          if (step.error?.trim()) return `${label}: ${step.error.trim()}`;
          if (step.skipped) return `${label}: 건너뜀`;
          return `${label}: 실패(상세 없음)`;
        };
        const detail = failed
          .slice(0, 5)
          .map((r) => {
            const parts = [
              stepFailMsg('Table', r.table),
              stepFailMsg('Layer', r.layer),
              stepFailMsg('Style', r.style),
              stepFailMsg('Define', r.define),
            ].filter(Boolean) as string[];
            const name = r.file?.replace(/^.*[/\\]/, '') || '(파일)';
            const msg = parts.join(' / ').replace(/\s+/g, ' ').slice(0, 220) || '실패';
            return `${name} — ${msg}`;
          })
          .join('\n');
        const more = failed.length > 5 ? `\n…외 ${failed.length - 5}개` : '';
        setLayersError(
          `${failed.length}개 파일의 Table·Layer·Style·Define 생성에 실패했습니다.\n${detail}${more}`
        );
      } else if (needAfter.length > 0) {
        const names = needAfter
          .slice(0, 5)
          .map((r) => {
            const miss: string[] = [];
            if (!r.table) miss.push('Table');
            if (!r.layer) miss.push('Layer');
            if (!r.style) miss.push('Style');
            if (!r.define) miss.push('Define');
            return `${r.sourceFile}(${miss.join(',')})`;
          })
          .join(', ');
        const more = needAfter.length > 5 ? ` 외 ${needAfter.length - 5}개` : '';
        setLayersError(
          `생성 응답은 성공이었으나 상태가 갱신되지 않은 항목이 있습니다: ${names}${more}\nStyle이 계속 누락이면 GeoServer 스타일 카탈로그(xml)와 data_dir CSS를 확인하세요.`
        );
      } else if (d?.error) {
        setLayersError(String(d.error));
      }
    } catch (e: unknown) {
      // #region agent log
      fetch('http://127.0.0.1:7353/ingest/77cac651-6745-4e00-bb84-3f2a3e31b934', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '1c82ab' },
        body: JSON.stringify({
          sessionId: '1c82ab',
          runId: 'pre-fix',
          hypothesisId: 'C',
          location: 'ShpWizardModal.tsx:runComponentSetup:catch',
          message: 'component setup threw',
          data: { error: e instanceof Error ? e.message : String(e) },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion
      setLayersError(e instanceof Error ? e.message : String(e));
    } finally {
      setComponentSetupRunning(false);
    }
  }, [readyPath, fetchStatusList, statusRows, layers, targetDbSchema, operatorLabel, extraFieldsByPath]);

  const loadServerFolder = useCallback(
    async (relPath: string, folderName: string) => {
      setLayersLoading(true);
      setLayersError(null);
      step1NextClickRef.current = 0;
      try {
        const res = await call('', 'POST', {
          service: 'shpUploadService',
          action: 'getShpStatusList',
          params: { relativePath: relPath, recursive: true },
        });
        const data = res?.data ?? res;
        const shpFiles: LayerRow[] = (data?.rows ?? []).map(
          (r: { sourceFile: string; size?: number; at?: string }) => ({
            name: r.sourceFile,
            size: r.size,
            modified: r.at,
          })
        );

        if (shpFiles.length === 0) {
          setLayersError('선택한 폴더에 SHP 파일이 없습니다.');
          setSource({ type: 'server', relativePath: relPath, folderName });
          applyFolderMeta(folderName);
          setLayers([]);
          setReadyPath(null);
          return;
        }

        setSource({ type: 'server', relativePath: relPath, folderName });
        applyFolderMeta(folderName);
        targetDbSchemaTouchedRef.current = false;
        setTargetDbSchema('layer');
        setLayers(shpFiles.map((f) => ({ name: f.name, size: f.size, modified: f.modified, schemaStatus: 'pending' as const })));
        setReadyPath(relPath);
        void syncTargetSchemaFromDefine(shpFiles.map((f) => f.name));
        void runSchemaValidation(relPath);
      } catch (e: unknown) {
        setLayersError(e instanceof Error ? e.message : String(e));
        setLayers([]);
        setReadyPath(null);
      } finally {
        setLayersLoading(false);
      }
    },
    [applyFolderMeta, runSchemaValidation, syncTargetSchemaFromDefine]
  );

  useEffect(() => {
    if (!open || !serverFolderSelection) return;
    void loadServerFolder(serverFolderSelection.relativePath, serverFolderSelection.folderName);
    onClearServerFolderSelection?.();
  }, [open, serverFolderSelection, loadServerFolder, onClearServerFolderSelection]);

  const setLayerEpsg = useCallback((fileName: string, epsg: number | null, epsgSource: EpsgSource) => {
    setLayers((prev) => prev.map((l) => (l.name === fileName ? { ...l, epsg, epsgSource, crsChecked: true } : l)));
  }, []);

  const markLayerCrsChecked = useCallback((fileName: string) => {
    setLayers((prev) => prev.map((l) => (l.name === fileName ? { ...l, crsChecked: true } : l)));
  }, []);

  const handleManualEpsgChange = useCallback((fileName: string, value: string) => {
    const digits = value.replace(/[^\d]/g, '');
    const num = digits ? parseInt(digits, 10) : null;
    setLayerEpsg(fileName, num != null && Number.isFinite(num) ? num : null, digits ? 'manual' : null);
  }, [setLayerEpsg]);

  // 좌표계 자동 탐지: 파일마다 개별로 .prj(1순위) → 폴더명(2순위) → 경계 겹침 추정(3순위, 일치율 1순위 후보로 자동 입력).
  // 3순위로 채워진 값은 추정치이므로 행의 "확인" 버튼으로 지도에서 검증 후 확정할 수 있다.
  // schemaChecking(2단계 스키마 검증)도 GDAL(conda run ogrinfo/ogr2ogr)을 호출하므로, 동시에 돌리면
  // Windows의 conda run 임시파일 충돌이 나서 둘 다 멈춘다. 스키마 검증이 끝난 뒤에만 시작한다.
  useEffect(() => {
    if (!readyPath || layers.length === 0 || schemaChecking || crsDetectStartedRef.current) return;
    crsDetectStartedRef.current = true;
    let cancelled = false;

    void (async () => {
      for (const layer of layers) {
        const pathOrResult = `${readyPath.replace(/\/$/, '')}/${layer.name}`;
        try {
          const res = await call('', 'POST', {
            service: 'shpUploadService',
            action: 'getShpPrjEpsg',
            params: { pathOrResult },
          });
          if (cancelled) return;
          const d = res?.data ?? res;
          if (d?.success && d.epsg != null) {
            setLayerEpsg(layer.name, Number(d.epsg), 'prj');
            continue;
          }
          if (folderEpsg) {
            setLayerEpsg(layer.name, Number(folderEpsg), 'folder');
            continue;
          }
        } catch {
          if (cancelled) return;
          if (folderEpsg) {
            setLayerEpsg(layer.name, Number(folderEpsg), 'folder');
            continue;
          }
        }

        if (layer.size === 0) {
          markLayerCrsChecked(layer.name);
          setLayersError((prev) => prev ?? `좌표계 자동 탐지 (${layer.name}): 미리보기할 도형이 없습니다.`);
          continue;
        }

        // 3순위: 후보 탐지만 먼저 실행(지도 미리보기는 확인 버튼 클릭 시에만 불러옴), 일치율 1순위로 자동 입력
        // conda run(Windows GDAL 실행 방식)이 임시 파일을 공유해서 동시 호출 시 충돌하므로 순차 실행
        try {
          const candRes = await call('', 'POST', {
            service: 'shpUploadService',
            action: 'detectShpCrsCandidates',
            params: { pathOrResult },
          });
          if (cancelled) return;
          const cd = candRes?.data ?? candRes;
          if (cd?.emptyShp) {
            markLayerCrsChecked(layer.name);
            setLayersError((prev) => prev ?? `좌표계 자동 탐지 (${layer.name}): 미리보기할 도형이 없습니다.`);
            continue;
          }
          const candidates: ShpCrsCandidate[] = cd?.success && Array.isArray(cd.candidates) ? cd.candidates : [];
          const reference5181: ShpCrsCandidate | undefined = cd?.reference5181;
          setCrsCandidatesByFile((prev) => ({ ...prev, [pathOrResult]: { candidates, reference5181 } }));
          if (candidates.length > 0) {
            setLayerEpsg(layer.name, candidates[0].epsg, 'candidate');
          } else {
            markLayerCrsChecked(layer.name);
            setLayersError((prev) => prev ?? `좌표계 자동 탐지 (${layer.name}): 대한민국 경계와 겹치는 후보를 찾지 못했습니다. 직접 입력해주세요.`);
          }
        } catch (e: unknown) {
          if (cancelled) return;
          markLayerCrsChecked(layer.name);
          setLayersError((prev) => prev ?? `좌표계 자동 탐지 중 오류 (${layer.name}): ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [readyPath, layers.length, folderEpsg, schemaChecking, setLayerEpsg, markLayerCrsChecked]);

  // 행의 "확인" 버튼: 캐시된 후보(없으면 재조회) + 미리보기 도형을 불러와 모달로 확인
  const openCrsModalForFile = useCallback(async (pathOrResult: string, currentEpsg: number | null, fileSize?: number | null) => {
    if (crsModalLoadingPath) return;
    const fileName = layerRelFromReadyPath(pathOrResult, readyPath);
    if (fileSize === 0) {
      markLayerCrsChecked(fileName);
      setLayersError(`좌표계 미리보기 (${fileName}): 미리보기할 도형이 없습니다.`);
      return;
    }
    setCrsModalLoadingPath(pathOrResult);
    setCrsModalTarget(pathOrResult);
    setCrsModalCurrentEpsg(currentEpsg);
    setLayersError(null);
    try {
      let result = crsCandidatesByFile[pathOrResult];
      if (!result) {
        const candRes = await call('', 'POST', {
          service: 'shpUploadService',
          action: 'detectShpCrsCandidates',
          params: { pathOrResult },
        });
        const cd = candRes?.data ?? candRes;
        if (cd?.emptyShp) {
          markLayerCrsChecked(fileName);
          setLayersError(`좌표계 미리보기 (${fileName}): 미리보기할 도형이 없습니다.`);
          return;
        }
        if (cd && cd.success === false) {
          setLayersError(`좌표계 미리보기 (${fileName}): 후보 조회 실패 - ${cd.error ?? '알 수 없는 오류'}`);
          return;
        }
        result = {
          candidates: cd?.success && Array.isArray(cd.candidates) ? cd.candidates : [],
          reference5181: cd?.reference5181,
        };
        setCrsCandidatesByFile((prev) => ({ ...prev, [pathOrResult]: result }));
      }
      const geoRes = await call('', 'POST', {
        service: 'shpUploadService',
        action: 'getShpRawGeojson',
        params: { pathOrResult, maxFeatures: 2000 },
      });
      const gd = geoRes?.data ?? geoRes;
      if (gd?.emptyShp) {
        markLayerCrsChecked(fileName);
        setLayersError(`좌표계 미리보기 (${fileName}): 미리보기할 도형이 없습니다.`);
        return;
      }
      const geojson = gd?.success && gd.geojson ? (gd.geojson as Record<string, unknown>) : null;
      if (!geojson) {
        setLayersError(`좌표계 미리보기 (${fileName}): 미리보기 도형 변환 실패 - ${gd?.error ?? '알 수 없는 오류'}`);
        return;
      }
      setCrsCandidates(result.candidates);
      setCrsReference5181(result.reference5181);
      setCrsCandidateGeojson(geojson);
      setCrsModalOpen(true);
    } catch (e: unknown) {
      setLayersError(`좌표계 미리보기 중 오류 (${fileName}): ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCrsModalLoadingPath(null);
    }
  }, [crsCandidatesByFile, crsModalLoadingPath, markLayerCrsChecked, readyPath]);

  const handleCrsConfirm = useCallback((epsg: number) => {
    if (crsModalTarget) setLayerEpsg(layerRelFromReadyPath(crsModalTarget, readyPath), epsg, 'candidate');
    setCrsModalOpen(false);
  }, [crsModalTarget, readyPath, setLayerEpsg]);

  const handleCrsCancel = useCallback(() => {
    setCrsModalOpen(false);
  }, []);

  const applyLocalFolderFiles = useCallback(
    (files: FolderPickFile[]) => {
      const shpFiles = files.filter((f) => f.name.toLowerCase().endsWith('.shp'));
      if (shpFiles.length === 0) {
        setLayersError('선택한 폴더에 SHP 파일이 없습니다.');
        setSource(null);
        setLayers([]);
        setReadyPath(null);
        setStatusRows([]);
        return;
      }

      const folderName = folderNameFromLocalFiles(files);
      const localSource: LocalSource = { type: 'local', files, folderName };
      setSource(localSource);
      applyFolderMeta(folderName);
      targetDbSchemaTouchedRef.current = false;
      setTargetDbSchema('layer');
      setLayers(shpFiles.map((f) => ({
        name: shpRelFromLocalFile(f),
        size: f.size,
        schemaStatus: 'pending' as const,
      })));
      setLayersError(null);
      void syncTargetSchemaFromDefine(shpFiles.map((f) => shpRelFromLocalFile(f)));
      setReadyPath(null);
      setStatusRows([]);
      setConsistencyRows([]);
      setConsistencyDone(false);
      setConsistencyChecking(false);
      consistencyStartedRef.current = false;
      step1NextClickRef.current = 0;
      setStep(1);

      void (async () => {
        try {
          const path = await uploadLocalFolder(localSource);
          setReadyPath(path);
          await runSchemaValidation(path);
        } catch (e: unknown) {
          setLayersError(e instanceof Error ? e.message : String(e));
          setReadyPath(null);
        }
      })();
    },
    [applyFolderMeta, uploadLocalFolder, runSchemaValidation, syncTargetSchemaFromDefine]
  );

  const handleLocalFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList?.length) {
      e.target.value = '';
      return;
    }
    const files = Array.from(fileList) as FolderPickFile[];
    e.target.value = '';
    applyLocalFolderFiles(files);
  };

  const handleNext = async () => {
    if (step === 1) {
      if (!source || layers.length === 0 || !readyPath || uploading || stepBusy || schemaChecking) return;

      const schemaDone =
        layers.length > 0 &&
        layers.every((l) => l.schemaStatus && l.schemaStatus !== 'pending' && l.schemaStatus !== 'checking');
      if (!schemaDone) return;

      const proceedableLayers = layers.filter((l) => l.schemaStatus === 'ok' || l.schemaStatus === 'new');
      const allSchemaOk =
        layers.length > 0 &&
        layers.every((l) => l.schemaStatus === 'ok' || l.schemaStatus === 'new');

      if (!allSchemaOk) {
        if (proceedableLayers.length === 0) return;
        step1NextClickRef.current += 1;
        if (step1NextClickRef.current < 5) return;
        step1NextClickRef.current = 0;
      } else {
        step1NextClickRef.current = 0;
      }

      setLayersError(null);
      setStepBusy(true);
      try {
        const rows = await fetchStatusList(readyPath);
        const filtered = filterStatusRowsForLayers(rows, layers);
        if (filtered.length === 0) {
          throw new Error('상태를 확인할 SHP 파일이 없습니다.');
        }
        if (!allSchemaOk) {
          setLayers((prev) => prev.filter((l) => l.schemaStatus === 'ok' || l.schemaStatus === 'new'));
        }
        setStatusRows(filtered);
        setConsistencyRows([]);
        setConsistencyDone(false);
        setConsistencyChecking(false);
        consistencyStartedRef.current = false;
        setStep(2);
      } catch (e: unknown) {
        setLayersError(e instanceof Error ? e.message : String(e));
      } finally {
        setStepBusy(false);
      }
      return;
    }

    if (step === 2) {
      if (!allComponentsReady) return;
      setLayersError(null);
      setStepBusy(true);
      try {
        const existingRows = statusRows.filter((r) => r.table);
        for (const row of existingRows) {
          const pathKey = row.pathOrResult.replace(/\\/g, '/');
          const mode = extraModeByPath[pathKey] === 'respecify' ? 'respecify' : 'keep';
          const fields = extraFieldsByPath[pathKey] ?? [];
          if (mode === 'respecify' && fields.length === 0) {
            throw new Error(
              `${row.sourceFile}: 추가속성을 «다시 지정»으로 선택했으면 속성을 하나 이상 고르세요.`
            );
          }
          const prep = await call('', 'POST', {
            service: 'shpUploadService',
            action: 'prepareExistingShpExtra',
            params: {
              pathOrResult: row.pathOrResult,
              mode,
              fields: mode === 'respecify' ? fields : undefined,
              dbSchema: targetDbSchema,
            },
          });
          const pd = prep?.data ?? prep;
          if (!pd?.success) {
            throw new Error(
              pd?.error
                ? `${row.sourceFile}: ${pd.error}`
                : `${row.sourceFile}: 추가속성 준비에 실패했습니다.`
            );
          }
        }
        setConsistencyRows([]);
        setConsistencyDone(false);
        consistencyStartedRef.current = false;
        step3NextClickRef.current = 0;
        setStep(3);
      } catch (e: unknown) {
        setLayersError(e instanceof Error ? e.message : String(e));
      } finally {
        setStepBusy(false);
      }
      return;
    }

    if (step === 3) {
      if (!consistencyDone || consistencyChecking || syncModalOpen) return;

      const unresolved = consistencyRows.filter(consistencyNeedsReview);
      const hasErrors = consistencyRows.some((r) => !!r.error);
      const allConsistencyOk = unresolved.length === 0 && !hasErrors;

      if (!allConsistencyOk) {
        step3NextClickRef.current += 1;
        if (step3NextClickRef.current < 5) return;
        step3NextClickRef.current = 0;
      } else {
        step3NextClickRef.current = 0;
      }

      setLayersError(null);
      setReportLoaded(false);
      setReportRows([]);
      setStep(4);
    }
  };

  useEffect(() => {
    if (step === 3 && !consistencyStartedRef.current && statusRows.length > 0 && !consistencyDone && !consistencyChecking) {
      consistencyStartedRef.current = true;
      void runConsistencyCheck();
    }
  }, [step, statusRows.length, consistencyDone, consistencyChecking, runConsistencyCheck]);

  useEffect(() => {
    if (step === 4 && !reportLoaded && !reportLoading) {
      void loadReport();
    }
  }, [step, reportLoaded, reportLoading, loadReport]);

  const handlePrev = () => {
    if (step === 4) {
      setStep(3);
      setReportLoaded(false);
      setReportRows([]);
      setLayersError(null);
      return;
    }
    if (step === 3) {
      const tableNames = [
        ...new Set(
          consistencyRows
            .map((r) => String(r.tableName ?? '').trim())
            .filter(Boolean)
        ),
      ];
      if (tableNames.length > 0) {
        void call('', 'POST', {
          service: 'shpUploadService',
          action: 'clearUnappliedSyncLogs',
          params: { tableNames },
        }).catch(() => {});
        void call('', 'POST', {
          service: 'shpUploadService',
          action: 'dropShpSyncTempTablesForNames',
          params: { tableNames },
        }).catch(() => {});
      }
      setStep(2);
      setConsistencyRows([]);
      setConsistencyDone(false);
      setConsistencyChecking(false);
      consistencyStartedRef.current = false;
      step3NextClickRef.current = 0;
      setLayersError(null);
      return;
    }
    if (step === 2) {
      setStep(1);
      setStatusRows([]);
      setConsistencyRows([]);
      setConsistencyDone(false);
      setConsistencyChecking(false);
      consistencyStartedRef.current = false;
      setLayersError(null);
    }
  };

  const abortWizardHistoryIfNeeded = useCallback(async (): Promise<boolean> => {
    const tableNames = [
      ...new Set(
        [
          ...consistencyRows.map((r) => r.tableName),
          ...statusRows.map((r) => tableNameFromShpPath(r.pathOrResult, r.sourceFile)),
        ]
          .map((n) => String(n ?? '').trim())
          .filter(Boolean)
      ),
    ];
    const lhKey = wizardLhKeyRef.current;
    const hasUnapplied = tableNames.length > 0 || lhKey != null;
    if (
      !window.confirm(
        hasUnapplied
          ? '이번 작업의 미반영 정합성 비교·선택이 삭제됩니다. 닫으시겠습니까?'
          : '위저드를 닫으면 진행 중인 설정이 모두 초기화됩니다. 닫으시겠습니까?'
      )
    ) {
      return false;
    }
    if (!hasUnapplied) return true;
    try {
      if (tableNames.length > 0) {
        const res = await call('', 'POST', {
          service: 'shpUploadService',
          action: 'clearUnappliedSyncLogs',
          params: { tableNames },
        });
        const d = res?.data ?? res;
        if (d?.success === false) {
          alert(typeof d?.error === 'string' ? d.error : '미반영 정합성 로그 정리에 실패했습니다.');
          return false;
        }
        await call('', 'POST', {
          service: 'shpUploadService',
          action: 'dropShpSyncTempTablesForNames',
          params: { tableNames },
        }).catch(() => {});
      }
      if (lhKey != null) {
        const res = await call('', 'POST', {
          service: 'layerHistoryService',
          action: 'abortIncompleteLayerHistory',
          params: { lhKey },
        });
        const d = res?.data ?? res;
        if (d?.success === false) {
          alert(typeof d?.error === 'string' ? d.error : '진행 중 이력 취소에 실패했습니다.');
          return false;
        }
      }
      requestShpHistoryRefresh();
      return true;
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, [consistencyRows, statusRows]);

  const dismissConfirmLockRef = useRef(false);

  const handleClose = async () => {
    if (syncModalOpen) return;
    if (uploading || stepBusy || componentSetupRunning || consistencyChecking || schemaChecking) return;
    if (dismissConfirmLockRef.current) return;
    dismissConfirmLockRef.current = true;
    try {
      const ok = await abortWizardHistoryIfNeeded();
      if (!ok) return;
      resetForm();
      onOpenChange(false);
    } finally {
      // confirm OK 클릭이 바깥 클릭으로 다시 잡히지 않도록 잠시 잠금
      window.setTimeout(() => {
        dismissConfirmLockRef.current = false;
      }, 300);
    }
  };

  const handleConfigureOpenChange = (nextOpen: boolean) => {
    if (nextOpen) return;
    if (syncModalOpen) return;
    if (uploading || stepBusy || componentSetupRunning || consistencyChecking || schemaChecking) return;
    void handleClose();
  };

  const wizardOpen = open && configureVisible;
  const isBusy = uploading || layersLoading || stepBusy || consistencyChecking || componentSetupRunning || schemaChecking;
  const wizardDismissBlocked = isBusy || syncModalOpen;

  const preventOutsideDismiss = (event: Event) => {
    if (isShpSyncDetailModalTarget(event.target)) return;
    event.preventDefault();
  };

  /** pointerDown만 닫기 요청 — interact와 동시 호출 시 confirm이 두 번 뜸 */
  const onPointerDownOutsideDismiss = (event: Event) => {
    if (isShpSyncDetailModalTarget(event.target)) return;
    event.preventDefault();
    if (wizardDismissBlocked) return;
    window.setTimeout(() => {
      void handleClose();
    }, 0);
  };

  const onEscapeDismiss = (event: Event) => {
    if (isShpSyncDetailModalTarget(event.target)) return;
    event.preventDefault();
    if (wizardDismissBlocked) return;
    void handleClose();
  };

  const todayYmd = (() => {
    const now = new Date();
    return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  })();

  const selectedLabel =
    source?.type === 'local'
      ? `로컬 · ${source.folderName} · ${layers.length}개 SHP`
      : source?.type === 'server'
        ? `서버 · ${source.folderName} · ${layers.length}개 SHP`
        : null;

  const schemaValidationDone =
    layers.length > 0 &&
    layers.every((l) => l.schemaStatus && l.schemaStatus !== 'pending' && l.schemaStatus !== 'checking');
  const allSchemaOk =
    schemaValidationDone &&
    layers.every((l) => l.schemaStatus === 'ok' || l.schemaStatus === 'new');
  const crsDetectionDone = layers.length > 0 && layers.every((l) => l.epsg != null);
  // 탐지 "시도"가 끝났는지(성공/실패 무관). 후보를 못 찾아 수동 입력이 필요한 경우에도 true가 되어,
  // 진행 현황 스피너가 실제로는 끝났는데 계속 도는(무한로딩처럼 보이는) 문제를 막는다.
  const crsDetectionAttempted = layers.length > 0 && layers.every((l) => l.crsChecked);
  const step1BasicReady =
    !!source &&
    layers.length > 0 &&
    !!readyPath &&
    !uploading &&
    !stepBusy &&
    !schemaChecking &&
    schemaValidationDone &&
    crsDetectionDone;
  const allComponentsReady =
    statusRows.length > 0 && statusRows.every((r) => r.table && r.layer && r.style && r.define);
  const needComponentSetup = statusRows.filter((r) => !r.table || !r.layer || !r.style || !r.define);
  const unresolvedConsistencyRows = consistencyRows.filter(consistencyNeedsReview);
  const hasConsistencyErrors = consistencyRows.some((r) => !!r.error);
  const canCompleteStep3 =
    consistencyDone &&
    !consistencyChecking &&
    !syncModalOpen &&
    unresolvedConsistencyRows.length === 0 &&
    !hasConsistencyErrors;
  const step3BasicReady = consistencyDone && !consistencyChecking && !syncModalOpen;

  /**
   * 4단계 완료: 3단계에서 만든 이력에 의도 확정·결과 문구 갱신.
   * (배치·상세 초안은 3단계 비교 시 이미 생성됨)
   */
  /**
   * 완료 직전(대기): 배치·상세 이력 키를 확보하고, 모달 초기화와 무관하게 쓸 값을 복사.
   * 실제 반영·이력 기록은 모달을 닫은 뒤 백그라운드에서 이 스냅샷으로 진행한다.
   */
  const prepareFinalizeHistory = useCallback(async () => {
    const lhKey = await ensureWizardLhKey();
    if (!lhKey) {
      throw new Error('이력 생성에 실패했습니다.');
    }
    for (const r of reportRows) {
      const tableName = r.tableName;
      if (!tableName || lookupDhKey(dhKeyByTableRef.current, tableName)) continue;
      const status = statusRows.find((s) => s.pathOrResult === r.pathOrResult);
      await ensureDhKeyForTable({
        tableName,
        shpPath: status?.pathOrResult ?? r.pathOrResult,
        group: groupNameRef.current.trim() || r.group || undefined,
        korName: r.korName || undefined,
      });
    }
    // 백그라운드 반영이 끝날 때까지 같은 테이블의 새 비교·미반영 정리를 서버에서 차단
    await call('', 'POST', {
      service: 'shpUploadService',
      action: 'beginShpFinalize',
      params: { tableNames: reportRows.map((r) => r.tableName).filter(Boolean) },
    }).catch(() => {});
    return {
      lhKey,
      reportRows,
      statusRows,
      layers,
      operatorLabel,
      wizardGroupName: groupNameRef.current.trim(),
      dhKeyByTable: { ...dhKeyByTableRef.current },
      initialCompareCounts: { ...initialCompareCountsRef.current },
    };
  }, [reportRows, statusRows, layers, operatorLabel, ensureWizardLhKey, ensureDhKeyForTable]);

  const finalizeHistory = useCallback(async (
    snap: Awaited<ReturnType<typeof prepareFinalizeHistory>>
  ) => {
    const { lhKey, reportRows, statusRows, layers, operatorLabel } = snap;
    if (reportRows.length === 0) return;

    for (const r of reportRows) {
      const tableName = r.tableName;
      if (!tableName) continue;

      const status = statusRows.find((s) => s.pathOrResult === r.pathOrResult)
        ?? statusRows.find(
          (s) => tableNameFromShpPath(s.pathOrResult, s.sourceFile).toLowerCase() === tableName.toLowerCase()
        );

      const dhKey = lookupDhKey(snap.dhKeyByTable, tableName);
      const wizardGroup = snap.wizardGroupName || r.group || undefined;
      if (!dhKey) continue;
      const layerRow = layers.find((l) => l.name.toLowerCase() === (status?.sourceFile ?? '').toLowerCase());
      const sourceSrsOverride = layerRow?.epsg != null ? `EPSG:${layerRow.epsg}` : undefined;

      let syncAppend = r.syncAppend;
      let syncUpdated = r.syncUpdated;
      let syncKept = r.syncKept;
      let syncRemoved = r.syncRemoved;
      let commitError: string | undefined;

      if (r.layerType === '신규' && status?.table) {
        // 신규 일괄 import → 행 단위 append 로그를 남겨 «이력 조회» 가능하게 함
        try {
          const logRes = await call('', 'POST', {
            service: 'shpUploadService',
            action: 'recordNewLayerImportLogs',
            params: {
              tableName,
              dhKey,
              sourceSrs: sourceSrsOverride,
              logUser: operatorLabel || undefined,
              group: wizardGroup,
              tableKorName: r.korName || undefined,
            },
          });
          const ld = logRes?.data ?? logRes;
          if (ld?.success && typeof ld.appendedCount === 'number' && ld.appendedCount > 0) {
            syncAppend = ld.appendedCount;
          } else if (typeof r.rowCount === 'number' && r.rowCount > 0) {
            syncAppend = r.rowCount;
          }
          // key 미설정 등으로 로그 실패해도 건수(이전0·추가N)는 저장. 이력 조회는 비어 있을 수 있음.
        } catch {
          if (typeof r.rowCount === 'number' && r.rowCount > 0) syncAppend = r.rowCount;
        }
      } else if (r.layerType !== '신규' && status?.table) {
        try {
          const commitRes = await call('', 'POST', {
            service: 'shpUploadService',
            action: 'commitSyncIntents',
            params: {
              tableName,
              dhKey,
              shpPath: status.pathOrResult,
              sourceSrsOverride,
              logUser: operatorLabel || undefined,
              group: wizardGroup,
              tableKorName: r.korName || undefined,
            },
          });
          const cd = commitRes?.data ?? commitRes;
          if (cd?.success === false) {
            commitError = typeof cd?.error === 'string' ? cd.error : '정합성 반영 실패';
          } else {
            // 이력 문구·건수는 모달과 동일하게 이번 dhKey sync_log 집계를 사용 (과거 kept 합산·rowCount 오차 방지)
            try {
              const syncRes = await call('', 'POST', {
                service: 'shpUploadService',
                action: 'getSyncLogs',
                params: {
                  tableName,
                  dhKey,
                  strictDhKey: true,
                  includeCounts: true,
                  page: 1,
                  limit: 1,
                  light: true,
                  includeTotal: false,
                },
              });
              const syncData = syncRes?.data ?? syncRes;
              const c = syncData?.success ? syncData.counts : undefined;
              if (c && ((c.append ?? 0) + (c.updated ?? 0) + (c.kept ?? 0) + (c.remove ?? 0) > 0)) {
                syncAppend = c.append ?? 0;
                syncUpdated = c.updated ?? 0;
                syncKept = c.kept ?? 0;
                syncRemoved = c.remove ?? 0;
              } else {
                syncAppend = typeof cd?.appendedCount === 'number' ? cd.appendedCount : syncAppend;
                syncUpdated = typeof cd?.updatedCount === 'number' ? cd.updatedCount : syncUpdated;
                syncKept = typeof cd?.keptCount === 'number' ? cd.keptCount : syncKept;
                syncRemoved = typeof cd?.removedCount === 'number' ? cd.removedCount : syncRemoved;
              }
            } catch {
              syncAppend = typeof cd?.appendedCount === 'number' ? cd.appendedCount : syncAppend;
              syncUpdated = typeof cd?.updatedCount === 'number' ? cd.updatedCount : syncUpdated;
              syncKept = typeof cd?.keptCount === 'number' ? cd.keptCount : syncKept;
              syncRemoved = typeof cd?.removedCount === 'number' ? cd.removedCount : syncRemoved;
            }
          }
        } catch (e: unknown) {
          commitError = e instanceof Error ? e.message : String(e);
        }
      }

      const initial =
        snap.initialCompareCounts[tableName]
        ?? snap.initialCompareCounts[tableName.toLowerCase()];
      const hasDiff = initial
        ? initial.appendCount + initial.conflictCount + initial.removeCount > 0
        : (syncAppend + syncUpdated + syncRemoved > 0);
      const type = r.layerType === '신규'
        ? '신규'
        : hasDiff || syncKept > 0
          ? '정합성 검증'
          : '기존';
      const oldRowCount = r.layerType === '신규' ? 0 : (r.oldRowCount ?? 0);
      // 기존 테이블은 완료 시점에 반영되므로, 보고서의 현재 행 수는 반영 전 값이다.
      const newRowCount = r.layerType === '신규'
        ? (r.rowCount ?? 0)
        : commitError
          ? (r.rowCount ?? oldRowCount)
          : Math.max(0, oldRowCount + syncAppend - syncRemoved);
      const countPatch = r.layerType === '신규'
        ? {
            appendCount: syncAppend > 0 ? syncAppend : newRowCount,
            conflictCount: 0,
            removeCount: 0,
          }
        : initial
          ? {
              appendCount: initial.appendCount,
              conflictCount: initial.conflictCount,
              removeCount: initial.removeCount,
            }
          : syncAppend + syncUpdated + syncRemoved + syncKept > 0
            ? {
                appendCount: syncAppend,
                conflictCount: syncUpdated + syncKept,
                removeCount: syncRemoved,
              }
            : {};
      const result = commitError ? '실패' : (r.result === '실패' ? '실패' : '성공');
      const contents = commitError
        ? commitError
        : result === '성공'
          ? (
              r.layerType === '신규'
                ? (r.syncSummary || '신규 레이어 import')
                : syncAppend + syncUpdated + syncKept + syncRemoved > 0
                  ? buildSyncSummary(syncAppend, syncUpdated, syncKept, syncRemoved)
                  : (r.syncSummary || '변경 없음')
            )
          : (r.remark || '실패');
      try {
        await call('', 'POST', {
          service: 'layerHistoryService',
          action: 'updateDetailCounts',
          params: {
            dhKey,
            oldData: oldRowCount,
            newData: newRowCount,
            ...countPatch,
          },
        });
        await call('', 'POST', {
          service: 'layerHistoryService',
          action: 'updateDetailResult',
          params: {
            dhKey,
            type,
            group: wizardGroup,
            korName: r.korName || undefined,
            result,
            contents,
          },
        });
      } catch {
        /* ignore */
      }
    }

    try {
      const successCount = reportRows.filter((row) => row.result === '성공').length;
      const failCount = reportRows.length - successCount;
      await call('', 'POST', {
        service: 'layerHistoryService',
        action: 'updateLayerHistory',
        params: { lhKey, successCount, failCount },
      });
    } catch {
      /* ignore */
    }
  }, []);

  const handleComplete = async () => {
    if (step !== 4 || !reportLoaded || reportLoading || completing) return;
    setCompleting(true);
    // 레이어 수·성공 건수가 기록되기 전에는 이력 목록을 그리지 않는다.
    beginShpHistoryListHold();
    let snap: Awaited<ReturnType<typeof prepareFinalizeHistory>> | null = null;
    try {
      snap = await prepareFinalizeHistory();
    } catch (e: unknown) {
      endShpHistoryListHold();
      alert(e instanceof Error ? e.message : String(e));
      return;
    } finally {
      setCompleting(false);
    }
    if (!snap) {
      endShpHistoryListHold();
      return;
    }
    const ready = snap;
    // 이력 반영은 모달을 닫은 뒤 진행. 목록은 건수 반영이 끝난 뒤에 한 번만 읽는다.
    void finalizeHistory(ready)
      .catch((e: unknown) => {
        alert(`SHP 이력 기록 중 오류가 발생했습니다.\n${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => {
        void call('', 'POST', {
          service: 'shpUploadService',
          action: 'endShpFinalize',
          params: { tableNames: ready.reportRows.map((r) => r.tableName).filter(Boolean) },
        }).catch(() => {});
        endShpHistoryListHold();
      });
    resetForm();
    onOpenChange(false);
    onSuccess?.();
  };

  const folderUploadOverall =
    uploading && uploadProgress.total > 0
      ? folderUploadOverallPercent(uploadProgress.current, uploadProgress.total, uploadState.progress)
      : 0;
  const folderUploadFileLabel =
    uploadProgress.total > 0
      ? `${Math.min(uploadProgress.current + 1, uploadProgress.total)}/${uploadProgress.total}`
      : '';

  const reportSuccessCount = reportRows.filter((r) => r.result === '성공').length;
  const reportFailCount = reportRows.length - reportSuccessCount;
  const reportSyncTotals = reportRows.reduce(
    (acc, r) => ({
      append: acc.append + r.syncAppend,
      updated: acc.updated + r.syncUpdated,
      kept: acc.kept + r.syncKept,
      removed: acc.removed + r.syncRemoved,
    }),
    { append: 0, updated: 0, kept: 0, removed: 0 }
  );

  const handleDownloadReport = useCallback(() => {
    if (reportRows.length === 0) return;
    const now = new Date();
    const savedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    const aoa: (string | number)[][] = [
      ['SHP 폴더 업로드 결과'],
      ['작업명', workName || '-'],
      ['그룹명', groupName || '-'],
      ['좌표계', epsgSummaryText(layers)],
      ['경로', readyPath ?? '-'],
      ['저장 일시', savedAt],
      ['레이어 개수', reportRows.length, '성공', reportSuccessCount, '실패', reportFailCount],
      ['추가', reportSyncTotals.append, 'SHP 반영', reportSyncTotals.updated, 'DB 유지', reportSyncTotals.kept, '삭제', reportSyncTotals.removed],
      [],
      ['레이어', '구분', '좌표계', 'Table', 'Layer', 'Style', 'Define', 'DB행', '정합성 처리', '결과', '비고'],
      ...reportRows.map((r) => {
        const layerRow = layers.find((l) => l.name.replace(/\.shp$/i, '') === r.sourceFile.replace(/\.shp$/i, ''));
        return [
          r.sourceFile.replace(/\.shp$/i, ''),
          r.layerType,
          layerRow?.epsg != null ? `EPSG:${layerRow.epsg}` : '-',
          r.table ? '완료' : '누락',
          r.layer ? '완료' : '누락',
          r.style ? '완료' : '누락',
          r.define ? '완료' : '누락',
          r.rowCount ?? '',
          r.syncSummary,
          r.result,
          r.remark || '',
        ];
      }),
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 22 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
      { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 24 }, { wch: 24 }, { wch: 8 }, { wch: 24 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '요약');

    const usedSheetNames = new Set<string>(['요약']);
    const opOrder: Record<string, number> = { '추가': 0, 'SHP 반영': 1, 'DB 유지': 2, '삭제': 3 };
    for (const r of reportRows) {
      const logs = syncLogsByTableRef.current[r.tableName] ?? [];
      if (logs.length === 0) continue;
      const diffRows = logs.flatMap((log) => buildSyncDiffRowsForReport(log));
      if (diffRows.length === 0) continue;
      diffRows.sort(
        (a, b) => (opOrder[a.op] ?? 9) - (opOrder[b.op] ?? 9) || compareKeyValuesNatural(a.keyValue, b.keyValue)
      );
      const layerAoa: (string | number)[][] = [
        ['구분', 'Key필드', 'Key값', '변경 필드', '변경 전', '변경 후'],
        ...diffRows.map((d) => [d.op, d.keyField, d.keyValue, d.field, d.oldVal, d.newVal]),
      ];
      const layerWs = XLSX.utils.aoa_to_sheet(layerAoa);
      layerWs['!cols'] = [{ wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 30 }, { wch: 30 }];
      const sheetName = sanitizeSheetName(r.sourceFile.replace(/\.shp$/i, ''), usedSheetNames);
      XLSX.utils.book_append_sheet(wb, layerWs, sheetName);
    }

    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const hm = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const safeWork = (workName || 'shp_upload_result').replace(/[\\/:*?"<>|]/g, '_').trim() || 'shp_upload_result';
    const fileName = `${ymd}_${hm}_${safeWork}.xlsx`;
    const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    triggerBlobDownload(
      new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      fileName
    );
  }, [reportRows, workName, groupName, layers, readyPath, reportSuccessCount, reportFailCount, reportSyncTotals]);

  return (
    <>
      <Dialog open={wizardOpen} onOpenChange={handleConfigureOpenChange} modal={!syncModalOpen}>
        <DialogContent
          className="flex h-[740px] max-h-[90vh] w-[1200px] min-w-[1200px] max-w-[95vw] flex-col gap-y-2 overflow-hidden p-4"
          showCloseButton={!wizardDismissBlocked}
          onInteractOutside={preventOutsideDismiss}
          onPointerDownOutside={onPointerDownOutsideDismiss}
          onFocusOutside={preventOutsideDismiss}
          onEscapeKeyDown={onEscapeDismiss}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {isBusy ? (
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" aria-hidden />
              ) : null}
              SHP 폴더 업로드 — {STEP_LABELS[step] ?? step} ({step}/{TOTAL_STEPS})
            </DialogTitle>
          </DialogHeader>
          {/* Changed-style is default; toggle removed */}

          <div className="min-h-0 flex-1 overflow-y-auto py-2 flex flex-col">
            {step === 1 && (
              <div className="space-y-3">
                <div className="space-y-2 rounded-md border border-gray-200 bg-muted/30 p-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-black dark:text-zinc-100">
                    <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    폴더 선택
                    {!uploading && readyPath && source?.type === 'local' && (
                      <span className="ml-2 text-xs font-normal text-green-600 dark:text-green-400">업로드 완료</span>
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={folderInputRef}
                      id={folderInputId}
                      type="file"
                      tabIndex={-1}
                      className="sr-only"
                      {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                      onChange={handleLocalFolderInputChange}
                    />
                    <label
                      htmlFor={isBusy ? undefined : folderInputId}
                      className={cn('inline-flex', isBusy && 'pointer-events-none opacity-50')}
                    >
                      <Button type="button" variant="outline" size="sm" disabled={isBusy} asChild>
                        <span>폴더 선택</span>
                      </Button>
                    </label>
                    {showServerPickButton && onPickFromServer ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onPickFromServer}
                        disabled={isBusy}
                      >
                        서버에서 선택
                      </Button>
                    ) : null}
                    {selectedLabel && !uploading && (
                      <span className="text-sm text-muted-foreground">{selectedLabel}</span>
                    )}
                  </div>
                  <div className="min-h-[30px] flex flex-col justify-center">
                    {uploading ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          <span className="min-w-0 truncate" title={uploadFileName}>
                            {uploadFileName || '업로드 준비 중…'}
                          </span>
                          <span className="shrink-0 tabular-nums">
                            파일 {folderUploadFileLabel} · 전체 {folderUploadOverall}%
                            {uploadState.totalChunks > 0
                              ? ` · 청크 ${uploadState.currentChunk}/${uploadState.totalChunks}`
                              : ''}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-primary transition-all duration-150"
                            style={{ width: `${folderUploadOverall}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="truncate text-xs text-muted-foreground">
                        폴더명 규칙: <span className="font-mono">YYYYMMDD_EPSG_그룹명_메모</span> (예: {todayYmd}_5186_행정경계_공용레이어 업데이트) — 날짜/좌표계/그룹은 자동 인식에 쓰입니다.
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-3 rounded-md border border-gray-200 bg-muted/30 p-3">
                  <p className="flex items-center text-sm font-medium text-black dark:text-zinc-100">
                    <Check className="mr-2 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    <span className="mr-4">작업명 · 현황</span>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground hover:text-foreground"
                      onClick={() => setShowAdvancedOptions((v) => !v)}
                      aria-expanded={showAdvancedOptions}
                    >
                      {showAdvancedOptions ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      상세 옵션
                    </button>
                  </p>
                  <div className="flex flex-wrap items-end gap-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground">작업명</span>
                      <Input
                        value={workName}
                        onChange={(e) => setWorkName(e.target.value)}
                        className="h-8 w-48 text-sm"
                        placeholder="작업 메모"
                        disabled={!source || isBusy}
                      />
                    </div>
                    {showAdvancedOptions ? (
                      <>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">그룹명</span>
                          <Input
                            value={groupName}
                            onChange={(e) => setGroupName(e.target.value)}
                            className="h-8 w-48 text-sm"
                            placeholder="그룹명"
                            disabled={!source || isBusy}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">저장 스키마</span>
                          <div className="flex h-8 items-center gap-3 px-1">
                            <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                              <input
                                type="radio"
                                name="shp-target-schema"
                                className="accent-primary"
                                checked={targetDbSchema === 'layer'}
                                onChange={() => {
                                  targetDbSchemaTouchedRef.current = true;
                                  setTargetDbSchema('layer');
                                }}
                                disabled={isBusy}
                              />
                              layer
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                              <input
                                type="radio"
                                name="shp-target-schema"
                                className="accent-primary"
                                checked={targetDbSchema === 'public_layer'}
                                onChange={() => {
                                  targetDbSchemaTouchedRef.current = true;
                                  setTargetDbSchema('public_layer');
                                }}
                                disabled={isBusy}
                              />
                              public_layer
                            </label>
                          </div>
                        </div>
                      </>
                    ) : null}
                    <div className="flex flex-col px-4">
                      <span className="text-xs text-muted-foreground">좌표계 탐지 진행 현황</span>
                      <div className="flex h-8 items-center gap-1.5 px-2">
                        {layers.length === 0 ? (
                          <span className="text-sm text-muted-foreground">—</span>
                        ) : (
                          <>
                            {!crsDetectionAttempted ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
                            ) : crsDetectionDone ? (
                              <Check className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-orange-600 dark:text-orange-300" />
                            )}
                            <span
                              className={cn(
                                'text-sm font-medium',
                                crsDetectionDone
                                  ? 'text-green-600 dark:text-green-400'
                                  : crsDetectionAttempted
                                    ? 'text-orange-600 dark:text-orange-300'
                                    : 'text-foreground'
                              )}
                            >
                              {layers.filter((l) => l.epsg != null).length}/{layers.length}개 완료
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex min-h-[360px] flex-1 flex-col gap-2 rounded-md border border-gray-200 bg-muted/30 p-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-black dark:text-zinc-100">
                    <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    레이어 목록
                    {layers.length > 0 ? (
                      <span className="text-xs font-normal text-muted-foreground">({layers.length}개)</span>
                    ) : null}
                  </p>
                  <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border/60 bg-background/40">
                    {layersLoading ? (
                      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        목록 불러오는 중…
                      </div>
                    ) : !source ? (
                      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
                        폴더를 선택하면 SHP 레이어 목록이 표시됩니다.
                      </div>
                    ) : layers.length === 0 ? (
                      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
                        SHP 파일이 없습니다.
                      </div>
                    ) : (
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 z-10 bg-muted">
                          <tr className="text-left text-muted-foreground">
                            <th className="w-10 px-2 py-1.5">#</th>
                            <th className="px-2 py-1.5">레이어 (SHP)</th>
                            <th className="w-56 px-2 py-1.5 text-center">좌표계(EPSG)</th>
                            <th className="w-20 px-2 py-1.5 text-center">정합성 검증</th>
                            <th className="min-w-[9rem] px-2 py-1.5">비고</th>
                            <th className="w-24 px-2 py-1.5 text-right">크기</th>
                            {source.type === 'server' ? (
                              <th className="w-44 px-2 py-1.5">수정일</th>
                            ) : null}
                          </tr>
                        </thead>
                        <tbody>
                          {layers.map((row, i) => (
                            <tr key={row.name} className="border-t">
                              <td className="px-2 py-1 tabular-nums text-muted-foreground">{i + 1}</td>
                              <td className="max-w-[16rem] truncate px-2 py-1" title={row.name}>
                                {row.name.replace(/\.shp$/i, '')}
                              </td>
                              <td className="px-2 py-1 text-center">
                                <div className="flex w-full items-center gap-1">
                                  <select
                                    value={row.epsg != null ? `EPSG:${row.epsg}` : ''}
                                    onChange={(e) => handleManualEpsgChange(row.name, e.target.value)}
                                    className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-1.5 font-mono text-[12px]"
                                    disabled={isBusy}
                                  >
                                    <option value="" disabled hidden>좌표계 탐색중…</option>
                                    {COORDINATE_SYSTEM_OPTIONS.map((o) => (
                                      <option key={o.code} value={o.code}>
                                        {o.shortLabel}
                                      </option>
                                    ))}
                                  </select>
                                  {readyPath ? (
                                    <button
                                      type="button"
                                      disabled={isBusy || crsModalLoadingPath != null || row.size === 0}
                                      title={row.size === 0 ? '미리보기할 도형이 없습니다' : undefined}
                                      onClick={() => void openCrsModalForFile(`${readyPath.replace(/\/$/, '')}/${row.name}`, row.epsg ?? null, row.size)}
                                      className="shrink-0 text-[11px] text-blue-600 hover:underline disabled:pointer-events-none disabled:opacity-40 dark:text-blue-400"
                                    >
                                      {crsModalLoadingPath === `${readyPath.replace(/\/$/, '')}/${row.name}` ? '미리보기 중…' : row.size === 0 ? '빈 파일' : '미리보기'}
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                              <td className="px-2 py-1">
                                <SchemaIconCell status={row.schemaStatus} />
                              </td>
                              <td
                                className={cn(
                                  'max-w-[18rem] px-2 py-1',
                                  schemaRemark(row.schemaStatus, row.schemaDetail)
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-muted-foreground'
                                )}
                                title={schemaRemark(row.schemaStatus, row.schemaDetail)}
                              >
                                {schemaRemark(row.schemaStatus, row.schemaDetail) ? (
                                  <button
                                    type="button"
                                    onClick={() => openSchemaResolve(row)}
                                    className="w-full text-left truncate hover:underline hover:cursor-pointer"
                                  >
                                    {schemaRemark(row.schemaStatus, row.schemaDetail)}
                                  </button>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1 text-right">
                                {row.size != null ? formatSize(row.size) : '—'}
                              </td>
                              {source.type === 'server' ? (
                                <td className="whitespace-nowrap px-2 py-1 text-muted-foreground">
                                  {row.modified ? new Date(row.modified).toLocaleString('ko-KR') : '—'}
                                </td>
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-3">
                <div className="space-y-2 rounded-md border border-gray-200 bg-muted/30 p-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-black dark:text-zinc-100">
                    <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    DB · GeoServer · 레이어 정의 상태
                  </p>
                  <p className="text-xs leading-snug text-muted-foreground">
                    각 SHP에 대해 Table(layer 스키마), GeoServer Layer, Style, 레이어 정의 존재 여부입니다.
                    누락된 항목이 있으면 「시작」으로 생성합니다. 모두 존재하면 「다음」으로 정합성 검증으로 이동합니다.
                  </p>
                  <div className="text-xs text-muted-foreground">
                    전체 <strong>{statusRows.length}</strong>개
                    {needComponentSetup.length > 0 ? (
                      <>
                        {' '}
                        · 생성·구성 필요{' '}
                        <strong className="text-orange-600 dark:text-orange-400">{needComponentSetup.length}</strong>개
                      </>
                    ) : (
                      <span className="ml-1 text-green-600 dark:text-green-400">· 구성요소 모두 존재</span>
                    )}
                  </div>
                </div>

                {statusRows.some((r) => !r.table) ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-foreground">
                      추가속성으로 넣을 속성 (신규 테이블)
                    </p>
                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                      선택한 속성은 일반 속성 컬럼이 아니라 추가속성(extra)으로만 저장됩니다.
                      「시작」을 누르기 전에 여기서 고르세요.
                    </p>
                    <div className="max-h-[220px] space-y-2 overflow-y-auto pr-0.5">
                      {statusRows
                        .filter((r) => !r.table)
                        .map((row) => {
                          const pathKey = row.pathOrResult.replace(/\\/g, '/');
                          return (
                            <ShpExtraFieldsPicker
                              key={pathKey}
                              pathOrResult={row.pathOrResult}
                              sourceFile={row.sourceFile}
                              value={extraFieldsByPath[pathKey] ?? []}
                              onChange={(next) => {
                                setExtraFieldsByPath((prev) => {
                                  const copy = { ...prev };
                                  if (next.length === 0) delete copy[pathKey];
                                  else copy[pathKey] = next;
                                  return copy;
                                });
                              }}
                            />
                          );
                        })}
                    </div>
                  </div>
                ) : null}

                {statusRows.some((r) => r.table) ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-foreground">
                      추가속성 (기존 테이블 재업로드)
                    </p>
                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                      «유지»는 이전에 지정한 추가속성을 그대로 쓰고, «다시 지정»은 SHP에서 속성을
                      다시 고릅니다. 값은 정합성 반영 때 SHP 기준으로 맞춰집니다.
                    </p>
                    <div className="max-h-[260px] space-y-3 overflow-y-auto pr-0.5">
                      {statusRows
                        .filter((r) => r.table)
                        .map((row) => {
                          const pathKey = row.pathOrResult.replace(/\\/g, '/');
                          const mode = extraModeByPath[pathKey] === 'respecify' ? 'respecify' : 'keep';
                          return (
                            <div
                              key={pathKey}
                              className="space-y-2 rounded-md border border-border/60 bg-background/80 p-2"
                            >
                              <p className="truncate text-xs font-medium" title={row.sourceFile}>
                                {row.sourceFile}
                              </p>
                              <div className="flex flex-wrap gap-3 text-xs">
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    name={`extra-mode-${pathKey}`}
                                    checked={mode === 'keep'}
                                    onChange={() => {
                                      setExtraModeByPath((prev) => ({ ...prev, [pathKey]: 'keep' }));
                                    }}
                                  />
                                  유지
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    name={`extra-mode-${pathKey}`}
                                    checked={mode === 'respecify'}
                                    onChange={() => {
                                      setExtraModeByPath((prev) => ({
                                        ...prev,
                                        [pathKey]: 'respecify',
                                      }));
                                    }}
                                  />
                                  다시 지정
                                </label>
                              </div>
                              {mode === 'respecify' ? (
                                <ShpExtraFieldsPicker
                                  pathOrResult={row.pathOrResult}
                                  sourceFile={row.sourceFile}
                                  value={extraFieldsByPath[pathKey] ?? []}
                                  onChange={(next) => {
                                    setExtraFieldsByPath((prev) => {
                                      const copy = { ...prev };
                                      if (next.length === 0) delete copy[pathKey];
                                      else copy[pathKey] = next;
                                      return copy;
                                    });
                                  }}
                                />
                              ) : null}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ) : null}

                <div className="min-h-[240px] max-h-[320px] flex-1 overflow-auto rounded-md border border-border/60">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 bg-muted">
                      <tr className="text-center text-muted-foreground">
                        <th className="px-2 py-1.5 text-left">파일</th>
                        <th className="w-16 px-2 py-1.5 text-center">Table</th>
                        <th className="w-16 px-2 py-1.5 text-center">Layer</th>
                        <th className="w-16 px-2 py-1.5 text-center">Style</th>
                        <th className="w-16 px-2 py-1.5 text-center">Define</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statusRows.map((row) => (
                        <tr key={row.pathOrResult} className="border-t hover:bg-muted/40">
                          <td className="max-w-[14rem] truncate px-2 py-1" title={row.sourceFile}>
                            {row.sourceFile}
                          </td>
                          <td className="px-2 py-1">
                            <StatusCell ok={row.table} />
                          </td>
                          <td className="px-2 py-1">
                            <StatusCell ok={row.layer} />
                          </td>
                          <td className="px-2 py-1">
                            <StatusCell ok={row.style} />
                          </td>
                          <td className="px-2 py-1">
                            <StatusCell ok={row.define} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3 flex h-full flex-col">
                <div className="space-y-2 rounded-md border border-gray-200 bg-muted/30 p-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-black dark:text-zinc-100">
                    <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    SHP · DB 데이터 정합성
                  </p>
                  <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={accumulateMode}
                      disabled={consistencyChecking}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setAccumulateMode(v);
                        accumulateModeRef.current = v;
                      }}
                    />
                    <span>
                      누적 모드 — 파일에 없는 DB 행(지난 연도 등)을 삭제 후보로 올리지 않습니다. 검증을 다시 실행해야 반영됩니다.
                    </span>
                  </label>
                  <p className="text-xs leading-snug text-muted-foreground">
                    {consistencyChecking
                      ? '기존 layer 테이블과 SHP 데이터를 비교하는 중입니다…'
                      : '기존 layer 테이블과 SHP 데이터를 Key 기준으로 비교한 결과입니다. 비고에서 검토·반영할 수 있습니다.'}
                  </p>
                  <div className="text-xs text-muted-foreground">
                    {consistencyChecking ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        정합성 검증 중… ({statusRows.length}개 파일)
                      </span>
                    ) : (
                      <>
                        전체 <strong>{consistencyRows.length}</strong>개
                        {unresolvedConsistencyRows.length > 0 ? (
                          <>
                            {' '}
                            · 반영·검토 필요{' '}
                            <strong className="text-orange-600 dark:text-orange-400">{unresolvedConsistencyRows.length}</strong>개
                            <span className="ml-1 text-orange-600 dark:text-orange-400">· 미해결 시 완료 불가</span>
                          </>
                        ) : hasConsistencyErrors ? (
                          <span className="ml-1 text-red-600 dark:text-red-400">· 오류 해결 후 완료 가능</span>
                        ) : (
                          <span className="ml-1 text-green-600 dark:text-green-400">· 처리 완료 · 다음 단계 가능</span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="min-h-[280px] flex-1 overflow-auto rounded-md border border-border/60">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 bg-muted">
                      <tr className="text-muted-foreground">
                        <th className="px-2 py-1.5 text-left">파일</th>
                        <th className="w-16 px-2 py-1.5 text-center">구분</th>
                        <th className="w-12 px-2 py-1.5 text-right">추가</th>
                        <th className="w-12 px-2 py-1.5 text-right">변경</th>
                        <th className="w-12 px-2 py-1.5 text-right">삭제</th>
                        <th className="w-12 px-2 py-1.5 text-right">동일</th>
                        <th className="min-w-[8rem] px-2 py-1.5 text-left">비고</th>
                      </tr>
                    </thead>
                    <tbody>
                      {consistencyChecking && consistencyRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-2 py-8 text-center text-muted-foreground">
                            <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                            정합성 검증 중…
                          </td>
                        </tr>
                      ) : (
                        consistencyRows.map((row, idx) => (
                        <tr key={row.pathOrResult} className="border-t hover:bg-muted/40">
                          <td className="max-w-[14rem] truncate px-2 py-1" title={row.sourceFile}>
                            {row.sourceFile}
                          </td>
                          <td className="px-2 py-1 text-center text-muted-foreground">
                            {row.isNew ? '신규' : '기존'}
                          </td>
                          <td className="px-2 py-1 tabular-nums text-right text-emerald-700 dark:text-emerald-400">
                            {row.isNew ? '—' : row.appendCount}
                          </td>
                          <td className="px-2 py-1 tabular-nums text-right text-orange-600">
                            {row.isNew ? '—' : row.conflictCount}
                          </td>
                          <td className="px-2 py-1 tabular-nums text-right text-red-500">
                            {row.isNew ? '—' : row.removeCount}
                          </td>
                          <td className="px-2 py-1 tabular-nums text-right text-muted-foreground">
                            {row.isNew ? '—' : row.unchangedCount}
                          </td>
                          <td className="max-w-[14rem] px-2 py-1">
                            <div className="min-h-[1.5rem] flex items-center">
                              {row.error && isKeyFieldFixableError(row.error) ? (
                                <button
                                  type="button"
                                  onClick={() => setKeyFieldModalTable(row.tableName)}
                                  title={row.error}
                                  className="w-full text-left truncate text-red-600 dark:text-red-400 hover:underline hover:cursor-pointer"
                                >
                                  {row.error} · 키 필드 설정
                                </button>
                              ) : row.error ? (
                                <button
                                  type="button"
                                  onClick={() => copyRemark(row.error ?? '', `cons-${idx}`)}
                                  title={row.error}
                                  className="w-full text-left truncate text-red-600 dark:text-red-400 hover:underline hover:cursor-pointer"
                                >
                                  {row.error}
                                </button>
                              ) : consistencyNeedsReview(row) ? (
                                <button
                                  type="button"
                                  className={cn(
                                    'truncate inline-flex h-6 items-center group cursor-pointer max-w-full items-center gap-1 truncate text-xs font-normal text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-slate-100'
                                  )}
                                  onClick={() => openSyncReview(row)}
                                >
                                  <>
                                    <AlertTriangle className="h-[14px] w-[14px] shrink-0 text-orange-600 dark:text-orange-300" />
                                    <span className="ml-0.5 whitespace-nowrap text-orange-600 dark:text-orange-300 group-hover:underline">
                                      미결 {row.pendingRemaining}건 · 검토
                                    </span>
                                  </>
                                </button>
                              ) : row.isNew ? (
                                <span className="text-muted-foreground">—</span>
                              ) : row.appendCount + row.conflictCount + row.removeCount > 0 ? (
                                <span className="text-green-600 dark:text-green-400">검토 완료</span>
                              ) : (
                                <span className="text-green-600 dark:text-green-400">변경 없음</span>
                              )}
                            </div>
                          </td>
                        </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3">
                <div className="flex items-end justify-between gap-3 rounded-md border border-gray-200 bg-muted/30 p-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="flex items-center gap-2 text-sm font-medium text-black dark:text-zinc-100">
                      <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                      업로드 · 정합성 검증 결과
                    </p>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground pl-2">
                      <p className="flex items-center gap-2">
                        <span className="text-foreground/70">작업명</span>
                        <span className="min-w-0 truncate">{workName || '—'}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <span className="text-foreground/70">그룹명</span>
                        <span className="min-w-0 truncate">{groupName || '—'}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <span className="text-foreground/70">좌표계</span>
                        <span className="min-w-0">{epsgSummaryText(layers)}</span>
                      </p>
                      <p className="w-full">
                        <span className="text-foreground/70">경로</span> <span className="break-all">{readyPath ?? '—'}</span>
                      </p>
                    </div>
                    {reportLoading ? (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        결과를 집계하는 중…
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <span>
                          레이어 <strong>{reportRows.length}</strong>개
                        </span>
                        <span className="text-green-600 dark:text-green-400">
                          성공 <strong>{reportSuccessCount}</strong>
                        </span>
                        {reportFailCount > 0 ? (
                          <span className="text-red-600 dark:text-red-400">
                            실패 <strong>{reportFailCount}</strong>
                          </span>
                        ) : null}
                        <span>
                          정합성 — 추가 <strong className="text-emerald-700 dark:text-emerald-400">{reportSyncTotals.append}</strong>
                          {' '} · SHP 반영{' '}
                          <strong className="text-orange-600">{reportSyncTotals.updated}</strong>
                          {' '} · DB 유지 <strong className="text-blue-600">{reportSyncTotals.kept}</strong>
                          {' '} · 삭제 <strong className="text-red-500">{reportSyncTotals.removed}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 shrink-0 text-xs hover:cursor-pointer"
                    onClick={handleDownloadReport}
                    disabled={reportLoading || reportRows.length === 0}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" />
                    결과 다운로드
                  </Button>
                </div>

                <div className="min-h-[450px] overflow-auto rounded-md border border-border/60">
                  {reportLoading ? (
                    <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      결과서 생성 중…
                    </div>
                  ) : reportRows.length === 0 ? (
                    <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
                      표시할 결과가 없습니다.
                    </div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 z-10 bg-muted">
                        <tr className="text-center text-muted-foreground">
                          <th className="px-2 py-1.5 text-left">레이어</th>
                          <th className="w-12 px-2 py-1.5 text-center">구분</th>
                          <th className="w-12 px-2 py-1.5 text-center">Table</th>
                          <th className="w-12 px-2 py-1.5 text-center">Layer</th>
                          <th className="w-12 px-2 py-1.5 text-center">Style</th>
                          <th className="w-12 px-2 py-1.5 text-center">Define</th>
                          <th className="w-14 px-2 py-1.5 text-right">DB행</th>
                          <th className="min-w-[10rem] px-2 py-1.5 text-left">정합성 처리</th>
                          <th className="w-14 px-2 py-1.5 text-center">결과</th>
                          <th className="min-w-[8rem] px-2 py-1.5 text-left">비고</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportRows.map((row, ridx) => (
                          <tr key={row.pathOrResult} className="border-t hover:bg-muted/40">
                            <td className="max-w-[12rem] truncate px-2 py-1" title={row.sourceFile}>
                              {row.sourceFile.replace(/\.shp$/i, '')}
                            </td>
                            <td className="px-2 py-1 text-center text-muted-foreground">{row.layerType}</td>
                            <td className="px-2 py-1">
                              <StatusCell ok={row.table} />
                            </td>
                            <td className="px-2 py-1">
                              <StatusCell ok={row.layer} />
                            </td>
                            <td className="px-2 py-1">
                              <StatusCell ok={row.style} />
                            </td>
                            <td className="px-2 py-1">
                              <StatusCell ok={row.define} />
                            </td>
                            <td className="px-2 py-1 tabular-nums text-right text-muted-foreground">
                              {row.rowCount ?? '—'}
                            </td>
                            <td className="max-w-[14rem] truncate px-2 py-1" title={row.syncSummary}>
                              {row.syncSummary}
                            </td>
                            <td className="px-2 py-1 text-center">
                              {row.result === '성공' ? (
                                <span className="font-normal text-green-600 dark:text-green-400">성공</span>
                              ) : (
                                <span className="font-normal text-red-600 dark:text-red-400">실패</span>
                              )}
                            </td>
                            <td className="max-w-[10rem] truncate px-2 py-1 text-muted-foreground" title={row.remark}>
                              {row.remark ? (
                                <button
                                  type="button"
                                  onClick={() => copyRemark(row.remark, `report-${ridx}`)}
                                  className="w-full text-left truncate hover:underline hover:cursor-pointer"
                                >
                                  {row.remark}
                                </button>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

          </div>

          {toastMsg ? (
            <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center">
              <div
                className="pointer-events-auto inline-block text-white px-4 py-2 text-sm"
                style={{ backgroundColor: '#5191e4', borderRadius: '3px', boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)' }}
              >
                {toastMsg}
              </div>
            </div>
          ) : null}

          <DialogFooter className="shrink-0 gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <div className="min-w-0 flex-1 text-left">
              {layersError ? (
                <p className="whitespace-pre-wrap text-sm text-red-600 dark:text-red-400" title={layersError}>
                  {layersError}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className={WIZARD_FOOTER_BTN_CLASS}
              onClick={handleClose}
              disabled={wizardDismissBlocked}
            >
              취소
            </Button>
            {step > 1 && (
              <Button
                type="button"
                variant="outline"
                className={WIZARD_FOOTER_BTN_CLASS}
                onClick={handlePrev}
                disabled={uploading || stepBusy || componentSetupRunning || consistencyChecking || schemaChecking}
              >
                <ChevronLeft className="h-4 w-4" />
                이전
              </Button>
            )}
            {step === 1 && (
              <Button
                type="button"
                className={cn(WIZARD_FOOTER_BTN_CLASS, step1BasicReady && !allSchemaOk && 'opacity-50')}
                onClick={() => void handleNext()}
                disabled={!step1BasicReady || stepBusy}
              >
                {stepBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    확인 중…
                  </>
                ) : (
                  <>
                    다음
                    <ChevronRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            )}
            {step === 2 &&
              (allComponentsReady ? (
                <Button
                  type="button"
                  className={WIZARD_FOOTER_BTN_CLASS}
                  onClick={() => void handleNext()}
                  disabled={isBusy}
                >
                  다음
                  <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  type="button"
                  className={WIZARD_FOOTER_BTN_CLASS}
                  onClick={() => void runComponentSetup()}
                  disabled={isBusy || !readyPath || statusRows.length === 0}
                >
                  {componentSetupRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      생성 중…
                    </>
                  ) : (
                    '시작'
                  )}
                </Button>
              ))}
            {step === 3 && (
              <Button
                type="button"
                className={cn(WIZARD_FOOTER_BTN_CLASS, step3BasicReady && !canCompleteStep3 && 'opacity-50')}
                onClick={() => void handleNext()}
                disabled={!step3BasicReady}
              >
                다음
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
            {step === 4 && (
              <Button
                type="button"
                className={WIZARD_FOOTER_BTN_CLASS}
                onClick={() => void handleComplete()}
                disabled={!reportLoaded || reportLoading || completing}
              >
                {completing ? <Loader2 className="h-4 w-4 animate-spin" /> : '완료'}
              </Button>
            )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {syncModalOpen && syncModalTarget && (
        <SyncDetailModal
          dhKey={lookupDhKey(dhKeyByTableRef.current, syncModalTarget.tableName)}
          tableName={syncModalTarget.tableName}
          shpPath={syncModalTarget.shpPath}
          sourceSrsOverride={syncModalTarget.sourceSrsOverride}
          pendingOnly
          deferDbWrite
          onClose={() => {
            const closedTable = syncModalTarget?.tableName;
            setSyncModalOpen(false);
            setSyncModalTarget(null);
            // 전체 재비교(runConsistencyCheck) 금지 — 미결 건수만 경량 갱신
            if (closedTable) void refreshConsistencyRowFromLogs(closedTable);
          }}
        />
      )}

      <ShpSchemaResolveModal
        open={schemaResolveOpen}
        onOpenChange={(open) => {
          if (schemaResolveBusy) return;
          setSchemaResolveOpen(open);
          if (!open) {
            setSchemaResolvePayload(null);
            setSchemaResolveError(null);
          }
        }}
        payload={schemaResolvePayload}
        busy={schemaResolveBusy}
        error={schemaResolveError}
        onApply={applySchemaResolve}
      />

      <ShpCrsCandidateModal
        open={crsModalOpen}
        fileName={crsModalTarget ? layerRelFromReadyPath(crsModalTarget, readyPath) : null}
        candidates={crsCandidates}
        reference5181={crsReference5181}
        currentEpsg={crsModalCurrentEpsg}
        geojson={crsCandidateGeojson}
        onConfirm={handleCrsConfirm}
        onCancel={handleCrsCancel}
      />

      <Dialog
        open={!!keyFieldModalTable}
        onOpenChange={(open) => {
          if (open) return;
          const tableName = keyFieldModalTable;
          setKeyFieldModalTable(null);
          if (tableName) void recheckRowByTableName(tableName);
        }}
      >
        <DialogContent className="min-w-[42rem] max-w-3xl h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>키 필드 설정 — {keyFieldModalTable}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-hidden">
            {keyFieldModalTable && (
              <LayerAttrManager embedded fixedTableKey={keyFieldModalTable} keyFieldOnly />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
