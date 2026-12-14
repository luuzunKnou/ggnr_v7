"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { getLegendUrl } from "../../../_mapComponents/hooks/useFeatureIdentify";
import {
  isRoadLedgerDocGroupActive,
  isRoadLedgerDrawingGroup,
  ROAD_LEDGER_DOC_LIST_GROUP_LABELS,
  ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN,
  type RoadLedgerDocButtonKey,
} from "./roadLedgerDocLayerMap";
import { RoadLedgerDrawingSection } from "./RoadLedgerDrawingSection";
import { pickRoadLedgerField, pickRoadLedgerOgcFid } from "./roadLedgerFormat";
import {
  loadRoadLedgerDefineDisplayBundle,
  resolveRoadLedgerDefineFieldMeta,
  roadLedgerFieldLabelByName,
  type RoadLedgerDefineDisplayBundle,
} from "./roadLedgerDefineDisplay";
import { resolveRoadLedgerFieldLabel } from "./roadLedgerDefineFieldLabels";
import {
  formatRoadLedgerFacilityCellValue,
  getRoadLedgerFacilityColumnKeys,
} from "./roadLedgerTableDisplayFields";

/** 시설 테이블당 목록에서 먼저 보여 줄 행 수 — 이후 더보기로 전체 */
const FACILITY_LIST_PREVIEW_ROWS = 5;
/** 더보기(전체 행) 시 테이블 영역 최대 높이 — 패널 전체가 무한히 늘어나지 않도록 */
const FACILITY_LIST_EXPANDED_MAX_H = "max-h-64";

function facilityTableExpandKey(groupKey: string, defineTableName: string): string {
  return `${groupKey}::${defineTableName}`;
}

/** 미리보기 행 기준 열 비율 — 더보기(말줄임) 시에만 적용해 접힌 열 비율에 맞춤 */
function facilityColumnWidthPercents(
  columnKeys: string[],
  rows: Record<string, unknown>[],
  bundle?: RoadLedgerDefineDisplayBundle | null
): number[] {
  const sample = rows.slice(0, FACILITY_LIST_PREVIEW_ROWS);
  const weights = columnKeys.map((col) => {
    let maxLen = Math.max(col.length, 1);
    const meta = resolveRoadLedgerDefineFieldMeta(bundle, col);
    for (const r of sample) {
      maxLen = Math.max(maxLen, formatRoadLedgerFacilityCellValue(col, r, meta).length);
    }
    return maxLen;
  });
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => (w / sum) * 100);
}

type FacilitySection = {
  groupKey: string;
  tables: {
    defineTableName: string;
    title: string;
    rows: Record<string, unknown>[];
    total: number;
    error?: string;
  }[];
};

function str(v: unknown): string {
  if (v == null) return "";
  return String(v).trim();
}

type Props = {
  row: Record<string, unknown>;
  visibleLayerNames: Set<string>;
  /** DB에 존재하는 define 레이어만 포함한 그룹별 id 목록 */
  getLayersForGroup: (key: RoadLedgerDocButtonKey) => string[];
  /** 도면 상세를 속성정보·목록 위에 덮어 그릴 영역 */
  overlayHost?: HTMLElement | null;
};

export function RoadLedgerFacilityListSection({
  row,
  visibleLayerNames,
  getLayersForGroup,
  overlayHost = null,
}: Props) {
  const mapContext = useMapContext();
  const visibleLayerKey = useMemo(
    () => JSON.stringify([...visibleLayerNames].sort()),
    [visibleLayerNames]
  );

  const activeFacilityGroups = useMemo(() => {
    let names: string[] = [];
    try {
      names = JSON.parse(visibleLayerKey) as string[];
    } catch {
      names = [];
    }
    const vis = new Set(names);
    return ROAD_LEDGER_DOC_LIST_GROUP_LABELS.filter((g) =>
      isRoadLedgerDocGroupActive(vis, getLayersForGroup(g))
    );
  }, [visibleLayerKey, getLayersForGroup]);

  const rdid = str(pickRoadLedgerField(row, "rdid"));
  const hasRdidForFacilityList = rdid.length >= ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sections, setSections] = useState<FacilitySection[]>([]);
  const [loadingFacilityRowKey, setLoadingFacilityRowKey] = useState<string | null>(null);
  const [expandedFacilityTableKeys, setExpandedFacilityTableKeys] = useState<Set<string>>(
    () => new Set()
  );
  /** defineTableName(소문자) → 필드·CODE 번들 */
  const [displayByTable, setDisplayByTable] = useState<
    Record<string, RoadLedgerDefineDisplayBundle>
  >({});

  const handleFacilityRowClick = useCallback(
    async (
      defineTableName: string,
      tableTitle: string,
      facilityRow: Record<string, unknown>,
      inline = false
    ) => {
      const ogcRaw = pickRoadLedgerField(facilityRow, "ogc_fid");
      const ogc = typeof ogcRaw === "string" ? parseInt(ogcRaw, 10) : Number(ogcRaw);
      if (!mapContext?.setRoadLedgerFacilityModal || !Number.isFinite(ogc) || ogc <= 0) return;
      const rowKey = `${defineTableName}:${ogc}`;
      setLoadingFacilityRowKey(rowKey);
      try {
        const res = await call("", "POST", {
          service: "roadLedgerService",
          action: "getRoadLedgerFacilityFeatureByOgcFid",
          params: { defineTableName, ogcFid: ogc },
        });
        const data = res?.data ?? res;
        const fullRow = data?.row as Record<string, unknown> | null | undefined;
        const kor = String(data?.defineTableKorName ?? "").trim();
        if (fullRow && typeof fullRow === "object") {
          mapContext.setRoadLedgerFacilityModal({
            row: fullRow,
            defineTableName,
            defineTableTitle: kor || tableTitle,
            pickFromMap: false,
            inline,
          });
        }
      } catch {
        // 상세 모달만 생략
      } finally {
        setLoadingFacilityRowKey(null);
      }
    },
    [mapContext]
  );

  const activeGroupsKey = useMemo(() => activeFacilityGroups.join("|"), [activeFacilityGroups]);

  const [selectedTabKey, setSelectedTabKey] = useState<RoadLedgerDocButtonKey | null>(null);

  useEffect(() => {
    setExpandedFacilityTableKeys(new Set());
  }, [selectedTabKey, activeGroupsKey, rdid]);

  const prevActiveFacilityGroupsRef = useRef<readonly RoadLedgerDocButtonKey[]>([]);

  useEffect(() => {
    const prev = prevActiveFacilityGroupsRef.current;
    const prevSet = new Set(prev);
    const added = activeFacilityGroups.filter((g) => !prevSet.has(g));

    if (activeFacilityGroups.length === 0) {
      setSelectedTabKey(null);
      prevActiveFacilityGroupsRef.current = activeFacilityGroups;
      return;
    }

    /** 상단 시설 버튼으로 레이어를 켜서 탭이 하나 새로 생긴 경우 → 그 탭 활성화 */
    if (added.length === 1) {
      setSelectedTabKey(added[0]!);
      prevActiveFacilityGroupsRef.current = activeFacilityGroups;
      return;
    }

    setSelectedTabKey((prevKey) =>
      prevKey && activeFacilityGroups.includes(prevKey) ? prevKey : activeFacilityGroups[0]!
    );
    prevActiveFacilityGroupsRef.current = activeFacilityGroups;
  }, [activeGroupsKey, activeFacilityGroups]);

  useEffect(() => {
    if (activeFacilityGroups.length === 0) {
      setSections([]);
      setError(null);
      setLoading(false);
      return;
    }
    if (!hasRdidForFacilityList) {
      setSections([]);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    call("", "POST", {
      service: "roadLedgerService",
      action: "getRoadLedgerFacilityFilteredLists",
      params: {
        rdid,
        activeFacilityGroups,
      },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const err = typeof data?.error === "string" ? data.error : null;
        const secs = Array.isArray(data?.sections) ? (data.sections as FacilitySection[]) : [];
        setSections(secs);
        setError(err);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setSections([]);
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rdid, hasRdidForFacilityList, activeGroupsKey, activeFacilityGroups]);

  useEffect(() => {
    const tables = [
      ...new Set(
        sections.flatMap((s) =>
          s.tables.map((t) => String(t.defineTableName ?? "").trim().toLowerCase()).filter(Boolean)
        )
      ),
    ];
    if (tables.length === 0) {
      setDisplayByTable({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      tables.map(async (tn) => {
        const bundle = await loadRoadLedgerDefineDisplayBundle(tn);
        return [tn, bundle] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, RoadLedgerDefineDisplayBundle> = {};
      for (const [tn, bundle] of entries) next[tn] = bundle;
      setDisplayByTable(next);
    });
    return () => {
      cancelled = true;
    };
  }, [sections]);

  const selectedSection = useMemo(
    () => (selectedTabKey ? sections.find((s) => s.groupKey === selectedTabKey) : undefined),
    [sections, selectedTabKey]
  );

  const facilityModal = mapContext?.roadLedgerFacilityModal ?? null;
  const modalTableLc = facilityModal?.defineTableName
    ? String(facilityModal.defineTableName).trim().toLowerCase()
    : null;
  const modalOgc = facilityModal ? pickRoadLedgerOgcFid(facilityModal.row) : null;
  const setFacilityModal = mapContext?.setRoadLedgerFacilityModal;

  /** 도면 구분: 패널 안 상세로 표시하는 선택(목록·지도 클릭 공통) */
  const inlineDrawing = facilityModal?.inline ? facilityModal : null;
  const inlineDrawingGroup = useMemo(() => {
    if (!modalTableLc || !facilityModal?.inline) return null;
    return (
      activeFacilityGroups.find(
        (g) =>
          isRoadLedgerDrawingGroup(g) &&
          getLayersForGroup(g).some((id) => id.toLowerCase() === modalTableLc)
      ) ?? null
    );
  }, [modalTableLc, facilityModal?.inline, activeFacilityGroups, getLayersForGroup]);

  /** 지도에서 도면을 고른 경우 해당 도면 탭으로 전환 */
  const inlineDrawingKey = inlineDrawing ? `${modalTableLc}:${modalOgc ?? ""}` : null;
  const [appliedInlineDrawingKey, setAppliedInlineDrawingKey] = useState<string | null>(null);
  if (inlineDrawingKey !== appliedInlineDrawingKey) {
    setAppliedInlineDrawingKey(inlineDrawingKey);
    if (inlineDrawingGroup) setSelectedTabKey(inlineDrawingGroup);
  }

  /** 도면 버튼을 꺼서 탭이 사라지면 선택·강조 해제 */
  useEffect(() => {
    if (inlineDrawing && !inlineDrawingGroup) setFacilityModal?.(null);
  }, [inlineDrawing, inlineDrawingGroup, setFacilityModal]);

  if (activeFacilityGroups.length === 0) {
    return (
      <div className="mt-3 border-t border-border pt-3">
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          도면(매설물도·종평면도·용지도)이나 주요시설~기타시설 구분을 켜면, 하위 목록이 여기에 표시됩니다.
        </p>
      </div>
    );
  }

  if (!hasRdidForFacilityList) {
    return (
      <div className="mt-3 border-t border-border pt-3">
        <p className="text-[11px] text-chart-4">
          RDID가 없거나 {ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN}자 미만이면 시설 목록을 불러올 수 없습니다.
          (레이어 3자 제외 4~19번째·16자로 조인)
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-1 flex-col border-t border-border pt-3">
      <div className="flex flex-1 flex-col gap-0">
        <div
          className="-mx-0 flex flex-nowrap gap-0 overflow-x-auto border-b border-border scrollbar-hide"
          role="tablist"
          aria-label="시설 구분"
        >
          {activeFacilityGroups.map((key) => {
            const isSel = selectedTabKey === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={isSel}
                onClick={() => {
                  setSelectedTabKey(key);
                  if (inlineDrawingGroup && key !== inlineDrawingGroup) setFacilityModal?.(null);
                }}
                className={cn(
                  "relative min-w-0 shrink-0 truncate whitespace-nowrap border px-2.5 py-1.5 text-center text-[11px] font-medium transition-colors",
                  isSel
                    ? "z-[1] -mb-px border-border border-b-background bg-background font-semibold text-primary"
                    : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {key}
              </button>
            );
          })}
        </div>

        <div
          className="flex min-h-[4rem] flex-1 flex-col border border-t-0 border-border bg-background p-1"
          role="tabpanel"
        >
          {loading ? (
            <p className="px-2 text-[11px] text-muted-foreground">불러오는 중…</p>
          ) : error ? (
            <p className="px-2 text-[11px] text-destructive">{error}</p>
          ) : !selectedTabKey ? (
            <p className="px-2 text-[11px] text-muted-foreground">구분을 선택해 주세요.</p>
          ) : !selectedSection || selectedSection.tables.length === 0 ? (
            <p className="px-2 text-[11px] text-muted-foreground">해당 구분에 표시할 시설 데이터가 없습니다.</p>
          ) : isRoadLedgerDrawingGroup(selectedSection.groupKey) ? (
            <div className="flex flex-1 flex-col gap-2">
              {selectedSection.tables.map((t) => {
                const tableLc = String(t.defineTableName).trim().toLowerCase();
                const busyPrefix = `${t.defineTableName}:`;
                const busyOgc = loadingFacilityRowKey?.startsWith(busyPrefix)
                  ? Number(loadingFacilityRowKey.slice(busyPrefix.length))
                  : null;
                return (
                  <RoadLedgerDrawingSection
                    key={`${selectedSection.groupKey}-${t.defineTableName}`}
                    table={t}
                    overlayHost={overlayHost}
                    selectedRow={inlineDrawing && modalTableLc === tableLc ? inlineDrawing.row : null}
                    busyOgcFid={busyOgc != null && Number.isFinite(busyOgc) ? busyOgc : null}
                    onSelect={(r) => void handleFacilityRowClick(t.defineTableName, t.title, r, true)}
                    onBack={() => setFacilityModal?.(null)}
                  />
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {selectedSection.tables.map((t) => {
                const tableLc = String(t.defineTableName).trim().toLowerCase();
                const tableBundle = displayByTable[tableLc] ?? null;
                const tableLabels = roadLedgerFieldLabelByName(tableBundle?.fields);
                const columnKeys =
                  t.rows.length > 0 ? getRoadLedgerFacilityColumnKeys(t.defineTableName, t.rows[0]!) : [];
                const colWidthPercents =
                  columnKeys.length > 0
                    ? facilityColumnWidthPercents(columnKeys, t.rows, tableBundle)
                    : [];
                const tableExpandKey = facilityTableExpandKey(
                  selectedSection.groupKey,
                  t.defineTableName
                );
                const tableExpanded = expandedFacilityTableKeys.has(tableExpandKey);
                const displayRows = tableExpanded
                  ? t.rows
                  : t.rows.slice(0, FACILITY_LIST_PREVIEW_ROWS);
                const moreRowCount = Math.max(0, t.rows.length - FACILITY_LIST_PREVIEW_ROWS);
                return (
                  <div
                    key={`${selectedSection.groupKey}-${t.defineTableName}`}
                    className="overflow-hidden rounded border border-border bg-background"
                  >
                    <div className="flex min-w-0 items-center gap-1.5 border-b border-border bg-muted/50 px-2 py-1.5">
                      <img
                        src={getLegendUrl(t.defineTableName)}
                        alt=""
                        width={20}
                        height={20}
                        className="h-5 w-5 shrink-0 object-contain"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                      <span className="min-w-0 truncate text-[11px] font-medium text-foreground">{t.title}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {t.defineTableName}
                        {typeof t.total === "number" ? ` · ${t.total}건` : ""}
                      </span>
                    </div>
                    {t.error ? (
                      <div className="px-2 py-1.5 text-[11px] text-destructive">{t.error}</div>
                    ) : columnKeys.length === 0 ? (
                      <p className="px-2 py-1.5 text-[11px] text-muted-foreground">표시할 속성이 없습니다.</p>
                    ) : (
                      <>
                        <div
                          className={cn(
                            "min-w-0 w-full overflow-x-hidden",
                            tableExpanded && `${FACILITY_LIST_EXPANDED_MAX_H} overflow-y-auto overscroll-contain`,
                          )}
                        >
                        <table
                          className={cn(
                            "border-collapse text-left text-[10px] text-foreground/90",
                            tableExpanded ? "w-full table-fixed" : "w-max min-w-full",
                          )}
                        >
                          {tableExpanded ? (
                            <colgroup>
                              {columnKeys.map((col, i) => (
                                <col
                                  key={col}
                                  style={{ width: `${colWidthPercents[i] ?? 0}%` }}
                                />
                              ))}
                            </colgroup>
                          ) : null}
                          <thead className={tableExpanded ? "sticky top-0 z-[1]" : undefined}>
                            <tr className="border-b border-border bg-muted">
                              {columnKeys.map((col) => {
                                const kor = resolveRoadLedgerFieldLabel(tableLabels, col);
                                return (
                                  <th
                                    key={col}
                                    scope="col"
                                    title={tableExpanded ? kor : undefined}
                                    className={cn(
                                      "px-1.5 py-1 text-left align-middle font-medium leading-tight text-foreground/90",
                                      tableExpanded
                                        ? "min-w-0 truncate"
                                        : "whitespace-nowrap",
                                    )}
                                  >
                                    {kor}
                                  </th>
                                );
                              })}
                            </tr>
                          </thead>
                          <tbody>
                          {displayRows.map((r, rowIdx) => {
                            const ogcRaw = pickRoadLedgerField(r, "ogc_fid");
                            const ogcNum =
                              typeof ogcRaw === "string" ? parseInt(ogcRaw, 10) : Number(ogcRaw);
                            const rowKey =
                              Number.isFinite(ogcNum) && ogcNum > 0
                                ? `${t.defineTableName}:${ogcNum}`
                                : `${t.defineTableName}:i${rowIdx}`;
                            const rowBusy = loadingFacilityRowKey === rowKey;
                            const isModalRow =
                              modalTableLc != null &&
                              modalOgc != null &&
                              modalOgc > 0 &&
                              Number.isFinite(ogcNum) &&
                              ogcNum > 0 &&
                              modalTableLc === tableLc &&
                              modalOgc === Math.floor(ogcNum);
                            return (
                            <tr
                              key={rowKey}
                              role="button"
                              tabIndex={0}
                              className={cn(
                                "cursor-pointer border-b border-border align-middle transition-colors hover:bg-primary/5",
                                !isModalRow && rowIdx % 2 === 1 && "bg-muted/40",
                                isModalRow &&
                                  "bg-primary/[0.12] ring-1 ring-inset ring-primary/25 hover:bg-primary/[0.16]",
                                rowBusy && "pointer-events-none opacity-60",
                              )}
                              onClick={() => void handleFacilityRowClick(t.defineTableName, t.title, r)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  void handleFacilityRowClick(t.defineTableName, t.title, r);
                                }
                              }}
                            >
                                {columnKeys.map((col) => {
                                  const cellText = formatRoadLedgerFacilityCellValue(
                                    col,
                                    r,
                                    resolveRoadLedgerDefineFieldMeta(tableBundle, col)
                                  );
                                  return (
                                  <td
                                    key={col}
                                    title={
                                      tableExpanded && cellText !== "—"
                                        ? cellText
                                        : undefined
                                    }
                                    className={cn(
                                      "px-1.5 py-1",
                                      tableExpanded
                                        ? "min-w-0 truncate"
                                        : "whitespace-nowrap",
                                    )}
                                  >
                                    {cellText}
                                  </td>
                                  );
                                })}
                            </tr>
                            );
                          })}
                          </tbody>
                        </table>
                        </div>
                        {moreRowCount > 0 && (
                          <div className="flex justify-center border-t border-border bg-muted/50 px-2 py-1.5">
                            <button
                              type="button"
                              className="text-[11px] font-medium text-primary hover:underline"
                              onClick={() => {
                                setExpandedFacilityTableKeys((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(tableExpandKey)) next.delete(tableExpandKey);
                                  else next.add(tableExpandKey);
                                  return next;
                                });
                              }}
                            >
                              {tableExpanded
                                ? "접기"
                                : `더보기 (${moreRowCount}건)`}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
