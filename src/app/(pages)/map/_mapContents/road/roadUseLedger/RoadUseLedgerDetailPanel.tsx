"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { call } from "@/lib/api";
import { recordDataViewLog } from "@/lib/recordDataViewLog";
import { toDateInputValue } from "@/lib/usageDataAsFieldUtils";
import {
  LAYER_ROW_EDIT_PRESETS,
  LAYER_ROW_NEW_ID,
  LayerParcelAddModal,
  LayerRowEditFooter,
  LayerRowEditHeader,
  useLayerRowEdit,
  useLayerRowFormFields,
  useLayerParcelNavigation,
  type LayerRowDetailAttr,
  type LayerRowParcelItem,
} from "../../../_mapComponents/layerRowEdit";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { MapSideDetailScroll } from "../../../_mapComponents/MapSideDetailScroll";
import { OccupationLedgerDetailSection } from "../../occupationLedger/OccupationLedgerDetailSection";
import { OccupationLedgerParcelList } from "../../occupationLedger/OccupationLedgerParcelList";
import {
  RoadRewardAttrTable,
  type RoadRewardAttrEntry,
} from "../roadReward/RoadRewardAttrTable";
import { ROAD_USE_LEDGER_JIJUK_WMS_LAYER_ID } from "./roadUseLedgerLayerId";

const fieldClass =
  "box-border h-[22px] w-full min-w-0 rounded border border-border bg-background px-1.5 text-[11px] leading-none outline-none focus:border-primary focus:ring-0";
const readonlyFieldClass =
  "box-border h-[22px] w-full min-w-0 cursor-default rounded border border-border bg-muted px-1.5 text-[11px] leading-none text-foreground/90 outline-none";

type Props = {
  detailId: string;
  onClose: () => void;
  onSaved?: () => void;
  onCreated?: (newId: string) => void;
  onDeleted?: () => void;
};

export function RoadUseLedgerDetailPanel({
  detailId,
  onClose,
  onSaved,
  onCreated,
  onDeleted,
}: Props) {
  const mapContext = useMapContext();
  const preset = LAYER_ROW_EDIT_PRESETS.roadUseLedger;
  const isCreateMode = detailId === LAYER_ROW_NEW_ID;
  const [loading, setLoading] = useState(!isCreateMode);
  const [error, setError] = useState<string | null>(null);
  const [attributes, setAttributes] = useState<LayerRowDetailAttr[]>([]);
  const [parcels, setParcels] = useState<LayerRowParcelItem[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  const [parcelAddModalOpen, setParcelAddModalOpen] = useState(false);
  const [selectedParcelIdx, setSelectedParcelIdx] = useState<number | null>(null);
  const { navigateToParcel, movingParcelIdx } = useLayerParcelNavigation(
    ROAD_USE_LEDGER_JIJUK_WMS_LAYER_ID
  );

  const { formAttributes, formFieldsLoading } = useLayerRowFormFields(preset, isCreateMode);

  const loadDetail = useCallback(async () => {
    const id = String(detailId ?? "").trim();
    if (!id || id === LAYER_ROW_NEW_ID) {
      setAttributes([]);
      setParcels([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await call("", "POST", {
        service: "roadUseLedgerService",
        action: "getRoadUseLedgerDetailById",
        params: { id },
      });
      const data = res?.data ?? res;
      if (data?.error) {
        setAttributes([]);
        setParcels([]);
        setError(String(data.error));
        return;
      }
      setAttributes(Array.isArray(data?.attributes) ? data.attributes : []);
      const items = Array.isArray(data?.parcelItems)
        ? data.parcelItems
            .map((x: Record<string, unknown>) => {
              const address = String(x?.address ?? "").trim();
              const extRaw = x?.extent3857 as unknown;
              const extent3857 =
                Array.isArray(extRaw) &&
                extRaw.length === 4 &&
                extRaw.every((v) => Number.isFinite(Number(v)))
                  ? (extRaw.map((v) => Number(v)) as [number, number, number, number])
                  : null;
              if (!address) return null;
              return { address, extent3857 };
            })
            .filter((x: LayerRowParcelItem | null): x is LayerRowParcelItem => x != null)
        : [];
      if (items.length > 0) {
        setParcels(items);
      } else {
        const lines = Array.isArray(data?.parcels) ? data.parcels : [];
        setParcels(
          lines
            .map((line: unknown) => String(line ?? "").trim())
            .filter(Boolean)
            .map((address: string) => ({ address, extent3857: null }))
        );
      }
    } catch {
      setAttributes([]);
      setParcels([]);
      setError("상세 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [detailId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, reloadToken]);

  useEffect(() => {
    if (isCreateMode) return;
    const id = String(detailId ?? "").trim();
    if (!id) return;
    recordDataViewLog({
      tableName: preset.tableName,
      keyField: preset.keyField,
      keyValue: id,
      serviceName: "도로점용",
    });
  }, [detailId, isCreateMode, preset.tableName, preset.keyField]);

  useEffect(() => {
    setSelectedParcelIdx(null);
  }, [detailId]);

  const handleReload = useCallback(async () => {
    if (!isCreateMode) setReloadToken((t) => t + 1);
    onSaved?.();
  }, [isCreateMode, onSaved]);

  const formAttributesForEdit = useMemo(
    () =>
      (isCreateMode ? formAttributes : attributes).filter(
        (row) => row.showDetail !== false && row.field.toLowerCase() !== "geom"
      ),
    [attributes, formAttributes, isCreateMode]
  );

  const {
    isEditing,
    saving,
    deleting,
    editError,
    draft,
    readOnlyFields,
    dateFields,
    handleEdit,
    handleCancel,
    handleSave,
    handleDelete,
    handleDraftChange,
    draftParcels,
    addDraftParcel,
    removeDraftParcel,
  } = useLayerRowEdit({
    preset,
    rowKey: isCreateMode ? "" : detailId,
    attributes: formAttributesForEdit,
    initialParcels: parcels,
    isCreateMode,
    onReload: handleReload,
    onCreated: (newKey) => onCreated?.(newKey),
    onDeleted: () => onDeleted?.(),
    onCancelCreate: onClose,
    wmsLayerId: ROAD_USE_LEDGER_JIJUK_WMS_LAYER_ID,
  });

  const resolveDraftValue = useCallback(
    (field: string): string => {
      if (field in draft) return draft[field] ?? "";
      const key = Object.keys(draft).find((k) => k.toLowerCase() === field.toLowerCase());
      return key ? (draft[key] ?? "") : "";
    },
    [draft]
  );

  const attrEntries: RoadRewardAttrEntry[] = useMemo(() => {
    return formAttributesForEdit.map((row) => {
      const fieldLower = row.field.toLowerCase();
      const locked = readOnlyFields.has(fieldLower);
      const isDate = dateFields.has(fieldLower);
      let value: RoadRewardAttrEntry["value"];

      if (isEditing && !locked) {
        const inputValue = draft[row.field] ?? "";
        value = isDate ? (
          <input
            type="date"
            value={toDateInputValue(inputValue)}
            onChange={(e) => handleDraftChange(row.field, e.target.value)}
            className={fieldClass}
          />
        ) : (
          <input
            type="text"
            value={inputValue}
            onChange={(e) => handleDraftChange(row.field, e.target.value)}
            className={fieldClass}
          />
        );
      } else if (isEditing) {
        value = (
          <input
            type="text"
            readOnly
            value={
              resolveDraftValue(row.field) ||
              (row.value && row.value !== "—" ? row.value : "")
            }
            className={readonlyFieldClass}
            aria-readonly="true"
          />
        );
      } else {
        value = String(row.value ?? "").trim() || "—";
      }

      const displayText =
        typeof value === "string"
          ? value
          : resolveDraftValue(row.field) || String(row.value ?? "").trim();
      const fullWidth = displayText.length > 28;

      return {
        fieldKey: row.field,
        label: row.label,
        value,
        fullWidth,
        required: Boolean(isEditing && row.required),
      };
    });
  }, [
    dateFields,
    draft,
    formAttributesForEdit,
    handleDraftChange,
    isEditing,
    readOnlyFields,
    resolveDraftValue,
  ]);

  const parcelList = isEditing ? draftParcels : parcels;
  const activeParcelIdx = movingParcelIdx ?? selectedParcelIdx;

  const handleParcelClick = useCallback(
    (item: LayerRowParcelItem, idx: number) => {
      setSelectedParcelIdx(idx);
      void navigateToParcel(item, idx);
    },
    [navigateToParcel]
  );

  const showLoading = (loading && !isCreateMode) || (isCreateMode && formFieldsLoading);
  const showBody = !showLoading && !error && formAttributesForEdit.length > 0;

  const editToolbarProps = {
    isEditing,
    isCreateMode,
    saving,
    deleting,
    onEdit: () => void handleEdit(),
    onSave: () => void handleSave(),
    onCancel: handleCancel,
    onDelete: isCreateMode ? undefined : () => void handleDelete(),
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <LayerRowEditHeader
        title="도로점용 상세"
        actionsPlacement="footer"
        onClose={onClose}
        {...editToolbarProps}
      />

      <MapSideDetailScroll className="min-h-0 flex-1 px-3 py-2 text-xs">
        {showLoading && (
          <div className="flex items-center gap-2 py-6 text-muted-foreground">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
            불러오는 중…
          </div>
        )}
        {!showLoading && error && (
          <div className="rounded border border-destructive/20 bg-destructive/10 px-2 py-2 text-destructive">
            {error}
          </div>
        )}
        {!showLoading && editError && (
          <div className="mb-2 rounded border border-destructive/20 bg-destructive/10 px-2 py-2 text-destructive">
            {editError}
          </div>
        )}
        {showBody && (
          <>
            <OccupationLedgerDetailSection title="속성정보">
              <RoadRewardAttrTable entries={attrEntries} stringValueMaxLines={2} />
            </OccupationLedgerDetailSection>

            {(isEditing || !isCreateMode) && (
              <OccupationLedgerParcelList
                key={`parcel:${detailId}`}
                title="필지목록"
                isEditing={isEditing}
                items={parcelList}
                columns={[]}
                selectedIdx={activeParcelIdx}
                onAdd={isEditing ? () => setParcelAddModalOpen(true) : undefined}
                onRemove={isEditing ? removeDraftParcel : undefined}
                onClick={handleParcelClick}
                emptyHintEdit="도형을 그리거나 수정하면 필지목록이 자동으로 채워집니다. 「추가」로 직접 등록할 수도 있습니다."
                emptyHintView="등록된 필지가 없습니다."
              />
            )}
          </>
        )}
        {!showLoading &&
          !error &&
          isCreateMode &&
          !formFieldsLoading &&
          formAttributesForEdit.length === 0 && (
            <div className="rounded border border-dashed border-border bg-muted/50 px-2 py-3 text-muted-foreground">
              등록할 필드 정의를 불러오지 못했습니다.
            </div>
          )}
      </MapSideDetailScroll>

      <LayerRowEditFooter {...editToolbarProps} />

      <LayerParcelAddModal
        open={parcelAddModalOpen}
        onOpenChange={setParcelAddModalOpen}
        vworldApiKey={mapContext?.vworldApiKey ?? ""}
        title="필지 추가"
        onAdd={addDraftParcel}
      />
    </div>
  );
}
