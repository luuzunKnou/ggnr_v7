-- =====================================================================
-- 중기계획 소교량 통합행 반영 초안
-- 권장: npx tsx scripts/apply-spf-plan-bridge-group.ts --project ggnr_sy --env dev --apply
--
-- 규칙
--   - 소교량 통합 행: sisul_name NULL, sisul_fac_name=○○리_소교량_통합
--   - sisul_list: 해당 리 소교량 시설명 쉼표 구분 (spf_bridge, 시설명 앞부분=리)
--   - 격리 테이블 layer.spf_plan_fac_bridge_group_legacy 에서 복원(중복 리·구간은 1건)
-- =====================================================================

BEGIN;

ALTER TABLE layer.spf_plan_fac ADD COLUMN IF NOT EXISTS sisul_fac_name text;
ALTER TABLE layer.spf_plan_fac ADD COLUMN IF NOT EXISTS sisul_list text;
ALTER TABLE layer.spf_plan_fac ALTER COLUMN sisul_name DROP NOT NULL;
COMMENT ON COLUMN layer.spf_plan_fac.sisul_fac_name IS '통합시설물명';
COMMENT ON COLUMN layer.spf_plan_fac.sisul_list IS '통합시설물 목록(시설명 쉼표 구분)';

CREATE UNIQUE INDEX IF NOT EXISTS spf_plan_fac_fac_period_key
  ON layer.spf_plan_fac (sisul_fac_name, start_year, end_year)
  WHERE NULLIF(btrim(sisul_fac_name), '') IS NOT NULL;
CREATE INDEX IF NOT EXISTS spf_plan_fac_fac_idx ON layer.spf_plan_fac (sisul_fac_name);

-- 복원·목록 채우기는 apply-spf-plan-bridge-group.ts 사용 (리별 시설명 집계)

ROLLBACK;
-- COMMIT;
