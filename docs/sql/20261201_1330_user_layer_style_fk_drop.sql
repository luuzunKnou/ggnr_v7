-- 사용자별 레이어 스타일: 슈퍼계정(su)은 public.usr 에 행이 없어 FK 위반 → FK 제거
-- 추가 스키마 동기화는 ALTER/DROP 을 실행하지 않으므로 수동 1회 실행 필요 (테이블은 비어 있음)
ALTER TABLE layer.user_layer_style
  DROP CONSTRAINT IF EXISTS user_layer_style_usr_id_usr_usr_id_fk;
