'use client';

import { useEffect, useState } from 'react';
import {
  isDefineFieldCodeType,
  type DefineCodeRow,
} from '@/lib/defineLayerCodeDisplay';
import { loadDefineFieldDisplayCodes } from '@/lib/defineLayerCodeLoad';
import { appFetch } from '@/lib/basePath';

type FieldLike = {
  define_field_name?: string;
  define_field_type?: unknown;
};

export type UseDefineLayerCodesOptions = {
  /** 분할 레이어 등: tableName에 코드가 없을 때 부모·물리 테이블명으로 재조회 */
  fallbackTableName?: string | null;
};

function codeFieldNamesKey(fields: FieldLike[]): string {
  const names: string[] = [];
  for (const f of fields) {
    if (!isDefineFieldCodeType(f.define_field_type)) continue;
    const name = String(f.define_field_name ?? '').trim();
    if (!name) continue;
    const type = String(f.define_field_type ?? '').trim().toUpperCase();
    names.push(`${name}\t${type}`);
  }
  return names.join('\0');
}

function tablesToTry(
  tableName: string,
  fallbackTableName?: string | null
): string[] {
  const primary = String(tableName ?? '').trim();
  const fallback = String(fallbackTableName ?? '').trim();
  const out: string[] = [];
  if (primary) out.push(primary);
  if (fallback && fallback !== primary) out.push(fallback);
  return out;
}

async function fetchCodes(tableFieldKey: string): Promise<DefineCodeRow[]> {
  try {
    const res = await appFetch(
      `/api/config/defineLayer/codes/${encodeURIComponent(tableFieldKey)}`
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: DefineCodeRow[] };
    return Array.isArray(body?.data) ? body.data : [];
  } catch {
    return [];
  }
}

async function loadCodesForField(
  tables: string[],
  fieldToken: string
): Promise<DefineCodeRow[]> {
  const [fieldName, fieldType] = String(fieldToken ?? '').split('\t');
  return loadDefineFieldDisplayCodes(tables, fieldName ?? '', fieldType);
}

/** 필드명 목록으로 `{테이블}__{필드}` CODE만 각각 조회 (select 옵션용) */
export function useDefineLayerCodesByFieldNames(
  tableName: string | null | undefined,
  fieldNames: readonly string[]
): Record<string, DefineCodeRow[]> {
  const [codesByField, setCodesByField] = useState<Record<string, DefineCodeRow[]>>({});
  const table = String(tableName ?? '').trim();
  const namesKey = fieldNames
    .map((n) => String(n ?? '').trim())
    .filter(Boolean)
    .join('\0');

  useEffect(() => {
    if (!table || !namesKey) {
      setCodesByField((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    const names = namesKey.split('\0');
    let cancelled = false;
    void Promise.all(
      names.map(async (name) => {
        const codes = await fetchCodes(`${table}__${name}`);
        return [name.toLowerCase(), codes] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, DefineCodeRow[]> = {};
      for (const [k, codes] of entries) next[k] = codes;
      setCodesByField(next);
    });
    return () => {
      cancelled = true;
    };
  }, [table, namesKey]);

  return codesByField;
}

/** 레이어 설정(Code) JSON — 필드명 소문자 키 */
export function useDefineLayerCodes(
  tableName: string | null | undefined,
  fields: FieldLike[],
  options?: UseDefineLayerCodesOptions
): Record<string, DefineCodeRow[]> {
  const [codesByField, setCodesByField] = useState<Record<string, DefineCodeRow[]>>({});
  const table = String(tableName ?? '').trim();
  const fallback = String(options?.fallbackTableName ?? '').trim();
  const namesKey = codeFieldNamesKey(fields);
  const tablesKey = tablesToTry(table, fallback).join('\0');

  useEffect(() => {
    if (!table || !namesKey) {
      setCodesByField((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    const codeFieldNames = namesKey.split('\0');
    const tables = tablesKey.split('\0').filter(Boolean);
    let cancelled = false;
    void Promise.all(
      codeFieldNames.map(async (token) => {
        const fieldName = token.split('\t')[0] ?? '';
        const codes = await loadCodesForField(tables, token);
        return [fieldName.toLowerCase(), codes] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, DefineCodeRow[]> = {};
      for (const [k, codes] of entries) next[k] = codes;
      setCodesByField(next);
    });
    return () => {
      cancelled = true;
    };
  }, [table, tablesKey, namesKey]);

  return codesByField;
}
