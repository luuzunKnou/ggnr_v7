-- 기능(서비스)별 사용 기록
-- 스키마: public
-- ggnr_v7: src/database/schema/feature_usage_log.ts
-- 적용: 대상 DB에서 수동 실행 (Agent는 db:push 하지 않음)

CREATE TABLE IF NOT EXISTS public.feature_usage_log (
  fu_key      serial PRIMARY KEY,
  fu_ser_eng  varchar NOT NULL,
  fu_user     varchar,
  fu_system   varchar,
  fu_date     timestamp DEFAULT now()
);

COMMENT ON TABLE public.feature_usage_log IS '기능별 사용 기록';
COMMENT ON COLUMN public.feature_usage_log.fu_key IS '기록 키';
COMMENT ON COLUMN public.feature_usage_log.fu_ser_eng IS '기능 키(ser_eng)';
COMMENT ON COLUMN public.feature_usage_log.fu_user IS '사용자 아이디';
COMMENT ON COLUMN public.feature_usage_log.fu_system IS '시스템 키';
COMMENT ON COLUMN public.feature_usage_log.fu_date IS '사용 일시';

CREATE INDEX IF NOT EXISTS feature_usage_log_date_idx ON public.feature_usage_log (fu_date);
CREATE INDEX IF NOT EXISTS feature_usage_log_ser_date_idx ON public.feature_usage_log (fu_ser_eng, fu_date);
CREATE INDEX IF NOT EXISTS feature_usage_log_user_idx ON public.feature_usage_log (fu_user);
