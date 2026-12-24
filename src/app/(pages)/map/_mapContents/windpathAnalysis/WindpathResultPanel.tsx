'use client';

import type { WindFrontalResult, WindpathResult } from '../../../3dMap/CesiumMap';
import { WIND_SPEED_STOPS } from '../../../3dMap/lib/windpathAnalysis';
import { WIND_LF_STOPS, WIND_PATH_COLOR } from '../../../3dMap/lib/windpathFrontal';

function gradient(stops: [number, string][]) {
  const max = stops[stops.length - 1]![0];
  return `linear-gradient(to right, ${stops
    .map(([v, c]) => `${c} ${Math.round((v / max) * 100)}%`)
    .join(', ')})`;
}

const SPEED_GRADIENT = gradient(WIND_SPEED_STOPS);
const LF_GRADIENT = gradient(WIND_LF_STOPS);

const pct = (r: number) => `${Math.round(r * 100)}%`;

function GradeBadge({ grade }: { grade: '양호' | '보통' | '불량' }) {
  return (
    <span
      className={
        grade === '양호'
          ? 'rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
          : grade === '보통'
            ? 'rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200'
            : 'rounded bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-200'
      }
    >
      {grade}
    </span>
  );
}

function FrontalBody({ result }: { result: WindFrontalResult }) {
  return (
    <>
      <div className="mb-2 flex items-end justify-between gap-2">
        <div>
          <p className="text-[10px] text-muted-foreground">평균 정면면적지수</p>
          <p className="text-2xl font-semibold tabular-nums tracking-tight">
            {result.meanLambdaF.toFixed(2)}
          </p>
        </div>
        <GradeBadge grade={result.grade} />
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
        <div className="flex justify-between gap-2">
          <dt>통풍 원활 칸</dt>
          <dd className="tabular-nums text-foreground">{pct(result.goodRatio)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>막힘 칸</dt>
          <dd className="tabular-nums text-foreground">{pct(result.poorRatio)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>건물 피복률</dt>
          <dd className="tabular-nums text-foreground">{pct(result.buildingCoverage)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>바람길 후보</dt>
          <dd className="tabular-nums text-foreground">{result.pathCount}개</dd>
        </div>
      </dl>

      <div className="mt-2">
        <div className="h-2 rounded-full" style={{ background: LF_GRADIENT }} />
        <div className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
          <span>0 원활</span>
          <span>0.2</span>
          <span>0.35</span>
          <span>0.5+ 막힘</span>
        </div>
        <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
          <span className="h-0.5 w-4 rounded" style={{ background: WIND_PATH_COLOR }} />
          {result.pathCount
            ? '바람길 후보(최소 저항 경로)'
            : '평균 지수 0.3 이하인 바람길 후보 없음'}
        </p>
        <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
          정면면적지수 = 풍향에서 본 건물 투영 면적 ÷ 칸 면적 (Wong 외, 2010).
          {result.mostDetailed ? '' : ' 현재 화면 상세도 기준 샘플이라 오차가 클 수 있습니다.'}
        </p>
      </div>
    </>
  );
}

function FlowBody({ result }: { result: WindpathResult }) {
  return (
    <>
      <div className="mb-2 flex items-end justify-between gap-2">
        <div>
          <p className="text-[10px] text-muted-foreground">통풍 원활 구역</p>
          <p className="text-2xl font-semibold tabular-nums tracking-tight">
            {Math.round((1 - result.stagnantRatio) * 100)}%
          </p>
        </div>
        <GradeBadge grade={result.grade} />
      </div>

      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
        <div>
          <dt>정체</dt>
          <dd className="tabular-nums text-foreground">{pct(result.stagnantRatio)}</dd>
        </div>
        <div>
          <dt>가속</dt>
          <dd className="tabular-nums text-foreground">{pct(result.fastRatio)}</dd>
        </div>
        <div>
          <dt>건물·장애물</dt>
          <dd className="tabular-nums text-foreground">{pct(result.obstacleRatio)}</dd>
        </div>
      </dl>

      <div className="mt-2">
        <div className="h-2 rounded-full" style={{ background: SPEED_GRADIENT }} />
        <div className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
          <span>정체</span>
          <span>보통</span>
          <span>가속</span>
        </div>
        <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
          2차원 간이 흐름 시각화입니다. 지붕 위 흐름·건물 뒤 와류를 반영하지 않으며 풍속(m/s)이
          아닙니다.
        </p>
      </div>
    </>
  );
}

export default function WindpathResultPanel({
  result,
  onClose,
}: {
  result: WindpathResult | WindFrontalResult;
  onClose: () => void;
}) {
  const sub =
    result.kind === 'frontal'
      ? `칸 ${Math.round(result.cellM)} m · 통풍지표`
      : `격자 ${result.gridStepM.toFixed(1)} m · 흐름 보기`;

  return (
    <div className="pointer-events-auto absolute bottom-4 right-4 z-[80] w-[min(20rem,calc(100vw-2rem))] rounded-md border border-border bg-background/95 p-3 shadow-lg">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium">바람길 진단(참고)</p>
          <p className="text-[10px] text-muted-foreground">
            풍향 {Math.round(result.headingDeg)}° · {Math.round(result.rangeM)} m · {sub}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-muted"
        >
          닫기
        </button>
      </div>
      {result.kind === 'frontal' ? <FrontalBody result={result} /> : <FlowBody result={result} />}
    </div>
  );
}
