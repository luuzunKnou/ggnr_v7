import type { GgnrDataSource } from '@/lib/ggnrDataSource';

const STORAGE_KEY = 'ggnr_3d_map_default';

export type CesiumCameraView = {
  lon: number;
  lat: number;
  height: number;
  headingDeg: number;
  pitchDeg: number;
};

/** 3D 진입 시 복원할 기본 상태 */
export type Persisted3dMapState = {
  /** 내장 기본이 올라가면 구 저장본을 교체할 때 사용 */
  revision?: number;
  tilesDataSource: GgnrDataSource;
  pointCloudCategoryEnabled: boolean;
  meshCategoryEnabled: boolean;
  meshTilesetZOffsetM: number;
  /** 목록에 있으면 켜둘 메시 데이터셋 이름 */
  enabledMeshNames: string[];
  enabledPntsNames: string[];
  camera: CesiumCameraView;
};

/**
 * 영주(ggnr_yj) 기본 3D 상태 — 로컬, 전체 건물도형 ON, Z=+34m, 고도 300m.
 * revision을 올리면 기존 localStorage 기본값을 이 내장값으로 교체한다.
 */
export const BUILTIN_3D_DEFAULT_GGNR_YJ: Persisted3dMapState = {
  revision: 202611031833,
  tilesDataSource: 'local',
  pointCloudCategoryEnabled: false,
  meshCategoryEnabled: true,
  meshTilesetZOffsetM: 34,
  enabledMeshNames: ['영주시 전체 건물도형데이터'],
  enabledPntsNames: [],
  camera: {
    lon: 128.6242,
    lat: 36.8058,
    height: 300,
    headingDeg: 320,
    pitchDeg: -42,
  },
};

function storageKey(projectName?: string): string {
  const name = String(projectName ?? '').trim();
  return name ? `${STORAGE_KEY}:${name}` : STORAGE_KEY;
}

function cloneState(state: Persisted3dMapState): Persisted3dMapState {
  return {
    ...state,
    camera: { ...state.camera },
    enabledMeshNames: [...state.enabledMeshNames],
    enabledPntsNames: [...state.enabledPntsNames],
  };
}

function isCamera(v: unknown): v is CesiumCameraView {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.lon === 'number' &&
    typeof o.lat === 'number' &&
    typeof o.height === 'number' &&
    typeof o.headingDeg === 'number' &&
    typeof o.pitchDeg === 'number'
  );
}

function isPersisted3dMapState(v: unknown): v is Persisted3dMapState {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    (o.tilesDataSource === 'local' || o.tilesDataSource === 'nas') &&
    typeof o.pointCloudCategoryEnabled === 'boolean' &&
    typeof o.meshCategoryEnabled === 'boolean' &&
    typeof o.meshTilesetZOffsetM === 'number' &&
    Array.isArray(o.enabledMeshNames) &&
    Array.isArray(o.enabledPntsNames) &&
    isCamera(o.camera)
  );
}

/** 프로젝트 내장 기본 (localStorage 없을 때) */
export function getBuiltin3dDefaultState(projectName?: string): Persisted3dMapState | null {
  const name = String(projectName ?? '').trim();
  if (name === 'ggnr_yj') return cloneState(BUILTIN_3D_DEFAULT_GGNR_YJ);
  return null;
}

export function load3dDefaultState(projectName?: string): Persisted3dMapState | null {
  const builtin = getBuiltin3dDefaultState(projectName);
  let fromLs: Persisted3dMapState | null = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(storageKey(projectName));
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (isPersisted3dMapState(parsed)) fromLs = parsed;
      }
    } catch {
      /* ignore */
    }
  }
  // 내장 revision이 더 크면(또는 Date.now 등으로 비정상적으로 큰 구저장) 강제 교체
  const lsRev = fromLs?.revision ?? 0;
  const builtinRev = builtin?.revision ?? 0;
  const lsLooksStale =
    !!builtin &&
    (!fromLs ||
      lsRev < builtinRev ||
      // 예전 save가 Date.now()를 revision으로 써서 내장 갱신이 막히던 경우
      lsRev > 10_000_000_000);
  if (builtin && lsLooksStale) {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(storageKey(projectName), JSON.stringify(builtin));
      } catch {
        /* ignore */
      }
    }
    return cloneState(builtin);
  }
  return fromLs ? cloneState(fromLs) : builtin ? cloneState(builtin) : null;
}

export function save3dDefaultState(projectName: string | undefined, state: Persisted3dMapState): void {
  if (typeof window === 'undefined') return;
  try {
    const builtin = getBuiltin3dDefaultState(projectName);
    // Date.now() 금지 — 내장 revision 갱신이 영원히 막힘
    const revision = Math.max((builtin?.revision ?? 0) + 1, state.revision ?? 0);
    window.localStorage.setItem(
      storageKey(projectName),
      JSON.stringify({ ...state, revision })
    );
  } catch {
    /* ignore */
  }
}
