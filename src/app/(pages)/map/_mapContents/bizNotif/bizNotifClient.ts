'use client';

import { call } from '@/lib/api';
import {
  archiveProtoNotifs,
  getProtoNotifs,
  PROTO_NOTIF_CHANGED_EVENT,
  setProtoNotifs,
  type ProtoNotifItem,
} from './bizNotifStore';
import { CONS_ALERT_SAVED_EVENT } from '../wtlAdmin/constructionLedger/WtlConsAlertSettingsDialog';
import { migrateLocalConsAlertsOnce } from '../wtlAdmin/constructionLedger/wtlConsAlertNotif';

export const BIZ_NOTIF_WITHIN_DAYS = 15;

export type BizNotifCachedItem = ProtoNotifItem & {
  notifKey: string;
  systemScope: string;
  serEng?: string;
};

/** 로그인 후 전체 후보(시스템 필터 전) */
let allCached: BizNotifCachedItem[] = [];
let activeSystem: string | null = null;
let activeServiceList: string[] | null = null;
/** 서버 갱신과 무관하게 유지되는 클라이언트 발생 알림 (예: 실시간 경보) — 새로고침 전까지만 보관 */
let localCached: BizNotifCachedItem[] = [];
function isLocalNotifKey(notifKey: string): boolean {
  return localCached.some((n) => n.notifKey === notifKey);
}
/** 로컬 알림은 해당 시스템(또는 시스템 미지정)에서만 표시 */
function localNotifMatchesActiveSystem(item: BizNotifCachedItem): boolean {
  if (!activeSystem) return true;
  return String(item.systemScope ?? '').toLowerCase() === activeSystem.toLowerCase();
}

function toProto(item: BizNotifCachedItem): ProtoNotifItem {
  return {
    id: item.id,
    category: item.category,
    title: item.title,
    name: item.name,
    listKey: item.listKey,
    read: item.read,
    important: item.important,
    target: item.target,
    targetId: item.targetId,
    notifKey: item.notifKey,
    systemScope: item.systemScope,
    serEng: item.serEng,
  };
}

/** 현재 시스템 알림 — 부서업무(serviceList)에 해당 기능이 있을 때만 */
function notifMatchesActiveSystem(item: BizNotifCachedItem): boolean {
  // 데이터요청은 계정 단위 화면 — 시스템 필터와 무관하게 표시
  if (item.category === '데이터요청') return true;
  if (!activeSystem) return true;
  const eng = String(item.serEng ?? '').trim();
  // 메뉴 목록이 있으면 그게 유일한 기준 (도로행정에 도로점용 없으면 안 뜸)
  if (activeServiceList != null) {
    if (eng) return activeServiceList.some((s) => String(s).trim() === eng);
    // serEng 없는 구형 항목만 systemScope 로 폴백
    return String(item.systemScope ?? '').toLowerCase() === activeSystem.toLowerCase();
  }
  return String(item.systemScope ?? '').toLowerCase() === activeSystem.toLowerCase();
}

function publishFiltered() {
  const local = localCached.filter(localNotifMatchesActiveSystem).map(toProto);
  if (!activeSystem) {
    setProtoNotifs([
      ...local,
      ...allCached.filter((i) => i.category !== '위치없음').map(toProto),
    ]);
    return;
  }
  setProtoNotifs([...local, ...allCached.filter(notifMatchesActiveSystem).map(toProto)]);
}

/** 클라이언트에서 발생한 알림을 내 정보 알림 목록에 추가 (notifKey 중복 시 무시) */
export function addLocalBizNotif(item: BizNotifCachedItem) {
  if (localCached.some((n) => n.notifKey === item.notifKey)) return;
  localCached = [item, ...localCached];
  publishFiltered();
}

/** 처리 완료(예: 경보 확인)된 로컬 알림을 현재 목록에서 빼고 지난 알림으로 이관 */
export function archiveLocalBizNotifByKey(notifKey: string) {
  const item = localCached.find((n) => n.notifKey === notifKey);
  if (!item) return;
  archiveProtoNotifs([toProto(item)]);
  localCached = localCached.filter((n) => n.notifKey !== notifKey);
  publishFiltered();
}

/** notifKey 로 로컬 알림을 읽음 처리 */
export function markLocalBizNotifReadByKey(notifKey: string) {
  if (!localCached.some((n) => n.notifKey === notifKey && !n.read)) return;
  localCached = localCached.map((n) => (n.notifKey === notifKey ? { ...n, read: true } : n));
  publishFiltered();
}

/** 시스템 필터만 적용 (이미 받은 전체 목록 기준) */
export function applyBizNotifSystemFilter(
  system: string | null | undefined,
  serviceList?: readonly string[] | null
) {
  activeSystem = String(system ?? '').trim() || null;
  activeServiceList = Array.isArray(serviceList)
    ? serviceList.map((s) => String(s ?? '').trim()).filter(Boolean)
    : null;
  publishFiltered();
}

export function getBizNotifActiveSystem(): string | null {
  return activeSystem;
}

export function getBizNotifAllCached(): BizNotifCachedItem[] {
  return allCached;
}

/** 전체 후보를 서버에서 받아 캐시하고, 현재 시스템 필터로 화면에 반영 */
export async function refreshBizNotifs(opts?: {
  system?: string | null;
  serviceList?: readonly string[] | null;
}): Promise<BizNotifCachedItem[]> {
  if (opts && 'system' in opts) {
    activeSystem = String(opts.system ?? '').trim() || null;
  }
  if (opts && 'serviceList' in opts) {
    activeServiceList = Array.isArray(opts.serviceList)
      ? opts.serviceList.map((s) => String(s ?? '').trim()).filter(Boolean)
      : null;
  }

  try {
    await migrateLocalConsAlertsOnce().catch(() => undefined);
    const res = await call('', 'POST', {
      service: 'bizNotifService',
      action: 'listMyBizNotifications',
      params: { withinDays: BIZ_NOTIF_WITHIN_DAYS },
    });
    const payload = (res?.data ?? res) as {
      items?: BizNotifCachedItem[];
      error?: string;
    };
    allCached = Array.isArray(payload?.items)
      ? payload.items.map((i) => ({
          ...i,
          notifKey: i.notifKey || i.id,
          // 데이터요청은 systemScope 빈 값 유지 (|| 'river' 로 덮지 않음)
          systemScope:
            i.category === '데이터요청'
              ? String(i.systemScope ?? '')
              : String(i.systemScope ?? '').trim() || 'river',
          serEng: String(i.serEng ?? '').trim() || undefined,
          important: true as const,
        }))
      : [];
    publishFiltered();
    return allCached;
  } catch {
    allCached = [];
    publishFiltered();
    return [];
  }
}

export async function markBizNotifRead(item: ProtoNotifItem) {
  const notifKey = String(item.notifKey || item.id).trim();
  if (!notifKey) return;
  if (isLocalNotifKey(notifKey)) {
    markLocalBizNotifReadByKey(notifKey);
    return;
  }
  allCached = allCached.map((n) =>
    n.notifKey === notifKey ? { ...n, read: true } : n
  );
  publishFiltered();
  await call('', 'POST', {
    service: 'bizNotifService',
    action: 'markBizNotifRead',
    params: { notifKey },
  }).catch(() => undefined);
}

export async function dismissBizNotif(item: ProtoNotifItem) {
  const notifKey = String(item.notifKey || item.id).trim();
  if (!notifKey) return;
  // 서버 삭제 대신 지난 알림으로만 이관 (현재 목록에서 숨김)
  archiveProtoNotifs([item]);
  if (isLocalNotifKey(notifKey)) {
    localCached = localCached.filter((n) => n.notifKey !== notifKey);
    publishFiltered();
    return;
  }
  allCached = allCached.filter((n) => n.notifKey !== notifKey);
  publishFiltered();
}

export async function dismissAllBizNotifs() {
  const system = activeSystem;
  const toArchive = (system ? allCached.filter(notifMatchesActiveSystem) : allCached).map(
    toProto
  );
  archiveProtoNotifs(toArchive);
  const toDrop = new Set(toArchive.map((n) => n.notifKey).filter(Boolean));
  allCached = allCached.filter((n) => !toDrop.has(n.notifKey));
  localCached = localCached.filter((n) => !localNotifMatchesActiveSystem(n));
  publishFiltered();
}

export { PROTO_NOTIF_CHANGED_EVENT, getProtoNotifs };

let consAlertRefreshBound = false;
if (typeof window !== 'undefined' && !consAlertRefreshBound) {
  consAlertRefreshBound = true;
  window.addEventListener(CONS_ALERT_SAVED_EVENT, () => {
    void refreshBizNotifs();
  });
}
