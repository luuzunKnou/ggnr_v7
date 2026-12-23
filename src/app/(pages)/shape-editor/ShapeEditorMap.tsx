'use client';

import { useEffect, useRef } from 'react';
import { useBackgroundLayer } from '../map/_mapComponents/hooks/useBackgroundLayer';
import { useOfficialLandPriceMapLayer } from '../map/_mapComponents/hooks/useOfficialLandPriceMapLayer';
import {
  useBuildingRoadLayerSync,
} from '../map/_mapComponents/layerFactory/boundaryLayerFactory';
import { useJimokLayerSync } from '../map/_mapComponents/layerFactory/jimokLayerFactory';
import { useOwnershipLayerSync } from '../map/_mapComponents/layerFactory/ownershipLayerFactory';
import { useThematicMapLayerSync } from '../map/_mapComponents/layerFactory/thematicMapLayerFactory';
import { useThematicMapCatalog } from '../map/_mapComponents/hooks/useThematicMapCatalog';
import { useOwnershipCatalog } from '../map/_mapComponents/hooks/useOwnershipCatalog';
import { useBuildingRoadCatalog } from '../map/_mapComponents/hooks/useBuildingRoadCatalog';
import { useJimokCatalog } from '../map/_mapComponents/hooks/useJimokCatalog';
import { useServiceLayerSync } from '../map/_mapComponents/layerFactory/serviceLayerFactory';
import type { ShapeEditorOverlayControls } from './_hooks/useShapeEditorOverlayControls';
import { useShapeEditorMapInstance } from './_hooks/useShapeEditorMapInstance';
import { useShapeEditorContext } from './ShapeEditorContext';
import { ShapeEditorEngine } from './_components/ShapeEditorEngine';

type ShapeEditorMapProps = {
  projectName: string;
  defaultCenter?: { lon: number; lat: number } | null;
  backgroundMapId: string;
  overlayControls: ShapeEditorOverlayControls;
};

export function ShapeEditorMap({
  projectName,
  defaultCenter,
  backgroundMapId,
  overlayControls,
}: ShapeEditorMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const { mapInstanceRef, mapReady } = useShapeEditorMapInstance(mapRef, defaultCenter, projectName);
  const {
    registerMap,
    visibleLayerNames,
    layerGeometryTypes,
    wmsRefreshToken,
    hiddenWmsFeaturesByLayer,
  } = useShapeEditorContext();

  const {
    activeControls,
    visibleJimokLayerNames,
    visibleLandownLayerNames,
    visibleBuildingRoadLayerNames,
    visibleThematicLayerNames,
  } = overlayControls;
  const { availableLayerTableNames: thematicAvailableTableNames, loading: thematicCatalogLoading } =
    useThematicMapCatalog();
  const {
    availableLayerTableNames: ownershipAvailableTableNames,
    loading: ownershipCatalogLoading,
  } = useOwnershipCatalog();
  const {
    availableLayerTableNames: buildingRoadAvailableTableNames,
    loading: buildingRoadCatalogLoading,
  } = useBuildingRoadCatalog();
  const {
    availableLayerTableNames: jimokAvailableTableNames,
    loading: jimokCatalogLoading,
  } = useJimokCatalog();

  useEffect(() => {
    registerMap(mapInstanceRef.current);
    return () => registerMap(null);
  }, [mapReady, registerMap, mapInstanceRef]);

  useBackgroundLayer(mapInstanceRef.current, backgroundMapId);

  useBuildingRoadLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleBuildingRoadLayerNames,
    buildingRoadCatalogLoading ? null : buildingRoadAvailableTableNames
  );
  useJimokLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleJimokLayerNames,
    jimokCatalogLoading ? null : jimokAvailableTableNames
  );
  useOwnershipLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleLandownLayerNames,
    ownershipCatalogLoading ? null : ownershipAvailableTableNames
  );
  useThematicMapLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleThematicLayerNames,
    thematicCatalogLoading ? null : thematicAvailableTableNames
  );
  useOfficialLandPriceMapLayer(
    mapInstanceRef.current,
    mapReady,
    activeControls.includes('official-land-price')
  );

  useServiceLayerSync(
    mapInstanceRef.current,
    mapReady,
    visibleLayerNames,
    undefined,
    undefined,
    layerGeometryTypes,
    hiddenWmsFeaturesByLayer
  );

  useEffect(() => {
    if (!mapReady || !mapInstanceRef.current || wmsRefreshToken === 0) return;
    for (const serviceLayer of mapInstanceRef.current.getLayers().getArray()) {
      if (!serviceLayer.get('serviceLayer')) continue;
      const source = (serviceLayer as { getSource?: () => { changed?: () => void } | null }).getSource?.();
      source?.changed?.();
    }
  }, [mapReady, wmsRefreshToken, mapInstanceRef]);

  return (
    <div className="relative h-full w-full">
      <div ref={mapRef} className="h-full w-full" />
      {mapReady && mapInstanceRef.current ? (
        <ShapeEditorEngine map={mapInstanceRef.current} />
      ) : null}
    </div>
  );
}
