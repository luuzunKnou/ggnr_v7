'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { call } from '@/lib/api';
import {
  createEmptyPublicPropertyPermit,
  isNewPublicPropertyPermitId,
  type PublicPropertyPermit,
} from './publicPropertyPermitMock';

type Snap = {
  rows: PublicPropertyPermit[];
  loading: boolean;
  error: string;
};

let snap: Snap = { rows: [], loading: false, error: '' };
let started = false;
let loadSeq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return snap;
}

async function ensureLoaded(force = false) {
  if (started && !force) return;
  started = true;
  const seq = ++loadSeq;
  snap = { ...snap, loading: true, error: '' };
  emit();
  try {
    const res = await call('', 'POST', {
      service: 'publicPropertyPermitService',
      action: 'listPublicPropertyPermits',
      params: {},
    });
    if (seq !== loadSeq) return;
    const data = res?.data ?? res;
    if (data?.error) throw new Error(String(data.error));
    const rows = Array.isArray(data?.rows) ? (data.rows as PublicPropertyPermit[]) : [];
    snap = { rows, loading: false, error: '' };
  } catch (e: unknown) {
    if (seq !== loadSeq) return;
    snap = {
      rows: force ? snap.rows : [],
      loading: false,
      error: e instanceof Error ? e.message : '목록을 불러오지 못했습니다.',
    };
  }
  emit();
}

export function reloadPublicPropertyPermits(): Promise<void> {
  return ensureLoaded(true);
}

export function usePublicPropertyPermits(): Snap {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    void ensureLoaded();
  }, []);
  return current;
}

export function getPublicPropertyPermit(
  id: string | null | undefined
): PublicPropertyPermit | null {
  const key = String(id ?? '').trim();
  if (!key) return null;
  if (isNewPublicPropertyPermitId(key)) return createEmptyPublicPropertyPermit();
  return snap.rows.find((r) => r.id === key) ?? null;
}

export { isNewPublicPropertyPermitId };
