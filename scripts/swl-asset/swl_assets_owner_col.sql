-- 설비·자산 29개 테이블에 '소속시설'(시설 정식 이름) 칸 추가. 설비관리 소속시설 선택·상세가 이 값을 쓴다.
-- 같은 처리장이면 dran_idn 으로도 이어지며, 이 칸은 화면 표시·거르기용.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.tables
           WHERE table_schema='layer' AND (table_name LIKE 'swl\_eqp\_%' OR table_name LIKE 'swl\_ast\_%') LOOP
    EXECUTE format('ALTER TABLE layer.%I ADD COLUMN IF NOT EXISTS "소속시설" text', t);
    EXECUTE format($f$UPDATE layer.%I SET "소속시설" = plant_nam || CASE WHEN plant_nam IN ('비안동부','옥산입암','사곡양지','춘산옥정','빙계','천동')
             THEN ' 소규모하수처리시설' ELSE ' 공공하수처리시설' END WHERE "소속시설" IS NULL$f$, t);
  END LOOP;
END $$;
