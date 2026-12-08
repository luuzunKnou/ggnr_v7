'use client';

import { useEffect, useState } from 'react';
import { call } from '@/lib/api';
import { requestIntegratedEditorFullscreen } from '@/lib/integratedEditorWindow';
import {
  defaultBackgroundMapGroups,
  buildCustomAerialBackgroundOptions,
  FALLBACK_BACKGROUND_MAP_ID,
  pickLatestCustomAerialBackgroundId,
  type BackgroundMapGroup,
} from '../../map/_mapComponents/mapControlPanel/backgroundMapSelector';
import { loadPersistedMapState } from '../../map/_mapComponents/hooks/useMapStatePersist';
import { useIntegratedEditorLayerCatalog } from '../_hooks/useIntegratedEditorLayerCatalog';
import { useIntegratedEditorOverlayControls } from '../_hooks/useIntegratedEditorOverlayControls';
import { IntegratedEditorMap } from '../IntegratedEditorMap';
import { IntegratedEditorTopBar } from './IntegratedEditorTopBar';
import { IntegratedEditorLayerPanel } from './IntegratedEditorLayerPanel';
import { IntegratedEditorRightPanel } from './IntegratedEditorRightPanel';
import { IntegratedEditorFloatingHint } from './IntegratedEditorFloatingHint';

const DEFAULT_BACKGROUND = FALLBACK_BACKGROUND_MAP_ID;

type IntegratedEditorShellProps = {
  projectName: string;
  defaultCenter?: { lon: number; lat: number } | null;
  /** 프로젝트 목록의 모달 안에 띄울 때 — 부모 높이에 맞춤, 전체화면 요청 안 함 */
  embedded?: boolean;
};

export function IntegratedEditorShell({ projectName, defaultCenter, embedded = false }: IntegratedEditorShellProps) {
  const { layerGroups, loading, error } = useIntegratedEditorLayerCatalog();
  const overlayControls = useIntegratedEditorOverlayControls();

  const persistKey = `${projectName}:integrated-editor`;
  const [backgroundMapId, setBackgroundMapId] = useState(DEFAULT_BACKGROUND);
  const [backgroundGroups, setBackgroundGroups] = useState<BackgroundMapGroup[]>(
    defaultBackgroundMapGroups
  );

  useEffect(() => {
    if (!embedded) requestIntegratedEditorFullscreen();
  }, [embedded]);

  useEffect(() => {
    const persisted = loadPersistedMapState(persistKey);
    if (persisted?.backgroundMap) setBackgroundMapId(persisted.backgroundMap);
  }, [persistKey]);

  useEffect(() => {
    let cancelled = false;
    call('', 'POST', {
      service: 'orthophotoService',
      action: 'listOrthophotoTileOutputs',
      params: {},
    })
      .then((res) => {
        if (cancelled) return;
        const d = (res?.data ?? res) as Parameters<typeof buildCustomAerialBackgroundOptions>[0];
        const opts = buildCustomAerialBackgroundOptions(d);
        if (opts.length === 0) return;
        setBackgroundGroups((prev) =>
          prev.map((g) => (g.id === 'custom-aerial' ? { ...g, options: opts } : g))
        );
        const persisted = loadPersistedMapState(persistKey);
        if (!persisted?.backgroundMap) {
          const latest = pickLatestCustomAerialBackgroundId(d);
          if (latest) setBackgroundMapId(latest);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [persistKey]);

  return (
    <div className={`flex ${embedded ? 'h-full' : 'h-screen'} w-full flex-col overflow-hidden bg-muted/40`}>
      <IntegratedEditorTopBar
        overlayControls={overlayControls}
        backgroundMapId={backgroundMapId}
        onBackgroundMapChange={setBackgroundMapId}
        backgroundGroups={backgroundGroups}
      />

      <div className="flex min-h-0 flex-1">
        <IntegratedEditorLayerPanel
          layerGroups={layerGroups}
          layerLoading={loading}
          layerError={error}
        />

        <div className="relative min-w-0 flex-1">
          <IntegratedEditorMap
            projectName={projectName}
            defaultCenter={defaultCenter}
            backgroundMapId={backgroundMapId}
            overlayControls={overlayControls}
          />
          <IntegratedEditorFloatingHint />
        </div>

        <IntegratedEditorRightPanel />
      </div>
    </div>
  );
}
