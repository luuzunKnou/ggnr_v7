'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { call } from '@/lib/api';
import {
  RoadLightingDetailSection,
  RoadLightingDetailTable,
  roadLightingDetailCell as cell,
  type RoadLightingDetailPair,
} from '../roadLighting/roadLightingDetailUi';
import type { PanelBoxDetail } from '../panelBox/panelBoxTypes';
import type { StreetLightSupplyDetail } from './streetLightTypes';

type Props = {
  id: string;
  onClose: () => void;
  onOpenPanelBox?: (key: string) => void;
};

type DetailResult = {
  id: string;
  item: StreetLightSupplyDetail | null;
  panel: PanelBoxDetail | null;
  error: string | null;
};

export function StreetLightSupplyDetailPanel({ id, onClose, onOpenPanelBox }: Props) {
  const [result, setResult] = useState<DetailResult | null>(null);
  const current = result && result.id === id ? result : null;
  const loading = current === null;
  const item = current?.item ?? null;
  const panel = current?.panel ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'streetLightService',
          action: 'getSupply',
          params: { id },
        });
        if (cancelled) return;
        const data = res?.data ?? res;
        const supply = (data?.item as StreetLightSupplyDetail | null) ?? null;
        let panelDetail: PanelBoxDetail | null = null;
        const manageNo = String(supply?.panelBox ?? '').trim();
        if (manageNo && manageNo !== '-') {
          try {
            const boxRes = await call('', 'POST', {
              service: 'panelBoxService',
              action: 'getByManageNo',
              params: { manageNo },
            });
            const boxData = boxRes?.data ?? boxRes;
            const boxId = String(boxData?.item?.id ?? '').trim();
            if (boxId && !cancelled) {
              const fullRes = await call('', 'POST', {
                service: 'panelBoxService',
                action: 'get',
                params: { id: boxId },
              });
              if (!cancelled) {
                const fullData = fullRes?.data ?? fullRes;
                panelDetail = (fullData?.item as PanelBoxDetail | null) ?? null;
              }
            }
          } catch {
            panelDetail = null;
          }
        }
        if (cancelled) return;
        setResult({ id, item: supply, panel: panelDetail, error: null });
      } catch (e: unknown) {
        if (cancelled) return;
        setResult({
          id,
          item: null,
          panel: null,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const lampBasicPairs: RoadLightingDetailPair[] = item
    ? [
        ['관리번호', cell(item.manageNo), '시설종류', cell(item.fcltType)],
        ['행정동', cell(item.hangdong), '노선', cell(item.roadLine)],
        ['세부지역', cell(item.detailArea), '분전함', cell(item.panelBox)],
        ['주소', cell(item.addr)],
      ]
    : [];

  const lampEquipPairs: RoadLightingDetailPair[] = item
    ? [
        ['분기번호', cell(item.branchNo), '램프순번', cell(item.lampSeq)],
        ['등기구종류', cell(item.fixtureType), '등기구업체', cell(item.fixtureVendor)],
        ['램프종류', cell(item.lampType), '램프용량(W)', cell(item.lampWatt)],
        ['램프수량', cell(item.lampQty), '등기구설치', cell(item.fixtureInstallYmd)],
        ['보증일자', cell(item.warrantyYmd), '등주종류', cell(item.poleType)],
        ['등주형태', cell(item.poleShape), '등주높이(m)', cell(item.poleHeightM)],
      ]
    : [];

  const lampInstallPairs: RoadLightingDetailPair[] = item
    ? [
        ['설치일자', cell(item.installYmd), '철거일자', cell(item.removeYmd)],
        ['메모', cell(item.memo)],
      ]
    : [];

  const panelBasicPairs: RoadLightingDetailPair[] = panel
    ? [
        ['관리번호', cell(panel.manageNo), '시설종류', cell(panel.fcltType)],
        ['행정동', cell(panel.hangdong), '노선', cell(panel.roadLine)],
        ['세부지역', cell(panel.detailArea), '분전함형태', cell(panel.boxType)],
        ['주소', cell(panel.addr)],
      ]
    : [];

  const panelEquipPairs: RoadLightingDetailPair[] = panel
    ? [
        ['분전함업체', cell(panel.boxVendor), '제어기종류', cell(panel.ctrlType)],
        ['제어기업체', cell(panel.ctrlVendor), '배선차단기(A)', cell(panel.wireBreakerA)],
        ['누전차단기(A)', cell(panel.leakBreakerA), '계약전력(kW)', cell(panel.contractKw)],
        ['고객번호', cell(panel.custNo), '개통번호', cell(panel.openNo)],
      ]
    : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-1.5">
        <span className="truncate text-sm font-semibold">가로등 상세 · 도로과</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
        {loading && (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">불러오는 중</p>
        )}
        {!loading && error && (
          <p className="px-1 py-2 text-[11px] text-destructive">{error}</p>
        )}
        {!loading && !error && !item && (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">항목을 찾을 수 없습니다.</p>
        )}
        {!loading && item && (
          <>
            <RoadLightingDetailSection title="기본정보">
              <RoadLightingDetailTable pairs={lampBasicPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection title="등기구·등주">
              <RoadLightingDetailTable pairs={lampEquipPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection title="설치·이력">
              <RoadLightingDetailTable pairs={lampInstallPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection
              title="소속 분전함"
              action={
                panel && onOpenPanelBox ? (
                  <button
                    type="button"
                    onClick={() => onOpenPanelBox(panel.id)}
                    className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted/50"
                  >
                    분전함 상세
                  </button>
                ) : null
              }
            >
              {panel ? (
                <>
                  <RoadLightingDetailTable pairs={panelBasicPairs} />
                  <div className="mt-2">
                    <RoadLightingDetailTable pairs={panelEquipPairs} />
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  {item.panelBox?.trim() && item.panelBox !== '-'
                    ? `분전함 «${item.panelBox}» 정보를 찾지 못했습니다.`
                    : '연결된 분전함이 없습니다.'}
                </p>
              )}
            </RoadLightingDetailSection>
          </>
        )}      </div>
    </div>
  );
}
