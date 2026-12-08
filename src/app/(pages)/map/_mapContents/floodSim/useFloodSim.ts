'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { call } from '@/lib/api';
import type { CesiumMapRef, CesiumWorldPick, FloodFillResult } from '../../../3dMap/CesiumMap';
import type { FloodDistrict, FloodSimResult } from './floodSimTypes';

export type FloodSimStep = 1 | 2 | 3;
export type FloodRainSource = '5y' | '10y' | 'custom';

/** 가정값 기본 (담당 부서 기준 확정 전) */
export const FLOOD_DEFAULTS = {
  runoffCoef: 0.6,
  customRainMmHr: 50,
  durationMin: 60,
  perManholeM3s: 0.02,
  perInletM3s: 0.01,
  pumpM3s: 0,
};

const STEP_HINT: Record<FloodSimStep, string> = {
  1: '지도에서 배수분구를 클릭하세요.',
  2: '강우 조건과 가정값을 정한 뒤 «시뮬레이션 실행»을 누르세요.',
  3: '결과는 우하단에 표시됩니다. 조건을 바꿔 다시 실행할 수 있습니다(참고용).',
};

function unwrap<T>(res: unknown): T | undefined {
  const r = res as { data?: T } | undefined;
  return (r?.data ?? res) as T | undefined;
}

export function useFloodSim(
  active: boolean,
  cesiumMapRef: RefObject<CesiumMapRef | null>,
  mapApiEpoch = 0
) {
  const [step, setStep] = useState<FloodSimStep>(1);
  const [district, setDistrict] = useState<FloodDistrict | null>(null);
  const [rainSource, setRainSource] = useState<FloodRainSource>('custom');
  const [customRainMmHr, setCustomRainMmHr] = useState(FLOOD_DEFAULTS.customRainMmHr);
  const [durationMin, setDurationMin] = useState(FLOOD_DEFAULTS.durationMin);
  const [runoffCoef, setRunoffCoef] = useState(FLOOD_DEFAULTS.runoffCoef);
  const [perManholeM3s, setPerManholeM3s] = useState(FLOOD_DEFAULTS.perManholeM3s);
  const [perInletM3s, setPerInletM3s] = useState(FLOOD_DEFAULTS.perInletM3s);
  const [pumpM3s, setPumpM3s] = useState(FLOOD_DEFAULTS.pumpM3s);
  const [hintError, setHintError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [result, setResult] = useState<FloodSimResult | null>(null);
  const [fill, setFill] = useState<FloodFillResult | null>(null);
  const busyRef = useRef(false);

  const rainMmHr =
    rainSource === '5y'
      ? district?.rain5y ?? 0
      : rainSource === '10y'
        ? district?.rain10y ?? 0
        : customRainMmHr;

  const clearAll = useCallback(() => {
    cesiumMapRef.current?.clearFloodSim();
  }, [cesiumMapRef]);

  const resetState = useCallback(() => {
    setStep(1);
    setDistrict(null);
    setResult(null);
    setFill(null);
    setHintError(null);
    setBusy(false);
    busyRef.current = false;
  }, []);

  const reset = useCallback(() => {
    resetState();
    clearAll();
  }, [clearAll, resetState]);

  const handlePick = useCallback(
    async (pick: CesiumWorldPick) => {
      const api = cesiumMapRef.current;
      if (!api || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setBusyText('배수분구를 찾는 중…');
      setHintError(null);
      try {
        const res = unwrap<{ success: boolean; message?: string; district?: FloodDistrict }>(
          await call('', 'POST', {
            service: 'floodSimService',
            action: 'findFloodDistrictAt',
            params: { lon: pick.lon, lat: pick.lat },
          })
        );
        if (!res?.success || !res.district) {
          setHintError(res?.message || '배수분구를 찾을 수 없습니다.');
          return;
        }
        const d = res.district;
        setDistrict(d);
        setRainSource(d.rain10y ? '10y' : d.rain5y ? '5y' : 'custom');
        setRunoffCoef(d.runoffCoef ?? FLOOD_DEFAULTS.runoffCoef);
        setResult(null);
        setFill(null);
        api.showFloodDistrict(d.rings);
        setStep(2);
      } catch {
        setHintError('배수분구 조회에 실패했습니다.');
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [cesiumMapRef]
  );

  const runSim = useCallback(async () => {
    const api = cesiumMapRef.current;
    if (!api || !district || busyRef.current || !(rainMmHr > 0)) return;
    busyRef.current = true;
    setBusy(true);
    setBusyText('관로·맨홀·빗물받이를 집계하는 중…');
    setHintError(null);
    setResult(null);
    setFill(null);
    api.showFloodDistrict(district.rings);
    try {
      const res = unwrap<{ success: boolean; message?: string; result?: FloodSimResult }>(
        await call('', 'POST', {
          service: 'floodSimService',
          action: 'runFloodSim',
          params: {
            districtKey: district.key,
            rainMmHr,
            durationMin,
            runoffCoef,
            perManholeM3s,
            perInletM3s,
            pumpM3s,
          },
        })
      );
      if (!res?.success || !res.result) {
        setHintError(res?.message || '시뮬레이션에 실패했습니다.');
        return;
      }
      setResult(res.result);
      setStep(3);
      if (res.result.excessVolumeM3 > 0) {
        setBusyText('저지대 침수 범위를 계산하는 중… 0%');
        const f = await api.runFloodFill({
          rings: district.rings,
          volumeM3: res.result.excessVolumeM3,
          onProgress: (r) => setBusyText(`저지대 침수 범위를 계산하는 중… ${Math.round(r * 100)}%`),
        });
        setFill(f);
      }
    } catch {
      setHintError('시뮬레이션 요청에 실패했습니다.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [
    cesiumMapRef,
    district,
    rainMmHr,
    durationMin,
    runoffCoef,
    perManholeM3s,
    perInletM3s,
    pumpM3s,
  ]);

  useEffect(() => {
    if (!active) {
      clearAll();
      resetState();
      return;
    }
    reset();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active) return;
    const api = cesiumMapRef.current;
    if (!api) return;
    if (step === 1 && !busy) {
      api.startClickCapture((pick) => {
        void handlePick(pick);
      });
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
      reset();
      return;
    }
    if (step === 3 && district) {
      setResult(null);
      setFill(null);
      cesiumMapRef.current?.showFloodDistrict(district.rings);
      setStep(2);
    }
  }, [cesiumMapRef, district, reset, step]);

  return {
    step,
    district,
    hint: busy ? busyText : STEP_HINT[step],
    hintError,
    busy,
    rainSource,
    setRainSource,
    customRainMmHr,
    setCustomRainMmHr,
    rainMmHr,
    durationMin,
    setDurationMin,
    runoffCoef,
    setRunoffCoef,
    perManholeM3s,
    setPerManholeM3s,
    perInletM3s,
    setPerInletM3s,
    pumpM3s,
    setPumpM3s,
    canGoPrev: step > 1 && !busy,
    canRun: Boolean(district) && rainMmHr > 0 && runoffCoef > 0 && runoffCoef <= 1 && !busy,
    runSim,
    goPrev,
    reset,
    result,
    fill,
    showResult: Boolean(result),
  };
}
