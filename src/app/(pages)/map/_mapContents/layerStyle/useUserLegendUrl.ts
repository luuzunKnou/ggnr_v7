'use client';

import { useCallback } from 'react';
import { getLegendGraphicUrl } from '../../_mapComponents/layerFactory/serviceLayerFactory';
import { useMapContext } from '../../_mapComponents/MapContext';
import { getUserLayerStyleRevision } from './userLayerStyleEvents';

/**
 * 범례 이미지 URL — 내 개인 스타일(ugs_…)이 있으면 그 스타일로, 없으면 기존 스타일(baseStyle ?? 테이블명)로.
 * 스타일 맵이 바뀌면 훅이 새 함수를 돌려줘 범례가 다시 그려진다.
 */
export function useUserLegendUrl() {
  const styleByLayer = useMapContext()?.serviceWmsStyleByLayer ?? null;
  return useCallback(
    (tableName: string, baseStyle?: string): string => {
      const mine = styleByLayer?.[tableName];
      if (typeof mine === 'string' && mine.startsWith('ugs_')) {
        return getLegendGraphicUrl(tableName, mine, getUserLayerStyleRevision());
      }
      return getLegendGraphicUrl(tableName, baseStyle);
    },
    [styleByLayer]
  );
}
