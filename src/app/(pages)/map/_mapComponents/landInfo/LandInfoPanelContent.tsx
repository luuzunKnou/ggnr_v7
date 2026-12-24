'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import {
  COORDINATE_SYSTEM_OPTIONS,
  openExternalMapByAddress,
  type AddressInfoPanelProps,
} from './shared';
import { transformCoordinate } from '../services/coordinateService';
import {
  fetchBuildingRegisterDetail,
  fetchLandInfoConfig,
  fetchParcelIdentityAtPoint,
  fetchParcelTabData,
  fetchPermitRows,
  type BuildingLedgerRow,
  type BuildingPermitSource,
  type BuildingRegisterMode,
  type BuildingRegisterRow,
  type ParcelTabData,
} from './api';
import { BuildingPermitPanel, BuildingRegisterPanel } from './LandInfoBuildingPanels';
import { LandInfoParcelPanel } from './LandInfoParcelPanel';
import { WimsInfoPanel } from './WimsInfoPanel';
import { loadWimsStatus } from './wimsClient';
import { withBasePath } from '@/lib/basePath';
import { formatAddressStripSidoSigungu } from '@/lib/formatAddressStripAdmin';
import { copyTextToClipboard } from '@/lib/utils';
import { findRoadAddressByJibun, getAddressFromCoord } from '../addressSearch/vworldAddressSearch';
import { prefetchClientMachineIp } from '@/lib/clientMachineIp';

function canCopyAddress(value: string | null | undefined): boolean {
  const t = String(value ?? '').trim();
  return Boolean(t) && t !== '-' && t !== '조회 중...';
}

function AddressCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    if (!canCopyAddress(text)) return;
    const ok = await copyTextToClipboard(text.trim());
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1500);
  }, [text]);

  const disabled = !canCopyAddress(text);
  const label = copied ? '복사됨' : '복사';

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
    >
      {copied ? <Check className="h-3 w-3 text-primary" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
    </button>
  );
}

type TabId = 'parcel' | 'buildingLedger' | 'buildingPermit';

const TAB_LABELS: { id: TabId; label: string }[] = [
  { id: 'parcel', label: '필지정보' },
  { id: 'buildingLedger', label: '건축물대장' },
  { id: 'buildingPermit', label: '건축인허가' },
];

/** 법정동 전체 주소 여부 (시·도 + 읍·면·동·리) */
function isLikelyFullParcelAddress(value: string): boolean {
  const t = value.trim();
  if (t.length < 8) return false;
  return /(도|특별|광역|자치)/u.test(t) && /(읍|면|동|리)/u.test(t);
}

/** 브이월드·탭 행 → 「법정동명 + 본번-부번」 전체 지번 */
function composeFullJibunFromRow(row: Record<string, unknown> | undefined): string {
  if (!row) return '';
  const ld = String(row.ldCodeNm ?? '').trim();
  const lot = String(row.mnnmSlno ?? '').trim();
  if (ld && lot) return `${ld} ${lot}`;
  if (ld) return ld;
  const jibun = String(row.jibun ?? '').trim();
  return isLikelyFullParcelAddress(jibun) ? jibun : '';
}

function pickDisplayJibunAddress(args: {
  parcelData: ParcelTabData;
  propJibun: string | null | undefined;
  resolvedJibun: string | null;
}): string {
  const fromTab =
    composeFullJibunFromRow(args.parcelData.characteristics[0]) ||
    composeFullJibunFromRow(args.parcelData.possessions[0]) ||
    composeFullJibunFromRow(args.parcelData.prices[0]) ||
    composeFullJibunFromRow(args.parcelData.landUses[0]);
  const raw = (() => {
    if (fromTab) return fromTab;
    const prop = String(args.propJibun ?? '').trim();
    const resolved = String(args.resolvedJibun ?? '').trim();
    if (isLikelyFullParcelAddress(prop)) return prop;
    if (isLikelyFullParcelAddress(resolved)) return resolved;
    if (prop.length >= resolved.length && prop) return prop;
    return resolved || prop || '';
  })();
  if (!raw) return '-';
  // 시·도·시·군·구 제거 → 읍·면·동·리·번지
  return formatAddressStripSidoSigungu(raw) || raw;
}


export function LandInfoPanelContent({
  coordinate,
  viewProjection,
  jibun,
  road,
  buildingName,
  loading,
  pnu: pnuFromContext,
}: AddressInfoPanelProps & { pnu?: string | null }) {
  const [selectedCrs, setSelectedCrs] = useState('EPSG:4326');
  const [activeTab, setActiveTab] = useState<TabId>('parcel');

  const [resolvedPnu, setResolvedPnu] = useState<string | null>(pnuFromContext ?? null);
  const [resolvedParcelJibun, setResolvedParcelJibun] = useState<string | null>(null);
  /** 건축물대장 재조회 트리거에서 제외 — 표시용 힌트만 (PNU로 조회) */
  const resolvedParcelJibunRef = useRef<string | null>(null);
  const jibunPropRef = useRef(jibun);
  resolvedParcelJibunRef.current = resolvedParcelJibun;
  jibunPropRef.current = jibun;
  /** 우클릭 prop 도로명이 비었을 때 패널이 키로 재조회한 값 */
  const [resolvedRoad, setResolvedRoad] = useState<string | null>(null);
  const [vworldKey, setVworldKey] = useState('');
  const [dataPortalKey, setDataPortalKey] = useState('');
  const [mapConfigReady, setMapConfigReady] = useState(false);
  /** 필지번호당 서버 연계(이력) 1회만 — vworldKey 후속 변경으로 중복 적재 방지 */
  const linkageFetchedPnuRef = useRef('');

  useEffect(() => {
    prefetchClientMachineIp();
  }, []);

  const [parcelError, setParcelError] = useState<string | null>(null);
  const [parcelFetching, setParcelFetching] = useState(false);
  const [identityResolving, setIdentityResolving] = useState(false);
  const [parcelData, setParcelData] = useState<ParcelTabData>({
    characteristics: [],
    landUses: [],
    prices: [],
    possessions: [],
  });

  const [buildingRegisterSource, setBuildingRegisterSource] = useState<'seum' | 'portal' | null>(
    null
  );
  const [buildingRegisterMode, setBuildingRegisterMode] = useState<BuildingRegisterMode>(null);
  const [buildingRegisterBuildings, setBuildingRegisterBuildings] = useState<BuildingRegisterRow[]>(
    []
  );
  const [buildingRegisterChildren, setBuildingRegisterChildren] = useState<BuildingRegisterRow[]>(
    []
  );
  const [buildingLedgerNotice, setBuildingLedgerNotice] = useState<string | null>(null);
  /** true only while 요청 진행 중 — 빈 결과([])와 구분 */
  const [buildingLedgerFetching, setBuildingLedgerFetching] = useState(false);
  const [buildingRegisterReloadKey, setBuildingRegisterReloadKey] = useState(0);

  const [permitRows, setPermitRows] = useState<BuildingLedgerRow[]>([]);
  const [permitSource, setPermitSource] = useState<BuildingPermitSource>(null);
  const [permitNotice, setPermitNotice] = useState<string | null>(null);
  const [permitFetching, setPermitFetching] = useState(false);
  const effectivePnu = pnuFromContext ?? resolvedPnu;
  const effectivePnuRaw = String(effectivePnu ?? '').trim();
  const eumPnu = /^\d{19}$/.test(effectivePnuRaw) ? effectivePnuRaw : '';
  const [embedKind, setEmbedKind] = useState<'eum' | 'plan' | 'wims' | null>(null);
  const [wimsEnabled, setWimsEnabled] = useState(false);
  const [wimsConnected, setWimsConnected] = useState<boolean | null>(null);
  const [wimsStatusLoaded, setWimsStatusLoaded] = useState(false);
  const eumFrameRef = useRef<HTMLIFrameElement>(null);
  const prevEumPnuRef = useRef(eumPnu);

  useEffect(() => {
    const prev = prevEumPnuRef.current;
    prevEumPnuRef.current = eumPnu;
    // 같은 필지의 번호가 늦게 채워지는 경우는 유지. 다른 필지로 바뀌면 탭을 필지정보로 돌린다.
    if (!prev || prev === eumPnu) return;
    setEmbedKind(null);
  }, [eumPnu]);

  useEffect(() => {
    let alive = true;
    void loadWimsStatus().then((status) => {
      if (!alive) return;
      setWimsEnabled(status.enabled);
      setWimsConnected(status.connected);
      setWimsStatusLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!eumPnu || (embedKind !== 'eum' && embedKind !== 'plan')) return;
    const frame = eumFrameRef.current;
    if (!frame) return;
    const view = embedKind === 'plan' ? '&view=plan' : '';
    frame.src = withBasePath(`/api/land-eum/page?pnu=${encodeURIComponent(eumPnu)}${view}`);
  }, [embedKind, eumPnu]);

  const xy = useMemo(() => {
    const transformed = transformCoordinate(coordinate, viewProjection, selectedCrs);
    if (!transformed) return null;
    return { x: transformed[0], y: transformed[1] };
  }, [coordinate, viewProjection, selectedCrs]);
  const wgs84 = useMemo(
    () => transformCoordinate(coordinate, viewProjection, 'EPSG:4326'),
    [coordinate, viewProjection]
  );

  useEffect(() => {
    let alive = true;
    fetchLandInfoConfig().then((cfg) => {
      if (!alive) return;
      setVworldKey(cfg.vworldKey);
      setDataPortalKey(cfg.dataPortalKey);
      setMapConfigReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    /** 새 우클릭 시 부모 pnu가 null로 리셋되므로, 이전 필지 resolved 잔존 방지 */
    if (!pnuFromContext) setResolvedPnu(null);
    setResolvedParcelJibun(null);
    setIdentityResolving(true);
    fetchParcelIdentityAtPoint(coordinate, viewProjection)
      .then((id) => {
        if (!alive) return;
        if (!pnuFromContext) setResolvedPnu(id.pnu);
        setResolvedParcelJibun(id.jibunFromParcel);
      })
      .finally(() => {
        if (alive) setIdentityResolving(false);
      });
    return () => {
      alive = false;
    };
  }, [coordinate, viewProjection, pnuFromContext]);

  /** 다른 필지 우클릭 시 — 이전 필지 캐시로 지번·표가 남는 것 방지 (탭이 필지정보가 아니어도) */
  useEffect(() => {
    linkageFetchedPnuRef.current = '';
    setParcelData({
      characteristics: [],
      landUses: [],
      prices: [],
      possessions: [],
    });
    setParcelError(null);
    setBuildingRegisterSource(null);
    setBuildingRegisterMode(null);
    setBuildingRegisterBuildings([]);
    setBuildingRegisterChildren([]);
    setBuildingLedgerNotice(null);
    setPermitRows([]);
    setPermitSource(null);
    setPermitNotice(null);
    setResolvedRoad(null);
  }, [effectivePnu]);

  useEffect(() => {
    if (!effectivePnu || !mapConfigReady) return;
    let alive = true;
    const pnu = String(effectivePnu).trim();
    const skipServerLinkage = linkageFetchedPnuRef.current === pnu;
    if (!skipServerLinkage) linkageFetchedPnuRef.current = pnu;
    setParcelFetching(true);
    setParcelError(null);
    fetchParcelTabData({ pnu, vworldKey, skipServerLinkage })
      .then((data) => {
        if (!alive) return;
        setParcelData(data);
        setParcelError(null);
      })
      .catch(() => {
        if (!alive) return;
        setParcelError('필지정보를 불러오지 못했습니다.');
      })
      .finally(() => {
        if (alive) setParcelFetching(false);
      });
    return () => {
      alive = false;
    };
  }, [effectivePnu, vworldKey, mapConfigReady]);

  useLayoutEffect(() => {
    if (activeTab !== 'buildingLedger') {
      setBuildingLedgerFetching(false);
      return;
    }
    if (!effectivePnu) return;
    setBuildingLedgerFetching(true);
  }, [activeTab, effectivePnu]);

  useEffect(() => {
    if (activeTab !== 'buildingLedger') return;
    if (!effectivePnu) return;
    let alive = true;
    const jibunHint =
      String(resolvedParcelJibunRef.current ?? '').trim() ||
      String(jibunPropRef.current ?? '').trim() ||
      undefined;
    fetchBuildingRegisterDetail({
      pnu: effectivePnu,
      jibun: jibunHint,
    })
      .then((res) => {
        if (!alive) return;
        setBuildingRegisterSource(res.source);
        setBuildingRegisterMode(res.mode);
        setBuildingRegisterBuildings(res.buildings);
        setBuildingRegisterChildren(res.children);
        setBuildingLedgerNotice(res.notice ?? null);
      })
      .catch(() => {
        if (!alive) return;
        setBuildingRegisterSource(null);
        setBuildingRegisterMode(null);
        setBuildingRegisterBuildings([]);
        setBuildingRegisterChildren([]);
        setBuildingLedgerNotice(null);
      })
      .finally(() => {
        if (alive) setBuildingLedgerFetching(false);
      });
    return () => {
      alive = false;
      setBuildingLedgerFetching(false);
    };
  }, [activeTab, effectivePnu, buildingRegisterReloadKey]);

  useLayoutEffect(() => {
    if (activeTab !== 'buildingPermit') {
      setPermitFetching(false);
      return;
    }
    if (!effectivePnu) return;
    setPermitFetching(true);
  }, [activeTab, effectivePnu]);

  useEffect(() => {
    if (activeTab !== 'buildingPermit') return;
    if (!effectivePnu) return;
    let alive = true;
    fetchPermitRows({ pnu: effectivePnu, dataPortalKey })
      .then((res) => {
        if (!alive) return;
        setPermitRows(res.rows);
        setPermitSource(res.source);
        setPermitNotice(res.notice ?? null);
      })
      .catch(() => {
        if (!alive) return;
        setPermitRows([]);
        setPermitSource(null);
        setPermitNotice(null);
      })
      .finally(() => {
        if (alive) setPermitFetching(false);
      });
    return () => {
      alive = false;
      setPermitFetching(false);
    };
  }, [activeTab, effectivePnu, dataPortalKey]);

  const displayJibunAddress = useMemo(
    () =>
      pickDisplayJibunAddress({
        parcelData,
        propJibun: jibun,
        resolvedJibun: resolvedParcelJibun,
      }),
    [parcelData, jibun, resolvedParcelJibun]
  );

  // 우클릭 context에 도로명이 없으면 — 역지오코딩 재시도 후, 지번 검색으로 road 보강
  useEffect(() => {
    const fromProp = String(road ?? '').trim();
    if (fromProp) {
      setResolvedRoad(null);
      return;
    }
    if (!vworldKey || !wgs84) return;
    setResolvedRoad(null);
    let alive = true;
    const [lon, lat] = wgs84;
    (async () => {
      try {
        const result = await getAddressFromCoord(lon, lat, { apiKey: vworldKey });
        let roadText = result?.road?.trim() || '';
        if (!roadText) {
          const roadOnly = await getAddressFromCoord(lon, lat, { apiKey: vworldKey, type: 'ROAD' });
          roadText = roadOnly?.road?.trim() || '';
        }
        if (!roadText) {
          const jibunHint =
            result?.jibun?.trim() ||
            String(jibun ?? '').trim() ||
            String(resolvedParcelJibun ?? '').trim() ||
            displayJibunAddress;
          if (jibunHint && jibunHint !== '-') {
            roadText =
              (await findRoadAddressByJibun(jibunHint, { apiKey: vworldKey, lon, lat }))?.trim() ||
              '';
          }
        }
        if (alive) setResolvedRoad(roadText || null);
      } catch {
        if (alive) setResolvedRoad(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [road, vworldKey, wgs84, jibun, resolvedParcelJibun, displayJibunAddress]);

  const displayRoadAddress = useMemo(() => {
    const raw = String(road ?? resolvedRoad ?? '').trim();
    if (!raw) return '-';
    return formatAddressStripSidoSigungu(raw) || raw;
  }, [road, resolvedRoad]);

  /** 외부 지도 검색용 — 지번만 (도로명은 검색 결과가 여러 개 뜸) */
  const externalMapSearchQuery = useMemo(() => {
    const fromTab =
      composeFullJibunFromRow(parcelData.characteristics[0]) ||
      composeFullJibunFromRow(parcelData.possessions[0]) ||
      composeFullJibunFromRow(parcelData.prices[0]) ||
      composeFullJibunFromRow(parcelData.landUses[0]);
    return (
      fromTab ||
      String(jibun ?? '').trim() ||
      String(resolvedParcelJibun ?? '').trim()
    );
  }, [parcelData, jibun, resolvedParcelJibun]);

  const tabBody = useMemo(() => {
    if (!effectivePnu) {
      if (identityResolving || loading) {
        return (
          <div className="flex h-full min-h-[120px] items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> 필지 식별 중...
          </div>
        );
      }
      return <p className="text-xs text-rose-600">필지 PNU를 찾지 못했습니다.</p>;
    }
    if (activeTab === 'parcel') {
      return (
        <LandInfoParcelPanel
          pnu={effectivePnu}
          vworldKey={vworldKey}
          resolveLoading={loading || identityResolving}
          parcelData={parcelData}
          parcelFetching={parcelFetching}
          parcelError={parcelError}
        />
      );
    }
    if (activeTab === 'buildingLedger') {
      return (
        <BuildingRegisterPanel
          pnu={effectivePnu || ''}
          fetching={buildingLedgerFetching}
          notice={buildingLedgerNotice}
          source={buildingRegisterSource}
          mode={buildingRegisterMode}
          buildings={buildingRegisterBuildings}
          childRows={buildingRegisterChildren}
          onResetRoot={() => setBuildingRegisterReloadKey((k) => k + 1)}
        />
      );
    }
    return (
      <BuildingPermitPanel
        fetching={permitFetching}
        notice={permitNotice}
        source={permitSource}
        rows={permitRows}
      />
    );
  }, [
    activeTab,
    identityResolving,
    buildingLedgerFetching,
    buildingLedgerNotice,
    buildingRegisterBuildings,
    buildingRegisterChildren,
    buildingRegisterMode,
    buildingRegisterSource,
    effectivePnu,
    loading,
    parcelData,
    parcelError,
    parcelFetching,
    permitFetching,
    permitNotice,
    permitRows,
    permitSource,
    vworldKey,
  ]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-sm text-foreground">
      <section className="px-3 py-2 border-b border-border">
        <div className="space-y-2 text-[12px] text-foreground">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="shrink-0 w-12 text-center text-[10px] font-semibold py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              지번
            </span>
            <span className="min-w-0 flex-1 break-all">{loading ? '조회 중...' : displayJibunAddress}</span>
            {!loading ? <AddressCopyButton text={displayJibunAddress} /> : null}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="shrink-0 w-12 text-center text-[10px] font-semibold py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
              도로명
            </span>
            <span className="min-w-0 flex-1 break-all">{loading ? '조회 중...' : displayRoadAddress}</span>
            {!loading ? <AddressCopyButton text={displayRoadAddress} /> : null}
          </div>
          {buildingName ? <div>건물명: {buildingName}</div> : null}
        </div>
        <div className="mt-2 flex items-center gap-2 min-w-0">
          <select
            value={selectedCrs}
            onChange={(e) => setSelectedCrs(e.target.value)}
            className="text-[11px] border border-border bg-background text-foreground rounded px-1 py-0.5 max-w-[130px] shrink-0"
            title="좌표계"
          >
            {COORDINATE_SYSTEM_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.shortLabel}
              </option>
            ))}
          </select>
          <span className="min-w-0 flex-1 text-[11px] text-muted-foreground font-mono truncate">
            {xy ? `${xy.x.toFixed(4)}, ${xy.y.toFixed(4)}` : '-'}
          </span>
          <AddressCopyButton text={xy ? `${xy.x.toFixed(4)}, ${xy.y.toFixed(4)}` : '-'} />
        </div>
      </section>

      <section className="px-3 py-2 border-b border-border">
        <div className="flex w-full gap-1">
          <button
            type="button"
            onClick={() => openExternalMapByAddress('naver', externalMapSearchQuery)}
            disabled={!externalMapSearchQuery}
            className="flex-1 min-w-0 flex items-center justify-center h-9 rounded overflow-hidden hover:bg-muted disabled:opacity-50"
            aria-label="네이버 지도"
            title="네이버 지도"
          >
            <img src={withBasePath('/image/addressInfoIcon/naverMap_icon.svg')} alt="" className="w-5 h-5 object-contain" />
          </button>
          <button
            type="button"
            onClick={() => openExternalMapByAddress('kakao', externalMapSearchQuery)}
            disabled={!externalMapSearchQuery}
            className="flex-1 min-w-0 flex items-center justify-center h-9 rounded overflow-hidden hover:bg-muted disabled:opacity-50"
            aria-label="카카오 지도"
            title="카카오 지도"
          >
            <img src={withBasePath('/image/addressInfoIcon/kakaoMap_icon.svg')} alt="" className="w-5 h-5 object-contain" />
          </button>
          <button
            type="button"
            onClick={() => openExternalMapByAddress('google', externalMapSearchQuery)}
            disabled={!externalMapSearchQuery}
            className="flex-1 min-w-0 flex items-center justify-center h-9 rounded overflow-hidden hover:bg-muted disabled:opacity-50"
            aria-label="구글 지도"
            title="구글 지도"
          >
            <img src={withBasePath('/image/addressInfoIcon/googleMap_icon.svg')} alt="" className="w-5 h-5 object-contain" />
          </button>
        </div>
      </section>

      <section className="flex-1 min-h-0 flex flex-col">
        <div className="flex border-b border-border shrink-0">
          {TAB_LABELS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setEmbedKind(null);
                setActiveTab(tab.id);
              }}
              title={tab.label}
              className={`flex-1 min-w-0 whitespace-nowrap px-1 py-2 text-[11px] border-b-2 -mb-px ${
                !embedKind && activeTab === tab.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (!eumPnu) return;
              setEmbedKind('eum');
            }}
            disabled={!eumPnu}
            title="토지이음"
            className={`flex-1 min-w-0 whitespace-nowrap px-1 py-2 text-[11px] border-b-2 -mb-px disabled:opacity-50 ${
              embedKind === 'eum'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            토지이음
          </button>
          <button
            type="button"
            onClick={() => {
              if (!eumPnu) return;
              setEmbedKind('plan');
            }}
            disabled={!eumPnu}
            title="도시계획도"
            className={`flex-1 min-w-0 whitespace-nowrap px-1 py-2 text-[11px] border-b-2 -mb-px disabled:opacity-50 ${
              embedKind === 'plan'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            도시계획도
          </button>
          <button
            type="button"
            onClick={() => {
              if (!eumPnu) return;
              setEmbedKind('wims');
            }}
            disabled={!eumPnu}
            title="수용가 정보"
            className={`flex-1 min-w-0 cursor-pointer whitespace-nowrap px-1 py-2 text-[11px] border-b-2 -mb-px disabled:opacity-50 ${
              embedKind === 'wims'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            수용가 정보
          </button>
        </div>
        {embedKind === 'wims' && eumPnu ? (
          <WimsInfoPanel
            pnu={eumPnu}
            connected={wimsConnected}
            configured={wimsEnabled}
            statusLoaded={wimsStatusLoaded}
          />
        ) : embedKind && eumPnu ? (
          <iframe
            ref={eumFrameRef}
            title={embedKind === 'plan' ? '도시계획도' : '토지이음'}
            className="min-h-0 w-full flex-1 bg-white"
          />
        ) : (
          <div className="flex-1 min-h-0 overflow-auto bg-background p-2">{tabBody}</div>
        )}
      </section>
    </div>
  );
}
