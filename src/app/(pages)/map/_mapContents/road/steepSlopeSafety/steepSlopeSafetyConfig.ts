/** 급경사지 안전점검 — 패널 크기·opened 키·점검 문항 */

export const STEEP_SLOPE_SAFETY_OPENED_KEY = "steepSlopeSafety";

export const STEEP_SLOPE_SAFETY_PANEL_DEFAULT_WIDTH = 380;
export const STEEP_SLOPE_SAFETY_PANEL_MIN_WIDTH = 300;
export const STEEP_SLOPE_SAFETY_PANEL_MAX_WIDTH = 560;

export const STEEP_SLOPE_SAFETY_DETAIL_DEFAULT_WIDTH = 520;
export const STEEP_SLOPE_SAFETY_DETAIL_MIN_WIDTH = 420;
export const STEEP_SLOPE_SAFETY_DETAIL_MAX_WIDTH = 720;

/** 점검결과 첨부(세부 사진) — 한글 원본 최대 6장 */
export const STEEP_SLOPE_ATTACHMENT_MAX = 6;

/** 있음 / 없음 / 해당없음 */
export type SteepSlopeCheckValue = "yes" | "no" | "na" | "";

export type SteepSlopeCheckItemDef = {
  key: string;
  /** 서식 문항 번호. 인공비탈면은 6번이 없고 7번으로 이어진다. */
  no: number;
  label: string;
};

export type SteepSlopeCheckGroupDef = {
  key: string;
  title: string;
  items: readonly SteepSlopeCheckItemDef[];
};

export type SteepSlopeCheckBandDef = {
  key: string;
  title: string;
  groupKeys: readonly string[];
  /** false면 구간 제목만 보이고 소제목(○)은 생략 — 비탈면 시설물 */
  showGroupTitle: boolean;
};

const SIGN_GROUP: SteepSlopeCheckGroupDef = {
  key: "sign",
  title: "붕괴위험지역 표지판",
  items: [
    { key: "d1", no: 1, label: "붕괴위험지역 안내 표지판 설치 여부" },
    { key: "d2", no: 2, label: "표지판 내 글씨 등 훼손 여부" },
  ],
};

const ALERT_GROUP: SteepSlopeCheckGroupDef = {
  key: "alert",
  title: "조기경보시스템",
  items: [
    { key: "e1", no: 1, label: "계측기기 파손 및 유실 여부" },
    {
      key: "e2",
      no: 2,
      label: "계측기기 정상 작동 여부 - 계측, 모니터링 시스템, CCTV, 전광판 등",
    },
  ],
};

const ETC_BAND: SteepSlopeCheckBandDef = {
  key: "etc",
  title: "기 타",
  groupKeys: ["sign", "alert"],
  showGroupTitle: true,
};

/** AA 인공비탈면. 문항 키는 파일의 a1~e2 */
const AA_GROUPS: readonly SteepSlopeCheckGroupDef[] = [
  {
    key: "surround",
    title: "인공비탈면의 상･하부 및 주변",
    items: [
      { key: "a1", no: 1, label: "인위적 훼손 및 개발(태양광 설치, 임도 설치, 밭 경작 등) 여부" },
      { key: "a2", no: 2, label: "토석류, 인장균열, 붕괴, 침하, 낙석 등의 지반변형으로 인공비탈면의 위험성 증가" },
      { key: "a3", no: 3, label: "하부 시설(주택, 도로 등)의 변형 및 파손" },
    ],
  },
  {
    key: "slope",
    title: "인공비탈면",
    items: [
      { key: "b1", no: 1, label: "지하수 용출 여부" },
      { key: "b2", no: 2, label: "인장균열 발생 여부" },
      { key: "b3", no: 3, label: "지반 침하 및 융기(배부름) 발생 여부" },
      { key: "b4", no: 4, label: "붕괴 발생 여부" },
      { key: "b5", no: 5, label: "표층유실 및 세굴 발생 여부" },
      { key: "b6", no: 7, label: "낙석, 뜬돌 및 전도가능 수목 존재" },
    ],
  },
  {
    key: "facility",
    title: "비탈면 시설물(옹벽, 낙석방지책 등)",
    items: [
      { key: "c1", no: 1, label: "시설물 변형 여부 - 시설물 미관리(낙석 방치 등)에 따른 기능 저하" },
      { key: "c2", no: 2, label: "시설물 파손 여부" },
      { key: "c3", no: 3, label: "배수시설(배수공 등)의 배수기능 저하 여부" },
    ],
  },
  SIGN_GROUP,
  ALERT_GROUP,
];

const AA_BANDS: readonly SteepSlopeCheckBandDef[] = [
  { key: "manmade", title: "인공 비탈면", groupKeys: ["surround", "slope"], showGroupTitle: true },
  { key: "facility", title: "비탈면 시설물 (옹벽, 낙석방지책 등)", groupKeys: ["facility"], showGroupTitle: false },
  ETC_BAND,
];

/** BB 옹벽 및 축대 */
const BB_GROUPS: readonly SteepSlopeCheckGroupDef[] = [
  {
    key: "front",
    title: "전면부 (옹벽 및 축대 자체면)",
    items: [
      { key: "a1", no: 1, label: "균열이 발생하지 않아야 함" },
      { key: "a2", no: 2, label: "이음부 이격 및 단차가 없어야 함" },
      { key: "a3", no: 3, label: "전면부 배부름(돌출) 없어야 함" },
      { key: "a4", no: 4, label: "주변부 용수 유출이 없어야 함" },
      { key: "a5", no: 5, label: "전도 및 활동 발생 없어야 함" },
      { key: "a6", no: 6, label: "배수구 막힘이 없어야 함" },
    ],
  },
  {
    key: "back",
    title: "배면부 (옹벽 및 축대 상부)",
    items: [
      { key: "b1", no: 1, label: "인위적 훼손 및 개발(주택, 도로 등) 여부" },
      { key: "b2", no: 2, label: "토석류, 인장균열, 붕괴, 침하, 낙석 등의 지반변형으로 옹벽 및 축대의 위험성 증가" },
      { key: "b3", no: 3, label: "배수로의 기능 저하가 없어야 함" },
    ],
  },
  {
    key: "base",
    title: "기초부 (옹벽 및 축대 하부)",
    items: [
      { key: "c1", no: 1, label: "지반의 융기 및 침하가 없어야 함" },
      { key: "c2", no: 2, label: "기초부 파손 및 들뜸이 없어야 함" },
      { key: "c3", no: 3, label: "주변부 용수 유출이 없어야 함" },
      { key: "c4", no: 4, label: "세굴의 발생이 없어야 함" },
    ],
  },
  SIGN_GROUP,
  ALERT_GROUP,
];

const BB_BANDS: readonly SteepSlopeCheckBandDef[] = [
  { key: "front", title: "전면부 (옹벽 및 축대 자체면)", groupKeys: ["front"], showGroupTitle: false },
  { key: "back", title: "배면부 (옹벽 및 축대 상부)", groupKeys: ["back"], showGroupTitle: false },
  { key: "base", title: "기초부 (옹벽 및 축대 하부)", groupKeys: ["base"], showGroupTitle: false },
  ETC_BAND,
];

/** CC 자연비탈면. 표지판은 c, 조기경보는 d */
const CC_SIGN: SteepSlopeCheckGroupDef = {
  ...SIGN_GROUP,
  items: [
    { key: "c1", no: 1, label: "붕괴위험지역 안내 표지판 설치 여부" },
    { key: "c2", no: 2, label: "표지판 내 글씨 등 훼손 여부" },
  ],
};

const CC_ALERT: SteepSlopeCheckGroupDef = {
  ...ALERT_GROUP,
  items: [
    { key: "d1", no: 1, label: "계측기기 파손 및 유실 여부" },
    { key: "d2", no: 2, label: "계측기기 정상 작동 여부 - 계측, 모니터링 시스템, CCTV, 전광판 등" },
  ],
};

const CC_GROUPS: readonly SteepSlopeCheckGroupDef[] = [
  {
    key: "natural",
    title: "자연 비탈면",
    items: [
      { key: "a1", no: 1, label: "지하수 용출 여부" },
      { key: "a2", no: 2, label: "인장균열 발생 여부" },
      { key: "a3", no: 3, label: "지반 침하 및 융기(배부름) 발생 여부" },
      { key: "a4", no: 4, label: "표층유실 및 세굴 발생 여부" },
      { key: "a5", no: 5, label: "뜬돌, 전도가능 수목, 암반 사면 내 식생으로 절리부를 확장시키는 수목 존재 여부" },
      { key: "a6", no: 6, label: "낙석, 붕괴, 토석류 발생 여부" },
      { key: "a7", no: 7, label: "인위적 훼손 및 개발(태양광 설치, 임도 설치, 밭 경작 등) 여부" },
    ],
  },
  {
    key: "facility",
    title: "비탈면 시설물(낙석방지책 등)",
    items: [
      { key: "b1", no: 1, label: "시설물 변형 여부 - 시설물 미관리(낙석 방치 등)에 따른 기능 저하" },
      { key: "b2", no: 2, label: "시설물 파손 여부" },
      { key: "b3", no: 3, label: "배수시설(배수공 등)의 배수기능 저하 여부" },
    ],
  },
  CC_SIGN,
  CC_ALERT,
];

const CC_BANDS: readonly SteepSlopeCheckBandDef[] = [
  { key: "natural", title: "자연 비탈면", groupKeys: ["natural"], showGroupTitle: false },
  { key: "facility", title: "비탈면 시설물 (낙석방지책 등)", groupKeys: ["facility"], showGroupTitle: false },
  ETC_BAND,
];

const CHECK_LAYOUTS: Record<string, { bands: readonly SteepSlopeCheckBandDef[]; groups: readonly SteepSlopeCheckGroupDef[] }> = {
  AA: { bands: AA_BANDS, groups: AA_GROUPS },
  BB: { bands: BB_BANDS, groups: BB_GROUPS },
  CC: { bands: CC_BANDS, groups: CC_GROUPS },
};

/** TYPE AA/BB/CC. 모르는 값은 인공비탈면 */
export function steepSlopeCheckLayout(type: string | null | undefined) {
  const key = String(type ?? "").trim().toUpperCase();
  return CHECK_LAYOUTS[key] ?? CHECK_LAYOUTS.AA!;
}

/** 한글 서식 세부점검사항 — 인공비탈면(AA) */
export const STEEP_SLOPE_CHECK_GROUPS = AA_GROUPS;

/** 한글 서식 왼쪽 구간 제목 — 인공비탈면(AA) */
export const STEEP_SLOPE_CHECK_BANDS = AA_BANDS;

export const STEEP_SLOPE_CHECK_VALUE_LABEL: Record<
  Exclude<SteepSlopeCheckValue, "">,
  string
> = {
  yes: "있음",
  no: "없음",
  na: "해당 없음",
};
