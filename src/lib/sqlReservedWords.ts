/**
 * PostgreSQL 에서 따옴표 없이 컬럼 이름으로 쓸 수 없는(또는 위험한) 낱말.
 * 엑셀 머리글이 «case»·«row»·«order» 처럼 이 낱말이면 테이블 생성이 «syntax error» 로 실패한다.
 * 목록: PostgreSQL 문서 «SQL Key Words» 의 reserved + 컬럼 정의에서 문제를 일으키는 type/function 이름.
 * 클라이언트(영문 컬럼명 자동 생성·검사)와 서버(나의지도 저장 전 검사)가 함께 쓴다.
 */
const WORDS = `
all analyse analyze and any array as asc asymmetric authorization binary both case cast check collate
collation column concurrently constraint create cross current_catalog current_date current_role
current_schema current_time current_timestamp current_user default deferrable desc distinct do else end
except false fetch for foreign freeze from full grant group having ilike in initially inner intersect into
is isnull join lateral leading left like limit localtime localtimestamp natural not notnull null offset on
only or order outer overlaps placing primary references returning right select session_user similar some
symmetric system_user table tablesample then to trailing true union unique user using variadic verbose when
where window with
between bigint bit boolean char character coalesce dec decimal exists extract float greatest grouping
inout int integer interval least national nchar none normalize nullif numeric out overlay position
precision real row setof smallint substring time timestamp treat trim values varchar
`;

export const SQL_RESERVED_WORDS: ReadonlySet<string> = new Set(WORDS.split(/\s+/).filter(Boolean));

/** 따옴표 없이 컬럼 이름으로 쓸 수 없는 낱말인지 (소문자 기준) */
export function isSqlReservedWord(name: string): boolean {
  return SQL_RESERVED_WORDS.has(String(name ?? '').trim().toLowerCase());
}
