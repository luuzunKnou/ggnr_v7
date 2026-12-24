/**
 * 주제도·소유구분: 정의(공통) + DB 부모 존재 + 분할 조건에 실제 행이 있는 자식만 노출
 */
import fs from 'node:fs';
import path from 'node:path';
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import { mergeProjectSplitIntoTables } from '@/lib/projectSplitLayers';
import { getGeoServerLayerList, getLayerTableList } from './devTestService';
import { resolveLayerPhysicalRelName, sanitizeDefineLayerRowFilter } from './standardService';
import { readGeoServerCssFillColors } from '@/lib/geoserverStyleFillColor';

type DefineTableRow = {
  define_table_name?: string;
  define_table_kor_name?: string;
  define_table_group?: string;
  define_table_schema?: string;
  define_table_parents_layer?: string;
  define_table_div_query?: string;
};

const TABLES_JSON_PATH = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'tables.json');

function loadDefineTables(): DefineTableRow[] {
  try {
    const raw = JSON.parse(fs.readFileSync(TABLES_JSON_PATH, 'utf-8')) as DefineTableRow[];
    return mergeProjectSplitIntoTables(
      (Array.isArray(raw) ? raw : []) as Record<string, unknown>[]
    ) as DefineTableRow[];
  } catch {
    return [];
  }
}

const THEMATIC_MAP_GROUP_ALLOW = new Set([
  '도시계획시설',
  '용도구역',
  '용도지구',
  '용도지역',
  '주제도(기타)',
  '지구단위계획구역',
  '행정제한/특별고시',
]);

const OWNERSHIP_GROUP_NAME = '소유자정보';

function isThematicMapGroup(group: string): boolean {
  if (!group) return false;
  if (THEMATIC_MAP_GROUP_ALLOW.has(group)) return true;
  return group.startsWith('주제도');
}

function isOwnershipGroup(group: string): boolean {
  return group === OWNERSHIP_GROUP_NAME;
}

function escIdent(name: string): string {
  return name.replace(/"/g, '""');
}

function escLit(s: string): string {
  return s.replace(/'/g, "''");
}

type Candidate = {
  tableName: string;
  sourceTable: string;
  divQuery?: string;
};

type LayerSchemaName = 'public_layer' | 'layer';

function collectCandidates(
  existingTables: Set<string>,
  isGroup: (group: string) => boolean,
  schemaName: LayerSchemaName = 'public_layer',
  keepParents: ReadonlySet<string> = new Set()
): Candidate[] {
  const rows = loadDefineTables();
  const parentNames = new Set<string>();
  for (const t of rows) {
    const parent = String(t.define_table_parents_layer ?? '').trim();
    if (parent) parentNames.add(parent.toLowerCase());
  }

  const out: Candidate[] = [];
  for (const t of rows) {
    const schema = String(t.define_table_schema ?? '').trim();
    if (schema && schema !== schemaName) continue;

    const group = String(t.define_table_group ?? '').trim();
    if (!isGroup(group)) continue;

    const tableName = String(t.define_table_name ?? '').trim();
    if (!tableName) continue;

    const layerName = String(t.define_table_kor_name ?? tableName).trim();
    const parentTableName = String(t.define_table_parents_layer ?? '').trim();
    const divQuery = String(t.define_table_div_query ?? '').trim();

    if (parentNames.has(tableName.toLowerCase()) && !keepParents.has(tableName.toLowerCase())) continue;
    if (!parentTableName && layerName.startsWith('(연속주제)')) continue;

    if (parentTableName) {
      if (!existingTables.has(parentTableName.toLowerCase())) continue;
      if (!divQuery) continue;
      out.push({ tableName, sourceTable: parentTableName, divQuery });
    } else {
      if (!existingTables.has(tableName.toLowerCase())) continue;
      out.push({ tableName, sourceTable: tableName });
    }
  }
  return out;
}

async function listAvailableLayerNames(
  isGroup: (group: string) => boolean,
  schemaName: LayerSchemaName = 'public_layer',
  keepParents: ReadonlySet<string> = new Set()
) {
  try {
    const listRes = await getLayerTableList();
    if (!listRes.success) {
      return { success: false as const, error: listRes.error ?? '테이블 목록 조회 실패', tableNames: [] as string[] };
    }

    const existingTables = new Set(
      (listRes.tables ?? [])
        .filter((t) => String(t.schema ?? '').toLowerCase() === schemaName)
        .map((t) => String(t.table ?? '').trim().toLowerCase())
        .filter(Boolean)
    );

    const candidates = collectCandidates(existingTables, isGroup, schemaName, keepParents);
    if (candidates.length === 0) {
      return { success: true as const, tableNames: [] as string[] };
    }

    const physicalCache = new Map<string, string | null>();
    const resolvePhysical = async (logical: string) => {
      const key = logical.toLowerCase();
      if (physicalCache.has(key)) return physicalCache.get(key) ?? null;
      const phys = await resolveLayerPhysicalRelName(schemaName, logical);
      physicalCache.set(key, phys);
      return phys;
    };

    for (const c of candidates) {
      await resolvePhysical(c.sourceTable);
    }

    const selectParts: string[] = [];
    for (const c of candidates) {
      const physical = physicalCache.get(c.sourceTable.toLowerCase());
      if (!physical) continue;

      const litName = escLit(c.tableName);
      const qTable = `"${escIdent(schemaName)}"."${escIdent(physical)}"`;

      if (c.divQuery) {
        const filter = sanitizeDefineLayerRowFilter(c.divQuery);
        if (!filter) continue;
        selectParts.push(
          `SELECT '${litName}' AS name WHERE EXISTS (SELECT 1 FROM ${qTable} WHERE (${filter}) LIMIT 1)`
        );
      } else {
        selectParts.push(
          `SELECT '${litName}' AS name WHERE EXISTS (SELECT 1 FROM ${qTable} LIMIT 1)`
        );
      }
    }

    if (selectParts.length === 0) {
      return { success: true as const, tableNames: [] as string[] };
    }

    const tableNames: string[] = [];
    const CHUNK = 40;
    for (let i = 0; i < selectParts.length; i += CHUNK) {
      const chunk = selectParts.slice(i, i + CHUNK);
      const res = await db.execute(sql.raw(chunk.join(' UNION ALL ')));
      for (const row of res.rows as Array<{ name?: string }>) {
        const n = String(row?.name ?? '').trim();
        if (n) tableNames.push(n);
      }
    }

    return { success: true as const, tableNames };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, tableNames: [] as string[] };
  }
}

/**
 * 주제도 UI에 올릴 define 테이블명 목록 + CSS 면 색(목록 범례).
 */
export async function listAvailableThematicMapLayerNames() {
  const res = await listAvailableLayerNames(isThematicMapGroup);
  if (!res.success) {
    return { ...res, legendColors: {} as Record<string, string> };
  }
  const legendColors = readGeoServerCssFillColors(res.tableNames);
  return { ...res, legendColors };
}

/**
 * 소유구분 UI에 올릴 define 테이블명 목록 (소유자정보 그룹).
 */
export async function listAvailableOwnershipLayerNames() {
  return listAvailableLayerNames(isOwnershipGroup);
}

/** 지하시설물 — 레이어관리 그룹명과 동일 (schema: layer) */
const UNDERGROUND_FACILITY_GROUP_ALLOW = new Set([
  '상수',
  '급수구역',
  '하수',
  '배수설비',
  '광역상수',
  '가스',
  '도시가스',
  'LPG배관',
  '전기',
  '통신',
]);

/** 그룹명 접두 일치 (LIKE '허용그룹%') */
function isUndergroundFacilityGroup(group: string): boolean {
  const g = String(group ?? '').trim();
  if (!g) return false;
  for (const allowed of UNDERGROUND_FACILITY_GROUP_ALLOW) {
    if (g === allowed || g.startsWith(allowed)) return true;
  }
  return false;
}

/**
 * 지하시설물 UI: tables.json 해당 그룹(layer) + 부모 존재 + 분할 조건에 데이터가 있는 테이블만.
 * GeoServer에 미발행인 분할명은 제외 — 묶음 GetMap에 들어가면 LayerNotDefined로 전체가 실패한다.
 */
export async function listAvailableUndergroundFacilityLayerNames() {
  // 분할 자식(우수관·오수관 등)의 부모여도 하수도과 «하수관로»(swl_pipe_lm)는 남긴다
  const res = await listAvailableLayerNames(isUndergroundFacilityGroup, 'layer', new Set(['swl_pipe_lm']));
  if (!res.success || res.tableNames.length === 0) return res;

  const gs = await getGeoServerLayerList();
  if (!gs.success || !Array.isArray(gs.layers) || gs.layers.length === 0) {
    // GeoServer 조회 실패 시 기존 DB 목록 유지(표시 가능 범위 축소보다 전체 공백이 더 위험)
    return res;
  }
  const published = new Set(
    gs.layers
      .map((n) => String(n ?? '').trim().toLowerCase())
      .filter(Boolean)
  );
  const tableNames = res.tableNames.filter((n) =>
    published.has(String(n ?? '').trim().toLowerCase())
  );
  return { ...res, tableNames };
}

const JIMOK_GROUP_NAME = '지목';

function isJimokGroup(group: string): boolean {
  return group === JIMOK_GROUP_NAME;
}

/**
 * 지목 UI: tables.json «지목» 그룹 + 부모 존재 + 분할 조건에 데이터가 있는 테이블만.
 */
export async function listAvailableJimokLayerNames() {
  return listAvailableLayerNames(isJimokGroup);
}

/** 건물·도로 패널 후보 (tables.json·DB 교집합 대상) */
const BUILDING_ROAD_TABLE_CANDIDATES = [
  'tl_sgco_rnadr_mst',
  'tl_spbd_entrc',
  'tl_sgco_rnadr_dong',
  'tl_spbd_entrc_dong',
  'tl_sprd_rw',
  'tl_sprd_manage',
] as const;

/**
 * 건물·도로 UI: tables.json 등록 + public_layer 존재 + 행 1건 이상인 테이블만.
 */
export async function listAvailableBuildingRoadLayerNames() {
  try {
    const defineNames = new Set(
      loadDefineTables()
        .map((t) => String(t.define_table_name ?? '').trim().toLowerCase())
        .filter(Boolean)
    );

    const listRes = await getLayerTableList();
    if (!listRes.success) {
      return {
        success: false as const,
        error: listRes.error ?? '테이블 목록 조회 실패',
        tableNames: [] as string[],
      };
    }

    const publicTables = new Set(
      (listRes.tables ?? [])
        .filter((t) => String(t.schema ?? '').toLowerCase() === 'public_layer')
        .map((t) => String(t.table ?? '').trim().toLowerCase())
        .filter(Boolean)
    );

    const candidates = BUILDING_ROAD_TABLE_CANDIDATES.filter(
      (name) => defineNames.has(name.toLowerCase()) && publicTables.has(name.toLowerCase())
    );
    if (candidates.length === 0) {
      return { success: true as const, tableNames: [] as string[] };
    }

    const selectParts: string[] = [];
    for (const name of candidates) {
      const physical = await resolveLayerPhysicalRelName('public_layer', name);
      if (!physical) continue;
      const litName = escLit(name);
      const qTable = `"public_layer"."${escIdent(physical)}"`;
      selectParts.push(
        `SELECT '${litName}' AS name WHERE EXISTS (SELECT 1 FROM ${qTable} LIMIT 1)`
      );
    }

    if (selectParts.length === 0) {
      return { success: true as const, tableNames: [] as string[] };
    }

    const res = await db.execute(sql.raw(selectParts.join(' UNION ALL ')));
    const tableNames: string[] = [];
    for (const row of res.rows as Array<{ name?: string }>) {
      const n = String(row?.name ?? '').trim();
      if (n) tableNames.push(n);
    }
    return { success: true as const, tableNames };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, tableNames: [] as string[] };
  }
}

/** 지적도 패널 후보 (jijuk·sgg·emd·ri) — 목록 표시 순서 */
const CADASTRAL_TABLE_CANDIDATES = ['jijuk', 'sgg', 'emd', 'ri'] as const;
const CADASTRAL_SCHEMA_CANDIDATES = ['public_layer', 'layer'] as const;

/**
 * 지적도 UI: 스키마에 테이블이 있고 행 1건 이상인 항목만.
 * jijuk은 public_layer 우선, 없으면 layer.
 */
export async function listAvailableCadastralLayerNames() {
  try {
    const tableNames: string[] = [];
    for (const name of CADASTRAL_TABLE_CANDIDATES) {
      for (const schema of CADASTRAL_SCHEMA_CANDIDATES) {
        const physical = await resolveLayerPhysicalRelName(schema, name);
        if (!physical) continue;
        const litName = escLit(name);
        const qTable = `"${escIdent(schema)}"."${escIdent(physical)}"`;
        const res = await db.execute(
          sql.raw(
            `SELECT '${litName}' AS name WHERE EXISTS (SELECT 1 FROM ${qTable} LIMIT 1)`
          )
        );
        const hit = (res.rows as Array<{ name?: string }>).some(
          (row) => String(row?.name ?? '').trim() === name
        );
        if (hit) {
          tableNames.push(name);
          break;
        }
      }
    }
    return { success: true as const, tableNames };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, tableNames: [] as string[] };
  }
}
