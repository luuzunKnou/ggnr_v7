'use client';

import React, { createContext, useContext, useRef, useState, useCallback, type RefObject, type MutableRefObject, type Dispatch, type SetStateAction } from 'react';
import type Map from 'ol/Map';
import { MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX, type MapSplitSecondaryKind } from './mapSplit/mapSplitTypes';
import type { IdentifyPopupState } from './hooks/useFeatureIdentify';
import type { MapDrawInteractionKind } from './mapDrawInteraction';
import type { ItsCctvItem } from '../_mapContents/road/roadCCTV/itsCctvTypes';
import type { RoadNetworkRow } from '../_mapContents/road/roadNetwork/roadNetworkMock';
import type { RiverConstructionLedgerRow } from '../_mapContents/river/riverConstructionLedger/riverConstructionLedgerMock';
import type { FmsLinkageOverlayRow } from '../_mapContents/fmsLinkage/useFmsFacilityOverlayLayer';
import type { MapHitOverlapOption } from './MapHitOverlapSelect';

export type RoadCctvOverlayState = {
  items: ItsCctvItem[];
  selectedKey: string | null;
};

/** CCTV·통행 타일 등 ITS 요청에 쓰는 emd 기준 WGS84 bbox (화상자료와 동일) */
export type RoadCctvExtentWgs84 = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

/** CCTV 패널 지도 부가 표시 — 통행 타일과 도로대장 총괄(a0020000) 배타 */
export type RoadCctvUnderlayMode = 'traffic' | 'roadLedgerSummary';

export type ActiveDataLayer = {
  tableName: string;
  name: string;
  schema: string;
} | null;

export type SelectedDetail = {
  layerName: string;
  tableName: string;
  row: Record<string, unknown>;
  fields: {
    define_field_name?: string;
    define_field_kor_name?: string;
    define_field_is_key?: string;
    define_field_type?: string;
    define_field_show_detail?: string | boolean;
  }[];
} | null;

/** 우클릭 주소정보 패널 상태 */
export type AddressInfoDetailState = {
  coordinate: [number, number];
  viewProjection: string;
  loading: boolean;
  pnu?: string | null;
  /** 지적 조회 직후 도형 시드 — 하이라이트 재그리기 트리거 */
  geomSeedAt?: number;
  jibun: string | null;
  road: string | null;
  buildingName?: string | null;
} | null;

/** 지도 우클릭 플로팅 메뉴 상태 */
export type MapRightClickMenuState = {
  coordinate: [number, number];
  viewProjection: string;
  screenX: number;
  screenY: number;
  /** 주소 API 조회 실패(네트워크·키 만료 등). 지번/도로명 없을 때 실패 안내 */
  addressError?: boolean;
  pnu?: string | null;
  geomSeedAt?: number;
  jibun: string | null;
  road: string | null;
  buildingName?: string | null;
} | null;

/** 민원 상세 (comp + compd 목록) */
export type ComplaintDetail = {
  compKey: number;
  compDate: string | null;
  compCu: string | null;
  compCt: string | null;
  compCg: string | null;
  compAdr: string | null;
  compName: string | null;
  compTel: string | null;
  compContent: string | null;
  compExtra: Record<string, unknown> | null;
  compdList: {
    compdKey: number;
    compKey: number;
    compdDate: string | null;
    compdCu: string | null;
    compdCt: string | null;
    compdCg: string | null;
    compdState: string | null;
    compdContents: string | null;
    compdExtra: Record<string, unknown> | null;
  }[];
  /** 지도 이동용 (EPSG:3857) */
  extent3857?: [number, number, number, number] | null;
  /** 선택 하이라이트용 (EPSG:4326 GeoJSON) */
  geomGeoJson4326?: Record<string, unknown> | null;
} | null;

export type MapContextValue = {
  mapInstanceRef: RefObject<Map | null>;
  showDebugUi: boolean;
  setShowDebugUi: Dispatch<SetStateAction<boolean>>;
  /** 꺼짐(기본)은 축척 따라 변경. 켜면 점·심볼 크기를 18로 고정 */
  iconScaleSizeOn: boolean;
  setIconScaleSizeOn: Dispatch<SetStateAction<boolean>>;
  visibleLayerNames: Set<string>;
  setVisibleLayerNames: Dispatch<SetStateAction<Set<string>>>;
  /**
   * 공간분석 탭이 켠 레이어 — 지하시설물 범례와 무관하게 속성조회(identify) tables에 합침.
   * 셸이 탭 전환 시 갱신, 닫으면 비움.
   */
  spatialIdentifyTableNames: Set<string>;
  setSpatialIdentifyTableNames: Dispatch<SetStateAction<Set<string>>>;
  /**
   * true면 지도 클릭 속성조회(identify) 비활성.
   * 예: 누수분석에서 누수지점·분석결과 나오기 전.
   */
  mapFeatureIdentifyDisabled: boolean;
  setMapFeatureIdentifyDisabled: Dispatch<SetStateAction<boolean>>;
  /**
   * 지적·공시지가 상단 확대 안내가 보이는지.
   * 공간분석 안내가 겹치지 않게 아래로 내릴 때 사용.
   */
  cadastralZoomHintVisible: boolean;
  setCadastralZoomHintVisible: Dispatch<SetStateAction<boolean>>;
  selectedDetail: SelectedDetail;
  setSelectedDetail: Dispatch<SetStateAction<SelectedDetail>>;
  identifyResultList: IdentifyPopupState | null;
  setIdentifyResultList: Dispatch<SetStateAction<IdentifyPopupState | null>>;
  /** 팝업에서 항목 클릭 시 상세로 열기 위해 전달하는 행 데이터. LayerDataPanel에서 소비 후 null로 초기화 */
  identifySelectedRow: Record<string, unknown> | null;
  setIdentifySelectedRow: Dispatch<SetStateAction<Record<string, unknown> | null>>;
  complaintDetail: ComplaintDetail;
  setComplaintDetail: Dispatch<SetStateAction<ComplaintDetail>>;
  addressInfoDetail: AddressInfoDetailState;
  setAddressInfoDetail: Dispatch<SetStateAction<AddressInfoDetailState>>;
  /** 지도 우클릭 플로팅 메뉴 */
  mapRightClickMenu: MapRightClickMenuState;
  setMapRightClickMenu: Dispatch<SetStateAction<MapRightClickMenuState>>;
  /** 현재 주소정보 하이라이트 필지 도형(3857) */
  addressParcelGeometryRef: MutableRefObject<import('ol/geom').Geometry | null>;
  /** 우클릭 지적 조회 직후 시드 GeoJSON(4326) — API 응답 전 즉시 하이라이트 */
  addressParcelSeedGeom4326Ref: MutableRefObject<Record<string, unknown> | null>;
  /** 전체 레이어 끄기(지적도·건물도로·기초구간 + defineLayer 레이어) 콜백. OpenLayersMap에서 등록 */
  allLayersOffRef: MutableRefObject<(() => void) | null>;
  /** 관망조회 표시 레이어 선택 초기화. WtlNetworkMapShell에서 등록, allLayersOff 시 호출 */
  wtlNetworkLayersOffRef: MutableRefObject<(() => void) | null>;
  /**
   * 관망조회 보호구역 → 주제도 선택 동기화.
   * OpenLayersMap에서 등록, WtlNetworkMapShell에서 호출.
   */
  wtlNetworkThematicSyncRef: MutableRefObject<{
    applyManaged: (wanted: ReadonlySet<string>, managed: ReadonlySet<string>) => void;
  } | null>;
  /**
   * 관망조회 → 지하시설물 패널·visible 동기화.
   * OpenLayersMap에서 핸들러 등록, WtlNetworkMapShell에서 호출.
   */
  syncUndergroundFromNetworkRef: MutableRefObject<
    ((wanted: ReadonlySet<string>, managed: ReadonlySet<string>) => void) | null
  >;
  /**
   * 관망조회가 관리하는 테이블 — 지하시설물 WMS 그리기 억제(필터된 관망 WMS만 표시).
   * ref + sig로 구독 갱신.
   */
  networkMapSuppressUfTableNamesRef: MutableRefObject<Set<string>>;
  networkMapSuppressUfTableNamesSig: number;
  setNetworkMapSuppressUfTableNames: (names: ReadonlySet<string> | null) => void;
  /** 도형 내 데이터만 표시할 때 사용. WKT(5181). null이면 공간 필터 없음 */
  spatialFilterWkt: string | null;
  setSpatialFilterWkt: Dispatch<SetStateAction<string | null>>;
  /** false면 공간필터 도형은 그리되 지도 fit(줌·이동)은 하지 않음 */
  spatialFilterAutoFit: boolean;
  setSpatialFilterAutoFit: Dispatch<SetStateAction<boolean>>;
  /** 공간 필터 적용 시 레이어 목록에 표시할 테이블 이름 집합. null이면 전체 표시 */
  spatialFilteredLayerNames: Set<string> | null;
  setSpatialFilteredLayerNames: Dispatch<SetStateAction<Set<string> | null>>;
  /**
   * 서비스 WMS 레이어별 추가 CQL (예: 기본계획도 선택 하천 river_name='…').
   * null/빈 객체면 속성 조건 없음. 키는 define_table_name.
   */
  serviceWmsCqlByLayer: Record<string, string> | null;
  setServiceWmsCqlByLayer: Dispatch<SetStateAction<Record<string, string> | null>>;
  /**
   * 서비스 WMS 레이어별 STYLES 대체 (define_table_name → GeoServer 스타일명).
   * 없으면 테이블명 스타일. 하천기본계획 하천구역 «선만» 등.
   */
  serviceWmsStyleByLayer: Record<string, string> | null;
  setServiceWmsStyleByLayer: Dispatch<SetStateAction<Record<string, string> | null>>;
  /** 레이어 목록에서 도형 그리기 요청. OpenLayersMap에서 구독 후 Draw 추가, 완료 시 onComplete 호출 후 null로 초기화 */
  spatialDrawRequest: import('./hooks/useSpatialDrawOnMap').SpatialDrawRequest;
  setSpatialDrawRequest: Dispatch<
    SetStateAction<import('./hooks/useSpatialDrawOnMap').SpatialDrawRequest>
  >;
  /** 거리/면적 등 측정 도구가 켜져 있는지. OpenLayersMap에서 동기화. 레이어 목록 도형 그리기와 배타 */
  measurementActive: boolean;
  setMeasurementActive: Dispatch<SetStateAction<boolean>>;
  /** 활성 측정 도구 id. 지도분할 우측도 동일 메뉴로 독립 입력 */
  mapMeasureTool: 'distance' | 'area' | 'altitude' | 'slope' | null;
  setMapMeasureTool: Dispatch<
    SetStateAction<'distance' | 'area' | 'altitude' | 'slope' | null>
  >;
  /** 측정 초기화 패널 등 — 지도 Draw·측정 입력 일시 중단 (메뉴 선택 상태는 유지) */
  mapDrawInputSuspended: boolean;
  setMapDrawInputSuspended: Dispatch<SetStateAction<boolean>>;
  /**
   * null이면 본지도 전체. 숫자(px)면 좌측 스트립만 렌더(타일 절약).
   * 예: 실시간 통합 현황 — 사이드바 뒤 비침만 유지
   */
  mapRenderStripWidthPx: number | null;
  setMapRenderStripWidthPx: Dispatch<SetStateAction<number | null>>;
  /**
   * true면 주소검색·우측 맵컨트롤(지적·시설·측정 등) UI 숨김.
   * 예: 실시간 통합 현황 풀오버레이
   */
  mapChromeSuppressed: boolean;
  setMapChromeSuppressed: Dispatch<SetStateAction<boolean>>;
  /** 뷰 왼쪽 패딩(px). 레이아웃에서 설정. 크로스헤어 위치 재계산용 */
  mapPaddingLeft: number;
  setMapPaddingLeft: Dispatch<SetStateAction<number>>;
  /** 뷰 오른쪽 패딩(px). 우측 메뉴·확장 패널 폭. 거터 pill 가용 범위용 */
  mapPaddingRight: number;
  setMapPaddingRight: Dispatch<SetStateAction<number>>;
  /**
   * 뷰 아래 패딩(px). 상하수도 공사대장 첨부파일이 지도를 가릴 때만 넣고, 없으면 0.
   * 왼쪽 패널과 같이 지도 맞춤의 보이는 영역으로 쓴다.
   */
  mapPaddingBottomRef: MutableRefObject<number>;
  /** MapLayout이 등록 — 지도 인스턴스 준비 후 view.padding 재적용 */
  applyMapViewPaddingRef: MutableRefObject<(() => void) | null>;
  /**
   * view.padding 덮어쓰기. null이면 기본(왼쪽 패널 폭).
   * 상하 분할 시 [0,0,0,0] — 레이아웃 왼쪽 스페이서와 이중 패딩되어 워커가 사라지지 않게 함
   */
  mapViewPaddingOverrideRef: MutableRefObject<[number, number, number, number] | null>;
  /** OpenLayers 맵 인스턴스 준비 여부 */
  mapReady: boolean;
  setMapReady: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도 영역 보조 칸 종류. null이면 분할 OFF.
   * streetView | map | panorama 등 — 공통 분할 셸과 연동
   */
  mapSplitSecondaryKind: MapSplitSecondaryKind;
  setMapSplitSecondaryKind: Dispatch<SetStateAction<MapSplitSecondaryKind>>;
  /** 거리뷰 등: 보조 칸 이동 시 주 칸 지도 중심 동기화 (기본 true) */
  mapSplitMapSync: boolean;
  setMapSplitMapSync: Dispatch<SetStateAction<boolean>>;
  /** 지도분할: 좌·우 배경지도 동기화 (기본 true) */
  mapSplitBasemapSync: boolean;
  setMapSplitBasemapSync: Dispatch<SetStateAction<boolean>>;
  /** 지도분할: 배경 패널이 적용될 쪽 (싱크 OFF일 때) */
  mapSplitBasemapFocus: 'primary' | 'secondary';
  setMapSplitBasemapFocus: Dispatch<SetStateAction<'primary' | 'secondary'>>;
  /** 지도분할 보조(우측) OL 맵 */
  mapSplitSecondaryMapRef: MutableRefObject<Map | null>;
  /** 보조 맵 배경 id (싱크 OFF·우측 포커스 시). 싱크 ON이면 주 맵과 동일하게 맞춤 */
  mapSplitSecondaryBackgroundId: string;
  setMapSplitSecondaryBackgroundId: Dispatch<SetStateAction<string>>;
  /**
   * 우측 분할지도 클릭 식별 결과.
   * OpenLayersMap이 좌측 클릭(popupState)과 동일 파이프라인으로 패널을 연다.
   */
  mapSplitIdentifyPopup: IdentifyPopupState | null;
  setMapSplitIdentifyPopup: Dispatch<SetStateAction<IdentifyPopupState | null>>;
  /** VWorld API 키 (주소 검색·역지오코딩). 서버 getMapConfig로 조회 후 설정 */
  vworldApiKey: string;
  setVworldApiKey: Dispatch<SetStateAction<string>>;
  /** 하천기본계획 패널(URL opened) 열림 — 지도 식별 시 색인도 처리 분기용 */
  riverBasicPlanPanelOpen: boolean;
  setRiverBasicPlanPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** 하천기본계획 목록에서 선택된 하천명 (상세 패널 표시 시) */
  riverBasicPlanSelectedRiver: string;
  setRiverBasicPlanSelectedRiver: Dispatch<SetStateAction<string>>;
  /**
   * 지도 색인도 식별 직후 레이아웃이 하천·탭을 먼저 반영하도록 호출 (렌더마다 MapLayout에서 할당)
   */
  applyRiverBasicPlanMapPickRef: MutableRefObject<
    ((pick: { riverName: string; tab: 'river' | 'smallRiver' }) => void) | null
  >;
  /**
   * 상세에서 선택 중인 기본계획(연도·명·연장) — 색인도 식별 시 해당 건이 맞으면 우선 매칭.
   * DetailPanel이 갱신.
   */
  riverBasicPlanSelectedPlanRef: MutableRefObject<{
    planYear: string;
    planName: string;
    planLen: string;
  } | null>;
  /** 지도에서 색인도(river_d_index) 클릭 시 상세 패널이 소비 후 null로 초기화 */
  riverBasicPlanIndexFromMap: {
    indexOgcFid: number;
    planYear?: string;
    planName?: string;
    /** 동일 연도·계획명에 연장이 여러 건일 때 구분 */
    planLen?: string;
  } | null;
  setRiverBasicPlanIndexFromMap: Dispatch<
    SetStateAction<{
      indexOgcFid: number;
      planYear?: string;
      planName?: string;
      planLen?: string;
    } | null>
  >;
  /** 종단·횡단·구조물도 지도 식별 시 도면보기 — RiverBasicPlanMapDrawingFromMapHandler가 소비 */
  riverBasicPlanDrawingFromMap: { fileLayer: string; fileKey: string } | null;
  setRiverBasicPlanDrawingFromMap: Dispatch<
    SetStateAction<{ fileLayer: string; fileKey: string } | null>
  >;
  /** 상세목록 도면보기 열 때 지도 식별로 연 전체화면 미리보기 닫기 */
  riverBasicPlanMapDrawingPreviewControllerRef: MutableRefObject<{ close: () => void } | null>;
  /**
   * 목록에서 하천을 다시 클릭할 때 색인 상세(썸네일·상세목록)를 끄고
   * 하천기본계획+색인도 목록이 보이는 기본 상세로 복귀 — RiverBasicPlanDetailPanel이 등록
   */
  riverBasicPlanExitIndexViewToDetailRef: MutableRefObject<(() => void) | null>;
  /** 재난안전지도 패널 레이어 토글 (safemap WMS + GeoServer 연계 Polygon 등) */
  safetyMapLayerVisibility: Record<string, boolean>;
  setSafetyMapLayerVisibility: Dispatch<SetStateAction<Record<string, boolean>>>;
  /** 하천점용 패널(URL opened) 열림 — 지도 식별 시 usage_data_as* → 목록·상세 선택 */
  usageDataAsPanelOpen: boolean;
  setUsageDataAsPanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도에서 점용 레이어 식별 직후 목록이 키 선택·줌하도록 호출
   * (UsageDataAsListPanel이 등록). extent3857이 있으면 클릭 도형 기준으로 맞춤
   */
  applyUsageDataAsMapPickRef: MutableRefObject<
    | ((pick: {
        consCode: string;
        extent3857?: [number, number, number, number] | null;
        /** 겹친 도형 후보(2건 이상이면 상세 상단 선택) */
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >;
  /** 지도 클릭 겹침 후보 — 울진 하천점용 상세 상단 select */
  usageDataAsMapHitOptions: MapHitOverlapOption[];
  setUsageDataAsMapHitOptions: Dispatch<SetStateAction<MapHitOverlapOption[]>>;
  /** 공통 점용대장 패널(URL opened=occupationLedger) 열림 */
  occupationLedgerPanelOpen: boolean;
  setOccupationLedgerPanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도에서 점용대장 레이어 식별 직후 목록이 키 선택·줌하도록 호출
   * (OccupationLedgerListPanel이 등록)
   */
  applyOccupationLedgerMapPickRef: MutableRefObject<
    | ((pick: {
        rowKey: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
        /** 건설 기본보기 등 — 목록 opened 없이 도로/국공유지 구분 */
        serEng?: string | null;
      }) => void)
    | null
  >;
  /** 지도 클릭 겹침 후보 — 공통 점용 상세 상단 select */
  occupationLedgerMapHitOptions: MapHitOverlapOption[];
  setOccupationLedgerMapHitOptions: Dispatch<SetStateAction<MapHitOverlapOption[]>>;
  /** 점사용료 패널(URL opened=*NglFeeList) 열림 */
  useFeePanelOpen: boolean;
  setUseFeePanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도에서 점사용료 레이어 식별 직후 목록이 키 선택·줌하도록 호출
   * (UseFeeListPanel이 등록)
   */
  applyUseFeeMapPickRef: MutableRefObject<
    | ((pick: {
        id: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >;
  /** 지도 클릭 겹침 후보 — 점사용료 상세 상단 select */
  useFeeMapHitOptions: MapHitOverlapOption[];
  setUseFeeMapHitOptions: Dispatch<SetStateAction<MapHitOverlapOption[]>>;
  /** 도로대장 패널(URL opened) 열림 — 지도 식별 시 a0020000만 상세로 보내기 */
  roadLedgerPanelOpen: boolean;
  setRoadLedgerPanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 도로 시스템 기본 합쳐보기(메뉴 없이 망도·대장 WMS).
   * 목록 opened 없이도 지도 클릭 → 상세.
   */
  roadDefaultViewActive: boolean;
  setRoadDefaultViewActive: Dispatch<SetStateAction<boolean>>;
  /**
   * 하천 시스템 기본 합쳐보기(메뉴 없이 기본계획·점용 WMS).
   * 목록 opened 없이도 지도 클릭 → 왼쪽 상세.
   */
  riverDefaultViewActive: boolean;
  setRiverDefaultViewActive: Dispatch<SetStateAction<boolean>>;
  /**
   * 건설 시스템 기본 합쳐보기(메뉴 없이 도로점용·국공유지점용 WMS).
   * 목록 opened 없이도 지도 클릭 → 왼쪽 상세.
   */
  buildDefaultViewActive: boolean;
  setBuildDefaultViewActive: Dispatch<SetStateAction<boolean>>;
  /** 시스템 기본 레이어 묶음 모드 — 검색바 버튼 노출(업무 메뉴와 무관) */
  systemDefaultLayersActive: boolean;
  setSystemDefaultLayersActive: Dispatch<SetStateAction<boolean>>;
  /** 현재 기본 묶음 종류 — 검색바 아이콘·툴팁 */
  systemDefaultLayersKind: "road" | "river" | "build" | null;
  setSystemDefaultLayersKind: Dispatch<
    SetStateAction<"road" | "river" | "build" | null>
  >;
  /** 시스템 기본 레이어 묶음 on/off (검색바 아이콘 1개) */
  systemDefaultLayersOn: boolean;
  setSystemDefaultLayersOn: Dispatch<SetStateAction<boolean>>;
  /** 지도 클릭으로 식별된 도로대장(a0020000) 피처 속성 — 상세 패널 표시 */
  roadLedgerIdentifyRow: Record<string, unknown> | null;
  setRoadLedgerIdentifyRow: Dispatch<SetStateAction<Record<string, unknown> | null>>;
  /**
   * 시설 하위 레이어 1건 — 모달 속성 + 지도 강조(geom). pickFromMap: 지도 클릭(줌 생략), 목록은 false.
   * inline: 도면 구분처럼 상세 패널 안에서 표시(모달 생략, 강조만)
   */
  roadLedgerFacilityModal: {
    row: Record<string, unknown>;
    defineTableName: string;
    defineTableTitle: string;
    pickFromMap?: boolean;
    inline?: boolean;
  } | null;
  setRoadLedgerFacilityModal: Dispatch<
    SetStateAction<{
      row: Record<string, unknown>;
      defineTableName: string;
      defineTableTitle: string;
      pickFromMap?: boolean;
      inline?: boolean;
    } | null>
  >;
  /** 영덕 로컬 도로대장(p_*) 패널 열림 */
  localRoadLedgerPanelOpen: boolean;
  setLocalRoadLedgerPanelOpen: Dispatch<SetStateAction<boolean>>;
  localRoadLedgerIdentifyRow: Record<string, unknown> | null;
  setLocalRoadLedgerIdentifyRow: Dispatch<SetStateAction<Record<string, unknown> | null>>;
  localRoadLedgerFacilityModal: {
    row: Record<string, unknown>;
    defineTableName: string;
    defineTableTitle: string;
    pickFromMap?: boolean;
  } | null;
  setLocalRoadLedgerFacilityModal: Dispatch<
    SetStateAction<{
      row: Record<string, unknown>;
      defineTableName: string;
      defineTableTitle: string;
      pickFromMap?: boolean;
    } | null>
  >;
  /** 도로망도 임시 목록(CRUD 반영) */
  roadNetworkRows: RoadNetworkRow[];
  setRoadNetworkRows: Dispatch<SetStateAction<RoadNetworkRow[]>>;
  /** 도로망도 목록에서 선택한 도로 id — 상세·지도 강조 */
  roadNetworkSelectedId: string | null;
  setRoadNetworkSelectedId: Dispatch<SetStateAction<string | null>>;
  /** 같은 노선번호 구간이 여럿일 때 구간 미선택(노선 전체) 상태 — 선택 id는 대표 구간 */
  roadNetworkWholeRoad: boolean;
  setRoadNetworkWholeRoad: Dispatch<SetStateAction<boolean>>;
  /** URL opened 도로망도 패널 열림 */
  roadNetworkPanelOpen: boolean;
  setRoadNetworkPanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도에서 도로망 WMS 식별 직후 목록이 행 선택·줌하도록 호출
   * (RoadNetworkListPanel이 등록)
   */
  applyRoadNetworkMapPickRef: MutableRefObject<
    | ((pick: {
        rowId: string;
        extent3857?: [number, number, number, number] | null;
      }) => void)
    | null
  >;
  /** @deprecated 배경은 GeoServer WMS — 유지(호환) */
  roadNetworkOverlayVisible: boolean;
  setRoadNetworkOverlayVisible: Dispatch<SetStateAction<boolean>>;
  /** 목록 필터 결과 — 지도 도로명 라벨(OL)용 */
  roadNetworkOverlayRows: RoadNetworkRow[];
  setRoadNetworkOverlayRows: Dispatch<SetStateAction<RoadNetworkRow[]>>;
  /**
   * 유지보수·민원 현장 위치 점 찍기 — 활성 시 overlay 훅이 지도 클릭을 가로채 호출.
   * effect deps에 Context value 넣지 말 것(ref만 사용).
   */
  roadNetworkPointPickRef: MutableRefObject<((lon: number, lat: number) => void) | null>;
  /** 점 찍기 모드(커서·식별 분기용) */
  roadNetworkPointPickActive: boolean;
  setRoadNetworkPointPickActive: Dispatch<SetStateAction<boolean>>;
  /** 편집 중 임시 현장 점(저장 전 미리보기) */
  roadNetworkDraftSitePoint: { lon: number; lat: number } | null;
  setRoadNetworkDraftSitePoint: Dispatch<
    SetStateAction<{ lon: number; lat: number } | null>
  >;
  /** 유지보수/민원 탭에 따라 지도에 표시할 현장 점 종류. null이면 현장 점 숨김 */
  roadNetworkSitePointKind: "maint" | "comp" | null;
  setRoadNetworkSitePointKind: Dispatch<SetStateAction<"maint" | "comp" | null>>;
  /** 군도·농도 기점·종점 지도 표시(조회·속성 편집 중 초안 포함) */
  roadNetworkEndpointMarkers: {
    start: { lon: number; lat: number } | null;
    end: { lon: number; lat: number } | null;
  } | null;
  setRoadNetworkEndpointMarkers: Dispatch<
    SetStateAction<{
      start: { lon: number; lat: number } | null;
      end: { lon: number; lat: number } | null;
    } | null>
  >;
  /** 목록에서 선택한 현장 점 키 (`m-{id}` / `c-{id}`) — 강조·이동 */
  roadNetworkFocusedSitePointKey: string | null;
  setRoadNetworkFocusedSitePointKey: Dispatch<SetStateAction<string | null>>;
  /** 접도구역 표주 패널 열림 */
  roadFrontageMarkerPanelOpen: boolean;
  setRoadFrontageMarkerPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** 접도구역 건축물 패널 열림 — 지도 식별 시 목록·상세 선택 */
  roadFrontageBuildingPanelOpen: boolean;
  setRoadFrontageBuildingPanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도에서 접도구역 건축물 레이어 식별 직후 목록이 키 선택·줌하도록 호출
   * (RoadFrontageBuildingListPanel이 등록)
   */
  applyRoadFrontageBuildingMapPickRef: MutableRefObject<
    | ((pick: {
        ftrIdn: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >;
  roadFrontageBuildingMapHitOptions: MapHitOverlapOption[];
  setRoadFrontageBuildingMapHitOptions: Dispatch<SetStateAction<MapHitOverlapOption[]>>;
  /**
   * 지도에서 접도구역 표주 레이어 식별 직후 목록이 키 선택·줌하도록 호출
   * (RoadFrontageMarkerListPanel이 등록)
   */
  applyRoadFrontageMarkerMapPickRef: MutableRefObject<
    | ((pick: {
        ledgerId: string;
        markerItemId: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >;
  roadFrontageMarkerMapHitOptions: MapHitOverlapOption[];
  setRoadFrontageMarkerMapHitOptions: Dispatch<SetStateAction<MapHitOverlapOption[]>>;
  /** 지도 클릭으로 연 표주 점 — 상세 패널에서 읽기 전용 모달 오픈 */
  roadFrontageMarkerPendingItemPick: { ledgerId: string; markerItemId: string } | null;
  setRoadFrontageMarkerPendingItemPick: Dispatch<
    SetStateAction<{ ledgerId: string; markerItemId: string } | null>
  >;
  /** 표주 모달 편집 중 지도 점 찍기 */
  roadFrontageMarkerPointPickRef: MutableRefObject<((lon: number, lat: number) => void) | null>;
  roadFrontageMarkerPointPickActive: boolean;
  setRoadFrontageMarkerPointPickActive: Dispatch<SetStateAction<boolean>>;
  roadFrontageMarkerDraftPoint: { lon: number; lat: number } | null;
  setRoadFrontageMarkerDraftPoint: Dispatch<
    SetStateAction<{ lon: number; lat: number } | null>
  >;
  /** 불법점용 관리카드 패널 열림 — 지도 식별 시 목록·상세 선택 */
  riverIllegalOccupationPanelOpen: boolean;
  setRiverIllegalOccupationPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** 급경사지 안전점검 패널 열림 */
  steepSlopeSafetyPanelOpen: boolean;
  setSteepSlopeSafetyPanelOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도에서 illegal_usage_as 식별 직후 목록이 키 선택하도록 호출
   * (RiverIllegalOccupationListPanel이 등록)
   */
  applyRiverIllegalOccupationMapPickRef: MutableRefObject<
    | ((pick: {
        ogcFid: string;
        mgmtNo?: string;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >;
  /** 하천 공사대장 임시 목록(CRUD 반영) */
  riverConstructionLedgerRows: RiverConstructionLedgerRow[];
  setRiverConstructionLedgerRows: Dispatch<SetStateAction<RiverConstructionLedgerRow[]>>;
  /** 공사대장 선택 id — 상세·지도 강조 */
  riverConstructionLedgerSelectedId: string | null;
  setRiverConstructionLedgerSelectedId: Dispatch<SetStateAction<string | null>>;
  /** URL opened 공사대장 패널 열림 */
  riverConstructionLedgerPanelOpen: boolean;
  setRiverConstructionLedgerPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** 목록 필터·검색 결과(지도 오버레이용) */
  riverConstructionLedgerOverlayRows: RiverConstructionLedgerRow[];
  setRiverConstructionLedgerOverlayRows: Dispatch<SetStateAction<RiverConstructionLedgerRow[]>>;
  /** 하천목록에서 선택한 하천명(필터·지도 이동) */
  riverConstructionLedgerSelectedRiver: string | null;
  setRiverConstructionLedgerSelectedRiver: Dispatch<SetStateAction<string | null>>;
  /** 상세 대상 하천 클릭 — 하천 위치 강조(3857 extent) */
  riverConstructionLedgerRiverFocus: {
    riverName: string;
    extent3857: [number, number, number, number];
  } | null;
  setRiverConstructionLedgerRiverFocus: Dispatch<
    SetStateAction<{
      riverName: string;
      extent3857: [number, number, number, number];
    } | null>
  >;
  /** 상세에서 도형 그리기·수정 중인 공사 id — 오버레이·강조에서 제외(중복 표시 방지) */
  riverConstructionLedgerGeomEditingId: string | null;
  setRiverConstructionLedgerGeomEditingId: Dispatch<SetStateAction<string | null>>;
  /** 안전점검 패널 열림 — 시설 geom 오버레이 */
  fmsLinkagePanelOpen: boolean;
  setFmsLinkagePanelOpen: Dispatch<SetStateAction<boolean>>;
  /** 안전점검 목록 필터 결과(지도 오버레이용) */
  fmsLinkageOverlayRows: FmsLinkageOverlayRow[];
  setFmsLinkageOverlayRows: Dispatch<SetStateAction<FmsLinkageOverlayRow[]>>;
  /** 안전점검 선택 시설물번호 — 상세·지도 강조 */
  fmsLinkageSelectedId: string | null;
  setFmsLinkageSelectedId: Dispatch<SetStateAction<string | null>>;
  /** ITS CCTV 패널 — 지도 벡터 레이어·목록 동기화 */
  roadCctvOverlay: RoadCctvOverlayState | null;
  setRoadCctvOverlay: Dispatch<SetStateAction<RoadCctvOverlayState | null>>;
  /** URL 기준 CCTV 패널 열림 — 지도 레이어 식별 비활성화용 */
  roadCctvPanelOpen: boolean;
  setRoadCctvPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** URL 기준 재난대응시설 패널 열림 — 일반 식별 비활성화용 */
  safetyFacPanelOpen: boolean;
  setSafetyFacPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** URL 기준 민원관리 패널 열림 — 일반 식별 비활성화·지도 클릭 상세용 */
  complaintPanelOpen: boolean;
  setComplaintPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** URL 기준 메모관리 패널 열림 — 일반 식별 비활성화·지도 클릭 상세용 */
  memoPanelOpen: boolean;
  setMemoPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** URL 기준 지하수 개발허가 패널 열림 — 일반 식별 비활성화·지도 클릭 상세용 */
  groundwaterPermitPanelOpen: boolean;
  setGroundwaterPermitPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** URL 기준 보상편입용지 패널 열림 — 일반 식별 비활성화용 */
  roadRewardPanelOpen: boolean;
  setRoadRewardPanelOpen: Dispatch<SetStateAction<boolean>>;
  /** 도로대장 도로영상 창 열림 — 일반 식별 비활성화용 (노선 클릭은 영상 이동에 씀) */
  roadLedgerVideoOpen: boolean;
  setRoadLedgerVideoOpen: Dispatch<SetStateAction<boolean>>;
  /** 재난시설 상세 — 건물·도로 WMS (켜진 테이블 + CQL). null이면 미사용 */
  safetyFacBuildingRoadLayerState: {
    visibleTableNames: Set<string>;
    cqlByTable: Record<string, string>;
  } | null;
  setSafetyFacBuildingRoadLayerState: Dispatch<
    SetStateAction<{
      visibleTableNames: Set<string>;
      cqlByTable: Record<string, string>;
    } | null>
  >;
  /**
   * 계량기위치 열림 — 건물·도로 패널의 건물군(tl_sgco_rnadr_mst)을 켠다.
   * 전용 WMS를 쓰지 않고 우측 «건물·도로»와 동기화.
   */
  meterLocationForceBuildingGroup: boolean;
  setMeterLocationForceBuildingGroup: Dispatch<SetStateAction<boolean>>;
  /** CCTV 패널: 통행 타일 vs 도로대장 총괄 레이어(배타, 기본 통행) */
  roadCctvUnderlayMode: RoadCctvUnderlayMode;
  setRoadCctvUnderlayMode: Dispatch<SetStateAction<RoadCctvUnderlayMode>>;
  /** emd envelope WGS84 — CCTV 목록·통행 타일 요청에 동일 적용 */
  roadCctvExtentWgs84: RoadCctvExtentWgs84 | null;
  setRoadCctvExtentWgs84: Dispatch<SetStateAction<RoadCctvExtentWgs84 | null>>;
  /** OpenLayersMap이 배경지도 id를 매 갱신 */
  mapBackgroundMapIdRef: MutableRefObject<string>;
  /** 항공영상 목록 등에서 배경지도 «자체항공영상»을 켠다 */
  setMapBackgroundMapIdRef: MutableRefObject<((id: string) => void) | null>;
  /** 배경지도 «명칭보기»(다음 하이브리드 타일). 항공영상일 때 켜지고, 아니면 꺼짐 */
  mapBackgroundLabelVisible: boolean;
  setMapBackgroundLabelVisible: Dispatch<SetStateAction<boolean>>;
  /** 레이어 행 등록/수정 — 지도 도형 그리기·수정 모드 */
  layerRowGeomEdit: LayerRowGeomEditState;
  setLayerRowGeomEdit: Dispatch<SetStateAction<LayerRowGeomEditState>>;
  /** 편집 중 도형 WKT(EPSG:5181). 저장 시 layerRowService로 전달 */
  layerRowGeomEditWktRef: MutableRefObject<string | null>;
  /** 사용자가 도형을 실제로 변경했는지 (로드만 한 경우 false) */
  layerRowGeomEditDirtyRef: MutableRefObject<boolean>;
  /**
   * 도형 그리기/수정 완료 시 상세 패널 콜백 (점용장소 중심주소 등).
   * Handler가 호출 — 패널이 등록.
   */
  layerRowGeomDrawnRef: MutableRefObject<
    | ((info: { wkt5181: string; source: "draw" | "modify" }) => void)
    | null
  >;
  /** 도형 영역 필지 자동/수동 반영 → 상세 패널 필지목록 */
  layerRowParcelApplyRef: MutableRefObject<
    | ((
        items: {
          address: string;
          extent3857: [number, number, number, number] | null;
          geometry3857?: Record<string, unknown> | null;
          pnu?: string;
          point4326?: { x: number; y: number };
        }[],
        options?: {
          replaceAuto?: boolean;
          /** true면 저장분(keepOnReplace)도 비우고, 주소검색 추가만 남김 */
          replaceKept?: boolean;
          /** 다시 그리기 취소 — 필지목록 스냅샷 복원 */
          restoreSnapshot?: boolean;
          /** 적용 후 스냅샷 폐기 */
          commitSnapshot?: boolean;
        }
      ) => void)
    | null
  >;
  /** 필지목록 삭제 → 부모 도형에서 해당 필지 영역 제외 */
  layerRowParcelRemoveRef: MutableRefObject<
    | ((
        parcel: {
          address: string;
          pnu?: string;
          geometry3857?: Record<string, unknown> | null;
        }
      ) => void | Promise<void>)
    | null
  >;
  /** 편집 중 필지목록 — 지도 미리보기용 */
  layerRowDraftParcels: Array<{
    address: string;
    extent3857: [number, number, number, number] | null;
    geometry3857?: Record<string, unknown> | null;
    point4326?: { x: number; y: number };
  }>;
  setLayerRowDraftParcels: Dispatch<
    SetStateAction<
      Array<{
        address: string;
        extent3857: [number, number, number, number] | null;
        geometry3857?: Record<string, unknown> | null;
        point4326?: { x: number; y: number };
      }>
    >
  >;
  /** OpenLayersMap 등록 — 측정·검색 도형 그리기 등 Draw 인터랙션 일괄 해제 */
  clearMapDrawInteractionsRef: MutableRefObject<((except?: MapDrawInteractionKind) => void) | null>;
  /**
   * 데이터조회(standardList) 패널에서 지도 클릭 → 항목 선택(listView) 허용 여부.
   * 통합검색(키워드) 탭일 때만 true. 도형·행정경계·데이터선택 등 다른 기능 사용 중에는 false.
   */
  dataQueryMapPickEnabled: boolean;
  setDataQueryMapPickEnabled: Dispatch<SetStateAction<boolean>>;
  /**
   * 지도 식별에서 고른 1건 → 기존 데이터 목록의 해당 페이지로 이동.
   * LayerDataPanel에서 소비 후 null.
   */
  dataQueryMapPick: { tableName: string; row: Record<string, unknown> } | null;
  setDataQueryMapPick: Dispatch<
    SetStateAction<{ tableName: string; row: Record<string, unknown> } | null>
  >;
  /** 목록 창·지도 위 목록 닫기 직후, 같은 클릭이 지도 식별로 새어 창이 다시 열리지 않게 */
  suppressMapIdentifyUntilRef: MutableRefObject<number>;
  /** 데이터조회 «드론영상 범위» bbox 표시 */
  orthoDataQueryBboxOn: boolean;
  setOrthoDataQueryBboxOn: Dispatch<SetStateAction<boolean>>;
  /** 데이터조회에서 클릭해 켠 드론영상 tuKey */
  orthoDataQueryTuKeys: number[];
  setOrthoDataQueryTuKeys: Dispatch<SetStateAction<number[]>>;
  /** 드론영상 범위 클릭 시 겹친 후보 (2건 이상이면 선택 UI) */
  orthoDataQueryHitOptions: MapHitOverlapOption[];
  setOrthoDataQueryHitOptions: Dispatch<SetStateAction<MapHitOverlapOption[]>>;
  /** 좌측 서비스 메뉴 전환 시 증가 — 패널이 레이어를 다시 켜도록 트리거 */
  serviceMenuEpoch: number;
  bumpServiceMenuEpoch: () => void;
};

export type LayerRowGeomEditState = {
  /** GeoServer 레이어명 (define_table_name) */
  layerName: string;
  /** 필지 자식 레이어명 — 편집 중 본표와 함께 숨김 (저장 전 옛 도형 가림 방지) */
  childLayerName?: string;
  /** DB 스키마 (기본 layer) */
  schema?: string;
  keyField: string;
  keyValue: string;
  mode: 'draw' | 'modify';
  /** DB 조회 대신 시드 WKT로 도형 표시 (프로토·메모리) */
  seedWkt5181?: string | null;
  /** true면 getTableRowGeomGeoJson3857 호출 생략 */
  protoGeom?: boolean;
  /** true면 기존 도형 없어도 수정 세션 유지(도형추가로 입력) */
  allowEmptyGeom?: boolean;
} | null;

const MapContext = createContext<MapContextValue | null>(null);

export function MapContextProvider({ children }: { children: React.ReactNode }) {
  const mapInstanceRef = useRef<Map | null>(null);
  const allLayersOffRef = useRef<(() => void) | null>(null);
  const wtlNetworkLayersOffRef = useRef<(() => void) | null>(null);
  const wtlNetworkThematicSyncRef = useRef<{
    applyManaged: (wanted: ReadonlySet<string>, managed: ReadonlySet<string>) => void;
  } | null>(null);
  const syncUndergroundFromNetworkRef = useRef<
    ((wanted: ReadonlySet<string>, managed: ReadonlySet<string>) => void) | null
  >(null);
  const networkMapSuppressUfTableNamesRef = useRef<Set<string>>(new Set());
  const [networkMapSuppressUfTableNamesSig, setNetworkMapSuppressUfTableNamesSig] =
    useState(0);
  const setNetworkMapSuppressUfTableNames = useCallback(
    (names: ReadonlySet<string> | null) => {
      const next = names == null ? new Set<string>() : new Set(names);
      const prev = networkMapSuppressUfTableNamesRef.current;
      if (prev.size === next.size) {
        let same = true;
        for (const n of next) {
          if (!prev.has(n)) {
            same = false;
            break;
          }
        }
        if (same) return;
      }
      networkMapSuppressUfTableNamesRef.current = next;
      setNetworkMapSuppressUfTableNamesSig((n) => n + 1);
    },
    []
  );
  const [showDebugUi, setShowDebugUi] = useState(false);
  const [iconScaleSizeOn, setIconScaleSizeOn] = useState(false);
  const [visibleLayerNames, setVisibleLayerNames] = useState<Set<string>>(() => new Set());
  const [spatialIdentifyTableNames, setSpatialIdentifyTableNames] = useState<Set<string>>(
    () => new Set()
  );
  const [mapFeatureIdentifyDisabled, setMapFeatureIdentifyDisabled] = useState(false);
  const [cadastralZoomHintVisible, setCadastralZoomHintVisible] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<SelectedDetail>(null);
  const [identifyResultList, setIdentifyResultList] = useState<IdentifyPopupState | null>(null);
  const [identifySelectedRow, setIdentifySelectedRow] = useState<Record<string, unknown> | null>(null);
  const [complaintDetail, setComplaintDetail] = useState<ComplaintDetail>(null);
  const [addressInfoDetail, setAddressInfoDetail] = useState<AddressInfoDetailState>(null);
  const [mapRightClickMenu, setMapRightClickMenu] = useState<MapRightClickMenuState>(null);
  const addressParcelGeometryRef = useRef<import('ol/geom').Geometry | null>(null);
  const addressParcelSeedGeom4326Ref = useRef<Record<string, unknown> | null>(null);
  const [spatialFilterWkt, setSpatialFilterWkt] = useState<string | null>(null);
  const [spatialFilterAutoFit, setSpatialFilterAutoFit] = useState(true);
  const [spatialFilteredLayerNames, setSpatialFilteredLayerNames] = useState<Set<string> | null>(null);
  const [serviceWmsCqlByLayer, setServiceWmsCqlByLayer] = useState<Record<string, string> | null>(null);
  const [serviceWmsStyleByLayer, setServiceWmsStyleByLayer] = useState<Record<string, string> | null>(null);
  const [spatialDrawRequest, setSpatialDrawRequest] = useState<
    import('./hooks/useSpatialDrawOnMap').SpatialDrawRequest
  >(null);
  const [measurementActive, setMeasurementActive] = useState(false);
  const [mapMeasureTool, setMapMeasureTool] = useState<
    'distance' | 'area' | 'altitude' | 'slope' | null
  >(null);
  const [mapDrawInputSuspended, setMapDrawInputSuspended] = useState(false);
  const [mapRenderStripWidthPx, setMapRenderStripWidthPx] = useState<number | null>(null);
  const [mapChromeSuppressed, setMapChromeSuppressed] = useState(false);
  const [mapPaddingLeft, setMapPaddingLeft] = useState(0);
  const [mapPaddingRight, setMapPaddingRight] = useState(
    MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX
  );
  const applyMapViewPaddingRef = useRef<(() => void) | null>(null);
  const mapPaddingBottomRef = useRef(0);
  const mapViewPaddingOverrideRef = useRef<[number, number, number, number] | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapSplitSecondaryKind, setMapSplitSecondaryKind] = useState<MapSplitSecondaryKind>(null);
  const [mapSplitMapSync, setMapSplitMapSync] = useState(true);
  const [mapSplitBasemapSync, setMapSplitBasemapSync] = useState(true);
  const [mapSplitBasemapFocus, setMapSplitBasemapFocus] =
    useState<'primary' | 'secondary'>('primary');
  const mapSplitSecondaryMapRef = useRef<Map | null>(null);
  const [mapSplitSecondaryBackgroundId, setMapSplitSecondaryBackgroundId] =
    useState<string>('aerial-2022');
  const [mapSplitIdentifyPopup, setMapSplitIdentifyPopup] =
    useState<IdentifyPopupState | null>(null);
  const [vworldApiKey, setVworldApiKey] = useState('');
  const [riverBasicPlanPanelOpen, setRiverBasicPlanPanelOpen] = useState(false);
  const [riverBasicPlanSelectedRiver, setRiverBasicPlanSelectedRiver] = useState('');
  const applyRiverBasicPlanMapPickRef = useRef<
    ((pick: { riverName: string; tab: 'river' | 'smallRiver' }) => void) | null
  >(null);
  const riverBasicPlanSelectedPlanRef = useRef<{
    planYear: string;
    planName: string;
    planLen: string;
  } | null>(null);
  const [riverBasicPlanIndexFromMap, setRiverBasicPlanIndexFromMap] = useState<{
    indexOgcFid: number;
    planYear?: string;
    planName?: string;
    planLen?: string;
  } | null>(null);
  const [riverBasicPlanDrawingFromMap, setRiverBasicPlanDrawingFromMap] = useState<{
    fileLayer: string;
    fileKey: string;
  } | null>(null);
  const riverBasicPlanMapDrawingPreviewControllerRef = useRef<{ close: () => void } | null>(null);
  const riverBasicPlanExitIndexViewToDetailRef = useRef<(() => void) | null>(null);
  const [safetyMapLayerVisibility, setSafetyMapLayerVisibility] = useState<Record<string, boolean>>({});
  const [usageDataAsPanelOpen, setUsageDataAsPanelOpen] = useState(false);
  const applyUsageDataAsMapPickRef = useRef<
    | ((pick: {
        consCode: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >(null);
  const [usageDataAsMapHitOptions, setUsageDataAsMapHitOptions] = useState<MapHitOverlapOption[]>([]);
  const [occupationLedgerPanelOpen, setOccupationLedgerPanelOpen] = useState(false);
  const applyOccupationLedgerMapPickRef = useRef<
    | ((pick: {
        rowKey: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
        serEng?: string | null;
      }) => void)
    | null
  >(null);
  const [occupationLedgerMapHitOptions, setOccupationLedgerMapHitOptions] = useState<
    MapHitOverlapOption[]
  >([]);
  const [useFeePanelOpen, setUseFeePanelOpen] = useState(false);
  const applyUseFeeMapPickRef = useRef<
    | ((pick: {
        id: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >(null);
  const [useFeeMapHitOptions, setUseFeeMapHitOptions] = useState<MapHitOverlapOption[]>([]);
  const [roadLedgerPanelOpen, setRoadLedgerPanelOpen] = useState(false);
  const [roadDefaultViewActive, setRoadDefaultViewActive] = useState(false);
  const [riverDefaultViewActive, setRiverDefaultViewActive] = useState(false);
  const [buildDefaultViewActive, setBuildDefaultViewActive] = useState(false);
  const [systemDefaultLayersActive, setSystemDefaultLayersActive] = useState(false);
  const [systemDefaultLayersKind, setSystemDefaultLayersKind] = useState<
    "road" | "river" | "build" | null
  >(null);
  const [systemDefaultLayersOn, setSystemDefaultLayersOn] = useState(true);
  const [roadLedgerIdentifyRow, setRoadLedgerIdentifyRow] = useState<Record<string, unknown> | null>(null);
  const [roadLedgerFacilityModal, setRoadLedgerFacilityModal] = useState<{
    row: Record<string, unknown>;
    defineTableName: string;
    defineTableTitle: string;
    pickFromMap?: boolean;
    inline?: boolean;
  } | null>(null);
  const [localRoadLedgerPanelOpen, setLocalRoadLedgerPanelOpen] = useState(false);
  const [localRoadLedgerIdentifyRow, setLocalRoadLedgerIdentifyRow] = useState<
    Record<string, unknown> | null
  >(null);
  const [localRoadLedgerFacilityModal, setLocalRoadLedgerFacilityModal] = useState<{
    row: Record<string, unknown>;
    defineTableName: string;
    defineTableTitle: string;
    pickFromMap?: boolean;
  } | null>(null);
  const [roadNetworkRows, setRoadNetworkRows] = useState<RoadNetworkRow[]>([]);
  const [roadNetworkSelectedId, setRoadNetworkSelectedId] = useState<string | null>(null);
  const [roadNetworkWholeRoad, setRoadNetworkWholeRoad] = useState(false);
  const [roadNetworkPanelOpen, setRoadNetworkPanelOpen] = useState(false);
  const applyRoadNetworkMapPickRef = useRef<
    | ((pick: {
        rowId: string;
        extent3857?: [number, number, number, number] | null;
      }) => void)
    | null
  >(null);
  const [roadNetworkOverlayVisible, setRoadNetworkOverlayVisible] = useState(false);
  const [roadNetworkOverlayRows, setRoadNetworkOverlayRows] = useState<RoadNetworkRow[]>([]);
  const roadNetworkPointPickRef = useRef<((lon: number, lat: number) => void) | null>(null);
  const [roadNetworkPointPickActive, setRoadNetworkPointPickActive] = useState(false);
  const [roadNetworkDraftSitePoint, setRoadNetworkDraftSitePoint] = useState<{
    lon: number;
    lat: number;
  } | null>(null);
  const [roadNetworkSitePointKind, setRoadNetworkSitePointKind] = useState<
    "maint" | "comp" | null
  >(null);
  const [roadNetworkEndpointMarkers, setRoadNetworkEndpointMarkers] = useState<{
    start: { lon: number; lat: number } | null;
    end: { lon: number; lat: number } | null;
  } | null>(null);
  const [roadNetworkFocusedSitePointKey, setRoadNetworkFocusedSitePointKey] = useState<
    string | null
  >(null);
  const [roadFrontageMarkerPanelOpen, setRoadFrontageMarkerPanelOpen] = useState(false);
  const roadFrontageMarkerPointPickRef = useRef<
    ((lon: number, lat: number) => void) | null
  >(null);
  const [roadFrontageMarkerPointPickActive, setRoadFrontageMarkerPointPickActive] =
    useState(false);
  const [roadFrontageMarkerDraftPoint, setRoadFrontageMarkerDraftPoint] = useState<{
    lon: number;
    lat: number;
  } | null>(null);
  const [roadFrontageBuildingPanelOpen, setRoadFrontageBuildingPanelOpen] = useState(false);
  const applyRoadFrontageBuildingMapPickRef = useRef<
    | ((pick: {
        ftrIdn: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >(null);
  const [roadFrontageBuildingMapHitOptions, setRoadFrontageBuildingMapHitOptions] = useState<
    MapHitOverlapOption[]
  >([]);
  const applyRoadFrontageMarkerMapPickRef = useRef<
    | ((pick: {
        ledgerId: string;
        markerItemId: string;
        extent3857?: [number, number, number, number] | null;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >(null);
  const [roadFrontageMarkerMapHitOptions, setRoadFrontageMarkerMapHitOptions] = useState<
    MapHitOverlapOption[]
  >([]);
  const [roadFrontageMarkerPendingItemPick, setRoadFrontageMarkerPendingItemPick] = useState<{
    ledgerId: string;
    markerItemId: string;
  } | null>(null);
  const [riverIllegalOccupationPanelOpen, setRiverIllegalOccupationPanelOpen] = useState(false);
  const [steepSlopeSafetyPanelOpen, setSteepSlopeSafetyPanelOpen] = useState(false);
  const applyRiverIllegalOccupationMapPickRef = useRef<
    | ((pick: {
        ogcFid: string;
        mgmtNo?: string;
        overlapOptions?: MapHitOverlapOption[];
      }) => void)
    | null
  >(null);
  const [riverConstructionLedgerRows, setRiverConstructionLedgerRows] = useState<
    RiverConstructionLedgerRow[]
  >([]);
  const [riverConstructionLedgerSelectedId, setRiverConstructionLedgerSelectedId] = useState<
    string | null
  >(null);
  const [riverConstructionLedgerPanelOpen, setRiverConstructionLedgerPanelOpen] = useState(false);
  const [riverConstructionLedgerOverlayRows, setRiverConstructionLedgerOverlayRows] = useState<
    RiverConstructionLedgerRow[]
  >([]);
  const [riverConstructionLedgerSelectedRiver, setRiverConstructionLedgerSelectedRiver] = useState<
    string | null
  >(null);
  const [riverConstructionLedgerRiverFocus, setRiverConstructionLedgerRiverFocus] = useState<{
    riverName: string;
    extent3857: [number, number, number, number];
  } | null>(null);
  const [riverConstructionLedgerGeomEditingId, setRiverConstructionLedgerGeomEditingId] =
    useState<string | null>(null);
  const [fmsLinkagePanelOpen, setFmsLinkagePanelOpen] = useState(false);
  const [fmsLinkageOverlayRows, setFmsLinkageOverlayRows] = useState<FmsLinkageOverlayRow[]>([]);
  const [fmsLinkageSelectedId, setFmsLinkageSelectedId] = useState<string | null>(null);
  const [roadCctvOverlay, setRoadCctvOverlay] = useState<RoadCctvOverlayState | null>(null);
  const [roadCctvPanelOpen, setRoadCctvPanelOpen] = useState(false);
  const [safetyFacPanelOpen, setSafetyFacPanelOpen] = useState(false);
  const [complaintPanelOpen, setComplaintPanelOpen] = useState(false);
  const [memoPanelOpen, setMemoPanelOpen] = useState(false);
  const [groundwaterPermitPanelOpen, setGroundwaterPermitPanelOpen] = useState(false);
  const [roadRewardPanelOpen, setRoadRewardPanelOpen] = useState(false);
  const [roadLedgerVideoOpen, setRoadLedgerVideoOpen] = useState(false);
  const [safetyFacBuildingRoadLayerState, setSafetyFacBuildingRoadLayerState] = useState<{
    visibleTableNames: Set<string>;
    cqlByTable: Record<string, string>;
  } | null>(null);
  const [meterLocationForceBuildingGroup, setMeterLocationForceBuildingGroup] = useState(false);
  const [roadCctvUnderlayMode, setRoadCctvUnderlayMode] = useState<RoadCctvUnderlayMode>('traffic');
  const [roadCctvExtentWgs84, setRoadCctvExtentWgs84] = useState<RoadCctvExtentWgs84 | null>(null);
  const mapBackgroundMapIdRef = useRef<string>('aerial-2022');
  const setMapBackgroundMapIdRef = useRef<((id: string) => void) | null>(null);
  const [mapBackgroundLabelVisible, setMapBackgroundLabelVisible] = useState(true);
  const [layerRowGeomEdit, setLayerRowGeomEdit] = useState<LayerRowGeomEditState>(null);
  const layerRowGeomEditWktRef = useRef<string | null>(null);
  const layerRowGeomEditDirtyRef = useRef(false);
  const layerRowGeomDrawnRef = useRef<
    | ((info: { wkt5181: string; source: "draw" | "modify" }) => void)
    | null
  >(null);
  const layerRowParcelApplyRef = useRef<
    | ((
        items: {
          address: string;
          extent3857: [number, number, number, number] | null;
          geometry3857?: Record<string, unknown> | null;
          pnu?: string;
          point4326?: { x: number; y: number };
        }[],
        options?: {
          replaceAuto?: boolean;
          /** true면 저장분(keepOnReplace)도 비우고, 주소검색 추가만 남김 */
          replaceKept?: boolean;
          /** 다시 그리기 취소 — 필지목록 스냅샷 복원 */
          restoreSnapshot?: boolean;
          /** 적용 후 스냅샷 폐기 */
          commitSnapshot?: boolean;
        }
      ) => void)
    | null
  >(null);
  const layerRowParcelRemoveRef = useRef<
    | ((
        parcel: {
          address: string;
          pnu?: string;
          geometry3857?: Record<string, unknown> | null;
        }
      ) => void | Promise<void>)
    | null
  >(null);
  const [layerRowDraftParcels, setLayerRowDraftParcels] = useState<
    Array<{
      address: string;
      extent3857: [number, number, number, number] | null;
      geometry3857?: Record<string, unknown> | null;
      point4326?: { x: number; y: number };
    }>
  >([]);
  const clearMapDrawInteractionsRef = useRef<((except?: MapDrawInteractionKind) => void) | null>(null);
  const [dataQueryMapPickEnabled, setDataQueryMapPickEnabled] = useState(true);
  const [dataQueryMapPick, setDataQueryMapPick] = useState<{
    tableName: string;
    row: Record<string, unknown>;
  } | null>(null);
  const suppressMapIdentifyUntilRef = useRef(0);
  const [orthoDataQueryBboxOn, setOrthoDataQueryBboxOn] = useState(false);
  const [orthoDataQueryTuKeys, setOrthoDataQueryTuKeys] = useState<number[]>([]);
  const [orthoDataQueryHitOptions, setOrthoDataQueryHitOptions] = useState<
    MapHitOverlapOption[]
  >([]);
  const [serviceMenuEpoch, setServiceMenuEpoch] = useState(0);
  const bumpServiceMenuEpoch = useCallback(() => {
    setServiceMenuEpoch((n) => n + 1);
  }, []);

  return (
    <MapContext.Provider
      value={{
        mapInstanceRef,
        showDebugUi,
        setShowDebugUi,
        iconScaleSizeOn,
        setIconScaleSizeOn,
        visibleLayerNames,
        setVisibleLayerNames,
        spatialIdentifyTableNames,
        setSpatialIdentifyTableNames,
        mapFeatureIdentifyDisabled,
        setMapFeatureIdentifyDisabled,
        cadastralZoomHintVisible,
        setCadastralZoomHintVisible,
        selectedDetail,
        setSelectedDetail,
        identifyResultList,
        setIdentifyResultList,
        identifySelectedRow,
        setIdentifySelectedRow,
        complaintDetail,
        setComplaintDetail,
        addressInfoDetail,
        setAddressInfoDetail,
        mapRightClickMenu,
        setMapRightClickMenu,
        addressParcelGeometryRef,
        addressParcelSeedGeom4326Ref,
        allLayersOffRef,
        wtlNetworkLayersOffRef,
        wtlNetworkThematicSyncRef,
        syncUndergroundFromNetworkRef,
        networkMapSuppressUfTableNamesRef,
        networkMapSuppressUfTableNamesSig,
        setNetworkMapSuppressUfTableNames,
        spatialFilterWkt,
        setSpatialFilterWkt,
        spatialFilterAutoFit,
        setSpatialFilterAutoFit,
        spatialFilteredLayerNames,
        setSpatialFilteredLayerNames,
        serviceWmsCqlByLayer,
        setServiceWmsCqlByLayer,
        serviceWmsStyleByLayer,
        setServiceWmsStyleByLayer,
        spatialDrawRequest,
        setSpatialDrawRequest,
        measurementActive,
        setMeasurementActive,
        mapMeasureTool,
        setMapMeasureTool,
        mapDrawInputSuspended,
        setMapDrawInputSuspended,
        mapRenderStripWidthPx,
        setMapRenderStripWidthPx,
        mapChromeSuppressed,
        setMapChromeSuppressed,
        mapPaddingLeft,
        setMapPaddingLeft,
        mapPaddingRight,
        setMapPaddingRight,
        applyMapViewPaddingRef,
        mapPaddingBottomRef,
        mapViewPaddingOverrideRef,
        mapReady,
        setMapReady,
        mapSplitSecondaryKind,
        setMapSplitSecondaryKind,
        mapSplitMapSync,
        setMapSplitMapSync,
        mapSplitBasemapSync,
        setMapSplitBasemapSync,
        mapSplitBasemapFocus,
        setMapSplitBasemapFocus,
        mapSplitSecondaryMapRef,
        mapSplitSecondaryBackgroundId,
        setMapSplitSecondaryBackgroundId,
        mapSplitIdentifyPopup,
        setMapSplitIdentifyPopup,
        vworldApiKey,
        setVworldApiKey,
        riverBasicPlanPanelOpen,
        setRiverBasicPlanPanelOpen,
        riverBasicPlanSelectedRiver,
        setRiverBasicPlanSelectedRiver,
        applyRiverBasicPlanMapPickRef,
        riverBasicPlanSelectedPlanRef,
        riverBasicPlanIndexFromMap,
        setRiverBasicPlanIndexFromMap,
        riverBasicPlanDrawingFromMap,
        setRiverBasicPlanDrawingFromMap,
        riverBasicPlanMapDrawingPreviewControllerRef,
        riverBasicPlanExitIndexViewToDetailRef,
        safetyMapLayerVisibility,
        setSafetyMapLayerVisibility,
        usageDataAsPanelOpen,
        setUsageDataAsPanelOpen,
        applyUsageDataAsMapPickRef,
        usageDataAsMapHitOptions,
        setUsageDataAsMapHitOptions,
        occupationLedgerPanelOpen,
        setOccupationLedgerPanelOpen,
        applyOccupationLedgerMapPickRef,
        occupationLedgerMapHitOptions,
        setOccupationLedgerMapHitOptions,
        useFeePanelOpen,
        setUseFeePanelOpen,
        applyUseFeeMapPickRef,
        useFeeMapHitOptions,
        setUseFeeMapHitOptions,
        roadLedgerPanelOpen,
        setRoadLedgerPanelOpen,
        roadDefaultViewActive,
        setRoadDefaultViewActive,
        riverDefaultViewActive,
        setRiverDefaultViewActive,
        buildDefaultViewActive,
        setBuildDefaultViewActive,
        systemDefaultLayersActive,
        setSystemDefaultLayersActive,
        systemDefaultLayersKind,
        setSystemDefaultLayersKind,
        systemDefaultLayersOn,
        setSystemDefaultLayersOn,
        roadLedgerIdentifyRow,
        setRoadLedgerIdentifyRow,
        roadLedgerFacilityModal,
        setRoadLedgerFacilityModal,
        localRoadLedgerPanelOpen,
        setLocalRoadLedgerPanelOpen,
        localRoadLedgerIdentifyRow,
        setLocalRoadLedgerIdentifyRow,
        localRoadLedgerFacilityModal,
        setLocalRoadLedgerFacilityModal,
        roadNetworkRows,
        setRoadNetworkRows,
        roadNetworkSelectedId,
        setRoadNetworkSelectedId,
        roadNetworkWholeRoad,
        setRoadNetworkWholeRoad,
        roadNetworkPanelOpen,
        setRoadNetworkPanelOpen,
        applyRoadNetworkMapPickRef,
        roadNetworkOverlayVisible,
        setRoadNetworkOverlayVisible,
        roadNetworkOverlayRows,
        setRoadNetworkOverlayRows,
        roadNetworkPointPickRef,
        roadNetworkPointPickActive,
        setRoadNetworkPointPickActive,
        roadNetworkDraftSitePoint,
        setRoadNetworkDraftSitePoint,
        roadNetworkSitePointKind,
        setRoadNetworkSitePointKind,
        roadNetworkEndpointMarkers,
        setRoadNetworkEndpointMarkers,
        roadNetworkFocusedSitePointKey,
        setRoadNetworkFocusedSitePointKey,
        roadFrontageMarkerPanelOpen,
        setRoadFrontageMarkerPanelOpen,
        roadFrontageBuildingPanelOpen,
        setRoadFrontageBuildingPanelOpen,
        applyRoadFrontageBuildingMapPickRef,
        roadFrontageBuildingMapHitOptions,
        setRoadFrontageBuildingMapHitOptions,
        applyRoadFrontageMarkerMapPickRef,
        roadFrontageMarkerMapHitOptions,
        setRoadFrontageMarkerMapHitOptions,
        roadFrontageMarkerPendingItemPick,
        setRoadFrontageMarkerPendingItemPick,
        roadFrontageMarkerPointPickRef,
        roadFrontageMarkerPointPickActive,
        setRoadFrontageMarkerPointPickActive,
        roadFrontageMarkerDraftPoint,
        setRoadFrontageMarkerDraftPoint,
        riverIllegalOccupationPanelOpen,
        setRiverIllegalOccupationPanelOpen,
        steepSlopeSafetyPanelOpen,
        setSteepSlopeSafetyPanelOpen,
        applyRiverIllegalOccupationMapPickRef,
        riverConstructionLedgerRows,
        setRiverConstructionLedgerRows,
        riverConstructionLedgerSelectedId,
        setRiverConstructionLedgerSelectedId,
        riverConstructionLedgerPanelOpen,
        setRiverConstructionLedgerPanelOpen,
        riverConstructionLedgerOverlayRows,
        setRiverConstructionLedgerOverlayRows,
        riverConstructionLedgerSelectedRiver,
        setRiverConstructionLedgerSelectedRiver,
        riverConstructionLedgerRiverFocus,
        setRiverConstructionLedgerRiverFocus,
        riverConstructionLedgerGeomEditingId,
        setRiverConstructionLedgerGeomEditingId,
        fmsLinkagePanelOpen,
        setFmsLinkagePanelOpen,
        fmsLinkageOverlayRows,
        setFmsLinkageOverlayRows,
        fmsLinkageSelectedId,
        setFmsLinkageSelectedId,
        roadCctvOverlay,
        setRoadCctvOverlay,
        roadCctvPanelOpen,
        setRoadCctvPanelOpen,
        safetyFacPanelOpen,
        setSafetyFacPanelOpen,
        complaintPanelOpen,
        setComplaintPanelOpen,
        memoPanelOpen,
        setMemoPanelOpen,
        groundwaterPermitPanelOpen,
        setGroundwaterPermitPanelOpen,
        roadRewardPanelOpen,
        setRoadRewardPanelOpen,
        roadLedgerVideoOpen,
        setRoadLedgerVideoOpen,
        safetyFacBuildingRoadLayerState,
        setSafetyFacBuildingRoadLayerState,
        meterLocationForceBuildingGroup,
        setMeterLocationForceBuildingGroup,
        roadCctvUnderlayMode,
        setRoadCctvUnderlayMode,
        roadCctvExtentWgs84,
        setRoadCctvExtentWgs84,
        mapBackgroundMapIdRef,
        setMapBackgroundMapIdRef,
        mapBackgroundLabelVisible,
        setMapBackgroundLabelVisible,
        layerRowGeomEdit,
        setLayerRowGeomEdit,
        layerRowGeomEditWktRef,
        layerRowGeomEditDirtyRef,
        layerRowGeomDrawnRef,
        layerRowParcelApplyRef,
        layerRowParcelRemoveRef,
        layerRowDraftParcels,
        setLayerRowDraftParcels,
        clearMapDrawInteractionsRef,
        dataQueryMapPickEnabled,
        setDataQueryMapPickEnabled,
        dataQueryMapPick,
        setDataQueryMapPick,
        suppressMapIdentifyUntilRef,
        orthoDataQueryBboxOn,
        setOrthoDataQueryBboxOn,
        orthoDataQueryTuKeys,
        setOrthoDataQueryTuKeys,
        orthoDataQueryHitOptions,
        setOrthoDataQueryHitOptions,
        serviceMenuEpoch,
        bumpServiceMenuEpoch,
      }}
    >
      {children}
    </MapContext.Provider>
  );
}

export function useMapContext(): MapContextValue | null {
  return useContext(MapContext);
}
