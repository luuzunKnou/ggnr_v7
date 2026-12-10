'use client';

import React, { useRef, useCallback, useState, useEffect, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Ellipsis, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { call } from '@/lib/api';
import { sidebarServicePolicy } from '@/lib/accessClient';
import { useMyAccessSnapshot } from '@/hooks/useMyAccessSnapshot';
import { ResourceAccessDeniedDialog } from '@/app/(pages)/_components/AccessRequest';
import { getOpenedKeyForSerEng } from '@/lib/mapServiceOpened';
import {
  buildMapSidebarNavEntries,
  MAP_SIDEBAR_GROUPS,
  MAP_SIDEBAR_GROUP_SYSTEM_KEYS,
  type MapSidebarGroupDef,
} from '@/lib/mapSidebarGroups';
import { openShapeEditorMapWindow } from '@/lib/shapeEditorWindow';
import { requestCloseMapFloatingDetail } from './mapFloatingDetailEvent';
import {
  hasProtoUnreadNotifications,
  PROTO_NOTIF_CHANGED_EVENT,
} from '../_mapContents/bizNotif/bizNotifStore';
import { ImportantNotifSidebarBubble } from '../_mapContents/prototypes/UserAccountProtoPanel';
import { withBasePath } from '@/lib/basePath';
import { MAP_SIDEBAR_WIDTH } from '@/lib/mapSidebarLayout';

/** ser_eng 와 serviceListIcon 파일명이 다를 때 */
const SERVICE_ICON_ALIASES: Record<string, string> = {
  radiationShelter: 'radiation',
};

type ServiceItem = {
  ser_eng: string | null;
  ser_kor: string | null;
  ser_svg: string | null;
  ser_is_private?: boolean | null;
};

interface SidebarButtonProps {
  icon: React.ReactNode;
  label: React.ReactNode;
  /** title·aria용 평문 (label이 노드일 때) */
  labelText?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  isActive?: boolean;
  disabled?: boolean;
  /** true면 아이콘만 (하단 알림·사용자) */
  iconOnly?: boolean;
  /** 그룹 자녀 등 — 세로를 줄여 한 화면에 맞춤 */
  compact?: boolean;
  /** 그룹 펼침 여부 */
  expanded?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

function SidebarButton({
  icon,
  label,
  labelText,
  onClick,
  isActive,
  disabled,
  iconOnly,
  compact,
  expanded,
  className,
  style,
}: SidebarButtonProps) {
  const labelPlain =
    labelText?.replace(/\n/g, ' ') ??
    (typeof label === 'string' ? label.replace(/\n/g, ' ') : '');
  const hasCustomBg = style?.backgroundColor != null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={labelPlain}
      aria-label={labelPlain}
      aria-expanded={expanded}
      className={cn(
        'relative flex w-full flex-col items-center justify-center text-white/90 transition-colors hover:text-white',
        hasCustomBg ? 'hover:brightness-110' : 'hover:bg-white/10',
        iconOnly ? 'py-2.5' : compact ? 'py-1' : 'pb-[7px] pt-[7px]',
        disabled && 'pointer-events-none cursor-not-allowed opacity-35 hover:bg-transparent',
        className,
        /* className 뒤에 두어 선택·펼침 색이 덮이지 않게 */
        isActive && !hasCustomBg && '!bg-white/25 text-white',
        isActive && hasCustomBg && 'text-white ring-1 ring-inset ring-white/35'
      )}
      style={{ width: MAP_SIDEBAR_WIDTH, ...style }}
    >
      {iconOnly ? (
        icon
      ) : (
        <span className="relative inline-flex max-w-full flex-col items-center justify-center">
          <span className="relative flex items-center justify-center">{icon}</span>
          <span
            className={cn(
              'break-keep whitespace-pre-line px-0.5 text-center font-light leading-tight',
              compact ? 'mt-0.5 text-[9.5px]' : 'mt-1 text-[10.5px]'
            )}
          >
            {label}
          </span>
        </span>
      )}
    </button>
  );
}

/** 점 레이어 톤 · 메뉴명에 맞춘 폭 */
const SIDEBAR_DROPDOWN_MIN_WIDTH = 148;
const SIDEBAR_DROPDOWN_MAX_WIDTH = 176;
/** 드롭다운 목록 아이콘 — 동일 박스·굵기 */
const SIDEBAR_DROPDOWN_ICON_SIZE = 16;
const SIDEBAR_DROPDOWN_ICON_STROKE = 2;
/** public/image/serviceListIcon 에 파일 있는 키 — 목록은 파일 아이콘 우선(굵기 통일) */
const SERVICE_ICON_FILE_KEYS = new Set([
  'aerialDrone',
  'aerialManage',
  'aerialOrtho',
  'aerialPanorama',
  'aerialSatellite',
  'aerialView',
  'bikeRoad',
  'buildInfra',
  'buildPublicLand',
  'changeHistory',
  'dataQuery',
  'developmentCharge',
  'hospital',
  'jsjWaterLevel',
  'nsrWaterLevel',
  'parcelAnalysis',
  'publicNglFeeList',
  'publicOccupationLedger',
  'radiation',
  'riverBasicPlan',
  'riverConstructionLedger',
  'riverCrossSection',
  'riverIllegalOccupation',
  'riverLongSection',
  'riverTax',
  'riverUseLedger',
  'roadCCTV',
  'roadDoc',
  'roadFlow',
  'roadFMS',
  'roadFrontageBuilding',
  'roadFrontageMarker',
  'roadInfra',
  'roadLedger',
  'roadNglFeeList',
  'roadOccupationLedger',
  'roadReward',
  'roadTax',
  'roadUseLedger',
  'roadWorkHandbook',
  'safetyBedState',
  'safetyFac',
  'safetyInfo',
  'safetyMap',
  'safetyWater',
  'securityLight',
  'shootingApproval',
  'shootingRequest',
  'sidebarGroupLandProperty',
  'sidebarGroupLighting',
  'sidebarGroupQueryHistory',
  'sidebarGroupRoad',
  'sidebarGroupSafety',
  'sidebarGroupSpatial',
  'sidebarGroupWorkTools',
  'smallRiverBasicPlan',
  'smallRiverCrossSection',
  'smallRiverLongSection',
  'steepSlopeSafety',
  'streetLight',
  'tifManager',
  'underWaterUse',
  'unpaidLandCompensation',
  'usageDataAs',
  'useFee',
  'useFeeProto',
  'useLedgerProto',
  'userAccount',
  'villagePatrol',
  'waterNglFeeList',
  'waterOccupationLedger',
  'waterPlaySign',
]);

/**
 * 좌측 고정 사이드바
 * - 도로 시스템: 부모 호버 시 오른쪽에 자녀 드롭다운(아코디언 아님)
 */
export function MapSidebar({ indexLogoSrc }: { indexLogoSrc: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawOpened = searchParams.get('opened')?.split(',').filter(Boolean) || [];
  const openedWindows = rawOpened.map((w) => (w === 'dataQuery' ? 'standardList' : w));
  const myInfoAnchorRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [protoNotifUnread, setProtoNotifUnread] = useState(false);
  /** 호버로 연 그룹 id */
  const [hoverGroupId, setHoverGroupId] = useState<string | null>(null);
  const [hoverTop, setHoverTop] = useState(0);

  useEffect(() => {
    const sync = () => setProtoNotifUnread(hasProtoUnreadNotifications());
    sync();
    window.addEventListener(PROTO_NOTIF_CHANGED_EVENT, sync);
    return () => window.removeEventListener(PROTO_NOTIF_CHANGED_EVENT, sync);
  }, []);

  const [serviceListConfig, setServiceListConfig] = useState<ServiceItem[]>([]);
  const [systemList, setSystemList] = useState<{ sys_key: string; serviceList?: string[] }[]>([]);
  const [deniedSerOpen, setDeniedSerOpen] = useState(false);
  const [deniedSerEng, setDeniedSerEng] = useState('');
  const [bootProject, setBootProject] = useState('');
  const { snapshot, reload } = useMyAccessSnapshot();
  const systemKeyFromUrl = searchParams.get('system') ?? '';

  const fetchServiceList = useCallback(() => {
    call('', 'POST', { service: 'configService', action: 'getServiceList', params: {} })
      .then((res) => {
        const data = res?.data ?? res;
        const ser = Array.isArray(data?.ser) ? data.ser : [];
        setServiceListConfig(
          ser.map(
            (s: {
              ser_eng?: string;
              ser_kor?: string;
              ser_svg?: string | null;
              ser_is_private?: boolean | null;
            }) => ({
              ser_eng: s.ser_eng ?? null,
              ser_kor: s.ser_kor ?? null,
              ser_svg: s.ser_svg ?? null,
              ser_is_private: s.ser_is_private === true ? true : s.ser_is_private === false ? false : null,
            })
          )
        );
      })
      .catch(() => setServiceListConfig([]));
  }, []);

  const fetchSystemList = useCallback(() => {
    call('', 'POST', { service: 'configService', action: 'getSystemList', params: {} })
      .then((res) => {
        const data = res?.data ?? res;
        const systems = Array.isArray(data?.systems) ? data.systems : [];
        setSystemList(
          systems.map((s: { sys_key?: string; serviceList?: string[] }) => ({
            sys_key: s.sys_key ?? '',
            serviceList: Array.isArray(s.serviceList) ? s.serviceList : [],
          }))
        );
      })
      .catch(() => setSystemList([]));
  }, []);

  useEffect(() => {
    fetchServiceList();
    fetchSystemList();
    call('', 'POST', { service: 'configService', action: 'getBootProject', params: {} })
      .then((res) => {
        const data = res?.data ?? res;
        setBootProject(String(data?.project ?? '').trim());
      })
      .catch(() => setBootProject(''));
  }, [fetchServiceList, fetchSystemList]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchServiceList();
        fetchSystemList();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchServiceList, fetchSystemList]);

  const currentSystem = systemList.find((s) => s.sys_key === systemKeyFromUrl);
  const fromCurrent =
    currentSystem?.serviceList != null && currentSystem.serviceList.length > 0
      ? currentSystem.serviceList
      : null;
  const serviceKeysInOrder: string[] = [...new Set(fromCurrent ?? [])];
  const serviceMap = new Map(serviceListConfig.map((s) => [s.ser_eng ?? '', s]));
  const sidebarItems: ServiceItem[] = serviceKeysInOrder
    .map((key) => serviceMap.get(key))
    .filter((s): s is ServiceItem => s != null)
    .filter((item) => {
      if (bootProject === 'build_uj' && item.ser_eng === 'riverUseLedger') return false;
      if (item.ser_is_private === true) {
        return sidebarServicePolicy(snapshot, item.ser_eng ?? '', true) !== 'hidden';
      }
      return true;
    });

  const visibleSerEngs = useMemo(
    () => sidebarItems.map((s) => s.ser_eng ?? '').filter(Boolean),
    [sidebarItems]
  );
  const navEntries = useMemo(() => {
    const groups = MAP_SIDEBAR_GROUP_SYSTEM_KEYS.has(systemKeyFromUrl)
      ? MAP_SIDEBAR_GROUPS
      : [];
    return buildMapSidebarNavEntries(visibleSerEngs, groups);
  }, [visibleSerEngs, systemKeyFromUrl]);

  useEffect(() => {
    setHoverGroupId(null);
  }, [systemKeyFromUrl]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    };
  }, []);

  const cancelHoverClose = useCallback(() => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const scheduleHoverClose = useCallback(() => {
    cancelHoverClose();
    hoverCloseTimerRef.current = setTimeout(() => setHoverGroupId(null), 140);
  }, [cancelHoverClose]);

  const openGroupHover = useCallback(
    (groupId: string, el: HTMLElement) => {
      cancelHoverClose();
      const rect = el.getBoundingClientRect();
      /** 호버한 사이드바 칸 상단에 맞춤. 화면 아래로 넘칠 때만 올림 */
      const approxH = 40 + 36 * 5;
      const maxTop = Math.max(0, window.innerHeight - approxH - 8);
      setHoverTop(Math.min(Math.max(0, rect.top), maxTop));
      setHoverGroupId(groupId);
    },
    [cancelHoverClose]
  );

  const toggleWindow = useCallback(
    (windowName: string) => {
      const current = new URLSearchParams(Array.from(searchParams.entries()));
      const isCurrentlyActive = openedWindows.length === 1 && openedWindows[0] === windowName;
      if (isCurrentlyActive) {
        current.delete('opened');
      } else {
        current.set('opened', windowName);
      }
      requestCloseMapFloatingDetail();
      router.push(`/map?${current.toString()}`);
    },
    [searchParams, openedWindows, router]
  );

  const handleShapeEditorClick = useCallback(() => {
    requestCloseMapFloatingDetail();
    openShapeEditorMapWindow(systemKeyFromUrl || null);
  }, [systemKeyFromUrl]);

  const runServiceOpen = useCallback(
    (serEng: string) => {
      if (serEng === 'shapeEditor') {
        handleShapeEditorClick();
        return;
      }
      toggleWindow(getOpenedKeyForSerEng(serEng));
    },
    [handleShapeEditorClick, toggleWindow]
  );

  const handleServiceClick = useCallback(
    (serEng: string) => {
      const item = serviceMap.get(serEng);
      const isPriv = item?.ser_is_private === true;
      const policy = isPriv ? sidebarServicePolicy(snapshot, serEng, true) : 'open';
      if (policy === 'block') {
        void (async () => {
          const snap = await reload({ silent: true });
          const next = sidebarServicePolicy(snap, serEng, true);
          if (next === 'block') {
            setDeniedSerEng(serEng);
            setDeniedSerOpen(true);
            return;
          }
          if (next === 'hidden') return;
          runServiceOpen(serEng);
        })();
        return;
      }
      runServiceOpen(serEng);
    },
    [serviceMap, snapshot, reload, runServiceOpen]
  );

  const renderMaskIcon = (iconKey: string, sizePx = 20) => {
    const iconSrc = withBasePath(`/image/serviceListIcon/${iconKey}.svg`);
    return (
      <span
        className="inline-block shrink-0 bg-current"
        style={{
          width: sizePx,
          height: sizePx,
          WebkitMaskImage: `url(${iconSrc})`,
          maskImage: `url(${iconSrc})`,
          WebkitMaskSize: 'contain',
          maskSize: 'contain',
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
        }}
        role="img"
        aria-hidden
      />
    );
  };

  const renderServiceIcon = (item: ServiceItem, sizePx = 20, stroke = 1.5) => {
    const svgRaw = item.ser_svg?.trim() ?? '';
    const serEng = item.ser_eng ?? '';
    const isInlineSvg = svgRaw.startsWith('<');
    if (svgRaw && isInlineSvg) {
      const sw = String(stroke);
      const normalized = svgRaw
        .replace(/stroke-width\s*=\s*["']?[\d.]+["']?/gi, `stroke-width="${sw}"`)
        .replace(/strokeWidth\s*=\s*["']?[\d.]+["']?/gi, `stroke-width="${sw}"`);
      return (
        <span
          className="inline-flex shrink-0 items-center justify-center [&_svg]:h-full [&_svg]:w-full [&_svg]:fill-none [&_svg]:stroke-current [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]"
          style={{ width: sizePx, height: sizePx }}
          dangerouslySetInnerHTML={{ __html: normalized }}
        />
      );
    }
    const iconKey = SERVICE_ICON_ALIASES[serEng] ?? serEng;
    return renderMaskIcon(iconKey, sizePx);
  };

  /** 드롭다운 목록 — 파일 아이콘 우선·동일 크기·선 굵기 2 */
  const renderDropdownListIcon = (item: ServiceItem) => {
    const serEng = item.ser_eng ?? '';
    const iconKey = SERVICE_ICON_ALIASES[serEng] ?? serEng;
    const size = SIDEBAR_DROPDOWN_ICON_SIZE;
    if (SERVICE_ICON_FILE_KEYS.has(iconKey)) {
      return renderMaskIcon(iconKey, size);
    }
    return renderServiceIcon(item, size, SIDEBAR_DROPDOWN_ICON_STROKE);
  };

  /** 사이드바 단독 메뉴 */
  const renderServiceButton = (serEng: string) => {
    const item = serviceMap.get(serEng);
    if (!item) return null;
    const openedKey = getOpenedKeyForSerEng(serEng);
    const label = item.ser_kor ?? serEng;
    const isPriv = item.ser_is_private === true;
    const policy = isPriv ? sidebarServicePolicy(snapshot, serEng, true) : 'open';
    return (
      <SidebarButton
        key={serEng}
        icon={renderServiceIcon(item)}
        label={label}
        onClick={() => handleServiceClick(serEng)}
        isActive={
          policy !== 'block' &&
          serEng !== 'shapeEditor' &&
          openedWindows.includes(openedKey)
        }
      />
    );
  };

  /** 오른쪽 드롭다운 자녀 — 아이콘·메뉴명만 (타이포 정리) */
  const renderDropdownChild = (serEng: string, keyPrefix: string) => {
    const item = serviceMap.get(serEng);
    if (!item) return null;
    const openedKey = getOpenedKeyForSerEng(serEng);
    const label = item.ser_kor ?? serEng;
    const isPriv = item.ser_is_private === true;
    const policy = isPriv ? sidebarServicePolicy(snapshot, serEng, true) : 'open';
    const isActive =
      policy !== 'block' &&
      serEng !== 'shapeEditor' &&
      openedWindows.includes(openedKey);
    return (
      <button
        key={`${keyPrefix}${serEng}`}
        type="button"
        role="menuitem"
        title={label}
        onClick={() => {
          handleServiceClick(serEng);
          setHoverGroupId(null);
        }}
        className={cn(
          'flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-white/90 transition-colors duration-150',
          'hover:bg-white/10 hover:text-white',
          isActive && 'bg-white/25 text-white'
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center text-white">
          {renderDropdownListIcon(item)}
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-[12px] font-normal leading-[1.3] tracking-[-0.01em]',
            isActive && 'font-medium'
          )}
        >
          {label}
        </span>
      </button>
    );
  };

  /** 그룹 부모 — 호버 시 오른쪽 드롭다운 (사이드바와 동일 간격·배경 없음) */
  const renderGroupButton = (group: MapSidebarGroupDef, memberSerEngs: string[]) => {
    const iconItem = serviceMap.get(group.iconSerEng) ?? serviceMap.get(memberSerEngs[0]);
    const isGroupActive = memberSerEngs.some((eng) =>
      openedWindows.includes(getOpenedKeyForSerEng(eng))
    );
    const groupIcon = group.iconKey
      ? renderMaskIcon(group.iconKey)
      : iconItem
        ? renderServiceIcon(iconItem)
        : renderMaskIcon(group.iconSerEng);
    return (
      <div
        key={`group:${group.id}`}
        className="w-full"
        onMouseEnter={(e) => openGroupHover(group.id, e.currentTarget)}
        onMouseLeave={scheduleHoverClose}
      >
        <SidebarButton
          icon={groupIcon}
          label={group.label}
          isActive={isGroupActive}
        />
      </div>
    );
  };

  const hoverEntry =
    hoverGroupId != null
      ? navEntries.find(
          (e): e is Extract<typeof e, { kind: 'group' }> =>
            e.kind === 'group' && e.group.id === hoverGroupId
        )
      : null;

  const renderNavList = () =>
    navEntries.map((entry) => {
      if (entry.kind === 'group') {
        return renderGroupButton(entry.group, entry.memberSerEngs);
      }
      return renderServiceButton(entry.serEng);
    });

  return (
    <>
    <aside
      className="fixed left-0 top-0 z-50 flex h-screen flex-col items-center overflow-hidden bg-black/40 pt-2 backdrop-blur-sm"
      style={{ width: MAP_SIDEBAR_WIDTH }}
    >
      <Link
        href="/"
        className="mb-1 flex h-[38px] w-full shrink-0 items-center justify-center rounded transition-colors hover:bg-white/10"
        title="메인으로"
      >
        <Image
          src={indexLogoSrc}
          alt="메인으로"
          width={40}
          height={40}
          className="mx-auto h-auto max-h-10 w-auto max-w-[35px] object-contain"
        />
      </Link>
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <nav
          className="relative flex min-h-0 w-full flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="서비스 메뉴"
        >
          <div className="flex w-full flex-col">{renderNavList()}</div>
        </nav>
        <div className="relative mt-1 flex w-full shrink-0 flex-col border-t border-white/15 pb-[5px] pt-1">
          <div ref={myInfoAnchorRef} className="w-full">
            <SidebarButton
              icon={
                <span
                  className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: 'var(--color-blue-600)' }}
                >
                  <UserRound className="h-5 w-5" strokeWidth={2} aria-hidden />
                  <span
                    className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[var(--color-blue-600)] text-white"
                    aria-hidden
                  >
                    <Ellipsis className="h-2.5 w-2.5" strokeWidth={2.5} />
                  </span>
                  {protoNotifUnread ? (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500" />
                  ) : null}
                </span>
              }
              label="내 정보"
              iconOnly
              onClick={() => {
                window.dispatchEvent(new CustomEvent('ggnr-proto-user-account-toggle'));
              }}
            />
          </div>
          <ImportantNotifSidebarBubble anchorRef={myInfoAnchorRef} />
        </div>
      </div>
      <ResourceAccessDeniedDialog
        open={deniedSerOpen}
        onOpenChange={setDeniedSerOpen}
        resource="service"
        serEng={deniedSerEng}
      />
    </aside>
    {hoverEntry ? (
      <div
        className="fixed z-[51] flex w-max max-h-[min(72vh,480px)] animate-in fade-in-0 slide-in-from-left-4 flex-col overflow-hidden rounded-[6px] border border-white/15 bg-black/40 shadow-[0_10px_28px_rgba(0,0,0,0.28)] duration-[400ms] backdrop-blur-sm"
        style={{
          left: MAP_SIDEBAR_WIDTH + 6,
          top: hoverTop,
          minWidth: SIDEBAR_DROPDOWN_MIN_WIDTH,
          maxWidth: SIDEBAR_DROPDOWN_MAX_WIDTH,
        }}
        role="menu"
        aria-label={`${hoverEntry.group.label} 하위 메뉴`}
        onMouseEnter={cancelHoverClose}
        onMouseLeave={scheduleHoverClose}
      >
        <div className="px-2.5 pb-1.5 pt-2">
          <p className="truncate text-[12px] font-semibold leading-none tracking-[0.02em] text-white">
            {hoverEntry.group.label}
          </p>
        </div>
        <div className="mx-2.5 h-px bg-white/15" aria-hidden />
        <div className="flex flex-col overflow-y-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {hoverEntry.memberSerEngs.map((serEng) =>
            renderDropdownChild(serEng, `drop:${hoverEntry.group.id}:`)
          )}
        </div>
      </div>
    ) : null}
    </>
  );
}
