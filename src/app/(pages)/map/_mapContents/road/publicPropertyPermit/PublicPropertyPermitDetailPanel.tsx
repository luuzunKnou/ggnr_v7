'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import { AddressSearchPanel } from '../../../_mapComponents/addressSearch/AddressSearchPanel';
import type { VWorldAddressItem } from '../../../_mapComponents/addressSearch/vworldAddressSearch';
import { useMapContext } from '../../../_mapComponents/MapContext';
import {
  LayerRowEditFooter,
  LayerRowEditHeader,
  type LayerRowParcelItem,
} from '../../../_mapComponents/layerRowEdit';
import { vworldItemToParcelItem } from '../../../_mapComponents/layerRowEdit/layerRowParcelUtils';
import { resolveParcelGeoms } from '../../../_mapComponents/layerRowEdit/resolveParcelGeoms';
import {
  createEmptyPublicPropertyPermit,
  isNewPublicPropertyPermitId,
  type PublicPropertyFee,
  type PublicPropertyOwnership,
  type PublicPropertyParcel,
  type PublicPropertyPermit,
  type PublicPropertySolo,
  type PublicPropertyDurationKind,
} from './publicPropertyPermitMock';
import { PublicPropertyMarkedText } from './PublicPropertyMarkedText';
import {
  PUBLIC_PROPERTY_PERMIT_OPENED_KEY,
  PUBLIC_PROPERTY_STRUCK_BLOCK_CLASS,
  PUBLIC_PROPERTY_STRUCK_ROW_CLASS,
  PUBLIC_PROPERTY_STRUCK_TABLE_CLASS,
} from './publicPropertyPermitConfig';
import { stripHashMarks } from './publicPropertyPermitMarks';
import {
  getPublicPropertyPermit,
  reloadPublicPropertyPermits,
  usePublicPropertyPermits,
} from './publicPropertyPermitStore';
import { usePublicPropertyPermitMapHighlight } from './usePublicPropertyPermitMapHighlight';

/** 단일 텍스트 — 조회에 가깝게 테두리 없음 */
const fieldClass =
  'h-[20px] w-full min-w-0 border-0 bg-transparent px-0.5 text-[11px] leading-none text-foreground outline-none focus:bg-muted/40';

const selectClass =
  'h-[20px] w-full min-w-0 border-0 bg-transparent px-0.5 text-[11px] leading-none text-foreground outline-none focus:bg-muted/40';

/** 기간(날짜)·한 칸에 둘로 나눈 입력 — 테두리 박스 */
const boxedFieldClass =
  'h-[22px] w-full min-w-0 rounded border border-border bg-background px-1 text-[11px] leading-none text-foreground outline-none focus:ring-1 focus:ring-ring';

const dateFieldClass = `${boxedFieldClass} input-date-compact`;

const textareaClass =
  'min-h-[40px] w-full min-w-0 resize-none border-0 bg-transparent px-0.5 py-0.5 text-[11px] leading-snug text-foreground outline-none focus:bg-muted/40';

function pickAddressLabel(item: VWorldAddressItem): string {
  return (
    (item.roadAddress ?? '').trim() ||
    (item.jibunAddress ?? '').trim() ||
    (item.title ?? '').trim() ||
    (item.address ?? '').trim()
  );
}

function Th({ children }: { children: ReactNode }) {
  return (
    <th className="w-[88px] border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground">
      {children}
    </th>
  );
}

function Td({ children, colSpan }: { children: ReactNode; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className="border border-border px-1.5 py-1 align-middle text-[11px]">
      {children}
    </td>
  );
}

function Section({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('mb-2 rounded border border-border bg-background p-2 shadow-sm', className)}>
      <h3 className="mb-1.5 text-[11px] font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function permitWithSolo(base: PublicPropertyPermit, solo: PublicPropertySolo | undefined): PublicPropertyPermit {
  if (!solo) return base;
  return {
    ...base,
    purpose: solo.purpose ?? '',
    useArea: solo.useArea ?? '',
    rate: solo.rate ?? '',
    firstPermitYmd: solo.firstPermitYmd ?? '',
    periodStart: solo.periodStart ?? '',
    periodEnd: solo.periodEnd ?? '',
    renewStart: solo.renewStart ?? '',
    renewEnd: solo.renewEnd ?? '',
    userName: solo.userName ?? '',
    userPhone: solo.userPhone ?? '',
    userAddr: solo.userAddr ?? '',
    remark: solo.remark ?? '',
    parcel: {
      ...base.parcel,
      emd: solo.addr,
      cadastralArea: solo.landArea,
    },
    fee: {
      chargeStart: solo.chargeStart ?? '',
      chargeEnd: solo.chargeEnd ?? '',
      days: solo.days ?? '',
      adjLand: solo.adjLand ?? '',
      adjJibun: solo.adjJibun ?? '',
      officialPrice: solo.officialPrice ?? '',
      prevYearFee: solo.prevYearFee ?? '',
      assessedAmount: solo.assessedAmount ?? '',
      changeRate: solo.changeRate ?? '',
      adjustFactor: solo.adjustFactor ?? '',
      totalCharge: solo.totalCharge ?? '',
      useFee: solo.useFee ?? '',
      vat: solo.vat ?? '',
      nationalShare: solo.nationalShare ?? '',
      cityShare: solo.cityShare ?? '',
      noticeIssued: solo.noticeIssued ?? '',
    },
  };
}

type Props = {
  permitId: string;
  onSelectId: (id: string | null) => void;
  onClose: () => void;
};

export function PublicPropertyPermitDetailPanel({
  permitId,
  onSelectId,
  onClose,
}: Props) {
  const { rows: all, loading } = usePublicPropertyPermits();
  const mapContext = useMapContext();
  const vworldApiKey = mapContext?.vworldApiKey ?? '';
  const { highlightRow } = usePublicPropertyPermitMapHighlight();
  const stored = useMemo(
    () => getPublicPropertyPermit(permitId),
    [permitId, all]
  );
  const isCreate = isNewPublicPropertyPermitId(permitId);
  const [isEditing, setIsEditing] = useState(isCreate);
  const [draft, setDraft] = useState<PublicPropertyPermit>(
    () => stored ?? createEmptyPublicPropertyPermit()
  );
  const [selectedSoloId, setSelectedSoloId] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [editError, setEditError] = useState('');
  /** 허가정보 주소검색 → 지적 필지(면) */
  const [pendingParcel, setPendingParcel] = useState<LayerRowParcelItem | null>(null);
  /** 소재지 주소검색 → 포인트 */
  const [pendingPoint, setPendingPoint] = useState<{
    address: string;
    lon: number;
    lat: number;
  } | null>(null);
  const [replaceParcels, setReplaceParcels] = useState(false);
  const [geomMode, setGeomMode] = useState<'parcel' | 'point'>('parcel');

  useEffect(() => {
    const next = getPublicPropertyPermit(permitId) ?? createEmptyPublicPropertyPermit();
    setDraft(structuredClone(next));
    setIsEditing(isNewPublicPropertyPermitId(permitId));
    setSelectedSoloId('');
    setEditError('');
    setPendingParcel(null);
    setPendingPoint(null);
    setReplaceParcels(false);
    setGeomMode('parcel');
  }, [permitId]);

  useEffect(() => {
    if (!isCreate) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'publicPropertyPermitService',
          action: 'getNextPublicPropertyPermitNo',
          params: {},
        });
        if (cancelled) return;
        const data = res?.data ?? res;
        const permitNo = String(data?.permitNo ?? '').trim();
        if (permitNo) {
          setDraft((prev) => ({ ...prev, permitNo }));
        }
      } catch {
        /* 표시만 — 저장 시 서버에서 재채번 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isCreate, permitId]);

  const display = isEditing ? draft : (stored ?? draft);
  const solos = display.solos ?? [];
  const multi = solos.length > 1 && !isEditing;
  const selectedSolo = solos.find((s) => s.soloId === selectedSoloId) ?? solos[0];
  const shown = permitWithSolo(display, selectedSolo);
  const parcelRows =
    (display.solos?.length ?? 0) > 0
      ? display.solos!
      : [
          {
            soloId: display.id,
            addr: display.parcel.emd,
            purpose: '',
            landArea: display.parcel.cadastralArea,
            useArea: '',
            struck: display.struck,
          },
        ];

  const setField = <K extends keyof PublicPropertyPermit>(
    key: K,
    value: PublicPropertyPermit[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const setParcel = <K extends keyof PublicPropertyParcel>(
    key: K,
    value: PublicPropertyParcel[K]
  ) => {
    setDraft((prev) => ({ ...prev, parcel: { ...prev.parcel, [key]: value } }));
  };

  const setFee = <K extends keyof PublicPropertyFee>(key: K, value: PublicPropertyFee[K]) => {
    setDraft((prev) => ({ ...prev, fee: { ...prev.fee, [key]: value } }));
  };

  const handleCancel = useCallback(() => {
    if (isCreate) {
      onClose();
      return;
    }
    const next = getPublicPropertyPermit(permitId) ?? createEmptyPublicPropertyPermit();
    setDraft(structuredClone(next));
    setIsEditing(false);
    setEditError('');
    setPendingParcel(null);
    setPendingPoint(null);
    setReplaceParcels(false);
    setGeomMode('parcel');
  }, [isCreate, onClose, permitId]);

  /** 허가정보 주소 → 필지(면)로 소재지 반영 */
  const handlePermitAddressSelect = useCallback(
    async (item: VWorldAddressItem) => {
      const label = pickAddressLabel(item);
      const base = vworldItemToParcelItem(item);
      if (!base) {
        setEditError('주소를 확인할 수 없습니다.');
        return;
      }
      const [resolved] = await resolveParcelGeoms([base]);
      const parcel = resolved ?? base;
      if (!parcel.geometry3857 && !parcel.extent3857) {
        setEditError('선택한 주소의 필지 도형을 찾지 못했습니다.');
        return;
      }
      setPendingParcel(parcel);
      setPendingPoint(null);
      setReplaceParcels(true);
      setGeomMode('parcel');
      setDraft((prev) => ({
        ...prev,
        userAddr: label || prev.userAddr,
        address: parcel.address,
        lon: parcel.point4326?.x ?? prev.lon,
        lat: parcel.point4326?.y ?? prev.lat,
        extent3857: parcel.extent3857 ?? prev.extent3857,
        parcel: {
          emd: parcel.address,
          ri: '',
          bun: '',
          ji: '',
          cadastralArea: prev.parcel.cadastralArea,
        },
        solos: [
          {
            soloId: parcel.pnu || prev.solos?.[0]?.soloId || '1',
            addr: parcel.address,
            purpose: prev.purpose,
            landArea: prev.parcel.cadastralArea,
            useArea: prev.useArea,
          },
        ],
      }));
      setEditError('');
      highlightRow(
        {
          ...(getPublicPropertyPermit(permitId) ?? createEmptyPublicPropertyPermit()),
          id: permitId,
          lon: parcel.point4326?.x ?? 0,
          lat: parcel.point4326?.y ?? 0,
          extent3857: parcel.extent3857 ?? undefined,
        },
        { geometry: parcel.geometry3857 ?? undefined, fly: true }
      );
    },
    [highlightRow, permitId]
  );

  /** 소재지 주소 → 포인트 */
  const handleSiteAddressSelect = useCallback(
    (item: VWorldAddressItem) => {
      const base = vworldItemToParcelItem(item);
      const lon = Number(item.point?.x);
      const lat = Number(item.point?.y);
      const address = base?.address || pickAddressLabel(item);
      if (!address || !Number.isFinite(lon) || !Number.isFinite(lat)) {
        setEditError('소재지 위치를 확인할 수 없습니다.');
        return;
      }
      setPendingPoint({ address, lon, lat });
      setPendingParcel(null);
      setReplaceParcels(true);
      setGeomMode('point');
      setDraft((prev) => ({
        ...prev,
        address,
        lon,
        lat,
        extent3857: base?.extent3857 ?? prev.extent3857,
        parcel: {
          ...prev.parcel,
          emd: address,
          ri: '',
          bun: '',
          ji: '',
        },
        solos: [
          {
            soloId: prev.solos?.[0]?.soloId || '1',
            addr: address,
            purpose: prev.purpose,
            landArea: prev.parcel.cadastralArea,
            useArea: prev.useArea,
          },
        ],
      }));
      setEditError('');
      highlightRow(
        {
          ...(getPublicPropertyPermit(permitId) ?? createEmptyPublicPropertyPermit()),
          id: permitId,
          lon,
          lat,
          extent3857: base?.extent3857 ?? undefined,
        },
        { fly: true }
      );
    },
    [highlightRow, permitId]
  );

  const handleSave = useCallback(async () => {
    const addr = stripHashMarks(draft.parcel.emd || draft.address || '');
    if (isCreate) {
      if (geomMode === 'parcel' && !pendingParcel) {
        setEditError('허가정보에서 주소검색으로 필지를 선택하세요.');
        return;
      }
      if (geomMode === 'point' && !pendingPoint) {
        setEditError('소재지에서 주소검색으로 위치를 선택하세요.');
        return;
      }
      if (!pendingParcel && !pendingPoint) {
        setEditError('주소검색으로 필지 또는 소재지를 선택하세요.');
        return;
      }
    }

    setSaving(true);
    setEditError('');
    try {
      const values = {
        id: isCreate ? undefined : permitId,
        permitNo: draft.permitNo,
        ownership: draft.ownership,
        durationKind: draft.durationKind,
        purpose: draft.purpose,
        useArea: draft.useArea,
        rate: draft.rate,
        firstPermitYmd: draft.firstPermitYmd,
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        renewStart: draft.renewStart,
        renewEnd: draft.renewEnd,
        userName: draft.userName,
        userPhone: draft.userPhone,
        userAddr: draft.userAddr,
        remark: draft.remark,
        address: addr,
        parcel: draft.parcel,
        fee: draft.fee,
        geomMode,
        point: pendingPoint ?? undefined,
        parcels:
          geomMode === 'parcel' && (pendingParcel || replaceParcels)
            ? [
                {
                  address: pendingParcel?.address || addr,
                  pnu: pendingParcel?.pnu,
                  lon: pendingParcel?.point4326?.x,
                  lat: pendingParcel?.point4326?.y,
                  landArea: draft.parcel.cadastralArea,
                  soloId: pendingParcel?.pnu,
                },
              ]
            : geomMode === 'point' && pendingPoint
              ? [
                  {
                    address: pendingPoint.address,
                    lon: pendingPoint.lon,
                    lat: pendingPoint.lat,
                    landArea: draft.parcel.cadastralArea,
                  },
                ]
              : undefined,
      };

      const res = await call('', 'POST', {
        service: 'publicPropertyPermitService',
        action: 'savePublicPropertyPermit',
        params: {
          id: isCreate ? undefined : permitId,
          values,
          replaceParcels:
            Boolean(pendingParcel) || Boolean(pendingPoint) || replaceParcels,
        },
      });
      const data = res?.data ?? res;
      if (!data?.success) {
        throw new Error(String(data?.error ?? '저장에 실패했습니다.'));
      }
      const newId = String(data.id ?? '').trim();
      await reloadPublicPropertyPermits();
      setPendingParcel(null);
      setPendingPoint(null);
      setReplaceParcels(false);
      setIsEditing(false);
      if (isCreate && newId) {
        onSelectId(newId);
      }
    } catch (e: unknown) {
      setEditError(e instanceof Error ? e.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }, [
    draft,
    geomMode,
    isCreate,
    onSelectId,
    pendingParcel,
    pendingPoint,
    permitId,
    replaceParcels,
  ]);

  const handleSoftDelete = useCallback(async () => {
    if (isCreate) return;
    if (!window.confirm('이 허가를 제외할까요? (목록에 취소선으로 남습니다)')) return;
    setDeleting(true);
    setEditError('');
    try {
      const res = await call('', 'POST', {
        service: 'publicPropertyPermitService',
        action: 'softDeletePublicPropertyPermit',
        params: { id: permitId },
      });
      const data = res?.data ?? res;
      if (!data?.success) {
        throw new Error(String(data?.error ?? '제외에 실패했습니다.'));
      }
      await reloadPublicPropertyPermits();
      onClose();
    } catch (e: unknown) {
      setEditError(e instanceof Error ? e.message : '제외에 실패했습니다.');
    } finally {
      setDeleting(false);
    }
  }, [isCreate, onClose, permitId]);

  const handleRestore = useCallback(async () => {
    if (isCreate || !display.struck) return;
    if (!window.confirm('제외를 취소하고 복원할까요?')) return;
    setRestoring(true);
    setEditError('');
    try {
      const res = await call('', 'POST', {
        service: 'publicPropertyPermitService',
        action: 'restorePublicPropertyPermit',
        params: { id: permitId },
      });
      const data = res?.data ?? res;
      if (!data?.success) {
        throw new Error(String(data?.error ?? '복원에 실패했습니다.'));
      }
      await reloadPublicPropertyPermits();
    } catch (e: unknown) {
      setEditError(e instanceof Error ? e.message : '복원에 실패했습니다.');
    } finally {
      setRestoring(false);
    }
  }, [display.struck, isCreate, permitId]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted">
      <LayerRowEditHeader
        title={isCreate ? '사용허가 등록' : '사용허가 상세'}
        isEditing={isEditing}
        isCreateMode={isCreate}
        saving={saving}
        deleting={deleting}
        restoring={restoring}
        onEdit={() => {
          setIsEditing(true);
          setEditError('');
        }}
        onSave={() => void handleSave()}
        onCancel={handleCancel}
        onDelete={isCreate || display.struck ? undefined : () => void handleSoftDelete()}
        deleteLabel="제외"
        deletingLabel="제외 중…"
        onRestore={
          !isCreate && display.struck ? () => void handleRestore() : undefined
        }
        onClose={onClose}
        serEng={PUBLIC_PROPERTY_PERMIT_OPENED_KEY}
        actionsPlacement="footer"
      />

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-auto p-2',
          display.struck && PUBLIC_PROPERTY_STRUCK_BLOCK_CLASS
        )}
      >
        {loading && !stored && !isCreate ? (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">불러오는 중</p>
        ) : null}
        {editError ? (
          <div className="mb-2 rounded border border-red-100 bg-red-50 px-2 py-1.5 text-[11px] text-red-700">
            {editError}
          </div>
        ) : null}
        <Section
          title="허가정보"
          className={cn(
            multi && 'order-2',
            !display.struck && selectedSolo?.struck && PUBLIC_PROPERTY_STRUCK_TABLE_CLASS
          )}
        >
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <Th>허가번호</Th>
                <Td>
                  <PublicPropertyMarkedText value={isEditing ? draft.permitNo : display.permitNo} />
                </Td>
                <Th>국유/공유</Th>
                <Td>
                  {isEditing ? (
                    <select
                      className={selectClass}
                      value={draft.ownership}
                      onChange={(e) =>
                        setField('ownership', e.target.value as PublicPropertyOwnership)
                      }
                    >
                      <option value="국유">국유</option>
                      <option value="공유">공유</option>
                    </select>
                  ) : (
                    <PublicPropertyMarkedText value={display.ownership} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>구분</Th>
                <Td>
                  {isEditing ? (
                    <select
                      className={selectClass}
                      value={draft.durationKind}
                      onChange={(e) =>
                        setField('durationKind', e.target.value as PublicPropertyDurationKind)
                      }
                    >
                      <option value="일시">일시</option>
                      <option value="영구">영구</option>
                    </select>
                  ) : (
                    <PublicPropertyMarkedText value={display.durationKind} />
                  )}
                </Td>
                <Th>용도</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.purpose}
                      onChange={(e) => setField('purpose', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.purpose} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>사용면적</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.useArea}
                      onChange={(e) => setField('useArea', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.useArea} suffix=" ㎡" />
                  )}
                </Td>
                <Th>사용요율</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.rate}
                      onChange={(e) => setField('rate', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.rate} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>최초허가</Th>
                <Td>
                  {isEditing ? (
                    <input
                      type="date"
                      className={dateFieldClass}
                      value={draft.firstPermitYmd}
                      onChange={(e) => setField('firstPermitYmd', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.firstPermitYmd} />
                  )}
                </Td>
                <Th>당초기간</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex flex-wrap gap-1">
                      <input
                        type="date"
                        className={dateFieldClass}
                        value={draft.periodStart}
                        onChange={(e) => setField('periodStart', e.target.value)}
                      />
                      <input
                        type="date"
                        className={dateFieldClass}
                        value={draft.periodEnd}
                        onChange={(e) => setField('periodEnd', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.periodStart} />
                      {' ~ '}
                      <PublicPropertyMarkedText value={shown.periodEnd} />
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>갱신기간</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <div className="flex flex-wrap gap-1">
                      <input
                        type="date"
                        className={dateFieldClass}
                        value={draft.renewStart}
                        onChange={(e) => setField('renewStart', e.target.value)}
                      />
                      <input
                        type="date"
                        className={dateFieldClass}
                        value={draft.renewEnd}
                        onChange={(e) => setField('renewEnd', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.renewStart} />
                      {' ~ '}
                      <PublicPropertyMarkedText value={shown.renewEnd} />
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>사용자</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.userName}
                      onChange={(e) => setField('userName', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.userName} />
                  )}
                </Td>
                <Th>연락처</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.userPhone}
                      onChange={(e) => setField('userPhone', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.userPhone} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>주소</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <AddressSearchPanel
                      layout="field"
                      compact
                      fieldDropdown="wide"
                      vworldApiKey={vworldApiKey}
                      initialQuery={draft.userAddr}
                      placeholder="주소 검색 (선택 시 소재지·필지 반영)"
                      onSelect={(item) => void handlePermitAddressSelect(item)}
                      onClear={() => {
                        setField('userAddr', '');
                        setPendingParcel(null);
                      }}
                      onQueryChange={(q) => setField('userAddr', q)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.userAddr} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>비고</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <textarea
                      className={textareaClass}
                      value={draft.remark}
                      onChange={(e) => setField('remark', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.remark} />
                  )}
                </Td>
              </tr>
            </tbody>
          </table>
        </Section>

        <Section title={multi ? '소재지' : '소재지(필지)'} className={multi ? 'order-1' : undefined}>
          {isEditing ? (
            <table className="w-full border-collapse">
              <tbody>
                <tr>
                  <Th>소재지</Th>
                  <Td colSpan={3}>
                    <AddressSearchPanel
                      layout="field"
                      compact
                      fieldDropdown="wide"
                      vworldApiKey={vworldApiKey}
                      initialQuery={draft.parcel.emd}
                      placeholder="주소 검색 (포인트)"
                      onSelect={handleSiteAddressSelect}
                      onClear={() => {
                        setParcel('emd', '');
                        setPendingPoint(null);
                      }}
                      onQueryChange={(q) => setParcel('emd', q)}
                    />
                  </Td>
                </tr>
                <tr>
                  <Th>지적면적</Th>
                  <Td colSpan={3}>
                    <input
                      className={fieldClass}
                      value={draft.parcel.cadastralArea}
                      onChange={(e) => setParcel('cadastralArea', e.target.value)}
                    />
                  </Td>
                </tr>
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground">
                    소재지
                  </th>
                  <th className="w-[88px] border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground">
                    지적면적
                  </th>
                </tr>
              </thead>
              <tbody>
                {parcelRows.map((s) => {
                  const picked = multi && (selectedSolo?.soloId ?? '') === s.soloId;
                  return (
                  <tr
                    key={s.soloId || stripHashMarks(s.addr)}
                    onClick={multi ? () => setSelectedSoloId(s.soloId) : undefined}
                    className={cn(
                      multi && 'cursor-pointer',
                      picked ? 'bg-primary/10' : multi && 'hover:bg-muted/50',
                      !display.struck && s.struck && PUBLIC_PROPERTY_STRUCK_ROW_CLASS
                    )}
                  >
                    <Td>
                      <PublicPropertyMarkedText value={s.addr} />
                    </Td>
                    <Td>
                      <PublicPropertyMarkedText value={s.landArea} suffix=" ㎡" />
                    </Td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Section>

        <Section
          title="사용료(당해)"
          className={cn(
            multi && 'order-3',
            !display.struck && selectedSolo?.struck && PUBLIC_PROPERTY_STRUCK_TABLE_CLASS
          )}
        >
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <Th>부과기간</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <div className="flex flex-wrap gap-1">
                      <input
                        type="date"
                        className={dateFieldClass}
                        value={draft.fee.chargeStart}
                        onChange={(e) => setFee('chargeStart', e.target.value)}
                      />
                      <input
                        type="date"
                        className={dateFieldClass}
                        value={draft.fee.chargeEnd}
                        onChange={(e) => setFee('chargeEnd', e.target.value)}
                      />
                      <input
                        className={cn(boxedFieldClass, 'w-16')}
                        placeholder="일수"
                        value={draft.fee.days}
                        onChange={(e) => setFee('days', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.chargeStart} />
                      {' ~ '}
                      <PublicPropertyMarkedText value={shown.fee.chargeEnd} />
                      {' ('}
                      <PublicPropertyMarkedText value={shown.fee.days} />
                      {'일)'}
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>인접지</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={boxedFieldClass}
                        placeholder="리/동"
                        value={draft.fee.adjLand}
                        onChange={(e) => setFee('adjLand', e.target.value)}
                      />
                      <input
                        className={boxedFieldClass}
                        placeholder="지번"
                        value={draft.fee.adjJibun}
                        onChange={(e) => setFee('adjJibun', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.adjLand} empty="" />
                      {stripHashMarks(shown.fee.adjLand) && stripHashMarks(shown.fee.adjJibun)
                        ? ' '
                        : null}
                      <PublicPropertyMarkedText value={shown.fee.adjJibun} empty="" />
                      {!stripHashMarks(shown.fee.adjLand) && !stripHashMarks(shown.fee.adjJibun)
                        ? '—'
                        : null}
                    </>
                  )}
                </Td>
                <Th>공시지가</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.officialPrice}
                      onChange={(e) => setFee('officialPrice', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.officialPrice} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>전년도</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.prevYearFee}
                      onChange={(e) => setFee('prevYearFee', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.prevYearFee} />
                  )}
                </Td>
                <Th>산정금액</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.assessedAmount}
                      onChange={(e) => setFee('assessedAmount', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.assessedAmount} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>증감·조정</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={boxedFieldClass}
                        placeholder="증감률"
                        value={draft.fee.changeRate}
                        onChange={(e) => setFee('changeRate', e.target.value)}
                      />
                      <input
                        className={boxedFieldClass}
                        placeholder="조정"
                        value={draft.fee.adjustFactor}
                        onChange={(e) => setFee('adjustFactor', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      {'증감 '}
                      <PublicPropertyMarkedText value={shown.fee.changeRate} />
                      {' / 조정 '}
                      <PublicPropertyMarkedText value={shown.fee.adjustFactor} />
                    </>
                  )}
                </Td>
                <Th>부과(계)</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.totalCharge}
                      onChange={(e) => setFee('totalCharge', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.totalCharge} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>사용료·부가세</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={boxedFieldClass}
                        placeholder="사용료"
                        value={draft.fee.useFee}
                        onChange={(e) => setFee('useFee', e.target.value)}
                      />
                      <input
                        className={boxedFieldClass}
                        placeholder="부가세"
                        value={draft.fee.vat}
                        onChange={(e) => setFee('vat', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.useFee} />
                      {' / '}
                      <PublicPropertyMarkedText value={shown.fee.vat} />
                    </>
                  )}
                </Td>
                <Th>국고·시</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={boxedFieldClass}
                        placeholder="국고"
                        value={draft.fee.nationalShare}
                        onChange={(e) => setFee('nationalShare', e.target.value)}
                      />
                      <input
                        className={boxedFieldClass}
                        placeholder="시"
                        value={draft.fee.cityShare}
                        onChange={(e) => setFee('cityShare', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.nationalShare} />
                      {' / '}
                      <PublicPropertyMarkedText value={shown.fee.cityShare} />
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>고지서</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.noticeIssued}
                      onChange={(e) => setFee('noticeIssued', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.noticeIssued} />
                  )}
                </Td>
              </tr>
            </tbody>
          </table>
        </Section>
      </div>

      <LayerRowEditFooter
        isEditing={isEditing}
        isCreateMode={isCreate}
        saving={saving}
        deleting={deleting}
        restoring={restoring}
        onEdit={() => {
          setIsEditing(true);
          setEditError('');
        }}
        onSave={() => void handleSave()}
        onCancel={handleCancel}
        onDelete={isCreate || display.struck ? undefined : () => void handleSoftDelete()}
        deleteLabel="제외"
        deletingLabel="제외 중…"
        onRestore={
          !isCreate && display.struck ? () => void handleRestore() : undefined
        }
        serEng={PUBLIC_PROPERTY_PERMIT_OPENED_KEY}
      />
    </div>
  );
}
