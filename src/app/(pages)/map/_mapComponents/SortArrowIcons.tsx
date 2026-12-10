import type { SVGProps } from 'react';

type SortArrowProps = SVGProps<SVGSVGElement>;

const base = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

/** 화살촉 stroke 2 · 기둥 stroke 3 (크기 class는 호출처) */
export function SortArrowUpDown({ className, ...rest }: SortArrowProps) {
  return (
    <svg {...base} {...rest} className={className}>
      <path d="m21 16-4 4-4-4" strokeWidth={2} />
      <path d="m3 8 4-4 4 4" strokeWidth={2} />
      <path d="M17 20V4" strokeWidth={3} />
      <path d="M7 4v16" strokeWidth={3} />
    </svg>
  );
}

export function SortArrowUp({ className, ...rest }: SortArrowProps) {
  return (
    <svg {...base} {...rest} className={className}>
      <path d="m5 12 7-7 7 7" strokeWidth={2} />
      <path d="M12 19V5" strokeWidth={3} />
    </svg>
  );
}

export function SortArrowDown({ className, ...rest }: SortArrowProps) {
  return (
    <svg {...base} {...rest} className={className}>
      <path d="m19 12-7 7-7-7" strokeWidth={2} />
      <path d="M12 5v14" strokeWidth={3} />
    </svg>
  );
}
