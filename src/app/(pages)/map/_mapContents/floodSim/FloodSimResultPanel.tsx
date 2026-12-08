'use client';

import type { FloodFillResult } from '../../../3dMap/CesiumMap';
import type { FloodSimResult } from './floodSimTypes';

const m3s = (v: number) => `${v.toFixed(2)} ㎥/s`;
const int = (v: number) => Math.round(v).toLocaleString('ko-KR');

function Row({ label, value, tag, strong }: { label: string; value: string; tag?: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted-foreground">
        {label}
        {tag ? <span className="ml-1 rounded bg-muted px-1 text-[9px]">{tag}</span> : null}
      </dt>
      <dd className={strong ? 'font-medium tabular-nums text-foreground' : 'tabular-nums text-foreground'}>
        {value}
      </dd>
    </div>
  );
}

export default function FloodSimResultPanel({
  result,
  fill,
  busy,
  onClose,
}: {
  result: FloodSimResult;
  fill: FloodFillResult | null;
  busy: boolean;
  onClose: () => void;
}) {
  const p = result.params;
  const pct = Math.round(result.marginRatio * 100);
  const gradeClass =
    result.grade === '안전'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
      : result.grade === '주의'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
        : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200';
  const outletText =
    result.pipes.outletMethod === 'boundary'
      ? `출구 관 ${result.pipes.outletCount}개 합계`
      : result.pipes.outletMethod === 'largest'
        ? '최대 관 대체'
        : '관로 없음';

  return (
    <div className="pointer-events-auto absolute bottom-4 right-4 z-[80] max-h-[calc(100%-2rem)] w-[min(21rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-border bg-background/95 p-3 shadow-lg">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium">침수 시뮬레이션(참고)</p>
          <p className="text-[10px] text-muted-foreground">
            {result.district.name} · {p.rainMmHr} mm/hr · {p.durationMin}분 ·{' '}
            {(result.district.areaM2 / 10000).toFixed(1)} ha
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

      <div className="mb-2 flex items-end justify-between gap-2">
        <div>
          <p className="text-[10px] text-muted-foreground">배수 여유율 (인공배수량 ÷ 빗물 유입량)</p>
          <p className="text-2xl font-semibold tabular-nums tracking-tight">{pct}%</p>
        </div>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${gradeClass}`}>{result.grade}</span>
      </div>

      <dl className="space-y-0.5 text-[11px]">
        <Row label="빗물 유입량" tag="합리식" value={m3s(result.inflowM3s)} strong />
        <Row label="인공배수량" value={m3s(result.drainM3s)} strong />
        <div className="space-y-0.5 border-l-2 border-border pl-2">
          <Row
            label={`관로 능력${result.bottleneck === 'pipe' ? ' (병목)' : ''}`}
            tag="매닝·만관"
            value={m3s(result.pipeCapacityM3s)}
          />
          <Row
            label={`유입구 능력${result.bottleneck === 'inlet' ? ' (병목)' : ''}`}
            tag="가정값"
            value={m3s(result.inletCapacityM3s)}
          />
          <Row label="펌프" tag="가정값" value={m3s(result.pumpM3s)} />
        </div>
        <Row label="초과 유출량" value={m3s(result.excessM3s)} />
        <Row label="초과 체적" value={`${int(result.excessVolumeM3)} ㎥`} strong />
      </dl>

      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 border-t border-border pt-2 text-[10px]">
        <Row label="빗물 관로" value={`${int(result.pipes.count)}개`} />
        <Row label="총 연장" value={`${(result.pipes.totalLengthM / 1000).toFixed(2)} km`} />
        <Row
          label="최대 구경"
          value={result.pipes.maxDiameterMm ? `${int(result.pipes.maxDiameterMm)} mm` : '—'}
        />
        <Row label="관로 기준" value={outletText} />
        <Row label="빗물 맨홀" value={`${int(result.manholeCount)}개`} />
        <Row label="빗물받이" value={`${int(result.inletCount)}개`} />
      </dl>

      {result.excessVolumeM3 > 0 ? (
        <div className="mt-2 border-t border-border pt-2 text-[11px]">
          <p className="mb-0.5 text-[10px] text-muted-foreground">저지대 채움 (지형·메시 높이 기준, 참고용)</p>
          {fill ? (
            <dl className="space-y-0.5">
              <Row label="예상 침수 면적" value={`${int(fill.floodedAreaM2)} ㎡`} />
              <Row label="최대 수심" value={`${fill.maxDepthM.toFixed(2)} m`} />
              <Row label="계산 격자" value={`${fill.cellM.toFixed(1)} m`} />
            </dl>
          ) : (
            <p className="text-[10px] text-muted-foreground">
              {busy ? '계산 중…' : '저지대 높이를 구하지 못했습니다.'}
            </p>
          )}
        </div>
      ) : null}

      {result.notes.length ? (
        <ul className="mt-2 list-disc space-y-0.5 border-t border-border pl-4 pt-2 text-[10px] text-amber-700 dark:text-amber-300">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}

      <p className="mt-2 border-t border-border pt-2 text-[10px] leading-snug text-muted-foreground">
        유입량 Q = C·I·A/360 (하수도 설계 기준 합리식), 관로 능력은 매닝 공식(관 가득 찬 상태)이며
        유입구·펌프는 입력 가정값입니다. 인공배수량 = min(관로, 유입구) + 펌프. 시간에 따른 관 수위·역류는
        반영하지 않는 정상류 비교입니다.
      </p>
    </div>
  );
}
