"use client";

import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  bikeFormFieldClass,
  bikeFormTableClass,
  bikeFormTdClass,
  bikeFormThClass,
} from "./bikeRoadFormUi";
import {
  BIKE_ROAD_PATH_TYPE_OPTIONS,
  normalizeBikeRoadPathType,
  type BikeRoadSegment,
} from "./bikeRoadMock";
import { BikeRoadDisplayText } from "./BikeRoadDisplayText";
import { BikeRoadMarkedInput } from "./BikeRoadMarkedInput";

const actionBtn =
  "standard-detail-action-btn inline-flex h-6 items-center gap-1 px-1.5 text-[11px] leading-none";

type EditableKey = Exclude<keyof BikeRoadSegment, "id">;

type Props = {
  segments: BikeRoadSegment[];
  isEditing?: boolean;
  onAdd?: () => void;
  onRemove?: (segmentId: string) => void;
  onChange?: (segmentId: string, key: EditableKey, value: string) => void;
  drawActive?: boolean;
};

function pathTypeLabel(pathType: string): string {
  return normalizeBikeRoadPathType(pathType) || pathType.trim() || "—";
}

function Th({
  children,
  className,
  rowSpan,
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  rowSpan?: number;
  colSpan?: number;
}) {
  return (
    <th
      rowSpan={rowSpan}
      colSpan={colSpan}
      className={cn(bikeFormThClass, "bg-muted pl-[5px] pr-0.5", className)}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  className,
  title,
}: {
  children?: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <td
      className={cn(bikeFormTdClass, "h-auto min-h-[30px] overflow-hidden pl-[5px] pr-0.5", className)}
      title={title}
    >
      {children}
    </td>
  );
}

function CellInput({
  value,
  onChange,
  className,
  center,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  center?: boolean;
}) {
  return (
    <BikeRoadMarkedInput
      value={value}
      onChange={onChange}
      center={center}
      className={className}
    />
  );
}

function ViewSpan({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  return (
    <BikeRoadDisplayText
      value={value}
      empty="—"
      className={cn("block", className)}
    />
  );
}

/**
 * 구간 표 — 접기 없음.
 * 삭제|일련번호 칸을 항상 두어 수정 on/off 때 표 폭이 흔들리지 않게 함.
 */
export function BikeRoadSegmentListSection({
  segments,
  isEditing = false,
  onAdd,
  onRemove,
  onChange,
  drawActive = false,
}: Props) {
  const setField = (id: string, key: EditableKey, value: string) => {
    onChange?.(id, key, value);
  };

  return (
    <section className="relative shrink-0 border-b border-border">
      {/* 표와 같은 좌우 여백으로 맞춤 */}
      <div className="flex h-8 shrink-0 items-center gap-1 px-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-xs font-semibold text-foreground/90">
          <span className="shrink-0">구간</span>
          <span className="font-normal tabular-nums text-muted-foreground">
            ({segments.length})
          </span>
        </div>
        {isEditing ? (
          <span className="min-w-0 truncate text-[11px] font-normal text-muted-foreground">
            Enter는 줄바꿈, 빨간 글씨는 #내용#처럼 앞뒤에 #을 붙입니다.
          </span>
        ) : null}
        {isEditing && onAdd ? (
          <button
            type="button"
            className={cn(actionBtn)}
            disabled={drawActive}
            onClick={onAdd}
          >
            <Plus className="h-3 w-3 shrink-0" />
            추가
          </button>
        ) : null}
      </div>
      <div className="px-3 pb-2.5">
        <div className="map-side-detail-scroll h-[calc(3.5rem+8*1.875rem)] overflow-x-auto overflow-y-auto overscroll-contain scrollbar-thin !mr-0">
          {segments.length === 0 ? (
            <p className="flex h-full items-center justify-center text-center text-[11px] text-muted-foreground">
              {isEditing
                ? "«추가»를 누르면 그리기 창에서 도로를 따라 구간을 넣을 수 있습니다."
                : "구간이 없습니다."}
            </p>
          ) : (
            <>
              <div
                aria-hidden
                className="sticky top-0 z-[3] h-px w-full bg-[var(--border)]"
              />
              <table
                className={cn(bikeFormTableClass, "w-full table-fixed -mt-px border-t-0")}
              >
                <colgroup>
                  {/* 삭제 24 · 일련번호 40 · 노선명 68 · 보도 90 · 유효폭원 80 */}
                  <col style={{ width: "24px" }} />
                  <col style={{ width: "40px" }} />
                  <col style={{ width: "108px" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "3.5%" }} />
                  <col style={{ width: "8%" }} />
                  <col style={{ width: "5%" }} />
                  <col style={{ width: "5%" }} />
                  <col style={{ width: "5%" }} />
                  <col style={{ width: "5%" }} />
                  <col style={{ width: "6.5%" }} />
                  <col style={{ width: "90px" }} />
                  <col style={{ width: "80px" }} />
                  <col style={{ width: "5.5%" }} />
                  <col style={{ width: "80px" }} />
                </colgroup>
                <thead className="sticky top-0 z-[2] bg-muted shadow-[0_1px_0_0_var(--border)]">
                  <tr>
                    <Th rowSpan={2} className="w-6 max-w-6 p-0">
                      <span className="sr-only">삭제</span>
                    </Th>
                    <Th rowSpan={2} className="w-[40px]">
                      일련
                      <br />
                      번호
                    </Th>
                    <Th rowSpan={2} className="w-[108px]">
                      노선명
                    </Th>
                    <Th rowSpan={2}>기점</Th>
                    <Th rowSpan={2}>종점</Th>
                    <Th rowSpan={2}>
                      도로
                      <br />
                      연계
                    </Th>
                    <Th rowSpan={2}>종류</Th>
                    <Th rowSpan={2}>
                      총
                      <br />
                      연장
                    </Th>
                    <Th rowSpan={2}>
                      전용
                      <br />
                      도로
                    </Th>
                    <Th rowSpan={2}>
                      전용
                      <br />
                      차로
                    </Th>
                    <Th rowSpan={2}>
                      우선
                      <br />
                      도로
                    </Th>
                    <Th colSpan={3}>겸용도로(분리)</Th>
                    <Th colSpan={2}>겸용도로(비분리)</Th>
                  </tr>
                  <tr>
                    <Th>
                      자전거
                      <br />
                      도로
                    </Th>
                    <Th>보도</Th>
                    <Th className="whitespace-nowrap">유효폭원</Th>
                    <Th>
                      도로
                      <br />
                      폭원
                    </Th>
                    <Th className="whitespace-nowrap">유효폭원</Th>
                  </tr>
                </thead>
                <tbody>
                  {segments.map((s) => {
                    const typeLabel = pathTypeLabel(s.pathType);
                    const pathValue =
                      normalizeBikeRoadPathType(s.pathType) || s.pathType;
                    return (
                      <tr key={s.id}>
                        <Td className="w-6 max-w-6 p-0 text-center">
                          {isEditing && onRemove ? (
                            <button
                              type="button"
                              onClick={() => onRemove(s.id)}
                              className="inline-flex size-6 items-center justify-center text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                              aria-label="구간 삭제"
                              title="삭제"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </Td>
                        <Td
                          className="w-[40px] overflow-hidden pl-[5px] pr-0.5 text-center tabular-nums"
                          title={s.serialNo}
                        >
                          {isEditing ? (
                            <CellInput
                              value={s.serialNo}
                              onChange={(v) => setField(s.id, "serialNo", v)}
                              center
                              className="px-0 tabular-nums tracking-tight"
                            />
                          ) : (
                            <BikeRoadDisplayText
                              value={s.serialNo}
                              empty="—"
                              className="block overflow-visible whitespace-nowrap tabular-nums tracking-tight"
                            />
                          )}
                        </Td>
                        <Td title={s.routeName}>
                          {isEditing ? (
                            <CellInput
                              value={s.routeName}
                              onChange={(v) => setField(s.id, "routeName", v)}
                            />
                          ) : (
                            <ViewSpan value={s.routeName} />
                          )}
                        </Td>
                        <Td title={s.startName}>
                          {isEditing ? (
                            <CellInput
                              value={s.startName}
                              onChange={(v) => setField(s.id, "startName", v)}
                            />
                          ) : (
                            <ViewSpan value={s.startName} />
                          )}
                        </Td>
                        <Td title={s.endName}>
                          {isEditing ? (
                            <CellInput
                              value={s.endName}
                              onChange={(v) => setField(s.id, "endName", v)}
                            />
                          ) : (
                            <ViewSpan value={s.endName} />
                          )}
                        </Td>
                        <Td className="text-center" title={s.roadLink}>
                          {isEditing ? (
                            <CellInput
                              value={s.roadLink}
                              onChange={(v) => setField(s.id, "roadLink", v)}
                              center
                            />
                          ) : (
                            <ViewSpan value={s.roadLink} />
                          )}
                        </Td>
                        <Td
                          className="overflow-hidden pl-[5px] pr-0.5"
                          title={typeLabel}
                        >
                          {isEditing ? (
                            <select
                              className={cn(
                                bikeFormFieldClass,
                                "cursor-pointer whitespace-nowrap pr-0"
                              )}
                              value={pathValue}
                              onChange={(e) =>
                                setField(s.id, "pathType", e.target.value)
                              }
                            >
                              <option value="">선택</option>
                              {BIKE_ROAD_PATH_TYPE_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <BikeRoadDisplayText
                              value={typeLabel === "—" ? "" : typeLabel}
                              empty="—"
                              className="block whitespace-nowrap"
                            />
                          )}
                        </Td>
                        <Td
                          className="pl-[5px] pr-0 text-center tabular-nums"
                          title={s.totalLength}
                        >
                          {isEditing ? (
                            <CellInput
                              value={s.totalLength}
                              onChange={(v) => setField(s.id, "totalLength", v)}
                              center
                              className="px-0"
                            />
                          ) : (
                            <ViewSpan
                              value={s.totalLength}
                              className="tabular-nums"
                            />
                          )}
                        </Td>
                        <Td className="text-center" title={s.dedicatedRoad}>
                          {isEditing ? (
                            <CellInput
                              value={s.dedicatedRoad}
                              onChange={(v) =>
                                setField(s.id, "dedicatedRoad", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.dedicatedRoad} />
                          )}
                        </Td>
                        <Td className="text-center" title={s.dedicatedLane}>
                          {isEditing ? (
                            <CellInput
                              value={s.dedicatedLane}
                              onChange={(v) =>
                                setField(s.id, "dedicatedLane", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.dedicatedLane} />
                          )}
                        </Td>
                        <Td className="text-center" title={s.priorityRoad}>
                          {isEditing ? (
                            <CellInput
                              value={s.priorityRoad}
                              onChange={(v) =>
                                setField(s.id, "priorityRoad", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.priorityRoad} />
                          )}
                        </Td>
                        <Td className="text-center" title={s.sharedSepBike}>
                          {isEditing ? (
                            <CellInput
                              value={s.sharedSepBike}
                              onChange={(v) =>
                                setField(s.id, "sharedSepBike", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.sharedSepBike} />
                          )}
                        </Td>
                        <Td className="text-center" title={s.sharedSepWalk}>
                          {isEditing ? (
                            <CellInput
                              value={s.sharedSepWalk}
                              onChange={(v) =>
                                setField(s.id, "sharedSepWalk", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.sharedSepWalk} />
                          )}
                        </Td>
                        <Td title={s.sharedSepEffective}>
                          {isEditing ? (
                            <CellInput
                              value={s.sharedSepEffective}
                              onChange={(v) =>
                                setField(s.id, "sharedSepEffective", v)
                              }
                            />
                          ) : (
                            <ViewSpan value={s.sharedSepEffective} />
                          )}
                        </Td>
                        <Td className="text-center" title={s.sharedNonSepRoad}>
                          {isEditing ? (
                            <CellInput
                              value={s.sharedNonSepRoad}
                              onChange={(v) =>
                                setField(s.id, "sharedNonSepRoad", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.sharedNonSepRoad} />
                          )}
                        </Td>
                        <Td
                          className="text-center"
                          title={s.sharedNonSepEffective}
                        >
                          {isEditing ? (
                            <CellInput
                              value={s.sharedNonSepEffective}
                              onChange={(v) =>
                                setField(s.id, "sharedNonSepEffective", v)
                              }
                              center
                            />
                          ) : (
                            <ViewSpan value={s.sharedNonSepEffective} />
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
