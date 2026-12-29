"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/app/shadcnComponents/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shadcnComponents/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shadcnComponents/ui/table"
import { call } from "@/lib/api"
import { loadGnmsBrowserConfig } from "@/lib/gnmsBrowserClient"

type SystemKey =
  | "KAIS"
  | "KRAS"
  | "KORPES"
  | "SEUMTEO"
  | "SAEOL"
  | "SAFETYDATA"
  | "SAFEMAP"
  | "FMS"
  | "NEXTGEN"
  | "GEOM"
  | "GNMS"

type LogRow = {
  ijl_key: number
  ijl_system: string
  ijl_started_at: string | null
  ijl_finished_at: string | null
  ijl_status: string
  ijl_message: string | null
}

type SafetydataDatasetRow = {
  id: string
  tableNameKo: string
  tableNameEn: string
  hasApiKey: boolean
}

type SafetydataDetailLogRow = {
  log_safetydata_key: number
  log_safetydata_dataset_id: string
  log_safetydata_name: string
  log_safetydata_date: string
  log_safetydata_request_date: string | null
  log_safetydata_result_code: string | null
  log_safetydata_response_code: string | null
  log_safetydata_response_msg: string | null
  log_safetydata_status: string
}

type GeomIntegrationTableRow = {
  tableName: string
  geomColumn: string
}

type GeomIntegrationColumnRow = {
  columnName: string
  dataType: string
}

type ParsedDetail = {
  table: string
  fetched: number | null
  inserted: number | null
  filteredOut: number | null
  pages: number | null
  raw: string
}

type ParsedJob = {
  phase: string
  progress: string
  dataset: string
  table: string
  metrics: string
  raw: string
}

const INTEGRATION_POLL_MS = 2000

function isOpenApiDatasetSystem(system: SystemKey): system is "SAFETYDATA" | "SAFEMAP" {
  return system === "SAFETYDATA" || system === "SAFEMAP"
}

function formatDt(v: unknown): string {
  const s = String(v ?? "")
  if (!s) return ""
  return s.replace("T", " ").replace("Z", "")
}

function formatApiError(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === "object" && e !== null) {
    const o = e as Record<string, unknown>
    const code = o.code != null ? String(o.code) : ""
    const parts = [
      typeof o.error === "string" ? o.error : "",
      typeof o.detail === "string" ? o.detail : "",
      typeof o.message === "string" ? o.message : "",
    ].filter(Boolean)
    if (parts.length) return code ? `[${code}] ${parts[0]}` : parts[0]
  }
  try {
    return JSON.stringify(e)
  } catch {
    return String(e)
  }
}

function parseNum(v: string | undefined): number | null {
  if (!v || !v.trim()) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function parseDetail(msg: string | null): ParsedDetail {
  const raw = String(msg ?? "").trim()
  if (!raw) return { table: "-", fetched: null, inserted: null, filteredOut: null, pages: null, raw: "" }
  const pick = (k: string) => raw.match(new RegExp(`${k}=([^\\s]+)`))?.[1]
  return {
    table: pick("table") ?? "-",
    fetched: parseNum(pick("fetched")),
    inserted: parseNum(pick("inserted")),
    filteredOut: parseNum(pick("filteredOut")),
    pages: parseNum(pick("pages")),
    raw,
  }
}

function parseJob(msg: string | null): ParsedJob {
  const raw = String(msg ?? "").trim()
  if (!raw) return { phase: "-", progress: "-", dataset: "-", table: "-", metrics: "-", raw: "" }
  const first = raw.split(/\r?\n/)[0]?.trim() ?? raw
  const parts = first.split("|").map((s) => s.trim())
  const phaseProgress = parts[0] ?? ""
  const dataset = parts[1] ?? "-"
  const table = parts[2] ?? "-"
  const tokens = phaseProgress.split(/\s+/).filter(Boolean)
  const phase = tokens[0] ?? "-"
  const progress = tokens.slice(1).join(" ") || "-"
  const metrics = [first.match(/fetched=\d+/)?.[0], first.match(/inserted=\d+/)?.[0], first.match(/filteredOut=\d+/)?.[0]]
    .filter(Boolean)
    .join(", ")
  return { phase, progress, dataset, table, metrics: metrics || "-", raw }
}

export function SystemIntegrationManager() {
  const systems = useMemo(
    () =>
      [
        { key: "KAIS", label: "KAIS" },
        { key: "KRAS", label: "KRAS" },
        { key: "KORPES", label: "KORPES" },
        { key: "SEUMTEO", label: "세움터" },
        // TODO(새올 연계 시): posit_code·posit_nm 확인 — posit_code=0096800 또는 posit_nm=팀장이면 공통권한 «팀장» 부여
        { key: "SAEOL", label: "새올" },
        { key: "SAFETYDATA", label: "재난안전데이터" },
        { key: "SAFEMAP", label: "생활안전정보" },
        { key: "FMS", label: "FMS" },
        { key: "NEXTGEN", label: "차세대" },
        { key: "GEOM", label: "VWORD 좌표 검색" },
        { key: "GNMS", label: "GNMS" },
      ] as const,
    []
  )

  const [active, setActive] = useState<SystemKey>("KAIS")
  const [loading, setLoading] = useState(false)
  const [logsLoading, setLogsLoading] = useState(false)
  const [detailLogsLoading, setDetailLogsLoading] = useState(false)
  const [error, setError] = useState<string>("")
  const [rows, setRows] = useState<LogRow[]>([])
  const [safetyDatasets, setSafetyDatasets] = useState<SafetydataDatasetRow[]>([])
  const [safetyDatasetsLoading, setSafetyDatasetsLoading] = useState(false)
  const [safetyDatasetId, setSafetyDatasetId] = useState<string>("__ALL__")
  const [krasTarget, setKrasTarget] = useState<string>("all")
  const [safetyDetailRows, setSafetyDetailRows] = useState<SafetydataDetailLogRow[]>([])
  const [geomTables, setGeomTables] = useState<GeomIntegrationTableRow[]>([])
  const [geomTablesLoading, setGeomTablesLoading] = useState(false)
  const [geomTableName, setGeomTableName] = useState("")
  const [geomColumns, setGeomColumns] = useState<GeomIntegrationColumnRow[]>([])
  const [geomColumnsLoading, setGeomColumnsLoading] = useState(false)
  const [geomAddressColumn, setGeomAddressColumn] = useState("")
  const [geomPlaceNameColumn, setGeomPlaceNameColumn] = useState("")
  const [gnmsDate, setGnmsDate] = useState("")
  const [gnmsBoot, setGnmsBoot] = useState<{ project: string; type: string } | null>(null)
  const [gnmsServerStatus, setGnmsServerStatus] = useState<"checking" | "ok" | "failed">("checking")
  type GnmsTab = "log" | "sgg" | "emd" | "ri" | "elevation" | "bml" | "kais_gb"
  const [gnmsTab, setGnmsTab] = useState<GnmsTab>("log")
  /** elevation·bml만 sgg geom 첨부. kais_gb는 geom 미전송 */
  const gnmsGeomTab = gnmsTab === "elevation" || gnmsTab === "bml"
  const [gnmsAdmSectC, setGnmsAdmSectC] = useState("")
  const [gnmsBjdCde, setGnmsBjdCde] = useState("")
  const [gnmsSggNm, setGnmsSggNm] = useState("")
  const [gnmsSggExists, setGnmsSggExists] = useState<boolean | null>(null)
  const [gnmsParamsLoading, setGnmsParamsLoading] = useState(false)
  const [gnmsKeyword, setGnmsKeyword] = useState("")
  /** 시군구 탭: 자동 시군구명이 없으면 키워드 직접 입력 */
  const gnmsSggNeedsKeyword = gnmsTab === "sgg" && !gnmsParamsLoading && !gnmsSggNm

  const latestJob = rows[0]
  const latestParsedJob = parseJob(latestJob?.ijl_message ?? "")
  const parsedDetails = safetyDetailRows.map((r) => ({ row: r, parsed: parseDetail(r.log_safetydata_response_msg) }))

  const fetchLogs = async (system: SystemKey, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLogsLoading(true)
    if (!opts?.silent) setError("")
    try {
      const res = await call("", "POST", {
        service: "integrationService",
        action: "listIntegrationLogs",
        params: { system, limit: system === "NEXTGEN" ? 120 : 50 },
      })
      setRows((res?.data?.rows ?? []) as LogRow[])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (!opts?.silent) setLogsLoading(false)
    }
  }

  const fetchOpenApiDatasets = async (system: "SAFETYDATA" | "SAFEMAP") => {
    setSafetyDatasetsLoading(true)
    try {
      const res = await call("", "POST", {
        service: "integrationService",
        action: system === "SAFEMAP" ? "listSafemapDatasets" : "listSafetydataDatasets",
        params: {},
      })
      setSafetyDatasets((res?.data?.rows ?? []) as SafetydataDatasetRow[])
      setSafetyDatasetId("__ALL__")
    } catch {
      setSafetyDatasets([])
    } finally {
      setSafetyDatasetsLoading(false)
    }
  }

  const fetchGeomTables = async () => {
    setGeomTablesLoading(true)
    try {
      const res = await call("", "POST", {
        service: "integrationService",
        action: "listGeomIntegrationTables",
        params: {},
      })
      const rows = (res?.data?.rows ?? []) as GeomIntegrationTableRow[]
      setGeomTables(rows)
      if (!geomTableName && rows[0]?.tableName) {
        setGeomTableName(rows[0].tableName)
      }
    } catch {
      setGeomTables([])
    } finally {
      setGeomTablesLoading(false)
    }
  }

  const fetchGeomColumns = async (tableName: string) => {
    if (!tableName) {
      setGeomColumns([])
      setGeomAddressColumn("")
      setGeomPlaceNameColumn("")
      return
    }
    setGeomColumnsLoading(true)
    try {
      const res = await call("", "POST", {
        service: "integrationService",
        action: "listGeomIntegrationColumns",
        params: { tableName },
      })
      const rows = (res?.data?.rows ?? []) as GeomIntegrationColumnRow[]
      setGeomColumns(rows)
      const textCols = rows.filter((c) =>
        /character|text|varchar|citext/i.test(c.dataType)
      )
      const addrPreferred = textCols.find((c) => /addr|adres|address|rona|position/i.test(c.columnName))
      const placePreferred = textCols.find((c) =>
        /ftn_nm|facil|place|_nm|name|title|시설|장소|rstr|reare|vt_acmdfclty|fclt_nm|inst_nm/i.test(c.columnName)
      )
      setGeomAddressColumn(addrPreferred?.columnName ?? textCols[0]?.columnName ?? "")
      setGeomPlaceNameColumn(placePreferred?.columnName ?? "")
    } catch {
      setGeomColumns([])
      setGeomAddressColumn("")
      setGeomPlaceNameColumn("")
    } finally {
      setGeomColumnsLoading(false)
    }
  }

  const fetchSafetydataDetailLogs = async (
    system: "SAFETYDATA" | "SAFEMAP",
    opts?: { silent?: boolean }
  ) => {
    if (!opts?.silent) setDetailLogsLoading(true)
    try {
      const params: Record<string, unknown> = { limit: 100 }
      if (system === "SAFEMAP") params.idPrefix = "sm-"
      else params.excludeIdPrefix = "sm-"
      const res = await call("", "POST", {
        service: "integrationService",
        action: "listSafetydataDetailLogs",
        params,
      })
      setSafetyDetailRows((res?.data?.rows ?? []) as SafetydataDetailLogRow[])
    } catch {
      setSafetyDetailRows([])
    } finally {
      if (!opts?.silent) setDetailLogsLoading(false)
    }
  }

  useEffect(() => {
    setError("")
    fetchLogs(active)
    if (isOpenApiDatasetSystem(active)) {
      fetchOpenApiDatasets(active)
      fetchSafetydataDetailLogs(active)
    }
    if (active === "GEOM") {
      void fetchGeomTables()
    }
    if (active === "GNMS") {
      let cancelled = false
      setGnmsServerStatus("checking")
      void (async () => {
        try {
          const cfg = await loadGnmsBrowserConfig()
          const base = (cfg.uploadBaseUrl ?? "").replace(/\/+$/, "")
          if (!base) throw new Error("GNMS uploadBaseUrl이 없습니다")
          const reachRes = await fetch(base, { method: "GET", cache: "no-store" })
          if (cancelled) return
          setGnmsServerStatus(reachRes.status < 500 ? "ok" : "failed")
        } catch {
          if (!cancelled) setGnmsServerStatus("failed")
        }
      })()
      void (async () => {
        try {
          const res = await call("", "POST", {
            service: "integrationService",
            action: "getGnmsLogBootContext",
            params: {},
          })
          if (cancelled) return
          setGnmsBoot({
            project: String(res?.data?.project ?? ""),
            type: String(res?.data?.type ?? ""),
          })
        } catch {
          if (!cancelled) setGnmsBoot(null)
        }
      })()
      return () => {
        cancelled = true
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  useEffect(() => {
    if (active !== "GNMS" || gnmsTab === "log") return
    let cancelled = false
    setGnmsParamsLoading(true)
    void (async () => {
      try {
        const check = await call("", "POST", {
          service: "integrationService",
          action: "checkPublicLayerSgg",
          params: {},
        })
        if (cancelled) return
        setGnmsSggExists(Boolean(check?.data?.exists))
      } catch {
        if (!cancelled) setGnmsSggExists(null)
      }
      try {
        const res = await call("", "POST", {
          service: "integrationService",
          action: "getGnmsBaseDataExportParams",
          params: { folder: "sgg" },
        })
        if (cancelled) return
        setGnmsAdmSectC(String(res?.data?.adm_sect_c ?? "").trim())
        setGnmsBjdCde(String(res?.data?.bjd_cde ?? "").trim())
        setGnmsSggNm(String(res?.data?.sgg_nm ?? "").trim())
        if (res?.data?.sggExists != null) {
          setGnmsSggExists(Boolean(res.data.sggExists))
        }
      } catch {
        if (!cancelled) {
          setGnmsAdmSectC("")
          setGnmsBjdCde("")
          setGnmsSggNm("")
        }
      } finally {
        if (!cancelled) setGnmsParamsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [active, gnmsTab])

  useEffect(() => {
    if (active !== "GEOM") return
    void fetchGeomColumns(geomTableName)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, geomTableName])

  /** 연계 실행 중에는 로그를 주기적으로 당겨와 진행 상황이 멈춰 보이지 않게 함 */
  useEffect(() => {
    if (!loading) return
    const id = window.setInterval(() => {
      void fetchLogs(active, { silent: true })
      if (isOpenApiDatasetSystem(active)) {
        void fetchSafetydataDetailLogs(active, { silent: true })
      }
    }, INTEGRATION_POLL_MS)
    return () => {
      window.clearInterval(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, active])

  const run = async () => {
    setLoading(true)
    setError("")
    try {
      if (active === "GNMS") {
        if (gnmsTab !== "log") {
          const folder = gnmsTab
          const runPromise = call("", "POST", {
            service: "integrationService",
            action: "runIntegration",
            params: { system: "GNMS", gnmsMode: "gis", folder },
          })
          await new Promise((resolve) => window.setTimeout(resolve, 250))
          await fetchLogs(active)
          const result = await runPromise
          const data = (result as { data?: Record<string, unknown> })?.data ?? result
          const ijlKey = Number((data as { ijlKey?: unknown })?.ijlKey)
          if (data && (data as { browserDownloadRequired?: boolean }).browserDownloadRequired) {
            const { downloadGnmsBaseDataZipFromBrowser } = await import("@/lib/gnmsBaseDataBrowser")
            const outFolder = String((data as { folder?: string }).folder ?? folder)
            const bjd_cde = String((data as { bjd_cde?: string }).bjd_cde ?? "")
            const admSectC = String((data as { adm_sect_c?: string }).adm_sect_c ?? gnmsAdmSectC).trim()
            const sggNm = String((data as { sgg_nm?: string }).sgg_nm ?? gnmsSggNm).trim()
            const sggKeyword =
              outFolder === "sgg" ? sggNm || gnmsKeyword.trim() : ""
            try {
              if (outFolder === "sgg" && !sggKeyword) {
                throw new Error("시군구명을 확인할 수 없습니다. 키워드를 입력하세요.")
              }
              const colAdmSe =
                outFolder === "emd" || outFolder === "ri"
                  ? admSectC || bjd_cde.replace(/0+$/, "") || bjd_cde
                  : ""
              const geom =
                outFolder === "kais_gb"
                  ? ""
                  : String((data as { geom?: string }).geom ?? "").trim()
              const downloaded = await downloadGnmsBaseDataZipFromBrowser({
                body: {
                  folder: outFolder,
                  bjd_cde,
                  keyword: sggKeyword,
                  ...(colAdmSe ? { col_adm_se: colAdmSe } : {}),
                  ...(geom ? { geom } : {}),
                },
                onLog: (line) => {
                  console.info(`[GNMS GIS] ${line}`)
                },
              })
              if (Number.isFinite(ijlKey) && ijlKey > 0) {
                await call("", "POST", {
                  service: "integrationService",
                  action: "finishGnmsGisDownload",
                  params: {
                    ijlKey,
                    ok: true,
                    folder: outFolder,
                    fileName: downloaded.fileName,
                  },
                })
              }
            } catch (e) {
              if (Number.isFinite(ijlKey) && ijlKey > 0) {
                await call("", "POST", {
                  service: "integrationService",
                  action: "finishGnmsGisDownload",
                  params: {
                    ijlKey,
                    ok: false,
                    folder: outFolder,
                    error: e instanceof Error ? e.message : String(e ?? ""),
                  },
                }).catch(() => {})
              }
              throw e
            }
          }
          await fetchLogs(active)
          return
        }

        const date = gnmsDate.trim()
        const params: Record<string, unknown> = { system: "GNMS", gnmsMode: "api" }
        if (date) params.date = date
        const runPromise = call("", "POST", {
          service: "integrationService",
          action: "runIntegration",
          params,
        })
        await new Promise((resolve) => window.setTimeout(resolve, 250))
        await fetchLogs(active)
        const result = await runPromise
        const data = (result as { data?: Record<string, unknown> })?.data ?? result
        if (data && (data as { browserUploadRequired?: boolean }).browserUploadRequired) {
          const { uploadGnmsLogsFromBrowser } = await import("@/lib/gnmsLogUploadBrowser")
          const sessionId = String((data as { sessionId?: string }).sessionId ?? "")
          const project = String((data as { project?: string }).project ?? "")
          const type = String((data as { type?: string }).type ?? "")
          const files = Array.isArray((data as { files?: unknown }).files)
            ? ((data as { files: { index: number; fileName: string; date: string; size: number }[] }).files)
            : []
          await uploadGnmsLogsFromBrowser({
            sessionId,
            project,
            type,
            files,
            onLog: (line) => {
              console.info(`[GNMS logs] ${line}`)
            },
          })
        }
        await fetchLogs(active)
        return
      }

      const params: Record<string, unknown> = { system: active, mode: "daily" }
      if (isOpenApiDatasetSystem(active)) {
        if (safetyDatasetId === "__ALL__") {
          params.runAll = true
          params.datasetId = "__ALL__"
        } else {
          params.datasetId = safetyDatasetId
        }
      }
      if (active === "KRAS") {
        params.target = krasTarget
      }
      if (active === "GEOM") {
        params.tableName = geomTableName
        if (geomAddressColumn) params.addressColumn = geomAddressColumn
        if (geomPlaceNameColumn) params.placeNameColumn = geomPlaceNameColumn
        const geomRow = geomTables.find((t) => t.tableName === geomTableName)
        if (geomRow?.geomColumn) params.geomColumn = geomRow.geomColumn
      }
      const runPromise = call("", "POST", {
        service: "integrationService",
        action: "runIntegration",
        params,
      })
      // STARTED 로그가 찍힐 시간을 조금 준 뒤 즉시 1회 동기화
      await new Promise((resolve) => window.setTimeout(resolve, 250))
      await fetchLogs(active)
      if (isOpenApiDatasetSystem(active)) await fetchSafetydataDetailLogs(active)
      await runPromise
      await fetchLogs(active)
      if (isOpenApiDatasetSystem(active)) await fetchSafetydataDetailLogs(active)
    } catch (e) {
      setError(formatApiError(e))
      await fetchLogs(active)
      if (isOpenApiDatasetSystem(active)) await fetchSafetydataDetailLogs(active)
    } finally {
      setLoading(false)
    }
  }

  const refreshOpenApiOnly = async () => {
    if (!isOpenApiDatasetSystem(active)) return
    await fetchLogs(active)
    await fetchSafetydataDetailLogs(active)
  }

  return (
    <div className="flex flex-col gap-3 overflow-hidden min-h-0 h-[calc(100vh-14rem)]">
      <div className="flex gap-2 flex-wrap">
        {systems.map((s) => (
          <Button
            key={s.key}
            type="button"
            variant={active === s.key ? "default" : "outline"}
            size="sm"
            onClick={() => setActive(s.key)}
          >
            {s.label}
          </Button>
        ))}
      </div>

      {active === "KRAS" ? (
        <div className="flex flex-col gap-2 shrink-0">
          <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>대상</span>
            <select
              className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[12rem] max-w-full"
              value={krasTarget}
              onChange={(e) => setKrasTarget(e.target.value)}
              disabled={loading}
            >
              <option value="all">전체 (목록·지적·읍면동·주제도·토지기본·소유구분)</option>
              <option value="catalog">레이어 목록</option>
              <option value="parcel">지적</option>
              <option value="boundary">읍면동</option>
              <option value="thematic">주제도</option>
              <option value="landinfo">토지기본정보</option>
              <option value="owngbn">소유구분</option>
            </select>
          </label>
        </div>
      ) : null}

      {isOpenApiDatasetSystem(active) ? (
        <div className="flex flex-col gap-2 shrink-0">
          <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>데이터셋</span>
            <select
              className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[12rem] max-w-full"
              value={safetyDatasetId}
              onChange={(e) => setSafetyDatasetId(e.target.value)}
              disabled={safetyDatasetsLoading}
            >
              <option value="__ALL__">전체 (API 키가 있는 항목만 순차 실행)</option>
              {safetyDatasets.map((d) => (
                <option key={d.id} value={d.id} disabled={!d.hasApiKey}>
                  {d.tableNameKo} ({d.id}){d.hasApiKey ? "" : " — 키 없음"}
                </option>
              ))}
            </select>
            {safetyDatasetsLoading ? <span className="text-xs">목록 불러오는 중…</span> : null}
          </label>
        </div>
      ) : null}

      {active === "GNMS" ? (
        <div className="flex flex-col gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {(
              [
                { id: "log", label: "로그" },
                { id: "sgg", label: "시군구" },
                { id: "emd", label: "읍면동" },
                { id: "ri", label: "리" },
                { id: "elevation", label: "등고선" },
                { id: "bml", label: "도엽" },
                { id: "kais_gb", label: "KAIS 기초(경북)" },
              ] as const
            ).map((opt) => (
              <label key={opt.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="gnmsTab"
                  checked={gnmsTab === opt.id}
                  onChange={() => setGnmsTab(opt.id)}
                  disabled={loading}
                />
                {opt.label}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">GNMS 서버 상태</span>
            <span
              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                gnmsServerStatus === "checking"
                  ? "animate-pulse bg-amber-500"
                  : gnmsServerStatus === "ok"
                    ? "bg-green-500"
                    : "bg-red-500"
              }`}
              title={
                gnmsServerStatus === "checking"
                  ? "확인 중"
                  : gnmsServerStatus === "ok"
                    ? "OK"
                    : "FAILED"
              }
            />
            <span
              className={
                gnmsServerStatus === "ok"
                  ? "font-medium text-green-600 dark:text-green-400"
                  : gnmsServerStatus === "failed"
                    ? "font-medium text-red-600 dark:text-red-400"
                    : "text-muted-foreground"
              }
            >
              {gnmsServerStatus === "checking"
                ? "확인 중"
                : gnmsServerStatus === "ok"
                  ? "OK"
                  : "FAILED"}
            </span>
          </div>
          {gnmsTab === "log" ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">
                project / type (기동 인자):{" "}
                <span className="font-medium text-foreground">
                  {gnmsBoot ? `${gnmsBoot.project} / ${gnmsBoot.type}` : "불러오는 중…"}
                </span>
              </p>
              <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
                <span>date</span>
                <input
                  type="date"
                  className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[12rem] max-w-full"
                  value={gnmsDate}
                  onChange={(e) => setGnmsDate(e.target.value)}
                  disabled={loading}
                  title="date"
                />
                <button
                  type="button"
                  className="cursor-pointer text-xs text-primary underline"
                  title="전체"
                  disabled={loading}
                  onClick={() => setGnmsDate("")}
                >
                  전체
                </button>
                <span className="text-xs text-muted-foreground">
                  비우면 C:\logs + backup 전체 → GNMS · 지정 시 해당 날짜만
                </span>
              </label>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                시군구코드{" "}
                {gnmsParamsLoading
                  ? "조회 중…"
                  : gnmsAdmSectC || gnmsBjdCde
                    ? `${gnmsAdmSectC || "-"}${gnmsBjdCde ? ` → ${gnmsBjdCde}` : ""}`
                    : "없음"}
                {gnmsTab === "sgg" && gnmsSggNm ? ` · keyword=${gnmsSggNm}` : ""}
                {(gnmsTab === "emd" || gnmsTab === "ri") && gnmsAdmSectC
                  ? ` · col_adm_se=${gnmsAdmSectC}`
                  : ""}
                {gnmsGeomTab
                  ? gnmsSggExists === false
                    ? " · 시군구(sgg) 필요"
                    : " · 시군구 경계(geom)로 요청"
                  : ""}
              </p>
              {gnmsGeomTab && gnmsSggExists === false ? (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  시군구(sgg) 테이블이 없어 {gnmsTab === "bml" ? "도엽" : "등고선"}을 받을 수 없습니다. 행정경계를 먼저 준비하세요.
                </p>
              ) : null}
              {gnmsSggNeedsKeyword ? (
                <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
                  <span>키워드</span>
                  <input
                    type="text"
                    className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[16rem] max-w-full"
                    value={gnmsKeyword}
                    onChange={(e) => setGnmsKeyword(e.target.value)}
                    disabled={loading}
                    placeholder="시군구명 입력"
                    title="키워드"
                  />
                  <span className="text-xs text-amber-700 dark:text-amber-400">
                    {gnmsSggExists === false
                      ? "시군구(sgg) 테이블이 없어 시군구명을 직접 입력하세요. 요청 keyword로 전송됩니다."
                      : "시군구코드를 확인할 수 없습니다. 시군구명을 입력하면 키워드 검색으로 요청합니다."}
                  </span>
                </label>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {active === "GEOM" ? (
        <div className="flex flex-col gap-2 shrink-0">
          <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>테이블</span>
            <select
              className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[12rem] max-w-full"
              value={geomTableName}
              onChange={(e) => setGeomTableName(e.target.value)}
              disabled={geomTablesLoading || loading}
            >
              {geomTables.map((t) => (
                <option key={t.tableName} value={t.tableName}>
                  layer.{t.tableName}
                </option>
              ))}
            </select>
            {geomTablesLoading ? <span className="text-xs">목록 불러오는 중…</span> : null}
          </label>
          <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>주소 컬럼</span>
            <select
              className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[12rem] max-w-full"
              value={geomAddressColumn}
              onChange={(e) => setGeomAddressColumn(e.target.value)}
              disabled={geomColumnsLoading || loading || !geomTableName}
            >
              <option value="">(사용 안 함)</option>
              {geomColumns.map((c) => (
                <option key={c.columnName} value={c.columnName}>
                  {c.columnName} ({c.dataType})
                </option>
              ))}
            </select>
            {geomColumnsLoading ? <span className="text-xs">컬럼 불러오는 중…</span> : null}
          </label>
          <label className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>장소명 컬럼</span>
            <select
              className="border rounded-md px-2 py-1.5 text-sm bg-background min-w-[12rem] max-w-full"
              value={geomPlaceNameColumn}
              onChange={(e) => setGeomPlaceNameColumn(e.target.value)}
              disabled={geomColumnsLoading || loading || !geomTableName}
            >
              <option value="">(사용 안 함)</option>
              {geomColumns.map((c) => (
                <option key={`place-${c.columnName}`} value={c.columnName}>
                  {c.columnName} ({c.dataType})
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">주소 실패 시 VWorld 장소(searchPlace) 검색</span>
          </label>
        </div>
      ) : null}

      <Card className="shrink-0">
        <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 flex-nowrap">
          <CardTitle className="text-base min-w-0 truncate">시스템 연계 - {active}</CardTitle>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              className="min-w-[5.5rem]"
              onClick={run}
              disabled={
                loading ||
                (active === "GEOM" &&
                  (!geomTableName || (!geomAddressColumn && !geomPlaceNameColumn)))
              }
            >
              {loading ? "연계 중…" : "연계 시작"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-w-[5.5rem]"
              onClick={() => (isOpenApiDatasetSystem(active) ? refreshOpenApiOnly() : fetchLogs(active))}
              disabled={logsLoading || (isOpenApiDatasetSystem(active) && detailLogsLoading)}
            >
              {logsLoading || (isOpenApiDatasetSystem(active) && detailLogsLoading) ? "새로고침…" : "새로고침"}
            </Button>
          </div>
        </CardHeader>
        {error ? (
          <CardContent className="pt-0">
            <p className="text-sm text-red-600 whitespace-pre-wrap break-all">{error}</p>
          </CardContent>
        ) : null}
      </Card>

      {!isOpenApiDatasetSystem(active) ? (
        <Card className="min-h-0 flex flex-col">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">실행 로그</CardTitle>
          </CardHeader>
          <CardContent className="min-h-0 overflow-y-scroll overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>키</TableHead>
                  <TableHead>상태</TableHead>
                  <TableHead>시작</TableHead>
                  <TableHead>종료</TableHead>
                  <TableHead>메시지</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-muted-foreground">
                      {logsLoading ? "불러오는 중…" : "로그가 없습니다."}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow key={r.ijl_key}>
                      <TableCell>{r.ijl_key}</TableCell>
                      <TableCell>{r.ijl_status}</TableCell>
                      <TableCell>{formatDt(r.ijl_started_at)}</TableCell>
                      <TableCell>{formatDt(r.ijl_finished_at)}</TableCell>
                      <TableCell className="whitespace-pre-wrap break-all">{r.ijl_message ?? ""}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="shrink-0">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">현재 진행 상태</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {latestJob ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                  <div className="rounded border px-3 py-2">
                    <div className="text-xs text-muted-foreground">상태</div>
                    <div className="font-semibold">{latestJob.ijl_status}</div>
                  </div>
                  <div className="rounded border px-3 py-2">
                    <div className="text-xs text-muted-foreground">진행</div>
                    <div className="font-semibold">{latestParsedJob.progress}</div>
                  </div>
                  <div className="rounded border px-3 py-2">
                    <div className="text-xs text-muted-foreground">데이터셋</div>
                    <div className="font-semibold">{latestParsedJob.dataset}</div>
                  </div>
                  <div className="rounded border px-3 py-2">
                    <div className="text-xs text-muted-foreground">대상 테이블</div>
                    <div className="font-semibold break-all">{latestParsedJob.table}</div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">실행 이력이 없습니다.</p>
              )}
            </CardContent>
          </Card>

          <div className="min-h-0 flex-1 flex flex-row gap-3">
            <Card className="min-h-0 min-w-0 flex-1 flex flex-col">
              <CardHeader className="pb-2 shrink-0">
                <CardTitle className="text-base">실행 로그 (integration_job_log)</CardTitle>
              </CardHeader>
              <CardContent className="min-h-0 flex-1 overflow-y-scroll overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>시작시각</TableHead>
                      <TableHead>상태</TableHead>
                      <TableHead>진행</TableHead>
                      <TableHead>데이터셋</TableHead>
                      <TableHead>대상테이블</TableHead>
                      <TableHead>건수요약</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-muted-foreground">
                          {logsLoading ? "불러오는 중…" : "로그가 없습니다."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      rows.map((r) => {
                        const p = parseJob(r.ijl_message)
                        return (
                          <TableRow key={r.ijl_key}>
                            <TableCell className="whitespace-nowrap">{formatDt(r.ijl_started_at)}</TableCell>
                            <TableCell>{r.ijl_status}</TableCell>
                            <TableCell className="whitespace-nowrap">{p.progress}</TableCell>
                            <TableCell className="whitespace-nowrap">{p.dataset}</TableCell>
                            <TableCell className="whitespace-nowrap">{p.table}</TableCell>
                            <TableCell className="whitespace-nowrap">{p.metrics}</TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="min-h-0 min-w-0 flex-1 flex flex-col">
              <CardHeader className="pb-2 shrink-0">
                <CardTitle className="text-base">데이터셋 결과 (log_safetydata)</CardTitle>
              </CardHeader>
              <CardContent className="min-h-0 flex-1 overflow-y-scroll overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>요청시각</TableHead>
                      <TableHead>데이터셋</TableHead>
                      <TableHead>상태</TableHead>
                      <TableHead>대상테이블</TableHead>
                      <TableHead className="text-right">가져옴</TableHead>
                      <TableHead className="text-right">적재</TableHead>
                      <TableHead className="text-right">필터제외</TableHead>
                      <TableHead className="text-right">페이지</TableHead>
                      <TableHead>메시지</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parsedDetails.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="text-muted-foreground">
                          {detailLogsLoading ? "불러오는 중…" : "상세 로그가 없습니다."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      parsedDetails.map(({ row, parsed }) => (
                        <TableRow key={row.log_safetydata_key}>
                          <TableCell className="whitespace-nowrap">{formatDt(row.log_safetydata_request_date)}</TableCell>
                          <TableCell className="whitespace-nowrap">{row.log_safetydata_dataset_id}</TableCell>
                          <TableCell>{row.log_safetydata_status}</TableCell>
                          <TableCell className="whitespace-nowrap">{parsed.table}</TableCell>
                          <TableCell className="text-right tabular-nums">{parsed.fetched ?? "-"}</TableCell>
                          <TableCell className="text-right tabular-nums">{parsed.inserted ?? "-"}</TableCell>
                          <TableCell className="text-right tabular-nums">{parsed.filteredOut ?? "-"}</TableCell>
                          <TableCell className="text-right tabular-nums">{parsed.pages ?? "-"}</TableCell>
                          <TableCell className="whitespace-normal break-all max-w-[24rem]">{parsed.raw}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
