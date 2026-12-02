-- 소규모 공공시설: 보고서 대상(layer.spf_report_target)을 layer.spf_check 미점검 행으로 옮긴다.
-- 실행 전 개발 DB 백업을 권장한다. 자동 실행하지 않고, 확인 후 직접 실행한다.
-- 순서: 1 → 2 → 3(검증) → 4(확인 후 주석 해제)

-- 1) 컬럼 추가 (서버 ensure 와 같은 내용, 이미 있으면 건너뜀). 기존 점검 행은 status = '점검완료'
ALTER TABLE layer.spf_check ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT '점검완료';
ALTER TABLE layer.spf_check ADD COLUMN IF NOT EXISTS prev_class text;
ALTER TABLE layer.spf_check ADD COLUMN IF NOT EXISTS prev_date text;

-- 2) 대상 이전. 이미 점검한 건은 상태를 바꾸지 않고 직전 구분·점검일만 채운다.
--    아직 점검 전인 대상은 status = '대상' 으로 새로 넣는다.
INSERT INTO layer.spf_check (cons_code, report_id, status, prev_class, prev_date)
SELECT t.cons_code, t.report_id, '대상', t.prev_class, t.prev_date
FROM layer.spf_report_target t
ON CONFLICT (report_id, cons_code) DO UPDATE SET
  prev_class = COALESCE(layer.spf_check.prev_class, EXCLUDED.prev_class),
  prev_date = COALESCE(layer.spf_check.prev_date, EXCLUDED.prev_date);

-- 3) 검증: 이전 전후 건수가 맞는지 확인한다.
--    아래 두 결과의 대상 건수가 같아야 한다 (spf_check 의 대상 + 점검 완료 중 직전 구분 있는 건).
SELECT
  (SELECT count(*) FROM layer.spf_report_target) AS old_target_rows,
  (SELECT count(*) FROM layer.spf_check WHERE prev_class IS NOT NULL OR status = '대상') AS new_target_rows;

-- 4) 확인 후에만 실행: 옛 대상 테이블 제거
-- DROP TABLE layer.spf_report_target;
