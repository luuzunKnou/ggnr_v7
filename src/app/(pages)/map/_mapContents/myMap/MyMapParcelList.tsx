'use client';

/**
 * 나의지도 상세 패널 «필지목록» — 주소 방식 Excel 레이어에서 한 행(ogc_fid)에 속한 필지들.
 *
 * 점용대장 상세의 필지목록 UI 를 복사해 나의지도 전용으로 둔다 (점용대장 쪽 수정이 서로 번지지 않게).
 *   원본: occupationLedger/OccupationLedgerParcelList.tsx · OccupationLedgerCollapsibleSection.tsx
 *         occupationLedger/occupationLedgerListWidth.ts (목록 높이)
 * 읽기 전용(추가·삭제 없음).
 * 필지를 누르면 상세 패널의 선택 강조(지도 선택 효과)가 그 필지 하나로 바뀌고 이동한다.
 * 같은 필지를 다시 누르면 행 전체 강조로 되돌린다.
 * 필지목록 테이블이 없는 레이어(SHP·좌표 방식·이전에 올린 레이어)에서는 아무것도 그리지 않는다.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import { getRowValueByField } from '../../_mapComponents/standard/defineLayerRowUtils';

/** 필지 한 줄. geometry3857: GeoJSON 도형(EPSG:3857), 못 찾은 필지는 null */
type MyMapParcelItem = {
  id: number;
  address: string;
  geometry3857: Record<string, unknown> | null;
};
type ServerParcel = { id: number; address: string; geom: Record<string, unknown> | null };
type LoadState = { key: string; available: boolean; items: MyMapParcelItem[] };

/** 필지목록 — 약 7행(21.7rem)까지, 초과 시 세로 스크롤 (점용대장과 같음) */
const PARCEL_LIST_MAX_HEIGHT_CLASS = 'max-h-[21.7rem]';

// ── 접는 머리 «필지목록 (N)» — 0건이면 접힌 채 시작 ─────────────────
function ParcelCollapsibleSection({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? count > 0;
  return (
    <section className="mt-3">
      <div className="-mx-1 mb-1 flex min-h-7 items-center gap-1">
        <button
          type="button"
          onClick={() => setUserOpen(!open)}
          className="standard-detail-section-toggle"
          title={open ? `${title} 접기` : `${title} 펼치기`}
          aria-expanded={open}
        >
          {open ? (
            <ChevronDown className="standard-detail-section-chevron" />
          ) : (
            <ChevronRight className="standard-detail-section-chevron" />
          )}
          <span className="standard-detail-section-toggle-label">
            {title} ({count.toLocaleString()})
          </span>
        </button>
      </div>
      {open ? children : null}
    </section>
  );
}

// ── 번호·주소 표 ────────────────────────────────────────────────
function ParcelTable({
  items,
  selectedIdx,
  onClick,
}: {
  items: MyMapParcelItem[];
  selectedIdx: number | null;
  onClick: (item: MyMapParcelItem, idx: number) => void;
}) {
  const gridTemplateColumns = '2.25rem minmax(0,1fr)';
  if (items.length === 0) {
    return (
      <p className="rounded border border-dashed border-border bg-muted/40 px-2 py-4 text-center text-[11px] text-muted-foreground">
        등록된 필지가 없습니다.
      </p>
    );
  }
  return (
    <div
      className={cn(
        'w-full overflow-x-auto overflow-y-auto rounded border border-border text-[11px] scrollbar-thin',
        PARCEL_LIST_MAX_HEIGHT_CLASS
      )}
    >
      <div className="grid h-8 items-center border-b border-border bg-muted" style={{ gridTemplateColumns }}>
        <div className="px-1 text-center font-semibold text-foreground">번호</div>
        <div className="min-w-0 px-2 text-left font-semibold text-foreground">주소</div>
      </div>
      {items.map((item, idx) => {
        const selected = selectedIdx === idx;
        const located = Boolean(item.geometry3857);
        return (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            onClick={() => onClick(item, idx)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick(item, idx);
              }
            }}
            title={
              located
                ? selected
                  ? '다시 누르면 행 전체 강조로 돌아갑니다'
                  : '클릭하면 이 필지만 지도에 강조합니다'
                : '필지를 찾지 못해 위치가 없습니다'
            }
            className={cn(
              'grid min-h-8 items-center border-b border-border last:border-b-0',
              located ? 'cursor-pointer hover:bg-muted/50' : 'cursor-default',
              selected && 'bg-primary/5 text-primary'
            )}
            style={{ gridTemplateColumns }}
          >
            <div className="px-1 text-center tabular-nums text-muted-foreground">{idx + 1}</div>
            <div
              className="min-w-0 whitespace-normal break-keep px-2 py-1 text-left leading-snug [overflow-wrap:anywhere]"
              title={item.address}
            >
              {item.address || '—'}
              {!located && <span className="ml-1 text-amber-600">· 위치 없음</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

type Props = {
  tableName: string;
  row: Record<string, unknown>;
  /** 상세 패널 선택 강조를 이 도형(EPSG:3857)으로 바꾼다. null 이면 행 전체 강조로 */
  highlightGeom3857: (geom: Record<string, unknown> | null) => void;
};

export function MyMapParcelList({ tableName, row, highlightGeom3857 }: Props) {
  const rawId = getRowValueByField(row, 'ogc_fid');
  const parentId = rawId == null || String(rawId).trim() === '' ? NaN : Number(rawId);
  const key = Number.isInteger(parentId) ? `${tableName}|${parentId}` : '';
  const [state, setState] = useState<LoadState>({ key: '', available: false, items: [] });
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  useEffect(() => {
    // 다른 행으로 바뀌면 선택 해제 (행 강조는 상세 패널이 새 행으로 다시 그린다)
    setSelectedIdx(null);
    if (!key) return;
    let cancelled = false;
    void call('', 'POST', {
      service: 'myMapService',
      action: 'listMyLayerParcels',
      params: { tableName, parentId },
    })
      .then((res) => {
        if (cancelled) return;
        const d = (res?.data ?? res) as { available?: boolean; parcels?: ServerParcel[] };
        const items: MyMapParcelItem[] = (Array.isArray(d?.parcels) ? d.parcels : []).map((p) => ({
          id: Number(p.id),
          address: String(p.address ?? ''),
          geometry3857: p.geom ?? null,
        }));
        setState({ key, available: Boolean(d?.available), items });
      })
      .catch(() => {
        if (!cancelled) setState({ key, available: false, items: [] });
      });
    return () => {
      cancelled = true;
    };
    // parentId 는 key 에 들어 있다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tableName]);

  const ready = Boolean(key) && state.key === key;
  if (!ready || !state.available) return null;
  return (
    <div className="px-4 pb-3">
      <ParcelCollapsibleSection key={`jijuk:${key}`} title="필지목록" count={state.items.length}>
        <ParcelTable
          items={state.items}
          selectedIdx={selectedIdx}
          onClick={(item, idx) => {
            if (!item.geometry3857) return;
            if (selectedIdx === idx) {
              setSelectedIdx(null);
              highlightGeom3857(null);
              return;
            }
            setSelectedIdx(idx);
            highlightGeom3857(item.geometry3857);
          }}
        />
      </ParcelCollapsibleSection>
    </div>
  );
}
