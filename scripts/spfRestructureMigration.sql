-- =====================================================================
-- 소규모 공공시설 구조 개편 — 데이터베이스 이관 초안 (자동 실행 금지)
--
-- 대상
--   1) layer.spf_creek / spf_bridge / spf_intake / spf_village / spf_farm / spf_drop
--      : 시설명(sisul_name) 기본키 · 시설당 현재 1건 (점검일이 가장 최신인 행만 남김)
--   2) layer.spf_plan_fac
--      : 시설명 매핑 · 시작연도+종료연도 구간별 1건 · effect_people → effect_pp
--
-- 안전장치
--   - 변경 전 테이블을 <테이블>_bak_20261207 로 복사한다 (이미 있으면 건너뜀).
--   - 시설명이 비었거나 6개 테이블 간 시설명이 겹치면 예외로 중단한다.
--   - 소교량 통합 행은 삭제하지 않고 spf_plan_fac_bridge_group_legacy 로 격리한다.
--     (통합 사업비를 하위 소교량에 나누는 기준이 정해진 뒤 별도 이관)
--   - 마지막 줄은 기본 ROLLBACK — 리허설로 오류만 확인하고, 실제 반영은 COMMIT 으로 바꾼다.
--
-- 실행 순서 주의
--   서비스·화면 코드(smallPublicService, smallPublicPlanService, shpUploadService 등)가
--   새 구조(시설명 기준 · 정비계획 컬럼)를 따르도록 수정된 뒤에 COMMIT 한다.
--   그 전에 반영하면 정비계획 조회·저장이 오류가 난다.
--
-- 실행:  psql -v ON_ERROR_STOP=1 -f scripts/spfRestructureMigration.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 사전 점검 (읽기 전용) — 결과를 확인한 뒤 진행한다
-- ---------------------------------------------------------------------

-- 0-1. 시설명이 비어 있는 행 (있으면 1단계에서 중단됨)
SELECT 'spf_creek' AS tbl, count(*) AS empty_name FROM layer.spf_creek WHERE NULLIF(btrim(sisul_name), '') IS NULL
UNION ALL SELECT 'spf_bridge',  count(*) FROM layer.spf_bridge  WHERE NULLIF(btrim(sisul_name), '') IS NULL
UNION ALL SELECT 'spf_intake',  count(*) FROM layer.spf_intake  WHERE NULLIF(btrim(sisul_name), '') IS NULL
UNION ALL SELECT 'spf_village', count(*) FROM layer.spf_village WHERE NULLIF(btrim(sisul_name), '') IS NULL
UNION ALL SELECT 'spf_farm',    count(*) FROM layer.spf_farm    WHERE NULLIF(btrim(sisul_name), '') IS NULL
UNION ALL SELECT 'spf_drop',    count(*) FROM layer.spf_drop    WHERE NULLIF(btrim(sisul_name), '') IS NULL;

-- 0-2. 같은 시설명이 여러 행인 시설 수 (연도별 누적 행 — 최신 1건만 남기고 나머지는 백업에만 남음)
SELECT 'spf_creek' AS tbl, count(*) AS dup_names FROM (SELECT btrim(sisul_name) FROM layer.spf_creek WHERE sisul_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x
UNION ALL SELECT 'spf_bridge',  count(*) FROM (SELECT btrim(sisul_name) FROM layer.spf_bridge  WHERE sisul_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x
UNION ALL SELECT 'spf_intake',  count(*) FROM (SELECT btrim(sisul_name) FROM layer.spf_intake  WHERE sisul_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x
UNION ALL SELECT 'spf_village', count(*) FROM (SELECT btrim(sisul_name) FROM layer.spf_village WHERE sisul_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x
UNION ALL SELECT 'spf_farm',    count(*) FROM (SELECT btrim(sisul_name) FROM layer.spf_farm    WHERE sisul_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x
UNION ALL SELECT 'spf_drop',    count(*) FROM (SELECT btrim(sisul_name) FROM layer.spf_drop    WHERE sisul_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x;

-- 0-3. 6개 테이블 사이에서 시설명이 겹치는 경우 (있으면 3단계에서 중단됨)
SELECT sisul, count(DISTINCT tbl) AS tables_cnt, string_agg(DISTINCT tbl, ', ') AS tables
FROM (
  SELECT btrim(sisul_name) AS sisul, 'spf_creek' AS tbl FROM layer.spf_creek
  UNION ALL SELECT btrim(sisul_name), 'spf_bridge'  FROM layer.spf_bridge
  UNION ALL SELECT btrim(sisul_name), 'spf_intake'  FROM layer.spf_intake
  UNION ALL SELECT btrim(sisul_name), 'spf_village' FROM layer.spf_village
  UNION ALL SELECT btrim(sisul_name), 'spf_farm'    FROM layer.spf_farm
  UNION ALL SELECT btrim(sisul_name), 'spf_drop'    FROM layer.spf_drop
) u
WHERE sisul IS NOT NULL AND sisul <> ''
GROUP BY sisul HAVING count(DISTINCT tbl) > 1;

-- 0-4. 정비계획 현황 — 통합 행 / 시설명 비어 있는 행 / 시작·종료연도 비어 있는 행
SELECT
  count(*)                                                        AS total_rows,
  count(*) FILTER (WHERE NULLIF(btrim(group_name), '') IS NOT NULL) AS bridge_group_rows,
  count(*) FILTER (WHERE NULLIF(btrim(sisul_name), '') IS NULL
                     AND NULLIF(btrim(group_name), '') IS NULL)     AS no_sisul_name_rows,
  count(*) FILTER (WHERE start_year IS NULL OR end_year IS NULL)    AS no_period_rows
FROM layer.spf_plan_fac;

-- 0-5. 연장·폭·높이 컬럼 타입 (text 이면 숫자 변환 대상)
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'layer'
  AND table_name IN ('spf_creek','spf_bridge','spf_intake','spf_village','spf_farm','spf_drop')
  AND column_name IN ('len','lne','width','hight')
ORDER BY table_name, column_name;

-- ---------------------------------------------------------------------
BEGIN;

-- ---------------------------------------------------------------------
-- 1. 시설 6개 테이블 — 백업 · 컬럼 보강 · 타입 정리 · 최신 1건만 남기기
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t       text;
  c       text;
  dtype   text;
  empties bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['spf_creek','spf_bridge','spf_intake','spf_village','spf_farm','spf_drop'] LOOP

    -- 1-1. 백업 (이미 있으면 건너뜀)
    EXECUTE format('CREATE TABLE IF NOT EXISTS layer.%I AS TABLE layer.%I', t || '_bak_20261207', t);

    -- 1-1b. 시설명별 최신 뷰(<테이블>_latest)는 컬럼·타입 변경을 막으므로 먼저 지운다.
    --       앱 기동 시(ensureSpfTables) 새 컬럼 기준으로 다시 만들어진다.
    EXECUTE format('DROP VIEW IF EXISTS layer.%I', t || '_latest');

    -- 1-2. 연장 컬럼 이름: lne → len
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='layer' AND table_name=t AND column_name='lne')
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='layer' AND table_name=t AND column_name='len') THEN
      EXECUTE format('ALTER TABLE layer.%I RENAME COLUMN lne TO len', t);
    END IF;

    -- 1-3. 없는 컬럼 보강 (문자열)
    FOREACH c IN ARRAY ARRAY['cons_code','shp_code','type','emd','ri','address','start_xy','end_xy',
                             'risk_rank','risk_score','ben_area','risk_date',
                             'surv_date','surv_name','candidate','surv_note',
                             'eval_date','eval_name','eval_rslt','eval_note'] LOOP
      EXECUTE format('ALTER TABLE layer.%I ADD COLUMN IF NOT EXISTS %I text', t, c);
    END LOOP;

    -- 1-4. 연장·폭·높이 숫자 컬럼 (문자열이면 숫자만 변환, 숫자가 아닌 값은 NULL — 백업에 원본 있음)
    FOREACH c IN ARRAY ARRAY['len','width','hight'] LOOP
      SELECT data_type INTO dtype FROM information_schema.columns
       WHERE table_schema='layer' AND table_name=t AND column_name=c;
      IF dtype IS NULL THEN
        EXECUTE format('ALTER TABLE layer.%I ADD COLUMN %I double precision', t, c);
      ELSIF dtype IN ('text','character varying') THEN
        EXECUTE format(
          'ALTER TABLE layer.%1$I ALTER COLUMN %2$I TYPE double precision USING (CASE WHEN btrim(%2$I) ~ ''^-?[0-9]+(\.[0-9]+)?$'' THEN btrim(%2$I)::double precision END)',
          t, c);
      END IF;
    END LOOP;

    -- 1-5. 시설유형 값이 비어 있으면 테이블 유형으로 채움
    EXECUTE format('UPDATE layer.%I SET type = %L WHERE NULLIF(btrim(type), '''') IS NULL',
      t,
      CASE t WHEN 'spf_creek' THEN '세천' WHEN 'spf_bridge' THEN '소교량' WHEN 'spf_intake' THEN '취입보'
             WHEN 'spf_village' THEN '마을진입로' WHEN 'spf_farm' THEN '농로' ELSE '낙차공' END);

    -- 1-6. 시설명 앞뒤 공백 제거
    EXECUTE format('UPDATE layer.%I SET sisul_name = btrim(sisul_name) WHERE sisul_name <> btrim(sisul_name)', t);

    -- 1-7. 시설명이 빈 행이 있으면 중단 (기본키로 쓸 수 없음)
    EXECUTE format('SELECT count(*) FROM layer.%I WHERE NULLIF(btrim(sisul_name), '''') IS NULL', t) INTO empties;
    IF empties > 0 THEN
      RAISE EXCEPTION '% 에 시설명이 비어 있는 행이 % 건 있습니다. 먼저 정리하세요.', t, empties;
    END IF;

    -- 1-8. 같은 시설명은 안전점검일이 가장 최신인 1건만 남김 (나머지는 백업 테이블에 보존)
    EXECUTE format($f$
      DELETE FROM layer.%1$I a
      USING (
        SELECT ogc_fid,
               row_number() OVER (
                 PARTITION BY sisul_name
                 ORDER BY NULLIF(btrim(surv_date::text), '') DESC NULLS LAST, ogc_fid DESC
               ) AS rn
        FROM layer.%1$I
      ) r
      WHERE a.ogc_fid = r.ogc_fid AND r.rn > 1
    $f$, t);

  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 2. 6개 테이블 사이 시설명 중복 확인 (겹치면 중단)
-- ---------------------------------------------------------------------
DO $$
DECLARE dup text;
BEGIN
  SELECT string_agg(sisul, ', ') INTO dup FROM (
    SELECT sisul FROM (
      SELECT sisul_name AS sisul, 'spf_creek' AS tbl FROM layer.spf_creek
      UNION ALL SELECT sisul_name, 'spf_bridge'  FROM layer.spf_bridge
      UNION ALL SELECT sisul_name, 'spf_intake'  FROM layer.spf_intake
      UNION ALL SELECT sisul_name, 'spf_village' FROM layer.spf_village
      UNION ALL SELECT sisul_name, 'spf_farm'    FROM layer.spf_farm
      UNION ALL SELECT sisul_name, 'spf_drop'    FROM layer.spf_drop
    ) u GROUP BY sisul HAVING count(DISTINCT tbl) > 1 LIMIT 20
  ) d;
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION '6개 시설 테이블 사이에 시설명이 겹칩니다(최대 20건): %', dup;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3. 시설 6개 테이블 — 기본키를 시설명으로 교체 (ogc_fid 는 유일 인덱스로 유지)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t    text;
  pkey text;
BEGIN
  FOREACH t IN ARRAY ARRAY['spf_creek','spf_bridge','spf_intake','spf_village','spf_farm','spf_drop'] LOOP
    SELECT conname INTO pkey FROM pg_constraint
     WHERE conrelid = format('layer.%I', t)::regclass AND contype = 'p';
    IF pkey IS NOT NULL THEN
      EXECUTE format('ALTER TABLE layer.%I DROP CONSTRAINT %I', t, pkey);
    END IF;
    EXECUTE format('ALTER TABLE layer.%I ALTER COLUMN sisul_name SET NOT NULL', t);
    EXECUTE format('ALTER TABLE layer.%I ADD CONSTRAINT %I PRIMARY KEY (sisul_name)', t, t || '_pkey');
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON layer.%I (ogc_fid)', t || '_ogc_fid_key', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON layer.%I (cons_code)', t || '_cons_idx', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 4. 정비계획 — 백업 · 소교량 통합 행 격리 · 시설명 채우기 · 구간 정리
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS layer.spf_plan_fac_bak_20261207 AS TABLE layer.spf_plan_fac;

-- 4-1. 소교량 통합 행은 하위 소교량으로 나누는 기준이 정해질 때까지 격리 보관
CREATE TABLE IF NOT EXISTS layer.spf_plan_fac_bridge_group_legacy AS
  SELECT * FROM layer.spf_plan_fac WHERE NULLIF(btrim(group_name), '') IS NOT NULL;

DELETE FROM layer.spf_plan_fac WHERE NULLIF(btrim(group_name), '') IS NOT NULL;

-- 4-2. 시설명이 비어 있는 행은 관리번호로 시설명을 찾아 채움
UPDATE layer.spf_plan_fac p
SET sisul_name = f.sisul_name
FROM (
  SELECT cons_code, sisul_name FROM layer.spf_creek   WHERE NULLIF(btrim(cons_code), '') IS NOT NULL
  UNION ALL SELECT cons_code, sisul_name FROM layer.spf_bridge  WHERE NULLIF(btrim(cons_code), '') IS NOT NULL
  UNION ALL SELECT cons_code, sisul_name FROM layer.spf_intake  WHERE NULLIF(btrim(cons_code), '') IS NOT NULL
  UNION ALL SELECT cons_code, sisul_name FROM layer.spf_village WHERE NULLIF(btrim(cons_code), '') IS NOT NULL
  UNION ALL SELECT cons_code, sisul_name FROM layer.spf_farm    WHERE NULLIF(btrim(cons_code), '') IS NOT NULL
  UNION ALL SELECT cons_code, sisul_name FROM layer.spf_drop    WHERE NULLIF(btrim(cons_code), '') IS NOT NULL
) f
WHERE p.cons_code = f.cons_code
  AND NULLIF(btrim(p.sisul_name), '') IS NULL;

UPDATE layer.spf_plan_fac SET sisul_name = btrim(sisul_name) WHERE sisul_name <> btrim(sisul_name);

DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM layer.spf_plan_fac WHERE NULLIF(btrim(sisul_name), '') IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'spf_plan_fac 에 시설명을 찾지 못한 행이 % 건 있습니다. 먼저 정리하세요.', n;
  END IF;
END $$;

-- 4-3. 시작·종료연도 비어 있으면 가장 최근 입력된 구간으로 채움 (없으면 2026~2030)
UPDATE layer.spf_plan_fac
SET start_year = COALESCE(start_year, (SELECT start_year FROM layer.spf_plan_fac WHERE start_year IS NOT NULL ORDER BY id DESC LIMIT 1), 2026),
    end_year   = COALESCE(end_year,   (SELECT end_year   FROM layer.spf_plan_fac WHERE end_year   IS NOT NULL ORDER BY id DESC LIMIT 1), 2030)
WHERE start_year IS NULL OR end_year IS NULL;

-- 4-4. 같은 시설·같은 구간은 점검년도가 가장 최근인 1건만 남김 (나머지는 백업에 보존)
DELETE FROM layer.spf_plan_fac a
USING (
  SELECT id,
         row_number() OVER (
           PARTITION BY sisul_name, start_year, end_year
           ORDER BY check_year DESC NULLS LAST, id DESC
         ) AS rn
  FROM layer.spf_plan_fac
) r
WHERE a.id = r.id AND r.rn > 1;

-- 4-5. 컬럼 정리: effect_people → effect_pp, 옛 컬럼 제거
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='layer' AND table_name='spf_plan_fac' AND column_name='effect_people')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='layer' AND table_name='spf_plan_fac' AND column_name='effect_pp') THEN
    ALTER TABLE layer.spf_plan_fac RENAME COLUMN effect_people TO effect_pp;
  END IF;
END $$;

ALTER TABLE layer.spf_plan_fac DROP COLUMN IF EXISTS cons_code;
ALTER TABLE layer.spf_plan_fac DROP COLUMN IF EXISTS fac_type;
ALTER TABLE layer.spf_plan_fac DROP COLUMN IF EXISTS check_year;
ALTER TABLE layer.spf_plan_fac DROP COLUMN IF EXISTS group_name;
ALTER TABLE layer.spf_plan_fac DROP COLUMN IF EXISTS plan_id;
ALTER TABLE layer.spf_plan_fac DROP COLUMN IF EXISTS status;

-- 4-6. 필수 값 · 구간별 1건 · 시설명 조회 인덱스
ALTER TABLE layer.spf_plan_fac ALTER COLUMN sisul_name SET NOT NULL;
ALTER TABLE layer.spf_plan_fac ALTER COLUMN start_year SET NOT NULL;
ALTER TABLE layer.spf_plan_fac ALTER COLUMN end_year   SET NOT NULL;
ALTER TABLE layer.spf_plan_fac
  ADD CONSTRAINT spf_plan_fac_sisul_period_key UNIQUE (sisul_name, start_year, end_year);
CREATE INDEX IF NOT EXISTS spf_plan_fac_sisul_idx ON layer.spf_plan_fac (sisul_name);

-- ---------------------------------------------------------------------
-- 5. 확인 (읽기 전용)
-- ---------------------------------------------------------------------
SELECT 'spf_creek' AS tbl, count(*) AS rows, count(DISTINCT sisul_name) AS names FROM layer.spf_creek
UNION ALL SELECT 'spf_bridge',  count(*), count(DISTINCT sisul_name) FROM layer.spf_bridge
UNION ALL SELECT 'spf_intake',  count(*), count(DISTINCT sisul_name) FROM layer.spf_intake
UNION ALL SELECT 'spf_village', count(*), count(DISTINCT sisul_name) FROM layer.spf_village
UNION ALL SELECT 'spf_farm',    count(*), count(DISTINCT sisul_name) FROM layer.spf_farm
UNION ALL SELECT 'spf_drop',    count(*), count(DISTINCT sisul_name) FROM layer.spf_drop
UNION ALL SELECT 'spf_plan_fac', count(*), count(DISTINCT (sisul_name, start_year, end_year)) FROM layer.spf_plan_fac
UNION ALL SELECT 'spf_plan_fac_bridge_group_legacy(격리)', count(*), NULL FROM layer.spf_plan_fac_bridge_group_legacy;

-- ---------------------------------------------------------------------
-- (참고) 서비스 전환이 끝난 뒤 별도로 정리할 레거시 — 지금은 실행하지 않는다
--   spf_plan, spf_bridge_group : 코드에서 사용하지 않음 → 백업 후 삭제 가능
--   spf_eval                   : 후보지 평가 저장을 시설 행(eval_*) 기준으로 바꾼 뒤 폐기
--   spf_check, spf_report      : 보고서 대상 연결 방식 확정 후 정리
--   *_latest 뷰                : 시설당 1건 구조가 되면 불필요 (GeoServer 발행 변경 후 제거)
-- ---------------------------------------------------------------------

-- 리허설: 위 단계의 오류만 확인하고 되돌린다. 실제 반영은 아래를 COMMIT; 으로 바꾼다.
ROLLBACK;
-- COMMIT;
