'use client';

import type { PopulationGridView, PopulationMapUnit, PopulationTopic } from './populationChangeConfig';
import { breaksForTopicView } from './populationChangeLegend';

export function PopulationChangeMapGuide({
  topic,
  view,
  mapUnit,
  selectedLabel,
  compact = false,
}: {
  topic: PopulationTopic;
  view: PopulationGridView;
  mapUnit: PopulationMapUnit;
  selectedLabel: string | null;
  compact?: boolean;
}) {
  const { title, unit, breaks } = breaksForTopicView(topic, view, mapUnit);
  const unitLabel = mapUnit === 'dong' ? '행정동' : '격자';
  const topicLabel =
    topic === 'resident'
      ? '거주민'
      : topic === 'foreigner'
        ? '외국인'
        : topic === 'floating'
          ? '유동'
          : '정주유형';

  if (compact) {
    return (
      <section className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 overflow-hidden">
        <span className="text-[11px] font-semibold">지도 표현</span>
        <span className="text-[10px] text-muted-foreground">
          {topicLabel} · {topic === 'settleType' ? title : `${unitLabel} · ${title}`}
          {unit ? ` (${unit})` : ''}
          {selectedLabel ? ` · ${selectedLabel}` : ''}
        </span>
        {breaks.map((b) => (
          <span key={b.label} className="inline-flex items-center gap-1 text-[10px] tabular-nums text-foreground/80">
            <span
              className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px] border border-border"
              style={{ backgroundColor: b.color }}
            />
            {b.label}
          </span>
        ))}
      </section>
    );
  }

  return (
    <section className="rounded-md border border-border p-2.5">
      <h3 className="text-[11px] font-semibold">지도 표현</h3>
      <p className="mt-0.5 text-[10px] text-muted-foreground">
        {topicLabel} · {unitLabel} · {title}
        {unit ? ` (${unit})` : ''}
        {selectedLabel ? ` · ${selectedLabel}` : ''}
      </p>
      <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
        {breaks.map((b) => (
          <li key={b.label} className="flex items-center gap-1.5 text-[10px] tabular-nums text-foreground/80">
            <span
              className="inline-block h-3 w-3 shrink-0 rounded-[2px] border border-border"
              style={{ backgroundColor: b.color }}
            />
            <span>{b.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
