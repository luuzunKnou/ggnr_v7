CREATE TABLE layer.swl_eqp_aid (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "size" text,
  "모델" text,
  "산기량" text,
  "산소전달율" text,
  "재질" text,
  "제조번호" text,
  "통기저항" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_aid IS '하수도 자산 등록양식 - 산기장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_aid_dran_idx ON layer.swl_eqp_aid(dran_idn);

CREATE TABLE layer.swl_eqp_aif (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "용량" text,
  "유형" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_aif IS '하수도 자산 등록양식 - 공기여과장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_aif_dran_idx ON layer.swl_eqp_aif(dran_idn);

CREATE TABLE layer.swl_eqp_ase (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_ase IS '하수도 자산 등록양식 - 소포및살수장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_ase_dran_idx ON layer.swl_eqp_ase(dran_idn);

CREATE TABLE layer.swl_eqp_blo (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "설계압력" text,
  "송풍량범위" text,
  "정격압력" text,
  "제조번호" text,
  "최대압력" text,
  "토출관경" text,
  "풍량범위" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_blo IS '하수도 자산 등록양식 - 송풍기 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_blo_dran_idx ON layer.swl_eqp_blo(dran_idn);

CREATE TABLE layer.swl_eqp_cbc (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "용량" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_cbc IS '하수도 자산 등록양식 - 적재함 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_cbc_dran_idx ON layer.swl_eqp_cbc(dran_idn);

CREATE TABLE layer.swl_eqp_def (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "air_volume" text,
  "stat_press" text,
  "모델" text,
  "제조번호" text,
  "풍량" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_def IS '하수도 자산 등록양식 - 탈취팬장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_def_dran_idx ON layer.swl_eqp_def(dran_idn);

CREATE TABLE layer.swl_eqp_deh (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "제조번호" text,
  "처리량" text,
  "케익함수율" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_deh IS '하수도 자산 등록양식 - 탈수기 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_deh_dran_idx ON layer.swl_eqp_deh(dran_idn);

CREATE TABLE layer.swl_eqp_deo (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "압력손실" text,
  "제조번호" text,
  "처리풍량" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_deo IS '하수도 자산 등록양식 - 탈취장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_deo_dran_idx ON layer.swl_eqp_deo(dran_idn);

CREATE TABLE layer.swl_eqp_dis (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "용량" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_dis IS '하수도 자산 등록양식 - 소독기 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_dis_dran_idx ON layer.swl_eqp_dis(dran_idn);

CREATE TABLE layer.swl_eqp_equ (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "소속" text
);
COMMENT ON TABLE layer.swl_eqp_equ IS '하수도 자산 등록양식 - 공기구비품 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_equ_dran_idx ON layer.swl_eqp_equ(dran_idn);

CREATE TABLE layer.swl_eqp_fae (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "길이" text,
  "높이" text,
  "모델" text,
  "용량" text,
  "재질내부" text,
  "재질외부" text,
  "제조번호" text,
  "폭" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_fae IS '하수도 자산 등록양식 - 여과흡착장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_fae_dran_idx ON layer.swl_eqp_fae(dran_idn);

CREATE TABLE layer.swl_eqp_gpf (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_gpf IS '하수도 자산 등록양식 - 발전및동력설비 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_gpf_dran_idx ON layer.swl_eqp_gpf(dran_idn);

CREATE TABLE layer.swl_eqp_inf (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text
);
COMMENT ON TABLE layer.swl_eqp_inf IS '하수도 자산 등록양식 - 계장설비 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_inf_dran_idx ON layer.swl_eqp_inf(dran_idn);

CREATE TABLE layer.swl_eqp_ins (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "line_size" text,
  "모델" text,
  "제조번호" text,
  "측정범위" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_ins IS '하수도 자산 등록양식 - 계측기 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_ins_dran_idx ON layer.swl_eqp_ins(dran_idn);

CREATE TABLE layer.swl_eqp_lif (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "격동력" text,
  "모델" text,
  "운전속도" text,
  "인양높이" text,
  "정격하중" text,
  "제조번호" text,
  "주행길이" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_lif IS '하수도 자산 등록양식 - 인양기 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_lif_dran_idx ON layer.swl_eqp_lif(dran_idn);

CREATE TABLE layer.swl_eqp_mes (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "pore_size" text,
  "막면적" text,
  "모델" text,
  "모듈막면적" text,
  "모듈수" text,
  "분리막수량" text,
  "재질" text,
  "제조번호" text,
  "플럭스" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_mes IS '하수도 자산 등록양식 - 분리막 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_mes_dran_idx ON layer.swl_eqp_mes(dran_idn);

CREATE TABLE layer.swl_eqp_mix (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "propeller_type" text,
  "rpm" text,
  "weight" text,
  "모델" text,
  "제조번호" text,
  "지규격" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_mix IS '하수도 자산 등록양식 - 교반장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_mix_dran_idx ON layer.swl_eqp_mix(dran_idn);

CREATE TABLE layer.swl_eqp_pum (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "수압" text,
  "유량" text,
  "전류" text,
  "전압" text,
  "정격양정" text,
  "제조번호" text,
  "토출구경" text,
  "형식" text,
  "회전수" text
);
COMMENT ON TABLE layer.swl_eqp_pum IS '하수도 자산 등록양식 - 펌프 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_pum_dran_idx ON layer.swl_eqp_pum(dran_idn);

CREATE TABLE layer.swl_eqp_scc (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_scc IS '하수도 자산 등록양식 - 협잡물제거장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_scc_dran_idx ON layer.swl_eqp_scc(dran_idn);

CREATE TABLE layer.swl_eqp_slc (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "제조번호" text,
  "지규격" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_slc IS '하수도 자산 등록양식 - 하수찌꺼기제거장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_slc_dran_idx ON layer.swl_eqp_slc(dran_idn);

CREATE TABLE layer.swl_eqp_slg (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "spindle_dia" text,
  "높이" text,
  "모델" text,
  "무게" text,
  "제조번호" text,
  "축재질" text,
  "폭" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_slg IS '하수도 자산 등록양식 - 수문 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_slg_dran_idx ON layer.swl_eqp_slg(dran_idn);

CREATE TABLE layer.swl_eqp_stt (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "size" text,
  "모델" text,
  "용량" text,
  "재질" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_stt IS '하수도 자산 등록양식 - 저장장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_stt_dran_idx ON layer.swl_eqp_stt(dran_idn);

CREATE TABLE layer.swl_eqp_thi (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "수속도" text,
  "용량" text,
  "제조번호" text,
  "함수율" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_thi IS '하수도 자산 등록양식 - 농축기 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_thi_dran_idx ON layer.swl_eqp_thi(dran_idn);

CREATE TABLE layer.swl_eqp_trs (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "모델" text,
  "벨트길이" text,
  "벨트폭" text,
  "수로깊이" text,
  "수로폭" text,
  "스크류직경" text,
  "전압" text,
  "정격동력" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_trs IS '하수도 자산 등록양식 - 운송장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_trs_dran_idx ON layer.swl_eqp_trs(dran_idn);

CREATE TABLE layer.swl_eqp_val (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "operation" text,
  "phase" text,
  "모델" text,
  "보호등급" text,
  "설계압력" text,
  "전류" text,
  "전압" text,
  "제조번호" text,
  "형식" text
);
COMMENT ON TABLE layer.swl_eqp_val IS '하수도 자산 등록양식 - 밸브 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_val_dran_idx ON layer.swl_eqp_val(dran_idn);

CREATE TABLE layer.swl_eqp_wsd (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text
);
COMMENT ON TABLE layer.swl_eqp_wsd IS '하수도 자산 등록양식 - 급배수장치 (2025-11-19, 의성)';
CREATE INDEX swl_eqp_wsd_dran_idx ON layer.swl_eqp_wsd(dran_idn);

CREATE TABLE layer.swl_ast_bld (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "본번" text,
  "부번" text,
  "소속" text,
  "소유권자" text,
  "소재지" text
);
COMMENT ON TABLE layer.swl_ast_bld IS '하수도 자산 등록양식 - 건물 (2025-11-19, 의성)';
CREATE INDEX swl_ast_bld_dran_idx ON layer.swl_ast_bld(dran_idn);

CREATE TABLE layer.swl_ast_lnd (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "공시지가" text,
  "본번" text,
  "부번" text,
  "소속" text,
  "소유권자" text,
  "소재지" text,
  "지목" text,
  "지적" text,
  "ATG번호" text
);
COMMENT ON TABLE layer.swl_ast_lnd IS '하수도 자산 등록양식 - 토지 (2025-11-19, 의성)';
CREATE INDEX swl_ast_lnd_dran_idx ON layer.swl_ast_lnd(dran_idn);

CREATE TABLE layer.swl_ast_str (
  ogc_fid serial PRIMARY KEY,
  dran_idn varchar(30),   -- layer.swl_dran_ps.ftr_idn (소속 처리장)
  plant_nam varchar(30),  -- 양식의 처리장 이름
  src_file text,
  src_row integer,
  "시스템" text,
  "세부시스템" text,
  "설비위치" text,
  "고유기능" text,
  "세부기능" text,
  "자산명" text,
  "자산Code" text,
  "설치일자" text,
  "내용연수" text,
  "취득원가" text,
  "공종" text,
  "규격" text,
  "납품업체명" text,
  "납품업체연락처" text,
  "설비no" text,
  "실제사용연수" text,
  "자산위치" text,
  "자산형식" text,
  "제작년월" text,
  "제작업체명" text,
  "제작업체연락처" text,
  "하자기간" text,
  "본번" text,
  "부번" text,
  "소속" text,
  "소유권자" text,
  "소재지" text
);
COMMENT ON TABLE layer.swl_ast_str IS '하수도 자산 등록양식 - 구축물 (2025-11-19, 의성)';
CREATE INDEX swl_ast_str_dran_idx ON layer.swl_ast_str(dran_idn);
