'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';
import type {
  CesiumMapRef,
  CesiumWorldPick,
  SunlightHourSample,
} from '../../../3dMap/CesiumMap';

export type SunlightStep = 1 | 2 | 3 | 4;

export type SunlightPoint = {
  lon: number;
  lat: number;
  height: number;
};

const STEP_HINT: Record<SunlightStep, string> = {
  1: '지도에서 분석할 건물을 클릭하세요.',
  2: '건물에서 일조를 볼 정확한 위치를 클릭하세요.',
  3: '날짜를 선택한 뒤 재생을 시작하세요.',
  4: '태양·그늘 재생이 끝났습니다. 우측 하단 차트를 확인하세요.',
};

function bearingDeg(from: SunlightPoint, to: SunlightPoint): number {
  const φ1 = (from.lat * Math.PI) / 180;
  const φ2 = (to.lat * Math.PI) / 180;
  const Δλ = ((to.lon - from.lon) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function todayYmd(): string {
  const n = new Date();
  const y = n.getFullYear();
  const m = String(n.getMonth() + 1).padStart(2, '0');
  const d = String(n.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function useSunlightAnalysis(
  active: boolean,
  cesiumMapRef: RefObject<CesiumMapRef | null>,
  mapApiEpoch = 0
) {
  const [step, setStep] = useState<SunlightStep>(1);
  const [building, setBuilding] = useState<SunlightPoint | null>(null);
  const [eye, setEye] = useState<SunlightPoint | null>(null);
  const [hintError, setHintError] = useState<string | null>(null);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [playing, setPlaying] = useState(false);
  const [playHour, setPlayHour] = useState<number | null>(null);
  const [chartSamples, setChartSamples] = useState<SunlightHourSample[] | null>(null);

  const clearGraphics = useCallback(() => {
    const api = cesiumMapRef.current;
    if (!api) return;
    api.stopSunlightAnimation();
    api.clearAnalysisMarkers();
    api.clearBuildingSelection();
  }, [cesiumMapRef]);

  const reset = useCallback(() => {
    setStep(1);
    setBuilding(null);
    setEye(null);
    setHintError(null);
    setDateModalOpen(false);
    setPlaying(false);
    setPlayHour(null);
    setChartSamples(null);
    clearGraphics();
  }, [clearGraphics]);

  const syncEyeMarker = useCallback(
    (nextEye: SunlightPoint | null) => {
      const api = cesiumMapRef.current;
      if (!api) return;
      if (!nextEye) {
        api.clearAnalysisMarkers();
        return;
      }
      api.setViewshedOverlay(
        [
          {
            id: 'sunlight-eye',
            lon: nextEye.lon,
            lat: nextEye.lat,
            height: nextEye.height,
            color: '#f59e0b',
            label: '시점',
          },
        ],
        null,
        null
      );
    },
    [cesiumMapRef]
  );

  const startPlayback = useCallback(
    (dateYmd: string, opts?: { keepChart?: boolean }) => {
      const api = cesiumMapRef.current;
      if (!api || !eye) return;
      setDateModalOpen(false);
      setSelectedDate(dateYmd);
      setPlaying(true);
      setPlayHour(4);
      if (!opts?.keepChart) setChartSamples(null);
      setStep(3);
      api.startSunlightAnimation({
        dateYmd,
        eye,
        durationSec: 10,
        onProgress: (h) => setPlayHour(h),
        onComplete: (samples) => {
          setPlaying(false);
          setPlayHour(21);
          setChartSamples(samples);
          setStep(4);
        },
      });
    },
    [cesiumMapRef, eye]
  );

  const seekHour = useCallback(
    (hourFrac: number) => {
      const api = cesiumMapRef.current;
      if (!api || !selectedDate) return;
      const clamped = Math.min(21, Math.max(4, hourFrac));
      if (playing) {
        api.pauseSunlightPlayback();
        setPlaying(false);
      }
      setPlayHour(clamped);
      api.seekSunlightTime({ dateYmd: selectedDate, hourFrac: clamped });
    },
    [cesiumMapRef, playing, selectedDate]
  );

  const replaySimulation = useCallback(() => {
    if (!selectedDate || !eye) return;
    startPlayback(selectedDate, { keepChart: true });
  }, [eye, selectedDate, startPlayback]);

  const handlePick = useCallback(
    (pick: CesiumWorldPick) => {
      const api = cesiumMapRef.current;
      if (!api) return;
      if (playing || step >= 3) return;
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
        syncEyeMarker(pt);
        const outward = building ? bearingDeg(building, pt) : 0;
        const heading = (outward + 180) % 360;
        api.flyToWorldPosition(pt.lon, pt.lat, pt.height, 340, -58, heading);
        setStep(3);
        setDateModalOpen(true);
      }
    },
    [building, cesiumMapRef, playing, step, syncEyeMarker]
  );

  useEffect(() => {
    if (!active) {
      cesiumMapRef.current?.stopClickCapture();
      clearGraphics();
      setStep(1);
      setBuilding(null);
      setEye(null);
      setHintError(null);
      setDateModalOpen(false);
      setPlaying(false);
      setPlayHour(null);
      setChartSamples(null);
      return;
    }
    reset();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active) return;
    const api = cesiumMapRef.current;
    if (!api) return;
    if (step >= 1 && step <= 2 && !playing) {
      api.startClickCapture(handlePick);
    } else {
      api.stopClickCapture();
    }
    return () => {
      api.stopClickCapture();
    };
  }, [active, step, handlePick, cesiumMapRef, mapApiEpoch, playing]);

  const goPrev = useCallback(() => {
    if (playing) return;
    setHintError(null);
    if (step === 2) {
      setBuilding(null);
      cesiumMapRef.current?.clearBuildingSelection();
      setStep(1);
      return;
    }
    if (step === 3 || step === 4) {
      cesiumMapRef.current?.stopSunlightAnimation();
      setChartSamples(null);
      setPlayHour(null);
      setPlaying(false);
      setDateModalOpen(false);
      setEye(null);
      syncEyeMarker(null);
      setStep(2);
    }
  }, [cesiumMapRef, playing, step, syncEyeMarker]);

  return {
    step,
    building,
    eye,
    hint: STEP_HINT[step],
    hintError,
    dateModalOpen,
    setDateModalOpen,
    selectedDate,
    setSelectedDate,
    playing,
    playHour,
    chartSamples,
    reset,
    goPrev,
    startPlayback,
    seekHour,
    replaySimulation,
    canGoPrev: step > 1 && !playing,
    showChart: Boolean(chartSamples && chartSamples.length > 0),
    showTimeline: playHour != null && (playing || step >= 3),
  };
}
