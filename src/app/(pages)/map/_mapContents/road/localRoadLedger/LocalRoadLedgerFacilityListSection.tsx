"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { getLegendUrl } from "../../../_mapComponents/hooks/useFeatureIdentify";
import {
  fetchRoadLedgerDefineFieldLabels,
  resolveRoadLedgerFieldLabel,
} from "../roadLedger/roadLedgerDefineFieldLabels";
import {
  isLocalRoadLedgerDocGroupActive,
  LOCAL_ROAD_LEDGER_FACILITY_GROUPS,
  type LocalRoadLedgerFacilityGroupKey,
} from "./localRoadLedgerConfig";
import {
  formatLocalRoadLedgerFacilityCellValue,
  getLocalRoadLedgerFacilityColumnKeys,
  pickLocalRoadLedgerField,
  pickLocalRoadLedgerGid,
} from "./localRoadLedgerFormat";

const FACILITY_LIST_PREVIEW_ROWS = 5;
const FACILITY_LIST_EXPANDED_MAX_H = "max-h-64";

function facilityTableExpandKey(groupKey: string, tableName: string): string {
  return `${groupKey}::${tableName}`;
}

function facilityColumnWidthPercents(
  columnKeys: string[],
  rows: Record<string, unknown>[]
): number[] {
  const sample = rows.slice(0, FACILITY_LIST_PREVIEW_ROWS);
  const weights = columnKeys.map((col) => {
    let maxLen = Math.max(col.length, 1);
    for (const r of sample) {
      maxLen = Math.max(maxLen, formatLocalRoadLedgerFacilityCellValue(col, r).length);
    }
    return maxLen;
  });
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => (w / sum) * 100);
}

type FacilitySection = {
  groupKey: string;
  tables: {
    tableName: string;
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
  getLayersForGroup: (key: LocalRoadLedgerFacilityGroupKey) => string[];
};

export function LocalRoadLedgerFacilityListSection({
  row,
  visibleLayerNames,
  getLayersForGroup,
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
    return LOCAL_ROAD_LEDGER_FACILITY_GROUPS.filter((g) =>
      isLocalRoadLedgerDocGroupActive(vis, getLayersForGroup(g))
    );
  }, [visibleLayerKey, getLayersForGroup]);

  const rNo = str(pickLocalRoadLedgerField(row, "r_no"));
  const gNo = str(pickLocalRoadLedgerField(row, "g_no"));
  const hasRoute = Boolean(rNo && gNo);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sections, setSections] = useState<FacilitySection[]>([]);
  const [loadingFacilityRowKey, setLoadingFacilityRowKey] = useState<string | null>(null);
  const [expandedFacilityTableKeys, setExpandedFacilityTableKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedTabKey, setSelectedTabKey] = useState<LocalRoadLedgerFacilityGroupKey | null>(
    null
  );
  const [fieldLabelsByTable, setFieldLabelsByTable] = useState<
    Record<string, Record<string, string>>
  >({});

  const handleFacilityRowClick = useCallback(
    async (tableName: string, tableTitle: string, facilityRow: Record<string, unknown>) => {
      const gid = pickLocalRoadLedgerGid(facilityRow);
      if (!mapContext?.setLocalRoadLedgerFacilityModal || gid == null) return;
      const rowKey = `${tableName}:${gid}`;
      setLoadingFacilityRowKey(rowKey);
      try {
        const res = await call("", "POST", {
          service: "localRoadLedgerService",
          action: "getLocalRoadLedgerFacilityFeatureByGid",
          params: { tableName, gid },
        });
        const data = res?.data ?? res;
        const fullRow = data?.row as Record<string, unknown> | null | undefined;
        const kor = String(data?.tableKorName ?? "").trim();
        if (fullRow && typeof fullRow === "object") {
          mapContext.setLocalRoadLedgerFacilityModal({
            row: fullRow,
            defineTableName: tableName,
            defineTableTitle: kor || tableTitle,
            pickFromMap: false,
          });
        }
      } catch {
        // omit
      } finally {
        setLoadingFacilityRowKey(null);
      }
    },
    [mapContext]
  );

  const activeGroupsKey = useMemo(() => activeFacilityGroups.join("|"), [activeFacilityGroups]);

  useEffect(() => {
    setExpandedFacilityTableKeys(new Set());
  }, [selectedTabKey, activeGroupsKey, rNo, gNo]);

  const prevActiveFacilityGroupsRef = useRef<readonly LocalRoadLedgerFacilityGroupKey[]>([]);

  useEffect(() => {
    const prev = prevActiveFacilityGroupsRef.current;
    const prevSet = new Set(prev);
    const added = activeFacilityGroups.filter((g) => !prevSet.has(g));

    if (activeFacilityGroups.length === 0) {
      setSelectedTabKey(null);
      prevActiveFacilityGroupsRef.current = activeFacilityGroups;
      return;
    }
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
    if (!hasRoute) {
      setSections([]);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void call("", "POST", {
      service: "localRoadLedgerService",
      action: "getLocalRoadLedgerFacilityFilteredLists",
      params: { rNo, gNo, activeFacilityGroups },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        if (typeof data?.error === "string" && data.error) {
          setSections([]);
          setError(data.error);
          return;
        }
        setSections(Array.isArray(data?.sections) ? data.sections : []);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setSections([]);
        setError(e instanceof Error ? e.message : "시설 목록을 불러오지 못했습니다.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeGroupsKey, activeFacilityGroups, hasRoute, rNo, gNo]);

  useEffect(() => {
    const tables = [
      ...new Set(
        sections.flatMap((s) =>
          s.tables.map((t) => String(t.tableName ?? "").trim().toLowerCase()).filter(Boolean)
        )
      ),
    ];
    if (tables.length === 0) {
      setFieldLabelsByTable({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      tables.map(async (tn) => {
        const labels = await fetchRoadLedgerDefineFieldLabels(tn);
        return [tn, labels] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, Record<string, string>> = {};
      for (const [tn, labels] of entries) next[tn] = labels;
      setFieldLabelsByTable(next);
    });
    return () => {
      cancelled = true;
    };
  }, [sections]);

  const selectedSection = useMemo(
    () => (selectedTabKey ? sections.find((s) => s.groupKey === selectedTabKey) : undefined),
    [sections, selectedTabKey]
  );

  const facilityModal = mapContext?.localRoadLedgerFacilityModal ?? null;
  const modalTableLc = facilityModal?.defineTableName
    ? String(facilityModal.defineTableName).trim().toLowerCase()
    : null;
  const modalGid = facilityModal ? pickLocalRoadLedgerGid(facilityModal.row) : null;

  if (activeFacilityGroups.length === 0) {
    return (
      <div className="mt-3 border-t border-border pt-3">
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          주요시설~기타시설 구분을 켜면, 하위 목록이 여기에 표시됩니다.
        </p>
      </div>
    );
  }

  if (!hasRoute) {
    return (
      <div className="mt-3 border-t border-border pt-3">
        <p className="text-[11px] text-chart-4">
          노선번호·구간번호가 없으면 시설 목록을 불러올 수 없습니다.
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
                onClick={() => setSelectedTabKey(key)}
                className={cn(
                  "relative min-w-0 shrink-0 truncate whitespace-nowrap border px-2.5 py-1.5 text-center text-[11px] font-medium transition-colors",
                  isSel
                    ? "z-[1] -mb-px border-border border-b-background bg-background font-semibold text-primary"
                    : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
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
            <p className="px-2 text-[11px] text-muted-foreground">
              해당 구분에 표시할 시설 데이터가 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {selectedSection.tables.map((t) => {
                const columnKeys =
                  t.rows.length > 0
                    ? getLocalRoadLedgerFacilityColumnKeys(t.tableName, t.rows[0]!)
                    : [];
                const colWidthPercents =
                  columnKeys.length > 0 ? facilityColumnWidthPercents(columnKeys, t.rows) : [];
                const tableLabels =
                  fieldLabelsByTable[String(t.tableName).trim().toLowerCase()] ?? {};
                const tableExpandKey = facilityTableExpandKey(
                  selectedSection.groupKey,
                  t.tableName
                );
                const tableExpanded = expandedFacilityTableKeys.has(tableExpandKey);
                const displayRows = tableExpanded
                  ? t.rows
                  : t.rows.slice(0, FACILITY_LIST_PREVIEW_ROWS);
                const moreRowCount = Math.max(0, t.rows.length - FACILITY_LIST_PREVIEW_ROWS);
                return (
                  <div
                    key={`${selectedSection.groupKey}-${t.tableName}`}
                    className="overflow-hidden rounded border border-border bg-background"
                  >
                    <div className="flex min-w-0 items-center gap-1.5 border-b border-border bg-muted/50 px-2 py-1.5">
                      <img
                        src={getLegendUrl(t.tableName)}
                        alt=""
                        width={20}
                        height={20}
                        className="h-5 w-5 shrink-0 object-contain"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                      <span className="min-w-0 truncate text-[11px] font-medium text-foreground">
                        {t.title}
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {t.tableName}
                        {typeof t.total === "number" ? ` · ${t.total}건` : ""}
                      </span>
                    </div>
                    {t.error ? (
                      <div className="px-2 py-1.5 text-[11px] text-destructive">{t.error}</div>
                    ) : columnKeys.length === 0 ? (
                      <p className="px-2 py-1.5 text-[11px] text-muted-foreground">
                        표시할 속성이 없습니다.
                      </p>
                    ) : (
                      <>
                        <div
                          className={cn(
                            "min-w-0 w-full overflow-x-hidden",
                            tableExpanded &&
                              `${FACILITY_LIST_EXPANDED_MAX_H} overflow-y-auto overscroll-contain`
                          )}
                        >
                          <table
                            className={cn(
                              "border-collapse text-left text-[10px] text-foreground/90",
                              tableExpanded ? "w-full table-fixed" : "w-max min-w-full"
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
                                  const colLabel = resolveRoadLedgerFieldLabel(tableLabels, col);
                                  return (
                                  <th
                                    key={col}
                                    scope="col"
                                    title={tableExpanded ? colLabel : undefined}
                                    className={cn(
                                      "px-1.5 py-1 text-left align-middle font-medium leading-tight text-foreground/90",
                                      tableExpanded ? "min-w-0 truncate" : "whitespace-nowrap"
                                    )}
                                  >
                                    {colLabel}
                                  </th>
                                  );
                                })}
                              </tr>
                            </thead>
                            <tbody>
                              {displayRows.map((r, rowIdx) => {
                                const gid = pickLocalRoadLedgerGid(r);
                                const rowKey =
                                  gid != null
                                    ? `${t.tableName}:${gid}`
                                    : `${t.tableName}:i${rowIdx}`;
                                const rowBusy = loadingFacilityRowKey === rowKey;
                                const tableLc = String(t.tableName).trim().toLowerCase();
                                const isModalRow =
                                  modalTableLc != null &&
                                  modalGid != null &&
                                  gid != null &&
                                  modalTableLc === tableLc &&
                                  modalGid === gid;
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
                                      rowBusy && "pointer-events-none opacity-60"
                                    )}
                                    onClick={() =>
                                      void handleFacilityRowClick(t.tableName, t.title, r)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        void handleFacilityRowClick(t.tableName, t.title, r);
                                      }
                                    }}
                                  >
                                    {columnKeys.map((col) => {
                                      const cellText = formatLocalRoadLedgerFacilityCellValue(
                                        col,
                                        r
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
                                              : "whitespace-nowrap"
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
                              {tableExpanded ? "접기" : `더보기 (${moreRowCount}건)`}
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
