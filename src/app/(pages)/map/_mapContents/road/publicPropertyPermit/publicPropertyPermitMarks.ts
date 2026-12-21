export type HashMarkPart = { text: string; red: boolean };

/** `#글자#` 구간은 빨간 글자. `#` 자체는 화면에 두지 않는다. */
export function splitHashMarks(value: unknown): HashMarkPart[] {
  const s = String(value ?? '');
  const parts: HashMarkPart[] = [];
  const re = /#([^#]*)#/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push({ text: s.slice(last, m.index), red: false });
    const inner = m[1] ?? '';
    if (inner) parts.push({ text: inner, red: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push({ text: s.slice(last), red: false });
  return parts;
}

export function stripHashMarks(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s.includes('#')) return s;
  return splitHashMarks(s)
    .map((p) => p.text)
    .join('')
    .trim();
}

/** 원본 칸 전체가 `#값#`이면 화면 문구도 같은 표시를 유지한다. */
export function keepHashMark(source: unknown, text: string): string {
  const raw = String(source ?? '').trim();
  const body = String(text ?? '').trim();
  if (!body) return '';
  if (raw.length >= 2 && raw.startsWith('#') && raw.endsWith('#')) return `#${body}#`;
  return body;
}
