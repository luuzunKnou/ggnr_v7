/**
 * GGNR_DATA_DIR 루트 폴더 상대 경로 (슬래시 구분).
 * service_data / upload_data 없이 루트에 직접 둔 구조 기준.
 */
export const GGNR_DATA_PATHS = {
  meta: '.meta',
  fileData: 'file_data',
  /** 업무자료 문서·도면 (file / cad 하위) */
  roadDoc: 'file_data/road_doc',
  excelData: 'excel_data',
  /** 레이어관리 오류수정 자동 수정 로그 */
  autofixLog: 'autofix_log',
  shpData: 'shp_data',
  /** SHP 동기화 이력별 스냅샷 (상세 지도 복원용) */
  shpHistory: 'shp_history',
  integrations: 'integrations',
  sourceUpload: 'source_upload',
  /** 정사영상 GeoTIFF 원본 (업로드·변환 입력) */
  tilesTif: 'tiles_tif',
  /** 정사영상 XYZ JPEG 타일 (변환 산출) */
  tilesJpg: 'tiles_jpg',
  /** LAS 원본 */
  dtilesLas: '3dtiles_las',
  /** 포인트클라우드 PNTS */
  dtilesPnts: '3dtiles_pnts',
  /** OBJ→B3DM 메시 타일 */
  dtilesB3dm: '3dtiles_b3dm',
  /** OBJ 원본 */
  dtilesObj: '3dtiles_obj',
  /** 드론 DEM 지형 (dem.tif → Cesium heightmap) */
  terrain: 'terrain',
  /** 3D 지도용 GeoTIFF (2D 패널 GeoTIFF 레이어) */
  dtilesTiff: '3dtiles_tiff',
  /** PDF → JPG 변환 (작업명/PDF 입력, 작업명/파일명/JPG 출력) */
  pdfToJpg: 'PDFToJPG',
  /** SHP → DXF 변환 (작업명/SHP 입력, 작업명/DXF 출력) */
  shpToDxf: 'SHPToDXF',
  /** OCR Data Migration (작업명 폴더에 이미지 입력) */
  ocr: 'OCR',
  /** 정책지도 바로가기 (zip 전개 HTML) */
  policyMap: 'policy_map',
  /** 지적 세부원도 (원도 JPG + 월드파일 좌표) */
  detailWondo: 'file_data/detail_wondo',
  /** 지적기록물 스캔 (구대장·지적도·측량결과도·이동지결의서) */
  landArchive: 'file_data/land_archive',
  /** 수치지형도 DXF 도엽 (하위 폴더 = 축척·묶음) */
  digitalMap: 'digital_map',
  /** 도면 표시 업로드 DXF */
  drawingDisplay: 'file_data/drawing_display',
  /** 소규모 공공시설 관리번호별 첨부 */
  smallPublic: 'file_data/small_public',
  /** 소규모 공공시설 dbf·shp */
  smallPublicShp: 'file_data/small_public/shp',
  /** 데이터요청(보안서약) SHP 등 저장 — V6 fileStorePath/__dataRequest 대응 */
  dataRequest: 'file_data/data_request',
} as const;

/** ensureBaseStructure 가 생성하는 루트 폴더 */
export const GGNR_BASE_STRUCTURE = [
  GGNR_DATA_PATHS.fileData,
  GGNR_DATA_PATHS.detailWondo,
  GGNR_DATA_PATHS.landArchive,
  GGNR_DATA_PATHS.shpData,
  GGNR_DATA_PATHS.shpHistory,
  GGNR_DATA_PATHS.excelData,
  GGNR_DATA_PATHS.autofixLog,
  GGNR_DATA_PATHS.tilesTif,
  GGNR_DATA_PATHS.tilesJpg,
  GGNR_DATA_PATHS.dtilesLas,
  GGNR_DATA_PATHS.dtilesPnts,
  GGNR_DATA_PATHS.dtilesB3dm,
  GGNR_DATA_PATHS.dtilesObj,
  GGNR_DATA_PATHS.terrain,
  GGNR_DATA_PATHS.dtilesTiff,
  GGNR_DATA_PATHS.pdfToJpg,
  GGNR_DATA_PATHS.shpToDxf,
  GGNR_DATA_PATHS.ocr,
  GGNR_DATA_PATHS.policyMap,
  GGNR_DATA_PATHS.digitalMap,
  GGNR_DATA_PATHS.drawingDisplay,
  GGNR_DATA_PATHS.dataRequest,
  GGNR_DATA_PATHS.meta,
] as const;
