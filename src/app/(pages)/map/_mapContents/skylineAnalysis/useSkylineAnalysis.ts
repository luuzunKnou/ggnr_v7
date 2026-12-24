'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type {
  CesiumMapRef,
  CesiumWorldPick,
  SkylineSilhouette,
} from '../../../3dMap/CesiumMap';

export type SkylineStep = 1 | 2 | 3 | 4;

export type SkylinePoint = {
  lon: number;
  lat: number;
  height: number;
};

const HALF_FOV = 32;
const AIM_RANGE_M = 320;

const STEP_HINT: Record<SkylineStep, string> = {
  1: '지도에서 분석할 건물을 클릭하세요.',
  2: '건물에서 스카이라인을 볼 정확한 위치를 클릭하세요.',
  3: '상하는 수평 고정입니다. 마우스로 좌우 방향만 맞춘 뒤 좌클릭으로 확정하세요.',
  4: '시점을 고정했습니다. 파란 선이 현재 방향의 스카이라인입니다. 좌측 상단 «종료»로 닫을 수 있습니다.',
};

function bearingDeg(from: SkylinePoint, to: SkylinePoint): number {
  const φ1 = (from.lat * Math.PI) / 180;
  const φ2 = (to.lat * Math.PI) / 180;
  const Δλ = ((to.lon - from.lon) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function useSkylineAnalysis(
  active: boolean,
  cesiumMapRef: RefObject<CesiumMapRef | null>,
  mapApiEpoch = 0
) {
  const [step, setStep] = useState<SkylineStep>(1);
  const [building, setBuilding] = useState<SkylinePoint | null>(null);
  const [eye, setEye] = useState<SkylinePoint | null>(null);
  const [headingDeg, setHeadingDeg] = useState(0);
  const [hintError, setHintError] = useState<string | null>(null);
  const [silhouette, setSilhouette] = useState<SkylineSilhouette | null>(null);
  const [busy, setBusy] = useState(false);

  const stepRef = useRef(step);
  const eyeRef = useRef(eye);
  const busyRef = useRef(busy);
  const buildingRef = useRef(building);
  const headingUiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  stepRef.current = step;
  eyeRef.current = eye;
  busyRef.current = busy;
  buildingRef.current = building;

  const clearGraphics = useCallback(() => {
    const api = cesiumMapRef.current;
    if (!api) return;
    api.stopSkylineAim();
    api.stopMoveCapture();
    api.clearSkylineAnalysis();
    api.clearAnalysisMarkers();
    api.clearBuildingSelection();
    api.setSkylineAimLines(null);
  }, [cesiumMapRef]);

  const reset = useCallback(() => {
    setStep(1);
    setBuilding(null);
    setEye(null);
    setHeadingDeg(0);
    setHintError(null);
    setSilhouette(null);
    setBusy(false);
    clearGraphics();
  }, [clearGraphics]);

  const syncEyeMarker = useCallback(
    (nextEye: SkylinePoint | null) => {
      const api = cesiumMapRef.current;
      if (!api) return;
      if (!nextEye) {
        api.clearAnalysisMarkers();
        return;
      }
      api.setViewshedOverlay(
        [
          {
            id: 'skyline-eye',
            lon: nextEye.lon,
            lat: nextEye.lat,
            height: nextEye.height,
            color: '#ea580c',
            label: '시점',
          },
        ],
        null,
        null
      );
    },
    [cesiumMapRef]
  );

  const startAim = useCallback(
    (pt: SkylinePoint, heading: number) => {
      const api = cesiumMapRef.current;
      if (!api) return;
      api.startSkylineAim({
        eye: pt,
        headingDeg: heading,
        halfFovDeg: HALF_FOV,
        rangeM: AIM_RANGE_M,
        onHeading: (h) => {
          // 선은 Cesium이 즉시 갱신. React 표시만 스로틀
          if (headingUiTimerRef.current) return;
          headingUiTimerRef.current = setTimeout(() => {
            headingUiTimerRef.current = null;
            setHeadingDeg(h);
          }, 80);
        },
      });
    },
    [cesiumMapRef]
  );

  const confirmDirection = useCallback(async () => {
    const api = cesiumMapRef.current;
    const curEye = eyeRef.current;
    if (!api || !curEye || busyRef.current) return;

    const hdg = api.getSkylineAimHeading();
    busyRef.current = true;
    setBusy(true);
    setHintError(null);
    setHeadingDeg(hdg);
    api.stopSkylineAim();
    api.setSkylineAimLines(null);

    try {
      // 앙각 기반 방위각 프로파일(지형 vs 건물)
      const result = await api.runSkylineAnalysis({
        eye: curEye,
        headingDeg: hdg,
        fovDeg: HALF_FOV * 2,
        rangeM: 20000,
      });
      if (!result || (result.azimuths?.length ?? result.screenCurve?.length ?? 0) < 2) {
        throw new Error('skyline curve empty');
      }
      setSilhouette(result);
      setStep(4);
    } catch {
      setHintError('스카이라인 분석에 실패했습니다. 다시 방향을 선택해 주세요.');
      api.clearSkylineAnalysis();
      setStep(3);
      startAim(curEye, hdg);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [cesiumMapRef, startAim]);

  const handlePick = useCallback(
    (pick: CesiumWorldPick) => {
      const api = cesiumMapRef.current;
      if (!api || busyRef.current) return;
      setHintError(null);
      const curStep = stepRef.current;

      if (curStep === 1) {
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

      if (curStep === 2) {
        const pt = { lon: pick.lon, lat: pick.lat, height: pick.height };
        setEye(pt);
        syncEyeMarker(pt);
        const b = buildingRef.current;
        const outward = b ? bearingDeg(b, pt) : 0;
        const heading = (outward + 180) % 360;
        setHeadingDeg(heading);
        api.flyToWorldPosition(pt.lon, pt.lat, pt.height, 340, -58, heading);
        setStep(3);
        // fly 직후 조준 시작
        window.setTimeout(() => startAim(pt, heading), 50);
        return;
      }

      if (curStep === 3) {
        void confirmDirection();
      }
    },
    [cesiumMapRef, confirmDirection, startAim, syncEyeMarker]
  );

  useEffect(() => {
    if (!active) {
      cesiumMapRef.current?.stopClickCapture();
      cesiumMapRef.current?.stopSkylineAim();
      clearGraphics();
      setStep(1);
      setBuilding(null);
      setEye(null);
      setHeadingDeg(0);
      setHintError(null);
      setSilhouette(null);
      setBusy(false);
      return;
    }
    reset();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active) return;
    const api = cesiumMapRef.current;
    if (!api) return;

    if (step >= 1 && step <= 3 && !busy) {
      api.startClickCapture(handlePick);
    } else {
      api.stopClickCapture();
    }

    return () => {
      api.stopClickCapture();
    };
  }, [active, step, busy, handlePick, cesiumMapRef, mapApiEpoch]);

  // 조준 모드는 step/eye 전환 시에만 시작 (heading·busy setState로 재시작하지 않음)
  useEffect(() => {
    if (!active || step !== 3 || !eye) {
      cesiumMapRef.current?.stopSkylineAim();
      return;
    }
    startAim(eye, headingDeg);
    return () => {
      cesiumMapRef.current?.stopSkylineAim();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- headingDeg는 초기값만 사용
  }, [active, step, eye, startAim, cesiumMapRef]);

  const goPrev = useCallback(() => {
    if (busyRef.current) return;
    setHintError(null);
    const api = cesiumMapRef.current;
    if (step === 2) {
      setBuilding(null);
      api?.clearBuildingSelection();
      setStep(1);
      return;
    }
    if (step === 3) {
      api?.stopSkylineAim();
      api?.setSkylineAimLines(null);
      api?.clearSkylineAnalysis();
      setEye(null);
      syncEyeMarker(null);
      setSilhouette(null);
      setStep(2);
      return;
    }
    if (step === 4) {
      api?.clearSkylineAnalysis();
      setSilhouette(null);
      const curEye = eyeRef.current;
      if (curEye) {
        const hdg = api?.getSkylineAimHeading() ?? headingDeg;
        const b = buildingRef.current;
        const outward = b ? bearingDeg(b, curEye) : hdg;
        const h = (outward + 180) % 360;
        api?.flyToWorldPosition(curEye.lon, curEye.lat, curEye.height, 340, -58, h);
        startAim(curEye, hdg);
      }
      setStep(3);
    }
  }, [cesiumMapRef, headingDeg, startAim, step, syncEyeMarker]);

  return {
    step,
    building,
    eye,
    headingDeg,
    hint: busy ? '스카이라인을 분석하는 중…' : STEP_HINT[step],
    hintError,
    silhouette,
    busy,
    reset,
    goPrev,
    canGoPrev: step > 1 && !busy,
    showSilhouette: Boolean(
      silhouette &&
        ((silhouette.azimuths?.length ?? 0) >= 2 || (silhouette.screenCurve?.length ?? 0) >= 2)
    ),
  };
}
