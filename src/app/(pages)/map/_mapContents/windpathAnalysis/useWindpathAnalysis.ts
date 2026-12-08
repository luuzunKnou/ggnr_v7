'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type {
  CesiumMapRef,
  CesiumWorldPick,
  WindFrontalResult,
  WindpathResult,
} from '../../../3dMap/CesiumMap';

export type WindpathStep = 1 | 2 | 3;

/** frontal: 통풍지표(정면면적지수·최소 저항 경로), flow: 간이 흐름선 */
export type WindpathMode = 'frontal' | 'flow';

export type WindAnalysisResult = WindpathResult | WindFrontalResult;

const RESULT_HINT: Record<WindpathMode, string> = {
  frontal:
    '칸 색은 정면면적지수(초록=통풍 원활, 빨강=막힘), 청록 화살은 바람길 후보입니다(참고용). 풍향을 바꿔 다시 실행할 수 있습니다.',
  flow: '건물을 돌아 흐르는 간이 흐름선입니다(파랑=정체, 빨강=가속, 시각 참고용). 풍향을 바꿔 다시 실행할 수 있습니다.',
};

export type WindpathPoint = {
  lon: number;
  lat: number;
  height: number;
};

const STEP_HINT: Record<WindpathStep, string> = {
  1: '지도에서 바람길을 볼 기준점을 클릭하세요.',
  2: '풍향을 정한 뒤 «통풍지표 분석» 또는 «흐름 보기»를 누르세요. (0°=북, 시계방향)',
  3: '',
};

export function useWindpathAnalysis(
  active: boolean,
  cesiumMapRef: RefObject<CesiumMapRef | null>,
  mapApiEpoch = 0
) {
  const [step, setStep] = useState<WindpathStep>(1);
  const [origin, setOrigin] = useState<WindpathPoint | null>(null);
  const [headingDeg, setHeadingDeg] = useState(270); // 서풍 기본(동쪽으로 흐름)
  const [rangeM, setRangeM] = useState(400);
  const [hintError, setHintError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WindAnalysisResult | null>(null);
  const [progress, setProgress] = useState(0);
  const [runningMode, setRunningMode] = useState<WindpathMode | null>(null);
  const originRef = useRef(origin);
  originRef.current = origin;
  const busyRef = useRef(false);

  const clearGraphics = useCallback(() => {
    cesiumMapRef.current?.clearWindpathAnalysis();
    cesiumMapRef.current?.clearAnalysisMarkers();
  }, [cesiumMapRef]);

  const reset = useCallback(() => {
    setStep(1);
    setOrigin(null);
    setHintError(null);
    setResult(null);
    setBusy(false);
    busyRef.current = false;
    clearGraphics();
  }, [clearGraphics]);

  const runAnalysis = useCallback(async (mode: WindpathMode) => {
    const api = cesiumMapRef.current;
    const pt = originRef.current;
    if (!api || !pt || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRunningMode(mode);
    setHintError(null);
    setProgress(0);
    setResult(null);
    api.clearWindpathAnalysis();
    try {
      const runOpts = {
        origin: pt,
        headingDeg,
        rangeM,
        onProgress: (r: number) => setProgress(r),
      };
      const out =
        mode === 'frontal'
          ? await api.runWindFrontalAnalysis(runOpts)
          : await api.runWindpathAnalysis(runOpts);
      if (!out) throw new Error('windpath failed');
      setResult(out);
      setStep(3);
      api.setAnalysisMarkers([
        {
          id: 'windpath-origin',
          lon: pt.lon,
          lat: pt.lat,
          height: pt.height,
          color: '#3b82f6',
          label: '기준',
        },
      ]);
    } catch {
      setHintError('바람길 분석에 실패했습니다. 기준점·메시를 확인해 주세요.');
    } finally {
      busyRef.current = false;
      setBusy(false);
      setRunningMode(null);
    }
  }, [cesiumMapRef, headingDeg, rangeM]);

  const runFrontal = useCallback(() => runAnalysis('frontal'), [runAnalysis]);
  const runFlow = useCallback(() => runAnalysis('flow'), [runAnalysis]);

  const handlePick = useCallback(
    (pick: CesiumWorldPick) => {
      const api = cesiumMapRef.current;
      if (!api || busyRef.current) return;
      setHintError(null);
      const pt = { lon: pick.lon, lat: pick.lat, height: pick.height };
      setOrigin(pt);
      api.setAnalysisMarkers([
        {
          id: 'windpath-origin',
          lon: pt.lon,
          lat: pt.lat,
          height: pt.height,
          color: '#3b82f6',
          label: '기준',
        },
      ]);
      api.flyToWorldPosition(pt.lon, pt.lat, pt.height, 280, -45, headingDeg);
      setResult(null);
      api.clearWindpathAnalysis();
      setStep(2);
    },
    [cesiumMapRef, headingDeg]
  );

  useEffect(() => {
    if (!active) {
      cesiumMapRef.current?.stopClickCapture();
      clearGraphics();
      setStep(1);
      setOrigin(null);
      setResult(null);
      setHintError(null);
      setBusy(false);
      return;
    }
    reset();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active) return;
    const api = cesiumMapRef.current;
    if (!api) return;
    if (step === 1 && !busy) {
      api.startClickCapture(handlePick);
    } else {
      api.stopClickCapture();
    }
    return () => {
      api.stopClickCapture();
    };
  }, [active, step, busy, handlePick, cesiumMapRef, mapApiEpoch]);

  const goPrev = useCallback(() => {
    if (busyRef.current) return;
    setHintError(null);
    if (step === 2) {
      setOrigin(null);
      setResult(null);
      clearGraphics();
      setStep(1);
      return;
    }
    if (step === 3) {
      setResult(null);
      cesiumMapRef.current?.clearWindpathAnalysis();
      setStep(2);
    }
  }, [cesiumMapRef, clearGraphics, step]);

  return {
    step,
    origin,
    headingDeg,
    setHeadingDeg,
    rangeM,
    setRangeM,
    hint: busy
      ? `${runningMode === 'frontal' ? '통풍지표를' : '흐름선을'} 계산하는 중… ${Math.round(progress * 100)}%`
      : step === 3 && result
        ? RESULT_HINT[result.kind]
        : STEP_HINT[step],
    runningMode,
    hintError,
    busy,
    result,
    reset,
    goPrev,
    canGoPrev: step > 1 && !busy,
    canRun: Boolean(origin) && !busy,
    runFrontal,
    runFlow,
    showResult: Boolean(result),
  };
}
