'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { CesiumMapRef, CesiumWorldPick } from '../../../3dMap/CesiumMap';

export type ViewshedStep = 1 | 2 | 3 | 4;

export type ViewshedPoint = {
  lon: number;
  lat: number;
  height: number;
};

const STEP_HINT: Record<ViewshedStep, string> = {
  1: '지도에서 분석할 건물을 클릭하세요.',
  2: '건물에서 조망을 볼 정확한 위치를 클릭하세요.',
  3: '시점 바깥 방향으로 올려 봤습니다. 조망 대상 위치를 클릭하세요.',
  4: '좌클릭한 지점으로 대상점이 이동합니다. (시점은 유지)',
};

/** 건물→시점 방위각(도). Cesium heading(북 기준 시계방향)과 동일 */
function bearingDeg(from: ViewshedPoint, to: ViewshedPoint): number {
  const φ1 = (from.lat * Math.PI) / 180;
  const φ2 = (to.lat * Math.PI) / 180;
  const Δλ = ((to.lon - from.lon) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function useViewshedAnalysis(
  active: boolean,
  cesiumMapRef: RefObject<CesiumMapRef | null>,
  /** Cesium onReady 등 맵 API 준비 시 증가 — 클릭 캡처 재등록 */
  mapApiEpoch = 0
) {
  const [step, setStep] = useState<ViewshedStep>(1);
  const [building, setBuilding] = useState<ViewshedPoint | null>(null);
  const [eye, setEye] = useState<ViewshedPoint | null>(null);
  const [target, setTarget] = useState<ViewshedPoint | null>(null);
  const [hintError, setHintError] = useState<string | null>(null);

  const clearGraphics = useCallback(() => {
    const api = cesiumMapRef.current;
    if (!api) return;
    api.stopViewshedLookAround();
    api.clearAnalysisMarkers();
    api.setAnalysisSightLine(null);
    api.clearBuildingSelection();
  }, [cesiumMapRef]);

  const reset = useCallback(() => {
    setStep(1);
    setBuilding(null);
    setEye(null);
    setTarget(null);
    setHintError(null);
    clearGraphics();
  }, [clearGraphics]);

  const syncMarkersAndLine = useCallback(
    (nextEye: ViewshedPoint | null, nextTarget: ViewshedPoint | null) => {
      const api = cesiumMapRef.current;
      if (!api) return;
      const markers = [];
      if (nextEye) {
        markers.push({
          id: 'viewshed-eye',
          lon: nextEye.lon,
          lat: nextEye.lat,
          height: nextEye.height,
          color: '#3b82f6',
          label: '시점',
        });
      }
      if (nextTarget) {
        markers.push({
          id: 'viewshed-target',
          lon: nextTarget.lon,
          lat: nextTarget.lat,
          height: nextTarget.height,
          color: '#ef4444',
          label: '대상',
        });
      }
      // 마커·점선 동시 갱신 (분리 호출 시 점선이 깜빡이거나 사라지던 문제 방지)
      api.setViewshedOverlay(markers, nextEye, nextTarget);
    },
    [cesiumMapRef]
  );

  const applyLookFromEye = useCallback(
    (from: ViewshedPoint, to: ViewshedPoint, duration = 1.0) => {
      cesiumMapRef.current?.stopViewshedLookAround();
      cesiumMapRef.current?.lookFromTo(from, to, 1.6, duration);
    },
    [cesiumMapRef]
  );

  const handlePick = useCallback(
    (pick: CesiumWorldPick) => {
      const api = cesiumMapRef.current;
      if (!api) return;
      setHintError(null);

      if (step === 1) {
        if (pick.feature?.kind === 'pnts') {
          setHintError('메시 건물을 클릭해 주세요. (포인트 클라우드 제외)');
          return;
        }
        const pt = { lon: pick.lon, lat: pick.lat, height: pick.height };
        setBuilding(pt);
        setStep(2);
        api.highlightBuildingSelection(pt);
        api.flyToWorldPosition(pt.lon, pt.lat, pt.height, 70);
        return;
      }

      if (step === 2) {
        const pt = { lon: pick.lon, lat: pick.lat, height: pick.height };
        setEye(pt);
        syncMarkersAndLine(pt, target);
        // 건물 쪽(시점 뒤)에서 시점 바깥을 바라보며 올려 봄 (대상 선택 편의)
        const outward = building ? bearingDeg(building, pt) : 0;
        const heading = (outward + 180) % 360;
        api.flyToWorldPosition(pt.lon, pt.lat, pt.height, 340, -58, heading);
        setStep(3);
        return;
      }

      if (step === 3) {
        const pt = { lon: pick.lon, lat: pick.lat, height: pick.height };
        const from = eye;
        if (!from) {
          setHintError('시점이 없습니다. 다시 시작해 주세요.');
          setStep(2);
          return;
        }
        setTarget(pt);
        syncMarkersAndLine(from, pt);
        applyLookFromEye(from, pt, 1.0);
        setStep(4);
        return;
      }

      // 4단계: 좌클릭 지점으로 대상점 이동
      if (step === 4) {
        const from = eye;
        if (!from) return;
        const pt = { lon: pick.lon, lat: pick.lat, height: pick.height };
        setTarget(pt);
        syncMarkersAndLine(from, pt);
        applyLookFromEye(from, pt, 0.45);
      }
    },
    [applyLookFromEye, building, cesiumMapRef, eye, step, syncMarkersAndLine, target]
  );

  useEffect(() => {
    if (!active) {
      cesiumMapRef.current?.stopClickCapture();
      clearGraphics();
      setStep(1);
      setBuilding(null);
      setEye(null);
      setTarget(null);
      setHintError(null);
      return;
    }
    reset();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps -- 활성 전환 시에만 초기화

  useEffect(() => {
    if (!active) return;
    const api = cesiumMapRef.current;
    if (!api) return;
    // 1~4단계 모두 좌클릭 사용 (4단계는 대상점 재지정)
    if (step >= 1 && step <= 4) {
      api.startClickCapture(handlePick);
    } else {
      api.stopClickCapture();
    }
    return () => {
      api.stopClickCapture();
    };
  }, [active, step, handlePick, cesiumMapRef, mapApiEpoch]);

  const goPrev = useCallback(() => {
    setHintError(null);
    if (step === 2) {
      setBuilding(null);
      cesiumMapRef.current?.clearBuildingSelection();
      setStep(1);
      return;
    }
    if (step === 3) {
      setEye(null);
      syncMarkersAndLine(null, null);
      setStep(2);
      return;
    }
    if (step === 4) {
      cesiumMapRef.current?.stopViewshedLookAround();
      setTarget(null);
      syncMarkersAndLine(eye, null);
      if (eye) {
        const outward = building ? bearingDeg(building, eye) : 0;
        const heading = (outward + 180) % 360;
        cesiumMapRef.current?.flyToWorldPosition(eye.lon, eye.lat, eye.height, 340, -58, heading);
      }
      setStep(3);
    }
  }, [building, cesiumMapRef, eye, step, syncMarkersAndLine]);

  const lookFromEye = useCallback(() => {
    if (!eye || !target) return;
    applyLookFromEye(eye, target, 1.0);
    setStep(4);
  }, [applyLookFromEye, eye, target]);

  return {
    step,
    building,
    eye,
    target,
    hint: STEP_HINT[step],
    hintError,
    reset,
    goPrev,
    lookFromEye,
    canGoPrev: step > 1,
    canLookFromEye: Boolean(eye && target),
    showMiniMap: Boolean(building || eye || target),
  };
}
