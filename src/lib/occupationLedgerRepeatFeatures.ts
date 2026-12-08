/**
 * 점용대장 변동·허가조건 자식 표 — 프로젝트 runtime.env 로 on/off.
 * OCCUPATION_REPEAT_FEATURES=change,condition
 */

export const OCCUPATION_REPEAT_FEATURE_CHANGE = 'change';
export const OCCUPATION_REPEAT_FEATURE_CONDITION = 'condition';

export const OCCUPATION_REPEAT_FEATURES_ENV_KEY = 'OCCUPATION_REPEAT_FEATURES';

export type OccupationRepeatFeatures = {
  /** 변동사항 표 */
  change: boolean;
  /** 허가조건·이행상황 표 */
  condition: boolean;
};

export function parseOccupationRepeatFeatures(
  raw: string | null | undefined
): OccupationRepeatFeatures {
  const set = new Set(
    String(raw ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return {
    change: set.has(OCCUPATION_REPEAT_FEATURE_CHANGE),
    condition: set.has(OCCUPATION_REPEAT_FEATURE_CONDITION),
  };
}

export function serializeOccupationRepeatFeatures(
  features: OccupationRepeatFeatures
): string {
  const parts: string[] = [];
  if (features.change) parts.push(OCCUPATION_REPEAT_FEATURE_CHANGE);
  if (features.condition) parts.push(OCCUPATION_REPEAT_FEATURE_CONDITION);
  return parts.join(',');
}

/** 바인딩의 자식 표 이름을 기능 플래그에 맞게 줄임 */
export function applyOccupationRepeatFeaturesToBinding<
  T extends { changeTable?: string; conditionTable?: string },
>(binding: T, features: OccupationRepeatFeatures): T {
  return {
    ...binding,
    changeTable: features.change ? binding.changeTable : undefined,
    conditionTable: features.condition ? binding.conditionTable : undefined,
  };
}
