/**
 * 하천·계곡 구역 내 불법 점용시설 관리카드.
 * 영문 컬럼명(`column`)은 DBF·레이어정의서(수정사항) 기준.
 * 최초확인·완료일자는 화면에서 날짜 한 칸으로 다루고,
 * SHP/DB 수신 시 FIRST_Y/M/D · END_Y/M/D · END_YN 로 나눈다(구 FIRST_DT/END_DT 도 읽기 호환).
 *
 * 조치현황 열은 하천구분(세천/구거/소하천·지방)에 따라 표시 항목·라벨이 다름.
 * DB는 공통 테이블에 모든 접미사 컬럼을 두고, 화면만 구분별로 보여 준다.
 */

/** serviceList `ser_eng` */
export const RIVER_ILLEGAL_OCCUPATION_OPENED_KEY = "riverIllegalOccupation";

/** 불법점용 레이어 (SHP → layer.illegal_usage_as) */
export const RIVER_ILLEGAL_OCCUPATION_TABLE = "illegal_usage_as";
export const RIVER_ILLEGAL_OCCUPATION_SCHEMA = "layer";

/** 첨부: file_data/illegal_usage_as/{MGMT_NO}/ */
export const RIVER_ILLEGAL_OCCUPATION_FILE_LAYER = RIVER_ILLEGAL_OCCUPATION_TABLE;
/** service-files 권한용 ser_eng */
export const RIVER_ILLEGAL_OCCUPATION_FILE_SER_ENG = RIVER_ILLEGAL_OCCUPATION_OPENED_KEY;

/** 관리번호 자동채번 — HCBJ_000001 형태 (접두사와 숫자 사이 _) */
export const RIVER_ILLEGAL_MGMT_NO_PREFIX = "HCBJ";
export const RIVER_ILLEGAL_MGMT_NO_DIGITS = 6;
export const RIVER_ILLEGAL_MGMT_NO_DEFAULT = "HCBJ_000001";

/**
 * 카드 사진 칸 ↔ 첨부 파일 stem 접미사
 * 폴더: file_data/illegal_usage_as/HCBJ_000002/
 * 파일: HCBJ_000002_현황사진1.jpg
 */
export const RIVER_ILLEGAL_PHOTO_SLOTS = {
  locationMapUrl: { label: "위치도", fileSuffix: "위치도" },
  photo1Url: { label: "현황사진1", fileSuffix: "현황사진1" },
  photo2Url: { label: "현황사진2", fileSuffix: "현황사진2" },
  completePhotoUrl: { label: "완료사진", fileSuffix: "완료사진" },
} as const;

export type RiverIllegalPhotoField = keyof typeof RIVER_ILLEGAL_PHOTO_SLOTS;

export const RIVER_ILLEGAL_OCCUPATION_PANEL_DEFAULT_WIDTH = 400;
export const RIVER_ILLEGAL_OCCUPATION_PANEL_MIN_WIDTH = 300;
export const RIVER_ILLEGAL_OCCUPATION_PANEL_MAX_WIDTH = 560;
export const RIVER_ILLEGAL_OCCUPATION_DETAIL_DEFAULT_WIDTH = 720;
export const RIVER_ILLEGAL_OCCUPATION_DETAIL_MIN_WIDTH = 600;
export const RIVER_ILLEGAL_OCCUPATION_DETAIL_MAX_WIDTH = 980;

/** 여러 줄 항목의 줄 구분자 (DB팀 합의) */
export const RIVER_ILLEGAL_LINE_SEPARATOR = "@";

/**
 * 카드 기본 항목 — key: 화면용, column: DBF·레이어정의서 영문 컬럼명.
 * 일자 화면 키(firstCheckYmd·completeYmd)는 SHP/DB 저장 시 FIRST_Y/M/D·END_Y/M/D 로 나눈다.
 * column 의 FIRST_DT/END_DT 는 구 DBF 합친 일자 읽기용 이름.
 */
export const RIVER_ILLEGAL_OCCUPATION_COLUMNS = {
  mgmtNo: { label: "관리번호", column: "MGMT_NO" },
  serialNo: { label: "연번", column: "SEQ_NO" },
  riverType: { label: "하천구분", column: "RIVER_TP" },
  /** 화면용 합친 날짜 — 저장은 FIRST_Y / FIRST_M / FIRST_D */
  firstCheckYmd: { label: "최초확인일자", column: "FIRST_DT" },
  /** 화면용 합친 날짜 — 저장은 END_Y / END_M / END_D */
  completeYmd: { label: "완료(예정)일자", column: "END_DT" },
  /** 완료 여부 — END_YN (Y/N). 상세 표 완료일자 옆 체크 */
  completeYn: { label: "완료", column: "END_YN" },
  location: { label: "위치", column: "LOCATION" },
  pnu: { label: "PNU", column: "PNU" },
  /** 주소 검색·점 찍기 좌표(EPSG:4326) — 지도·위치도용 (레이어 정의 외 앱 확장) */
  lon: { label: "경도", column: "lon" },
  lat: { label: "위도", column: "lat" },
  recurrence: { label: "재발여부", column: "RECUR_YN" },
  actor: { label: "행위자", column: "ACTOR" },
  violation: { label: "위법내용", column: "VIOL_DESC" },
  relatedLaw: { label: "관련법", column: "REL_LAW" },
  actionContent: { label: "조치내용", column: "ACT_DESC" },
  actionPlan: { label: "조치계획", column: "ACT_PLAN" },
  manager: { label: "관리책임자", column: "MANAGER" },
  locationMapUrl: { label: RIVER_ILLEGAL_PHOTO_SLOTS.locationMapUrl.label, column: "MAP_IMG" },
  photo1Url: { label: RIVER_ILLEGAL_PHOTO_SLOTS.photo1Url.label, column: "PHOTO1" },
  photo2Url: { label: RIVER_ILLEGAL_PHOTO_SLOTS.photo2Url.label, column: "PHOTO2" },
  completePhotoUrl: { label: RIVER_ILLEGAL_PHOTO_SLOTS.completePhotoUrl.label, column: "PHOTO_END" },
} as const;

export type RiverIllegalOccupationFieldKey = keyof typeof RIVER_ILLEGAL_OCCUPATION_COLUMNS;

/** 최초확인일자 → DB 년/월/일 컬럼 */
export const RIVER_ILLEGAL_FIRST_DATE_DB = {
  y: "FIRST_Y",
  m: "FIRST_M",
  d: "FIRST_D",
} as const;

/** 완료(예정)일자 → DB 년/월/일 컬럼 */
export const RIVER_ILLEGAL_END_DATE_DB = {
  y: "END_Y",
  m: "END_M",
  d: "END_D",
} as const;

/** «@»로 줄을 나누는 여러 줄 항목 */
export const RIVER_ILLEGAL_MULTILINE_FIELDS: RiverIllegalOccupationFieldKey[] = [
  "actor",
  "violation",
  "relatedLaw",
  "actionContent",
  "actionPlan",
  "manager",
];

/**
 * 시스템에서 고르는 하천구분 (짧은 값).
 * SHP 원문(예: 구거(농림축산식품부), 세천(대진제1세천))은 조회 시 그대로 표시.
 */
export const RIVER_ILLEGAL_RIVER_TYPE_OPTIONS = ["구거", "세천", "소하천"] as const;

/** @deprecated 선택 옵션은 RIVER_ILLEGAL_RIVER_TYPE_OPTIONS 사용 */
export const RIVER_ILLEGAL_RIVER_TYPES = RIVER_ILLEGAL_RIVER_TYPE_OPTIONS;

export const RIVER_ILLEGAL_RECURRENCE_OPTIONS = ["유", "무"] as const;

/** 중점관리지역·자진철거 접수 — 화면 여/부 (DB는 Y/N) */
export const RIVER_ILLEGAL_YN_OPTIONS = ["여", "부"] as const;

export const RIVER_ILLEGAL_FOCUS_YN = { label: "중점관리지역", column: "FOCUS_YN" } as const;
export const RIVER_ILLEGAL_SELF_RCV = { label: "자진철거 접수", column: "SELF_RCV" } as const;

/**
 * 정비실적 — 상세 «속성정보»에서 수정. 관리카드 서식·인쇄에는 넣지 않음.
 * ACT_TOT(조치현황 합계)와 별개.
 */
export const RIVER_ILLEGAL_MAINTENANCE_FIELDS = [
  { key: "cmpSelf", column: "CMP_SELF", label: "자진철거", group: "done" },
  { key: "cmpExec", column: "CMP_EXEC", label: "행정대집행", group: "done" },
  { key: "cmpEtc", column: "CMP_ETC", label: "기타(양성화 등)", group: "done" },
  { key: "ingOrd1", column: "ING_ORD1", label: "원상복구명령 1차", group: "ing" },
  { key: "ingOrd2", column: "ING_ORD2", label: "원상복구명령 2차", group: "ing" },
  { key: "ingPen", column: "ING_PEN", label: "행정처분(변상금 등)", group: "ing" },
  { key: "ingAcc", column: "ING_ACC", label: "고발", group: "ing" },
  { key: "ingExec", column: "ING_EXEC", label: "행정대집행 예정", group: "ing" },
  { key: "ingWarn", column: "ING_WARN", label: "구두계고", group: "ing" },
  { key: "ingEtc", column: "ING_ETC", label: "기타", group: "ing" },
  { key: "defer", column: "DEFER", label: "유예", group: "defer" },
] as const;

export type RiverIllegalMaintenanceKey = (typeof RIVER_ILLEGAL_MAINTENANCE_FIELDS)[number]["key"];

export const RIVER_ILLEGAL_MAINTENANCE_GROUP_LABEL = {
  done: "정비완료",
  ing: "정비 중",
  defer: "유예",
} as const;

/**
 * 조치현황 시설 종류 — DB 접미어는 레이어정의서·DBF 와 동일
 * (DET_ 적발 / ACT_ 조치 / UNA_ 미조치 + BED·SHD·…·TRE·PRK·ENT)
 * label 은 소하천·지방 기본 문구. 구거·세천 라벨은 mode별 오버라이드.
 */
export const RIVER_ILLEGAL_STATUS_KINDS = [
  { key: "bench", label: "평상 등", column: "BED" },
  { key: "shade", label: "그늘막", column: "SHD" },
  { key: "bungalow", label: "방갈로", column: "BNG" },
  { key: "building", label: "(가설)건축물", column: "BLD" },
  { key: "farming", label: "불법경작", column: "FRM" },
  { key: "deck", label: "데크 등", column: "DCK" },
  { key: "landChange", label: "형질변경", column: "ALT" },
  { key: "storage", label: "물건적치", column: "STK" },
  { key: "vinylHouse", label: "비닐하우스", column: "VNL" },
  { key: "tree", label: "나무식재", column: "TRE" },
  { key: "parking", label: "주차장", column: "PRK" },
  { key: "entrance", label: "진출입로", column: "ENT" },
  { key: "etc", label: "기타", column: "ETC" },
] as const;

export type RiverIllegalStatusKindKey = (typeof RIVER_ILLEGAL_STATUS_KINDS)[number]["key"];

export const RIVER_ILLEGAL_STATUS_ROWS = [
  { key: "detected", label: "적발", prefix: "DET_" },
  { key: "acted", label: "조치", prefix: "ACT_" },
  { key: "notActed", label: "미조치", prefix: "UNA_" },
] as const;

export type RiverIllegalStatusRowKey = (typeof RIVER_ILLEGAL_STATUS_ROWS)[number]["key"];

/** 구거 전용 DB 접미사 — 테이블에 없으면 ADD COLUMN */
export const RIVER_ILLEGAL_GUGEO_STATUS_SUFFIXES = ["TRE", "PRK", "ENT"] as const;

export type RiverIllegalStatusMode = "sohacheon" | "secheon" | "gugeo";

/** 소하천·지방하천: 합계+10 / 세천: 합계+8 / 구거: 합계+8 */
export const RIVER_ILLEGAL_STATUS_KIND_KEYS_BY_MODE: Record<
  RiverIllegalStatusMode,
  readonly RiverIllegalStatusKindKey[]
> = {
  sohacheon: [
    "bench",
    "shade",
    "bungalow",
    "building",
    "farming",
    "deck",
    "landChange",
    "storage",
    "vinylHouse",
    "etc",
  ],
  secheon: ["bench", "shade", "bungalow", "building", "farming", "deck", "landChange", "etc"],
  gugeo: [
    "building",
    "farming",
    "vinylHouse",
    "tree",
    "parking",
    "entrance",
    "landChange",
    "etc",
  ],
};

/** SHP·선택값 → 조치현황 표시 모드 */
export function resolveRiverIllegalStatusMode(
  riverType: string | null | undefined
): RiverIllegalStatusMode {
  const s = String(riverType ?? "").trim();
  if (!s) return "sohacheon";
  if (s.startsWith("구거") || s.includes("구거")) return "gugeo";
  if (s.startsWith("세천") || s.includes("세천")) return "secheon";
  return "sohacheon";
}

/** 선택 콤보에 넣을 값(구거/세천/소하천). SHP 긴 문구도 앞부분으로 맞춤 */
export function riverIllegalRiverTypeSelectValue(
  riverType: string | null | undefined
): (typeof RIVER_ILLEGAL_RIVER_TYPE_OPTIONS)[number] | "" {
  const mode = resolveRiverIllegalStatusMode(riverType);
  const raw = String(riverType ?? "").trim();
  if (!raw) return "";
  if (mode === "gugeo") return "구거";
  if (mode === "secheon") return "세천";
  if (raw === "소하천" || raw.startsWith("소하천") || raw.includes("지방하천") || raw.includes("국가하천")) {
    return "소하천";
  }
  if ((RIVER_ILLEGAL_RIVER_TYPE_OPTIONS as readonly string[]).includes(raw)) {
    return raw as (typeof RIVER_ILLEGAL_RIVER_TYPE_OPTIONS)[number];
  }
  return "소하천";
}

export function riverIllegalStatusKindsForMode(mode: RiverIllegalStatusMode) {
  const keys = new Set(RIVER_ILLEGAL_STATUS_KIND_KEYS_BY_MODE[mode]);
  return RIVER_ILLEGAL_STATUS_KINDS.filter((k) => keys.has(k.key));
}

/** 열 제목: 레이어정의 한글명(override) → config 기본 */
export function riverIllegalStatusKindLabel(
  kindKey: RiverIllegalStatusKindKey,
  _mode: RiverIllegalStatusMode,
  override?: string
): string {
  if (override?.trim()) return override.trim();
  const meta = RIVER_ILLEGAL_STATUS_KINDS.find((k) => k.key === kindKey);
  return meta?.label ?? kindKey;
}
