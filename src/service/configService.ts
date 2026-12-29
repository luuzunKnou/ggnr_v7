/**
 * Config 파일 읽기/쓰기 (systemList.config 등)
 * - 서버 측에서만 실행되며, 프로젝트 src/config 경로를 사용합니다.
 * - common.runtime.env + <project>.runtime.env, serviceList.config, systemList.config 는 호출 시마다 파일을 읽어 재시작 없이 반영됩니다.
 * - SERVICE_SYSTEM_MAP: 기능(ser_eng):시스템(sys_key) 를 쉼표로 나열해 해당 프로젝트만 메뉴 소속을 옮김.
 * - SYSTEM_LAYER_GROUPS: 시스템(sys_key):그룹1,그룹2 를 | 로 나열해 해당 프로젝트만 layerGroupList 를 덮어씀.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs"
import { join } from "path"
import { unstable_noStore as noStore } from "next/cache"
import { invalidateDataRequestKeepCache } from "@/lib/dataRequestKeep"
import { getGeoServerInternalBase } from "@/lib/geoserverUrl"
import {
  OCCUPATION_REPEAT_FEATURES_ENV_KEY,
  parseOccupationRepeatFeatures,
  serializeOccupationRepeatFeatures,
} from "@/lib/occupationLedgerRepeatFeatures"
import { buildFeatureListReportBuffer } from "@/service/featureListReportExcel"

/** package.json 이 있는 디렉터리를 프로젝트 루트로 사용 (Next 등에서 cwd 가 달라도 동작) */
function getProjectRoot(): string {
  let dir = typeof process !== "undefined" ? process.cwd() : ""
  for (let i = 0; i < 6; i++) {
    if (!dir) break
    if (existsSync(join(dir, "package.json"))) return dir
    dir = join(dir, "..")
  }
  return typeof process !== "undefined" ? process.cwd() : ""
}

/** src/config 내 config 파일 경로 후보들 중 존재하는 첫 경로 반환 (API/페이지 컨텍스트 차이 대응) */
function resolveConfigPath(filename: "systemList.config" | "serviceList.config"): string {
  const cwd = typeof process !== "undefined" ? process.cwd() : ""
  const fromPackage = getProjectRoot()
  const roots = [cwd, fromPackage].filter(Boolean)
  const seen = new Set<string>()
  for (const root of roots) {
    const n = root?.replace(/\\/g, "/")
    if (!n || seen.has(n)) continue
    seen.add(n)
    const p = join(root, "src", "config", filename)
    if (existsSync(p)) return p
  }
  return join(fromPackage || cwd, "src", "config", filename)
}

function resolveSystemListPath(): string {
  return resolveConfigPath("systemList.config")
}

function resolveRuntimeEnvPath(): { project: string; path: string } {
  const root = getProjectRoot()
  const project = (typeof process !== "undefined" ? process.env.GGNR_PROJECT : "")?.trim() ?? ""
  const path = join(root, "src", "config", "projects", `${project}.runtime.env`)
  return { project, path }
}

const PROJECT_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/

function resolveProjectsDir(): string {
  return join(getProjectRoot(), "src", "config", "projects")
}

/** src/config/projects/*.runtime.env 목록 (common 제외) */
function listRuntimeProjectNames(): string[] {
  const dir = resolveProjectsDir()
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".runtime.env") && f !== "common.runtime.env")
      .map((f) => f.slice(0, -".runtime.env".length))
      .filter((name) => PROJECT_NAME_RE.test(name))
      .sort((a, b) => a.localeCompare(b, "en"))
  } catch {
    return []
  }
}

/** 지정 프로젝트 runtime.env 경로. 허용 목록에 없으면 오류 */
function resolveRuntimeEnvPathFor(projectName: string): { project: string; path: string } {
  const project = String(projectName ?? "").trim()
  if (!project || !PROJECT_NAME_RE.test(project)) {
    throw new Error(`유효하지 않은 프로젝트명: ${project || "(빈 값)"}`)
  }
  const allowed = new Set(listRuntimeProjectNames())
  if (!allowed.has(project)) {
    throw new Error(`프로젝트 runtime.env 없음: ${project}`)
  }
  return {
    project,
    path: join(resolveProjectsDir(), `${project}.runtime.env`),
  }
}

function resolveCommonRuntimeEnvPath(): string {
  return join(getProjectRoot(), "src", "config", "projects", "common.runtime.env")
}

/** .env 스타일 파일을 키-값 맵으로 파싱 (#·빈 줄 제외) */
function parseEnvFileToMap(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {}
  try {
    const content = readFileSync(filePath, "utf-8")
    const out: Record<string, string> = {}
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      const eq = trimmed.indexOf("=")
      if (eq <= 0) continue
      const key = trimmed.slice(0, eq).trim()
      const value = trimmed.slice(eq + 1).trim()
      if (key) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

/** .env 스타일 파일을 행 배열로 파싱 (파일 순서 유지, #·빈 줄 제외) */
function parseEnvFileToRows(filePath: string): { key: string; value: string }[] {
  if (!existsSync(filePath)) return []
  const content = readFileSync(filePath, "utf-8")
  const rows: { key: string; value: string }[] = []
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const eq = trimmed.indexOf("=")
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim()
    if (key) rows.push({ key, value })
  }
  return rows
}

function writeEnvRowsToFile(filePath: string, rows: { key: string; value: string }[]): number {
  const lines: string[] = []
  for (const r of rows) {
    const key = String(r.key ?? "").trim()
    if (!key) continue
    if (key.includes("=") || /\s/.test(key)) {
      throw new Error(`유효하지 않은 변수명: "${key}" (공백·= 사용 불가)`)
    }
    const value = String(r.value ?? "")
    lines.push(`${key}=${value}`)
  }
  const body = lines.length ? `${lines.join("\n")}\n` : ""
  writeFileSync(filePath, body, "utf-8")
  return lines.length
}

/**
 * 공용 common.runtime.env ∪ 프로젝트 runtime.env (프로젝트 우선).
 * 재시작 없이 실시간 반영.
 */
function getRuntimeEnvVars(): Record<string, string> {
  noStore()
  const common = parseEnvFileToMap(resolveCommonRuntimeEnvPath())
  const { project, path: runtimeEnvPath } = resolveRuntimeEnvPath()
  if (!project) return common
  const projectVars = parseEnvFileToMap(runtimeEnvPath)
  return { ...common, ...projectVars }
}

/**
 * 개발자 콘솔용: 현재 GGNR_PROJECT 의 runtime.env 를 행 배열로 반환 (파일 순서 유지, #·빈 줄 제외).
 */
export function getRuntimeEnvRows(_params?: unknown): {
  project: string
  path: string
  rows: { key: string; value: string }[]
} {
  const { project, path: runtimeEnvPath } = resolveRuntimeEnvPath()
  if (!project) {
    throw new Error("GGNR_PROJECT가 설정되어 있지 않습니다. (npm run dev -- <project> …)")
  }
  return { project, path: runtimeEnvPath, rows: parseEnvFileToRows(runtimeEnvPath) }
}

/**
 * runtime.env 전체를 KEY=VALUE 행으로 덮어씁니다. 키가 비어 있는 행은 생략됩니다.
 */
export function saveRuntimeEnvRows(params: { rows: { key: string; value: string }[] }): { saved: number } {
  const rows = params?.rows
  if (!Array.isArray(rows)) {
    throw new Error("rows 배열이 필요합니다.")
  }
  const { project, path: runtimeEnvPath } = resolveRuntimeEnvPath()
  if (!project) {
    throw new Error("GGNR_PROJECT가 설정되어 있지 않습니다.")
  }
  const saved = writeEnvRowsToFile(runtimeEnvPath, rows)
  invalidateDataRequestKeepCache()
  return { saved }
}

/**
 * 개발자 콘솔용: common.runtime.env 행 배열 (파일 순서 유지, #·빈 줄 제외).
 */
export function getCommonRuntimeEnvRows(_params?: unknown): {
  project: string
  path: string
  rows: { key: string; value: string }[]
} {
  const path = resolveCommonRuntimeEnvPath()
  return { project: "common", path, rows: parseEnvFileToRows(path) }
}

/**
 * common.runtime.env 전체를 KEY=VALUE 행으로 덮어씁니다. (주석 줄은 유지되지 않음)
 */
export function saveCommonRuntimeEnvRows(params: { rows: { key: string; value: string }[] }): { saved: number } {
  const rows = params?.rows
  if (!Array.isArray(rows)) {
    throw new Error("rows 배열이 필요합니다.")
  }
  const path = resolveCommonRuntimeEnvPath()
  return { saved: writeEnvRowsToFile(path, rows) }
}

/** runtime.env 의 SYSTEM_KOR_NAME (사이트/플랫폼 한글 타이틀). 없으면 기본값 반환 */
export function getSystemKorName(): string {
  const name = getRuntimeEnvVars().SYSTEM_KOR_NAME?.trim()
  return name || "공간정보 통합관리 플랫폼"
}

/**
 * runtime.env 의 UNDERGROUND_FACILITY_GROUPS (쉼표 구분, define_table_group 정확 일치).
 * 비어 있으면 제한 없음(기존 허용 그룹 전체). 단 «하수도과» 는 여기에 명시된 프로젝트에서만 노출.
 */
export function getUndergroundFacilityGroups(_params?: unknown): { groups: string[] } {
  const raw = getRuntimeEnvVars().UNDERGROUND_FACILITY_GROUPS ?? ""
  return { groups: raw.split(",").map((g) => g.trim()).filter(Boolean) }
}

/**
 * runtime.env 의 SECTION_LEGEND_LAYER_GROUPS (쉼표 구분, 시스템명 없음).
 * 단면도 데이터 범례 탭 — 완전 일치 또는 접두 일치 그룹.
 */
export function getSectionLegendLayerGroups(_params?: unknown): { groups: string[] } {
  const raw = getRuntimeEnvVars().SECTION_LEGEND_LAYER_GROUPS ?? ""
  return { groups: raw.split(",").map((g) => g.trim()).filter(Boolean) }
}
/** runtime.env 의 SYSTEM_NAME / SYSTEM_KOR_NAME (GNMS 전송 등). UI 표시용 아님 */
export function getSystemIdentity(_params?: unknown): {
  systemName: string
  systemKorName: string
} {
  const vars = getRuntimeEnvVars()
  return {
    systemName: vars.SYSTEM_NAME?.trim() ?? "",
    systemKorName: vars.SYSTEM_KOR_NAME?.trim() || getSystemKorName(),
  }
}

/**
 * common.runtime.env / 프로젝트 runtime.env 의 GNMS_URL.
 * 예: `host:3000` 또는 `http://dggs.kr/gnms` (없으면 빈 문자열)
 */
export function getGnmsUrl(): string {
  return getRuntimeEnvVars().GNMS_URL?.trim() ?? ""
}

const DEFAULT_FOOTER_ADDR =
  "안동시 토지정보과 | 054-840-6371 | 36691 경상북도 안동시 퇴계로 115 (명륜동)"
const DEFAULT_FOOTER_RSS = "Copyright (c) 2024. ALL RIGHTS RESERVED"

function extractAddressFromFooterAddr(footerAddr: string): string {
  const parts = String(footerAddr ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
  const raw = parts[parts.length - 1] ?? ""
  return raw.replace(/^\d{5}\s+/, "").trim()
}

const SIDO_ABBREV_TO_FULL: Record<string, string> = {
  경북: "경상북도",
  경남: "경상남도",
  경상북: "경상북도",
  경상남: "경상남도",
  전북: "전북특별자치도",
  전남: "전라남도",
  전라북: "전북특별자치도",
  전라남: "전라남도",
  충북: "충청북도",
  충남: "충청남도",
  충청북: "충청북도",
  충청남: "충청남도",
  강원: "강원특별자치도",
  경기: "경기도",
  제주: "제주특별자치도",
}

const RE_SIDO_FULL = /^([가-힣]+)(특별자치도|특별자치시|특별시|광역시|도)(\s+|$)/u
const RE_SIGUNGU_TOKEN = /([가-힣]+)(시|군|구)(\s+|$)/u
const RE_SIGUNGU_HEAD = /^([가-힣]+)(시|군|구)(\s+|$)/u

function normalizeSidoToken(token: string): string {
  const t = token.trim()
  if (!t) return ""
  if (SIDO_ABBREV_TO_FULL[t]) return SIDO_ABBREV_TO_FULL[t]
  if (/도$|특별|광역/.test(t)) return t
  if ((t.endsWith("북") || t.endsWith("남")) && t.length >= 2 && !t.endsWith("도")) {
    return `${t}도`
  }
  return t
}

/** 주소 문자열 앞에서 시도·시군구명 추출 (푸터 주소·지오코딩 입력용) */
function parseSidoSigunguFromAddress(address: string): { sido: string; sigungu: string } {
  const rest0 = String(address ?? "").trim()
  if (!rest0) return { sido: "", sigungu: "" }

  let rest = rest0
  let sido = ""

  const fullSido = rest.match(RE_SIDO_FULL)
  if (fullSido) {
    sido = fullSido[1] + fullSido[2]
    rest = rest.slice(fullSido[0].length).trim()
  } else {
    const sgMatch = rest.match(RE_SIGUNGU_TOKEN)
    if (sgMatch?.index != null && sgMatch.index > 0) {
      const prefix = rest.slice(0, sgMatch.index).trim()
      const sidoToken = prefix.split(/\s+/).pop() ?? prefix
      sido = normalizeSidoToken(sidoToken)
      rest = rest.slice(sgMatch.index).trim()
    }
  }

  let sigungu = ""
  const sg = rest.match(RE_SIGUNGU_HEAD)
  if (sg) sigungu = sg[1] + sg[2]

  return { sido, sigungu }
}

/**
 * FOOTER_ADDR 파이프 조각을 뒤에서부터 파싱해 시도·시군구를 구합니다.
 * 기본 안동 주소는 넣지 않습니다. 기동 시군구 키워드용.
 */
export function parseSidoSigunguFromFooterAddr(footerAddr: string): {
  sido: string
  sigungu: string
} {
  const parts = String(footerAddr ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
  for (let i = parts.length - 1; i >= 0; i--) {
    const address = parts[i].replace(/^\d{5}\s+/, "").trim()
    const parsed = parseSidoSigunguFromAddress(address)
    if (parsed.sigungu) return parsed
  }
  return { sido: "", sigungu: "" }
}

/** VWorld 응답이 느리면 지도 SSR이 멈춘 것처럼 보이므로 짧게 끊는다 */
const VWORLD_GEOCODE_TIMEOUT_MS = 2500

async function geocodeAddressVworld(
  address: string,
  apiKey: string,
  type: "ROAD" | "PARCEL"
): Promise<{ lon: number; lat: number } | null> {
  if (!address || !apiKey) return null
  const u = new URL("https://api.vworld.kr/req/address")
  u.searchParams.set("service", "address")
  u.searchParams.set("request", "getCoord")
  u.searchParams.set("version", "2.0")
  u.searchParams.set("crs", "epsg:4326")
  u.searchParams.set("type", type)
  u.searchParams.set("address", address)
  u.searchParams.set("format", "json")
  u.searchParams.set("key", apiKey)
  try {
    const res = await fetch(u.toString(), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(VWORLD_GEOCODE_TIMEOUT_MS),
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      response?: {
        status?: string
        result?: { point?: { x?: string | number; y?: string | number } }
      }
    }
    const status = String(data?.response?.status ?? "").toUpperCase()
    const lon = Number(data?.response?.result?.point?.x)
    const lat = Number(data?.response?.result?.point?.y)
    if (status !== "OK" || !Number.isFinite(lon) || !Number.isFinite(lat)) return null
    return { lon, lat }
  } catch {
    return null
  }
}

/** 인덱스 푸터: runtime.env 의 FOOTER_ADDR, FOOTER_RSS */
export function getIndexFooterConfig(_params?: unknown): {
  footerAddr: string
  footerRss: string
} {
  const vars = getRuntimeEnvVars()
  return {
    footerAddr: vars.FOOTER_ADDR?.trim() || DEFAULT_FOOTER_ADDR,
    footerRss: vars.FOOTER_RSS?.trim() || DEFAULT_FOOTER_RSS,
  }
}

/** 프로세스 내 캐시 — 지도 메뉴를 연속으로 열 때 VWorld를 매번 기다리지 않음 */
let cachedMapCenter:
  | { key: string; value: { lon: number; lat: number } | null }
  | null = null

/**
 * runtime.env 의 FOOTER_ADDR 마지막 주소 조각을 파싱해 기본 지도 중심 좌표를 구합니다.
 * 예: "영주시 | 054-639-6000 | 36040 경상북도 영주시 시청로 1" → "경상북도 영주시 시청로 1"
 */
export async function getDefaultMapCenterFromFooter(): Promise<{ lon: number; lat: number } | null> {
  const vars = getRuntimeEnvVars()
  const footerAddr = vars.FOOTER_ADDR?.trim() || DEFAULT_FOOTER_ADDR
  const address = extractAddressFromFooterAddr(footerAddr)
  const apiKey = vars.VWORLD_API_KEY?.trim() ?? ""
  if (!address || !apiKey) return null
  const cacheKey = `${address}|${apiKey}`
  if (cachedMapCenter?.key === cacheKey) return cachedMapCenter.value
  /** 도로·지번 병행 — 둘 다 실패해도 최대 타임아웃 1회분만 대기 */
  const [road, parcel] = await Promise.all([
    geocodeAddressVworld(address, apiKey, "ROAD"),
    geocodeAddressVworld(address, apiKey, "PARCEL"),
  ])
  const value = road ?? parcel
  cachedMapCenter = { key: cacheKey, value }
  return value
}

/**
 * 필지분석 행정경계 고정 시도·시군구.
 * runtime.env FOOTER_ADDR 마지막 주소 조각에서 파싱 (예: build_yy → 경상북도, 영양군).
 */
export function getParcelAnalysisRegionFromFooter(_params?: unknown): {
  sido: string
  sigungu: string
} {
  const vars = getRuntimeEnvVars()
  const footerAddr = vars.FOOTER_ADDR?.trim() || DEFAULT_FOOTER_ADDR
  const address = extractAddressFromFooterAddr(footerAddr)
  return parseSidoSigunguFromAddress(address)
}

/** 지도용 클라이언트 설정 (주소 검색 등).
 * runtime.env 의 지도/외부연계 키를 반환.
 */
/** npm run dev -- <project> 로 기동한 프로젝트 키 (사이드바 메뉴 분기 등) */
export function getBootProject(_params?: unknown): { project: string } {
  return { project: (process.env.GGNR_PROJECT ?? "build_yy").trim() || "build_yy" }
}

function readGgnrEnv(): string {
  return (typeof process !== "undefined" ? process.env.GGNR_ENV : "")?.trim().toLowerCase() ?? ""
}

/** 운영(prod)만 행망. 개발·시연·테스트는 외부망(브이월드·공공데이터포털). */
function useHangmangKras(): boolean {
  return readGgnrEnv() === "prod"
}

export function getMapConfig(_params?: unknown): {
  VWORLD_API_KEY: string
  /** 브이월드 키 발급 시 등록한 서비스 URL. 2D데이터 API에서만 필요(없으면 파라미터 생략) */
  VWORLD_DOMAIN: string
  OPENAI_API_KEY: string
  SAFEMAP_API_KEY: string
  SAFETYDATA_API_KEY: string
  /** 한강홍수통제소(HRFCO) — 침수현황 클라이언트 직접 호출 */
  FLOOD_API_KEY: string
  DATA_PORTAL_KEY: string
  dataPotalKey: string
  KAKAO_MAP_API_KEY: string
  /** 도로명주소 검색API(addrLinkApi) 승인키 — VWorld 실패 폴백 */
  JUSO_CONFM_KEY: string
  /** 도로명주소 좌표API(addrCoordApi) 승인키. 없으면 JUSO_CONFM_KEY 재사용 */
  JUSO_COORD_CONFM_KEY: string
  /** ITS CCTV(openapi.its.go.kr) — 브라우저 직접 호출용 */
  ITS_CCTV_API_KEY: string
  USE_KRAS: boolean
  USE_SEUM: boolean
} {
  const empty = {
    VWORLD_API_KEY: '',
    VWORLD_DOMAIN: '',
    OPENAI_API_KEY: '',
    SAFEMAP_API_KEY: '',
    SAFETYDATA_API_KEY: '',
    FLOOD_API_KEY: '',
    DATA_PORTAL_KEY: '',
    dataPotalKey: '',
    KAKAO_MAP_API_KEY: '',
    JUSO_CONFM_KEY: '',
    JUSO_COORD_CONFM_KEY: '',
    ITS_CCTV_API_KEY: '',
    USE_KRAS: false,
    USE_SEUM: true,
  }
  try {
    const vars = getRuntimeEnvVars()
    const dataPortalKey =
      vars.DATA_PORTAL_KEY?.trim() ??
      vars.dataPotalKey?.trim() ??
      vars.DATA_POTAL_KEY?.trim() ??
      vars.PUBLIC_DATA_KEY?.trim() ??
      vars.DATA_GO_KR_KEY?.trim() ??
      ""
    let safemapKey = ''
    try {
      safemapKey = vars.SAFEMAP_API_KEY?.trim() ?? ''
    } catch {
      safemapKey = ''
    }
    return {
      VWORLD_API_KEY: vars.VWORLD_API_KEY?.trim() ?? '',
      VWORLD_DOMAIN: vars.VWORLD_DOMAIN?.trim() ?? '',
      OPENAI_API_KEY: vars.OPENAI_API_KEY?.trim() ?? '',
      SAFEMAP_API_KEY: safemapKey,
      SAFETYDATA_API_KEY: vars.SAFETYDATA_API_KEY?.trim() ?? '',
      FLOOD_API_KEY: vars.FLOOD_API_KEY?.trim() ?? '',
      DATA_PORTAL_KEY: dataPortalKey,
      dataPotalKey: dataPortalKey,
      KAKAO_MAP_API_KEY: vars.KAKAO_MAP_API_KEY?.trim() ?? '',
      JUSO_CONFM_KEY: vars.JUSO_CONFM_KEY?.trim() ?? '',
      JUSO_COORD_CONFM_KEY: vars.JUSO_COORD_CONFM_KEY?.trim() ?? '',
      ITS_CCTV_API_KEY: vars.ITS_CCTV_API_KEY?.trim() ?? '',
      /** 행망(KRAS·KOREPS) — 운영만. 묶음 전체가 실패할 때만 브이월드 */
      USE_KRAS: useHangmangKras(),
      USE_SEUM: true,
    }
  } catch {
    return empty
  }
}

/** 필지 연계(행망 KRAS·KOREPS·KLIP·브이월드 fallback) 설정 */
export function getLandLinkageConfig(_params?: unknown): {
  useKras: boolean
  krasKey: string
  krasIp: string
  krasPort: string
  krasPath: string
  korepsKey: string
  korepsIp: string
  korepsPort: string
  korepsPath: string
  /** KLIP 표준연계 (토지이용계획·레이어 목록·SHAPE) */
  klipIp: string
  klipPort: string
  klipPath: string
  klipToken: string
  /** 논리 ID 콤마 목록. 포함되면 해당 서비스만 KLIP (예: KRAS000025,KRAS000037,KRAS000038) */
  klipServices: string
  sggCode: string
  vworldKey: string
  dataPortalKey: string
  useSeum: boolean
} {
  const vars = getRuntimeEnvVars()
  const map = getMapConfig()
  return {
    useKras: useHangmangKras(),
    krasKey: vars.KRAS_KEY?.trim() ?? vars.KRAS_API_KEY?.trim() ?? "",
    krasIp: vars.KRAS_IP?.trim() ?? "",
    krasPort: vars.KRAS_PORT?.trim() ?? "",
    krasPath: vars.KRAS_PATH?.trim() ?? "",
    korepsKey: vars.KOREPS_KEY?.trim() ?? vars.KOREPS_API_KEY?.trim() ?? "",
    korepsIp: vars.KOREPS_IP?.trim() ?? vars.KRAS_IP?.trim() ?? "",
    korepsPort: vars.KOREPS_PORT?.trim() ?? vars.KRAS_PORT?.trim() ?? "",
    korepsPath: vars.KOREPS_PATH?.trim() ?? "",
    klipIp: vars.KLIP_IP?.trim() ?? "",
    klipPort: vars.KLIP_PORT?.trim() ?? "",
    klipPath: vars.KLIP_PATH?.trim() ?? "/api/v1/services",
    klipToken: vars.KLIP_TOKEN?.trim() ?? vars.KLIP_KEY?.trim() ?? "",
    klipServices: vars.KLIP_SERVICES?.trim() ?? "",
    sggCode: vars.SGG_CODE?.trim() ?? "",
    vworldKey: map.VWORLD_API_KEY,
    dataPortalKey: map.DATA_PORTAL_KEY,
    /** 세움터 있으면 세움터, 없는 필지는 공공데이터포털 */
    useSeum: true,
  }
}

/** runtime.env 시군구 코드. 법정동·행정동 코드 목록 필터에 사용 */
export function getSggCode(_params?: unknown): { sggCode: string } {
  return { sggCode: getRuntimeEnvVars().SGG_CODE?.trim() ?? "" }
}

/**
 * runtime.env SERVICE_COORDINATE (EPSG:5181, `x, y`).
 * 없거나 파싱 실패 시 null.
 */
export function getServiceCoordinate5181(_params?: unknown): {
  x: number
  y: number
} | null {
  const raw = getRuntimeEnvVars().SERVICE_COORDINATE?.trim() ?? ""
  if (!raw) return null
  const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/)
  if (!m) return null
  const x = Number(m[1])
  const y = Number(m[2])
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

/**
 * 지도 중심이 public_layer.sgg 밖이면 이동 좌표(EPSG:3857)를 반환.
 * - SERVICE_COORDINATE 있으면 그 좌표(5181→3857)
 * - 없으면 sgg 도형 중심
 * 안이면 move=false.
 */
export async function resolveServiceMapFocus(params?: {
  x3857?: number
  y3857?: number
}): Promise<{
  move: boolean
  center3857?: [number, number]
  source?: "service" | "sgg"
}> {
  noStore()
  const x3857 = Number(params?.x3857)
  const y3857 = Number(params?.y3857)
  if (!Number.isFinite(x3857) || !Number.isFinite(y3857)) {
    return { move: false }
  }

  const { db } = await import("@/database/db")
  const { sql } = await import("drizzle-orm")

  const esc = (v: string) => String(v ?? "").replace(/'/g, "''")
  const schema = "public_layer"
  const table = "sgg"

  let exists = false
  try {
    const ex = await db.execute(
      sql.raw(
        `SELECT to_regclass('${esc(schema)}.${esc(table)}') IS NOT NULL AS ok`
      )
    )
    exists = (ex.rows?.[0] as { ok?: boolean } | undefined)?.ok === true
  } catch {
    exists = false
  }
  if (!exists) return { move: false }

  let geomCol = "geom"
  let srid = 5181
  try {
    const meta = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, COALESCE(srid, 0)::int AS srid
         FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = '${esc(table)}'
         LIMIT 1`
      )
    )
    const row = meta.rows?.[0] as { name?: string; srid?: number } | undefined
    if (row?.name) geomCol = String(row.name).trim()
    const s = Number(row?.srid) || 0
    if (s > 0) srid = s
  } catch {
    /* default geom/5181 */
  }

  const g = `"${geomCol.replace(/"/g, '""')}"`
  const stamped = `ST_MakeValid(ST_SetSRID(${g}, ${srid}))`
  const pt = `ST_Transform(ST_SetSRID(ST_MakePoint(${x3857}, ${y3857}), 3857), ${srid})`

  let inside = false
  let sggCx3857: number | null = null
  let sggCy3857: number | null = null
  try {
    const res = await db.execute(
      sql.raw(
        `WITH sgg AS (
           SELECT ${stamped} AS g
           FROM "${schema}"."${table}"
           WHERE ${g} IS NOT NULL
         )
         SELECT
           EXISTS (
             SELECT 1 FROM sgg WHERE ST_Contains(g, ${pt})
           ) AS inside,
           ST_X(ST_Transform(ST_Centroid(ST_UnaryUnion(ST_Collect(g))), 3857)) AS cx,
           ST_Y(ST_Transform(ST_Centroid(ST_UnaryUnion(ST_Collect(g))), 3857)) AS cy
         FROM sgg`
      )
    )
    const row = res.rows?.[0] as
      | { inside?: boolean; cx?: unknown; cy?: unknown }
      | undefined
    inside = row?.inside === true
    const cx = Number(row?.cx)
    const cy = Number(row?.cy)
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      sggCx3857 = cx
      sggCy3857 = cy
    }
  } catch {
    return { move: false }
  }

  if (inside) return { move: false }

  const service = getServiceCoordinate5181()
  if (service) {
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT
             ST_X(ST_Transform(ST_SetSRID(ST_MakePoint(${service.x}, ${service.y}), 5181), 3857)) AS cx,
             ST_Y(ST_Transform(ST_SetSRID(ST_MakePoint(${service.x}, ${service.y}), 5181), 3857)) AS cy`
        )
      )
      const row = res.rows?.[0] as { cx?: unknown; cy?: unknown } | undefined
      const cx = Number(row?.cx)
      const cy = Number(row?.cy)
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        return { move: true, center3857: [cx, cy], source: "service" }
      }
    } catch {
      /* fall through to sgg center */
    }
  }

  if (sggCx3857 != null && sggCy3857 != null) {
    return {
      move: true,
      center3857: [sggCx3857, sggCy3857],
      source: "sgg",
    }
  }
  return { move: false }
}

const SAFETYDATA_DSSP_IF_00117 = "https://www.safetydata.go.kr/V2/api/DSSP-IF-00117"

/** 침수흔적도 DSSP-IF-00117 기본 serviceKey (`SAFETYDATA_API_KEY`가 있으면 그 값을 우선) */
const SAFETYDATA_DSSP_FALLBACK_SERVICE_KEY = "QOS949Q69S3P539V"

/**
 * 행정안전부_침수흔적도 오픈API (DSSP-IF-00117) 테스트 호출.
 * CORS·키 노출 회피를 위해 서버에서만 요청합니다.
 */
export async function fetchSafetydataDssp00117Test(params?: {
  pageNo?: number
  numOfRows?: number
  returnType?: "json" | "xml"
}): Promise<{
  httpStatus: number
  requestUrlMasked: string
  bodyPreview: string
}> {
  const vars = getRuntimeEnvVars()
  const serviceKey =
    vars.SAFETYDATA_API_KEY?.trim() || SAFETYDATA_DSSP_FALLBACK_SERVICE_KEY
  const pageNo = params?.pageNo ?? 1
  const numOfRows = Math.min(30, Math.max(1, params?.numOfRows ?? 5))
  const returnType = params?.returnType ?? "json"
  const u = new URL(SAFETYDATA_DSSP_IF_00117)
  u.searchParams.set("serviceKey", serviceKey)
  u.searchParams.set("pageNo", String(pageNo))
  u.searchParams.set("numOfRows", String(numOfRows))
  u.searchParams.set("returnType", returnType)
  const res = await fetch(u.toString(), { method: "GET", cache: "no-store" })
  const text = await res.text()
  const max = 6000
  const bodyPreview =
    text.length > max ? `${text.slice(0, max)}\n…(truncated, ${text.length} chars total)` : text
  const requestUrlMasked = `${SAFETYDATA_DSSP_IF_00117}?serviceKey=***&pageNo=${pageNo}&numOfRows=${numOfRows}&returnType=${returnType}`
  return { httpStatus: res.status, requestUrlMasked, bodyPreview }
}

const SAFETYDATA_DSSP_IF_00247 = "https://www.safetydata.go.kr/V2/api/DSSP-IF-00247"

/**
 * 행정안전부_긴급재난문자 오픈API (DSSP-IF-00247) 테스트 호출.
 */
export async function fetchSafetydataDssp00247Test(params?: {
  pageNo?: number
  numOfRows?: number
  returnType?: "json" | "xml"
  /** 조회시작일자 YYYYMMDD */
  crtDt?: string
  /** 지역명(시도명, 시군구명) */
  rgnNm?: string
}): Promise<{
  httpStatus: number
  requestUrlMasked: string
  bodyPreview: string
}> {
  const vars = getRuntimeEnvVars()
  const serviceKey =
    vars.SAFETYDATA_API_KEY?.trim() || SAFETYDATA_DSSP_FALLBACK_SERVICE_KEY
  const pageNo = params?.pageNo ?? 1
  const numOfRows = Math.min(30, Math.max(1, params?.numOfRows ?? 10))
  const returnType = params?.returnType ?? "json"
  const u = new URL(SAFETYDATA_DSSP_IF_00247)
  u.searchParams.set("serviceKey", serviceKey)
  u.searchParams.set("pageNo", String(pageNo))
  u.searchParams.set("numOfRows", String(numOfRows))
  u.searchParams.set("returnType", returnType)
  const crtDt = params?.crtDt?.trim()
  const rgnNm = params?.rgnNm?.trim()
  if (crtDt) u.searchParams.set("crtDt", crtDt)
  if (rgnNm) u.searchParams.set("rgnNm", rgnNm)
  const res = await fetch(u.toString(), { method: "GET", cache: "no-store" })
  const text = await res.text()
  const max = 6000
  const bodyPreview =
    text.length > max ? `${text.slice(0, max)}\n…(truncated, ${text.length} chars total)` : text
  const q = new URLSearchParams({
    serviceKey: "***",
    pageNo: String(pageNo),
    numOfRows: String(numOfRows),
    returnType,
  })
  if (crtDt) q.set("crtDt", crtDt)
  if (rgnNm) q.set("rgnNm", rgnNm)
  const requestUrlMasked = `${SAFETYDATA_DSSP_IF_00247}?${q.toString()}`
  return { httpStatus: res.status, requestUrlMasked, bodyPreview }
}

const SAFETYDATA_DSSP_IF_10941 = "https://www.safetydata.go.kr/V2/api/DSSP-IF-10941"

/** 통합대피소 DSSP-IF-10941 (`SAFETYDATA_SHELTER_API_KEY`가 있으면 우선) */
const SAFETYDATA_DSSP_IF10941_FALLBACK_SERVICE_KEY = "4LA6W582X92XQUO8"

/**
 * 통합대피소 오픈API (DSSP-IF-10941) 테스트 호출.
 */
export async function fetchSafetydataDssp10941Test(params?: {
  pageNo?: number
  numOfRows?: number
  returnType?: "json" | "xml"
  startLot?: string
  endLot?: string
  startLat?: string
  endLat?: string
  shlt_se_cd?: string
}): Promise<{
  httpStatus: number
  requestUrlMasked: string
  bodyPreview: string
}> {
  const vars = getRuntimeEnvVars()
  const serviceKey =
    vars.SAFETYDATA_SHELTER_API_KEY?.trim() ||
    SAFETYDATA_DSSP_IF10941_FALLBACK_SERVICE_KEY
  const pageNo = params?.pageNo ?? 1
  const numOfRows = Math.min(30, Math.max(1, params?.numOfRows ?? 10))
  const returnType = params?.returnType ?? "json"
  const u = new URL(SAFETYDATA_DSSP_IF_10941)
  u.searchParams.set("serviceKey", serviceKey)
  u.searchParams.set("pageNo", String(pageNo))
  u.searchParams.set("numOfRows", String(numOfRows))
  u.searchParams.set("returnType", returnType)
  const startLot = params?.startLot?.trim()
  const endLot = params?.endLot?.trim()
  const startLat = params?.startLat?.trim()
  const endLat = params?.endLat?.trim()
  const shlt_se_cd = params?.shlt_se_cd?.trim()
  if (startLot) u.searchParams.set("startLot", startLot)
  if (endLot) u.searchParams.set("endLot", endLot)
  if (startLat) u.searchParams.set("startLat", startLat)
  if (endLat) u.searchParams.set("endLat", endLat)
  if (shlt_se_cd) u.searchParams.set("shlt_se_cd", shlt_se_cd)
  const res = await fetch(u.toString(), { method: "GET", cache: "no-store" })
  const text = await res.text()
  const max = 6000
  const bodyPreview =
    text.length > max ? `${text.slice(0, max)}\n…(truncated, ${text.length} chars total)` : text
  const q = new URLSearchParams({
    serviceKey: "***",
    pageNo: String(pageNo),
    numOfRows: String(numOfRows),
    returnType,
  })
  if (startLot) q.set("startLot", startLot)
  if (endLot) q.set("endLot", endLot)
  if (startLat) q.set("startLat", startLat)
  if (endLat) q.set("endLat", endLat)
  if (shlt_se_cd) q.set("shlt_se_cd", shlt_se_cd)
  const requestUrlMasked = `${SAFETYDATA_DSSP_IF_10941}?${q.toString()}`
  return { httpStatus: res.status, requestUrlMasked, bodyPreview }
}

/**
 * public/image/indexImage 에서 프로젝트명_01~04 (jpg 또는 png) 경로 4개 반환.
 * ParcelSlider 배경용. 서버에서만 호출.
 */
export function getIndexSliderImages(projectName: string): string[] {
  noStore()
  const root = getProjectRoot()
  const dir = join(root, "public", "image", "indexImage")
  const out: string[] = []
  for (let i = 1; i <= 4; i++) {
    const base = `${projectName}_${String(i).padStart(2, "0")}`
    const jpgPath = join(dir, `${base}.jpg`)
    const pngPath = join(dir, `${base}.png`)
    if (existsSync(jpgPath)) out.push(`/image/indexImage/${base}.jpg`)
    else if (existsSync(pngPath)) out.push(`/image/indexImage/${base}.png`)
    else out.push("")
  }
  return out
}

export type IndexSliderSlideText = { title: string; content: string }

function resolveIndexSliderSlidesPath(): string {
  const cwd = typeof process !== "undefined" ? process.cwd() : ""
  const fromPackage = getProjectRoot()
  const roots = [cwd, fromPackage].filter(Boolean)
  const seen = new Set<string>()
  for (const root of roots) {
    const n = root?.replace(/\\/g, "/")
    if (!n || seen.has(n)) continue
    seen.add(n)
    const p = join(root, "src", "config", "indexSliderSlides.json")
    if (existsSync(p)) return p
  }
  return join(fromPackage || cwd, "src", "config", "indexSliderSlides.json")
}

function normalizeIndexSliderSlides(raw: unknown): IndexSliderSlideText[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null
      const o = item as Record<string, unknown>
      const title = typeof o.title === "string" ? o.title.trim() : ""
      const content = typeof o.content === "string" ? o.content.trim() : ""
      if (!title && !content) return null
      return { title, content }
    })
    .filter((x): x is IndexSliderSlideText => x != null)
}

/**
 * INDEX ParcelSlider 제목·설명.
 * src/config/indexSliderSlides.json — 프로젝트 키 일치 시 해당 배열, 없으면 default.
 */
export function getIndexSliderSlides(projectName?: string): IndexSliderSlideText[] {
  noStore()
  const name = (projectName ?? process.env.GGNR_PROJECT ?? "").trim()
  const path = resolveIndexSliderSlidesPath()
  if (!existsSync(path)) return []
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>
    const projectSlides = name ? normalizeIndexSliderSlides(parsed[name]) : []
    if (projectSlides.length > 0) return projectSlides
    return normalizeIndexSliderSlides(parsed.default)
  } catch {
    return []
  }
}

/**
 * 인덱스·지도 헤더/사이드 로고 URL.
 * 1) {project}_index_logo.svg → 2) {project}_index_logo.png → 3) default_index_logo.svg (공간누리)
 */
export function getIndexLogoSrc(projectName?: string): string {
  noStore()
  const name = (projectName ?? process.env.GGNR_PROJECT ?? "build_yy").trim()
  const root = getProjectRoot()
  const dir = join(root, "public", "image", "indexImage")
  const base = `${name}_index_logo`
  if (existsSync(join(dir, `${base}.svg`))) return `/image/indexImage/${base}.svg`
  if (existsSync(join(dir, `${base}.png`))) return `/image/indexImage/${base}.png`
  return `/image/indexImage/default_index_logo.svg`
}

export type SystemConfigItem = {
  sys_key: string
  sys_kor: string
  sys_eng?: string
  sys_detail?: string
  sys_img: string
  sys_idx: number
  sys_col: string
  sys_link: string
  serviceList: string[]
  /** 레이어 그룹명(define_table_group) 목록 */
  layerGroupList: string[]
  /** 비공개 시스템(권한·신청 UI). 미설정이면 공개로 간주 */
  sys_is_private?: boolean | null
}

/** 파일에서 systemList.config 파싱만 수행 (ENABLED_SYSTEMS 미적용) */
function readSystemListFromDisk(): {
  systems: SystemConfigItem[]
  error?: string
  debug: string
} {
  const cwd = typeof process !== "undefined" ? process.cwd() : ""
  const projectRoot = getProjectRoot()
  const systemListPath = resolveSystemListPath()
  const debug = `cwd=${cwd} | projectRoot=${projectRoot} | path=${systemListPath} | exists=${existsSync(systemListPath)}`
  if (!existsSync(systemListPath)) {
    return { systems: [], error: `systemList.config 없음: ${systemListPath}`, debug }
  }
  try {
    const raw = readFileSync(systemListPath, "utf-8")
    const data = JSON.parse(raw) as { sys?: unknown[]; systems?: unknown[] }
    const rows = Array.isArray(data.sys) ? data.sys : Array.isArray(data.systems) ? data.systems : []
    const systems = rows.map((row) => normalizeSystemConfigItem(row))
    return { systems, debug }
  } catch (e: any) {
    return { systems: [], error: e?.message ?? "systemList.config 읽기 실패", debug }
  }
}

/** layerList(구) → layerGroupList 호환 포함 */
function normalizeSystemConfigItem(raw: unknown): SystemConfigItem {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const legacyLayer = Array.isArray(s.layerList) ? (s.layerList as unknown[]) : []
  const groups = Array.isArray(s.layerGroupList) ? (s.layerGroupList as unknown[]) : legacyLayer
  const row: SystemConfigItem = {
    sys_key: String(s.sys_key ?? "").trim(),
    sys_kor: String(s.sys_kor ?? "").trim(),
    sys_eng: s.sys_eng != null ? String(s.sys_eng).trim() : "",
    sys_detail: s.sys_detail != null ? String(s.sys_detail).trim() : "",
    sys_img: String(s.sys_img ?? "").trim(),
    sys_idx: Number(s.sys_idx) || 0,
    sys_col: String(s.sys_col ?? "").trim(),
    sys_link: String(s.sys_link ?? "").trim(),
    serviceList: Array.isArray(s.serviceList) ? s.serviceList.map((x) => String(x)) : [],
    layerGroupList: groups.map((x) => String(x).trim()).filter(Boolean),
  }
  if (s.sys_is_private === true) row.sys_is_private = true
  else if (s.sys_is_private === false) row.sys_is_private = false
  return row
}

/**
 * systemList.config 의 sys 배열 전부 (ENABLED_SYSTEMS 무시).
 * 권한·비공개 판별, dev 시스템 목록 관리 등에 사용. 지도/인덱스 노출용은 getSystemList.
 */
export function getSystemListAll(_params?: unknown): { systems: SystemConfigItem[] } {
  const base = readSystemListFromDisk()
  if (base.error) throw new Error(base.error)
  return { systems: base.systems }
}

/**
 * runtime.env SERVICE_SYSTEM_MAP — 기능(ser_eng)을 지정 시스템(sys_key) 메뉴로 옮김.
 * 예: roadReward:river → 도로에서 빼고 하천 메뉴에 넣음. 여러 건은 쉼표.
 */
function parseServiceSystemMap(raw: string): { serEng: string; sysKey: string }[] {
  const out: { serEng: string; sysKey: string }[] = []
  for (const part of raw.split(",")) {
    const t = part.trim()
    if (!t) continue
    const colon = t.indexOf(":")
    if (colon <= 0) continue
    const serEng = t.slice(0, colon).trim()
    const sysKey = t.slice(colon + 1).trim()
    if (serEng && sysKey) out.push({ serEng, sysKey })
  }
  return out
}

function applyServiceSystemMap(
  systems: SystemConfigItem[],
  pairs: { serEng: string; sysKey: string }[]
): SystemConfigItem[] {
  if (pairs.length === 0) return systems
  const moveTo = new Map<string, string>()
  for (const p of pairs) moveTo.set(p.serEng, p.sysKey)
  return systems.map((s) => {
    const key = s.sys_key?.trim() ?? ""
    const prev = s.serviceList ?? []
    const kept = prev.filter((eng) => {
      const mapped = moveTo.get(String(eng).trim())
      return !mapped || mapped === key
    })
    const next = [...kept]
    for (const [serEng, sysKey] of moveTo) {
      if (sysKey !== key) continue
      if (next.includes(serEng)) continue
      const after = next.indexOf("riverConstructionLedger")
      if (after >= 0) next.splice(after + 1, 0, serEng)
      else next.push(serEng)
    }
    if (next.length === prev.length && next.every((v, i) => v === prev[i])) return s
    return { ...s, serviceList: next }
  })
}

/**
 * systemList.config 전체 조회 (공통 시스템 목록).
 * runtime.env 의 ENABLED_SYSTEMS 가 있으면 해당 값(쉼표 구분)을 sys_key 로만 매칭해 노출.
 * 예: ENABLED_SYSTEMS=wtl,river → sys_key 가 wtl, river 인 시스템만 반환.
 * 없으면 전체 노출. 필터 결과가 0건이면 전체 목록 반환(설정 오류 방지).
 */
export function getSystemList(_params?: unknown): { systems: SystemConfigItem[] } {
  const out = getSystemListDebug()
  if (out.error) throw new Error(out.error)
  return { systems: out.systems }
}

/** 디버그용: 경로·cwd·에러 포함. 화면에서 원인 확인용 */
export function getSystemListDebug(): {
  systems: SystemConfigItem[]
  error?: string
  debug?: string
} {
  const base = readSystemListFromDisk()
  if (base.error) return { systems: [], error: base.error, debug: base.debug }
  let systems = base.systems
  const runtime = getRuntimeEnvVars()
  const enabledStr = (runtime.ENABLED_SYSTEMS ?? "").trim()
  if (enabledStr) {
    const allowedKeys = new Set(enabledStr.split(",").map((s) => s.trim()).filter(Boolean))
    if (allowedKeys.size > 0) {
      const filtered = systems.filter((s) => allowedKeys.has(s.sys_key?.trim() ?? ""))
      if (filtered.length > 0) systems = filtered
    }
  }
  const mapStr = (runtime.SERVICE_SYSTEM_MAP ?? "").trim()
  if (mapStr) {
    systems = applyServiceSystemMap(systems, parseServiceSystemMap(mapStr))
  }
  systems = applyDisabledServicesFilter(systems, runtime)
  systems = applySystemLayerGroupsOverlay(systems, runtime)
  return { systems, debug: base.debug }
}

/**
 * runtime.env SYSTEM_LAYER_GROUPS — 프로젝트별 시스템 레이어 그룹 오버레이.
 * 예: wtl:상수|river:하천,하천기본계획|road:  (콜론 뒤 비움 = 해당 시스템 그룹 없음)
 */
function parseSystemLayerGroups(raw: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const part of String(raw ?? "").split("|")) {
    const t = part.trim()
    if (!t) continue
    const colon = t.indexOf(":")
    if (colon <= 0) continue
    const sysKey = t.slice(0, colon).trim()
    const groups = t
      .slice(colon + 1)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (sysKey) out.set(sysKey, groups)
  }
  return out
}

function serializeSystemLayerGroups(map: Record<string, string[]>): string {
  const parts: string[] = []
  for (const [sysKey, groups] of Object.entries(map)) {
    const key = String(sysKey ?? "").trim()
    if (!key) continue
    const list = (Array.isArray(groups) ? groups : [])
      .map((g) => String(g ?? "").trim())
      .filter(Boolean)
    /** 빈 목록은 키 자체를 쓰지 않음 → 공통 systemList layerGroupList 사용 */
    if (list.length === 0) continue
    parts.push(`${key}:${list.join(",")}`)
  }
  return parts.join("|")
}

function applySystemLayerGroupsOverlay(
  systems: SystemConfigItem[],
  runtime: Record<string, string>
): SystemConfigItem[] {
  const raw = (runtime.SYSTEM_LAYER_GROUPS ?? "").trim()
  if (!raw) return systems
  const overlay = parseSystemLayerGroups(raw)
  if (overlay.size === 0) return systems
  return systems.map((s) => {
    const key = s.sys_key?.trim() ?? ""
    if (!overlay.has(key)) return s
    const groups = overlay.get(key) ?? []
    /** 체크(그룹)가 비어 있으면 오버레이 무시 → 공통 카탈로그 기준 */
    if (groups.length === 0) return s
    return { ...s, layerGroupList: groups }
  })
}

/** 프로젝트 runtime.env 의 지정 키만 갱신·삭제 (다른 키·순서는 유지). value null 이면 삭제 */
function patchRuntimeEnvKeys(
  patch: Record<string, string | null>,
  projectName?: string
): { saved: number } {
  const { project, path: runtimeEnvPath } = projectName?.trim()
    ? resolveRuntimeEnvPathFor(projectName)
    : resolveRuntimeEnvPath()
  if (!project) {
    throw new Error("GGNR_PROJECT가 설정되어 있지 않습니다.")
  }
  const rows = parseEnvFileToRows(runtimeEnvPath)
  const order: string[] = []
  const map = new Map<string, string>()
  for (const r of rows) {
    const k = String(r.key ?? "").trim()
    if (!k) continue
    if (!map.has(k)) order.push(k)
    map.set(k, String(r.value ?? ""))
  }
  for (const [rawKey, value] of Object.entries(patch)) {
    const key = String(rawKey ?? "").trim()
    if (!key) continue
    if (value == null) {
      map.delete(key)
      continue
    }
    if (!map.has(key)) order.push(key)
    map.set(key, String(value))
  }
  const next: { key: string; value: string }[] = []
  const seen = new Set<string>()
  for (const k of order) {
    if (!map.has(k) || seen.has(k)) continue
    seen.add(k)
    next.push({ key: k, value: map.get(k)! })
  }
  for (const [k, v] of map) {
    if (seen.has(k)) continue
    next.push({ key: k, value: v })
  }
  const saved = writeEnvRowsToFile(runtimeEnvPath, next)
  invalidateDataRequestKeepCache()
  return { saved }
}

export type ProjectComposeServiceItem = {
  ser_eng: string
  ser_kor: string
  ser_menu: string
}

export type ProjectComposeSystemItem = {
  sys_key: string
  sys_kor: string
  sys_idx: number
  catalogLayerGroupList: string[]
  layerGroupList: string[]
  layerGroupOverridden: boolean
}

function resolveDefineLayerTablesPath(): string {
  return join(getProjectRoot(), "src", "config", "defineLayer", "tables.json")
}

/** defineLayer tables.json 의 define_table_group 고유 목록 (시스템 목록관리와 동일 출처) */
function collectDefineLayerGroupNames(): string[] {
  const tablesPath = resolveDefineLayerTablesPath()
  if (!existsSync(tablesPath)) return []
  try {
    const raw = readFileSync(tablesPath, "utf-8")
    const tables = JSON.parse(raw)
    if (!Array.isArray(tables)) return []
    const groupSet = new Set<string>()
    for (const row of tables) {
      const g = String(
        row && typeof row === "object"
          ? (row as { define_table_group?: unknown }).define_table_group ?? ""
          : ""
      ).trim()
      if (g) groupSet.add(g)
    }
    return [...groupSet]
  } catch {
    return []
  }
}

/** 점용대장 변동·허가조건 자식 표 on/off (현재 기동 프로젝트 runtime.env) */
export function getOccupationRepeatFeatures(): {
  change: boolean
  condition: boolean
} {
  return parseOccupationRepeatFeatures(getRuntimeEnvVars()[OCCUPATION_REPEAT_FEATURES_ENV_KEY])
}

/** 개발자 콘솔 «프로젝트 구성» 조회 */
export function getProjectCompose(params?: { project?: string }): {
  project: string
  /** 현재 서버가 기동된 GGNR_PROJECT */
  runningProject: string
  projects: string[]
  path: string
  enabledSystems: string[]
  /** ENABLED_SYSTEMS 미설정(전체 노출) 여부 */
  enabledSystemsUnset: boolean
  disabledServices: string[]
  /** 점용 변동사항 표 */
  occupationRepeatChange: boolean
  /** 점용 허가조건·이행 표 */
  occupationRepeatCondition: boolean
  systems: ProjectComposeSystemItem[]
  services: ProjectComposeServiceItem[]
  layerGroupOptions: string[]
} {
  const running = resolveRuntimeEnvPath().project
  const projects = listRuntimeProjectNames()
  const requested = String(params?.project ?? "").trim()
  const target =
    requested && projects.includes(requested)
      ? requested
      : running && projects.includes(running)
        ? running
        : projects[0] ?? ""
  if (!target) {
    throw new Error("편집 가능한 프로젝트 runtime.env 가 없습니다.")
  }
  const { project, path: runtimeEnvPath } = resolveRuntimeEnvPathFor(target)
  const base = readSystemListFromDisk()
  if (base.error) throw new Error(base.error)
  const projectVars = parseEnvFileToMap(runtimeEnvPath)
  const enabledStr = (projectVars.ENABLED_SYSTEMS ?? "").trim()
  const enabledSystemsUnset = !enabledStr
  const enabledSystems = enabledSystemsUnset
    ? base.systems.map((s) => s.sys_key).filter(Boolean)
    : enabledStr
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
  const disabledServices = [...parseCsvEnvSet(projectVars.DISABLED_SERVICES)]
  const occupationRepeat = parseOccupationRepeatFeatures(
    projectVars[OCCUPATION_REPEAT_FEATURES_ENV_KEY]
  )
  const overlay = parseSystemLayerGroups(projectVars.SYSTEM_LAYER_GROUPS ?? "")
  const layerGroupOptions = [
    ...new Set([
      ...collectDefineLayerGroupNames(),
      ...base.systems.flatMap((s) => (s.layerGroupList ?? []).map((g) => String(g).trim()).filter(Boolean)),
      ...[...overlay.values()].flat(),
    ]),
  ].sort((a, b) => a.localeCompare(b, "ko"))

  const systems: ProjectComposeSystemItem[] = base.systems.map((s) => {
    const key = s.sys_key?.trim() ?? ""
    const catalog = Array.isArray(s.layerGroupList) ? [...s.layerGroupList] : []
    const overlayGroups = overlay.has(key) ? (overlay.get(key) ?? []) : null
    /** 오버레이에 그룹이 1개 이상일 때만 프로젝트 전용. 비어 있으면 UI는 빈 체크 + 공통 사용 안내 */
    const overridden = Array.isArray(overlayGroups) && overlayGroups.length > 0
    return {
      sys_key: key,
      sys_kor: s.sys_kor ?? "",
      sys_idx: s.sys_idx ?? 0,
      catalogLayerGroupList: catalog,
      layerGroupList: overridden ? overlayGroups! : [],
      layerGroupOverridden: overridden,
    }
  })

  const ser = getServiceList().ser
  const services: ProjectComposeServiceItem[] = ser
    .map((row) => ({
      ser_eng: String(row.ser_eng ?? "").trim(),
      ser_kor: String(row.ser_kor ?? "").trim(),
      ser_menu: String(row.ser_menu ?? "").trim(),
    }))
    .filter((row) => row.ser_eng)
    .sort((a, b) => (a.ser_kor || a.ser_eng).localeCompare(b.ser_kor || b.ser_eng, "ko"))

  return {
    project,
    runningProject: running,
    projects,
    path: runtimeEnvPath,
    enabledSystems,
    enabledSystemsUnset,
    disabledServices,
    occupationRepeatChange: occupationRepeat.change,
    occupationRepeatCondition: occupationRepeat.condition,
    systems,
    services,
    layerGroupOptions,
  }
}

/** 개발자 콘솔 «프로젝트 구성» 저장 — ENABLED_SYSTEMS / DISABLED_SERVICES / SYSTEM_LAYER_GROUPS / 점용 자식 표 */
export function saveProjectCompose(params: {
  project?: string
  enabledSystems?: string[]
  disabledServices?: string[]
  systemLayerGroups?: Record<string, string[]>
  occupationRepeatChange?: boolean
  occupationRepeatCondition?: boolean
}): { saved: number; project: string } {
  const enabledSystems = Array.isArray(params?.enabledSystems)
    ? params.enabledSystems.map((s) => String(s ?? "").trim()).filter(Boolean)
    : null
  const disabledServices = Array.isArray(params?.disabledServices)
    ? params.disabledServices.map((s) => String(s ?? "").trim()).filter(Boolean)
    : null
  const systemLayerGroups =
    params?.systemLayerGroups && typeof params.systemLayerGroups === "object"
      ? params.systemLayerGroups
      : null
  const occupationRepeatTouched =
    typeof params?.occupationRepeatChange === "boolean" ||
    typeof params?.occupationRepeatCondition === "boolean"

  const patch: Record<string, string | null> = {}
  if (enabledSystems) {
    patch.ENABLED_SYSTEMS = enabledSystems.length > 0 ? enabledSystems.join(",") : ""
  }
  if (disabledServices) {
    patch.DISABLED_SERVICES = disabledServices.length > 0 ? disabledServices.join(",") : null
  }
  if (systemLayerGroups) {
    const serialized = serializeSystemLayerGroups(systemLayerGroups)
    patch.SYSTEM_LAYER_GROUPS = serialized || null
  }
  if (occupationRepeatTouched) {
    const serialized = serializeOccupationRepeatFeatures({
      change: params?.occupationRepeatChange === true,
      condition: params?.occupationRepeatCondition === true,
    })
    patch[OCCUPATION_REPEAT_FEATURES_ENV_KEY] = serialized || null
  }
  const project = String(params?.project ?? "").trim()
  const { saved } = patchRuntimeEnvKeys(patch, project || undefined)
  const resolved = project
    ? resolveRuntimeEnvPathFor(project).project
    : resolveRuntimeEnvPath().project
  return { saved, project: resolved }
}

function parseCsvEnvSet(...parts: (string | undefined)[]): Set<string> {
  const out = new Set<string>()
  for (const part of parts) {
    const s = (part ?? "").trim()
    if (!s) continue
    for (const item of s.split(",")) {
      const k = item.trim()
      if (k) out.add(k)
    }
  }
  return out
}

/** 이 프로젝트 시스템 목록(ENABLED·DISABLED 적용)에 ser_eng 가 있으면 shown */
export function isShowService(params?: { serEng?: string }): { shown: boolean } {
  const eng = typeof params?.serEng === "string" ? params.serEng.trim() : ""
  if (!eng) return { shown: false }
  return { shown: getProjectAvailableServiceEngSet().has(eng) }
}

/** runtime.env DISABLED_SERVICES — 현재 프로젝트에서 메뉴·권한매핑 대상에서 제외할 ser_eng */
export function getDisabledServiceEngSet(): Set<string> {
  return parseCsvEnvSet(getRuntimeEnvVars().DISABLED_SERVICES)
}

/**
 * 도로 시스템 상단 «도로망도·도로대장 켜기» 대상.
 * DISABLED_SERVICES 반영 — 영덕은 localRoadLedger(p_mroad), 표준은 roadLedger(a0020000).
 */
export function getRoadSystemDefaultLayerPrefs(_params?: unknown): {
  roadLedger: boolean
  localRoadLedger: boolean
  roadNetwork: boolean
} {
  const avail = getProjectAvailableServiceEngSet()
  return {
    roadLedger: avail.has("roadLedger"),
    localRoadLedger: avail.has("localRoadLedger"),
    roadNetwork: avail.has("roadNetwork"),
  }
}

/** getSystemList 적용 후 이 프로젝트에 노출 가능한 ser_eng (DISABLED_SERVICES 제외) */
export function getProjectAvailableServiceEngSet(): Set<string> {
  const out = new Set<string>()
  for (const sys of getSystemList().systems) {
    for (const eng of sys.serviceList ?? []) {
      const key = String(eng).trim()
      if (key) out.add(key)
    }
  }
  return out
}

function applyDisabledServicesFilter(
  systems: SystemConfigItem[],
  runtime: Record<string, string>
): SystemConfigItem[] {
  /** 프로젝트별 메뉴 강제 제외 */
  const disabled = parseCsvEnvSet(runtime.DISABLED_SERVICES)
  if (disabled.size === 0) return systems
  return systems.map((s) => ({
    ...s,
    serviceList: (s.serviceList ?? []).filter((eng) => !disabled.has(String(eng).trim())),
  }))
}

/**
 * systemList.config 전체 저장
 */
export function saveSystemList(params: { systems: SystemConfigItem[] }): { saved: number } {
  const systems = params?.systems
  if (!Array.isArray(systems)) {
    throw new Error("systems 배열이 필요합니다.")
  }

  const normalized = systems.map((s) => {
    const row: SystemConfigItem = {
      sys_key: String(s.sys_key ?? "").trim(),
      sys_kor: String(s.sys_kor ?? "").trim(),
      sys_eng: s.sys_eng != null ? String(s.sys_eng).trim() : "",
      sys_detail: s.sys_detail != null ? String(s.sys_detail).trim() : "",
      sys_img: String(s.sys_img ?? "").trim(),
      sys_idx: Number(s.sys_idx) || 0,
      sys_col: String(s.sys_col ?? "").trim(),
      sys_link: String(s.sys_link ?? "").trim(),
      serviceList: Array.isArray(s.serviceList) ? s.serviceList : [],
      layerGroupList: Array.isArray(s.layerGroupList)
        ? s.layerGroupList
        : Array.isArray((s as unknown as { layerList?: string[] }).layerList)
          ? ((s as unknown as { layerList: string[] }).layerList ?? [])
          : [],
    }
    if (s.sys_is_private === true) row.sys_is_private = true
    else if (s.sys_is_private === false) row.sys_is_private = false
    return row
  })

  const content = JSON.stringify({ sys: normalized }, null, 2)
  const systemListPath = resolveSystemListPath()
  writeFileSync(systemListPath, content, "utf-8")
  return { saved: normalized.length }
}

export type SerConfigLayerRule = {
  layer_name: string | null
  identify: string | null
  url_property?: string | null
}

export type SerRemarkItem = {
  func_type?: string | null
  func_content?: string | null
  func_desc?: string | null
}

export type SerConfigItem = {
  ser_menu: string | null
  ser_cat: string | null
  ser_kor: string | null
  ser_eng: string | null
  ser_type: string | null
  ser_work_type: string | null
  ser_is_private: boolean | null
  ser_has_contents: boolean | null
  ser_has_file: boolean | null
  ser_data_table: string | null
  ser_data_query: string | null
  ser_idx: number | null
  ser_url: string | null
  ser_is_del: boolean | null
  ser_svg: string | null
  /** 지도 식별 시 패널 열림 + 레이어별 동작 (예: open_scan) */
  ser_layers?: SerConfigLayerRule[] | null
  /** 기능 UI·설명 (보고서 엑셀용). main/extra + 내용·설명 */
  ser_remark?: SerRemarkItem[] | null
}

/**
 * serviceList.config 전체 조회 (공통 기능 목록).
 * 호출 시마다 경로를 계산하고 파일을 읽어 재시작 없이 반영됩니다.
 */
export function getServiceList(_params?: unknown): { ser: SerConfigItem[] } {
  const serviceListPath = resolveConfigPath("serviceList.config")
  try {
    const raw = readFileSync(serviceListPath, "utf-8")
    const data = JSON.parse(raw) as { ser?: SerConfigItem[] }
    const ser = Array.isArray(data.ser) ? data.ser : []
    return { ser }
  } catch (e: any) {
    throw new Error(e?.message ?? "serviceList.config 읽기 실패")
  }
}

/**
 * serviceList.config 전체 저장
 */
export function saveServiceList(params: { ser: SerConfigItem[] }): { saved: number } {
  const ser = params?.ser
  if (!Array.isArray(ser)) {
    throw new Error("ser 배열이 필요합니다.")
  }
  // UI가 ser_remark/ser_layers 를 안 보내면 기존 파일 값 유지
  const prevByEng = new Map<string, SerConfigItem>()
  try {
    const prev = getServiceList().ser
    for (const p of prev) {
      const eng = (p.ser_eng ?? "").trim()
      if (eng) prevByEng.set(eng, p)
    }
  } catch {
    /* ignore */
  }
  const normalized = ser.map((s) => {
    const eng = (s.ser_eng ?? "").trim()
    const prev = eng ? prevByEng.get(eng) : undefined
    const row: SerConfigItem = {
      ser_menu: s.ser_menu ?? null,
      ser_cat: s.ser_cat ?? null,
      ser_kor: s.ser_kor ?? null,
      ser_eng: s.ser_eng ?? null,
      ser_type: s.ser_type ?? null,
      ser_work_type: s.ser_work_type ?? null,
      ser_is_private: s.ser_is_private ?? null,
      ser_has_contents: s.ser_has_contents ?? null,
      ser_has_file: s.ser_has_file ?? null,
      ser_data_table: s.ser_data_table ?? null,
      ser_data_query: s.ser_data_query ?? null,
      ser_idx: s.ser_idx ?? null,
      ser_url: s.ser_url ?? null,
      ser_is_del: s.ser_is_del ?? null,
      ser_svg: s.ser_svg ?? prev?.ser_svg ?? null,
    }
    if (Array.isArray(s.ser_layers)) row.ser_layers = s.ser_layers
    else if (Array.isArray(prev?.ser_layers)) row.ser_layers = prev!.ser_layers
    if (s.ser_remark === null) row.ser_remark = null
    else if (Array.isArray(s.ser_remark)) {
      row.ser_remark = s.ser_remark.map((r) => ({
        func_type: r?.func_type ?? null,
        func_content: r?.func_content ?? null,
        func_desc: r?.func_desc ?? null,
      }))
    } else if (prev && "ser_remark" in prev) {
      row.ser_remark = prev.ser_remark ?? null
    }
    return row
  })
  const content = JSON.stringify({ ser: normalized }, null, 2)
  const serviceListPath = resolveConfigPath("serviceList.config")
  writeFileSync(serviceListPath, content, "utf-8")
  return { saved: normalized.length }
}

/**
 * 현재 프로젝트 ENABLED_SYSTEMS 기준 기능 목록 보고서 엑셀 (base64).
 * 시트: 시스템별 기능목록 / 기능목록별 설명
 * — 메인 포털(index: 공지·자료실·데이터요청)은 ENABLED_SYSTEMS 에 없어도 포함.
 */
export function exportFeatureListReport(_params?: unknown): {
  fileName: string
  base64: string
} {
  noStore()
  const { systems: enabled } = getSystemList()
  const systems = [...enabled]
  if (!systems.some((s) => (s.sys_key ?? "").trim() === "index")) {
    const indexSys = getSystemListAll().systems.find(
      (s) => (s.sys_key ?? "").trim() === "index"
    )
    if (indexSys) {
      const disabled = getDisabledServiceEngSet()
      systems.unshift({
        ...indexSys,
        serviceList: (indexSys.serviceList ?? []).filter(
          (eng) => !disabled.has(String(eng).trim())
        ),
      })
    }
  }
  const { ser } = getServiceList()
  const projectId = (process.env.GGNR_PROJECT ?? "").trim() || "project"
  const { buffer, fileName } = buildFeatureListReportBuffer({
    systems: systems.map((s) => ({
      sys_key: s.sys_key,
      sys_kor: s.sys_kor ?? null,
      serviceList: Array.isArray(s.serviceList) ? s.serviceList : [],
    })),
    services: ser.map((s) => ({
      ser_kor: s.ser_kor,
      ser_eng: s.ser_eng,
      ser_remark: s.ser_remark ?? null,
    })),
    projectId,
  })
  return { fileName, base64: buffer.toString("base64") }
}

/** runtime.env ENABLED_SYSTEMS 원문 (필지분석 시설 카탈로그 필터) */
export function getEnabledSystemsRaw(_params?: unknown): string {
  return (getRuntimeEnvVars().ENABLED_SYSTEMS ?? "").trim()
}

/**
 * runtime.env INDEX_CHART — 인덱스 하단 통계 카드 키.
 * 쉼표 구분. 없으면 빈 배열(통계 카드 없음). 중복 제거, 파일 순서 유지.
 */
export function getIndexChartKeys(_params?: unknown): string[] {
  const raw = (getRuntimeEnvVars().INDEX_CHART ?? "").trim()
  if (!raw) return []
  const seen = new Set<string>()
  const keys: string[] = []
  for (const part of raw.split(",")) {
    const key = part.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    keys.push(key)
  }
  return keys
}

/** 필지분석 MapCapture WMS 설정 */
export function getParcelAnalysisMapConfig(_params?: unknown): {
  geoserverUrl: string
  workspace: string
} {
  // 브라우저는 getGeoServerBase()(동일출처 프록시)를 쓰고, 서버 캡처·REST는 로컬 URL
  const geoserverUrl = getGeoServerInternalBase()
  const workspace = "ggnr"
  return { geoserverUrl, workspace }
}
