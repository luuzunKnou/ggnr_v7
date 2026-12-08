/**
 * 레이어별 SHP·엑셀·첨부 다운로드 승인 주체 (layer_download_auth)
 * 첨부파일도 auth_type 권한을 따른다. team이면 auth_detail(ug_name[])로 승인 부서 제한.
 * team인데 부서가 비면 접수 시 자동승인과 동일.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/database/db';
import {
  LDA_AUTH_ADMIN,
  LDA_AUTH_AUTO,
  LDA_AUTH_NONE,
  LDA_AUTH_TEAM,
  LAYER_DOWNLOAD_AUTH_VALUES,
  layerDownloadAuth,
  type LayerDownloadAuthValue,
} from '@/database/schema/layer_download_auth';
import { ensureLayerDownloadAuthTable } from '@/service/ensureLayerAppTables';

const BACKUP_RE = /_bak\d*$/i;
const TEMP_RE = /^_(cmp_|sync_|rctmp_)/i;

export function normalizeLayerDownloadAuth(raw: unknown): LayerDownloadAuthValue {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase();
  if ((LAYER_DOWNLOAD_AUTH_VALUES as readonly string[]).includes(v)) {
    return v as LayerDownloadAuthValue;
  }
  return LDA_AUTH_AUTO;
}

export function normalizeLayerSchema(raw: unknown): 'layer' | 'public_layer' {
  return String(raw ?? '').trim().toLowerCase() === 'public_layer'
    ? 'public_layer'
    : 'layer';
}

/** 팀장 승인 부서 선택에서 제외 — 해당 부서는 항상 승인 가능 */
export const TEAM_AUTH_DETAIL_EXCLUDED_UG = new Set(['관리자', '개발자']);

/** auth_detail jsonb → ug_name 배열 또는 null (파싱 실패·빈값 → null). 관리자·개발자 제외 */
export function normalizeAuthDetail(raw: unknown): string[] | null {
  if (raw == null) return null;
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (!t || t === 'null') return null;
    try {
      arr = JSON.parse(t);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr)) return null;
  const names = arr
    .map((x) => String(x ?? '').trim())
    .filter((n) => n && !TEAM_AUTH_DETAIL_EXCLUDED_UG.has(n));
  return names.length ? Array.from(new Set(names)) : null;
}

export function mergeAuthDetail(
  a: string[] | null | undefined,
  b: string[] | null | undefined
): string[] | null {
  const left = normalizeAuthDetail(a);
  const right = normalizeAuthDetail(b);
  if (!left && !right) return null;
  if (!left) return right;
  if (!right) return left;
  return Array.from(new Set([...left, ...right]));
}

/** none < auto < team < admin — 여러 레이어일 때 가장 엄격한 값 */
export function pickStrictestDownloadAuth(
  values: LayerDownloadAuthValue[]
): LayerDownloadAuthValue {
  let best: LayerDownloadAuthValue = LDA_AUTH_NONE;
  let score = -1;
  const rank: Record<LayerDownloadAuthValue, number> = {
    [LDA_AUTH_NONE]: 0,
    [LDA_AUTH_AUTO]: 1,
    [LDA_AUTH_TEAM]: 2,
    [LDA_AUTH_ADMIN]: 3,
  };
  for (const v of values) {
    const n = normalizeLayerDownloadAuth(v);
    if (rank[n] > score) {
      score = rank[n];
      best = n;
    }
  }
  return best;
}

/**
 * tables.json(defineLayer) 기준 기본값.
 * SHP·엑셀·첨부=auto. 레이어명·한글명·그룹에 «민원»이면 team.
 */
export function resolveDownloadAuthDefaultsFromDefine(
  row: Record<string, unknown> | null | undefined
): { authType: LayerDownloadAuthValue; authDetail: string[] | null } {
  const name = String(row?.define_table_name ?? '');
  const kor = String(row?.define_table_kor_name ?? '');
  const group = String(row?.define_table_group ?? '');
  const isMinwon =
    name.includes('민원') || kor.includes('민원') || group.includes('민원');

  const raw = String(
    row?.define_table_auth_type ?? row?.define_table_shp_excel ?? ''
  ).trim();

  const authType = raw
    ? normalizeLayerDownloadAuth(raw)
    : isMinwon
      ? LDA_AUTH_TEAM
      : LDA_AUTH_AUTO;

  return { authType, authDetail: null };
}

async function loadDefineAuthMap(): Promise<
  Map<string, { authType: LayerDownloadAuthValue; authDetail: string[] | null }>
> {
  const map = new Map<
    string,
    { authType: LayerDownloadAuthValue; authDetail: string[] | null }
  >();
  try {
    const { getDefineLayerTables } = await import('@/service/devTestService');
    const defineRes = await getDefineLayerTables();
    if (!defineRes.success || !Array.isArray(defineRes.tables)) return map;
    for (const raw of defineRes.tables) {
      const t = raw as Record<string, unknown>;
      const tableName = String(t.define_table_name ?? '').trim();
      if (!tableName) continue;
      const schema = normalizeLayerSchema(t.define_table_schema);
      const defaults = resolveDownloadAuthDefaultsFromDefine(t);
      map.set(`${schema}:${tableName.toLowerCase()}`, defaults);
      if (!map.has(`*:${tableName.toLowerCase()}`)) {
        map.set(`*:${tableName.toLowerCase()}`, defaults);
      }
    }
  } catch {
    /* ignore */
  }
  return map;
}

/** 분할 레이어 → 부모 테이블명 (소문자 키) */
async function loadParentLayerMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const { getDefineLayerTables } = await import('@/service/devTestService');
    const defineRes = await getDefineLayerTables();
    if (!defineRes.success || !Array.isArray(defineRes.tables)) return map;
    for (const raw of defineRes.tables) {
      const t = raw as Record<string, unknown>;
      const tableName = String(t.define_table_name ?? '').trim();
      const parent = String(t.define_table_parents_layer ?? '').trim();
      if (!tableName || !parent) continue;
      map.set(tableName.toLowerCase(), parent);
    }
  } catch {
    /* ignore */
  }
  return map;
}

async function findAuthRow(schema: 'layer' | 'public_layer', tableName: string) {
  const name = tableName.trim();
  if (!name) return null;
  const [exact] = await db
    .select()
    .from(layerDownloadAuth)
    .where(
      and(
        eq(layerDownloadAuth.tableSchema, schema),
        eq(layerDownloadAuth.tableName, name)
      )
    )
    .limit(1);
  if (exact) return exact;
  const rows = await db
    .select()
    .from(layerDownloadAuth)
    .where(
      and(
        eq(layerDownloadAuth.tableSchema, schema),
        sql`lower(${layerDownloadAuth.tableName}) = ${name.toLowerCase()}`
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

async function seedMissingFromGeometryColumns(): Promise<void> {
  const result = await db.execute(
    sql`
      SELECT f_table_schema, f_table_name
      FROM geometry_columns
      WHERE f_table_schema IN ('layer', 'public_layer')
    `
  );
  const rows = (result.rows ?? []) as Array<{
    f_table_schema?: string;
    f_table_name?: string;
  }>;
  const defineMap = await loadDefineAuthMap();
  const now = new Date().toISOString();
  for (const r of rows) {
    const schema = normalizeLayerSchema(r.f_table_schema);
    const table = String(r.f_table_name ?? '').trim();
    if (!table || BACKUP_RE.test(table) || TEMP_RE.test(table)) continue;
    const defaults =
      defineMap.get(`${schema}:${table.toLowerCase()}`) ??
      defineMap.get(`*:${table.toLowerCase()}`) ??
      resolveDownloadAuthDefaultsFromDefine({
        define_table_name: table,
      });
    await db
      .insert(layerDownloadAuth)
      .values({
        tableSchema: schema,
        tableName: table,
        authType: defaults.authType,
        authDetail: null,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }
}

export async function ensureLayerDownloadAuthReady(): Promise<void> {
  await ensureLayerDownloadAuthTable();
  try {
    await seedMissingFromGeometryColumns();
  } catch {
    /* seed best-effort */
  }
}

export type LayerDownloadAuthRow = {
  tableSchema: string;
  tableName: string;
  authType: LayerDownloadAuthValue;
  authDetail: string[] | null;
};

export async function listLayerDownloadAuth(): Promise<{
  success: true;
  rows: LayerDownloadAuthRow[];
} | {
  success: false;
  error: string;
  rows: LayerDownloadAuthRow[];
}> {
  try {
    await ensureLayerDownloadAuthReady();
    const rows = await db.select().from(layerDownloadAuth);
    return {
      success: true,
      rows: rows.map((r) => ({
        tableSchema: String(r.tableSchema ?? ''),
        tableName: String(r.tableName ?? ''),
        authType: normalizeLayerDownloadAuth(r.authType),
        authDetail: normalizeAuthDetail(r.authDetail),
      })),
    };
  } catch (e: unknown) {
    return {
      success: false,
      error: e instanceof Error ? e.message : String(e),
      rows: [],
    };
  }
}

export async function getLayerDownloadAuth(params: {
  schema?: string;
  tableName?: string;
  /** 부모 재귀 조회 생략 (내부용) */
  skipParent?: boolean;
}): Promise<{
  success: true;
  authType: LayerDownloadAuthValue;
  authDetail: string[] | null;
} | {
  success: false;
  error: string;
}> {
  const tableName = String(params.tableName ?? '').trim();
  if (!tableName) return { success: false, error: 'tableName이 필요합니다.' };
  const schema = normalizeLayerSchema(params.schema);
  try {
    await ensureLayerDownloadAuthReady();
    const row = await findAuthRow(schema, tableName);
    let authType: LayerDownloadAuthValue;
    let authDetail: string[] | null;
    if (!row) {
      const defineMap = await loadDefineAuthMap();
      const defaults =
        defineMap.get(`${schema}:${tableName.toLowerCase()}`) ??
        defineMap.get(`*:${tableName.toLowerCase()}`) ??
        resolveDownloadAuthDefaultsFromDefine({ define_table_name: tableName });
      const now = new Date().toISOString();
      await db
        .insert(layerDownloadAuth)
        .values({
          tableSchema: schema,
          tableName,
          authType: defaults.authType,
          authDetail: null,
          updatedAt: now,
        })
        .onConflictDoNothing();
      authType = defaults.authType;
      authDetail = null;
    } else {
      authType = normalizeLayerDownloadAuth(row.authType);
      authDetail =
        authType === LDA_AUTH_TEAM ? normalizeAuthDetail(row.authDetail) : null;
    }

    if (!params.skipParent) {
      const parentMap = await loadParentLayerMap();
      const parent = parentMap.get(tableName.toLowerCase());
      if (parent && parent.toLowerCase() !== tableName.toLowerCase()) {
        const parentAuth = await getLayerDownloadAuth({
          schema,
          tableName: parent,
          skipParent: true,
        });
        if (parentAuth.success) {
          const next = pickStrictestDownloadAuth([authType, parentAuth.authType]);
          if (next === LDA_AUTH_TEAM) {
            authDetail = mergeAuthDetail(
              authType === LDA_AUTH_TEAM ? authDetail : null,
              parentAuth.authType === LDA_AUTH_TEAM ? parentAuth.authDetail : null
            );
          } else {
            authDetail = null;
          }
          authType = next;
        }
      }
    }

    return { success: true, authType, authDetail };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function upsertLayerDownloadAuth(params: {
  schema?: string;
  tableName?: string;
  /** @deprecated 호환 — authType / auth_type 사용 */
  field?: string;
  value?: string;
  authType?: string;
  authDetail?: unknown;
}): Promise<{ success: true } | { success: false; error: string }> {
  const tableName = String(params.tableName ?? '').trim();
  if (!tableName) return { success: false, error: 'tableName이 필요합니다.' };
  const schema = normalizeLayerSchema(params.schema);

  const fieldRaw = String(params.field ?? '').trim();
  const valueFromField =
    fieldRaw === 'authType' ||
    fieldRaw === 'auth_type' ||
    fieldRaw === 'shpExcel' ||
    fieldRaw === 'shp_excel' ||
    !fieldRaw
      ? params.value
      : undefined;

  const authType = normalizeLayerDownloadAuth(
    params.authType ?? valueFromField ?? params.value
  );

  const now = new Date().toISOString();
  try {
    await ensureLayerDownloadAuthReady();
    const existing = await db
      .select()
      .from(layerDownloadAuth)
      .where(
        and(
          eq(layerDownloadAuth.tableSchema, schema),
          eq(layerDownloadAuth.tableName, tableName)
        )
      )
      .limit(1);

    let detailToStore: string[] | null = null;
    if (authType === LDA_AUTH_TEAM) {
      if (params.authDetail !== undefined) {
        // 레이어 목록에서 부서 지정 저장 시 배열 필수.
        // 빈 배열·파싱 실패만 거부. null은 레이어 설정(타입만) 허용.
        if (Array.isArray(params.authDetail) && params.authDetail.length === 0) {
          return { success: false, error: '팀장 승인 시 부서를 1개 이상 선택하세요.' };
        }
        if (params.authDetail === null) {
          detailToStore = null;
        } else {
          detailToStore = normalizeAuthDetail(params.authDetail);
          if (!detailToStore?.length) {
            return { success: false, error: '팀장 승인 시 부서를 1개 이상 선택하세요.' };
          }
        }
      } else if (existing[0]) {
        // type만 변경·유지 시 기존 detail 보존 (레거시 null 허용)
        detailToStore = normalizeAuthDetail(existing[0].authDetail);
      } else {
        // 레이어 설정에서 team 타입만 지정 — detail은 레이어 목록에서 나중에 채움
        detailToStore = null;
      }
    }

    if (existing[0]) {
      await db
        .update(layerDownloadAuth)
        .set({
          authType,
          authDetail: detailToStore,
          updatedAt: now,
        })
        .where(
          and(
            eq(layerDownloadAuth.tableSchema, schema),
            eq(layerDownloadAuth.tableName, tableName)
          )
        );
    } else {
      await db.insert(layerDownloadAuth).values({
        tableSchema: schema,
        tableName,
        authType,
        authDetail: detailToStore,
        updatedAt: now,
      });
    }
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 여러 테이블의 authType 중 가장 엄격한 값 (부모 권한 포함). 첨부도 동일. */
export async function resolveStrictestAuthForTables(params: {
  tables: { schema?: string; tableName: string }[];
  /** @deprecated 첨부·SHP 통합 후 무시됨 */
  kind?: 'shpExcel' | 'attachment' | 'authType';
}): Promise<LayerDownloadAuthValue> {
  if (!params.tables.length) return LDA_AUTH_AUTO;
  const parentMap = await loadParentLayerMap();
  const seen = new Set<string>();
  const expanded: { schema?: string; tableName: string }[] = [];
  for (const t of params.tables) {
    const name = String(t.tableName ?? '').trim();
    if (!name) continue;
    const schema = normalizeLayerSchema(t.schema);
    const selfKey = `${schema}:${name.toLowerCase()}`;
    if (!seen.has(selfKey)) {
      seen.add(selfKey);
      expanded.push({ schema, tableName: name });
    }
    const parent = parentMap.get(name.toLowerCase());
    if (parent) {
      const parentKey = `${schema}:${parent.toLowerCase()}`;
      if (!seen.has(parentKey)) {
        seen.add(parentKey);
        expanded.push({ schema, tableName: parent });
      }
    }
  }
  const values: LayerDownloadAuthValue[] = [];
  for (const t of expanded) {
    const res = await getLayerDownloadAuth({
      schema: t.schema,
      tableName: t.tableName,
      skipParent: true,
    });
    if (!res.success) {
      values.push(LDA_AUTH_AUTO);
      continue;
    }
    values.push(res.authType);
  }
  return values.length ? pickStrictestDownloadAuth(values) : LDA_AUTH_AUTO;
}

/** 테이블들의 엄격한 authType + team일 때 authDetail 합집합 */
export async function resolveStrictestAuthDetailForTables(params: {
  tables: { schema?: string; tableName: string }[];
}): Promise<{
  authType: LayerDownloadAuthValue;
  authDetail: string[] | null;
}> {
  if (!params.tables.length) {
    return { authType: LDA_AUTH_AUTO, authDetail: null };
  }
  const parentMap = await loadParentLayerMap();
  const seen = new Set<string>();
  const expanded: { schema?: string; tableName: string }[] = [];
  for (const t of params.tables) {
    const name = String(t.tableName ?? '').trim();
    if (!name) continue;
    const schema = normalizeLayerSchema(t.schema);
    const selfKey = `${schema}:${name.toLowerCase()}`;
    if (!seen.has(selfKey)) {
      seen.add(selfKey);
      expanded.push({ schema, tableName: name });
    }
    const parent = parentMap.get(name.toLowerCase());
    if (parent) {
      const parentKey = `${schema}:${parent.toLowerCase()}`;
      if (!seen.has(parentKey)) {
        seen.add(parentKey);
        expanded.push({ schema, tableName: parent });
      }
    }
  }

  let authType: LayerDownloadAuthValue = LDA_AUTH_NONE;
  let authDetail: string[] | null = null;
  for (const t of expanded) {
    const res = await getLayerDownloadAuth({
      schema: t.schema,
      tableName: t.tableName,
      skipParent: true,
    });
    if (!res.success) continue;
    const next = pickStrictestDownloadAuth([authType, res.authType]);
    if (next === LDA_AUTH_TEAM) {
      authDetail = mergeAuthDetail(
        authType === LDA_AUTH_TEAM ? authDetail : null,
        res.authType === LDA_AUTH_TEAM ? res.authDetail : null
      );
    } else {
      authDetail = null;
    }
    authType = next;
  }
  if (authType === LDA_AUTH_NONE && expanded.length) {
    authType = LDA_AUTH_AUTO;
  }
  return { authType, authDetail };
}
