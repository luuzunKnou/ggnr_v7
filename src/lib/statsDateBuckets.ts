/**
 * 기간별 통계 구간(월·주·일) 라벨 생성.
 * DB 쪽 date_trunc('month'|'week'|'day') 결과 라벨과 같은 형식이어야 한다.
 * - 월: yy-MM / 주: MM-DD (그 주 월요일) / 일: MM-DD
 */
export type StatsDateType = 'month' | 'week' | 'day';

export const MAX_STAT_BUCKETS = 62;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseStatsDateType(raw: unknown): StatsDateType {
  const s = String(raw ?? 'month').trim();
  return s === 'week' || s === 'day' || s === 'month' ? s : 'month';
}

/** yyyyMMdd 또는 yyyy-MM-dd → 날짜 요소 */
function parseYmd(raw: unknown): { y: number; m: number; d: number } | null {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/-/g, '');
  if (!/^\d{8}$/.test(s)) return null;
  return {
    y: Number(s.slice(0, 4)),
    m: Number(s.slice(4, 6)),
    d: Number(s.slice(6, 8)),
  };
}

/**
 * 시작일~종료일 구간 라벨 목록. 최대 MAX_STAT_BUCKETS 개이며 넘으면 truncated.
 * 주별은 시작일이 속한 주의 월요일부터 시작해 DB 주 단위(월요일 시작)와 맞춘다.
 */
export function createStatsBuckets(
  startRaw: unknown,
  endRaw: unknown,
  dateType: StatsDateType
): { labels: string[]; truncated: boolean } {
  const start = parseYmd(startRaw);
  const end = parseYmd(endRaw);
  if (!start || !end) return { labels: [], truncated: false };

  const limit = MAX_STAT_BUCKETS + 1;
  const labels: string[] = [];
  const endDate = new Date(end.y, end.m - 1, end.d);

  if (dateType === 'month') {
    let y = start.y;
    let m = start.m;
    while ((y < end.y || (y === end.y && m <= end.m)) && labels.length < limit) {
      labels.push(`${String(y).slice(-2)}-${pad2(m)}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  } else {
    const cur = new Date(start.y, start.m - 1, start.d);
    if (dateType === 'week') {
      const dow = cur.getDay();
      cur.setDate(cur.getDate() - (dow === 0 ? 6 : dow - 1));
    }
    const step = dateType === 'week' ? 7 : 1;
    while (cur <= endDate && labels.length < limit) {
      labels.push(`${pad2(cur.getMonth() + 1)}-${pad2(cur.getDate())}`);
      cur.setDate(cur.getDate() + step);
    }
  }

  const truncated = labels.length > MAX_STAT_BUCKETS;
  return { labels: truncated ? labels.slice(0, MAX_STAT_BUCKETS) : labels, truncated };
}
