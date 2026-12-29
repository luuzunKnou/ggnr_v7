// src/app/(pages)/map/map-layout-client.tsx
"use client"

import {
  MY_MAP_IDENTIFY_PICK_EVENT,
  type MyMapIdentifyPickDetail,
} from "./_mapContents/myMap/myMapTableRegistry"
import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, Suspense } from "react"
import { createPortal } from "react-dom"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { X } from "lucide-react"
import dynamic from "next/dynamic"
import { HangulSearchIme } from "./_mapComponents/hangulIme/HangulSearchIme"
import { UsageDataAsNotifBootstrap } from "./_mapComponents/UsageDataAsNotifBootstrap"
import { MAP_FLOATING_DETAIL_CLOSE_EVENT } from "./_mapComponents/mapFloatingDetailEvent"
import type { RiverBasicPlanPreferredPlan } from "./_mapContents/river/riverBasicPlan/RiverBasicPlanDetailPanel"
import {
  readRiverBasicPlanListAxis,
  writeRiverBasicPlanListAxis,
  type RiverBasicPlanListAxis,
} from "./_mapContents/river/riverBasicPlan/RiverBasicPlanScopeModal"
import { LOCAL_ROAD_LEDGER_OPENED_KEY } from "./_mapContents/road/localRoadLedger/localRoadLedgerConfig"
import { clearRoadNetworkWmsLayers } from "./_mapContents/road/roadNetwork/roadNetworkMapSync"
import { useRoadNetworkSourceMode } from "./_mapContents/road/roadNetwork/useRoadNetworkSourceMode"
import { useSystemDefaultLayers } from "./_mapContents/systemDefaultLayers/useSystemDefaultLayers"
import {
  applySystemDefaultLayers,
  resolveSystemDefaultLayersKind,
  systemDefaultLayerIdsToPreserve,
} from "./_mapContents/systemDefaultLayers/systemDefaultLayersConfig"
import { fetchRoadSystemDefaultLayerPrefs } from "./_mapContents/systemDefaultLayers/roadSystemDefaultLayerPrefs"
import { useRoadDefaultNetworkPick } from "./_mapContents/road/roadDefaultView/useRoadDefaultNetworkPick"
import { patchBikeRoadSegmentMaintenance } from "./_mapContents/road/bikeRoad/bikeRoadMaintenance"
import {
  createEmptyBikeRoadRoute,
  isNewBikeRoadRouteId,
  nextBikeRoadSerialPrefix,
  type BikeRoadMaintenanceKey,
  type BikeRoadRoute,
} from "./_mapContents/road/bikeRoad/bikeRoadMock"
import { parseSecurityLightKey } from "./_mapContents/road/securityLight/securityLightTypes"
import { parseStreetLightKey } from "./_mapContents/road/streetLight/streetLightTypes"
import type { RoadLightingTab } from "./_mapContents/road/roadLighting/RoadLightingListPanel"
import type { SafetyWaterStationKind } from "./_mapContents/safty/safetyWater/safetyWaterTypes"
import type { SafetyFacFacilityRow } from "./_mapContents/safty/safetyFac/safetyFacSymbols"
import {
  handbookMapSessionKey,
  type HandbookDetailSelection,
  type HandbookViewMode,
} from "./_mapContents/road/roadWorkHandbook/roadWorkHandbookData"
import {
  PARCEL_ANALYSIS_OPENED_KEY,
  ParcelAnalysisProvider,
  useParcelAnalysis,
} from "./_mapContents/parcelAnalysis/parcelAnalysisContext"
import {
  CHANGE_HISTORY_OPENED_KEY,
  CHANGE_HISTORY_PANEL_DEFAULT_WIDTH,
  CHANGE_HISTORY_PANEL_MAX_WIDTH,
  CHANGE_HISTORY_PANEL_MIN_WIDTH,
} from "./_mapContents/changeHistory/changeHistory.types"
import {
  ChangeHistoryProvider,
  useChangeHistory,
} from "./_mapContents/changeHistory/changeHistoryContext"
import type { AerialKind } from "./_mapContents/aerialView/aerialMediaTypes"
import {
  SHOOTING_REQUEST_NEW_ID,
  beginMediaRegistration,
  findShootingRequest,
} from "./_mapContents/shootingRequest/shootingRequestMockStore"
import { useShootingRequestUiEnabled } from "./_mapContents/shootingRequest/useShootingRequestUiEnabled"
import {
  isUavAdminSystemKey,
  isUavFamilySystemKey,
} from "./_mapContents/shootingRequest/shootingRequestUiFlag"
import {
  aerialKindToOpenedKey,
  shootTypeToAerialKind,
} from "./_mapContents/shootingRequest/shootTypeToAerialKind"
import {
  CONS_LEDGER_VARIANTS,
  consLedgerKindFromOpened,
  getConsLedgerVariant,
} from "@/lib/consLedgerVariant"
import {
  createEmptyRiverConstructionLedgerRow,
  isNewRiverConstructionLedgerRow,
} from "./_mapContents/river/riverConstructionLedger/riverConstructionLedgerMock"
import { clearUsageDataAsWmsLayers } from "./_mapContents/river/usageDataAs/usageDataAsMapSync"
import type { RoadRewardCase } from "./_mapContents/road/roadReward/roadRewardMock"
import { ROAD_FRONTAGE_BUILDING_NEW_ID } from "./_mapContents/road/roadFrontageBuilding/roadFrontageBuildingMock"
import {
  PUBLIC_PROPERTY_PERMIT_DETAIL_DEFAULT_WIDTH,
  PUBLIC_PROPERTY_PERMIT_DETAIL_MAX_WIDTH,
  PUBLIC_PROPERTY_PERMIT_DETAIL_MIN_WIDTH,
  PUBLIC_PROPERTY_PERMIT_OPENED_KEY,
  PUBLIC_PROPERTY_PERMIT_PANEL_DEFAULT_WIDTH,
  PUBLIC_PROPERTY_PERMIT_PANEL_MAX_WIDTH,
  PUBLIC_PROPERTY_PERMIT_PANEL_MIN_WIDTH,
} from "./_mapContents/road/publicPropertyPermit/publicPropertyPermitConfig"
import { PUBLIC_PROPERTY_PERMIT_NEW_ID } from "./_mapContents/road/publicPropertyPermit/publicPropertyPermitMock"
import {
  STEEP_SLOPE_SAFETY_DETAIL_DEFAULT_WIDTH,
  STEEP_SLOPE_SAFETY_DETAIL_MAX_WIDTH,
  STEEP_SLOPE_SAFETY_DETAIL_MIN_WIDTH,
  STEEP_SLOPE_SAFETY_OPENED_KEY,
  STEEP_SLOPE_SAFETY_PANEL_DEFAULT_WIDTH,
  STEEP_SLOPE_SAFETY_PANEL_MAX_WIDTH,
  STEEP_SLOPE_SAFETY_PANEL_MIN_WIDTH,
} from "./_mapContents/road/steepSlopeSafety/steepSlopeSafetyConfig"
import { ROAD_FRONTAGE_MARKER_NEW_ID } from "./_mapContents/road/roadFrontageMarker/roadFrontageMarkerMock"
import {
  clearForeignOccupationLedgerWmsLayers,
  clearOccupationLedgerWmsLayers,
} from "./_mapContents/occupationLedger/occupationLedgerMapSync"
import {
  findOpenedOccupationLedgerSerEng,
  getOccupationLedgerBinding,
  isOccupationLedgerOpenedToken,
  isOccupationLedgerSerEng,
  type OccupationLedgerSerEng,
} from "@/lib/occupationLedgerBinding"
import {
  findOpenedUseFeeSerEng,
  getUseFeeBinding,
  isUseFeeOpenedToken,
} from "@/lib/useFeeBinding"
import { IntegratedEditorProjectPanel } from "./_mapContents/integratedEditor/IntegratedEditorProjectPanel"
import type { WaterPlaceFocus } from "./_mapContents/waterAdminMemoComplaint/waterComplaintMapFly"
import { findOpenedWaterAdminMenu } from "./_mapContents/waterAdminMemoComplaint/waterAdminMemoComplaint"
import { complaintMenuLabelForTable } from "@/lib/waterComplaintCategory"
import {
  GCP_DETAIL_DEFAULT_WIDTH,
  GCP_DETAIL_MAX_WIDTH,
  GCP_DETAIL_MIN_WIDTH,
  GCP_OPENED_KEY,
  GCP_PANEL_DEFAULT_WIDTH,
  GCP_PANEL_MAX_WIDTH,
  GCP_PANEL_MIN_WIDTH,
} from "./_mapContents/gcp/gcpConfig"
import { clearGcpCreate } from "./_mapContents/gcp/gcpCreateDraft"
import { QGIS_LAYER_CONTROL_OPENED_KEY } from "./_mapContents/qgisLayerControl/qgisLayerControlConfig"
// 점용대장(프) 더미 — 대장↔점사용료 실연동 전까지 비활성
// import {
//   UseLedgerProtoListPanel,
//   UseLedgerProtoDetailPanel,
//   UseLedgerProtoLinkedPanel,
// } from "./_mapContents/prototypes/UseLedgerProtoPanels"
import { LAYER_ROW_NEW_ID } from "./_mapComponents/layerRowEdit"
import {
  findOpenedWtlAdminEmptySerEng,
  isWtlAdminEmptyOpenedToken,
} from "./_mapContents/wtlAdmin/wtlAdminBinding"
import { clearForeignUseFeeWmsLayers } from "./_mapContents/useFee/useFeeMapSync"
import {
  findOpenedWorksInquirySerEng,
  isWorksInquiryOpenedToken,
} from "./_mapContents/worksInquiry/worksInquiryBinding"
import { ConstructionHistoryShell } from "./_mapContents/constructionHistory/ConstructionHistory.shell"
import {
  SMALL_PUBLIC_CANDIDATE_OPENED_KEY,
  SMALL_PUBLIC_INSPECTION_OPENED_KEY,
  SMALL_PUBLIC_PLAN_OPENED_KEY,
} from "./_mapContents/smallPublic/smallPublicConfig"
import { ODOR_ALERT_OPENED_KEY } from "./_mapContents/odorAlert/odorAlertConfig"
import { ODOR_DASHBOARD2_OPENED_KEY } from "./_mapContents/odorDashboard2/odorDashboard2Config"
import { ODOR_ALERT_VIEW2_OPENED_KEY } from "./_mapContents/odorAlertView2/odorAlertView2Config"
import { SharedDocsShell } from "./_mapContents/sharedDocs/SharedDocs.shell"
import { SHARED_DOCS_OPENED_KEY } from "./_mapContents/sharedDocs/sharedDocsData"
import { requestWorksRegisterSelect } from "./_mapContents/worksRegister/worksRegisterStore"
import { CivilBoardShell } from "./_mapContents/civilBoard/CivilBoard.shell"
import {
  findOpenedCivilBoardSerEng,
  isCivilBoardOpenedToken,
} from "./_mapContents/civilBoard/civilBoardBinding"
import {
  applyOdorSystemDefaultOpened,
  ODOR_SYSTEM_KEYS,
} from "@/lib/odorSystemDefaultOpened"
import { ODOR_REPORT_VIEW_OPENED_KEY } from "./_mapContents/odorReportView/odorReportViewMapConfig"
import { ODOR_SYSTEM_STATUS_OPENED_KEY } from "./_mapContents/odorSystemStatus/odorSystemStatusConfig"
import { isFmsOpenedToken } from "@/lib/fmsLinkage/fmsBinding"
// import { PROTO_LEDGERS, type ProtoLedgerRow } from "./_mapContents/prototypes/dummyData"
// import { flyToProtoLedger } from "./_mapContents/prototypes/protoMapNavigation"
import { ROAD_LEDGER_SUMMARY_LAYER_ID } from "./_mapContents/road/roadLedger/roadLedgerDocLayerMap"
import {
  clearServiceMenuLayerState,
  ensureLocalRoadLedgerSummaryLayer,
  ensureRoadLedgerSummaryLayer,
} from "@/lib/mapServiceMenuLayers"
import {
  getOpenedKeyForSerEng,
  normalizeOpenedToken,
} from "@/lib/mapServiceOpened"
import {
  parseConsAlertNotifKey,
  requestOpenConsFromAlert,
} from "./_mapContents/wtlAdmin/constructionLedger/wtlConsAlertNotif"
import {
  isOpenedTokenAllowedForServiceList,
  scrubMapSearchParamsOnSystemSwitch,
  scrubOpenedNotAllowedForSystem,
} from "@/lib/mapSystemSwitch"
import {
  readLastMapSystemKey,
  writeLastMapSystemKey,
} from "./_mapComponents/hooks/useMapStatePersist"
import { call } from "@/lib/api"
import {
  dataRequestNavHref,
  withBasePath,
  withBasePathNav,
} from "@/lib/basePath"
import { cn } from "@/lib/utils"
import { useSystemAccessGate } from "@/hooks/useSystemAccessGate"
import { MapSidebar } from "./_mapComponents/map-sidebar"
import { MapSearchBar } from "./_mapComponents/map-search-bar"
import {
  MapContextProvider,
  useMapContext,
} from "./_mapComponents/MapContext"
import { useUserLayerStyleSync } from "./_mapContents/layerStyle/useUserLayerStyleSync"
import { applyViewPaddingPreservingVisualCenter } from "./_mapComponents/config/mapVisualCenter"
import { MapSideListPanel } from "./_mapComponents/MapSideListPanel"
import {
  USER_DATA_UPLOAD_OPENED_KEY,
  USER_DATA_UPLOAD_PANEL_DEFAULT_WIDTH,
  USER_DATA_UPLOAD_PANEL_MAX_WIDTH,
  USER_DATA_UPLOAD_PANEL_MIN_WIDTH,
} from "./_mapContents/userDataUpload/userDataUploadConfig"
import { MyMapParcelList } from "./_mapContents/myMap/MyMapParcelList"
import {
  MY_MAP_DETAIL_DEFAULT_WIDTH,
  MY_MAP_DETAIL_MAX_WIDTH,
  MY_MAP_DETAIL_MIN_WIDTH,
  MY_MAP_OPENED_KEY,
  MY_MAP_PANEL_DEFAULT_WIDTH,
  MY_MAP_PANEL_MAX_WIDTH,
  MY_MAP_PANEL_MIN_WIDTH,
  matchMyMapDropFiles,
} from "./_mapContents/myMap/myMapConfig"
import { PopulationChangeProvider } from "./_mapContents/populationChange/populationChangeContext"
import {
  POPULATION_CHANGE_DETAIL_DEFAULT_WIDTH,
  POPULATION_CHANGE_DETAIL_MAX_WIDTH,
  POPULATION_CHANGE_DETAIL_MIN_WIDTH,
  POPULATION_CHANGE_OPENED_KEY,
  POPULATION_CHANGE_PANEL_DEFAULT_WIDTH,
  POPULATION_CHANGE_PANEL_MAX_WIDTH,
  POPULATION_CHANGE_PANEL_MIN_WIDTH,
} from "./_mapContents/populationChange/populationChangeConfig"
import {
  DRAWING_DISPLAY_OPENED_KEY,
  DRAWING_DISPLAY_PANEL_DEFAULT_WIDTH,
} from "./_mapContents/drawingDisplay/drawingDisplayConfig"
import {
  CADASTRAL_RESURVEY_DETAIL_DEFAULT_WIDTH,
  CADASTRAL_RESURVEY_DETAIL_MAX_WIDTH,
  CADASTRAL_RESURVEY_DETAIL_MIN_WIDTH,
  CADASTRAL_RESURVEY_OPENED_KEY,
  CADASTRAL_RESURVEY_PANEL_DEFAULT_WIDTH,
  CADASTRAL_RESURVEY_PANEL_MAX_WIDTH,
  CADASTRAL_RESURVEY_PANEL_MIN_WIDTH,
} from "./_mapContents/cadastralResurvey/cadastralResurveyConfig"
import {
  LAND_ARCHIVE_DETAIL_DEFAULT_WIDTH,
  LAND_ARCHIVE_DETAIL_MAX_WIDTH,
  LAND_ARCHIVE_DETAIL_MIN_WIDTH,
  LAND_ARCHIVE_OPENED_KEY,
  LAND_ARCHIVE_PANEL_DEFAULT_WIDTH,
  LAND_ARCHIVE_PANEL_MAX_WIDTH,
  LAND_ARCHIVE_PANEL_MIN_WIDTH,
} from "./_mapContents/landArchive/landArchiveConfig"
import {
  INDIVIDUAL_LAND_PRICE_DETAIL_DEFAULT_WIDTH,
  INDIVIDUAL_LAND_PRICE_DETAIL_MAX_WIDTH,
  INDIVIDUAL_LAND_PRICE_DETAIL_MIN_WIDTH,
  INDIVIDUAL_LAND_PRICE_OPENED_KEY,
  INDIVIDUAL_LAND_PRICE_PANEL_DEFAULT_WIDTH,
  INDIVIDUAL_LAND_PRICE_PANEL_MAX_WIDTH,
  INDIVIDUAL_LAND_PRICE_PANEL_MIN_WIDTH,
} from "./_mapContents/individualLandPrice/individualLandPriceConfig"
import {
  REAL_TRANSACTION_PRICE_DETAIL_DEFAULT_WIDTH,
  REAL_TRANSACTION_PRICE_DETAIL_MAX_WIDTH,
  REAL_TRANSACTION_PRICE_DETAIL_MIN_WIDTH,
  REAL_TRANSACTION_PRICE_OPENED_KEY,
  REAL_TRANSACTION_PRICE_PANEL_DEFAULT_WIDTH,
  REAL_TRANSACTION_PRICE_PANEL_MAX_WIDTH,
  REAL_TRANSACTION_PRICE_PANEL_MIN_WIDTH,
  defaultDealYmd,
} from "./_mapContents/realTransactionPrice/realTransactionPriceConfig"
import {
  DEVELOPMENT_CHARGE_DETAIL_DEFAULT_WIDTH,
  DEVELOPMENT_CHARGE_DETAIL_MAX_WIDTH,
  DEVELOPMENT_CHARGE_DETAIL_MIN_WIDTH,
  DEVELOPMENT_CHARGE_OPENED_KEY,
  DEVELOPMENT_CHARGE_PANEL_DEFAULT_WIDTH,
  DEVELOPMENT_CHARGE_PANEL_MAX_WIDTH,
  DEVELOPMENT_CHARGE_PANEL_MIN_WIDTH,
} from "./_mapContents/developmentCharge/developmentChargeConfig"
import {
  CADASTRAL_CONTROL_POINT_DETAIL_DEFAULT_WIDTH,
  CADASTRAL_CONTROL_POINT_DETAIL_MAX_WIDTH,
  CADASTRAL_CONTROL_POINT_DETAIL_MIN_WIDTH,
  CADASTRAL_CONTROL_POINT_OPENED_KEY,
  CADASTRAL_CONTROL_POINT_PANEL_DEFAULT_WIDTH,
  CADASTRAL_CONTROL_POINT_PANEL_MAX_WIDTH,
  CADASTRAL_CONTROL_POINT_PANEL_MIN_WIDTH,
} from "./_mapContents/cadastralControlPoint/cadastralControlPointConfig"
import {
  RIVER_ILLEGAL_OCCUPATION_DETAIL_DEFAULT_WIDTH,
  RIVER_ILLEGAL_OCCUPATION_DETAIL_MAX_WIDTH,
  RIVER_ILLEGAL_OCCUPATION_DETAIL_MIN_WIDTH,
  RIVER_ILLEGAL_OCCUPATION_OPENED_KEY,
  RIVER_ILLEGAL_OCCUPATION_PANEL_DEFAULT_WIDTH,
  RIVER_ILLEGAL_OCCUPATION_PANEL_MAX_WIDTH,
  RIVER_ILLEGAL_OCCUPATION_PANEL_MIN_WIDTH,
} from "./_mapContents/river/riverIllegalOccupation/riverIllegalOccupationConfig"
import { SerWriteAccessProvider } from "@/hooks/useSerWriteAccess"
import { SearchBarOffsetContext } from "./searchBarOffsetContext"

const Map3DDataPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.Map3DDataPanel), { ssr: false })
const StandardList = dynamic(() => import("./map-layout-deferred").then((m) => m.StandardList), { ssr: false })
const LayerDataPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.LayerDataPanel), { ssr: false })
const StandardDetail = dynamic(() => import("./map-layout-deferred").then((m) => m.StandardDetail), { ssr: false })
const ComplaintListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.ComplaintListPanel), { ssr: false })
const ComplaintDetail = dynamic(() => import("./map-layout-deferred").then((m) => m.ComplaintDetail), { ssr: false })
const ComplaintAdd = dynamic(() => import("./map-layout-deferred").then((m) => m.ComplaintAdd), { ssr: false })
const AddressInfoDetail = dynamic(() => import("./map-layout-deferred").then((m) => m.AddressInfoDetail), { ssr: false })
const MapRightClickMenu = dynamic(() => import("./map-layout-deferred").then((m) => m.MapRightClickMenu), { ssr: false })
const RiverBasicPlanListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverBasicPlanListPanel), { ssr: false })
const RiverBasicPlanDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverBasicPlanDetailPanel), { ssr: false })
const RiverBasicPlanMapDrawingFromMapHandler = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverBasicPlanMapDrawingFromMapHandler), { ssr: false })
const RoadLedgerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadLedgerListPanel), { ssr: false })
const RoadLedgerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadLedgerDetailPanel), { ssr: false })
const RoadLedgerFacilityAttrModal = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadLedgerFacilityAttrModal), { ssr: false })
const LocalRoadLedgerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.LocalRoadLedgerListPanel), { ssr: false })
const LocalRoadLedgerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.LocalRoadLedgerDetailPanel), { ssr: false })
const LocalRoadLedgerFacilityAttrModal = dynamic(() => import("./map-layout-deferred").then((m) => m.LocalRoadLedgerFacilityAttrModal), { ssr: false })
const RoadNetworkListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadNetworkListPanel), { ssr: false })
const RoadNetworkDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadNetworkDetailPanel), { ssr: false })
const BikeRoadDetailOverlay = dynamic(() => import("./map-layout-deferred").then((m) => m.BikeRoadDetailOverlay), { ssr: false })
const BikeRoadMaintenancePanel = dynamic(() => import("./map-layout-deferred").then((m) => m.BikeRoadMaintenancePanel), { ssr: false })
const BikeRoadMapOverlay = dynamic(() => import("./map-layout-deferred").then((m) => m.BikeRoadMapOverlay), { ssr: false })
const BikeRoadMapLegend = dynamic(() => import("./map-layout-deferred").then((m) => m.BikeRoadMapLegend), { ssr: false })
const SecurityLightSupplyDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SecurityLightSupplyDetailPanel), { ssr: false })
const SecurityLightPublicDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SecurityLightPublicDetailPanel), { ssr: false })
const StreetLightSupplyDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.StreetLightSupplyDetailPanel), { ssr: false })
const StreetLightPublicDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.StreetLightPublicDetailPanel), { ssr: false })
const PanelBoxDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PanelBoxDetailPanel), { ssr: false })
const RoadLightingListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadLightingListPanel), { ssr: false })
const SafetyMapLayerPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyMapLayerPanel), { ssr: false })
const SafetyInfoLayerPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyInfoLayerPanel), { ssr: false })
const SafetyWaterShell = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyWaterShell), { ssr: false })
const SafetyFacPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyFacPanel), { ssr: false })
const SafetyFacDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyFacDetailPanel), { ssr: false })
const VillagePatrolListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.VillagePatrolListPanel), { ssr: false })
const RadiationShelterPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RadiationShelterPanel), { ssr: false })
const RadiationShelterDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RadiationShelterDetailPanel), { ssr: false })
const WaterPlaySignPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.WaterPlaySignPanel), { ssr: false })
const WaterPlaySignDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.WaterPlaySignDetailPanel), { ssr: false })
const SafetyHospitalBadPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyHospitalBadPanel), { ssr: false })
const SafetyJsjReservoirPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SafetyJsjReservoirPanel), { ssr: false })
const RoadDocManualPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadDocManualPanel), { ssr: false })
const RoadWorkHandbookDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadWorkHandbookDetailPanel), { ssr: false })
const RoadWorkHandbookMapProvider = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadWorkHandbookMapProvider), { ssr: false })
const RoadWorkHandbookMapHandler = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadWorkHandbookMapHandler), { ssr: false })
const RoadCctvPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadCctvPanel), { ssr: false })
const RoadInfraPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadInfraPanel), { ssr: false })
const ParcelAnalysisOrchestrator = dynamic(() => import("./map-layout-deferred").then((m) => m.ParcelAnalysisOrchestrator), { ssr: false })
const ParcelAnalysisMapSidePanel = dynamic(() => import("./map-layout-deferred").then((m) => m.ParcelAnalysisMapSidePanel), { ssr: false })
const ChangeHistoryOrchestrator = dynamic(() => import("./map-layout-deferred").then((m) => m.ChangeHistoryOrchestrator), { ssr: false })
const ChangeHistorySidePanel = dynamic(() => import("./map-layout-deferred").then((m) => m.ChangeHistorySidePanel), { ssr: false })
const RoadUseLedgerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadUseLedgerListPanel), { ssr: false })
const RoadUseLedgerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadUseLedgerDetailPanel), { ssr: false })
const RiverUseLedgerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverUseLedgerListPanel), { ssr: false })
const RiverUseLedgerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverUseLedgerDetailPanel), { ssr: false })
const AerialManagePanel = dynamic(() => import("./map-layout-deferred").then((m) => m.AerialManagePanel), { ssr: false })
const ShootingRequestPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.ShootingRequestPanel), { ssr: false })
const ShootingRequestDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.ShootingRequestDetailPanel), { ssr: false })
const ShootingRequestFormModal = dynamic(() => import("./map-layout-deferred").then((m) => m.ShootingRequestFormModal), { ssr: false })
const RiverConstructionLedgerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverConstructionLedgerListPanel), { ssr: false })
const RiverConstructionLedgerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverConstructionLedgerDetailPanel), { ssr: false })
const UsageDataAsListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UsageDataAsListPanel), { ssr: false })
const UsageDataAsDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UsageDataAsDetailPanel), { ssr: false })
const RoadRewardListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadRewardListPanel), { ssr: false })
const RoadRewardDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadRewardDetailPanel), { ssr: false })
const UnpaidLandCompensationListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UnpaidLandCompensationListPanel), { ssr: false })
const RoadFrontageBuildingListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadFrontageBuildingListPanel), { ssr: false })
const RoadFrontageBuildingDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadFrontageBuildingDetailPanel), { ssr: false })
const SteepSlopeSafetyListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SteepSlopeSafetyListPanel), { ssr: false })
const SteepSlopeSafetyDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.SteepSlopeSafetyDetailPanel), { ssr: false })
const PublicPropertyPermitListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PublicPropertyPermitListPanel), { ssr: false })
const PublicPropertyPermitDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PublicPropertyPermitDetailPanel), { ssr: false })
const RoadFrontageMarkerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadFrontageMarkerListPanel), { ssr: false })
const RoadFrontageMarkerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RoadFrontageMarkerDetailPanel), { ssr: false })
const OccupationLedgerListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.OccupationLedgerListPanel), { ssr: false })
const OccupationLedgerDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.OccupationLedgerDetailPanel), { ssr: false })
const BuildPublicLandListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.BuildPublicLandListPanel), { ssr: false })
const BuildPublicLandDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.BuildPublicLandDetailPanel), { ssr: false })
const MemoListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.MemoListPanel), { ssr: false })
const MemoDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.MemoDetailPanel), { ssr: false })
const WaterAdminShell = dynamic(() => import("./map-layout-deferred").then((m) => m.WaterAdminShell), { ssr: false })
const WaterComplaintFloat = dynamic(() => import("./map-layout-deferred").then((m) => m.WaterComplaintFloat), { ssr: false })
const PolicyMapListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PolicyMapListPanel), { ssr: false })
const GcpListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.GcpListPanel), { ssr: false })
const GcpDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.GcpDetailPanel), { ssr: false })
const QgisLayerControlPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.QgisLayerControlPanel), { ssr: false })
const UseFeeListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UseFeeListPanel), { ssr: false })
const WtlAdminEmptyShell = dynamic(() => import("./map-layout-deferred").then((m) => m.WtlAdminEmptyShell), { ssr: false })
const WtlConstructionLedgerShell = dynamic(() => import("./map-layout-deferred").then((m) => m.WtlConstructionLedgerShell), { ssr: false })
const UseFeeDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UseFeeDetailPanel), { ssr: false })
const GroundwaterPermitListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.GroundwaterPermitListPanel), { ssr: false })
const GroundwaterPermitDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.GroundwaterPermitDetailPanel), { ssr: false })
const WorksInquiryShell = dynamic(() => import("./map-layout-deferred").then((m) => m.WorksInquiryShell), { ssr: false })
const SmallPublicFacShell = dynamic(() => import("./map-layout-deferred").then((m) => m.SmallPublicFacShell), { ssr: false })
const SmallPublicCandidateShell = dynamic(() => import("./map-layout-deferred").then((m) => m.SmallPublicCandidateShell), { ssr: false })
const SmallPublicInspectionShell = dynamic(() => import("./map-layout-deferred").then((m) => m.SmallPublicInspectionShell), { ssr: false })
const SmallPublicPlanShell = dynamic(() => import("./map-layout-deferred").then((m) => m.SmallPublicPlanShell), { ssr: false })
const WorksRegisterShell = dynamic(() => import("./map-layout-deferred").then((m) => m.WorksRegisterShell), { ssr: false })
const OdorAlertShell = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorAlertShell), { ssr: false })
const OdorAlertPopupHost = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorAlertPopupHost), { ssr: false })
const OdorDashboard2Shell = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorDashboard2Shell), { ssr: false })
const OdorAlertView2Shell = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorAlertView2Shell), { ssr: false })
const OdorAdminV2Host = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorAdminV2Host), { ssr: false })
const OdorReportViewShell = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorReportViewShell), { ssr: false })
const OdorSystemStatusShell = dynamic(() => import("./map-layout-deferred").then((m) => m.OdorSystemStatusShell), { ssr: false })
const FmsLinkageListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.FmsLinkageListPanel), { ssr: false })
const FmsLinkageDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.FmsLinkageDetailPanel), { ssr: false })
const UserAccountProtoPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UserAccountProtoPanel), { ssr: false })
const SystemFeedbackModal = dynamic(() => import("./map-layout-deferred").then((m) => m.SystemFeedbackModal), { ssr: false })
const ResourceAccessDeniedDialog = dynamic(() => import("./map-layout-deferred").then((m) => m.ResourceAccessDeniedDialog), { ssr: false })
const PrivateLandAnalysisRoot = dynamic(() => import("./map-layout-deferred").then((m) => m.PrivateLandAnalysisRoot), { ssr: false })
const PrivateLandAnalysisListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PrivateLandAnalysisListPanel), { ssr: false })
const PrivateLandAnalysisDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PrivateLandAnalysisDetailPanel), { ssr: false })
const UserDataUploadPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.UserDataUploadPanel), { ssr: false })
const MyMapListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.MyMapListPanel), { ssr: false })
const MyMapCreatePanel = dynamic(() => import("./map-layout-deferred").then((m) => m.MyMapCreatePanel), { ssr: false })
const PopulationChangePanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PopulationChangePanel), { ssr: false })
const PopulationChangeDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.PopulationChangeDetailPanel), { ssr: false })
const PopulationChangeDetailOpenSync = dynamic(() => import("./map-layout-deferred").then((m) => m.PopulationChangeDetailOpenSync), { ssr: false })
const PopulationChangeMapLegend = dynamic(() => import("./map-layout-deferred").then((m) => m.PopulationChangeMapLegend), { ssr: false })
const DrawingDisplayControl = dynamic(() => import("./map-layout-deferred").then((m) => m.DrawingDisplayControl), { ssr: false })
const CadastralResurveyListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.CadastralResurveyListPanel), { ssr: false })
const CadastralResurveyDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.CadastralResurveyDetailPanel), { ssr: false })
const LandArchiveListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.LandArchiveListPanel), { ssr: false })
const LandArchiveDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.LandArchiveDetailPanel), { ssr: false })
const IndividualLandPriceListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.IndividualLandPriceListPanel), { ssr: false })
const IndividualLandPriceDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.IndividualLandPriceDetailPanel), { ssr: false })
const RealTransactionPriceListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RealTransactionPriceListPanel), { ssr: false })
const RealTransactionPriceDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RealTransactionPriceDetailPanel), { ssr: false })
const DevelopmentChargeListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.DevelopmentChargeListPanel), { ssr: false })
const DevelopmentChargeDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.DevelopmentChargeDetailPanel), { ssr: false })
const CadastralControlPointListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.CadastralControlPointListPanel), { ssr: false })
const CadastralControlPointDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.CadastralControlPointDetailPanel), { ssr: false })
const RiverIllegalOccupationListPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverIllegalOccupationListPanel), { ssr: false })
const RiverIllegalOccupationDetailPanel = dynamic(() => import("./map-layout-deferred").then((m) => m.RiverIllegalOccupationDetailPanel), { ssr: false })
const SIDEBAR_WIDTH = 65
const SEARCH_BAR_MARGIN = 20
const PARCEL_ANALYSIS_PANEL_DEFAULT_WIDTH = 280
const PARCEL_ANALYSIS_PANEL_MIN_WIDTH = 260
const PARCEL_ANALYSIS_PANEL_MAX_WIDTH = 400
const SMALL_PUBLIC_FAC_OPENED_KEY = "rdcSmallPublicFac"
const WORKS_REGISTER_OPENED_KEY = "worksRegister"
/** 주소/지번 검색창과 같은 위치(px)에 맞출 때 사용. left = SIDEBAR_WIDTH + listPanelWidth + SEARCH_BAR_MARGIN, top = 16 */
export { useSearchBarOffset } from "./searchBarOffsetContext"

const STANDARD_LIST_MIN_WIDTH = 280
const STANDARD_LIST_DEFAULT_WIDTH = STANDARD_LIST_MIN_WIDTH
const STANDARD_LIST_MAX_WIDTH = 900
/** 데이터조회 레이어 목록 — 검색 탭 4개가 한 줄에 들어가는 폭 */
const DATA_QUERY_LIST_DEFAULT_WIDTH = 360

const COMPLAINT_PANEL_DEFAULT_WIDTH = 460
const COMPLAINT_PANEL_MIN_WIDTH = 320
const COMPLAINT_PANEL_MAX_WIDTH = 900

const MEMO_PANEL_DEFAULT_WIDTH = 420
const POLICY_MAP_PANEL_DEFAULT_WIDTH = 380
const POLICY_MAP_PANEL_MIN_WIDTH = 320
const POLICY_MAP_PANEL_MAX_WIDTH = 520
const MEMO_PANEL_MIN_WIDTH = 320
const MEMO_PANEL_MAX_WIDTH = 720
const INTEGRATED_EDITOR_PANEL_DEFAULT_WIDTH = 360
const INTEGRATED_EDITOR_PANEL_MIN_WIDTH = 300
const INTEGRATED_EDITOR_PANEL_MAX_WIDTH = 560

const MAP_3D_DATA_PANEL_DEFAULT_WIDTH = 360
const MAP_3D_DATA_PANEL_MIN_WIDTH = 280
const MAP_3D_DATA_PANEL_MAX_WIDTH = 600

const RIVER_BASIC_PLAN_LIST_DEFAULT_WIDTH = 320
const RIVER_BASIC_PLAN_LIST_MIN_WIDTH = 280
const RIVER_BASIC_PLAN_LIST_MAX_WIDTH = 680

const RIVER_BASIC_PLAN_DETAIL_DEFAULT_WIDTH = 515
const RIVER_BASIC_PLAN_DETAIL_MIN_WIDTH = 360
const RIVER_BASIC_PLAN_DETAIL_MAX_WIDTH = 900

const ROAD_LEDGER_LIST_DEFAULT_WIDTH = 400
const ROAD_LEDGER_LIST_MIN_WIDTH = 300
const ROAD_LEDGER_LIST_MAX_WIDTH = 680

const ROAD_LEDGER_DETAIL_DEFAULT_WIDTH = 460
const ROAD_LEDGER_DETAIL_MIN_WIDTH = 360
const ROAD_LEDGER_DETAIL_MAX_WIDTH = 900

const LOCAL_ROAD_LEDGER_LIST_DEFAULT_WIDTH = 400
const LOCAL_ROAD_LEDGER_LIST_MIN_WIDTH = 300
const LOCAL_ROAD_LEDGER_LIST_MAX_WIDTH = 680

const LOCAL_ROAD_LEDGER_DETAIL_DEFAULT_WIDTH = 460
const LOCAL_ROAD_LEDGER_DETAIL_MIN_WIDTH = 360
const LOCAL_ROAD_LEDGER_DETAIL_MAX_WIDTH = 900

const ROAD_NETWORK_LIST_DEFAULT_WIDTH = 400
const ROAD_NETWORK_LIST_MIN_WIDTH = 300
const ROAD_NETWORK_LIST_MAX_WIDTH = 680

const ROAD_NETWORK_DETAIL_DEFAULT_WIDTH = 420
const ROAD_NETWORK_DETAIL_MIN_WIDTH = 340
const ROAD_NETWORK_DETAIL_MAX_WIDTH = 720

const BIKE_ROAD_LIST_DEFAULT_WIDTH = STANDARD_LIST_DEFAULT_WIDTH
const BIKE_ROAD_LIST_MIN_WIDTH = STANDARD_LIST_MIN_WIDTH
const BIKE_ROAD_LIST_MAX_WIDTH = 680
const BIKE_ROAD_DETAIL_DEFAULT_WIDTH = 980
const BIKE_ROAD_DETAIL_MIN_WIDTH = 800
const BIKE_ROAD_DETAIL_MAX_WIDTH = 1200
const ROAD_LIGHTING_LIST_DEFAULT_WIDTH = 420
const ROAD_LIGHTING_LIST_MIN_WIDTH = 360
const ROAD_LIGHTING_LIST_MAX_WIDTH = 560
const ROAD_LIGHTING_DETAIL_DEFAULT_WIDTH = 520
const ROAD_LIGHTING_DETAIL_MIN_WIDTH = 440
const ROAD_LIGHTING_DETAIL_MAX_WIDTH = 680

const SAFETY_MAP_PANEL_DEFAULT_WIDTH = 360
const SAFETY_MAP_PANEL_MIN_WIDTH = 280
const SAFETY_MAP_PANEL_MAX_WIDTH = 600

const SAFETY_INFO_PANEL_DEFAULT_WIDTH = 720
const SAFETY_INFO_PANEL_MIN_WIDTH = 560
const SAFETY_INFO_PANEL_MAX_WIDTH = 1200

const SAFETY_WATER_PANEL_DEFAULT_WIDTH = 360
const SAFETY_WATER_PANEL_MIN_WIDTH = 280
const SAFETY_WATER_PANEL_MAX_WIDTH = 600

const SAFETY_WATER_STATS_DEFAULT_WIDTH = 460
const SAFETY_WATER_STATS_MIN_WIDTH = 360
const SAFETY_WATER_STATS_MAX_WIDTH = 900

const SAFETY_FAC_PANEL_DEFAULT_WIDTH = 360
const SAFETY_FAC_PANEL_MIN_WIDTH = 280
const SAFETY_FAC_PANEL_MAX_WIDTH = 600
const SAFETY_FAC_DETAIL_DEFAULT_WIDTH = 400
const SAFETY_FAC_DETAIL_MIN_WIDTH = 320
const SAFETY_FAC_DETAIL_MAX_WIDTH = 640

const VILLAGE_PATROL_PANEL_DEFAULT_WIDTH = 910
const VILLAGE_PATROL_PANEL_MIN_WIDTH = 640
const VILLAGE_PATROL_PANEL_MAX_WIDTH = 1320

const RADIATION_SHELTER_PANEL_DEFAULT_WIDTH = 420
const RADIATION_SHELTER_PANEL_MIN_WIDTH = 320
const RADIATION_SHELTER_PANEL_MAX_WIDTH = 720
const RADIATION_SHELTER_DETAIL_DEFAULT_WIDTH = 400
const RADIATION_SHELTER_DETAIL_MIN_WIDTH = 320
const RADIATION_SHELTER_DETAIL_MAX_WIDTH = 640

const WATER_PLAY_SIGN_PANEL_DEFAULT_WIDTH = 560
const WATER_PLAY_SIGN_PANEL_MIN_WIDTH = 360
const WATER_PLAY_SIGN_PANEL_MAX_WIDTH = 900
const WATER_PLAY_SIGN_DETAIL_DEFAULT_WIDTH = 400
const WATER_PLAY_SIGN_DETAIL_MIN_WIDTH = 320
const WATER_PLAY_SIGN_DETAIL_MAX_WIDTH = 640

const SAFETY_HOSPITAL_BED_PANEL_DEFAULT_WIDTH = 420
const SAFETY_HOSPITAL_BED_PANEL_MIN_WIDTH = 320
const SAFETY_HOSPITAL_BED_PANEL_MAX_WIDTH = 720

const JSJ_RESERVOIR_PANEL_DEFAULT_WIDTH = 420
const JSJ_RESERVOIR_PANEL_MIN_WIDTH = 320
const JSJ_RESERVOIR_PANEL_MAX_WIDTH = 720

const ROAD_DOC_PANEL_DEFAULT_WIDTH = 380
const ROAD_DOC_PANEL_MIN_WIDTH = 280
const ROAD_DOC_PANEL_MAX_WIDTH = 640

const ROAD_DOC_HANDBOOK_PANEL_DEFAULT_WIDTH = 720
const ROAD_DOC_HANDBOOK_PANEL_MIN_WIDTH = 560
const ROAD_DOC_HANDBOOK_PANEL_MAX_WIDTH = 960

const ROAD_WORK_HANDBOOK_DETAIL_DEFAULT_WIDTH = 420
const ROAD_WORK_HANDBOOK_DETAIL_MIN_WIDTH = 400
const ROAD_WORK_HANDBOOK_DETAIL_MAX_WIDTH = 960

const ROAD_WORK_HANDBOOK_REF_DETAIL_DEFAULT_WIDTH = 400
const ROAD_WORK_HANDBOOK_REF_DETAIL_MIN_WIDTH = 320
const ROAD_WORK_HANDBOOK_REF_DETAIL_MAX_WIDTH = 640

const ROAD_CCTV_PANEL_DEFAULT_WIDTH = 380
const ROAD_CCTV_PANEL_MIN_WIDTH = 300
const ROAD_CCTV_PANEL_MAX_WIDTH = 560

const ROAD_INFRA_PANEL_DEFAULT_WIDTH = DATA_QUERY_LIST_DEFAULT_WIDTH
const ROAD_INFRA_PANEL_MIN_WIDTH = STANDARD_LIST_MIN_WIDTH
const ROAD_INFRA_PANEL_MAX_WIDTH = STANDARD_LIST_MAX_WIDTH

const ROAD_USE_LEDGER_PANEL_DEFAULT_WIDTH = 700
const ROAD_USE_LEDGER_PANEL_MIN_WIDTH = 520
const ROAD_USE_LEDGER_PANEL_MAX_WIDTH = 960

const ROAD_USE_LEDGER_DETAIL_DEFAULT_WIDTH = 400
const ROAD_USE_LEDGER_DETAIL_MIN_WIDTH = 320
const ROAD_USE_LEDGER_DETAIL_MAX_WIDTH = 640

const BUILD_PUBLIC_LAND_PANEL_DEFAULT_WIDTH = ROAD_USE_LEDGER_PANEL_DEFAULT_WIDTH
const BUILD_PUBLIC_LAND_PANEL_MIN_WIDTH = ROAD_USE_LEDGER_PANEL_MIN_WIDTH
const BUILD_PUBLIC_LAND_PANEL_MAX_WIDTH = ROAD_USE_LEDGER_PANEL_MAX_WIDTH
const BUILD_PUBLIC_LAND_DETAIL_DEFAULT_WIDTH = ROAD_USE_LEDGER_DETAIL_DEFAULT_WIDTH
const BUILD_PUBLIC_LAND_DETAIL_MIN_WIDTH = ROAD_USE_LEDGER_DETAIL_MIN_WIDTH
const BUILD_PUBLIC_LAND_DETAIL_MAX_WIDTH = ROAD_USE_LEDGER_DETAIL_MAX_WIDTH

const LAYER_DATA_PANEL_DEFAULT_WIDTH = 450
const LAYER_DATA_PANEL_MIN_WIDTH = 360
const LAYER_DATA_PANEL_MAX_WIDTH = 900

const STANDARD_LIST_OPENED_KEY = "standardList"
const LIST_VIEW_OPENED_KEY = "listView"
const COMPLAINT_OPENED_KEY = "complaintManagement"
/** 상하수도 통합 민원관리 (구 통합UI) — serviceList ser_eng: complaintCommon */
const COMPLAINT_COMMON_OPENED_KEY = "complaintCommon"
const MEMO_OPENED_KEY = "memoManagement"
const POLICY_MAP_OPENED_KEY = "policyMap"
const INTEGRATED_EDITOR_OPENED_KEY = "integratedEditor"
const MAP_3D_DATA_OPENED_KEY = "map3dData"
const RIVER_BASIC_PLAN_OPENED_KEY = "riverBasicPlan"
const ROAD_LEDGER_OPENED_KEY = "roadLedger"
const ROAD_NETWORK_OPENED_KEY = "roadNetwork"
const BIKE_ROAD_OPENED_KEY = "bikeRoad"
const ROAD_LIGHTING_OPENED_KEY = "roadLighting"
const SAFETY_MAP_OPENED_KEY = "safetyMap"
const SAFETY_INFO_OPENED_KEY = "safetyInfo"
const SAFETY_WATER_OPENED_KEY = "safetyWater"
const WATER_PLAY_SIGN_OPENED_KEY = "waterPlaySign"
const SAFETY_FAC_OPENED_KEY = "safetyFac"
const RADIATION_SHELTER_OPENED_KEY = "radiationShelter"
const VILLAGE_PATROL_OPENED_KEY = "villagePatrol"
const SAFETY_HOSPITAL_BED_OPENED_KEY = "safetyBedState"
/** serviceList `ser_eng`: jsjWaterLevel — 저수지 수위(saftyJsj) */
const JSJ_WATER_LEVEL_OPENED_KEY = "jsjWaterLevel"
const ROAD_DOC_OPENED_KEY = "roadDoc"
const ROAD_WORK_HANDBOOK_OPENED_KEY = "roadWorkHandbook"
const ROAD_CCTV_OPENED_KEY = "roadCCTV"
const ROAD_INFRA_OPENED_KEY = "roadInfra"
const ROAD_USE_LEDGER_OPENED_KEY = "roadUseLedger"
const BUILD_PUBLIC_LAND_OPENED_KEY = "buildPublicLand"
const RIVER_USE_LEDGER_OPENED_KEY = "riverUseLedger"
const AERIAL_VIEW_OPENED_KEY = "aerialView"
/** 레거시 통합 키 — UAV는 종류별 키 사용 */
const AERIAL_MANAGE_OPENED_KEY = "aerialManage"
const AERIAL_ORTHO_OPENED_KEY = "aerialOrtho"
const AERIAL_DRONE_OPENED_KEY = "aerialDrone"
const AERIAL_PANORAMA_OPENED_KEY = "aerialPanorama"
const AERIAL_SATELLITE_OPENED_KEY = "aerialSatellite"
const AERIAL_MANAGE_KIND_KEYS = [
  AERIAL_MANAGE_OPENED_KEY,
  AERIAL_ORTHO_OPENED_KEY,
  AERIAL_DRONE_OPENED_KEY,
  AERIAL_PANORAMA_OPENED_KEY,
  AERIAL_SATELLITE_OPENED_KEY,
] as const
const SHOOTING_REQUEST_OPENED_KEY = "shootingRequest"
const SHOOTING_APPROVAL_OPENED_KEY = "shootingApproval"
const SHOOTING_PANEL_KEYS = [SHOOTING_REQUEST_OPENED_KEY, SHOOTING_APPROVAL_OPENED_KEY] as const
const USAGE_DATA_AS_OPENED_KEY = "usageDataAs"
// 점용대장(프) 더미 — 대장↔점사용료 실연동 전까지 비활성
// const USE_LEDGER_PROTO_OPENED_KEY = "useLedgerProto"
// const USE_LEDGER_PROTO_PANEL_DEFAULT_WIDTH = 466
// const USE_LEDGER_PROTO_PANEL_MIN_WIDTH = 466
// const USE_LEDGER_PROTO_PANEL_MAX_WIDTH = 960
// const USE_LEDGER_PROTO_DETAIL_DEFAULT_WIDTH = 340
// const USE_LEDGER_PROTO_DETAIL_MIN_WIDTH = 340
// const USE_LEDGER_PROTO_DETAIL_MAX_WIDTH = 480
/** 레거시 opened=useFee → waterNglFeeList 로 취급 (findOpenedUseFeeSerEng) */
/** 점용상세(343)와 동일 기준 */
const USE_FEE_DETAIL_DEFAULT_WIDTH = 343
const USE_FEE_DETAIL_MIN_WIDTH = 343
const USE_FEE_DETAIL_MAX_WIDTH = 480
/** 하천점용 목록(466)과 동일 기준 */
const USE_FEE_PANEL_DEFAULT_WIDTH = 540
const USE_FEE_PANEL_MIN_WIDTH = 540
const USE_FEE_PANEL_MAX_WIDTH = 960

/** serviceList.ser_eng / systemList 메뉴 키와 동일 */
const GROUNDWATER_PERMIT_OPENED_KEY = "underWaterUse"
const GROUNDWATER_PERMIT_PANEL_DEFAULT_WIDTH = 720
const GROUNDWATER_PERMIT_PANEL_MIN_WIDTH = 560
const GROUNDWATER_PERMIT_PANEL_MAX_WIDTH = 960
const GROUNDWATER_PERMIT_DETAIL_DEFAULT_WIDTH = 400
const GROUNDWATER_PERMIT_DETAIL_MIN_WIDTH = 320
const GROUNDWATER_PERMIT_DETAIL_MAX_WIDTH = 640

/** 안전점검 — ser_eng roadFMS. 목록 최소=기본 440 */
const FMS_PANEL_MIN_WIDTH = 440
const FMS_PANEL_DEFAULT_WIDTH = FMS_PANEL_MIN_WIDTH
const FMS_PANEL_MAX_WIDTH = 800
const FMS_DETAIL_DEFAULT_WIDTH = 445
const FMS_DETAIL_MIN_WIDTH = 380
const FMS_DETAIL_MAX_WIDTH = 500

/** 사유지분석 — ser_eng privateLandAnalysis */
const PRIVATE_LAND_ANALYSIS_OPENED_KEY = "privateLandAnalysis"
const PRIVATE_LAND_ANALYSIS_PANEL_DEFAULT_WIDTH = 380
const PRIVATE_LAND_ANALYSIS_PANEL_MIN_WIDTH = 320
const PRIVATE_LAND_ANALYSIS_PANEL_MAX_WIDTH = 640
const PRIVATE_LAND_ANALYSIS_DETAIL_DEFAULT_WIDTH = 375
const PRIVATE_LAND_ANALYSIS_DETAIL_MIN_WIDTH = 340
const PRIVATE_LAND_ANALYSIS_DETAIL_MAX_WIDTH = 640

const RIVER_USE_LEDGER_PANEL_DEFAULT_WIDTH = 660
const RIVER_USE_LEDGER_PANEL_MIN_WIDTH = 480
const RIVER_USE_LEDGER_PANEL_MAX_WIDTH = 960
const RIVER_USE_LEDGER_DETAIL_DEFAULT_WIDTH = 400
const RIVER_USE_LEDGER_DETAIL_MIN_WIDTH = 320
const RIVER_USE_LEDGER_DETAIL_MAX_WIDTH = 640
/** 드론·사진동영상·항공뷰·항공·승인관리·GCP 목록 고정 */
const MEDIA_LIST_PANEL_WIDTH = 380
/** 작업단위·승인·GCP 등 상세 고정 */
const MEDIA_DETAIL_PANEL_WIDTH = 420
/** 사진·동영상 파일 상세(오른쪽) 고정 */
const MEDIA_FILE_DETAIL_PANEL_WIDTH = 480
const AERIAL_MANAGE_PANEL_DEFAULT_WIDTH = MEDIA_LIST_PANEL_WIDTH
const AERIAL_MANAGE_PANEL_MIN_WIDTH = MEDIA_LIST_PANEL_WIDTH
/** 목록(380)+작업단위상세(420)+파일상세(480) */
const AERIAL_MANAGE_PANEL_MAX_WIDTH =
  MEDIA_LIST_PANEL_WIDTH + MEDIA_DETAIL_PANEL_WIDTH + MEDIA_FILE_DETAIL_PANEL_WIDTH + 8
const SHOOTING_REQUEST_PANEL_DEFAULT_WIDTH = MEDIA_LIST_PANEL_WIDTH
const SHOOTING_REQUEST_PANEL_MIN_WIDTH = MEDIA_LIST_PANEL_WIDTH
const SHOOTING_REQUEST_PANEL_MAX_WIDTH = MEDIA_LIST_PANEL_WIDTH
const SHOOTING_REQUEST_DETAIL_DEFAULT_WIDTH = MEDIA_DETAIL_PANEL_WIDTH
const SHOOTING_REQUEST_DETAIL_MIN_WIDTH = MEDIA_DETAIL_PANEL_WIDTH
const SHOOTING_REQUEST_DETAIL_MAX_WIDTH = MEDIA_DETAIL_PANEL_WIDTH
const RIVER_CONSTRUCTION_LEDGER_PANEL_DEFAULT_WIDTH = 560
const RIVER_CONSTRUCTION_LEDGER_PANEL_MIN_WIDTH = 420
const RIVER_CONSTRUCTION_LEDGER_PANEL_MAX_WIDTH = 900
const RIVER_CONSTRUCTION_LEDGER_DETAIL_DEFAULT_WIDTH = 400
const RIVER_CONSTRUCTION_LEDGER_DETAIL_MIN_WIDTH = 320
const RIVER_CONSTRUCTION_LEDGER_DETAIL_MAX_WIDTH = 640

const USAGE_DATA_AS_PANEL_DEFAULT_WIDTH = 612
const USAGE_DATA_AS_PANEL_MIN_WIDTH = 612
const USAGE_DATA_AS_PANEL_MAX_WIDTH = 960
const USAGE_DATA_AS_DETAIL_DEFAULT_WIDTH = 400
const USAGE_DATA_AS_DETAIL_MIN_WIDTH = 320
const USAGE_DATA_AS_DETAIL_MAX_WIDTH = 640

/** 목록 열이 가로 스크롤 없이 보이는 폭. 더 줄이면 목록이 가로로 밀린다 */
const OCCUPATION_LEDGER_PANEL_DEFAULT_WIDTH = 540
const OCCUPATION_LEDGER_PANEL_MIN_WIDTH = 440
const OCCUPATION_LEDGER_PANEL_MAX_WIDTH = 960
/** 사용허가 상세와 같은 기본 폭. 두 칸 표의 기간 글자가 한 줄로 보이게 */
const OCCUPATION_LEDGER_DETAIL_DEFAULT_WIDTH = 480
const OCCUPATION_LEDGER_DETAIL_MIN_WIDTH = 320
const OCCUPATION_LEDGER_DETAIL_MAX_WIDTH = 640

/** serviceList `ser_eng`: roadReward — 보상편입용지 */
const ROAD_REWARD_OPENED_KEY = "roadReward"
const ROAD_REWARD_PANEL_DEFAULT_WIDTH = 320
const ROAD_REWARD_PANEL_MIN_WIDTH = 260
const ROAD_REWARD_PANEL_MAX_WIDTH = 480
const ROAD_REWARD_DETAIL_DEFAULT_WIDTH = 480
const ROAD_REWARD_DETAIL_MIN_WIDTH = 380
const ROAD_REWARD_DETAIL_MAX_WIDTH = 720

/** serviceList `ser_eng`: unpaidLandCompensation — 미지급용지(gsan_mgbs_as) */
const UNPAID_LAND_COMPENSATION_OPENED_KEY = "unpaidLandCompensation"
/** 표 전체 폭(1144px)+세로 스크롤바가 가로 스크롤 없이 보이도록 — 맨 끝 삭제 열이 가려지지 않게 */
const UNPAID_LAND_COMPENSATION_PANEL_DEFAULT_WIDTH = 1180
const UNPAID_LAND_COMPENSATION_PANEL_MIN_WIDTH = 800
const UNPAID_LAND_COMPENSATION_PANEL_MAX_WIDTH = 1400

/** serviceList `ser_eng`: roadFrontageBuilding — 접도구역 건축물 관리대장(목업) */
const ROAD_FRONTAGE_BUILDING_OPENED_KEY = "roadFrontageBuilding"
const ROAD_FRONTAGE_BUILDING_PANEL_DEFAULT_WIDTH = 420
const ROAD_FRONTAGE_BUILDING_PANEL_MIN_WIDTH = 360
const ROAD_FRONTAGE_BUILDING_PANEL_MAX_WIDTH = 640
const ROAD_FRONTAGE_BUILDING_DETAIL_DEFAULT_WIDTH = 800
const ROAD_FRONTAGE_BUILDING_DETAIL_MIN_WIDTH = 640
const ROAD_FRONTAGE_BUILDING_DETAIL_MAX_WIDTH = 980

/** serviceList `ser_eng`: roadFrontageMarker — 접도구역 표주 관리대장 */
const ROAD_FRONTAGE_MARKER_OPENED_KEY = "roadFrontageMarker"
const ROAD_FRONTAGE_MARKER_PANEL_DEFAULT_WIDTH = 320
const ROAD_FRONTAGE_MARKER_PANEL_MIN_WIDTH = 260
const ROAD_FRONTAGE_MARKER_PANEL_MAX_WIDTH = 480
const ROAD_FRONTAGE_MARKER_DETAIL_DEFAULT_WIDTH = 570
const ROAD_FRONTAGE_MARKER_DETAIL_MIN_WIDTH = 460
const ROAD_FRONTAGE_MARKER_DETAIL_MAX_WIDTH = 780

function MapLayoutContent({
  children,
  indexLogoSrc,
  projectName = "",
}: {
  children: React.ReactNode
  indexLogoSrc: string
  projectName?: string
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const shootingUiEnabled = useShootingRequestUiEnabled()
  const mapContext = useMapContext()
  useUserLayerStyleSync()
  /** Provider `value`는 매 렌더 새 객체 — effect deps에 `mapContext` 넣으면 visibleLayerNames만 바뀌어도 재실행됨 */
  const mapInstanceRef = mapContext?.mapInstanceRef
  const setMapPaddingLeft = mapContext?.setMapPaddingLeft
  const applyMapViewPaddingRef = mapContext?.applyMapViewPaddingRef
  const mapPaddingBottomRef = mapContext?.mapPaddingBottomRef
  const mapViewPaddingOverrideRef = mapContext?.mapViewPaddingOverrideRef
  const mapSplitSecondaryKind = mapContext?.mapSplitSecondaryKind
  const setRiverBasicPlanPanelOpen = mapContext?.setRiverBasicPlanPanelOpen
  const setRiverBasicPlanSelectedRiver = mapContext?.setRiverBasicPlanSelectedRiver
  const setUsageDataAsPanelOpen = mapContext?.setUsageDataAsPanelOpen
  const setOccupationLedgerPanelOpen = mapContext?.setOccupationLedgerPanelOpen
  const setUseFeePanelOpen = mapContext?.setUseFeePanelOpen
  const setRoadLedgerPanelOpen = mapContext?.setRoadLedgerPanelOpen
  const setRoadDefaultViewActive = mapContext?.setRoadDefaultViewActive
  const setRiverDefaultViewActive = mapContext?.setRiverDefaultViewActive
  const setBuildDefaultViewActive = mapContext?.setBuildDefaultViewActive
  const setSystemDefaultLayersActive = mapContext?.setSystemDefaultLayersActive
  const setSystemDefaultLayersKind = mapContext?.setSystemDefaultLayersKind
  const setSystemDefaultLayersOn = mapContext?.setSystemDefaultLayersOn
  const setRoadLedgerIdentifyRow = mapContext?.setRoadLedgerIdentifyRow
  const setRoadLedgerFacilityModal = mapContext?.setRoadLedgerFacilityModal
  const setLocalRoadLedgerPanelOpen = mapContext?.setLocalRoadLedgerPanelOpen
  const setLocalRoadLedgerIdentifyRow = mapContext?.setLocalRoadLedgerIdentifyRow
  const setLocalRoadLedgerFacilityModal = mapContext?.setLocalRoadLedgerFacilityModal
  const setRoadNetworkSelectedId = mapContext?.setRoadNetworkSelectedId
  const setRoadNetworkPanelOpen = mapContext?.setRoadNetworkPanelOpen
  const setRoadNetworkOverlayRows = mapContext?.setRoadNetworkOverlayRows
  const setSpatialDrawRequest = mapContext?.setSpatialDrawRequest
  const setRoadNetworkPointPickActive = mapContext?.setRoadNetworkPointPickActive
  const setRoadNetworkDraftSitePoint = mapContext?.setRoadNetworkDraftSitePoint
  const setRoadNetworkSitePointKind = mapContext?.setRoadNetworkSitePointKind
  const setRoadNetworkEndpointMarkers = mapContext?.setRoadNetworkEndpointMarkers
  const setRoadNetworkFocusedSitePointKey = mapContext?.setRoadNetworkFocusedSitePointKey
  const setRoadFrontageMarkerPanelOpen = mapContext?.setRoadFrontageMarkerPanelOpen
  const setRoadFrontageBuildingPanelOpen = mapContext?.setRoadFrontageBuildingPanelOpen
  const setSteepSlopeSafetyPanelOpen = mapContext?.setSteepSlopeSafetyPanelOpen
  const setRiverIllegalOccupationPanelOpen = mapContext?.setRiverIllegalOccupationPanelOpen
  const setRoadFrontageMarkerPointPickActive = mapContext?.setRoadFrontageMarkerPointPickActive
  const setRoadFrontageMarkerDraftPoint = mapContext?.setRoadFrontageMarkerDraftPoint
  const setRiverConstructionLedgerSelectedId = mapContext?.setRiverConstructionLedgerSelectedId
  const setRiverConstructionLedgerRows = mapContext?.setRiverConstructionLedgerRows
  const setRiverConstructionLedgerPanelOpen = mapContext?.setRiverConstructionLedgerPanelOpen
  const setRiverConstructionLedgerOverlayRows = mapContext?.setRiverConstructionLedgerOverlayRows
  const setRiverConstructionLedgerSelectedRiver = mapContext?.setRiverConstructionLedgerSelectedRiver
  const setRiverConstructionLedgerRiverFocus = mapContext?.setRiverConstructionLedgerRiverFocus
  const setRiverConstructionLedgerGeomEditingId =
    mapContext?.setRiverConstructionLedgerGeomEditingId
  const setFmsLinkagePanelOpen = mapContext?.setFmsLinkagePanelOpen
  const setFmsLinkageOverlayRows = mapContext?.setFmsLinkageOverlayRows
  const setFmsLinkageSelectedId = mapContext?.setFmsLinkageSelectedId
  const fmsLinkageDetailId = mapContext?.fmsLinkageSelectedId ?? null
  const setRoadCctvPanelOpen = mapContext?.setRoadCctvPanelOpen
  const setSafetyFacPanelOpen = mapContext?.setSafetyFacPanelOpen
  const setComplaintPanelOpen = mapContext?.setComplaintPanelOpen
  const setMemoPanelOpen = mapContext?.setMemoPanelOpen
  const setGroundwaterPermitPanelOpen = mapContext?.setGroundwaterPermitPanelOpen
  const setRoadRewardPanelOpen = mapContext?.setRoadRewardPanelOpen
  const setRoadCctvOverlay = mapContext?.setRoadCctvOverlay
  const setRoadCctvUnderlayMode = mapContext?.setRoadCctvUnderlayMode
  const setRoadCctvExtentWgs84 = mapContext?.setRoadCctvExtentWgs84
  const setVisibleLayerNames = mapContext?.setVisibleLayerNames
  const setIdentifyResultList = mapContext?.setIdentifyResultList
  const setIdentifySelectedRow = mapContext?.setIdentifySelectedRow
  const setDataQueryMapPick = mapContext?.setDataQueryMapPick
  const setSafetyMapLayerVisibility = mapContext?.setSafetyMapLayerVisibility
  const setSpatialFilterWkt = mapContext?.setSpatialFilterWkt
  const setSpatialFilteredLayerNames = mapContext?.setSpatialFilteredLayerNames
  const setServiceWmsCqlByLayer = mapContext?.setServiceWmsCqlByLayer
  /** 색인도 식별 시 하천·탭을 동기 갱신 (상세 패널 effect보다 먼저 반영되도록 ref에 등록) */
  if (mapContext?.applyRiverBasicPlanMapPickRef) {
    mapContext.applyRiverBasicPlanMapPickRef.current = (pick) => {
      setRiverPlanTab(pick.tab)
      if (riverBasicPlanListAxis == null) setRiverBasicPlanListAxis("byRiver")
      setRiverBasicPlanPreferredPlan(null)
      setSelectedRiverName(pick.riverName)
    }
  }
  const rawOpened = searchParams.get("opened")?.split(",").filter(Boolean) || []
  const handbookDeeplink = rawOpened.includes(ROAD_WORK_HANDBOOK_OPENED_KEY)
  const openedWindows = rawOpened.map(normalizeOpenedToken)
  const systemKeyFromUrl = searchParams.get("system") ?? ""
  const serviceMenuKey = useMemo(
    () => openedWindows.find((w) => w !== LIST_VIEW_OPENED_KEY && w !== "layerSetting") ?? "",
    [rawOpened.join(",")]
  )

  const dataTableFromUrl = searchParams.get("dataTable") ?? ""
  const dataKeyFromUrl = searchParams.get("dataKey") ?? ""

  const layerListVisible = openedWindows.includes(STANDARD_LIST_OPENED_KEY)
  const dataPanelOpened = openedWindows.includes(LIST_VIEW_OPENED_KEY)
  const layerDataPanelOpen = dataPanelOpened && dataTableFromUrl !== ""

  const complaintCommonUi = openedWindows.includes(COMPLAINT_COMMON_OPENED_KEY)
  const complaintManagementOpen =
    openedWindows.includes(COMPLAINT_OPENED_KEY) || complaintCommonUi
  const memoManagementOpen = openedWindows.includes(MEMO_OPENED_KEY)
  const integratedEditorOpen = openedWindows.includes(INTEGRATED_EDITOR_OPENED_KEY)
  const waterAdminMenu = findOpenedWaterAdminMenu(openedWindows)
  const waterAdminOpen = waterAdminMenu != null
  const policyMapOpen = openedWindows.includes(POLICY_MAP_OPENED_KEY)
  const gcpOpen = openedWindows.includes(GCP_OPENED_KEY)
  const qgisLayerControlOpen = openedWindows.includes(QGIS_LAYER_CONTROL_OPENED_KEY)
  const map3dDataOpen = openedWindows.includes(MAP_3D_DATA_OPENED_KEY)
  const riverBasicPlanOpen = openedWindows.includes(RIVER_BASIC_PLAN_OPENED_KEY)
  const roadLedgerOpen = openedWindows.includes(ROAD_LEDGER_OPENED_KEY)
  const localRoadLedgerOpen = openedWindows.includes(LOCAL_ROAD_LEDGER_OPENED_KEY)
  const localRoadLedgerDetailOpen =
    localRoadLedgerOpen && Boolean(mapContext?.localRoadLedgerIdentifyRow)
  const roadNetworkOpen = openedWindows.includes(ROAD_NETWORK_OPENED_KEY)
  const roadNetworkSourceMode = useRoadNetworkSourceMode()
  const systemDefaultLayersActive = useSystemDefaultLayers({
    systemKey: systemKeyFromUrl,
    serviceMenuKey,
    setVisibleLayerNames,
    setSystemDefaultLayersActive,
    setSystemDefaultLayersKind,
    setRoadDefaultViewActive,
    setRiverDefaultViewActive,
    setBuildDefaultViewActive,
    layersOn: mapContext?.systemDefaultLayersOn ?? true,
    setLayersOn: setSystemDefaultLayersOn,
  })
  const systemDefaultLayersOn = mapContext?.systemDefaultLayersOn ?? true
  /** 메뉴 닫힌 뒤 기본 묶음 복원 — 통합/레거시 실제 모드 유지 */
  const roadNetworkDefaultMode = roadNetworkSourceMode ?? "legacy"
  const roadDefaultViewActive =
    systemDefaultLayersActive &&
    systemDefaultLayersOn &&
    systemKeyFromUrl.trim() === "road"
  const riverDefaultViewActive =
    systemDefaultLayersActive &&
    systemDefaultLayersOn &&
    systemKeyFromUrl.trim() === "river"
  const buildDefaultViewActive =
    systemDefaultLayersActive &&
    systemDefaultLayersOn &&
    systemKeyFromUrl.trim() === "build"
  useRoadDefaultNetworkPick(roadDefaultViewActive)

  /** 검색바에서 기본 묶음 끄면 도로 상세·강조도 닫음 */
  useEffect(() => {
    if (systemDefaultLayersOn) return
    if (systemKeyFromUrl.trim() !== "road") return
    setRoadLedgerIdentifyRow?.(null)
    setRoadLedgerFacilityModal?.(null)
    setRoadNetworkSelectedId?.(null)
    setRoadNetworkOverlayRows?.([])
  }, [
    systemDefaultLayersOn,
    systemKeyFromUrl,
    setRoadLedgerIdentifyRow,
    setRoadLedgerFacilityModal,
    setRoadNetworkSelectedId,
    setRoadNetworkOverlayRows,
  ])

  const roadLedgerDetailOpen =
    Boolean(mapContext?.roadLedgerIdentifyRow) &&
    (roadLedgerOpen || roadDefaultViewActive)
  const roadNetworkDetailOpen =
    Boolean(mapContext?.roadNetworkSelectedId) &&
    (roadNetworkOpen || roadDefaultViewActive)
  const roadNetworkSelectedRow =
    mapContext?.roadNetworkRows?.find((r) => r.id === mapContext?.roadNetworkSelectedId) ??
    mapContext?.roadNetworkOverlayRows?.find(
      (r) => r.id === mapContext?.roadNetworkSelectedId
    ) ??
    null
  const bikeRoadOpen = openedWindows.includes(BIKE_ROAD_OPENED_KEY)
  const roadLightingOpen = openedWindows.includes(ROAD_LIGHTING_OPENED_KEY)
  const safetyMapOpen = openedWindows.includes(SAFETY_MAP_OPENED_KEY)
  const safetyInfoOpen = openedWindows.includes(SAFETY_INFO_OPENED_KEY)
  const safetyWaterOpen = openedWindows.includes(SAFETY_WATER_OPENED_KEY)
  const waterPlaySignOpen = openedWindows.includes(WATER_PLAY_SIGN_OPENED_KEY)
  const safetyFacOpen = openedWindows.includes(SAFETY_FAC_OPENED_KEY)
  const radiationShelterOpen = openedWindows.includes(RADIATION_SHELTER_OPENED_KEY)
  const villagePatrolOpen = openedWindows.includes(VILLAGE_PATROL_OPENED_KEY)
  const safetyHospitalBedOpen = openedWindows.includes(SAFETY_HOSPITAL_BED_OPENED_KEY)
  const jsjWaterLevelOpen = openedWindows.includes(JSJ_WATER_LEVEL_OPENED_KEY)
  const roadDocOpen = openedWindows.includes(ROAD_DOC_OPENED_KEY)
  const roadCctvOpen = openedWindows.includes(ROAD_CCTV_OPENED_KEY)
  const roadInfraOpen = openedWindows.includes(ROAD_INFRA_OPENED_KEY)
  const parcelAnalysisOpen = openedWindows.includes(PARCEL_ANALYSIS_OPENED_KEY)
  const { sidePanelOpen: parcelAnalysisSidePanelOpen } = useParcelAnalysis()
  const changeHistoryOpen = openedWindows.includes(CHANGE_HISTORY_OPENED_KEY)
  const { sidePanelOpen: changeHistorySidePanelOpen } = useChangeHistory()
  const buildPublicLandOpen = openedWindows.includes(BUILD_PUBLIC_LAND_OPENED_KEY)
  const roadUseLedgerOpen = openedWindows.includes(ROAD_USE_LEDGER_OPENED_KEY)
  const riverUseLedgerOpen = openedWindows.includes(RIVER_USE_LEDGER_OPENED_KEY)
  const aerialManageOpenedKey =
    AERIAL_MANAGE_KIND_KEYS.find((k) => openedWindows.includes(k)) ?? null
  const aerialManageOpen = aerialManageOpenedKey != null
  /** 조회 시스템에서는 같은 메뉴를 조회전용으로 연다 */
  const aerialMediaViewOnly =
    isUavFamilySystemKey(systemKeyFromUrl) && !isUavAdminSystemKey(systemKeyFromUrl)
  const aerialManageKind: AerialKind | undefined =
    aerialManageOpenedKey === AERIAL_ORTHO_OPENED_KEY
      ? "ortho"
      : aerialManageOpenedKey === AERIAL_DRONE_OPENED_KEY
        ? "drone"
        : aerialManageOpenedKey === AERIAL_PANORAMA_OPENED_KEY
          ? "panorama"
          : aerialManageOpenedKey === AERIAL_SATELLITE_OPENED_KEY
            ? "satellite"
            : undefined
  const shootingApprovalOpen =
    shootingUiEnabled &&
    isUavAdminSystemKey(systemKeyFromUrl) &&
    openedWindows.includes(SHOOTING_APPROVAL_OPENED_KEY)
  const shootingRequestOpen =
    shootingUiEnabled &&
    isUavFamilySystemKey(systemKeyFromUrl) &&
    openedWindows.includes(SHOOTING_REQUEST_OPENED_KEY)
  /** 촬영요청·승인 모두 동일 목록 패널 (모드만 mine / approval) */
  const shootingListOpen = shootingApprovalOpen || shootingRequestOpen
  const shootingPanelOpen = shootingListOpen
  const [shootingRequestDetailId, setShootingRequestDetailId] = useState<string | null>(null)
  const [shootingRequestListMode, setShootingRequestListMode] = useState<'mine' | 'approval'>('mine')
  /** 내 정보 → 촬영요청 목록에서 연 신청서 모달 id (사이드 패널 아님) */
  const [myInfoShootingModalId, setMyInfoShootingModalId] = useState<string | null>(null)
  const shootingRequestDetailOpen =
    shootingPanelOpen &&
    Boolean(shootingRequestDetailId) &&
    shootingRequestDetailId !== SHOOTING_REQUEST_NEW_ID
  /** 하천 공사대장은 기존 패널. 상·하수 공사대장은 사업목록 화면 */
  const consLedgerKind = consLedgerKindFromOpened(openedWindows)
  const consLedgerSerEng = getConsLedgerVariant(consLedgerKind).serEng
  const riverLedgerPanelOpen = consLedgerKind === "river"
  const waterSewerLedgerOpen = consLedgerKind === "wtl" || consLedgerKind === "swl"
  const riverConstructionLedgerOpen = consLedgerKind != null
  const riverConstructionLedgerSelectedId = mapContext?.riverConstructionLedgerSelectedId ?? null
  const riverConstructionLedgerIsCreate =
    Boolean(riverConstructionLedgerSelectedId) &&
    isNewRiverConstructionLedgerRow({ id: riverConstructionLedgerSelectedId ?? "" })
  const riverConstructionLedgerSelectedRow =
    mapContext?.riverConstructionLedgerRows?.find(
      (r) => r.id === riverConstructionLedgerSelectedId
    ) ?? (riverConstructionLedgerIsCreate ? createEmptyRiverConstructionLedgerRow() : null)
  const riverConstructionLedgerDetailOpen =
    riverLedgerPanelOpen && Boolean(riverConstructionLedgerSelectedRow)
  const usageDataAsOpen = openedWindows.includes(USAGE_DATA_AS_OPENED_KEY)
  const occupationLedgerSerEng = findOpenedOccupationLedgerSerEng(openedWindows)
  const occupationLedgerOpen = Boolean(occupationLedgerSerEng)
  const roadRewardOpen = openedWindows.includes(ROAD_REWARD_OPENED_KEY)
  const unpaidLandCompensationOpen = openedWindows.includes(UNPAID_LAND_COMPENSATION_OPENED_KEY)
  const roadFrontageBuildingOpen = openedWindows.includes(ROAD_FRONTAGE_BUILDING_OPENED_KEY)
  const steepSlopeSafetyOpen = openedWindows.includes(STEEP_SLOPE_SAFETY_OPENED_KEY)
  const publicPropertyPermitOpen = openedWindows.includes(PUBLIC_PROPERTY_PERMIT_OPENED_KEY)
  const roadFrontageMarkerOpen = openedWindows.includes(ROAD_FRONTAGE_MARKER_OPENED_KEY)
  const useFeeSerEng = findOpenedUseFeeSerEng(openedWindows)
  const useFeeOpen = Boolean(useFeeSerEng)
  const groundwaterPermitOpen = openedWindows.includes(GROUNDWATER_PERMIT_OPENED_KEY)
  const worksInquirySerEng = findOpenedWorksInquirySerEng(openedWindows)
  const worksInquiryOpen = Boolean(worksInquirySerEng)
  const smallPublicFacOpen = openedWindows.includes(SMALL_PUBLIC_FAC_OPENED_KEY)
  const smallPublicCandidateOpen = openedWindows.includes(SMALL_PUBLIC_CANDIDATE_OPENED_KEY)
  const smallPublicInspectionOpen = openedWindows.includes(SMALL_PUBLIC_INSPECTION_OPENED_KEY)
  const smallPublicPlanOpen = openedWindows.includes(SMALL_PUBLIC_PLAN_OPENED_KEY)
  const sharedDocsOpen = openedWindows.includes(SHARED_DOCS_OPENED_KEY)
  const odorDashboard2Open = openedWindows.includes(ODOR_DASHBOARD2_OPENED_KEY)
  const odorAlertOpen = openedWindows.includes(ODOR_ALERT_OPENED_KEY)
  const odorAlertView2Open = openedWindows.includes(ODOR_ALERT_VIEW2_OPENED_KEY)
  const odorReportViewOpen = openedWindows.includes(ODOR_REPORT_VIEW_OPENED_KEY)
  const odorSystemStatusOpen = openedWindows.includes(ODOR_SYSTEM_STATUS_OPENED_KEY)
  const worksRegisterOpen = openedWindows.includes(WORKS_REGISTER_OPENED_KEY)
  const civilBoardSerEng = findOpenedCivilBoardSerEng(openedWindows)
  const civilBoardOpen = Boolean(civilBoardSerEng)
  const wtlAdminEmptySerEng = findOpenedWtlAdminEmptySerEng(openedWindows)
  const wtlAdminEmptyOpen = Boolean(wtlAdminEmptySerEng)
  const fmsLinkageOpen = openedWindows.some((w) => isFmsOpenedToken(w))
  const fmsLinkageDetailOpen = fmsLinkageOpen && Boolean(fmsLinkageDetailId)
  const privateLandAnalysisOpen = openedWindows.includes(PRIVATE_LAND_ANALYSIS_OPENED_KEY)
  const [privateLandAnalysisDetailSelected, setPrivateLandAnalysisDetailSelected] = useState(false)
  const privateLandAnalysisDetailOpen = privateLandAnalysisOpen && privateLandAnalysisDetailSelected
  const [privateLandAnalysisPanelWidth, setPrivateLandAnalysisPanelWidth] = useState(
    PRIVATE_LAND_ANALYSIS_PANEL_DEFAULT_WIDTH
  )
  const [privateLandAnalysisDetailWidth, setPrivateLandAnalysisDetailWidth] = useState(
    PRIVATE_LAND_ANALYSIS_DETAIL_DEFAULT_WIDTH
  )
  const userDataUploadOpen = openedWindows.includes(USER_DATA_UPLOAD_OPENED_KEY)
  const [userDataUploadPanelWidth, setUserDataUploadPanelWidth] = useState(USER_DATA_UPLOAD_PANEL_DEFAULT_WIDTH)
  const myMapOpen = openedWindows.includes(MY_MAP_OPENED_KEY)
  const [myMapPanelWidth, setMyMapPanelWidth] = useState(MY_MAP_PANEL_DEFAULT_WIDTH)
  const [myMapDetailWidth, setMyMapDetailWidth] = useState(MY_MAP_DETAIL_DEFAULT_WIDTH)
  const populationChangeOpen = openedWindows.includes(POPULATION_CHANGE_OPENED_KEY)
  const [populationChangeDetailSelected, setPopulationChangeDetailSelected] = useState(false)
  const populationChangeDetailOpen = populationChangeOpen && populationChangeDetailSelected
  const [populationChangePanelWidth, setPopulationChangePanelWidth] = useState(
    POPULATION_CHANGE_PANEL_DEFAULT_WIDTH
  )
  const [populationChangeDetailWidth, setPopulationChangeDetailWidth] = useState(
    POPULATION_CHANGE_DETAIL_DEFAULT_WIDTH
  )
  useEffect(() => {
    setPopulationChangePanelWidth((width) =>
      width < POPULATION_CHANGE_PANEL_MIN_WIDTH || width > POPULATION_CHANGE_PANEL_MAX_WIDTH
        ? POPULATION_CHANGE_PANEL_DEFAULT_WIDTH
        : width
    )
  }, [])
  const [myMapSelectedTable, setMyMapSelectedTable] = useState<string | null>(null)
  /** 나의지도 필드 설정 저장 시 상세 패널 재조회용 */
  const [myMapDetailReloadKey, setMyMapDetailReloadKey] = useState(0)
  /** 나의지도 올린 직후 «지도에서 보기»·«설정 열기» 요청 (목록 패널이 한 번 처리) */
  const [myMapAfterCreate, setMyMapAfterCreate] = useState<{
    tableName: string
    zoom?: boolean
    openSettings?: boolean
    nonce: number
  } | null>(null)
  const [myMapListRefreshKey, setMyMapListRefreshKey] = useState(0)
  const [myMapCreateOpen, setMyMapCreateOpen] = useState(false)
  const [myMapSeedFiles, setMyMapSeedFiles] = useState<File[] | null>(null)
  const [myMapCreateKey, setMyMapCreateKey] = useState(0)
  const [myMapMapFileDragOver, setMyMapMapFileDragOver] = useState(false)
  const myMapMapFileDragDepthRef = useRef(0)
  const myMapDetailOpen = myMapOpen && Boolean(myMapSelectedTable)
  const drawingDisplayOpen = openedWindows.includes(DRAWING_DISPLAY_OPENED_KEY)
  const [drawingDisplayPanelWidth, setDrawingDisplayPanelWidth] = useState(DRAWING_DISPLAY_PANEL_DEFAULT_WIDTH)
  const cadastralResurveyOpen = openedWindows.includes(CADASTRAL_RESURVEY_OPENED_KEY)
  const [cadastralResurveyDistrictId, setCadastralResurveyDistrictId] = useState<string | null>(null)
  const cadastralResurveyDetailOpen = cadastralResurveyOpen && Boolean(cadastralResurveyDistrictId)
  const [cadastralResurveyPanelWidth, setCadastralResurveyPanelWidth] = useState(
    CADASTRAL_RESURVEY_PANEL_DEFAULT_WIDTH
  )
  const [cadastralResurveyDetailWidth, setCadastralResurveyDetailWidth] = useState(
    CADASTRAL_RESURVEY_DETAIL_DEFAULT_WIDTH
  )
  const landArchiveOpen = openedWindows.includes(LAND_ARCHIVE_OPENED_KEY)
  const [landArchiveId, setLandArchiveId] = useState<string | null>(null)
  const landArchiveDetailOpen = landArchiveOpen && Boolean(landArchiveId)
  const [landArchivePanelWidth, setLandArchivePanelWidth] = useState(
    LAND_ARCHIVE_PANEL_DEFAULT_WIDTH
  )
  const [landArchiveDetailWidth, setLandArchiveDetailWidth] = useState(
    LAND_ARCHIVE_DETAIL_DEFAULT_WIDTH
  )
  const individualLandPriceOpen = openedWindows.includes(INDIVIDUAL_LAND_PRICE_OPENED_KEY)
  const [individualLandPricePnu, setIndividualLandPricePnu] = useState<string | null>(null)
  const individualLandPriceDetailOpen = individualLandPriceOpen && Boolean(individualLandPricePnu)
  const [individualLandPricePanelWidth, setIndividualLandPricePanelWidth] = useState(
    INDIVIDUAL_LAND_PRICE_PANEL_DEFAULT_WIDTH
  )
  const [individualLandPriceDetailWidth, setIndividualLandPriceDetailWidth] = useState(
    INDIVIDUAL_LAND_PRICE_DETAIL_DEFAULT_WIDTH
  )
  const realTransactionPriceOpen = openedWindows.includes(REAL_TRANSACTION_PRICE_OPENED_KEY)
  const [realTransactionPriceUmd, setRealTransactionPriceUmd] = useState<string | null>(null)
  const [realTransactionPriceDealYmd, setRealTransactionPriceDealYmd] = useState(defaultDealYmd)
  const realTransactionPriceDetailOpen =
    realTransactionPriceOpen && Boolean(realTransactionPriceUmd)
  const [realTransactionPricePanelWidth, setRealTransactionPricePanelWidth] = useState(
    REAL_TRANSACTION_PRICE_PANEL_DEFAULT_WIDTH
  )
  const [realTransactionPriceDetailWidth, setRealTransactionPriceDetailWidth] = useState(
    REAL_TRANSACTION_PRICE_DETAIL_DEFAULT_WIDTH
  )
  const developmentChargeOpen = openedWindows.includes(DEVELOPMENT_CHARGE_OPENED_KEY)
  const [developmentChargeAreaId, setDevelopmentChargeAreaId] = useState<string | null>(null)
  const developmentChargeDetailOpen = developmentChargeOpen && Boolean(developmentChargeAreaId)
  const [developmentChargePanelWidth, setDevelopmentChargePanelWidth] = useState(
    DEVELOPMENT_CHARGE_PANEL_DEFAULT_WIDTH
  )
  const [developmentChargeDetailWidth, setDevelopmentChargeDetailWidth] = useState(
    DEVELOPMENT_CHARGE_DETAIL_DEFAULT_WIDTH
  )
  const cadastralControlPointOpen = openedWindows.includes(CADASTRAL_CONTROL_POINT_OPENED_KEY)
  const [cadastralControlPointId, setCadastralControlPointId] = useState<string | null>(null)
  const cadastralControlPointDetailOpen =
    cadastralControlPointOpen && Boolean(cadastralControlPointId)
  const [cadastralControlPointPanelWidth, setCadastralControlPointPanelWidth] = useState(
    CADASTRAL_CONTROL_POINT_PANEL_DEFAULT_WIDTH
  )
  const [cadastralControlPointDetailWidth, setCadastralControlPointDetailWidth] = useState(
    CADASTRAL_CONTROL_POINT_DETAIL_DEFAULT_WIDTH
  )
  const riverIllegalOccupationOpen = openedWindows.includes(RIVER_ILLEGAL_OCCUPATION_OPENED_KEY)
  const [riverIllegalOccupationPanelWidth, setRiverIllegalOccupationPanelWidth] = useState(
    RIVER_ILLEGAL_OCCUPATION_PANEL_DEFAULT_WIDTH
  )
  const [riverIllegalOccupationDetailWidth, setRiverIllegalOccupationDetailWidth] = useState(
    RIVER_ILLEGAL_OCCUPATION_DETAIL_DEFAULT_WIDTH
  )
  const [riverIllegalOccupationSelectedId, setRiverIllegalOccupationSelectedId] = useState<string | null>(null)
  const riverIllegalOccupationDetailOpen =
    riverIllegalOccupationOpen && Boolean(riverIllegalOccupationSelectedId)
  const [buildPublicLandSelectedId, setBuildPublicLandSelectedId] = useState<string | null>(null)
  const [buildPublicLandListRefreshKey, setBuildPublicLandListRefreshKey] = useState(0)
  const buildPublicLandDetailOpen = buildPublicLandOpen && Boolean(buildPublicLandSelectedId)
  const [roadUseLedgerDetailId, setRoadUseLedgerDetailId] = useState<string | null>(null)
  const [roadUseLedgerListRefreshKey, setRoadUseLedgerListRefreshKey] = useState(0)
  const roadUseLedgerDetailOpen = roadUseLedgerOpen && Boolean(roadUseLedgerDetailId)
  const [riverUseLedgerDetailId, setRiverUseLedgerDetailId] = useState<string | null>(null)
  const [riverUseLedgerListRefreshKey, setRiverUseLedgerListRefreshKey] = useState(0)
  const riverUseLedgerDetailOpen = riverUseLedgerOpen && Boolean(riverUseLedgerDetailId)
  const [usageDataAsDetailId, setUsageDataAsDetailId] = useState<string | null>(null)
  const [usageDataAsListRefreshKey, setUsageDataAsListRefreshKey] = useState(0)
  const usageDataAsDetailOpen = usageDataAsOpen && Boolean(usageDataAsDetailId)
  const [occupationLedgerDetailId, setOccupationLedgerDetailId] = useState<string | null>(null)
  const [occupationLedgerListRefreshKey, setOccupationLedgerListRefreshKey] = useState(0)
  /** 하천 기본보기: 목록 없이 점용 상세 — serEng 고정 */
  const riverDefaultOccupationSerEng = "waterOccupationLedger" as const
  /** 건설 기본보기: 클릭한 도로점용/국공유지점용 serEng */
  const [buildOccupationDetailSerEng, setBuildOccupationDetailSerEng] =
    useState<OccupationLedgerSerEng | null>(null)
  const occupationLedgerDetailSerEng =
    occupationLedgerSerEng ??
    (riverDefaultViewActive && occupationLedgerDetailId
      ? riverDefaultOccupationSerEng
      : null) ??
    (buildDefaultViewActive && occupationLedgerDetailId
      ? buildOccupationDetailSerEng
      : null)
  const occupationLedgerDetailOpen =
    Boolean(occupationLedgerDetailId) &&
    Boolean(occupationLedgerDetailSerEng) &&
    (occupationLedgerOpen || riverDefaultViewActive || buildDefaultViewActive)
  const [roadWorkHandbookDetail, setRoadWorkHandbookDetail] = useState<HandbookDetailSelection | null>(null)
  const [roadWorkHandbookMode, setRoadWorkHandbookMode] = useState<HandbookViewMode>("target")
  const roadWorkHandbookDetailOpen = roadDocOpen && roadWorkHandbookDetail != null
  /** 보상편입용지 — DB(road_reward) 조회·저장 */
  const [roadRewardCases, setRoadRewardCases] = useState<RoadRewardCase[]>([])
  const [roadRewardSelectedId, setRoadRewardSelectedId] = useState<string | null>(null)
  const [roadRewardFocusParcelId, setRoadRewardFocusParcelId] = useState<string | null>(null)
  /** 목록 클릭 시 지도 맞춤, 지도 객체 선택 시 맞춤 생략(강조만) */
  const [roadRewardAutoFitMap, setRoadRewardAutoFitMap] = useState(true)
  const roadRewardDetailOpen = roadRewardOpen && Boolean(roadRewardSelectedId)
  /** 접도구역 건축물 관리대장 */
  const [roadFrontageBuildingSelectedId, setRoadFrontageBuildingSelectedId] = useState<
    string | null
  >(null)
  const [roadFrontageBuildingListRefreshKey, setRoadFrontageBuildingListRefreshKey] = useState(0)
  const roadFrontageBuildingDetailOpen =
    roadFrontageBuildingOpen && Boolean(roadFrontageBuildingSelectedId)
  const [steepSlopeSafetySelectedId, setSteepSlopeSafetySelectedId] = useState<string | null>(
    null
  )
  const steepSlopeSafetyDetailOpen =
    steepSlopeSafetyOpen && Boolean(steepSlopeSafetySelectedId)
  const [publicPropertyPermitSelectedId, setPublicPropertyPermitSelectedId] = useState<
    string | null
  >(null)
  const publicPropertyPermitDetailOpen =
    publicPropertyPermitOpen && Boolean(publicPropertyPermitSelectedId)
  const [roadFrontageMarkerSelectedId, setRoadFrontageMarkerSelectedId] = useState<
    string | null
  >(null)
  const [roadFrontageMarkerListRefreshKey, setRoadFrontageMarkerListRefreshKey] = useState(0)
  const roadFrontageMarkerDetailOpen =
    roadFrontageMarkerOpen && Boolean(roadFrontageMarkerSelectedId)
  // 점용대장(프) 더미 state 비활성
  // const useLedgerProtoOpen = openedWindows.includes(USE_LEDGER_PROTO_OPENED_KEY)
  // const [useLedgerProtoDetailId, setUseLedgerProtoDetailId] = useState<string | null>(null)
  // const [useLedgerProtoFeeId, setUseLedgerProtoFeeId] = useState<string | null>(null)
  // const [useLedgerProtoRows, setUseLedgerProtoRows] = useState<ProtoLedgerRow[]>(() => [...PROTO_LEDGERS])
  const [useFeeDetailId, setUseFeeDetailId] = useState<string | null>(null)
  const useFeeDetailOpen = useFeeOpen && Boolean(useFeeDetailId)
  const [groundwaterPermitDetailId, setGroundwaterPermitDetailId] = useState<string | null>(null)
  const groundwaterPermitDetailOpen =
    groundwaterPermitOpen && Boolean(groundwaterPermitDetailId)
  const [worksInquiryTotalWidth, setWorksInquiryTotalWidth] = useState(0)
  const [smallPublicFacTotalWidth, setSmallPublicFacTotalWidth] = useState(0)
  const [smallPublicCandidateTotalWidth, setSmallPublicCandidateTotalWidth] = useState(0)
  const [smallPublicInspectionTotalWidth, setSmallPublicInspectionTotalWidth] = useState(0)
  const [smallPublicPlanTotalWidth, setSmallPublicPlanTotalWidth] = useState(0)
  const [sharedDocsTotalWidth, setSharedDocsTotalWidth] = useState(0)
  const [odorDashboard2TotalWidth, setOdorDashboard2TotalWidth] = useState(0)
  const [odorAlertTotalWidth, setOdorAlertTotalWidth] = useState(0)
  const [odorAlertView2TotalWidth, setOdorAlertView2TotalWidth] = useState(0)
  const [odorAdminV2TotalWidth, setOdorAdminV2TotalWidth] = useState(0)
  const [odorReportViewTotalWidth, setOdorReportViewTotalWidth] = useState(0)
  const [odorSystemStatusTotalWidth, setOdorSystemStatusTotalWidth] = useState(0)
  const [worksRegisterTotalWidth, setWorksRegisterTotalWidth] = useState(0)
  const [civilBoardTotalWidth, setCivilBoardTotalWidth] = useState(0)
  const [wtlAdminEmptyTotalWidth, setWtlAdminEmptyTotalWidth] = useState(0)
  const [protoUserAccountOpen, setProtoUserAccountOpen] = useState(false)
  const [systemFeedbackKind, setSystemFeedbackKind] = useState<
    null | 'systemFeedback' | 'dataUploadRequest'
  >(null)

  const [memoDetailId, setMemoDetailId] = useState<string | null>(null)
  const [gcpDetailId, setGcpDetailId] = useState<string | null>(null)
  const [gcpListRefreshKey, setGcpListRefreshKey] = useState(0)
  const [memoAddTable, setMemoAddTable] = useState<string | null>(null)
  const [memoListRefreshKey, setMemoListRefreshKey] = useState(0)
  const [complaintListRefreshKey, setComplaintListRefreshKey] = useState(0)
  const [complaintAddOpen, setComplaintAddOpen] = useState(false)
  const roadCctvUnderlayMode = mapContext?.roadCctvUnderlayMode ?? "traffic"

  /** 좌측 서비스 메뉴 전환 시 서비스 레이어 초기화 — 도로대장만 총괄(a0020000) 유지 */
  const prevServiceMenuRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    const skipRoadLedgerSummary =
      serviceMenuKey === ROAD_INFRA_OPENED_KEY &&
      roadCctvOpen &&
      roadCctvUnderlayMode === "traffic"
    const layerCtx = {
      setVisibleLayerNames,
      setSafetyMapLayerVisibility,
      setSpatialFilterWkt,
      setSpatialFilteredLayerNames,
      setServiceWmsCqlByLayer,
      setIdentifyResultList,
      setIdentifySelectedRow,
    }

    if (prevServiceMenuRef.current !== null && prevServiceMenuRef.current !== serviceMenuKey) {
      /**
       * 검색바 기본 레이어 버튼이 켜져 있으면 해당 묶음은 clear에서 제외만 한다.
       * (끄고 다시 켜지 않음)
       */
      const defaultKind = resolveSystemDefaultLayersKind(systemKeyFromUrl)
      const preserveDefaults =
        defaultKind && systemDefaultLayersOn
          ? systemDefaultLayerIdsToPreserve(defaultKind, {
              roadNetworkSourceMode: roadNetworkDefaultMode,
            })
          : undefined
      clearServiceMenuLayerState(layerCtx, {
        nextServiceMenuKey: serviceMenuKey,
        skipRoadLedgerSummary,
        preserveLayerIds: preserveDefaults,
      })
      /** clear 직후 다시 켠 메뉴의 총괄은 keep 경로와 별도로 한 번 더 보장 */
      if (!skipRoadLedgerSummary) {
        if (serviceMenuKey === ROAD_LEDGER_OPENED_KEY) {
          ensureRoadLedgerSummaryLayer(layerCtx)
        } else if (serviceMenuKey === LOCAL_ROAD_LEDGER_OPENED_KEY) {
          ensureLocalRoadLedgerSummaryLayer(layerCtx)
        }
      }
    } else if (!skipRoadLedgerSummary) {
      if (serviceMenuKey === ROAD_LEDGER_OPENED_KEY) {
        ensureRoadLedgerSummaryLayer(layerCtx)
      } else if (serviceMenuKey === LOCAL_ROAD_LEDGER_OPENED_KEY) {
        ensureLocalRoadLedgerSummaryLayer(layerCtx)
      }
    }
    prevServiceMenuRef.current = serviceMenuKey
  }, [
    serviceMenuKey,
    systemKeyFromUrl,
    systemDefaultLayersOn,
    roadNetworkDefaultMode,
    roadCctvOpen,
    roadCctvUnderlayMode,
    setVisibleLayerNames,
    setSafetyMapLayerVisibility,
    setSpatialFilterWkt,
    setSpatialFilteredLayerNames,
    setServiceWmsCqlByLayer,
    setIdentifyResultList,
    setIdentifySelectedRow,
  ])

  const [riverPlanTab, setRiverPlanTab] = useState<"river" | "smallRiver">("river")
  const [riverBasicPlanListAxis, setRiverBasicPlanListAxis] =
    useState<RiverBasicPlanListAxis | null>(null)
  const [selectedRiverName, setSelectedRiverName] = useState("")
  const [riverBasicPlanPreferredPlan, setRiverBasicPlanPreferredPlan] =
    useState<RiverBasicPlanPreferredPlan | null>(null)
  const riverBasicPlanDetailOpen =
    Boolean(selectedRiverName) && (riverBasicPlanOpen || riverDefaultViewActive)

  /** 검색바에서 기본 묶음 끄면 하천 상세도 닫음 */
  useEffect(() => {
    if (systemDefaultLayersOn) return
    if (systemKeyFromUrl.trim() !== "river") return
    setSelectedRiverName("")
    setRiverBasicPlanPreferredPlan(null)
    setOccupationLedgerDetailId(null)
  }, [systemDefaultLayersOn, systemKeyFromUrl])
  const [standardListPanelWidth, setStandardListPanelWidth] = useState(DATA_QUERY_LIST_DEFAULT_WIDTH)
  const [complaintPanelWidth, setComplaintPanelWidth] = useState(COMPLAINT_PANEL_DEFAULT_WIDTH)
  const [map3dDataPanelWidth, setMap3dDataPanelWidth] = useState(MAP_3D_DATA_PANEL_DEFAULT_WIDTH)
  const [riverBasicPlanListWidth, setRiverBasicPlanListWidth] = useState(RIVER_BASIC_PLAN_LIST_DEFAULT_WIDTH)
  const [riverBasicPlanDetailWidth, setRiverBasicPlanDetailWidth] = useState(RIVER_BASIC_PLAN_DETAIL_DEFAULT_WIDTH)
  const [roadLedgerListWidth, setRoadLedgerListWidth] = useState(ROAD_LEDGER_LIST_DEFAULT_WIDTH)
  const [roadLedgerDetailWidth, setRoadLedgerDetailWidth] = useState(ROAD_LEDGER_DETAIL_DEFAULT_WIDTH)
  const [localRoadLedgerListWidth, setLocalRoadLedgerListWidth] = useState(
    LOCAL_ROAD_LEDGER_LIST_DEFAULT_WIDTH
  )
  const [localRoadLedgerDetailWidth, setLocalRoadLedgerDetailWidth] = useState(
    LOCAL_ROAD_LEDGER_DETAIL_DEFAULT_WIDTH
  )
  const [roadNetworkListWidth, setRoadNetworkListWidth] = useState(ROAD_NETWORK_LIST_DEFAULT_WIDTH)
  const [roadNetworkDetailWidth, setRoadNetworkDetailWidth] = useState(ROAD_NETWORK_DETAIL_DEFAULT_WIDTH)
  /** 정비내역 표 패널 너비 — 예전 목록+상세 합친 폭을 기본으로 */
  const [bikeRoadListWidth, setBikeRoadListWidth] = useState(
    BIKE_ROAD_LIST_DEFAULT_WIDTH + BIKE_ROAD_DETAIL_DEFAULT_WIDTH
  )
  const [roadLightingTab, setRoadLightingTab] = useState<RoadLightingTab>(() => {
    if (rawOpened.includes("streetLight")) return "street"
    if (rawOpened.includes("panelBox")) return "panel"
    return "security"
  })
  const [roadLightingListWidth, setRoadLightingListWidth] = useState(
    ROAD_LIGHTING_LIST_DEFAULT_WIDTH
  )
  const [roadLightingDetailWidth, setRoadLightingDetailWidth] = useState(
    ROAD_LIGHTING_DETAIL_DEFAULT_WIDTH
  )
  const [securityLightSelectedKey, setSecurityLightSelectedKey] = useState<string | null>(null)
  const securityLightParsed = parseSecurityLightKey(securityLightSelectedKey)
  const securityLightDetailOpen =
    roadLightingOpen && roadLightingTab === "security" && Boolean(securityLightParsed)
  const [streetLightSelectedKey, setStreetLightSelectedKey] = useState<string | null>(null)
  /** 분전함 탭에서 연결 가로등 점을 눌러 연 상세 */
  const [streetFromPanel, setStreetFromPanel] = useState(false)
  /** 가로등 탭에서 연결 분전함 점을 눌러 연 상세 */
  const [panelFromStreet, setPanelFromStreet] = useState(false)
  const streetLightParsed = parseStreetLightKey(streetLightSelectedKey)
  const streetLightDetailOpen =
    roadLightingOpen &&
    Boolean(streetLightParsed) &&
    ((roadLightingTab === "street" && !panelFromStreet) ||
      (roadLightingTab === "panel" && streetFromPanel))
  const [panelBoxSelectedKey, setPanelBoxSelectedKey] = useState<string | null>(null)
  const panelBoxDetailOpen =
    roadLightingOpen &&
    Boolean(panelBoxSelectedKey) &&
    ((roadLightingTab === "panel" && !streetFromPanel) ||
      (roadLightingTab === "street" && panelFromStreet))
  const roadLightingDetailOpen =
    securityLightDetailOpen || streetLightDetailOpen || panelBoxDetailOpen
  const [bikeRoadSelectedId, setBikeRoadSelectedId] = useState<string | null>(null)
  const [bikeRoadRoutes, setBikeRoadRoutes] = useState<BikeRoadRoute[]>([])
  const bikeRoadSelectedRoute =
    bikeRoadRoutes.find((r) => r.id === bikeRoadSelectedId) ?? null
  /** 정비내역 표는 왼쪽 패널. 상세는 화면 위 오버레이(레이아웃 폭에 안 넣음) */
  const bikeRoadListOpen = bikeRoadOpen
  const bikeRoadDetailOpen = bikeRoadOpen && Boolean(bikeRoadSelectedRoute)
  const [safetyMapPanelWidth, setSafetyMapPanelWidth] = useState(SAFETY_MAP_PANEL_DEFAULT_WIDTH)
  const [safetyInfoPanelWidth, setSafetyInfoPanelWidth] = useState(SAFETY_INFO_PANEL_DEFAULT_WIDTH)
  const [safetyWaterPanelWidth, setSafetyWaterPanelWidth] = useState(SAFETY_WATER_PANEL_DEFAULT_WIDTH)
  const [safetyWaterStatsWidth, setSafetyWaterStatsWidth] = useState(SAFETY_WATER_STATS_DEFAULT_WIDTH)
  const [safetyWaterStatsKinds, setSafetyWaterStatsKinds] = useState<SafetyWaterStationKind[]>([])
  const safetyWaterStatsOpen = safetyWaterStatsKinds.length > 0
  const [safetyFacPanelWidth, setSafetyFacPanelWidth] = useState(SAFETY_FAC_PANEL_DEFAULT_WIDTH)
  const [safetyFacDetail, setSafetyFacDetail] = useState<SafetyFacFacilityRow | null>(null)
  const [safetyFacDetailWidth, setSafetyFacDetailWidth] = useState(SAFETY_FAC_DETAIL_DEFAULT_WIDTH)
  const safetyFacDetailOpen = safetyFacOpen && safetyFacDetail != null
  const [radiationShelterPanelWidth, setRadiationShelterPanelWidth] = useState(
    RADIATION_SHELTER_PANEL_DEFAULT_WIDTH
  )
  const [radiationShelterDetailId, setRadiationShelterDetailId] = useState<
    number | typeof LAYER_ROW_NEW_ID | null
  >(null)
  const radiationShelterDetailOpen =
    radiationShelterOpen && radiationShelterDetailId != null
  const [radiationShelterDetailWidth, setRadiationShelterDetailWidth] = useState(
    RADIATION_SHELTER_DETAIL_DEFAULT_WIDTH
  )
  const [radiationShelterListRefreshKey, setRadiationShelterListRefreshKey] = useState(0)
  const [waterPlaySignPanelWidth, setWaterPlaySignPanelWidth] = useState(
    WATER_PLAY_SIGN_PANEL_DEFAULT_WIDTH
  )
  const [waterPlaySignDetailId, setWaterPlaySignDetailId] = useState<
    number | typeof LAYER_ROW_NEW_ID | null
  >(null)
  const waterPlaySignDetailOpen = waterPlaySignOpen && waterPlaySignDetailId != null
  const [waterPlaySignDetailWidth, setWaterPlaySignDetailWidth] = useState(
    WATER_PLAY_SIGN_DETAIL_DEFAULT_WIDTH
  )
  const [waterPlaySignListRefreshKey, setWaterPlaySignListRefreshKey] = useState(0)
  const [villagePatrolPanelWidth, setVillagePatrolPanelWidth] = useState(VILLAGE_PATROL_PANEL_DEFAULT_WIDTH)
  const [safetyHospitalBedPanelWidth, setSafetyHospitalBedPanelWidth] = useState(
    SAFETY_HOSPITAL_BED_PANEL_DEFAULT_WIDTH
  )
  const [jsjReservoirPanelWidth, setJsjReservoirPanelWidth] = useState(JSJ_RESERVOIR_PANEL_DEFAULT_WIDTH)
  const [roadDocPanelWidth, setRoadDocPanelWidth] = useState(ROAD_DOC_PANEL_DEFAULT_WIDTH)
  const [roadDocHandbookPanelWidth, setRoadDocHandbookPanelWidth] = useState(
    ROAD_DOC_HANDBOOK_PANEL_DEFAULT_WIDTH
  )
  const [roadDocHandbookWide, setRoadDocHandbookWide] = useState(false)
  const [roadWorkHandbookDetailWidth, setRoadWorkHandbookDetailWidth] = useState(
    ROAD_WORK_HANDBOOK_DETAIL_DEFAULT_WIDTH
  )
  const [roadWorkHandbookRefDetailWidth, setRoadWorkHandbookRefDetailWidth] = useState(
    ROAD_WORK_HANDBOOK_REF_DETAIL_DEFAULT_WIDTH
  )
  const [roadCctvPanelWidth, setRoadCctvPanelWidth] = useState(ROAD_CCTV_PANEL_DEFAULT_WIDTH)
  const [roadInfraPanelWidth, setRoadInfraPanelWidth] = useState(ROAD_INFRA_PANEL_DEFAULT_WIDTH)
  const [parcelAnalysisPanelWidth, setParcelAnalysisPanelWidth] = useState(PARCEL_ANALYSIS_PANEL_DEFAULT_WIDTH)
  const [changeHistoryPanelWidth, setChangeHistoryPanelWidth] = useState(CHANGE_HISTORY_PANEL_DEFAULT_WIDTH)
  const [buildPublicLandPanelWidth, setBuildPublicLandPanelWidth] = useState(BUILD_PUBLIC_LAND_PANEL_DEFAULT_WIDTH)
  const [buildPublicLandDetailWidth, setBuildPublicLandDetailWidth] = useState(BUILD_PUBLIC_LAND_DETAIL_DEFAULT_WIDTH)
  const [roadUseLedgerPanelWidth, setRoadUseLedgerPanelWidth] = useState(ROAD_USE_LEDGER_PANEL_DEFAULT_WIDTH)
  const [roadUseLedgerDetailWidth, setRoadUseLedgerDetailWidth] = useState(ROAD_USE_LEDGER_DETAIL_DEFAULT_WIDTH)
  const [riverUseLedgerPanelWidth, setRiverUseLedgerPanelWidth] = useState(RIVER_USE_LEDGER_PANEL_DEFAULT_WIDTH)
  const [riverUseLedgerDetailWidth, setRiverUseLedgerDetailWidth] = useState(RIVER_USE_LEDGER_DETAIL_DEFAULT_WIDTH)
  const [aerialManagePanelWidth, setAerialManagePanelWidth] = useState(AERIAL_MANAGE_PANEL_DEFAULT_WIDTH)
  const [aerialGeomFocus, setAerialGeomFocus] = useState<{
    unitId: string
    fileId: string
    token: number
  } | null>(null)
  const [shootingRequestPanelWidth, setShootingRequestPanelWidth] = useState(
    SHOOTING_REQUEST_PANEL_DEFAULT_WIDTH
  )
  const [shootingRequestDetailWidth, setShootingRequestDetailWidth] = useState(
    SHOOTING_REQUEST_DETAIL_DEFAULT_WIDTH
  )
  const [waterSewerLedgerWidth, setWaterSewerLedgerWidth] = useState(0)
  const [riverConstructionLedgerPanelWidth, setRiverConstructionLedgerPanelWidth] = useState(
    RIVER_CONSTRUCTION_LEDGER_PANEL_DEFAULT_WIDTH
  )
  const [riverConstructionLedgerDetailWidth, setRiverConstructionLedgerDetailWidth] = useState(
    RIVER_CONSTRUCTION_LEDGER_DETAIL_DEFAULT_WIDTH
  )
  const [usageDataAsPanelWidth, setUsageDataAsPanelWidth] = useState(USAGE_DATA_AS_PANEL_DEFAULT_WIDTH)
  const [usageDataAsDetailWidth, setUsageDataAsDetailWidth] = useState(USAGE_DATA_AS_DETAIL_DEFAULT_WIDTH)
  const [occupationLedgerPanelWidth, setOccupationLedgerPanelWidth] = useState(
    OCCUPATION_LEDGER_PANEL_DEFAULT_WIDTH
  )
  const [occupationLedgerDetailWidth, setOccupationLedgerDetailWidth] = useState(
    OCCUPATION_LEDGER_DETAIL_DEFAULT_WIDTH
  )
  const [roadRewardPanelWidth, setRoadRewardPanelWidth] = useState(ROAD_REWARD_PANEL_DEFAULT_WIDTH)
  const [roadRewardDetailWidth, setRoadRewardDetailWidth] = useState(ROAD_REWARD_DETAIL_DEFAULT_WIDTH)
  const [unpaidLandCompensationPanelWidth, setUnpaidLandCompensationPanelWidth] = useState(
    UNPAID_LAND_COMPENSATION_PANEL_DEFAULT_WIDTH
  )
  const [roadFrontageBuildingPanelWidth, setRoadFrontageBuildingPanelWidth] = useState(
    ROAD_FRONTAGE_BUILDING_PANEL_DEFAULT_WIDTH
  )
  const [roadFrontageBuildingDetailWidth, setRoadFrontageBuildingDetailWidth] = useState(
    ROAD_FRONTAGE_BUILDING_DETAIL_DEFAULT_WIDTH
  )
  const [steepSlopeSafetyPanelWidth, setSteepSlopeSafetyPanelWidth] = useState(
    STEEP_SLOPE_SAFETY_PANEL_DEFAULT_WIDTH
  )
  const [steepSlopeSafetyDetailWidth, setSteepSlopeSafetyDetailWidth] = useState(
    STEEP_SLOPE_SAFETY_DETAIL_DEFAULT_WIDTH
  )
  const [publicPropertyPermitPanelWidth, setPublicPropertyPermitPanelWidth] = useState(
    PUBLIC_PROPERTY_PERMIT_PANEL_DEFAULT_WIDTH
  )
  const [publicPropertyPermitDetailWidth, setPublicPropertyPermitDetailWidth] = useState(
    PUBLIC_PROPERTY_PERMIT_DETAIL_DEFAULT_WIDTH
  )
  const [roadFrontageMarkerPanelWidth, setRoadFrontageMarkerPanelWidth] = useState(
    ROAD_FRONTAGE_MARKER_PANEL_DEFAULT_WIDTH
  )
  const [roadFrontageMarkerDetailWidth, setRoadFrontageMarkerDetailWidth] = useState(
    ROAD_FRONTAGE_MARKER_DETAIL_DEFAULT_WIDTH
  )
  // const [useLedgerProtoPanelWidth, setUseLedgerProtoPanelWidth] = useState(USE_LEDGER_PROTO_PANEL_DEFAULT_WIDTH)
  // const [useLedgerProtoDetailWidth, setUseLedgerProtoDetailWidth] = useState(USE_LEDGER_PROTO_DETAIL_DEFAULT_WIDTH)
  // const [useLedgerProtoFeeWidth, setUseLedgerProtoFeeWidth] = useState(USE_FEE_DETAIL_DEFAULT_WIDTH)
  const [useFeePanelWidth, setUseFeePanelWidth] = useState(USE_FEE_PANEL_DEFAULT_WIDTH)
  const [useFeeDetailWidth, setUseFeeDetailWidth] = useState(USE_FEE_DETAIL_DEFAULT_WIDTH)
  const [groundwaterPermitPanelWidth, setGroundwaterPermitPanelWidth] = useState(
    GROUNDWATER_PERMIT_PANEL_DEFAULT_WIDTH
  )
  const [groundwaterPermitDetailWidth, setGroundwaterPermitDetailWidth] = useState(
    GROUNDWATER_PERMIT_DETAIL_DEFAULT_WIDTH
  )
  const [fmsLinkagePanelWidth, setFmsLinkagePanelWidth] = useState(FMS_PANEL_DEFAULT_WIDTH)
  const [fmsLinkageDetailWidth, setFmsLinkageDetailWidth] = useState(FMS_DETAIL_DEFAULT_WIDTH)
  const [fmsGeomToastMsg, setFmsGeomToastMsg] = useState<string | null>(null)
  const [memoPanelWidth, setMemoPanelWidth] = useState(MEMO_PANEL_DEFAULT_WIDTH)
  const [integratedEditorPanelWidth, setIntegratedEditorPanelWidth] = useState(
    INTEGRATED_EDITOR_PANEL_DEFAULT_WIDTH
  )
  const [waterAdminPanelWidth, setWaterAdminPanelWidth] = useState(0)
  const [waterComplaintKey, setWaterComplaintKey] = useState<number | null>(null)
  const [waterComplaintFly, setWaterComplaintFly] = useState(false)
  const [waterComplaintAdd, setWaterComplaintAdd] = useState(false)
  const [waterComplaintRefreshKey, setWaterComplaintRefreshKey] = useState(0)
  const [waterDetailFocus, setWaterDetailFocus] = useState<WaterPlaceFocus | null>(null)
  const [complaintCatKey, setComplaintCatKey] = useState<number | null>(null)
  const [complaintCatTable, setComplaintCatTable] = useState("")
  const [complaintCatAdd, setComplaintCatAdd] = useState(false)
  const [complaintCatAddTable, setComplaintCatAddTable] = useState("")
  const [complaintCatFly, setComplaintCatFly] = useState(false)
  const [complaintCatDetailFocus, setComplaintCatDetailFocus] =
    useState<WaterPlaceFocus | null>(null)
  const [policyMapPanelWidth, setPolicyMapPanelWidth] = useState(POLICY_MAP_PANEL_DEFAULT_WIDTH)
  const [gcpPanelWidth, setGcpPanelWidth] = useState(GCP_PANEL_DEFAULT_WIDTH)
  const [gcpDetailWidth, setGcpDetailWidth] = useState(GCP_DETAIL_DEFAULT_WIDTH)
  const [layerDataPanelWidth, setLayerDataPanelWidth] = useState(LAYER_DATA_PANEL_DEFAULT_WIDTH)
  const [searchBarInputBottomPx, setSearchBarInputBottomPx] = useState(16 + 30)
  const [qgisLayerPortalReady, setQgisLayerPortalReady] = useState(false)
  useEffect(() => {
    setQgisLayerPortalReady(true)
  }, [])

  const roadWorkHandbookActiveDetailWidth =
    roadWorkHandbookDetail?.kind === "ref"
      ? roadWorkHandbookRefDetailWidth
      : roadWorkHandbookDetailWidth
  const roadWorkHandbookDetailIsTarget = roadWorkHandbookDetail?.kind !== "ref"

  /** 열린 MapSideListPanel 너비 합 → 검색창/레이어바 left 기준 (패널 추가 시 여기만 합산) */
  const totalListPanelWidth =
    (roadInfraOpen ? roadInfraPanelWidth : 0) +
    (parcelAnalysisOpen && parcelAnalysisSidePanelOpen ? parcelAnalysisPanelWidth : 0) +
    (changeHistoryOpen && changeHistorySidePanelOpen ? changeHistoryPanelWidth : 0) +
    (layerListVisible ? standardListPanelWidth : 0) +
    (layerDataPanelOpen ? layerDataPanelWidth : 0) +
    (riverBasicPlanOpen ? riverBasicPlanListWidth : 0) +
    (riverBasicPlanDetailOpen ? riverBasicPlanDetailWidth : 0) +
    (roadLedgerOpen ? roadLedgerListWidth : 0) +
    (roadLedgerDetailOpen ? roadLedgerDetailWidth : 0) +
    (localRoadLedgerOpen ? localRoadLedgerListWidth : 0) +
    (localRoadLedgerDetailOpen ? localRoadLedgerDetailWidth : 0) +
    (roadNetworkOpen ? roadNetworkListWidth : 0) +
    (roadNetworkDetailOpen ? roadNetworkDetailWidth : 0) +
    (bikeRoadListOpen ? bikeRoadListWidth : 0) +
    (roadLightingOpen ? roadLightingListWidth : 0) +
    (roadLightingDetailOpen ? roadLightingDetailWidth : 0) +
    (buildPublicLandOpen ? buildPublicLandPanelWidth : 0) +
    (buildPublicLandDetailOpen ? buildPublicLandDetailWidth : 0) +
    (roadUseLedgerOpen ? roadUseLedgerPanelWidth : 0) +
    (roadUseLedgerDetailOpen ? roadUseLedgerDetailWidth : 0) +
    (riverUseLedgerOpen ? riverUseLedgerPanelWidth : 0) +
    (riverUseLedgerDetailOpen ? riverUseLedgerDetailWidth : 0) +
    (aerialManageOpen ? aerialManagePanelWidth : 0) +
    (shootingListOpen ? shootingRequestPanelWidth : 0) +
    (shootingRequestDetailOpen ? shootingRequestDetailWidth : 0) +
    (gcpOpen ? gcpPanelWidth : 0) +
    (gcpOpen && gcpDetailId ? gcpDetailWidth : 0) +
    (riverLedgerPanelOpen ? riverConstructionLedgerPanelWidth : 0) +
    (riverConstructionLedgerDetailOpen ? riverConstructionLedgerDetailWidth : 0) +
    (waterSewerLedgerOpen ? waterSewerLedgerWidth : 0) +
    (usageDataAsOpen ? usageDataAsPanelWidth : 0) +
    (usageDataAsDetailOpen ? usageDataAsDetailWidth : 0) +
    (occupationLedgerOpen ? occupationLedgerPanelWidth : 0) +
    (occupationLedgerDetailOpen ? occupationLedgerDetailWidth : 0) +
    (roadRewardOpen ? roadRewardPanelWidth : 0) +
    (roadRewardDetailOpen ? roadRewardDetailWidth : 0) +
    (unpaidLandCompensationOpen ? unpaidLandCompensationPanelWidth : 0) +
    (roadFrontageBuildingOpen ? roadFrontageBuildingPanelWidth : 0) +
    (roadFrontageBuildingDetailOpen ? roadFrontageBuildingDetailWidth : 0) +
    (steepSlopeSafetyOpen ? steepSlopeSafetyPanelWidth : 0) +
    (steepSlopeSafetyDetailOpen ? steepSlopeSafetyDetailWidth : 0) +
    (publicPropertyPermitOpen ? publicPropertyPermitPanelWidth : 0) +
    (publicPropertyPermitDetailOpen ? publicPropertyPermitDetailWidth : 0) +
    (roadFrontageMarkerOpen ? roadFrontageMarkerPanelWidth : 0) +
    (roadFrontageMarkerDetailOpen ? roadFrontageMarkerDetailWidth : 0) +

    (policyMapOpen ? policyMapPanelWidth : 0) +
    (integratedEditorOpen ? integratedEditorPanelWidth : 0) +
    (memoManagementOpen ? memoPanelWidth : 0) +
    (complaintManagementOpen ? complaintPanelWidth : 0) +
    (waterAdminOpen ? waterAdminPanelWidth : 0) +
    (map3dDataOpen ? map3dDataPanelWidth : 0) +
    (safetyMapOpen ? safetyMapPanelWidth : 0) +
    (safetyInfoOpen ? safetyInfoPanelWidth : 0) +
    (safetyWaterOpen ? safetyWaterPanelWidth : 0) +
    (safetyWaterOpen && safetyWaterStatsOpen ? safetyWaterStatsWidth : 0) +
    (waterPlaySignOpen ? waterPlaySignPanelWidth : 0) +
    (waterPlaySignDetailOpen ? waterPlaySignDetailWidth : 0) +
    (safetyFacOpen ? safetyFacPanelWidth : 0) +
    (safetyFacDetailOpen ? safetyFacDetailWidth : 0) +
    (radiationShelterOpen ? radiationShelterPanelWidth : 0) +
    (radiationShelterDetailOpen ? radiationShelterDetailWidth : 0) +
    (villagePatrolOpen ? villagePatrolPanelWidth : 0) +
    (safetyHospitalBedOpen ? safetyHospitalBedPanelWidth : 0) +
    (jsjWaterLevelOpen ? jsjReservoirPanelWidth : 0) +
    (roadDocOpen ? (roadDocHandbookWide ? roadDocHandbookPanelWidth : roadDocPanelWidth) : 0) +
    (roadWorkHandbookDetailOpen ? roadWorkHandbookActiveDetailWidth : 0) +
    (roadCctvOpen ? roadCctvPanelWidth : 0) +
    // (useLedgerProtoOpen ? useLedgerProtoPanelWidth : 0) +
    // (useLedgerProtoDetailOpen ? useLedgerProtoDetailWidth : 0) +
    // (useLedgerProtoFeeDetailOpen ? useLedgerProtoFeeWidth : 0) +
    (useFeeOpen ? useFeePanelWidth : 0) +
    (useFeeDetailOpen ? useFeeDetailWidth : 0) +
    (groundwaterPermitOpen ? groundwaterPermitPanelWidth : 0) +
    (groundwaterPermitDetailOpen ? groundwaterPermitDetailWidth : 0) +
    (worksInquiryOpen ? worksInquiryTotalWidth : 0) +
    (smallPublicFacOpen ? smallPublicFacTotalWidth : 0) +
    (smallPublicCandidateOpen ? smallPublicCandidateTotalWidth : 0) +
    (smallPublicInspectionOpen ? smallPublicInspectionTotalWidth : 0) +
    (smallPublicPlanOpen ? smallPublicPlanTotalWidth : 0) +
    (sharedDocsOpen ? sharedDocsTotalWidth : 0) +
    (worksRegisterOpen ? worksRegisterTotalWidth : 0) +
    (civilBoardOpen ? civilBoardTotalWidth : 0) +
    (wtlAdminEmptyOpen ? wtlAdminEmptyTotalWidth : 0) +
    (fmsLinkageOpen ? fmsLinkagePanelWidth : 0) +
    (fmsLinkageDetailOpen ? fmsLinkageDetailWidth : 0) +
    (privateLandAnalysisOpen ? privateLandAnalysisPanelWidth : 0) +
    (privateLandAnalysisDetailOpen ? privateLandAnalysisDetailWidth : 0) +
    (userDataUploadOpen ? userDataUploadPanelWidth : 0) +
    (myMapOpen ? myMapPanelWidth : 0) +
    (myMapDetailOpen ? myMapDetailWidth : 0) +
    (drawingDisplayOpen ? drawingDisplayPanelWidth : 0) +
    (cadastralResurveyOpen ? cadastralResurveyPanelWidth : 0) +
    (cadastralResurveyDetailOpen ? cadastralResurveyDetailWidth : 0) +
    (landArchiveOpen ? landArchivePanelWidth : 0) +
    (landArchiveDetailOpen ? landArchiveDetailWidth : 0) +
    (individualLandPriceOpen ? individualLandPricePanelWidth : 0) +
    (individualLandPriceDetailOpen ? individualLandPriceDetailWidth : 0) +
    (realTransactionPriceOpen ? realTransactionPricePanelWidth : 0) +
    (realTransactionPriceDetailOpen ? realTransactionPriceDetailWidth : 0) +
    (developmentChargeOpen ? developmentChargePanelWidth : 0) +
    (developmentChargeDetailOpen ? developmentChargeDetailWidth : 0) +
    (cadastralControlPointOpen ? cadastralControlPointPanelWidth : 0) +
    (cadastralControlPointDetailOpen ? cadastralControlPointDetailWidth : 0) +
    (riverIllegalOccupationOpen ? riverIllegalOccupationPanelWidth : 0) +
    (riverIllegalOccupationDetailOpen ? riverIllegalOccupationDetailWidth : 0) +
    (odorDashboard2Open ? odorDashboard2TotalWidth : 0) +
    (odorAlertOpen ? odorAlertTotalWidth : 0) +
    (odorAlertView2Open ? odorAlertView2TotalWidth : 0) +
    odorAdminV2TotalWidth +
    (odorReportViewOpen ? odorReportViewTotalWidth : 0) +
    (odorSystemStatusOpen ? odorSystemStatusTotalWidth : 0) +
    (populationChangeOpen ? populationChangePanelWidth : 0) +
    (populationChangeDetailOpen ? populationChangeDetailWidth : 0)
  const searchBarOffset = {
    leftPx: SIDEBAR_WIDTH + totalListPanelWidth + SEARCH_BAR_MARGIN,
    topPx: 16,
    inputBottomPx: searchBarInputBottomPx,
  }

  /** 패널별 왼쪽 경계(px). 드래그 시 해당 패널 너비 = clientX - leftOffset */
  const roadInfraPanelLeftPx = SIDEBAR_WIDTH
  const parcelAnalysisPanelLeftPx = SIDEBAR_WIDTH + (roadInfraOpen ? roadInfraPanelWidth : 0)
  const changeHistoryPanelLeftPx =
    parcelAnalysisPanelLeftPx +
    (parcelAnalysisOpen && parcelAnalysisSidePanelOpen ? parcelAnalysisPanelWidth : 0)
  const standardListLeftPx =
    changeHistoryPanelLeftPx +
    (changeHistoryOpen && changeHistorySidePanelOpen ? changeHistoryPanelWidth : 0)
  const layerDataPanelLeftPx =
    standardListLeftPx + (layerListVisible ? standardListPanelWidth : 0)
  const riverBasicPlanListLeftPx = layerDataPanelLeftPx + (layerDataPanelOpen ? layerDataPanelWidth : 0)
  const riverBasicPlanDetailLeftPx =
    riverBasicPlanListLeftPx + (riverBasicPlanOpen ? riverBasicPlanListWidth : 0)
  const roadLedgerListLeftPx =
    riverBasicPlanDetailLeftPx + (riverBasicPlanDetailOpen ? riverBasicPlanDetailWidth : 0)
  const roadLedgerDetailLeftPx =
    roadLedgerListLeftPx + (roadLedgerOpen ? roadLedgerListWidth : 0)
  const localRoadLedgerListLeftPx =
    roadLedgerDetailLeftPx + (roadLedgerDetailOpen ? roadLedgerDetailWidth : 0)
  const localRoadLedgerDetailLeftPx =
    localRoadLedgerListLeftPx + (localRoadLedgerOpen ? localRoadLedgerListWidth : 0)
  const afterRoadLedgerPanelsLeftPx =
    localRoadLedgerDetailLeftPx + (localRoadLedgerDetailOpen ? localRoadLedgerDetailWidth : 0)
  const roadNetworkListLeftPx = afterRoadLedgerPanelsLeftPx
  const roadNetworkDetailLeftPx =
    roadNetworkListLeftPx + (roadNetworkOpen ? roadNetworkListWidth : 0)
  const bikeRoadListLeftPx =
    roadNetworkDetailLeftPx + (roadNetworkDetailOpen ? roadNetworkDetailWidth : 0)
  const roadLightingListLeftPx =
    bikeRoadListLeftPx + (bikeRoadListOpen ? bikeRoadListWidth : 0)
  const roadLightingDetailLeftPx =
    roadLightingListLeftPx + (roadLightingOpen ? roadLightingListWidth : 0)
  const buildPublicLandPanelLeftPx =
    roadLightingDetailLeftPx + (roadLightingDetailOpen ? roadLightingDetailWidth : 0)
  const buildPublicLandDetailLeftPx =
    buildPublicLandPanelLeftPx + (buildPublicLandOpen ? buildPublicLandPanelWidth : 0)
  const roadUseLedgerPanelLeftPx =
    buildPublicLandDetailLeftPx + (buildPublicLandDetailOpen ? buildPublicLandDetailWidth : 0)
  const roadUseLedgerDetailLeftPx =
    roadUseLedgerPanelLeftPx + (roadUseLedgerOpen ? roadUseLedgerPanelWidth : 0)
  const riverUseLedgerPanelLeftPx =
    roadUseLedgerDetailLeftPx + (roadUseLedgerDetailOpen ? roadUseLedgerDetailWidth : 0)
  const riverUseLedgerDetailLeftPx =
    riverUseLedgerPanelLeftPx + (riverUseLedgerOpen ? riverUseLedgerPanelWidth : 0)
  const aerialManagePanelLeftPx =
    riverUseLedgerDetailLeftPx + (riverUseLedgerDetailOpen ? riverUseLedgerDetailWidth : 0)
  const shootingRequestPanelLeftPx =
    aerialManagePanelLeftPx + (aerialManageOpen ? aerialManagePanelWidth : 0)
  const shootingRequestDetailLeftPx =
    shootingRequestPanelLeftPx + (shootingListOpen ? shootingRequestPanelWidth : 0)
  const gcpPanelLeftPx =
    shootingRequestDetailLeftPx + (shootingRequestDetailOpen ? shootingRequestDetailWidth : 0)
  const gcpDetailLeftPx = gcpPanelLeftPx + (gcpOpen ? gcpPanelWidth : 0)
  const qgisLayerControlPanelLeftPx =
    gcpDetailLeftPx + (gcpOpen && gcpDetailId ? gcpDetailWidth : 0)
  /** 레이어권한은 지도 영역을 덮는 전체 화면 — 이후 패널 left는 권한 열림과 무관하게 유지 */
  const riverConstructionLedgerPanelLeftPx = qgisLayerControlPanelLeftPx
  const riverConstructionLedgerDetailLeftPx =
    riverConstructionLedgerPanelLeftPx +
    (riverLedgerPanelOpen ? riverConstructionLedgerPanelWidth : 0) +
    (waterSewerLedgerOpen ? waterSewerLedgerWidth : 0)
  const usageDataAsPanelLeftPx =
    riverConstructionLedgerDetailLeftPx +
    (riverConstructionLedgerDetailOpen ? riverConstructionLedgerDetailWidth : 0)
  const usageDataAsDetailLeftPx =
    usageDataAsPanelLeftPx + (usageDataAsOpen ? usageDataAsPanelWidth : 0)
  const occupationLedgerPanelLeftPx =
    usageDataAsDetailLeftPx + (usageDataAsDetailOpen ? usageDataAsDetailWidth : 0)
  const occupationLedgerDetailLeftPx =
    occupationLedgerPanelLeftPx + (occupationLedgerOpen ? occupationLedgerPanelWidth : 0)
  const roadRewardPanelLeftPx =
    occupationLedgerDetailLeftPx +
    (occupationLedgerDetailOpen ? occupationLedgerDetailWidth : 0)
  const roadRewardDetailLeftPx =
    roadRewardPanelLeftPx + (roadRewardOpen ? roadRewardPanelWidth : 0)
  const unpaidLandCompensationPanelLeftPx =
    roadRewardDetailLeftPx + (roadRewardDetailOpen ? roadRewardDetailWidth : 0)
  const roadFrontageBuildingPanelLeftPx =
    unpaidLandCompensationPanelLeftPx +
    (unpaidLandCompensationOpen ? unpaidLandCompensationPanelWidth : 0)
  const roadFrontageBuildingDetailLeftPx =
    roadFrontageBuildingPanelLeftPx +
    (roadFrontageBuildingOpen ? roadFrontageBuildingPanelWidth : 0)
  const steepSlopeSafetyPanelLeftPx =
    roadFrontageBuildingDetailLeftPx +
    (roadFrontageBuildingDetailOpen ? roadFrontageBuildingDetailWidth : 0)
  const steepSlopeSafetyDetailLeftPx =
    steepSlopeSafetyPanelLeftPx +
    (steepSlopeSafetyOpen ? steepSlopeSafetyPanelWidth : 0)
  const publicPropertyPermitPanelLeftPx =
    steepSlopeSafetyDetailLeftPx +
    (steepSlopeSafetyDetailOpen ? steepSlopeSafetyDetailWidth : 0)
  const publicPropertyPermitDetailLeftPx =
    publicPropertyPermitPanelLeftPx +
    (publicPropertyPermitOpen ? publicPropertyPermitPanelWidth : 0)
  const roadFrontageMarkerPanelLeftPx =
    publicPropertyPermitDetailLeftPx +
    (publicPropertyPermitDetailOpen ? publicPropertyPermitDetailWidth : 0)
  const roadFrontageMarkerDetailLeftPx =
    roadFrontageMarkerPanelLeftPx +
    (roadFrontageMarkerOpen ? roadFrontageMarkerPanelWidth : 0)
  const policyMapPanelLeftPx =
    roadFrontageMarkerDetailLeftPx +
    (roadFrontageMarkerDetailOpen ? roadFrontageMarkerDetailWidth : 0)
  const integratedEditorPanelLeftPx =
    policyMapPanelLeftPx + (policyMapOpen ? policyMapPanelWidth : 0)
  const memoPanelLeftPx =
    integratedEditorPanelLeftPx + (integratedEditorOpen ? integratedEditorPanelWidth : 0)
  const memoDetailLeftPx = memoPanelLeftPx + (memoManagementOpen ? memoPanelWidth : 0)
  const complaintPanelLeftPx =
    memoPanelLeftPx + (memoManagementOpen ? memoPanelWidth : 0)
  const waterAdminPanelLeftPx =
    complaintPanelLeftPx + (complaintManagementOpen ? complaintPanelWidth : 0)
  const map3dPanelLeftPx = waterAdminPanelLeftPx + (waterAdminOpen ? waterAdminPanelWidth : 0)
  const safetyMapPanelLeftPx = map3dPanelLeftPx + (map3dDataOpen ? map3dDataPanelWidth : 0)
  const safetyInfoPanelLeftPx = safetyMapPanelLeftPx + (safetyMapOpen ? safetyMapPanelWidth : 0)
  const safetyWaterPanelLeftPx = safetyInfoPanelLeftPx + (safetyInfoOpen ? safetyInfoPanelWidth : 0)
  const safetyWaterStatsLeftPx = safetyWaterPanelLeftPx + (safetyWaterOpen ? safetyWaterPanelWidth : 0)
  const waterPlaySignPanelLeftPx =
    safetyWaterStatsLeftPx + (safetyWaterOpen && safetyWaterStatsOpen ? safetyWaterStatsWidth : 0)
  const waterPlaySignDetailLeftPx =
    waterPlaySignPanelLeftPx + (waterPlaySignOpen ? waterPlaySignPanelWidth : 0)
  const safetyFacPanelLeftPx =
    waterPlaySignDetailLeftPx + (waterPlaySignDetailOpen ? waterPlaySignDetailWidth : 0)
  const safetyFacDetailLeftPx =
    safetyFacPanelLeftPx + (safetyFacOpen ? safetyFacPanelWidth : 0)
  const radiationShelterPanelLeftPx =
    safetyFacDetailLeftPx + (safetyFacDetailOpen ? safetyFacDetailWidth : 0)
  const radiationShelterDetailLeftPx =
    radiationShelterPanelLeftPx + (radiationShelterOpen ? radiationShelterPanelWidth : 0)
  const villagePatrolPanelLeftPx =
    radiationShelterDetailLeftPx +
    (radiationShelterDetailOpen ? radiationShelterDetailWidth : 0)
  const safetyHospitalBedPanelLeftPx =
    villagePatrolPanelLeftPx + (villagePatrolOpen ? villagePatrolPanelWidth : 0)
  const jsjReservoirPanelLeftPx =
    safetyHospitalBedPanelLeftPx + (safetyHospitalBedOpen ? safetyHospitalBedPanelWidth : 0)
  const roadDocPanelLeftPx = jsjReservoirPanelLeftPx + (jsjWaterLevelOpen ? jsjReservoirPanelWidth : 0)
  const roadDocActivePanelWidth = roadDocHandbookWide
    ? roadDocHandbookPanelWidth
    : roadDocPanelWidth
  const roadWorkHandbookDetailLeftPx =
    roadDocPanelLeftPx + (roadDocOpen ? roadDocActivePanelWidth : 0)
  const roadCctvPanelLeftPx =
    roadWorkHandbookDetailLeftPx + (roadWorkHandbookDetailOpen ? roadWorkHandbookActiveDetailWidth : 0)
  // 점용대장(프) 더미 leftPx 비활성 — 점사용료는 CCTV 다음에 바로 배치
  // const useLedgerProtoPanelLeftPx =
  //   roadCctvPanelLeftPx + (roadCctvOpen ? roadCctvPanelWidth : 0)
  // const useLedgerProtoDetailLeftPx =
  //   useLedgerProtoPanelLeftPx + (useLedgerProtoOpen ? useLedgerProtoPanelWidth : 0)
  // const useLedgerProtoFeeLeftPx =
  //   useLedgerProtoDetailLeftPx + (useLedgerProtoDetailOpen ? useLedgerProtoDetailWidth : 0)
  const useFeePanelLeftPx =
    roadCctvPanelLeftPx + (roadCctvOpen ? roadCctvPanelWidth : 0)
  const useFeeDetailLeftPx =
    useFeePanelLeftPx + (useFeeOpen ? useFeePanelWidth : 0)
  const groundwaterPermitPanelLeftPx =
    useFeeDetailLeftPx + (useFeeDetailOpen ? useFeeDetailWidth : 0)
  const groundwaterPermitDetailLeftPx =
    groundwaterPermitPanelLeftPx +
    (groundwaterPermitOpen ? groundwaterPermitPanelWidth : 0)
  const worksInquiryPanelLeftPx =
    groundwaterPermitDetailLeftPx +
    (groundwaterPermitDetailOpen ? groundwaterPermitDetailWidth : 0)
  const smallPublicFacPanelLeftPx =
    worksInquiryPanelLeftPx + (worksInquiryOpen ? worksInquiryTotalWidth : 0)
  const smallPublicCandidatePanelLeftPx =
    smallPublicFacPanelLeftPx + (smallPublicFacOpen ? smallPublicFacTotalWidth : 0)
  const smallPublicInspectionPanelLeftPx =
    smallPublicCandidatePanelLeftPx +
    (smallPublicCandidateOpen ? smallPublicCandidateTotalWidth : 0)
  const smallPublicPlanPanelLeftPx =
    smallPublicInspectionPanelLeftPx +
    (smallPublicInspectionOpen ? smallPublicInspectionTotalWidth : 0)
  const worksRegisterPanelLeftPx =
    smallPublicPlanPanelLeftPx + (smallPublicPlanOpen ? smallPublicPlanTotalWidth : 0)
  const civilBoardPanelLeftPx =
    worksRegisterPanelLeftPx + (worksRegisterOpen ? worksRegisterTotalWidth : 0)
  const wtlAdminEmptyPanelLeftPx =
    civilBoardPanelLeftPx + (civilBoardOpen ? civilBoardTotalWidth : 0)
  const fmsLinkagePanelLeftPx =
    wtlAdminEmptyPanelLeftPx + (wtlAdminEmptyOpen ? wtlAdminEmptyTotalWidth : 0)
  const fmsLinkageDetailLeftPx =
    fmsLinkagePanelLeftPx + (fmsLinkageOpen ? fmsLinkagePanelWidth : 0)
  const privateLandAnalysisPanelLeftPx =
    fmsLinkageDetailLeftPx + (fmsLinkageDetailOpen ? fmsLinkageDetailWidth : 0)
  const privateLandAnalysisDetailLeftPx =
    privateLandAnalysisPanelLeftPx + (privateLandAnalysisOpen ? privateLandAnalysisPanelWidth : 0)
  const userDataUploadPanelLeftPx =
    privateLandAnalysisDetailLeftPx + (privateLandAnalysisDetailOpen ? privateLandAnalysisDetailWidth : 0)
  const myMapPanelLeftPx =
    userDataUploadPanelLeftPx + (userDataUploadOpen ? userDataUploadPanelWidth : 0)
  const myMapDetailLeftPx = myMapPanelLeftPx + (myMapOpen ? myMapPanelWidth : 0)
  const drawingDisplayPanelLeftPx =
    myMapDetailLeftPx + (myMapDetailOpen ? myMapDetailWidth : 0)
  const cadastralResurveyPanelLeftPx =
    drawingDisplayPanelLeftPx + (drawingDisplayOpen ? drawingDisplayPanelWidth : 0)
  const cadastralResurveyDetailLeftPx =
    cadastralResurveyPanelLeftPx + (cadastralResurveyOpen ? cadastralResurveyPanelWidth : 0)
  const landArchivePanelLeftPx =
    cadastralResurveyDetailLeftPx + (cadastralResurveyDetailOpen ? cadastralResurveyDetailWidth : 0)
  const landArchiveDetailLeftPx =
    landArchivePanelLeftPx + (landArchiveOpen ? landArchivePanelWidth : 0)
  const individualLandPricePanelLeftPx =
    landArchiveDetailLeftPx + (landArchiveDetailOpen ? landArchiveDetailWidth : 0)
  const individualLandPriceDetailLeftPx =
    individualLandPricePanelLeftPx + (individualLandPriceOpen ? individualLandPricePanelWidth : 0)
  const realTransactionPricePanelLeftPx =
    individualLandPriceDetailLeftPx +
    (individualLandPriceDetailOpen ? individualLandPriceDetailWidth : 0)
  const realTransactionPriceDetailLeftPx =
    realTransactionPricePanelLeftPx +
    (realTransactionPriceOpen ? realTransactionPricePanelWidth : 0)
  const developmentChargePanelLeftPx =
    realTransactionPriceDetailLeftPx +
    (realTransactionPriceDetailOpen ? realTransactionPriceDetailWidth : 0)
  const developmentChargeDetailLeftPx =
    developmentChargePanelLeftPx + (developmentChargeOpen ? developmentChargePanelWidth : 0)
  const cadastralControlPointPanelLeftPx =
    developmentChargeDetailLeftPx +
    (developmentChargeDetailOpen ? developmentChargeDetailWidth : 0)
  const cadastralControlPointDetailLeftPx =
    cadastralControlPointPanelLeftPx +
    (cadastralControlPointOpen ? cadastralControlPointPanelWidth : 0)
  const riverIllegalOccupationPanelLeftPx =
    cadastralControlPointDetailLeftPx +
    (cadastralControlPointDetailOpen ? cadastralControlPointDetailWidth : 0)
  const riverIllegalOccupationDetailLeftPx =
    riverIllegalOccupationPanelLeftPx +
    (riverIllegalOccupationOpen ? riverIllegalOccupationPanelWidth : 0)
  const odorDashboard2PanelLeftPx =
    riverIllegalOccupationDetailLeftPx +
    (riverIllegalOccupationDetailOpen ? riverIllegalOccupationDetailWidth : 0)
  const odorAlertPanelLeftPx =
    odorDashboard2PanelLeftPx + (odorDashboard2Open ? odorDashboard2TotalWidth : 0)
  const odorAlertView2PanelLeftPx =
    odorAlertPanelLeftPx + (odorAlertOpen ? odorAlertTotalWidth : 0)
  const odorAdminV2PanelLeftPx =
    odorAlertView2PanelLeftPx + (odorAlertView2Open ? odorAlertView2TotalWidth : 0)
  const odorReportViewPanelLeftPx =
    odorAdminV2PanelLeftPx + odorAdminV2TotalWidth
  const odorSystemStatusPanelLeftPx =
    odorReportViewPanelLeftPx + (odorReportViewOpen ? odorReportViewTotalWidth : 0)
  const populationChangePanelLeftPx =
    odorSystemStatusPanelLeftPx + (odorSystemStatusOpen ? odorSystemStatusTotalWidth : 0)
  const populationChangeDetailLeftPx =
    populationChangePanelLeftPx + (populationChangeOpen ? populationChangePanelWidth : 0)
  const mapPaddingLeft = SIDEBAR_WIDTH + totalListPanelWidth
  /** 패딩은 useLayoutEffect — 자식 useEffect(도로대장 fit 등)보다 먼저 적용되어야 함.
   * 거리뷰 ON일 때만 맵 중심(A)을 새 센터마크 위치에 맞춤.
   * 상하 분할 override([0,0,0,0])가 있으면 왼쪽 패딩을 넣지 않음(스페이서와 이중 패딩 방지). */
  useLayoutEffect(() => {
    const apply = () => {
      // 맵 미준비여도 최소화 독·축척 등 플로팅이 리스트/상세 폭을 따라가도록 먼저 반영
      setMapPaddingLeft?.((prev) => (prev === mapPaddingLeft ? prev : mapPaddingLeft))
      const map = mapInstanceRef?.current
      if (!map) return
      const override = mapViewPaddingOverrideRef?.current
      const padding: [number, number, number, number] =
        override ?? [0, 0, mapPaddingBottomRef?.current ?? 0, mapPaddingLeft]
      if (mapSplitSecondaryKind === "streetView") {
        applyViewPaddingPreservingVisualCenter(map, padding)
      } else {
        map.getView().padding = padding
      }
    }
    if (applyMapViewPaddingRef) {
      applyMapViewPaddingRef.current = apply
    }
    apply()
    return () => {
      if (applyMapViewPaddingRef) applyMapViewPaddingRef.current = null
    }
  }, [
    applyMapViewPaddingRef,
    mapPaddingBottomRef,
    mapViewPaddingOverrideRef,
    mapPaddingLeft,
    mapInstanceRef,
    setMapPaddingLeft,
    mapSplitSecondaryKind,
  ])

  useEffect(() => {
    setRiverBasicPlanPanelOpen?.(riverBasicPlanOpen)
    setRiverBasicPlanSelectedRiver?.(selectedRiverName)
  }, [setRiverBasicPlanPanelOpen, setRiverBasicPlanSelectedRiver, riverBasicPlanOpen, selectedRiverName])

  /** 기본계획 열릴 때 마지막 기준(없으면 하천). 목록 닫혀도 기본보기의 상세 선택은 유지 */
  useEffect(() => {
    if (riverBasicPlanOpen) {
      if (riverBasicPlanListAxis == null) {
        setRiverBasicPlanListAxis(readRiverBasicPlanListAxis())
      }
      return
    }
    setRiverBasicPlanListAxis(null)
    if (!riverDefaultViewActive) {
      setRiverPlanTab("river")
      setRiverBasicPlanPreferredPlan(null)
      setSelectedRiverName("")
    }
  }, [riverBasicPlanOpen, riverDefaultViewActive])

  useEffect(() => {
    setUsageDataAsPanelOpen?.(usageDataAsOpen)
    // 패널 닫힘·시스템(메인) 이탈 후 재진입 시 점용 레이어만 켜져 클릭 무반응 되는 것 방지
    if (!usageDataAsOpen) {
      clearUsageDataAsWmsLayers(setVisibleLayerNames)
    }
  }, [setUsageDataAsPanelOpen, usageDataAsOpen, setVisibleLayerNames])

  useEffect(() => {
    setOccupationLedgerPanelOpen?.(occupationLedgerOpen)
    /** 버튼·기본보기가 켜져 있으면 점용 WMS는 끄지 않음 */
    const defaultKind = resolveSystemDefaultLayersKind(systemKeyFromUrl)
    const keepDefaults =
      riverDefaultViewActive ||
      (systemDefaultLayersOn &&
        (defaultKind === "river" || defaultKind === "build"))
    if (!occupationLedgerOpen && !keepDefaults) {
      clearOccupationLedgerWmsLayers(setVisibleLayerNames, {
        serEng: occupationLedgerSerEng,
      })
    }
  }, [
    setOccupationLedgerPanelOpen,
    occupationLedgerOpen,
    riverDefaultViewActive,
    systemDefaultLayersOn,
    systemKeyFromUrl,
    setVisibleLayerNames,
    occupationLedgerSerEng,
  ])

  /** 하천·건설 기본보기 — 목록 패널 없이도 점용 지도 클릭 → 왼쪽 상세 */
  useEffect(() => {
    if (occupationLedgerOpen) return
    if (!riverDefaultViewActive && !buildDefaultViewActive) return
    const pickRef = mapContext?.applyOccupationLedgerMapPickRef
    if (!pickRef) return
    pickRef.current = (pick) => {
      const rawKey = String(pick?.rowKey ?? "").trim()
      if (!rawKey) return
      const fromPick = String(pick?.serEng ?? "").trim()
      const serEng: OccupationLedgerSerEng =
        (isOccupationLedgerSerEng(fromPick) ? fromPick : null) ??
        (riverDefaultViewActive ? riverDefaultOccupationSerEng : null) ??
        buildOccupationDetailSerEng ??
        "roadOccupationLedger"
      if (buildDefaultViewActive) {
        setBuildOccupationDetailSerEng(serEng)
      }
      const opts = Array.isArray(pick?.overlapOptions) ? pick.overlapOptions : []
      if (opts.length > 1) {
        mapContext?.setOccupationLedgerMapHitOptions?.(opts)
      }
      void (async () => {
        let rowKey = rawKey
        try {
          const res = await call("", "POST", {
            service: "occupationLedgerService",
            action: "resolveOccupationLedgerRowKey",
            params: { key: rawKey, serEng },
          })
          const data = res?.data ?? res
          const resolved = String(data?.key ?? "").trim()
          if (resolved) rowKey = resolved
        } catch {
          /* 원본 키로 상세 오픈 */
        }
        setOccupationLedgerDetailId(rowKey)
      })()
    }
    return () => {
      pickRef.current = null
    }
  }, [
    riverDefaultViewActive,
    buildDefaultViewActive,
    occupationLedgerOpen,
    mapContext,
    riverDefaultOccupationSerEng,
    buildOccupationDetailSerEng,
  ])

  /** 건설 기본보기 끄면 점용 상세·serEng 초기화 */
  useEffect(() => {
    if (buildDefaultViewActive) return
    if (occupationLedgerOpen) return
    setBuildOccupationDetailSerEng(null)
    if (!riverDefaultViewActive) {
      setOccupationLedgerDetailId(null)
    }
  }, [buildDefaultViewActive, occupationLedgerOpen, riverDefaultViewActive])

  useEffect(() => {
    setUseFeePanelOpen?.(useFeeOpen)
  }, [setUseFeePanelOpen, useFeeOpen])

  useEffect(() => {
    setRoadLedgerPanelOpen?.(roadLedgerOpen)
  }, [setRoadLedgerPanelOpen, roadLedgerOpen])

  const prevRoadNetworkOpenRef = useRef(roadNetworkOpen)
  useEffect(() => {
    setLocalRoadLedgerPanelOpen?.(localRoadLedgerOpen)
  }, [setLocalRoadLedgerPanelOpen, localRoadLedgerOpen])

  useEffect(() => {
    setRoadNetworkPanelOpen?.(roadNetworkOpen)
    const wasOpen = prevRoadNetworkOpenRef.current
    prevRoadNetworkOpenRef.current = roadNetworkOpen
    /** 목록을 닫을 때만 정리. 기본 합쳐보기면 선택만 비우고 망도 레이어는 유지·복구 */
    if (!roadNetworkOpen && wasOpen) {
      setRoadNetworkSelectedId?.(null)
      setRoadNetworkOverlayRows?.([])
      setSpatialDrawRequest?.(null)
      setSpatialFilterWkt?.(null)
      setRoadNetworkPointPickActive?.(false)
      setRoadNetworkDraftSitePoint?.(null)
      setRoadNetworkSitePointKind?.(null)
      setRoadNetworkEndpointMarkers?.(null)
      setRoadNetworkFocusedSitePointKey?.(null)
      if (mapContext?.roadNetworkPointPickRef) {
        mapContext.roadNetworkPointPickRef.current = null
      }
      /**
       * applyRoadNetworkMapPickRef 는 여기서 비우지 않는다.
       * 목록 닫힘 → 기본보기 pick 훅이 다시 등록하는데, 이 effect가 뒤에서 null 하면
       * 목록 없는 클릭이 영구히 죽는다. ListPanel·기본보기 훅 cleanup/등록에 맡긴다.
       */
      if (!setVisibleLayerNames) return
      if (roadDefaultViewActive) {
        /** ListPanel unmount·필터 잔여를 기본 묶음으로 복구 */
        if (setVisibleLayerNames) {
          const setVisible = setVisibleLayerNames
          void fetchRoadSystemDefaultLayerPrefs().then((roadPrefs) => {
            applySystemDefaultLayers("road", setVisible, {
              roadNetworkSourceMode: roadNetworkSourceMode ?? "legacy",
              roadPrefs,
            })
          })
        }
      } else {
        clearRoadNetworkWmsLayers(setVisibleLayerNames)
      }
    }
  }, [
    roadNetworkOpen,
    roadDefaultViewActive,
    roadNetworkSourceMode,
    setRoadNetworkPanelOpen,
    setRoadNetworkSelectedId,
    setRoadNetworkOverlayRows,
    setSpatialDrawRequest,
    setSpatialFilterWkt,
    setRoadNetworkPointPickActive,
    setRoadNetworkDraftSitePoint,
    setRoadNetworkSitePointKind,
    setRoadNetworkEndpointMarkers,
    setRoadNetworkFocusedSitePointKey,
    mapContext?.roadNetworkPointPickRef,
    setVisibleLayerNames,
  ])

  /** 상수↔하수 등 공사대장 종류 전환 시 이전 레이어 선택·목록을 비움 */
  const prevConsLedgerKindRef = useRef(consLedgerKind)
  useEffect(() => {
    const prev = prevConsLedgerKindRef.current
    prevConsLedgerKindRef.current = consLedgerKind
    if (!prev || !consLedgerKind || prev === consLedgerKind) return
    setRiverConstructionLedgerSelectedId?.(null)
    setRiverConstructionLedgerRows?.([])
    setRiverConstructionLedgerOverlayRows?.([])
    setRiverConstructionLedgerRiverFocus?.(null)
    setRiverConstructionLedgerGeomEditingId?.(null)
  }, [
    consLedgerKind,
    setRiverConstructionLedgerRows,
    setRiverConstructionLedgerSelectedId,
    setRiverConstructionLedgerOverlayRows,
    setRiverConstructionLedgerRiverFocus,
    setRiverConstructionLedgerGeomEditingId,
  ])

  useEffect(() => {
    setRiverConstructionLedgerPanelOpen?.(riverLedgerPanelOpen)
    if (!riverConstructionLedgerOpen) {
      setRiverConstructionLedgerSelectedId?.(null)
      setRiverConstructionLedgerOverlayRows?.([])
      setRiverConstructionLedgerSelectedRiver?.(null)
      setRiverConstructionLedgerRiverFocus?.(null)
      setRiverConstructionLedgerGeomEditingId?.(null)
      setSpatialDrawRequest?.(null)
      setSpatialFilterWkt?.(null)
    }
  }, [
    riverLedgerPanelOpen,
    riverConstructionLedgerOpen,
    setRiverConstructionLedgerPanelOpen,
    setRiverConstructionLedgerSelectedId,
    setRiverConstructionLedgerOverlayRows,
    setRiverConstructionLedgerSelectedRiver,
    setRiverConstructionLedgerRiverFocus,
    setRiverConstructionLedgerGeomEditingId,
    setSpatialDrawRequest,
    setSpatialFilterWkt,
  ])

  const prevRoadLedgerOpenRef = useRef(roadLedgerOpen)
  useEffect(() => {
    const wasOpen = prevRoadLedgerOpenRef.current
    prevRoadLedgerOpenRef.current = roadLedgerOpen
    if (!roadLedgerOpen && wasOpen) {
      setRoadLedgerIdentifyRow?.(null)
      setRoadLedgerFacilityModal?.(null)
    }
  }, [roadLedgerOpen, setRoadLedgerIdentifyRow, setRoadLedgerFacilityModal])

  /** 기본 합쳐보기 종료 시 상세·강조만 비움(레이어는 메뉴 전환·시스템 이탈 훅이 처리) */
  const prevRoadDefaultViewRef = useRef(roadDefaultViewActive)
  useEffect(() => {
    const wasActive = prevRoadDefaultViewRef.current
    prevRoadDefaultViewRef.current = roadDefaultViewActive
    if (wasActive && !roadDefaultViewActive) {
      if (!roadLedgerOpen) {
        setRoadLedgerIdentifyRow?.(null)
        setRoadLedgerFacilityModal?.(null)
      }
      if (!roadNetworkOpen) {
        setRoadNetworkSelectedId?.(null)
        setRoadNetworkOverlayRows?.([])
      }
    }
  }, [
    roadDefaultViewActive,
    roadLedgerOpen,
    roadNetworkOpen,
    setRoadLedgerIdentifyRow,
    setRoadLedgerFacilityModal,
    setRoadNetworkSelectedId,
    setRoadNetworkOverlayRows,
  ])

  const prevLocalRoadLedgerOpenRef = useRef(localRoadLedgerOpen)
  useEffect(() => {
    const wasOpen = prevLocalRoadLedgerOpenRef.current
    prevLocalRoadLedgerOpenRef.current = localRoadLedgerOpen
    /**
     * 영덕 로컬 도로대장: 목록 on/off 와 상단 «도로대장 켜기»·총괄 가시성을 같이 맞춤.
     * 열면 버튼·레이어 on, 닫으면 버튼·레이어 off(메뉴 clear).
     */
    if (localRoadLedgerOpen && !wasOpen) {
      if (!systemDefaultLayersOn) {
        setSystemDefaultLayersOn?.(true)
      }
      return
    }
    if (!localRoadLedgerOpen && wasOpen) {
      setLocalRoadLedgerIdentifyRow?.(null)
      setLocalRoadLedgerFacilityModal?.(null)
      if (systemDefaultLayersOn) {
        setSystemDefaultLayersOn?.(false)
      }
    }
  }, [
    localRoadLedgerOpen,
    systemDefaultLayersOn,
    setLocalRoadLedgerIdentifyRow,
    setLocalRoadLedgerFacilityModal,
    setSystemDefaultLayersOn,
  ])

  useEffect(() => {
    setRoadCctvPanelOpen?.(roadCctvOpen)
  }, [setRoadCctvPanelOpen, roadCctvOpen])

  useEffect(() => {
    setSafetyFacPanelOpen?.(safetyFacOpen)
  }, [setSafetyFacPanelOpen, safetyFacOpen])

  useEffect(() => {
    setComplaintPanelOpen?.(complaintManagementOpen)
  }, [setComplaintPanelOpen, complaintManagementOpen])

  useEffect(() => {
    setMemoPanelOpen?.(memoManagementOpen)
  }, [setMemoPanelOpen, memoManagementOpen])

  useEffect(() => {
    setGroundwaterPermitPanelOpen?.(groundwaterPermitOpen)
  }, [setGroundwaterPermitPanelOpen, groundwaterPermitOpen])

  useEffect(() => {
    setRoadRewardPanelOpen?.(roadRewardOpen)
  }, [setRoadRewardPanelOpen, roadRewardOpen])

  useEffect(() => {
    if (!roadCctvOpen) {
      setRoadCctvOverlay?.(null)
      setRoadCctvUnderlayMode?.("traffic")
      setRoadCctvExtentWgs84?.(null)
      const id = ROAD_LEDGER_SUMMARY_LAYER_ID.toLowerCase()
      if (!roadLedgerOpen && !roadDefaultViewActive) {
        /** 도로대장 목록·기본 합쳐보기가 총괄 레이어를 쓰는 동안은 건드리지 않음 */
        setVisibleLayerNames?.((prev) => {
          if (!prev.has(id)) return prev
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }
    }
  }, [
    roadCctvOpen,
    roadLedgerOpen,
    roadDefaultViewActive,
    setRoadCctvOverlay,
    setRoadCctvUnderlayMode,
    setRoadCctvExtentWgs84,
    setVisibleLayerNames,
  ])

  /** CCTV 전용 모드: 지도 식별·데이터조회 선택 상태 초기화 */
  useEffect(() => {
    if (!roadCctvOpen) return
    setIdentifyResultList?.(null)
    setIdentifySelectedRow?.(null)
    setDataQueryMapPick?.(null)
  }, [roadCctvOpen, setIdentifyResultList, setIdentifySelectedRow, setDataQueryMapPick])

  /**
   * CCTV 패널: 통행 타일 vs 도로대장 총괄(a0020000) 배타.
   * 도로대장 목록 패널이 동시에 열려 있으면 총괄 레이어는 목록 패널이 유지하므로 여기서 제거하지 않음.
   */
  useEffect(() => {
    if (!roadCctvOpen || !setVisibleLayerNames) return
    const id = ROAD_LEDGER_SUMMARY_LAYER_ID.toLowerCase()
    if (roadCctvUnderlayMode === "roadLedgerSummary") {
      setVisibleLayerNames((prev) => {
        if (prev.has(id)) return prev
        return new Set(prev).add(id)
      })
    } else if (!roadLedgerOpen && !roadDefaultViewActive) {
      setVisibleLayerNames((prev) => {
        if (!prev.has(id)) return prev
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }, [
    roadCctvOpen,
    roadCctvUnderlayMode,
    roadLedgerOpen,
    roadDefaultViewActive,
    setVisibleLayerNames,
  ])

  const handleCloseMap3dData = () => {
    const current = new URLSearchParams(Array.from(searchParams.entries()))
    const opened = openedWindows.filter((w) => w !== MAP_3D_DATA_OPENED_KEY)
    if (opened.length > 0) current.set("opened", opened.join(","))
    else current.delete("opened")
    router.push(`/map?${current.toString()}`)
  }

  type MapUrlUpdates = {
    opened?: string[]
    dataTable?: string | null
    dataKey?: string | number | null
  }

  /**
   * React searchParams·window.location 모두 router.push 직후 한 박자 늦을 수 있음.
   * 마지막 push 쿼리를 ref로 기억해, dataKey 자동선택 등이 닫힌 URL을 다시 push하지 않게 한다.
   * (토글 3번째 클릭: 열림 → 곧이어 꺼짐 레이스)
   */
  const pendingMapQueryRef = useRef<string | null>(null)

  const getLatestMapSearchParams = useCallback(() => {
    if (pendingMapQueryRef.current != null) {
      return new URLSearchParams(pendingMapQueryRef.current)
    }
    if (typeof window !== "undefined") {
      const path = window.location.pathname
      if (path === "/map" || path.endsWith("/map")) {
        return new URLSearchParams(window.location.search)
      }
    }
    return new URLSearchParams(Array.from(searchParams.entries()))
  }, [searchParams])

  const pushMapQuery = useCallback(
    (params: URLSearchParams) => {
      const qs = params.toString()
      pendingMapQueryRef.current = qs
      router.push(`/map?${qs}`)
    },
    [router]
  )

  useEffect(() => {
    if (pendingMapQueryRef.current == null) return
    const pending = new URLSearchParams(pendingMapQueryRef.current)
    const sameOpened = (searchParams.get("opened") ?? "") === (pending.get("opened") ?? "")
    const sameTable = (searchParams.get("dataTable") ?? "") === (pending.get("dataTable") ?? "")
    const sameKey = (searchParams.get("dataKey") ?? "") === (pending.get("dataKey") ?? "")
    if (sameOpened && sameTable && sameKey) {
      pendingMapQueryRef.current = null
    }
  }, [searchParams])

  const updateMapUrl = (updates: MapUrlUpdates) => {
    const current = getLatestMapSearchParams()
    if (updates.opened !== undefined) {
      if (updates.opened.length > 0) current.set("opened", updates.opened.join(","))
      else current.delete("opened")
    }
    if (updates.dataTable !== undefined) {
      if (updates.dataTable != null && updates.dataTable !== "") current.set("dataTable", updates.dataTable)
      else current.delete("dataTable")
    }
    if (updates.dataKey !== undefined) {
      if (updates.dataKey != null && updates.dataKey !== "") current.set("dataKey", String(updates.dataKey))
      else current.delete("dataKey")
    }
    pushMapQuery(current)
  }

  /** 현재 시스템 serviceList — opened 유효성·전환 scrub·접속권한 용 */
  const [systemListForOpened, setSystemListForOpened] = useState<
    { sys_key: string; serviceList?: string[]; sys_is_private?: boolean | null }[]
  >([])
  const {
    ensureSystemAccess,
    deniedOpen: notifAccessDeniedOpen,
    setDeniedOpen: setNotifAccessDeniedOpen,
    deniedSysKey: notifAccessDeniedSysKey,
  } = useSystemAccessGate(systemListForOpened)
  useEffect(() => {
    call("", "POST", { service: "configService", action: "getSystemList", params: {} })
      .then((res) => {
        const data = res?.data ?? res
        const systems = Array.isArray(data?.systems) ? data.systems : []
        setSystemListForOpened(
          systems.map(
            (s: {
              sys_key?: string
              serviceList?: string[]
              sys_is_private?: boolean | null
            }) => ({
              sys_key: String(s?.sys_key ?? "").trim(),
              serviceList: Array.isArray(s?.serviceList) ? s.serviceList : [],
              sys_is_private:
                s?.sys_is_private === true ? true : s?.sys_is_private === false ? false : null,
            })
          )
        )
      })
      .catch(() => setSystemListForOpened([]))
  }, [])

  /** 시스템 전환 시 — 현재 시스템 메뉴에 없는 점용대장 WMS만 끄기 */
  useEffect(() => {
    if (systemListForOpened.length === 0) return
    const serviceList =
      systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)?.serviceList ?? []
    clearForeignOccupationLedgerWmsLayers(setVisibleLayerNames, systemKeyFromUrl, serviceList)
  }, [systemKeyFromUrl, setVisibleLayerNames, systemListForOpened])

  /** 시스템 전환 시 — 현재 시스템 메뉴에 없는 점사용료 WMS만 끄기 */
  useEffect(() => {
    if (systemListForOpened.length === 0) return
    const serviceList =
      systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)?.serviceList ?? []
    clearForeignUseFeeWmsLayers(setVisibleLayerNames, systemKeyFromUrl, serviceList)
  }, [systemKeyFromUrl, setVisibleLayerNames, systemListForOpened])

  /**
   * system 변경 → 레이어 전부 끄기 + 전환 scrub.
   * 부서업무만 바꿀 때(opened 정리)는 지적도·건물 등 우측 레이어는 끄지 않음.
   * 홈→지도 재진입은 remount 로 prev 가 비므로 sessionStorage 마지막 시스템으로 시드.
   */
  const prevSystemKeyRef = useRef<string | undefined>(undefined)
  const seededLastSystemRef = useRef(false)
  /** V2만 기본 대시보드 — 닫은 뒤에는 같은 세션에서 재강제 오픈하지 않음 */
  const odorDefaultOpenedHandledRef = useRef(false)
  const isOdorSystemKey = ODOR_SYSTEM_KEYS.includes(systemKeyFromUrl)
  const openedParamKey = searchParams.get("opened") ?? ""
  useEffect(() => {
    if (!seededLastSystemRef.current) {
      seededLastSystemRef.current = true
      if (prevSystemKeyRef.current === undefined) {
        const last = readLastMapSystemKey()
        if (last != null && last !== "") prevSystemKeyRef.current = last
      }
    }

    const prev = prevSystemKeyRef.current
    const systemChanged =
      prev !== undefined && Boolean(prev) && prev !== systemKeyFromUrl
    prevSystemKeyRef.current = systemKeyFromUrl
    if (systemKeyFromUrl) writeLastMapSystemKey(systemKeyFromUrl)

    if (systemChanged) {
      mapContext?.allLayersOffRef?.current?.()
      if (isOdorSystemKey) odorDefaultOpenedHandledRef.current = false
      /** allLayersOff 직후 시스템 기본 레이어 다시 켬 → WMS 요청 발생 */
      const defaultKind = resolveSystemDefaultLayersKind(systemKeyFromUrl)
      const menuOpen = String(serviceMenuKey ?? "").trim() !== ""
      if (defaultKind && !menuOpen && setVisibleLayerNames) {
        setSystemDefaultLayersOn?.(true)
        void fetchRoadSystemDefaultLayerPrefs().then((roadPrefs) => {
          applySystemDefaultLayers(defaultKind, setVisibleLayerNames, {
            roadNetworkSourceMode: roadNetworkDefaultMode,
            roadPrefs,
          })
          window.setTimeout(() => {
            if (!setVisibleLayerNames) return
            applySystemDefaultLayers(defaultKind, setVisibleLayerNames, {
              roadNetworkSourceMode: roadNetworkDefaultMode,
              roadPrefs,
            })
          }, 0)
        })
      }
    }
    if (!isOdorSystemKey) odorDefaultOpenedHandledRef.current = false

    if (systemListForOpened.length === 0) return

    const target = systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)
    const serviceList = target?.serviceList ?? []
    const current = new URLSearchParams(Array.from(searchParams.entries()))
    const before = current.toString()

    if (systemChanged) {
      scrubMapSearchParamsOnSystemSwitch(current, systemKeyFromUrl, serviceList)
      applyOdorSystemDefaultOpened(current, systemKeyFromUrl)
      if (isOdorSystemKey) odorDefaultOpenedHandledRef.current = true
    } else {
      scrubOpenedNotAllowedForSystem(current, systemKeyFromUrl, serviceList)
      if (isOdorSystemKey && !odorDefaultOpenedHandledRef.current) {
        if (openedParamKey) {
          odorDefaultOpenedHandledRef.current = true
        } else {
          applyOdorSystemDefaultOpened(current, systemKeyFromUrl)
          odorDefaultOpenedHandledRef.current = true
        }
      }
    }

    if (current.toString() === before) return

    router.replace(`/map?${current.toString()}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- system·opened·목록 기준
  }, [
    systemKeyFromUrl,
    openedParamKey,
    systemListForOpened,
    isOdorSystemKey,
    serviceMenuKey,
    roadNetworkDefaultMode,
    setVisibleLayerNames,
    setSystemDefaultLayersOn,
  ])

  const setOpened = (keys: string[]) => {
    updateMapUrl({ opened: keys })
  }

  const handleHideLayerList = () => {
    const next = openedWindows.filter((w) => w !== STANDARD_LIST_OPENED_KEY)
    setOpened(next)
  }

  const handleHideRiverBasicPlan = () => {
    const next = openedWindows.filter((w) => w !== RIVER_BASIC_PLAN_OPENED_KEY)
    setOpened(next)
    setRiverBasicPlanListAxis(null)
    setRiverPlanTab("river")
    setRiverBasicPlanPreferredPlan(null)
    setSelectedRiverName("")
  }

  const handleRiverBasicPlanSelectAxis = (axis: RiverBasicPlanListAxis) => {
    setRiverBasicPlanListAxis(axis)
    writeRiverBasicPlanListAxis(axis)
    setRiverBasicPlanPreferredPlan(null)
    setSelectedRiverName("")
  }

  const handleHideRoadLedger = () => {
    mapContext?.setRoadLedgerIdentifyRow?.(null)
    mapContext?.setRoadLedgerFacilityModal?.(null)
    const next = openedWindows.filter((w) => w !== ROAD_LEDGER_OPENED_KEY)
    setOpened(next)
  }

  const handleHideLocalRoadLedger = () => {
    mapContext?.setLocalRoadLedgerIdentifyRow?.(null)
    mapContext?.setLocalRoadLedgerFacilityModal?.(null)
    const next = openedWindows.filter((w) => w !== LOCAL_ROAD_LEDGER_OPENED_KEY)
    setOpened(next)
  }

  const handleHideRoadNetwork = () => {
    setRoadNetworkSelectedId?.(null)
    setRoadNetworkOverlayRows?.([])
    setSpatialDrawRequest?.(null)
    setSpatialFilterWkt?.(null)
    const next = openedWindows.filter((w) => w !== ROAD_NETWORK_OPENED_KEY)
    setOpened(next)
  }

  const prevDefaultLayersOnRef = useRef(mapContext?.systemDefaultLayersOn ?? true)
  useEffect(() => {
    const on = mapContext?.systemDefaultLayersOn ?? true
    const wasOn = prevDefaultLayersOnRef.current
    prevDefaultLayersOnRef.current = on
    if (wasOn && !on && roadNetworkOpen && systemKeyFromUrl.trim() === "road") {
      handleHideRoadNetwork()
    }
    // handleHideRoadNetwork는 opened 스냅샷을 닫는다. 켜짐이 꺼지는 순간에만 호출한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapContext?.systemDefaultLayersOn, roadNetworkOpen, systemKeyFromUrl])

  const handleHideBikeRoad = () => {
    setBikeRoadRoutes((prev) => prev.filter((r) => !isNewBikeRoadRouteId(r.id)))
    setBikeRoadSelectedId(null)
    const next = openedWindows.filter((w) => w !== BIKE_ROAD_OPENED_KEY)
    setOpened(next)
  }

  useEffect(() => {
    if (!bikeRoadOpen) {
      setBikeRoadRoutes((prev) => prev.filter((r) => !isNewBikeRoadRouteId(r.id)))
      setBikeRoadSelectedId(null)
      return
    }
    let cancelled = false
    void call("", "POST", { service: "bikeRoadService", action: "listRoutes", params: {} })
      .then((res) => {
        if (cancelled) return
        const routes = (res?.data?.routes ?? []) as BikeRoadRoute[]
        setBikeRoadRoutes(Array.isArray(routes) ? routes : [])
      })
      .catch(() => {
        if (!cancelled) setBikeRoadRoutes([])
      })
    return () => {
      cancelled = true
    }
  }, [bikeRoadOpen])

  /** 정비내역 표 칸 입력 — 노선 선택·상세는 건드리지 않고 구간 값만 갱신 */
  const handleChangeBikeRoadMaintenance = (
    routeId: string,
    segmentId: string,
    key: BikeRoadMaintenanceKey,
    value: string
  ) => {
    setBikeRoadRoutes((prev) =>
      patchBikeRoadSegmentMaintenance(prev, routeId, segmentId, key, value)
    )
    void call("", "POST", {
      service: "bikeRoadService",
      action: "saveMaintenance",
      params: { routeId, segmentId, key, value },
    }).catch(() => {
      /* 입력값은 화면에 두고, 다음 조회에서 저장된 값으로 맞춘다 */
    })
  }
  const handleCloseRoadLighting = () => {
    setSecurityLightSelectedKey(null)
    setStreetLightSelectedKey(null)
    setPanelBoxSelectedKey(null)
    const next = openedWindows.filter(
      (w) =>
        w !== ROAD_LIGHTING_OPENED_KEY &&
        w !== "securityLight" &&
        w !== "streetLight" &&
        w !== "panelBox"
    )
    setOpened(next)
  }

  useEffect(() => {
    if (roadLightingOpen) return
    setSecurityLightSelectedKey(null)
    setStreetLightSelectedKey(null)
    setPanelBoxSelectedKey(null)
    setStreetFromPanel(false)
    setPanelFromStreet(false)
  }, [roadLightingOpen])

  useEffect(() => {
    if (roadLightingTab === "panel") return
    setStreetFromPanel(false)
  }, [roadLightingTab])

  useEffect(() => {
    if (roadLightingTab === "street") return
    setPanelFromStreet(false)
  }, [roadLightingTab])

  const handleOpenLinkedStreetLight = useCallback((key: string | null) => {
    if (!key) {
      setStreetFromPanel(false)
      return
    }
    setStreetLightSelectedKey(key)
    setStreetFromPanel(true)
  }, [])

  const handleCloseStreetLightDetail = useCallback(() => {
    setStreetLightSelectedKey(null)
    setStreetFromPanel(false)
  }, [])

  const handlePanelBoxSelectKey = useCallback((key: string | null) => {
    setPanelBoxSelectedKey(key)
    setStreetFromPanel(false)
  }, [])

  const handleOpenLinkedPanelBox = useCallback((key: string | null) => {
    if (!key) {
      setPanelFromStreet(false)
      return
    }
    setPanelBoxSelectedKey(key)
    setPanelFromStreet(true)
  }, [])

  const handleClosePanelBoxDetail = useCallback(() => {
    setPanelBoxSelectedKey(null)
    setPanelFromStreet(false)
  }, [])

  const handleStreetLightSelectKey = useCallback((key: string | null) => {
    setStreetLightSelectedKey(key)
    setPanelFromStreet(false)
  }, [])

  const handleAddBikeRoad = () => {
    const prefix = nextBikeRoadSerialPrefix(bikeRoadRoutes)
    const draft = createEmptyBikeRoadRoute({ routePrefix: prefix })
    setBikeRoadRoutes((prev) => [
      ...prev.filter((r) => !isNewBikeRoadRouteId(r.id)),
      draft,
    ])
    setBikeRoadSelectedId(draft.id)
  }

  const handleSaveBikeRoad = (next: BikeRoadRoute) => {
    void call("", "POST", {
      service: "bikeRoadService",
      action: "saveRoute",
      params: { route: next },
    })
      .then((res) => {
        const routes = (res?.data?.routes ?? []) as BikeRoadRoute[]
        const id = String(res?.data?.id ?? next.id)
        if (Array.isArray(routes)) setBikeRoadRoutes(routes)
        setBikeRoadSelectedId(id)
      })
      .catch(() => {
        /* 저장 실패 시 입력 중인 화면을 유지한다 */
      })
  }

  const handleDeleteBikeRoad = (id: string) => {
    setBikeRoadRoutes((prev) => prev.filter((r) => r.id !== id))
    setBikeRoadSelectedId((cur) => (cur === id ? null : cur))
    if (isNewBikeRoadRouteId(id)) return
    void call("", "POST", {
      service: "bikeRoadService",
      action: "deleteRoute",
      params: { id },
    }).catch(() => {
      void call("", "POST", { service: "bikeRoadService", action: "listRoutes", params: {} }).then(
        (res) => {
          const routes = (res?.data?.routes ?? []) as BikeRoadRoute[]
          if (Array.isArray(routes)) setBikeRoadRoutes(routes)
        }
      )
    })
  }

  const handleCloseRoadUseLedger = () => {
    setRoadUseLedgerDetailId(null)
    const next = openedWindows.filter((w) => w !== ROAD_USE_LEDGER_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseRiverUseLedger = () => {
    setRiverUseLedgerDetailId(null)
    const next = openedWindows.filter((w) => w !== RIVER_USE_LEDGER_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseAerialManage = () => {
    const next = openedWindows.filter(
      (w) => !(AERIAL_MANAGE_KIND_KEYS as readonly string[]).includes(w)
    )
    setAerialGeomFocus(null)
    setOpened(next)
  }

  const handleCloseShootingRequest = () => {
    setShootingRequestDetailId(null)
    setShootingRequestListMode('mine')
    const next = openedWindows.filter(
      (w) => !(SHOOTING_PANEL_KEYS as readonly string[]).includes(w)
    )
    setOpened(next)
  }

  const handleCloseRiverConstructionLedger = () => {
    setRiverConstructionLedgerSelectedId?.(null)
    setRiverConstructionLedgerSelectedRiver?.(null)
    setRiverConstructionLedgerRiverFocus?.(null)
    setRiverConstructionLedgerGeomEditingId?.(null)
    setRiverConstructionLedgerOverlayRows?.([])
    setSpatialDrawRequest?.(null)
    setSpatialFilterWkt?.(null)
    const openedKey = consLedgerKind ? CONS_LEDGER_VARIANTS[consLedgerKind].openedKey : null
    const next = openedWindows.filter((w) => w !== openedKey)
    setOpened(next)
  }

  const handleCloseUsageDataAs = () => {
    setUsageDataAsDetailId(null)
    const next = openedWindows.filter((w) => w !== USAGE_DATA_AS_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseOccupationLedger = () => {
    setOccupationLedgerDetailId(null)
    const next = openedWindows.filter((w) => !isOccupationLedgerOpenedToken(w))
    setOpened(next)
  }

  const handleCloseRoadReward = () => {
    setRoadRewardSelectedId(null)
    setRoadRewardFocusParcelId(null)
    setRoadRewardAutoFitMap(true)
    const next = openedWindows.filter((w) => w !== ROAD_REWARD_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseUnpaidLandCompensation = () => {
    const next = openedWindows.filter((w) => w !== UNPAID_LAND_COMPENSATION_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseRoadFrontageBuilding = () => {
    setRoadFrontageBuildingSelectedId(null)
    const next = openedWindows.filter((w) => w !== ROAD_FRONTAGE_BUILDING_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseSteepSlopeSafety = () => {
    setSteepSlopeSafetySelectedId(null)
    const next = openedWindows.filter((w) => w !== STEEP_SLOPE_SAFETY_OPENED_KEY)
    setOpened(next)
  }

  const handleClosePublicPropertyPermit = () => {
    setPublicPropertyPermitSelectedId(null)
    const next = openedWindows.filter((w) => w !== PUBLIC_PROPERTY_PERMIT_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseRoadFrontageMarker = () => {
    setRoadFrontageMarkerSelectedId(null)
    const next = openedWindows.filter((w) => w !== ROAD_FRONTAGE_MARKER_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseGcp = () => {
    clearGcpCreate()
    setGcpDetailId(null)
    const next = openedWindows.filter((w) => w !== GCP_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseQgisLayerControl = () => {
    const next = openedWindows.filter((w) => w !== QGIS_LAYER_CONTROL_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseIntegratedEditor = () => {
    const next = openedWindows.filter((w) => w !== INTEGRATED_EDITOR_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseMemoManagement = () => {
    setMemoDetailId(null)
    setMemoAddTable(null)
    const next = openedWindows.filter((w) => w !== MEMO_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseWaterAdmin = () => {
    if (!waterAdminMenu) return
    setMemoDetailId(null)
    setMemoAddTable(null)
    setWaterComplaintKey(null)
    setWaterComplaintAdd(false)
    setWaterDetailFocus(null)
    const next = openedWindows.filter((w) => w !== waterAdminMenu.serEng)
    setOpened(next)
  }

  const handleClosePolicyMap = () => {
    const next = openedWindows.filter((w) => w !== POLICY_MAP_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseComplaintManagement = () => {
    setComplaintAddOpen(false)
    mapContext?.setComplaintDetail?.(null)
    setComplaintCatKey(null)
    setComplaintCatTable("")
    setComplaintCatAdd(false)
    setComplaintCatAddTable("")
    setComplaintCatFly(false)
    setComplaintCatDetailFocus(null)
    const next = openedWindows.filter(
      (w) => w !== COMPLAINT_OPENED_KEY && w !== COMPLAINT_COMMON_OPENED_KEY
    )
    setOpened(next)
  }

  const handleCloseBuildPublicLand = () => {
    setBuildPublicLandSelectedId(null)
    const next = openedWindows.filter((w) => w !== BUILD_PUBLIC_LAND_OPENED_KEY)
    setOpened(next)
  }

  // const handleCloseUseLedgerProto = () => { ... } // 점용대장(프) 더미 비활성

  const handleCloseUseFee = () => {
    setUseFeeDetailId(null)
    const next = openedWindows.filter((w) => !isUseFeeOpenedToken(w))
    setOpened(next)
  }

  const handleCloseWtlAdminEmpty = () => {
    setWtlAdminEmptyTotalWidth(0)
    const next = openedWindows.filter((w) => !isWtlAdminEmptyOpenedToken(w))
    setOpened(next)
  }

  const handleCloseGroundwaterPermit = () => {
    setGroundwaterPermitDetailId(null)
    const next = openedWindows.filter((w) => w !== GROUNDWATER_PERMIT_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseWorksInquiry = () => {
    setWorksInquiryTotalWidth(0)
    const next = openedWindows.filter((w) => !isWorksInquiryOpenedToken(w))
    setOpened(next)
  }

  const handleCloseSmallPublicFac = () => {
    setSmallPublicFacTotalWidth(0)
    const next = openedWindows.filter((w) => w !== SMALL_PUBLIC_FAC_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseSmallPublicCandidate = () => {
    setSmallPublicCandidateTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== SMALL_PUBLIC_CANDIDATE_OPENED_KEY))
  }

  const handleCloseSmallPublicInspection = () => {
    setSmallPublicInspectionTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== SMALL_PUBLIC_INSPECTION_OPENED_KEY))
  }

  const handleCloseSmallPublicPlan = () => {
    setSmallPublicPlanTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== SMALL_PUBLIC_PLAN_OPENED_KEY))
  }

  const handleCloseSharedDocs = () => {
    setSharedDocsTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== SHARED_DOCS_OPENED_KEY))
  }

  const handleCloseWorksRegister = () => {
    setWorksRegisterTotalWidth(0)
    const next = openedWindows.filter((w) => w !== WORKS_REGISTER_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseCivilBoard = () => {
    setCivilBoardTotalWidth(0)
    const next = openedWindows.filter((w) => !isCivilBoardOpenedToken(w))
    setOpened(next)
  }

  const handleOpenWorksRegisterProject = (id: string, stage: Parameters<typeof requestWorksRegisterSelect>[1]) => {
    setCivilBoardTotalWidth(0)
    requestWorksRegisterSelect(id, stage)
    const next = openedWindows.filter(
      (w) => !isCivilBoardOpenedToken(w) && w !== WORKS_REGISTER_OPENED_KEY
    )
    setOpened([...next, WORKS_REGISTER_OPENED_KEY])
  }

  const handleCloseOdorDashboard2 = () => {
    setOdorDashboard2TotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== ODOR_DASHBOARD2_OPENED_KEY))
  }

  const handleCloseOdorAlert = () => {
    setOdorAlertTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== ODOR_ALERT_OPENED_KEY))
  }

  const handleCloseOdorAlertView2 = () => {
    setOdorAlertView2TotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== ODOR_ALERT_VIEW2_OPENED_KEY))
  }

  const handleCloseOdorReportView = () => {
    setOdorReportViewTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== ODOR_REPORT_VIEW_OPENED_KEY))
  }

  const handleCloseOdorSystemStatus = () => {
    setOdorSystemStatusTotalWidth(0)
    setOpened(openedWindows.filter((w) => w !== ODOR_SYSTEM_STATUS_OPENED_KEY))
  }

  const handleOpenOdorAlertFromDashboard2 = () => {
    setOdorDashboard2TotalWidth(0)
    setOpened([ODOR_ALERT_VIEW2_OPENED_KEY])
  }

  const handleCloseFmsLinkage = () => {
    setFmsGeomToastMsg(null)
    setFmsLinkageSelectedId?.(null)
    setFmsLinkageOverlayRows?.([])
    const next = openedWindows.filter((w) => !isFmsOpenedToken(w))
    setOpened(next)
  }

  const handleClosePrivateLandAnalysis = () => {
    setOpened(openedWindows.filter((w) => w !== PRIVATE_LAND_ANALYSIS_OPENED_KEY))
  }

  const handleCloseUserDataUpload = () => {
    setOpened(openedWindows.filter((w) => w !== USER_DATA_UPLOAD_OPENED_KEY))
  }

  const handleClosePopulationChange = () => {
    setPopulationChangeDetailSelected(false)
    setOpened(openedWindows.filter((w) => w !== POPULATION_CHANGE_OPENED_KEY))
  }

  const handleCloseMyMap = () => {
    setMyMapCreateOpen(false)
    setMyMapSelectedTable(null)
    setMyMapSeedFiles(null)
    setOpened(openedWindows.filter((w) => w !== MY_MAP_OPENED_KEY))
  }

  const handleCloseMyMapCreate = () => {
    setMyMapCreateOpen(false)
    setMyMapSeedFiles(null)
  }

  const currentSystemHasMyMap = useMemo(() => {
    const serviceList =
      systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)?.serviceList ?? []
    return serviceList.includes("myMap")
  }, [systemListForOpened, systemKeyFromUrl])

  const openMyMapCreateWithFiles = useCallback(
    (files: File[] | null) => {
      if (!currentSystemHasMyMap) {
        window.alert("이 시스템에서는 나의지도를 사용할 수 없습니다.")
        return
      }
      setMyMapSelectedTable(null)
      setMyMapSeedFiles(files)
      setMyMapCreateKey((k) => k + 1)
      setMyMapCreateOpen(true)
      if (!openedWindows.includes(MY_MAP_OPENED_KEY)) {
        setOpened([...openedWindows, MY_MAP_OPENED_KEY])
      }
    },
    [currentSystemHasMyMap, openedWindows, setOpened]
  )
  /** 지도에서 나의지도 레이어 도형 클릭 → 나의지도 패널·상세 패널 열고 해당 행 선택 */
  useEffect(() => {
    const onPick = (e: Event) => {
      const d = (e as CustomEvent<MyMapIdentifyPickDetail>).detail
      const tableName = String(d?.tableName ?? "").trim()
      if (!tableName || !d?.row) return
      if (!currentSystemHasMyMap) return
      setMyMapSelectedTable(tableName)
      setDataQueryMapPick?.({ tableName, row: d.row })
      if (!openedWindows.includes(MY_MAP_OPENED_KEY)) {
        setOpened([...openedWindows, MY_MAP_OPENED_KEY])
      }
    }
    window.addEventListener(MY_MAP_IDENTIFY_PICK_EVENT, onPick)
    return () => window.removeEventListener(MY_MAP_IDENTIFY_PICK_EVENT, onPick)
  }, [currentSystemHasMyMap, openedWindows, setOpened, setDataQueryMapPick])

  const resetMyMapMapFileDrag = useCallback(() => {
    myMapMapFileDragDepthRef.current = 0
    setMyMapMapFileDragOver(false)
  }, [])

  /**
   * 지도 화면 어디에 끌어놓아도(다른 메뉴의 패널·목록·모달 위 포함) 나의지도 레이어 추가 마법사를 연다.
   * 창(window) 단위로 받고, 자기 드롭을 따로 처리하는 곳(나의지도 목록, 다른 업로드 화면 등)은
   * 그쪽 핸들러가 preventDefault/stopPropagation 하므로 건드리지 않는다.
   */
  const myMapDropOpenRef = useRef(openMyMapCreateWithFiles)
  myMapDropOpenRef.current = openMyMapCreateWithFiles
  useEffect(() => {
    if (!currentSystemHasMyMap) return
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files")
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) return
      e.preventDefault()
      myMapMapFileDragDepthRef.current += 1
      setMyMapMapFileDragOver(true)
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      myMapMapFileDragDepthRef.current = Math.max(0, myMapMapFileDragDepthRef.current - 1)
      // 창 밖으로 나가면 relatedTarget 이 null
      if (myMapMapFileDragDepthRef.current === 0 || e.relatedTarget == null) resetMyMapMapFileDrag()
    }
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) return
      // 막지 않으면 브라우저가 파일을 새 탭에서 연다
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy"
    }
    const onDrop = (e: DragEvent) => {
      resetMyMapMapFileDrag()
      if (!hasFiles(e) || e.defaultPrevented) return
      e.preventDefault()
      const files = e.dataTransfer?.files
      const matched = files ? matchMyMapDropFiles(files) : null
      if (!matched) {
        if ((files?.length ?? 0) > 0) {
          window.alert("shp·shx·dbf 파일 세트, zip, Excel(xlsx·xls), CSV 파일을 끌어놓을 수 있습니다.")
        }
        return
      }
      myMapDropOpenRef.current(matched)
    }
    const onEnd = () => resetMyMapMapFileDrag()
    window.addEventListener("dragenter", onEnter)
    window.addEventListener("dragleave", onLeave)
    window.addEventListener("dragover", onOver)
    window.addEventListener("drop", onDrop)
    window.addEventListener("dragend", onEnd)
    return () => {
      window.removeEventListener("dragenter", onEnter)
      window.removeEventListener("dragleave", onLeave)
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("drop", onDrop)
      window.removeEventListener("dragend", onEnd)
      resetMyMapMapFileDrag()
    }
  }, [currentSystemHasMyMap, resetMyMapMapFileDrag])

  const handleCloseDrawingDisplay = () => {
    setOpened(openedWindows.filter((w) => w !== DRAWING_DISPLAY_OPENED_KEY))
  }

  const handleCloseCadastralResurvey = () => {
    setCadastralResurveyDistrictId(null)
    setOpened(openedWindows.filter((w) => w !== CADASTRAL_RESURVEY_OPENED_KEY))
  }

  const handleCloseLandArchive = () => {
    setLandArchiveId(null)
    setOpened(openedWindows.filter((w) => w !== LAND_ARCHIVE_OPENED_KEY))
  }

  const handleCloseIndividualLandPrice = () => {
    setIndividualLandPricePnu(null)
    setOpened(openedWindows.filter((w) => w !== INDIVIDUAL_LAND_PRICE_OPENED_KEY))
  }

  const handleCloseRealTransactionPrice = () => {
    setRealTransactionPriceUmd(null)
    setOpened(openedWindows.filter((w) => w !== REAL_TRANSACTION_PRICE_OPENED_KEY))
  }

  const handleCloseDevelopmentCharge = () => {
    setDevelopmentChargeAreaId(null)
    setOpened(openedWindows.filter((w) => w !== DEVELOPMENT_CHARGE_OPENED_KEY))
  }

  const handleCloseCadastralControlPoint = () => {
    setCadastralControlPointId(null)
    setOpened(openedWindows.filter((w) => w !== CADASTRAL_CONTROL_POINT_OPENED_KEY))
  }

  const handleCloseRiverIllegalOccupation = () => {
    setRiverIllegalOccupationSelectedId(null)
    setOpened(openedWindows.filter((w) => w !== RIVER_ILLEGAL_OCCUPATION_OPENED_KEY))
  }

  useEffect(() => {
    if (!roadUseLedgerOpen) setRoadUseLedgerDetailId(null)
  }, [roadUseLedgerOpen])

  useEffect(() => {
    if (!mapContext?.roadNetworkSelectedId) return
    const inRows = (mapContext.roadNetworkRows ?? []).some(
      (r) => r.id === mapContext.roadNetworkSelectedId
    )
    const inOverlay = (mapContext.roadNetworkOverlayRows ?? []).some(
      (r) => r.id === mapContext.roadNetworkSelectedId
    )
    if (roadNetworkOpen && !inRows) {
      setRoadNetworkSelectedId?.(null)
      return
    }
    if (roadDefaultViewActive && !inRows && !inOverlay) {
      setRoadNetworkSelectedId?.(null)
    }
  }, [
    roadNetworkOpen,
    roadDefaultViewActive,
    mapContext?.roadNetworkSelectedId,
    mapContext?.roadNetworkRows,
    mapContext?.roadNetworkOverlayRows,
    setRoadNetworkSelectedId,
  ])

  useEffect(() => {
    if (!riverUseLedgerOpen) setRiverUseLedgerDetailId(null)
  }, [riverUseLedgerOpen])

  useEffect(() => {
    const selectedId = mapContext?.riverConstructionLedgerSelectedId
    if (!riverConstructionLedgerOpen || !selectedId) return
    if (isNewRiverConstructionLedgerRow({ id: selectedId })) return
    if (
      !(mapContext.riverConstructionLedgerRows ?? []).some((r) => r.id === selectedId)
    ) {
      setRiverConstructionLedgerSelectedId?.(null)
    }
  }, [
    riverConstructionLedgerOpen,
    mapContext?.riverConstructionLedgerSelectedId,
    mapContext?.riverConstructionLedgerRows,
    setRiverConstructionLedgerSelectedId,
  ])

  useEffect(() => {
    if (!usageDataAsOpen) setUsageDataAsDetailId(null)
  }, [usageDataAsOpen])

  useEffect(() => {
    if (!gcpOpen) {
      clearGcpCreate()
      setGcpDetailId(null)
    }
  }, [gcpOpen])

  useEffect(() => {
    if (!occupationLedgerOpen) setOccupationLedgerDetailId(null)
  }, [occupationLedgerOpen])

  useEffect(() => {
    if (!roadDocOpen) {
      setRoadWorkHandbookDetail(null)
      setRoadWorkHandbookMode("target")
      setRoadDocHandbookWide(false)
    }
  }, [roadDocOpen])

  useEffect(() => {
    setOccupationLedgerDetailId(null)
  }, [occupationLedgerSerEng])

  useEffect(() => {
    if (!roadRewardOpen) {
      setRoadRewardSelectedId(null)
      setRoadRewardFocusParcelId(null)
    }
  }, [roadRewardOpen])

  useEffect(() => {
    if (!roadFrontageBuildingOpen) setRoadFrontageBuildingSelectedId(null)
  }, [roadFrontageBuildingOpen])

  useEffect(() => {
    setRoadFrontageBuildingPanelOpen?.(roadFrontageBuildingOpen)
  }, [roadFrontageBuildingOpen, setRoadFrontageBuildingPanelOpen])

  useEffect(() => {
    setRoadFrontageBuildingPanelWidth(ROAD_FRONTAGE_BUILDING_PANEL_DEFAULT_WIDTH)
  }, [])

  useEffect(() => {
    if (!steepSlopeSafetyOpen) setSteepSlopeSafetySelectedId(null)
  }, [steepSlopeSafetyOpen])

  useEffect(() => {
    setSteepSlopeSafetyPanelOpen?.(steepSlopeSafetyOpen)
  }, [steepSlopeSafetyOpen, setSteepSlopeSafetyPanelOpen])

  useEffect(() => {
    if (!publicPropertyPermitOpen) setPublicPropertyPermitSelectedId(null)
  }, [publicPropertyPermitOpen])

  useEffect(() => {
    if (!roadFrontageMarkerOpen) setRoadFrontageMarkerSelectedId(null)
  }, [roadFrontageMarkerOpen])

  useEffect(() => {
    setRoadFrontageMarkerPanelOpen?.(roadFrontageMarkerOpen)
    if (!roadFrontageMarkerOpen) {
      setRoadFrontageMarkerPointPickActive?.(false)
      setRoadFrontageMarkerDraftPoint?.(null)
      mapContext?.setRoadFrontageMarkerPendingItemPick?.(null)
      if (mapContext?.roadFrontageMarkerPointPickRef) {
        mapContext.roadFrontageMarkerPointPickRef.current = null
      }
    }
  }, [
    roadFrontageMarkerOpen,
    setRoadFrontageMarkerPanelOpen,
    setRoadFrontageMarkerPointPickActive,
    setRoadFrontageMarkerDraftPoint,
    mapContext?.roadFrontageMarkerPointPickRef,
    mapContext?.setRoadFrontageMarkerPendingItemPick,
  ])

  // 점용대장(프) 더미 effects 비활성
  // useEffect(() => { if (!useLedgerProtoOpen) { setUseLedgerProtoDetailId(null); setUseLedgerProtoFeeId(null) } }, [useLedgerProtoOpen])
  // useEffect(() => { if (useLedgerProtoOpen) setUseLedgerProtoPanelWidth(...) }, [useLedgerProtoOpen])
  // useEffect(() => { if (useLedgerProtoDetailOpen) setUseLedgerProtoDetailWidth(...) }, [useLedgerProtoDetailOpen])
  // useEffect(() => { if (useLedgerProtoFeeDetailOpen) setUseLedgerProtoFeeWidth(...) }, [useLedgerProtoFeeDetailOpen])
  // useEffect(() => { ... map resize when proto fee open ... }, [...])

  useEffect(() => {
    if (!useFeeOpen) {
      setUseFeeDetailId(null)
      return
    }
    setUseFeePanelWidth(USE_FEE_PANEL_DEFAULT_WIDTH)
  }, [useFeeOpen])

  useEffect(() => {
    if (!wtlAdminEmptyOpen) setWtlAdminEmptyTotalWidth(0)
  }, [wtlAdminEmptyOpen])

  useEffect(() => {
    if (useFeeDetailOpen) {
      setUseFeeDetailWidth(USE_FEE_DETAIL_DEFAULT_WIDTH)
    }
  }, [useFeeDetailOpen])

  useEffect(() => {
    if (!groundwaterPermitOpen) setGroundwaterPermitDetailId(null)
  }, [groundwaterPermitOpen])

  useEffect(() => {
    if (!worksInquiryOpen) setWorksInquiryTotalWidth(0)
  }, [worksInquiryOpen])

  useEffect(() => {
    if (!smallPublicFacOpen) setSmallPublicFacTotalWidth(0)
  }, [smallPublicFacOpen])

  useEffect(() => {
    if (!smallPublicCandidateOpen) setSmallPublicCandidateTotalWidth(0)
  }, [smallPublicCandidateOpen])

  useEffect(() => {
    if (!smallPublicInspectionOpen) setSmallPublicInspectionTotalWidth(0)
  }, [smallPublicInspectionOpen])

  useEffect(() => {
    if (!smallPublicPlanOpen) setSmallPublicPlanTotalWidth(0)
  }, [smallPublicPlanOpen])

  useEffect(() => {
    if (!worksRegisterOpen) setWorksRegisterTotalWidth(0)
  }, [worksRegisterOpen])

  useEffect(() => {
    if (!civilBoardOpen) setCivilBoardTotalWidth(0)
  }, [civilBoardOpen])

  useEffect(() => {
    if (!odorDashboard2Open) setOdorDashboard2TotalWidth(0)
  }, [odorDashboard2Open])

  useEffect(() => {
    if (!odorAlertOpen) setOdorAlertTotalWidth(0)
  }, [odorAlertOpen])

  useEffect(() => {
    if (!odorAlertView2Open) setOdorAlertView2TotalWidth(0)
  }, [odorAlertView2Open])

  useEffect(() => {
    if (!odorReportViewOpen) setOdorReportViewTotalWidth(0)
  }, [odorReportViewOpen])

  useEffect(() => {
    if (!odorSystemStatusOpen) setOdorSystemStatusTotalWidth(0)
  }, [odorSystemStatusOpen])

  useEffect(() => {
    if (!cadastralResurveyOpen) setCadastralResurveyDistrictId(null)
  }, [cadastralResurveyOpen])

  useEffect(() => {
    if (!landArchiveOpen) setLandArchiveId(null)
  }, [landArchiveOpen])

  useEffect(() => {
    if (!individualLandPriceOpen) {
      setIndividualLandPricePnu(null)
      return
    }
    setIndividualLandPricePanelWidth(INDIVIDUAL_LAND_PRICE_PANEL_DEFAULT_WIDTH)
  }, [individualLandPriceOpen])

  useEffect(() => {
    if (!realTransactionPriceOpen) {
      setRealTransactionPriceUmd(null)
      return
    }
    setRealTransactionPricePanelWidth(REAL_TRANSACTION_PRICE_PANEL_DEFAULT_WIDTH)
  }, [realTransactionPriceOpen])

  useEffect(() => {
    if (!developmentChargeOpen) setDevelopmentChargeAreaId(null)
  }, [developmentChargeOpen])

  useEffect(() => {
    if (!cadastralControlPointOpen) setCadastralControlPointId(null)
  }, [cadastralControlPointOpen])

  useEffect(() => {
    if (!riverIllegalOccupationOpen) setRiverIllegalOccupationSelectedId(null)
  }, [riverIllegalOccupationOpen])

  useEffect(() => {
    setRiverIllegalOccupationPanelOpen?.(riverIllegalOccupationOpen)
  }, [riverIllegalOccupationOpen, setRiverIllegalOccupationPanelOpen])

  useEffect(() => {
    if (!radiationShelterOpen) setRadiationShelterDetailId(null)
  }, [radiationShelterOpen])

  useEffect(() => {
    if (!waterPlaySignOpen) setWaterPlaySignDetailId(null)
  }, [waterPlaySignOpen])

  useEffect(() => {
    if (radiationShelterDetailOpen) {
      setRadiationShelterDetailWidth(RADIATION_SHELTER_DETAIL_DEFAULT_WIDTH)
    }
  }, [radiationShelterDetailOpen])

  useEffect(() => {
    if (waterPlaySignDetailOpen) {
      setWaterPlaySignDetailWidth(WATER_PLAY_SIGN_DETAIL_DEFAULT_WIDTH)
    }
  }, [waterPlaySignDetailOpen])

  useEffect(() => {
    setFmsLinkagePanelOpen?.(fmsLinkageOpen)
    if (!fmsLinkageOpen) {
      setFmsLinkageSelectedId?.(null)
      setFmsLinkageOverlayRows?.([])
    }
  }, [
    fmsLinkageOpen,
    setFmsLinkagePanelOpen,
    setFmsLinkageSelectedId,
    setFmsLinkageOverlayRows,
  ])

  useEffect(() => {
    setFmsLinkageSelectedId?.(null)
  }, [systemKeyFromUrl, setFmsLinkageSelectedId])

  useEffect(() => {
    const onToggle = () => {
      setProtoUserAccountOpen((v) => !v)
    }
    const onOpenNotif = () => {
      setProtoUserAccountOpen(true)
    }
    window.addEventListener('ggnr-proto-user-account-toggle', onToggle)
    window.addEventListener('ggnr-proto-user-account-open-notif', onOpenNotif)
    return () => {
      window.removeEventListener('ggnr-proto-user-account-toggle', onToggle)
      window.removeEventListener('ggnr-proto-user-account-open-notif', onOpenNotif)
    }
  }, [])

  const setComplaintDetail = mapContext?.setComplaintDetail

  /** 메모관리로 들어오면 민원 떠 있는 화면만 닫는다. 다른 부서 업무로 갈 때는 둘 다 유지 */
  useEffect(() => {
    if (!memoManagementOpen) return
    setComplaintAddOpen(false)
    setComplaintDetail?.(null)
  }, [memoManagementOpen, setComplaintDetail])

  /** 민원관리로 들어오면 메모 떠 있는 화면만 닫는다 */
  useEffect(() => {
    if (!complaintManagementOpen) return
    setMemoDetailId(null)
    setMemoAddTable(null)
  }, [complaintManagementOpen])

  useEffect(() => {
    setMemoDetailId(null)
    setMemoAddTable(null)
    setWaterComplaintKey(null)
    setWaterComplaintAdd(false)
    setWaterDetailFocus(null)
  }, [waterAdminMenu?.serEng])

  useEffect(() => {
    if (mapContext?.complaintDetail) setComplaintAddOpen(false)
  }, [mapContext?.complaintDetail])

  useEffect(() => {
    if (!mapContext?.complaintDetail && !complaintAddOpen) return
    setMemoDetailId(null)
    setMemoAddTable(null)
  }, [mapContext?.complaintDetail, complaintAddOpen])

  /** 필지분석·변동이력분석에서는 민원·메모 떠 있는 화면을 남기지 않는다 */
  useEffect(() => {
    if (!parcelAnalysisOpen && !changeHistoryOpen) return
    setComplaintAddOpen(false)
    setComplaintDetail?.(null)
    setMemoDetailId(null)
    setMemoAddTable(null)
  }, [parcelAnalysisOpen, changeHistoryOpen, setComplaintDetail])

  /** 도형편집기를 열면 지도에 떠 있던 민원·메모 화면을 닫는다 */
  useEffect(() => {
    const onCloseFloating = () => {
      setComplaintAddOpen(false)
      setComplaintDetail?.(null)
      setMemoDetailId(null)
      setMemoAddTable(null)
    }
    window.addEventListener(MAP_FLOATING_DETAIL_CLOSE_EVENT, onCloseFloating)
    return () => {
      window.removeEventListener(MAP_FLOATING_DETAIL_CLOSE_EVENT, onCloseFloating)
    }
  }, [setComplaintDetail])

  useEffect(() => {
    if (!shootingPanelOpen) {
      setShootingRequestDetailId(null)
      setShootingRequestListMode('mine')
      return
    }
    if (shootingApprovalOpen) {
      setShootingRequestListMode('approval')
    } else if (shootingRequestOpen) {
      setShootingRequestListMode('mine')
    }
  }, [shootingPanelOpen, shootingApprovalOpen, shootingRequestOpen])

  useEffect(() => {
    if (!isUavFamilySystemKey(systemKeyFromUrl) && !shootingUiEnabled) return
    if (searchParams.get('shotForm') !== 'new') return
    const current = new URLSearchParams(Array.from(searchParams.entries()))
    current.delete('shotForm')
    if (shootingRequestOpen || shootingApprovalOpen) {
      // 왼쪽 촬영요청·승인 패널이 이미 열린 경우 → 그 흐름에서 신규 신청
      setShootingRequestListMode('mine')
      setShootingRequestDetailId(SHOOTING_REQUEST_NEW_ID)
    } else {
      // 오른쪽 맵 컨트롤 등 → 목록 패널 없이 신청서 모달만
      setMyInfoShootingModalId(SHOOTING_REQUEST_NEW_ID)
      setShootingRequestDetailId(null)
    }
    router.replace(`/map?${current.toString()}`)
  }, [systemKeyFromUrl, shootingUiEnabled, shootingRequestOpen, shootingApprovalOpen, searchParams, router])

  const openShootingRequestForm = useCallback(() => {
    const current = new URLSearchParams(Array.from(searchParams.entries()))
    current.set('opened', SHOOTING_REQUEST_OPENED_KEY)
    current.set('shotForm', 'new')
    router.push(`/map?${current.toString()}`)
  }, [router, searchParams])

  /** 승인 건 → 촬영형태에 맞는 영상관리 + 활성 신청 연결 */
  const openMediaRegisterFromRequest = useCallback(
    (requestId: string) => {
      if (!isUavAdminSystemKey(systemKeyFromUrl)) return
      const req = findShootingRequest(requestId)
      if (!req) return
      const started = beginMediaRegistration(requestId)
      if (!started) return

      setShootingRequestDetailId(null)

      const kindKey = aerialKindToOpenedKey(shootTypeToAerialKind(req.shootType))
      const next = openedWindows.filter(
        (w) =>
          !(SHOOTING_PANEL_KEYS as readonly string[]).includes(w) &&
          !(AERIAL_MANAGE_KIND_KEYS as readonly string[]).includes(w) &&
          w !== AERIAL_VIEW_OPENED_KEY
      )
      next.push(kindKey)
      setOpened(next)
    },
    [openedWindows, systemKeyFromUrl]
  )

  useEffect(() => {
    if (!buildPublicLandOpen) setBuildPublicLandSelectedId(null)
  }, [buildPublicLandOpen])

  const handleCloseSafetyMap = () => {
    const next = openedWindows.filter((w) => w !== SAFETY_MAP_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseSafetyInfo = () => {
    const next = openedWindows.filter((w) => w !== SAFETY_INFO_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseSafetyWater = () => {
    setSafetyWaterStatsKinds([])
    const next = openedWindows.filter((w) => w !== SAFETY_WATER_OPENED_KEY)
    setOpened(next)
  }

  useEffect(() => {
    if (!safetyWaterOpen) setSafetyWaterStatsKinds([])
  }, [safetyWaterOpen])

  const handleCloseSafetyFac = () => {
    setSafetyFacDetail(null)
    const next = openedWindows.filter((w) => w !== SAFETY_FAC_OPENED_KEY)
    setOpened(next)
  }

  useEffect(() => {
    if (!safetyFacOpen) setSafetyFacDetail(null)
  }, [safetyFacOpen])

  const handleCloseVillagePatrol = () => {
    const next = openedWindows.filter((w) => w !== VILLAGE_PATROL_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseRadiationShelter = () => {
    setRadiationShelterDetailId(null)
    const next = openedWindows.filter((w) => w !== RADIATION_SHELTER_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseWaterPlaySign = () => {
    setWaterPlaySignDetailId(null)
    const next = openedWindows.filter((w) => w !== WATER_PLAY_SIGN_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseSafetyHospitalBed = () => {
    const next = openedWindows.filter((w) => w !== SAFETY_HOSPITAL_BED_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseJsjWaterLevel = () => {
    const next = openedWindows.filter((w) => w !== JSJ_WATER_LEVEL_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseRoadDoc = () => {
    setRoadWorkHandbookDetail(null)
    setRoadWorkHandbookMode("target")
    const next = openedWindows.filter(
      (w) => w !== ROAD_DOC_OPENED_KEY && w !== ROAD_WORK_HANDBOOK_OPENED_KEY
    )
    setOpened(next)
  }

  const handleCloseRoadCctv = () => {
    const next = openedWindows.filter((w) => w !== ROAD_CCTV_OPENED_KEY)
    setOpened(next)
  }

  const handleCloseRoadInfra = () => {
    const next = openedWindows.filter((w) => w !== ROAD_INFRA_OPENED_KEY)
    setOpened(next)
  }

  const handleOpenDataPanel = useCallback(
    (tableName: string) => {
      const current = getLatestMapSearchParams()
      const rawOpened = current.get("opened")?.split(",").filter(Boolean) || []
      const opened = rawOpened.map(normalizeOpenedToken)
      const nextOpened = opened.includes(LIST_VIEW_OPENED_KEY) ? opened : [...opened, LIST_VIEW_OPENED_KEY]
      if (nextOpened.length > 0) current.set("opened", nextOpened.join(","))
      else current.delete("opened")
      if (tableName) current.set("dataTable", tableName)
      else current.delete("dataTable")
      current.delete("dataKey")
      pushMapQuery(current)
    },
    [getLatestMapSearchParams, pushMapQuery]
  )

  const handleClearDataSelection = useCallback(() => {
    const current = getLatestMapSearchParams()
    const rawOpened = current.get("opened")?.split(",").filter(Boolean) || []
    const opened = rawOpened.map(normalizeOpenedToken)
    const next = opened.filter((w) => w !== LIST_VIEW_OPENED_KEY)
    if (next.length > 0) current.set("opened", next.join(","))
    else current.delete("opened")
    current.delete("dataTable")
    current.delete("dataKey")
    pushMapQuery(current)
  }, [getLatestMapSearchParams, pushMapQuery])

  const handleDataKeyChange = (keyValue: string | number | null) => {
    updateMapUrl({ dataKey: keyValue })
  }

  const handleCloseDataPanel = () => {
    if (mapContext?.suppressMapIdentifyUntilRef) {
      mapContext.suppressMapIdentifyUntilRef.current = Date.now() + 400
    }
    const next = openedWindows.filter((w) => w !== LIST_VIEW_OPENED_KEY)
    updateMapUrl({ opened: next, dataTable: null, dataKey: null })
    mapContext?.setIdentifyResultList?.(null)
    setDataQueryMapPick?.(null)
  }

  return (
    <SearchBarOffsetContext.Provider value={searchBarOffset}>
      <PopulationChangeProvider open={populationChangeOpen}>
      <div className="relative w-full h-screen overflow-hidden bg-slate-100">
        <HangulSearchIme />
        {mapContext?.layerRowGeomEdit && (
          <div
            className="pointer-events-none fixed inset-0 z-100 box-border border-2 border-primary/40"
            aria-hidden
          />
        )}
        <div className="absolute inset-0 z-0">{children}</div>
        {/* 지도 화면 어디서든 파일 끌어놓기 → 나의지도 레이어 추가 (화면 전체 안내) */}
        {myMapMapFileDragOver && currentSystemHasMyMap && (
          <div className="pointer-events-none fixed inset-0 z-[200] flex items-center justify-center bg-primary/10 ring-2 ring-inset ring-primary">
            <p className="rounded-md border border-primary/40 bg-background px-3 py-2 text-[12px] font-medium text-primary shadow-sm">
              SHP 세트·Excel·CSV 파일을 놓으면 나의지도 레이어로 추가합니다
            </p>
          </div>
        )}

        <MapSidebar indexLogoSrc={indexLogoSrc} />
        <UsageDataAsNotifBootstrap />
        {parcelAnalysisOpen && <ParcelAnalysisOrchestrator />}
        {changeHistoryOpen && <ChangeHistoryOrchestrator />}

        <div className="relative z-10 pl-[65px] flex h-full pointer-events-none">
          {roadInfraOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadInfraPanelWidth}
                minWidth={ROAD_INFRA_PANEL_MIN_WIDTH}
                maxWidth={ROAD_INFRA_PANEL_MAX_WIDTH}
                leftOffsetPx={roadInfraPanelLeftPx}
                onWidthChange={setRoadInfraPanelWidth}
                className="shadow-none"
              >
                <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-4 py-2.5">
                    <span className="text-sm font-semibold text-foreground">시설관리</span>
                    <button
                      type="button"
                      onClick={handleCloseRoadInfra}
                      className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      title="닫기"
                      aria-label="닫기"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                    <RoadInfraPanel
                      activeTableName={dataTableFromUrl}
                      onOpenDataPanel={handleOpenDataPanel}
                      onClearDataSelection={handleClearDataSelection}
                    />
                  </div>
                </div>
              </MapSideListPanel>
            </div>
          )}
          {parcelAnalysisOpen && parcelAnalysisSidePanelOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={parcelAnalysisPanelWidth}
                minWidth={PARCEL_ANALYSIS_PANEL_MIN_WIDTH}
                maxWidth={PARCEL_ANALYSIS_PANEL_MAX_WIDTH}
                leftOffsetPx={parcelAnalysisPanelLeftPx}
                onWidthChange={setParcelAnalysisPanelWidth}
              >
                <ParcelAnalysisMapSidePanel />
              </MapSideListPanel>
            </div>
          )}
          {changeHistoryOpen && changeHistorySidePanelOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={changeHistoryPanelWidth}
                minWidth={CHANGE_HISTORY_PANEL_MIN_WIDTH}
                maxWidth={CHANGE_HISTORY_PANEL_MAX_WIDTH}
                leftOffsetPx={changeHistoryPanelLeftPx}
                onWidthChange={setChangeHistoryPanelWidth} serEng="dataQuery">
                <ChangeHistorySidePanel />
              </MapSideListPanel>
            </div>
          )}
          {layerListVisible && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={standardListPanelWidth}
                minWidth={STANDARD_LIST_MIN_WIDTH}
                maxWidth={STANDARD_LIST_MAX_WIDTH}
                leftOffsetPx={standardListLeftPx}
                onWidthChange={setStandardListPanelWidth} serEng="dataQuery">
                <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5 shrink-0 bg-background">
                    <span className="text-sm font-semibold text-foreground">레이어 목록</span>
                    <button
                      type="button"
                      onClick={handleHideLayerList}
                      className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      title="닫기"
                      aria-label="닫기"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                    <StandardList
                      activeTableName={dataTableFromUrl}
                      onOpenDataPanel={handleOpenDataPanel}
                      onClearDataSelection={handleClearDataSelection}
                    />
                  </div>
                </div>
              </MapSideListPanel>
            </div>
          )}
          {layerDataPanelOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={layerDataPanelWidth}
                minWidth={LAYER_DATA_PANEL_MIN_WIDTH}
                maxWidth={LAYER_DATA_PANEL_MAX_WIDTH}
                leftOffsetPx={layerDataPanelLeftPx}
                onWidthChange={setLayerDataPanelWidth} serEng="dataQuery">
                <LayerDataPanel
                  dataTable={dataTableFromUrl}
                  onClose={handleCloseDataPanel}
                  onDataKeyChange={handleDataKeyChange}
                  onDataTableChange={handleOpenDataPanel}
                  initialDataKey={dataKeyFromUrl || undefined}
                  useRoadLedgerFacilityListColumns={roadInfraOpen}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverBasicPlanOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={riverBasicPlanListWidth}
                minWidth={RIVER_BASIC_PLAN_LIST_MIN_WIDTH}
                maxWidth={RIVER_BASIC_PLAN_LIST_MAX_WIDTH}
                leftOffsetPx={riverBasicPlanListLeftPx}
                onWidthChange={setRiverBasicPlanListWidth}
              >
                <RiverBasicPlanListPanel
                  tab={riverPlanTab}
                  onTabChange={(nextTab) => {
                    setRiverPlanTab(nextTab)
                    setRiverBasicPlanPreferredPlan(null)
                                  setSelectedRiverName("")
                  }}
                  listAxis={riverBasicPlanListAxis}
                  selectedRiver={selectedRiverName}
                  preferredPlan={riverBasicPlanPreferredPlan}
                  onSelectRiver={(riverName, preferredPlan) => {
                    setRiverBasicPlanPreferredPlan(preferredPlan ?? null)
                    setSelectedRiverName(riverName)
                  }}
                  onChangeAxis={handleRiverBasicPlanSelectAxis}
                  onClose={handleHideRiverBasicPlan}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverBasicPlanDetailOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={riverBasicPlanDetailWidth}
                minWidth={RIVER_BASIC_PLAN_DETAIL_MIN_WIDTH}
                maxWidth={RIVER_BASIC_PLAN_DETAIL_MAX_WIDTH}
                leftOffsetPx={riverBasicPlanDetailLeftPx}
                onWidthChange={setRiverBasicPlanDetailWidth}
              >
                <RiverBasicPlanDetailPanel
                  tab={riverPlanTab}
                  riverName={selectedRiverName}
                  preferredPlan={riverBasicPlanPreferredPlan}
                  onSelectedPlanChange={(plan) => {
                    setRiverBasicPlanPreferredPlan(plan)
                  }}
                  onClose={() => {
                    setRiverBasicPlanPreferredPlan(null)
                    setSelectedRiverName("")
                  }}
                  hidePlanTable={riverBasicPlanListAxis === "byPlan"}
                  reportButtonRiverFolderOnly={riverBasicPlanListAxis === "byPlan"}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadLedgerOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadLedgerListWidth}
                minWidth={ROAD_LEDGER_LIST_MIN_WIDTH}
                maxWidth={ROAD_LEDGER_LIST_MAX_WIDTH}
                leftOffsetPx={roadLedgerListLeftPx}
                onWidthChange={setRoadLedgerListWidth}
              >
                <RoadLedgerListPanel onClose={handleHideRoadLedger} />
              </MapSideListPanel>
            </div>
          )}
          {roadLedgerDetailOpen && mapContext?.roadLedgerIdentifyRow && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadLedgerDetailWidth}
                minWidth={ROAD_LEDGER_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_LEDGER_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadLedgerDetailLeftPx}
                onWidthChange={setRoadLedgerDetailWidth}
                contentClassName="overflow-hidden" serEng="roadNetwork">
                <RoadLedgerDetailPanel
                  row={mapContext.roadLedgerIdentifyRow}
                  onClose={() => mapContext?.setRoadLedgerIdentifyRow?.(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {localRoadLedgerOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={localRoadLedgerListWidth}
                minWidth={LOCAL_ROAD_LEDGER_LIST_MIN_WIDTH}
                maxWidth={LOCAL_ROAD_LEDGER_LIST_MAX_WIDTH}
                leftOffsetPx={localRoadLedgerListLeftPx}
                onWidthChange={setLocalRoadLedgerListWidth}
              >
                <LocalRoadLedgerListPanel onClose={handleHideLocalRoadLedger} />
              </MapSideListPanel>
            </div>
          )}
          {localRoadLedgerOpen && mapContext?.localRoadLedgerIdentifyRow && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={localRoadLedgerDetailWidth}
                minWidth={LOCAL_ROAD_LEDGER_DETAIL_MIN_WIDTH}
                maxWidth={LOCAL_ROAD_LEDGER_DETAIL_MAX_WIDTH}
                leftOffsetPx={localRoadLedgerDetailLeftPx}
                onWidthChange={setLocalRoadLedgerDetailWidth}
                contentClassName="overflow-hidden"
                serEng="localRoadLedger"
              >
                <LocalRoadLedgerDetailPanel
                  row={mapContext.localRoadLedgerIdentifyRow}
                  onClose={() => mapContext?.setLocalRoadLedgerIdentifyRow?.(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadNetworkOpen && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadNetworkListWidth}
                minWidth={ROAD_NETWORK_LIST_MIN_WIDTH}
                maxWidth={ROAD_NETWORK_LIST_MAX_WIDTH}
                leftOffsetPx={roadNetworkListLeftPx}
                onWidthChange={setRoadNetworkListWidth}
                contentClassName="overflow-hidden" serEng="roadNetwork">
                <RoadNetworkListPanel onClose={handleHideRoadNetwork} />
              </MapSideListPanel>
            </div>
          )}
          {roadNetworkDetailOpen && roadNetworkSelectedRow && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadNetworkDetailWidth}
                minWidth={ROAD_NETWORK_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_NETWORK_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadNetworkDetailLeftPx}
                onWidthChange={setRoadNetworkDetailWidth}
                contentClassName="overflow-hidden" serEng="roadNetwork">
                <RoadNetworkDetailPanel
                  row={roadNetworkSelectedRow}
                  onClose={() => {
                    setRoadNetworkSelectedId?.(null)
                    setRoadNetworkOverlayRows?.([])
                  }}
                  overlayLeftPx={roadNetworkListLeftPx}
                  overlayWidthPx={
                    (roadNetworkOpen ? roadNetworkListWidth : 0) +
                    (roadNetworkDetailOpen ? roadNetworkDetailWidth : 0)
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {bikeRoadOpen && (
          <BikeRoadMapOverlay
            open={bikeRoadOpen}
            selectedId={bikeRoadSelectedId}
            routes={bikeRoadRoutes}
            onSelectRoute={(id) => {
              setBikeRoadRoutes((prev) =>
                prev.filter((r) => !isNewBikeRoadRouteId(r.id) || r.id === id)
              )
              setBikeRoadSelectedId(id)
            }}
          />
          )}
          {bikeRoadListOpen && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={bikeRoadListWidth}
                minWidth={BIKE_ROAD_LIST_MIN_WIDTH + BIKE_ROAD_DETAIL_MIN_WIDTH}
                maxWidth={BIKE_ROAD_LIST_MAX_WIDTH + BIKE_ROAD_DETAIL_MAX_WIDTH}
                leftOffsetPx={bikeRoadListLeftPx}
                onWidthChange={setBikeRoadListWidth}
                contentClassName="overflow-hidden"
                serEng="bikeRoad"
              >
                <BikeRoadMaintenancePanel
                  routes={bikeRoadRoutes}
                  selectedRouteId={bikeRoadSelectedId}
                  onChangeCell={handleChangeBikeRoadMaintenance}
                  onOpenRoute={(id) => {
                    setBikeRoadRoutes((prev) =>
                      prev.filter((r) => !isNewBikeRoadRouteId(r.id) || r.id === id)
                    )
                    setBikeRoadSelectedId(id)
                  }}
                  onAdd={handleAddBikeRoad}
                  onClose={handleHideBikeRoad}
                />
              </MapSideListPanel>
            </div>
          )}
          {bikeRoadDetailOpen && bikeRoadSelectedRoute ? (
            <BikeRoadDetailOverlay
              route={bikeRoadSelectedRoute}
              overlayLeftPx={bikeRoadListLeftPx}
              overlayWidthPx={bikeRoadListWidth}
              onClose={() => {
                setBikeRoadRoutes((prev) => prev.filter((r) => !isNewBikeRoadRouteId(r.id)))
                setBikeRoadSelectedId(null)
              }}
              onSave={handleSaveBikeRoad}
              onDelete={handleDeleteBikeRoad}
            />
          ) : null}
          {roadLightingOpen && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadLightingListWidth}
                minWidth={ROAD_LIGHTING_LIST_MIN_WIDTH}
                maxWidth={ROAD_LIGHTING_LIST_MAX_WIDTH}
                leftOffsetPx={roadLightingListLeftPx}
                onWidthChange={setRoadLightingListWidth}
                contentClassName="overflow-hidden"
                serEng="roadLighting"
              >
                <RoadLightingListPanel
                  tab={roadLightingTab}
                  onTabChange={setRoadLightingTab}
                  onClose={handleCloseRoadLighting}
                  securitySelectedKey={securityLightSelectedKey}
                  onSecuritySelectKey={setSecurityLightSelectedKey}
                  streetSelectedKey={streetLightSelectedKey}
                  onStreetSelectKey={handleStreetLightSelectKey}
                  panelSelectedKey={panelBoxSelectedKey}
                  onPanelSelectKey={handlePanelBoxSelectKey}
                  onOpenStreetLight={handleOpenLinkedStreetLight}
                  onOpenPanelBox={handleOpenLinkedPanelBox}
                />
              </MapSideListPanel>
            </div>
          )}
          {securityLightDetailOpen && securityLightParsed?.source === "supply" && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadLightingDetailWidth}
                minWidth={ROAD_LIGHTING_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_LIGHTING_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadLightingDetailLeftPx}
                onWidthChange={setRoadLightingDetailWidth}
                contentClassName="overflow-hidden"
                serEng="roadLighting"
              >
                <SecurityLightSupplyDetailPanel
                  id={securityLightParsed.id}
                  onClose={() => setSecurityLightSelectedKey(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {securityLightDetailOpen && securityLightParsed?.source === "public" && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadLightingDetailWidth}
                minWidth={ROAD_LIGHTING_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_LIGHTING_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadLightingDetailLeftPx}
                onWidthChange={setRoadLightingDetailWidth}
                contentClassName="overflow-hidden"
                serEng="roadLighting"
              >
                <SecurityLightPublicDetailPanel
                  id={securityLightParsed.id}
                  onClose={() => setSecurityLightSelectedKey(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {streetLightDetailOpen && streetLightParsed?.source === "supply" && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadLightingDetailWidth}
                minWidth={ROAD_LIGHTING_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_LIGHTING_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadLightingDetailLeftPx}
                onWidthChange={setRoadLightingDetailWidth}
                contentClassName="overflow-hidden"
                serEng="roadLighting"
              >
                <StreetLightSupplyDetailPanel
                  id={streetLightParsed.id}
                  onClose={handleCloseStreetLightDetail}
                  onOpenPanelBox={handleOpenLinkedPanelBox}
                />
              </MapSideListPanel>
            </div>
          )}
          {streetLightDetailOpen && streetLightParsed?.source === "public" && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadLightingDetailWidth}
                minWidth={ROAD_LIGHTING_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_LIGHTING_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadLightingDetailLeftPx}
                onWidthChange={setRoadLightingDetailWidth}
                contentClassName="overflow-hidden"
                serEng="roadLighting"
              >
                <StreetLightPublicDetailPanel
                  id={streetLightParsed.id}
                  onClose={handleCloseStreetLightDetail}
                />
              </MapSideListPanel>
            </div>
          )}
          {panelBoxDetailOpen && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={roadLightingDetailWidth}
                minWidth={ROAD_LIGHTING_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_LIGHTING_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadLightingDetailLeftPx}
                onWidthChange={setRoadLightingDetailWidth}
                contentClassName="overflow-hidden"
                serEng="roadLighting"
              >
                <PanelBoxDetailPanel
                  id={panelBoxSelectedKey ?? ""}
                  onClose={handleClosePanelBoxDetail}
                  onOpenStreetLight={handleOpenLinkedStreetLight}
                />
              </MapSideListPanel>
            </div>
          )}
          {buildPublicLandOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={buildPublicLandPanelWidth}
                minWidth={BUILD_PUBLIC_LAND_PANEL_MIN_WIDTH}
                maxWidth={BUILD_PUBLIC_LAND_PANEL_MAX_WIDTH}
                leftOffsetPx={buildPublicLandPanelLeftPx}
                onWidthChange={setBuildPublicLandPanelWidth} serEng="buildPublicLand">
                <BuildPublicLandListPanel
                  onClose={handleCloseBuildPublicLand}
                  selectedId={buildPublicLandSelectedId}
                  onSelectId={setBuildPublicLandSelectedId}
                  refreshKey={buildPublicLandListRefreshKey}
                  onAdd={() => setBuildPublicLandSelectedId(LAYER_ROW_NEW_ID)}
                />
              </MapSideListPanel>
            </div>
          )}
          {buildPublicLandOpen && buildPublicLandSelectedId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={buildPublicLandDetailWidth}
                minWidth={BUILD_PUBLIC_LAND_DETAIL_MIN_WIDTH}
                maxWidth={BUILD_PUBLIC_LAND_DETAIL_MAX_WIDTH}
                leftOffsetPx={buildPublicLandDetailLeftPx}
                onWidthChange={setBuildPublicLandDetailWidth}
                contentClassName="overflow-hidden" serEng="buildPublicLand">
                <BuildPublicLandDetailPanel
                  detailId={buildPublicLandSelectedId}
                  onClose={() => setBuildPublicLandSelectedId(null)}
                  onSaved={() => setBuildPublicLandListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => {
                    setBuildPublicLandListRefreshKey((k) => k + 1)
                    setBuildPublicLandSelectedId(newId)
                  }}
                  onDeleted={() => {
                    setBuildPublicLandSelectedId(null)
                    setBuildPublicLandListRefreshKey((k) => k + 1)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadUseLedgerOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadUseLedgerPanelWidth}
                minWidth={ROAD_USE_LEDGER_PANEL_MIN_WIDTH}
                maxWidth={ROAD_USE_LEDGER_PANEL_MAX_WIDTH}
                leftOffsetPx={roadUseLedgerPanelLeftPx}
                onWidthChange={setRoadUseLedgerPanelWidth} serEng="roadUseLedger">
                <RoadUseLedgerListPanel
                  onClose={handleCloseRoadUseLedger}
                  selectedDetailId={roadUseLedgerDetailId}
                  onSelectDetailId={setRoadUseLedgerDetailId}
                  refreshKey={roadUseLedgerListRefreshKey}
                  onAdd={() => setRoadUseLedgerDetailId(LAYER_ROW_NEW_ID)}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadUseLedgerOpen && roadUseLedgerDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadUseLedgerDetailWidth}
                minWidth={ROAD_USE_LEDGER_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_USE_LEDGER_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadUseLedgerDetailLeftPx}
                onWidthChange={setRoadUseLedgerDetailWidth}
                contentClassName="overflow-hidden" serEng="roadUseLedger">
                <RoadUseLedgerDetailPanel
                  detailId={roadUseLedgerDetailId}
                  onClose={() => setRoadUseLedgerDetailId(null)}
                  onSaved={() => setRoadUseLedgerListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => {
                    setRoadUseLedgerListRefreshKey((k) => k + 1)
                    setRoadUseLedgerDetailId(newId)
                  }}
                  onDeleted={() => {
                    setRoadUseLedgerDetailId(null)
                    setRoadUseLedgerListRefreshKey((k) => k + 1)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverUseLedgerOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={riverUseLedgerPanelWidth}
                minWidth={RIVER_USE_LEDGER_PANEL_MIN_WIDTH}
                maxWidth={RIVER_USE_LEDGER_PANEL_MAX_WIDTH}
                leftOffsetPx={riverUseLedgerPanelLeftPx}
                onWidthChange={setRiverUseLedgerPanelWidth} serEng="riverUseLedger">
                <RiverUseLedgerListPanel
                  onClose={handleCloseRiverUseLedger}
                  selectedDetailId={riverUseLedgerDetailId}
                  onSelectDetailId={setRiverUseLedgerDetailId}
                  refreshKey={riverUseLedgerListRefreshKey}
                  onAdd={() => setRiverUseLedgerDetailId(LAYER_ROW_NEW_ID)}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverUseLedgerOpen && riverUseLedgerDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={riverUseLedgerDetailWidth}
                minWidth={RIVER_USE_LEDGER_DETAIL_MIN_WIDTH}
                maxWidth={RIVER_USE_LEDGER_DETAIL_MAX_WIDTH}
                leftOffsetPx={riverUseLedgerDetailLeftPx}
                onWidthChange={setRiverUseLedgerDetailWidth}
                contentClassName="overflow-hidden" serEng="riverUseLedger">
                <RiverUseLedgerDetailPanel
                  detailId={riverUseLedgerDetailId}
                  onClose={() => setRiverUseLedgerDetailId(null)}
                  onSaved={() => setRiverUseLedgerListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => {
                    setRiverUseLedgerListRefreshKey((k) => k + 1)
                    setRiverUseLedgerDetailId(newId)
                  }}
                  onDeleted={() => {
                    setRiverUseLedgerDetailId(null)
                    setRiverUseLedgerListRefreshKey((k) => k + 1)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {aerialManageOpen && (
            <div className="pointer-events-auto relative z-20 shrink-0">
              <MapSideListPanel
                width={aerialManagePanelWidth}
                minWidth={AERIAL_MANAGE_PANEL_MIN_WIDTH}
                maxWidth={AERIAL_MANAGE_PANEL_MAX_WIDTH}
                leftOffsetPx={aerialManagePanelLeftPx}
                onWidthChange={setAerialManagePanelWidth}
                resizable={false}
                className="transition-[width] duration-200 ease-out"
                contentClassName="overflow-hidden"
              >
                <AerialManagePanel
                  kind={aerialManageKind}
                  viewOnly={aerialMediaViewOnly}
                  geomFocus={aerialGeomFocus}
                  onClose={handleCloseAerialManage}
                  onContentWidthChange={(w) => {
                    setAerialManagePanelWidth(
                      Math.min(
                        AERIAL_MANAGE_PANEL_MAX_WIDTH,
                        Math.max(AERIAL_MANAGE_PANEL_MIN_WIDTH, w)
                      )
                    )
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {shootingListOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={shootingRequestPanelWidth}
                minWidth={SHOOTING_REQUEST_PANEL_MIN_WIDTH}
                maxWidth={SHOOTING_REQUEST_PANEL_MAX_WIDTH}
                leftOffsetPx={shootingRequestPanelLeftPx}
                onWidthChange={setShootingRequestPanelWidth}
                resizable={false}
                contentClassName="overflow-hidden"
              >
                <ShootingRequestPanel
                  onClose={handleCloseShootingRequest}
                  selectedDetailId={shootingRequestDetailId}
                  onSelectDetailId={setShootingRequestDetailId}
                  listMode={shootingRequestListMode}
                  onListModeChange={setShootingRequestListMode}
                  hideModeTabs
                />
              </MapSideListPanel>
            </div>
          )}
          {shootingPanelOpen &&
            shootingRequestDetailId &&
            shootingRequestDetailId !== SHOOTING_REQUEST_NEW_ID && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={shootingRequestDetailWidth}
                minWidth={SHOOTING_REQUEST_DETAIL_MIN_WIDTH}
                maxWidth={SHOOTING_REQUEST_DETAIL_MAX_WIDTH}
                leftOffsetPx={shootingRequestDetailLeftPx}
                onWidthChange={setShootingRequestDetailWidth}
                resizable={false}
                contentClassName="overflow-hidden"
              >
                <ShootingRequestDetailPanel
                  detailId={shootingRequestDetailId}
                  onClose={() => {
                    if (shootingRequestOpen) {
                      handleCloseShootingRequest()
                    } else {
                      setShootingRequestDetailId(null)
                    }
                  }}
                  onCreated={(newId) => setShootingRequestDetailId(newId)}
                  listMode={shootingRequestListMode}
                  onStartMediaRegister={
                    shootingRequestListMode === 'approval' ? openMediaRegisterFromRequest : undefined
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {gcpOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={gcpPanelWidth}
                minWidth={GCP_PANEL_MIN_WIDTH}
                maxWidth={GCP_PANEL_MAX_WIDTH}
                leftOffsetPx={gcpPanelLeftPx}
                onWidthChange={setGcpPanelWidth}
                resizable={false}
                contentClassName="overflow-hidden"
                serEng="gcp"
              >
                <GcpListPanel
                  onClose={handleCloseGcp}
                  selectedDetailId={gcpDetailId}
                  onSelectDetailId={(id) => setGcpDetailId(id)}
                  listRefreshKey={gcpListRefreshKey}
                />
              </MapSideListPanel>
            </div>
          )}
          {qgisLayerControlOpen &&
            qgisLayerPortalReady &&
            createPortal(
              <div
                className="pointer-events-auto fixed inset-y-0 right-0 z-55 flex flex-col border-l border-border bg-background shadow-lg"
                style={{ left: qgisLayerControlPanelLeftPx }}
              >
                <SerWriteAccessProvider serEng="qgisLayerControl">
                  <QgisLayerControlPanel onClose={handleCloseQgisLayerControl} />
                </SerWriteAccessProvider>

              </div>,
              document.body
            )}
          {gcpOpen && gcpDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={gcpDetailWidth}
                minWidth={GCP_DETAIL_MIN_WIDTH}
                maxWidth={GCP_DETAIL_MAX_WIDTH}
                leftOffsetPx={gcpDetailLeftPx}
                onWidthChange={setGcpDetailWidth}
                resizable={false}
                contentClassName="overflow-hidden"
                serEng="gcp"
              >
                <GcpDetailPanel
                  detailId={gcpDetailId}
                  onClose={() => {
                    clearGcpCreate()
                    setGcpDetailId(null)
                  }}
                  onCreated={(id) => setGcpDetailId(id)}
                  onSaved={() => setGcpListRefreshKey((k) => k + 1)}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverLedgerPanelOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={riverConstructionLedgerPanelWidth}
                minWidth={RIVER_CONSTRUCTION_LEDGER_PANEL_MIN_WIDTH}
                maxWidth={RIVER_CONSTRUCTION_LEDGER_PANEL_MAX_WIDTH}
                leftOffsetPx={riverConstructionLedgerPanelLeftPx}
                onWidthChange={setRiverConstructionLedgerPanelWidth} serEng={consLedgerSerEng}>
                <RiverConstructionLedgerListPanel
                  key={consLedgerKind ?? "river"}
                  kind="river"
                  onClose={handleCloseRiverConstructionLedger}
                />
              </MapSideListPanel>
            </div>
          )}
          {waterSewerLedgerOpen && (consLedgerKind === "wtl" || consLedgerKind === "swl") && (
            <WtlConstructionLedgerShell
              key={consLedgerKind}
              kind={consLedgerKind}
              leftOffsetPx={riverConstructionLedgerPanelLeftPx}
              onTotalWidthChange={setWaterSewerLedgerWidth}
              onClose={handleCloseRiverConstructionLedger}
            />
          )}
          {riverLedgerPanelOpen && riverConstructionLedgerSelectedRow && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={riverConstructionLedgerDetailWidth}
                minWidth={RIVER_CONSTRUCTION_LEDGER_DETAIL_MIN_WIDTH}
                maxWidth={RIVER_CONSTRUCTION_LEDGER_DETAIL_MAX_WIDTH}
                leftOffsetPx={riverConstructionLedgerDetailLeftPx}
                onWidthChange={setRiverConstructionLedgerDetailWidth}
                contentClassName="overflow-hidden" serEng={consLedgerSerEng}>
                <RiverConstructionLedgerDetailPanel
                  key={`${consLedgerKind ?? "river"}:${riverConstructionLedgerSelectedRow.id}`}
                  kind={consLedgerKind ?? "river"}
                  row={riverConstructionLedgerSelectedRow}
                  onClose={() => {
                    setRiverConstructionLedgerRiverFocus?.(null)
                    setRiverConstructionLedgerGeomEditingId?.(null)
                    setRiverConstructionLedgerSelectedId?.(null)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {usageDataAsOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={usageDataAsPanelWidth}
                minWidth={USAGE_DATA_AS_PANEL_MIN_WIDTH}
                maxWidth={USAGE_DATA_AS_PANEL_MAX_WIDTH}
                leftOffsetPx={usageDataAsPanelLeftPx}
                onWidthChange={setUsageDataAsPanelWidth} serEng="usageDataAs">
                <UsageDataAsListPanel
                  onClose={handleCloseUsageDataAs}
                  selectedDetailId={usageDataAsDetailId}
                  onSelectDetailId={setUsageDataAsDetailId}
                  refreshKey={usageDataAsListRefreshKey}
                  onAdd={() => setUsageDataAsDetailId(LAYER_ROW_NEW_ID)}
                />
              </MapSideListPanel>
            </div>
          )}
          {usageDataAsOpen && usageDataAsDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={usageDataAsDetailWidth}
                minWidth={USAGE_DATA_AS_DETAIL_MIN_WIDTH}
                maxWidth={USAGE_DATA_AS_DETAIL_MAX_WIDTH}
                leftOffsetPx={usageDataAsDetailLeftPx}
                onWidthChange={setUsageDataAsDetailWidth}
                contentClassName="overflow-hidden" serEng="usageDataAs">
                <UsageDataAsDetailPanel
                  detailId={usageDataAsDetailId}
                  onClose={() => setUsageDataAsDetailId(null)}
                  onSelectDetailId={setUsageDataAsDetailId}
                  onSaved={() => setUsageDataAsListRefreshKey((k) => k + 1)}
                  onCreated={(newKey) => {
                    setUsageDataAsListRefreshKey((k) => k + 1)
                    setUsageDataAsDetailId(newKey)
                  }}
                  onDeleted={() => {
                    setUsageDataAsDetailId(null)
                    setUsageDataAsListRefreshKey((k) => k + 1)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {occupationLedgerOpen && occupationLedgerSerEng && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={occupationLedgerPanelWidth}
                minWidth={OCCUPATION_LEDGER_PANEL_MIN_WIDTH}
                maxWidth={OCCUPATION_LEDGER_PANEL_MAX_WIDTH}
                leftOffsetPx={occupationLedgerPanelLeftPx}
                onWidthChange={setOccupationLedgerPanelWidth} serEng={occupationLedgerSerEng}>
                <OccupationLedgerListPanel
                  serEng={occupationLedgerSerEng}
                  onClose={handleCloseOccupationLedger}
                  selectedDetailId={occupationLedgerDetailId}
                  onSelectDetailId={setOccupationLedgerDetailId}
                  refreshKey={occupationLedgerListRefreshKey}
                  onAdd={() => setOccupationLedgerDetailId(LAYER_ROW_NEW_ID)}
                />
              </MapSideListPanel>
            </div>
          )}
          {occupationLedgerDetailOpen &&
            occupationLedgerDetailSerEng &&
            occupationLedgerDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={occupationLedgerDetailWidth}
                minWidth={OCCUPATION_LEDGER_DETAIL_MIN_WIDTH}
                maxWidth={OCCUPATION_LEDGER_DETAIL_MAX_WIDTH}
                leftOffsetPx={occupationLedgerDetailLeftPx}
                onWidthChange={setOccupationLedgerDetailWidth}
                contentClassName="overflow-hidden" serEng={occupationLedgerDetailSerEng}>
                <OccupationLedgerDetailPanel
                  detailId={occupationLedgerDetailId}
                  serEng={occupationLedgerDetailSerEng}
                  onClose={() => setOccupationLedgerDetailId(null)}
                  onSelectDetailId={setOccupationLedgerDetailId}
                  onSaved={() => setOccupationLedgerListRefreshKey((k) => k + 1)}
                  onCreated={(newKey) => {
                    setOccupationLedgerListRefreshKey((k) => k + 1)
                    setOccupationLedgerDetailId(newKey)
                  }}
                  onDeleted={() => {
                    setOccupationLedgerDetailId(null)
                    setOccupationLedgerListRefreshKey((k) => k + 1)
                  }}
                  overlayLeftPx={occupationLedgerPanelLeftPx}
                  overlayWidthPx={
                    (occupationLedgerOpen ? occupationLedgerPanelWidth : 0) +
                    occupationLedgerDetailWidth
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {roadRewardOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadRewardPanelWidth}
                minWidth={ROAD_REWARD_PANEL_MIN_WIDTH}
                maxWidth={ROAD_REWARD_PANEL_MAX_WIDTH}
                leftOffsetPx={roadRewardPanelLeftPx}
                onWidthChange={setRoadRewardPanelWidth} serEng="roadReward">
                <RoadRewardListPanel
                  cases={roadRewardCases}
                  selectedId={roadRewardSelectedId}
                  onCasesChange={setRoadRewardCases}
                  onSelectId={setRoadRewardSelectedId}
                  onFocusParcelId={setRoadRewardFocusParcelId}
                  onAutoFitMapChange={setRoadRewardAutoFitMap}
                  onClose={handleCloseRoadReward}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadRewardOpen && roadRewardSelectedId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadRewardDetailWidth}
                minWidth={ROAD_REWARD_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_REWARD_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadRewardDetailLeftPx}
                onWidthChange={setRoadRewardDetailWidth}
                contentClassName="overflow-hidden" serEng="roadReward">
                <RoadRewardDetailPanel
                  caseId={roadRewardSelectedId}
                  cases={roadRewardCases}
                  onCasesChange={setRoadRewardCases}
                  onClose={() => {
                    setRoadRewardSelectedId(null)
                    setRoadRewardFocusParcelId(null)
                  }}
                  onDeleted={() => {
                    setRoadRewardSelectedId(null)
                    setRoadRewardFocusParcelId(null)
                  }}
                  onCaseIdChange={setRoadRewardSelectedId}
                  focusParcelId={roadRewardFocusParcelId}
                  autoFitMap={roadRewardAutoFitMap}
                  overlayLeftPx={roadRewardPanelLeftPx}
                  overlayWidthPx={
                    roadRewardPanelWidth +
                    (roadRewardDetailOpen ? roadRewardDetailWidth : 0)
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {unpaidLandCompensationOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={unpaidLandCompensationPanelWidth}
                minWidth={UNPAID_LAND_COMPENSATION_PANEL_MIN_WIDTH}
                maxWidth={UNPAID_LAND_COMPENSATION_PANEL_MAX_WIDTH}
                leftOffsetPx={unpaidLandCompensationPanelLeftPx}
                onWidthChange={setUnpaidLandCompensationPanelWidth}
                serEng="unpaidLandCompensation"
              >
                <UnpaidLandCompensationListPanel
                  onClose={handleCloseUnpaidLandCompensation}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadFrontageBuildingOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadFrontageBuildingPanelWidth}
                minWidth={ROAD_FRONTAGE_BUILDING_PANEL_MIN_WIDTH}
                maxWidth={ROAD_FRONTAGE_BUILDING_PANEL_MAX_WIDTH}
                leftOffsetPx={roadFrontageBuildingPanelLeftPx}
                onWidthChange={setRoadFrontageBuildingPanelWidth} serEng="roadFrontageBuilding">
                <RoadFrontageBuildingListPanel
                  selectedId={roadFrontageBuildingSelectedId}
                  onSelectId={setRoadFrontageBuildingSelectedId}
                  onAdd={() => setRoadFrontageBuildingSelectedId(ROAD_FRONTAGE_BUILDING_NEW_ID)}
                  onClose={handleCloseRoadFrontageBuilding}
                  refreshKey={roadFrontageBuildingListRefreshKey}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadFrontageBuildingOpen && roadFrontageBuildingSelectedId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadFrontageBuildingDetailWidth}
                minWidth={ROAD_FRONTAGE_BUILDING_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_FRONTAGE_BUILDING_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadFrontageBuildingDetailLeftPx}
                onWidthChange={setRoadFrontageBuildingDetailWidth}
                contentClassName="overflow-hidden" serEng="roadFrontageBuilding">
                <RoadFrontageBuildingDetailPanel
                  key={roadFrontageBuildingSelectedId}
                  ledgerId={roadFrontageBuildingSelectedId}
                  onClose={() => setRoadFrontageBuildingSelectedId(null)}
                  onSaved={() => setRoadFrontageBuildingListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => {
                    setRoadFrontageBuildingListRefreshKey((k) => k + 1)
                    setRoadFrontageBuildingSelectedId(newId)
                  }}
                  onDeleted={() => {
                    setRoadFrontageBuildingSelectedId(null)
                    setRoadFrontageBuildingListRefreshKey((k) => k + 1)
                  }}
                  overlayLeftPx={roadFrontageBuildingPanelLeftPx}
                  overlayWidthPx={
                    roadFrontageBuildingPanelWidth +
                    (roadFrontageBuildingDetailOpen ? roadFrontageBuildingDetailWidth : 0)
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {steepSlopeSafetyOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={steepSlopeSafetyPanelWidth}
                minWidth={STEEP_SLOPE_SAFETY_PANEL_MIN_WIDTH}
                maxWidth={STEEP_SLOPE_SAFETY_PANEL_MAX_WIDTH}
                leftOffsetPx={steepSlopeSafetyPanelLeftPx}
                onWidthChange={setSteepSlopeSafetyPanelWidth}
                serEng={STEEP_SLOPE_SAFETY_OPENED_KEY}
              >
                <SteepSlopeSafetyListPanel
                  selectedId={steepSlopeSafetySelectedId}
                  onSelectId={setSteepSlopeSafetySelectedId}
                  onClose={handleCloseSteepSlopeSafety}
                />
              </MapSideListPanel>
            </div>
          )}
          {steepSlopeSafetyDetailOpen && steepSlopeSafetySelectedId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={steepSlopeSafetyDetailWidth}
                minWidth={STEEP_SLOPE_SAFETY_DETAIL_MIN_WIDTH}
                maxWidth={STEEP_SLOPE_SAFETY_DETAIL_MAX_WIDTH}
                leftOffsetPx={steepSlopeSafetyDetailLeftPx}
                onWidthChange={setSteepSlopeSafetyDetailWidth}
                contentClassName="overflow-hidden"
                serEng={STEEP_SLOPE_SAFETY_OPENED_KEY}
              >
                <SteepSlopeSafetyDetailPanel
                  key={steepSlopeSafetySelectedId}
                  cardId={steepSlopeSafetySelectedId}
                  onSelectId={setSteepSlopeSafetySelectedId}
                  onClose={() => setSteepSlopeSafetySelectedId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {publicPropertyPermitOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={publicPropertyPermitPanelWidth}
                minWidth={PUBLIC_PROPERTY_PERMIT_PANEL_MIN_WIDTH}
                maxWidth={PUBLIC_PROPERTY_PERMIT_PANEL_MAX_WIDTH}
                leftOffsetPx={publicPropertyPermitPanelLeftPx}
                onWidthChange={setPublicPropertyPermitPanelWidth}
                serEng={PUBLIC_PROPERTY_PERMIT_OPENED_KEY}
              >
                <PublicPropertyPermitListPanel
                  selectedId={publicPropertyPermitSelectedId}
                  onSelectId={setPublicPropertyPermitSelectedId}
                  onClose={handleClosePublicPropertyPermit}
                  onAdd={() => setPublicPropertyPermitSelectedId(PUBLIC_PROPERTY_PERMIT_NEW_ID)}
                />
              </MapSideListPanel>
            </div>
          )}
          {publicPropertyPermitDetailOpen && publicPropertyPermitSelectedId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={publicPropertyPermitDetailWidth}
                minWidth={PUBLIC_PROPERTY_PERMIT_DETAIL_MIN_WIDTH}
                maxWidth={PUBLIC_PROPERTY_PERMIT_DETAIL_MAX_WIDTH}
                leftOffsetPx={publicPropertyPermitDetailLeftPx}
                onWidthChange={setPublicPropertyPermitDetailWidth}
                contentClassName="overflow-hidden"
                serEng={PUBLIC_PROPERTY_PERMIT_OPENED_KEY}
              >
                <PublicPropertyPermitDetailPanel
                  key={publicPropertyPermitSelectedId}
                  permitId={publicPropertyPermitSelectedId}
                  onSelectId={setPublicPropertyPermitSelectedId}
                  onClose={() => setPublicPropertyPermitSelectedId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadFrontageMarkerOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadFrontageMarkerPanelWidth}
                minWidth={ROAD_FRONTAGE_MARKER_PANEL_MIN_WIDTH}
                maxWidth={ROAD_FRONTAGE_MARKER_PANEL_MAX_WIDTH}
                leftOffsetPx={roadFrontageMarkerPanelLeftPx}
                onWidthChange={setRoadFrontageMarkerPanelWidth}
                contentClassName="overflow-hidden" serEng="roadFrontageMarker">
                <RoadFrontageMarkerListPanel
                  selectedId={roadFrontageMarkerSelectedId}
                  onSelectId={setRoadFrontageMarkerSelectedId}
                  onAdd={() => setRoadFrontageMarkerSelectedId(ROAD_FRONTAGE_MARKER_NEW_ID)}
                  onClose={handleCloseRoadFrontageMarker}
                  refreshKey={roadFrontageMarkerListRefreshKey}
                />
              </MapSideListPanel>
            </div>
          )}
          {roadFrontageMarkerOpen && roadFrontageMarkerSelectedId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadFrontageMarkerDetailWidth}
                minWidth={ROAD_FRONTAGE_MARKER_DETAIL_MIN_WIDTH}
                maxWidth={ROAD_FRONTAGE_MARKER_DETAIL_MAX_WIDTH}
                leftOffsetPx={roadFrontageMarkerDetailLeftPx}
                onWidthChange={setRoadFrontageMarkerDetailWidth}
                contentClassName="overflow-hidden" serEng="roadFrontageMarker">
                <RoadFrontageMarkerDetailPanel
                  key={roadFrontageMarkerSelectedId}
                  ledgerId={roadFrontageMarkerSelectedId}
                  onClose={() => setRoadFrontageMarkerSelectedId(null)}
                  onSaved={() => setRoadFrontageMarkerListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => {
                    setRoadFrontageMarkerListRefreshKey((k) => k + 1)
                    setRoadFrontageMarkerSelectedId(newId)
                  }}
                  onDeleted={() => {
                    setRoadFrontageMarkerSelectedId(null)
                    setRoadFrontageMarkerListRefreshKey((k) => k + 1)
                  }}
                  overlayLeftPx={roadFrontageMarkerPanelLeftPx}
                  overlayWidthPx={
                    roadFrontageMarkerPanelWidth +
                    (roadFrontageMarkerDetailOpen ? roadFrontageMarkerDetailWidth : 0)
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {shootingUiEnabled &&
            (myInfoShootingModalId != null ||
              (isUavFamilySystemKey(systemKeyFromUrl) &&
                shootingPanelOpen &&
                shootingRequestDetailId === SHOOTING_REQUEST_NEW_ID)) && (
          <ShootingRequestFormModal
            open
            detailId={
              myInfoShootingModalId ??
              (shootingRequestDetailId === SHOOTING_REQUEST_NEW_ID
                ? SHOOTING_REQUEST_NEW_ID
                : null)
            }
            onOpenChange={(o) => {
              if (o) return
              if (myInfoShootingModalId != null) {
                setMyInfoShootingModalId(null)
                return
              }
              if (shootingRequestOpen) {
                handleCloseShootingRequest()
              } else {
                setShootingRequestDetailId(null)
              }
            }}
            onCreated={(newId) => {
              if (myInfoShootingModalId != null) {
                // 신청폼만 연 경우 — 왼쪽 패널 없이 모달에서 접수건 조회로 전환
                setMyInfoShootingModalId(newId)
                return
              }
              setShootingRequestDetailId(newId)
            }}
            onOpenDetail={(id) => {
              setMyInfoShootingModalId(null)
              setProtoUserAccountOpen(false)
              const current = new URLSearchParams(Array.from(searchParams.entries()))
              if (!isUavAdminSystemKey(systemKeyFromUrl)) {
                current.set("system", "uav")
              }
              current.set("opened", SHOOTING_APPROVAL_OPENED_KEY)
              pushMapQuery(current)
              setShootingRequestDetailId(id)
              setShootingRequestListMode("approval")
            }}
          />
          )}
          {policyMapOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={policyMapPanelWidth}
                minWidth={POLICY_MAP_PANEL_MIN_WIDTH}
                maxWidth={POLICY_MAP_PANEL_MAX_WIDTH}
                leftOffsetPx={policyMapPanelLeftPx}
                onWidthChange={setPolicyMapPanelWidth}
              >
                <PolicyMapListPanel onClose={handleClosePolicyMap} />
              </MapSideListPanel>
            </div>
          )}
          {integratedEditorOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={integratedEditorPanelWidth}
                minWidth={INTEGRATED_EDITOR_PANEL_MIN_WIDTH}
                maxWidth={INTEGRATED_EDITOR_PANEL_MAX_WIDTH}
                leftOffsetPx={integratedEditorPanelLeftPx}
                onWidthChange={setIntegratedEditorPanelWidth}
              >
                <IntegratedEditorProjectPanel onClose={handleCloseIntegratedEditor} />
              </MapSideListPanel>
            </div>
          )}
          {memoManagementOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={memoPanelWidth}
                minWidth={MEMO_PANEL_MIN_WIDTH}
                maxWidth={MEMO_PANEL_MAX_WIDTH}
                leftOffsetPx={memoPanelLeftPx}
                onWidthChange={setMemoPanelWidth} serEng="memo">
                <MemoListPanel
                  onClose={handleCloseMemoManagement}
                  selectedDetailId={memoDetailId}
                  onSelectDetailId={(id) => {
                    setMemoAddTable(null)
                    setMemoDetailId(id)
                    setComplaintAddOpen(false)
                    setComplaintDetail?.(null)
                  }}
                  refreshKey={memoListRefreshKey}
                  onAdd={(table) => {
                    setMemoDetailId(null)
                    setMemoAddTable(table)
                    setComplaintAddOpen(false)
                    setComplaintDetail?.(null)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {waterAdminMenu && (
            <WaterAdminShell
              menu={waterAdminMenu}
              leftOffsetPx={waterAdminPanelLeftPx}
              onTotalWidthChange={setWaterAdminPanelWidth}
              onClose={handleCloseWaterAdmin}
              memoDetailId={memoDetailId}
              onSelectMemoDetailId={(id) => {
                setMemoAddTable(null)
                setMemoDetailId(id)
                setComplaintAddOpen(false)
                setComplaintDetail?.(null)
              }}
              memoRefreshKey={memoListRefreshKey}
              onAddMemo={(table) => {
                setMemoDetailId(null)
                setMemoAddTable(table)
                setComplaintAddOpen(false)
                setComplaintDetail?.(null)
                setWaterComplaintKey(null)
                setWaterComplaintAdd(false)
              }}
              complaintRefreshKey={waterComplaintRefreshKey}
              complaintSelectedKey={waterComplaintKey}
              onSelectComplaintKey={(key, fly, focus) => {
                setMemoDetailId(null)
                setMemoAddTable(null)
                setComplaintAddOpen(false)
                setComplaintDetail?.(null)
                setWaterComplaintAdd(false)
                setWaterComplaintFly(fly)
                setWaterComplaintKey(key)
                setWaterDetailFocus(focus ?? null)
              }}
              onAddComplaint={() => {
                setMemoDetailId(null)
                setMemoAddTable(null)
                setComplaintAddOpen(false)
                setComplaintDetail?.(null)
                setWaterComplaintKey(null)
                setWaterComplaintFly(false)
                setWaterDetailFocus(null)
                setWaterComplaintAdd(true)
              }}
            />
          )}
          {complaintManagementOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={complaintPanelWidth}
                minWidth={COMPLAINT_PANEL_MIN_WIDTH}
                maxWidth={COMPLAINT_PANEL_MAX_WIDTH}
                leftOffsetPx={complaintPanelLeftPx}
                onWidthChange={setComplaintPanelWidth} serEng="complaint">
                <ComplaintListPanel
                  commonUi={complaintCommonUi}
                  refreshKey={complaintListRefreshKey}
                  onClose={handleCloseComplaintManagement}
                  categorySelected={
                    complaintCatKey != null && complaintCatTable
                      ? { tableName: complaintCatTable, compKey: complaintCatKey }
                      : null
                  }
                  onSelectCategoryRow={(tableName, compKey, fly, focus) => {
                    setComplaintDetail?.(null)
                    setComplaintAddOpen(false)
                    if (compKey == null) {
                      setComplaintCatKey(null)
                      setComplaintCatTable("")
                      setComplaintCatFly(false)
                      setComplaintCatDetailFocus(null)
                      return
                    }
                    setComplaintCatAdd(false)
                    setComplaintCatTable(tableName)
                    setComplaintCatFly(fly)
                    setComplaintCatDetailFocus(focus ?? null)
                    setComplaintCatKey(compKey)
                  }}
                  onRequestAddCategory={(tableName) => {
                    setComplaintDetail?.(null)
                    setComplaintAddOpen(false)
                    setComplaintCatKey(null)
                    setComplaintCatTable("")
                    setComplaintCatFly(false)
                    setComplaintCatDetailFocus(null)
                    setComplaintCatAddTable(tableName)
                    setComplaintCatAdd(true)
                  }}
                  onRequestAdd={() => {
                    setComplaintDetail?.(null)
                    setMemoDetailId(null)
                    setMemoAddTable(null)
                    setComplaintCatAdd(false)
                    setComplaintCatKey(null)
                    setComplaintAddOpen(true)
                  }}
                />
              </MapSideListPanel>
            </div>
          )}
          {map3dDataOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={map3dDataPanelWidth}
                minWidth={MAP_3D_DATA_PANEL_MIN_WIDTH}
                maxWidth={MAP_3D_DATA_PANEL_MAX_WIDTH}
                leftOffsetPx={map3dPanelLeftPx}
                onWidthChange={setMap3dDataPanelWidth}
              >
                <Map3DDataPanel onClose={handleCloseMap3dData} />
              </MapSideListPanel>
            </div>
          )}
          {safetyMapOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={safetyMapPanelWidth}
                minWidth={SAFETY_MAP_PANEL_MIN_WIDTH}
                maxWidth={SAFETY_MAP_PANEL_MAX_WIDTH}
                leftOffsetPx={safetyMapPanelLeftPx}
                onWidthChange={setSafetyMapPanelWidth}
              >
                <SafetyMapLayerPanel onClose={handleCloseSafetyMap} />
              </MapSideListPanel>
            </div>
          )}
          {safetyInfoOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={safetyInfoPanelWidth}
                minWidth={SAFETY_INFO_PANEL_MIN_WIDTH}
                maxWidth={SAFETY_INFO_PANEL_MAX_WIDTH}
                leftOffsetPx={safetyInfoPanelLeftPx}
                onWidthChange={setSafetyInfoPanelWidth}
              >
                <SafetyInfoLayerPanel onClose={handleCloseSafetyInfo} />
              </MapSideListPanel>
            </div>
          )}
          {safetyWaterOpen && (
            <SafetyWaterShell
              listLeftPx={safetyWaterPanelLeftPx}
              listWidth={safetyWaterPanelWidth}
              listMinWidth={SAFETY_WATER_PANEL_MIN_WIDTH}
              listMaxWidth={SAFETY_WATER_PANEL_MAX_WIDTH}
              onListWidthChange={setSafetyWaterPanelWidth}
              statsLeftPx={safetyWaterStatsLeftPx}
              statsWidth={safetyWaterStatsWidth}
              onStatsWidthChange={setSafetyWaterStatsWidth}
              statsMinWidth={SAFETY_WATER_STATS_MIN_WIDTH}
              statsMaxWidth={SAFETY_WATER_STATS_MAX_WIDTH}
              statsKinds={safetyWaterStatsKinds}
              onStatsKindsChange={setSafetyWaterStatsKinds}
              onClose={handleCloseSafetyWater}
            />
          )}
          {waterPlaySignOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={waterPlaySignPanelWidth}
                minWidth={WATER_PLAY_SIGN_PANEL_MIN_WIDTH}
                maxWidth={WATER_PLAY_SIGN_PANEL_MAX_WIDTH}
                leftOffsetPx={waterPlaySignPanelLeftPx}
                onWidthChange={setWaterPlaySignPanelWidth}
                contentClassName="overflow-hidden" serEng="waterPlaySign">
                <WaterPlaySignPanel
                  onClose={handleCloseWaterPlaySign}
                  selectedDetailId={waterPlaySignDetailId}
                  onSelectDetailId={setWaterPlaySignDetailId}
                  listRefreshKey={waterPlaySignListRefreshKey}
                />
              </MapSideListPanel>
            </div>
          )}
          {waterPlaySignDetailOpen && waterPlaySignDetailId != null && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={waterPlaySignDetailWidth}
                minWidth={WATER_PLAY_SIGN_DETAIL_MIN_WIDTH}
                maxWidth={WATER_PLAY_SIGN_DETAIL_MAX_WIDTH}
                leftOffsetPx={waterPlaySignDetailLeftPx}
                onWidthChange={setWaterPlaySignDetailWidth}
                contentClassName="overflow-hidden" serEng="waterPlaySign">
                <WaterPlaySignDetailPanel
                  detailId={waterPlaySignDetailId}
                  onClose={() => setWaterPlaySignDetailId(null)}
                  onListRefresh={() => setWaterPlaySignListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => setWaterPlaySignDetailId(newId)}
                  onDeleted={() => setWaterPlaySignDetailId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {safetyFacOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={safetyFacPanelWidth}
                minWidth={SAFETY_FAC_PANEL_MIN_WIDTH}
                maxWidth={SAFETY_FAC_PANEL_MAX_WIDTH}
                leftOffsetPx={safetyFacPanelLeftPx}
                onWidthChange={setSafetyFacPanelWidth} serEng="safetyFac">
                <SafetyFacPanel
                  onClose={handleCloseSafetyFac}
                  selectedFacility={safetyFacDetail}
                  onSelectFacility={setSafetyFacDetail}
                />
              </MapSideListPanel>
            </div>
          )}
          {safetyFacOpen && safetyFacDetail && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={safetyFacDetailWidth}
                minWidth={SAFETY_FAC_DETAIL_MIN_WIDTH}
                maxWidth={SAFETY_FAC_DETAIL_MAX_WIDTH}
                leftOffsetPx={safetyFacDetailLeftPx}
                onWidthChange={setSafetyFacDetailWidth}
                contentClassName="overflow-hidden" serEng="radiationShelter">
                <SafetyFacDetailPanel
                  facility={safetyFacDetail}
                  onClose={() => setSafetyFacDetail(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {radiationShelterOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={radiationShelterPanelWidth}
                minWidth={RADIATION_SHELTER_PANEL_MIN_WIDTH}
                maxWidth={RADIATION_SHELTER_PANEL_MAX_WIDTH}
                leftOffsetPx={radiationShelterPanelLeftPx}
                onWidthChange={setRadiationShelterPanelWidth}
                contentClassName="overflow-hidden" serEng="radiationShelter">
                <RadiationShelterPanel
                  onClose={handleCloseRadiationShelter}
                  selectedDetailId={radiationShelterDetailId}
                  onSelectDetailId={setRadiationShelterDetailId}
                  listRefreshKey={radiationShelterListRefreshKey}
                />
              </MapSideListPanel>
            </div>
          )}
          {radiationShelterDetailOpen && radiationShelterDetailId != null && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={radiationShelterDetailWidth}
                minWidth={RADIATION_SHELTER_DETAIL_MIN_WIDTH}
                maxWidth={RADIATION_SHELTER_DETAIL_MAX_WIDTH}
                leftOffsetPx={radiationShelterDetailLeftPx}
                onWidthChange={setRadiationShelterDetailWidth}
                contentClassName="overflow-hidden" serEng="radiationShelter">
                <RadiationShelterDetailPanel
                  detailId={radiationShelterDetailId}
                  onClose={() => setRadiationShelterDetailId(null)}
                  onListRefresh={() => setRadiationShelterListRefreshKey((k) => k + 1)}
                  onCreated={(newId) => setRadiationShelterDetailId(newId)}
                  onDeleted={() => setRadiationShelterDetailId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {villagePatrolOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={villagePatrolPanelWidth}
                minWidth={VILLAGE_PATROL_PANEL_MIN_WIDTH}
                maxWidth={VILLAGE_PATROL_PANEL_MAX_WIDTH}
                leftOffsetPx={villagePatrolPanelLeftPx}
                onWidthChange={setVillagePatrolPanelWidth}
                contentClassName="overflow-hidden" serEng="villagePatrol">
                <VillagePatrolListPanel onClose={handleCloseVillagePatrol} />
              </MapSideListPanel>
            </div>
          )}
          {safetyHospitalBedOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={safetyHospitalBedPanelWidth}
                minWidth={SAFETY_HOSPITAL_BED_PANEL_MIN_WIDTH}
                maxWidth={SAFETY_HOSPITAL_BED_PANEL_MAX_WIDTH}
                leftOffsetPx={safetyHospitalBedPanelLeftPx}
                onWidthChange={setSafetyHospitalBedPanelWidth}
              >
                <SafetyHospitalBadPanel onClose={handleCloseSafetyHospitalBed} />
              </MapSideListPanel>
            </div>
          )}
          {jsjWaterLevelOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={jsjReservoirPanelWidth}
                minWidth={JSJ_RESERVOIR_PANEL_MIN_WIDTH}
                maxWidth={JSJ_RESERVOIR_PANEL_MAX_WIDTH}
                leftOffsetPx={jsjReservoirPanelLeftPx}
                onWidthChange={setJsjReservoirPanelWidth}
              >
                <SafetyJsjReservoirPanel onClose={handleCloseJsjWaterLevel} />
              </MapSideListPanel>
            </div>
          )}
          {roadDocOpen && (
            <RoadWorkHandbookMapProvider
              sessionKey={handbookMapSessionKey(roadWorkHandbookMode, roadWorkHandbookDetail)}
            >
              <div className="contents">
                <div className="pointer-events-auto shrink-0">
                  <MapSideListPanel
                    width={roadDocActivePanelWidth}
                    minWidth={
                      roadDocHandbookWide
                        ? ROAD_DOC_HANDBOOK_PANEL_MIN_WIDTH
                        : ROAD_DOC_PANEL_MIN_WIDTH
                    }
                    maxWidth={
                      roadDocHandbookWide
                        ? ROAD_DOC_HANDBOOK_PANEL_MAX_WIDTH
                        : ROAD_DOC_PANEL_MAX_WIDTH
                    }
                    leftOffsetPx={roadDocPanelLeftPx}
                    onWidthChange={
                      roadDocHandbookWide ? setRoadDocHandbookPanelWidth : setRoadDocPanelWidth
                    }
                    contentClassName="overflow-hidden" serEng="roadWorkHandbook">
                    <RoadDocManualPanel
                      onClose={handleCloseRoadDoc}
                      handbookMode={roadWorkHandbookMode}
                      onHandbookModeChange={setRoadWorkHandbookMode}
                      handbookSelected={roadWorkHandbookDetail}
                      onHandbookSelect={setRoadWorkHandbookDetail}
                      startOnHandbook={handbookDeeplink}
                      onHandbookWideChange={setRoadDocHandbookWide}
                    />
                  </MapSideListPanel>
                </div>
                {roadWorkHandbookDetail && (
                  <div className="pointer-events-auto shrink-0">
                    <MapSideListPanel
                      width={roadWorkHandbookActiveDetailWidth}
                      minWidth={
                        roadWorkHandbookDetailIsTarget
                          ? ROAD_WORK_HANDBOOK_DETAIL_MIN_WIDTH
                          : ROAD_WORK_HANDBOOK_REF_DETAIL_MIN_WIDTH
                      }
                      maxWidth={
                        roadWorkHandbookDetailIsTarget
                          ? ROAD_WORK_HANDBOOK_DETAIL_MAX_WIDTH
                          : ROAD_WORK_HANDBOOK_REF_DETAIL_MAX_WIDTH
                      }
                      leftOffsetPx={roadWorkHandbookDetailLeftPx}
                      onWidthChange={
                        roadWorkHandbookDetailIsTarget
                          ? setRoadWorkHandbookDetailWidth
                          : setRoadWorkHandbookRefDetailWidth
                      }
                      contentClassName="overflow-hidden" serEng="roadWorkHandbook">
                      <RoadWorkHandbookDetailPanel
                        selection={roadWorkHandbookDetail}
                        onClose={() => setRoadWorkHandbookDetail(null)}
                      />
                    </MapSideListPanel>
                  </div>
                )}
                <RoadWorkHandbookMapHandler />
              </div>
            </RoadWorkHandbookMapProvider>
          )}
          {roadCctvOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={roadCctvPanelWidth}
                minWidth={ROAD_CCTV_PANEL_MIN_WIDTH}
                maxWidth={ROAD_CCTV_PANEL_MAX_WIDTH}
                leftOffsetPx={roadCctvPanelLeftPx}
                onWidthChange={setRoadCctvPanelWidth}
                contentClassName="overflow-hidden"
                serEng="roadCCTV"
              >
                <RoadCctvPanel onClose={handleCloseRoadCctv} />
              </MapSideListPanel>
            </div>
          )}
          {/* 점용대장(프) 더미 패널 비활성 — UseLedgerProtoList/Detail + 연계 점사용료 */}
          {useFeeOpen && useFeeSerEng && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={useFeePanelWidth}
                minWidth={USE_FEE_PANEL_MIN_WIDTH}
                maxWidth={USE_FEE_PANEL_MAX_WIDTH}
                leftOffsetPx={useFeePanelLeftPx}
                onWidthChange={setUseFeePanelWidth} serEng={useFeeSerEng}>
                <UseFeeListPanel
                  serEng={useFeeSerEng}
                  onClose={handleCloseUseFee}
                  selectedId={useFeeDetailId}
                  onSelectId={setUseFeeDetailId}
                />
              </MapSideListPanel>
            </div>
          )}
          {useFeeOpen && useFeeSerEng && useFeeDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={useFeeDetailWidth}
                minWidth={USE_FEE_DETAIL_MIN_WIDTH}
                maxWidth={USE_FEE_DETAIL_MAX_WIDTH}
                leftOffsetPx={useFeeDetailLeftPx}
                onWidthChange={setUseFeeDetailWidth}
                contentClassName="overflow-hidden" serEng="underWaterUse">
                <UseFeeDetailPanel
                  serEng={useFeeSerEng}
                  detailId={useFeeDetailId}
                  onClose={() => setUseFeeDetailId(null)}
                  onSelectId={setUseFeeDetailId}
                />
              </MapSideListPanel>
            </div>
          )}
          {groundwaterPermitOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={groundwaterPermitPanelWidth}
                minWidth={GROUNDWATER_PERMIT_PANEL_MIN_WIDTH}
                maxWidth={GROUNDWATER_PERMIT_PANEL_MAX_WIDTH}
                leftOffsetPx={groundwaterPermitPanelLeftPx}
                onWidthChange={setGroundwaterPermitPanelWidth} serEng="underWaterUse">
                <GroundwaterPermitListPanel
                  onClose={handleCloseGroundwaterPermit}
                  selectedDetailId={groundwaterPermitDetailId}
                  onSelectDetailId={setGroundwaterPermitDetailId}
                />
              </MapSideListPanel>
            </div>
          )}
          {groundwaterPermitOpen && groundwaterPermitDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={groundwaterPermitDetailWidth}
                minWidth={GROUNDWATER_PERMIT_DETAIL_MIN_WIDTH}
                maxWidth={GROUNDWATER_PERMIT_DETAIL_MAX_WIDTH}
                leftOffsetPx={groundwaterPermitDetailLeftPx}
                onWidthChange={setGroundwaterPermitDetailWidth}
                contentClassName="overflow-hidden" serEng="underWaterUse">
                <GroundwaterPermitDetailPanel
                  detailId={groundwaterPermitDetailId}
                  onClose={() => setGroundwaterPermitDetailId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {worksInquiryOpen && worksInquirySerEng === "civilConstructionHistory" && (
            <ConstructionHistoryShell
              leftOffsetPx={worksInquiryPanelLeftPx}
              onTotalWidthChange={setWorksInquiryTotalWidth}
              onClose={handleCloseWorksInquiry}
            />
          )}
          {worksInquiryOpen &&
            worksInquirySerEng &&
            worksInquirySerEng !== "civilConstructionHistory" && (
            <WorksInquiryShell
              serEng={worksInquirySerEng}
              leftOffsetPx={worksInquiryPanelLeftPx}
              onTotalWidthChange={setWorksInquiryTotalWidth}
              onClose={handleCloseWorksInquiry}
            />
          )}
          {smallPublicFacOpen && (
            <SmallPublicFacShell
              leftOffsetPx={smallPublicFacPanelLeftPx}
              onTotalWidthChange={setSmallPublicFacTotalWidth}
              onClose={handleCloseSmallPublicFac}
            />
          )}
          {smallPublicCandidateOpen && (
            <SmallPublicCandidateShell
              leftOffsetPx={smallPublicCandidatePanelLeftPx}
              onTotalWidthChange={setSmallPublicCandidateTotalWidth}
              onClose={handleCloseSmallPublicCandidate}
            />
          )}
          {smallPublicInspectionOpen && (
            <SmallPublicInspectionShell
              leftOffsetPx={smallPublicInspectionPanelLeftPx}
              onTotalWidthChange={setSmallPublicInspectionTotalWidth}
              onClose={handleCloseSmallPublicInspection}
              onOpenPlan={() => {
                setSmallPublicInspectionTotalWidth(0)
                setOpened([SMALL_PUBLIC_PLAN_OPENED_KEY])
              }}
            />
          )}
          {smallPublicPlanOpen && (
            <SmallPublicPlanShell
              leftOffsetPx={smallPublicPlanPanelLeftPx}
              onTotalWidthChange={setSmallPublicPlanTotalWidth}
              onClose={handleCloseSmallPublicPlan}
            />
          )}
          {sharedDocsOpen && (
            <SharedDocsShell
              leftOffsetPx={worksRegisterPanelLeftPx}
              onTotalWidthChange={setSharedDocsTotalWidth}
              onClose={handleCloseSharedDocs}
            />
          )}
          {worksRegisterOpen && (
            <WorksRegisterShell
              leftOffsetPx={worksRegisterPanelLeftPx}
              onTotalWidthChange={setWorksRegisterTotalWidth}
              onClose={handleCloseWorksRegister}
            />
          )}
          {civilBoardOpen && civilBoardSerEng && (
            <CivilBoardShell
              serEng={civilBoardSerEng}
              leftOffsetPx={civilBoardPanelLeftPx}
              onTotalWidthChange={setCivilBoardTotalWidth}
              onClose={handleCloseCivilBoard}
              onOpenProject={handleOpenWorksRegisterProject}
            />
          )}
          {wtlAdminEmptyOpen && wtlAdminEmptySerEng && (
            <WtlAdminEmptyShell
              key={wtlAdminEmptySerEng}
              serEng={wtlAdminEmptySerEng}
              leftOffsetPx={wtlAdminEmptyPanelLeftPx}
              onTotalWidthChange={setWtlAdminEmptyTotalWidth}
              onClose={handleCloseWtlAdminEmpty}
            />
          )}
          {fmsLinkageOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={fmsLinkagePanelWidth}
                minWidth={FMS_PANEL_MIN_WIDTH}
                maxWidth={FMS_PANEL_MAX_WIDTH}
                leftOffsetPx={fmsLinkagePanelLeftPx}
                onWidthChange={setFmsLinkagePanelWidth} serEng="fmsLinkage">
                <FmsLinkageListPanel
                  onClose={handleCloseFmsLinkage}
                  selectedDetailId={fmsLinkageDetailId}
                  onSelectDetailId={(id) => setFmsLinkageSelectedId?.(id)}
                  onGeomToast={setFmsGeomToastMsg}
                />
              </MapSideListPanel>
            </div>
          )}
          {fmsLinkageOpen && fmsLinkageDetailId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={fmsLinkageDetailWidth}
                minWidth={FMS_DETAIL_MIN_WIDTH}
                maxWidth={FMS_DETAIL_MAX_WIDTH}
                leftOffsetPx={fmsLinkageDetailLeftPx}
                onWidthChange={setFmsLinkageDetailWidth}
                contentClassName="overflow-hidden"
              >
                <FmsLinkageDetailPanel
                  detailId={fmsLinkageDetailId}
                  onClose={() => {
                    setFmsGeomToastMsg(null)
                    setFmsLinkageSelectedId?.(null)
                  }}
                  toastMsg={fmsGeomToastMsg}
                  onToastClear={() => setFmsGeomToastMsg(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {privateLandAnalysisOpen && (
            <PrivateLandAnalysisRoot
              key={systemKeyFromUrl}
              system={systemKeyFromUrl}
              onDetailOpenChange={setPrivateLandAnalysisDetailSelected}
            >
              <div className="pointer-events-auto shrink-0">
                <MapSideListPanel
                  width={privateLandAnalysisPanelWidth}
                  minWidth={PRIVATE_LAND_ANALYSIS_PANEL_MIN_WIDTH}
                  maxWidth={PRIVATE_LAND_ANALYSIS_PANEL_MAX_WIDTH}
                  leftOffsetPx={privateLandAnalysisPanelLeftPx}
                  onWidthChange={setPrivateLandAnalysisPanelWidth}
                >
                  <PrivateLandAnalysisListPanel onClose={handleClosePrivateLandAnalysis} />
                </MapSideListPanel>
              </div>
              {privateLandAnalysisDetailOpen && (
                <div className="pointer-events-auto shrink-0">
                  <MapSideListPanel
                    width={privateLandAnalysisDetailWidth}
                    minWidth={PRIVATE_LAND_ANALYSIS_DETAIL_MIN_WIDTH}
                    maxWidth={PRIVATE_LAND_ANALYSIS_DETAIL_MAX_WIDTH}
                    leftOffsetPx={privateLandAnalysisDetailLeftPx}
                    onWidthChange={setPrivateLandAnalysisDetailWidth}
                    contentClassName="overflow-hidden"
                  >
                    <PrivateLandAnalysisDetailPanel />
                  </MapSideListPanel>
                </div>
              )}
            </PrivateLandAnalysisRoot>
          )}
          {userDataUploadOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={userDataUploadPanelWidth}
                minWidth={USER_DATA_UPLOAD_PANEL_MIN_WIDTH}
                maxWidth={USER_DATA_UPLOAD_PANEL_MAX_WIDTH}
                leftOffsetPx={userDataUploadPanelLeftPx}
                onWidthChange={setUserDataUploadPanelWidth}
              >
                <UserDataUploadPanel onClose={handleCloseUserDataUpload} />
              </MapSideListPanel>
            </div>
          )}
          {myMapOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={myMapPanelWidth}
                minWidth={MY_MAP_PANEL_MIN_WIDTH}
                maxWidth={MY_MAP_PANEL_MAX_WIDTH}
                leftOffsetPx={myMapPanelLeftPx}
                onWidthChange={setMyMapPanelWidth}
                serEng="myMap"
              >
                <MyMapListPanel
                  onClose={handleCloseMyMap}
                  onAdd={() => openMyMapCreateWithFiles(null)}
                  selectedTableName={myMapSelectedTable}
                  onSelectTableName={setMyMapSelectedTable}
                  refreshKey={myMapListRefreshKey}
                  onOpenDataPanel={handleOpenDataPanel}
                  onLayerFieldsChanged={(tableName) => {
                    if (tableName === myMapSelectedTable) setMyMapDetailReloadKey((k) => k + 1)
                  }}
                  afterCreateRequest={myMapAfterCreate}
                />
              </MapSideListPanel>
            </div>
          )}
          {myMapCreateOpen && (
            <MyMapCreatePanel
              key={myMapCreateKey}
              open={myMapCreateOpen}
              initialFiles={myMapSeedFiles}
              onClose={handleCloseMyMapCreate}
              onCreated={(tableName, opts) => {
                handleCloseMyMapCreate()
                setMyMapListRefreshKey((k) => k + 1)
                const created = String(tableName ?? "").trim()
                if (created && (opts?.zoom || opts?.openSettings)) {
                  setMyMapAfterCreate({ tableName: created, ...opts, nonce: Date.now() })
                }
                if (!openedWindows.includes(MY_MAP_OPENED_KEY)) {
                  setOpened([...openedWindows, MY_MAP_OPENED_KEY])
                }
                const name = String(tableName ?? "").trim()
                if (name && setVisibleLayerNames) {
                  setVisibleLayerNames((prev) => {
                    if (prev.has(name)) return prev
                    return new Set(prev).add(name)
                  })
                }
              }}
            />
          )}
          {myMapDetailOpen && myMapSelectedTable && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={myMapDetailWidth}
                minWidth={MY_MAP_DETAIL_MIN_WIDTH}
                maxWidth={MY_MAP_DETAIL_MAX_WIDTH}
                leftOffsetPx={myMapDetailLeftPx}
                onWidthChange={setMyMapDetailWidth}
                serEng="dataQuery"
              >
                <LayerDataPanel
                  dataTable={myMapSelectedTable}
                  reloadKey={myMapDetailReloadKey}
                  rowFitMaxZoom={19}
                  onClose={() => {
                    setMyMapSelectedTable(null)
                    handleDataKeyChange(null)
                  }}
                  onDataKeyChange={handleDataKeyChange}
                  onDataTableChange={(tableName) => {
                    const name = String(tableName ?? "").trim()
                    setMyMapSelectedTable(name || null)
                    handleDataKeyChange(null)
                  }}
                  initialDataKey={
                    dataTableFromUrl === myMapSelectedTable
                      ? dataKeyFromUrl || undefined
                      : undefined
                  }
                  emphasizeEditableFields
                  renderDetailExtra={({ tableName, row, highlightGeom3857 }) => (
                    <MyMapParcelList tableName={tableName} row={row} highlightGeom3857={highlightGeom3857} />
                  )}
                  panelFooterExtra={
                    <button
                      type="button"
                      onClick={() => {
                        const tableName = myMapSelectedTable
                        // 화면 이동 없이 fetch → blob → 숨은 링크로 저장
                        void (async () => {
                          try {
                            const res = await fetch(
                              withBasePath(
                                `/api/myMap/download?tableName=${encodeURIComponent(tableName)}`
                              ),
                              { credentials: "same-origin" }
                            )
                            if (!res.ok) {
                              let msg = "SHP 내보내기에 실패했습니다."
                              try {
                                const j = (await res.json()) as { error?: string }
                                if (j?.error) msg = j.error
                              } catch {
                                /* ignore */
                              }
                              window.alert(msg)
                              return
                            }
                            const blob = await res.blob()
                            const url = URL.createObjectURL(blob)
                            const a = document.createElement("a")
                            a.href = url
                            a.download = `${tableName}.zip`
                            document.body.appendChild(a)
                            a.click()
                            a.remove()
                            window.setTimeout(() => URL.revokeObjectURL(url), 1000)
                          } catch (e) {
                            window.alert(e instanceof Error ? e.message : String(e))
                          }
                        })()
                      }}
                      className="rounded border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted/50"
                    >
                      SHP 받기
                    </button>
                  }
                />
              </MapSideListPanel>
            </div>
          )}
          {drawingDisplayOpen && (
            <DrawingDisplayControl
              width={drawingDisplayPanelWidth}
              leftOffsetPx={drawingDisplayPanelLeftPx}
              onWidthChange={setDrawingDisplayPanelWidth}
              onClose={handleCloseDrawingDisplay}
            />
          )}
          {cadastralResurveyOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={cadastralResurveyPanelWidth}
                minWidth={CADASTRAL_RESURVEY_PANEL_MIN_WIDTH}
                maxWidth={CADASTRAL_RESURVEY_PANEL_MAX_WIDTH}
                leftOffsetPx={cadastralResurveyPanelLeftPx}
                onWidthChange={setCadastralResurveyPanelWidth}
                serEng={CADASTRAL_RESURVEY_OPENED_KEY}
              >
                <CadastralResurveyListPanel
                  onClose={handleCloseCadastralResurvey}
                  selectedId={cadastralResurveyDistrictId}
                  onSelect={setCadastralResurveyDistrictId}
                />
              </MapSideListPanel>
            </div>
          )}
          {cadastralResurveyDetailOpen && cadastralResurveyDistrictId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={cadastralResurveyDetailWidth}
                minWidth={CADASTRAL_RESURVEY_DETAIL_MIN_WIDTH}
                maxWidth={CADASTRAL_RESURVEY_DETAIL_MAX_WIDTH}
                leftOffsetPx={cadastralResurveyDetailLeftPx}
                onWidthChange={setCadastralResurveyDetailWidth}
                contentClassName="overflow-hidden"
                serEng={CADASTRAL_RESURVEY_OPENED_KEY}
              >
                <CadastralResurveyDetailPanel
                  key={cadastralResurveyDistrictId}
                  districtId={cadastralResurveyDistrictId}
                  onClose={() => setCadastralResurveyDistrictId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {landArchiveOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={landArchivePanelWidth}
                minWidth={LAND_ARCHIVE_PANEL_MIN_WIDTH}
                maxWidth={LAND_ARCHIVE_PANEL_MAX_WIDTH}
                leftOffsetPx={landArchivePanelLeftPx}
                onWidthChange={setLandArchivePanelWidth}
                serEng={LAND_ARCHIVE_OPENED_KEY}
              >
                <LandArchiveListPanel
                  onClose={handleCloseLandArchive}
                  selectedId={landArchiveId}
                  onSelect={setLandArchiveId}
                />
              </MapSideListPanel>
            </div>
          )}
          {landArchiveDetailOpen && landArchiveId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={landArchiveDetailWidth}
                minWidth={LAND_ARCHIVE_DETAIL_MIN_WIDTH}
                maxWidth={LAND_ARCHIVE_DETAIL_MAX_WIDTH}
                leftOffsetPx={landArchiveDetailLeftPx}
                onWidthChange={setLandArchiveDetailWidth}
                contentClassName="overflow-hidden"
                serEng={LAND_ARCHIVE_OPENED_KEY}
              >
                <LandArchiveDetailPanel
                  key={landArchiveId}
                  recordId={landArchiveId}
                  onClose={() => setLandArchiveId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {individualLandPriceOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={individualLandPricePanelWidth}
                minWidth={INDIVIDUAL_LAND_PRICE_PANEL_MIN_WIDTH}
                maxWidth={INDIVIDUAL_LAND_PRICE_PANEL_MAX_WIDTH}
                leftOffsetPx={individualLandPricePanelLeftPx}
                onWidthChange={setIndividualLandPricePanelWidth}
                contentClassName="overflow-hidden"
                serEng={INDIVIDUAL_LAND_PRICE_OPENED_KEY}
              >
                <IndividualLandPriceListPanel
                  onClose={handleCloseIndividualLandPrice}
                  selectedPnu={individualLandPricePnu}
                  onSelect={setIndividualLandPricePnu}
                />
              </MapSideListPanel>
            </div>
          )}
          {individualLandPriceDetailOpen && individualLandPricePnu && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={individualLandPriceDetailWidth}
                minWidth={INDIVIDUAL_LAND_PRICE_DETAIL_MIN_WIDTH}
                maxWidth={INDIVIDUAL_LAND_PRICE_DETAIL_MAX_WIDTH}
                leftOffsetPx={individualLandPriceDetailLeftPx}
                onWidthChange={setIndividualLandPriceDetailWidth}
                contentClassName="overflow-hidden"
                serEng={INDIVIDUAL_LAND_PRICE_OPENED_KEY}
              >
                <IndividualLandPriceDetailPanel
                  key={individualLandPricePnu}
                  pnu={individualLandPricePnu}
                  onClose={() => setIndividualLandPricePnu(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {realTransactionPriceOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={realTransactionPricePanelWidth}
                minWidth={REAL_TRANSACTION_PRICE_PANEL_MIN_WIDTH}
                maxWidth={REAL_TRANSACTION_PRICE_PANEL_MAX_WIDTH}
                leftOffsetPx={realTransactionPricePanelLeftPx}
                onWidthChange={setRealTransactionPricePanelWidth}
                contentClassName="overflow-hidden"
                serEng={REAL_TRANSACTION_PRICE_OPENED_KEY}
              >
                <RealTransactionPriceListPanel
                  onClose={handleCloseRealTransactionPrice}
                  selectedUmd={realTransactionPriceUmd}
                  dealYmd={realTransactionPriceDealYmd}
                  onDealYmdChange={setRealTransactionPriceDealYmd}
                  onSelect={setRealTransactionPriceUmd}
                />
              </MapSideListPanel>
            </div>
          )}
          {realTransactionPriceDetailOpen && realTransactionPriceUmd && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={realTransactionPriceDetailWidth}
                minWidth={REAL_TRANSACTION_PRICE_DETAIL_MIN_WIDTH}
                maxWidth={REAL_TRANSACTION_PRICE_DETAIL_MAX_WIDTH}
                leftOffsetPx={realTransactionPriceDetailLeftPx}
                onWidthChange={setRealTransactionPriceDetailWidth}
                contentClassName="overflow-hidden"
                serEng={REAL_TRANSACTION_PRICE_OPENED_KEY}
              >
                <RealTransactionPriceDetailPanel
                  key={`${realTransactionPriceDealYmd}:${realTransactionPriceUmd}`}
                  umdNm={realTransactionPriceUmd}
                  dealYmd={realTransactionPriceDealYmd}
                  onClose={() => setRealTransactionPriceUmd(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {developmentChargeOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={developmentChargePanelWidth}
                minWidth={DEVELOPMENT_CHARGE_PANEL_MIN_WIDTH}
                maxWidth={DEVELOPMENT_CHARGE_PANEL_MAX_WIDTH}
                leftOffsetPx={developmentChargePanelLeftPx}
                onWidthChange={setDevelopmentChargePanelWidth}
                serEng={DEVELOPMENT_CHARGE_OPENED_KEY}
              >
                <DevelopmentChargeListPanel
                  onClose={handleCloseDevelopmentCharge}
                  selectedId={developmentChargeAreaId}
                  onSelect={setDevelopmentChargeAreaId}
                />
              </MapSideListPanel>
            </div>
          )}
          {developmentChargeDetailOpen && developmentChargeAreaId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={developmentChargeDetailWidth}
                minWidth={DEVELOPMENT_CHARGE_DETAIL_MIN_WIDTH}
                maxWidth={DEVELOPMENT_CHARGE_DETAIL_MAX_WIDTH}
                leftOffsetPx={developmentChargeDetailLeftPx}
                onWidthChange={setDevelopmentChargeDetailWidth}
                contentClassName="overflow-hidden"
                serEng={DEVELOPMENT_CHARGE_OPENED_KEY}
              >
                <DevelopmentChargeDetailPanel
                  key={developmentChargeAreaId}
                  areaId={developmentChargeAreaId}
                  onClose={() => setDevelopmentChargeAreaId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {cadastralControlPointOpen && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={cadastralControlPointPanelWidth}
                minWidth={CADASTRAL_CONTROL_POINT_PANEL_MIN_WIDTH}
                maxWidth={CADASTRAL_CONTROL_POINT_PANEL_MAX_WIDTH}
                leftOffsetPx={cadastralControlPointPanelLeftPx}
                onWidthChange={setCadastralControlPointPanelWidth}
                serEng={CADASTRAL_CONTROL_POINT_OPENED_KEY}
              >
                <CadastralControlPointListPanel
                  onClose={handleCloseCadastralControlPoint}
                  selectedId={cadastralControlPointId}
                  onSelect={setCadastralControlPointId}
                />
              </MapSideListPanel>
            </div>
          )}
          {cadastralControlPointDetailOpen && cadastralControlPointId && (
            <div className="pointer-events-auto shrink-0">
              <MapSideListPanel
                width={cadastralControlPointDetailWidth}
                minWidth={CADASTRAL_CONTROL_POINT_DETAIL_MIN_WIDTH}
                maxWidth={CADASTRAL_CONTROL_POINT_DETAIL_MAX_WIDTH}
                leftOffsetPx={cadastralControlPointDetailLeftPx}
                onWidthChange={setCadastralControlPointDetailWidth}
                contentClassName="overflow-hidden"
                serEng={CADASTRAL_CONTROL_POINT_OPENED_KEY}
              >
                <CadastralControlPointDetailPanel
                  key={cadastralControlPointId}
                  pointId={cadastralControlPointId}
                  onClose={() => setCadastralControlPointId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverIllegalOccupationOpen && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={riverIllegalOccupationPanelWidth}
                minWidth={RIVER_ILLEGAL_OCCUPATION_PANEL_MIN_WIDTH}
                maxWidth={RIVER_ILLEGAL_OCCUPATION_PANEL_MAX_WIDTH}
                leftOffsetPx={riverIllegalOccupationPanelLeftPx}
                onWidthChange={setRiverIllegalOccupationPanelWidth}
                contentClassName="overflow-hidden"
                serEng={RIVER_ILLEGAL_OCCUPATION_OPENED_KEY}
              >
                <RiverIllegalOccupationListPanel
                  selectedId={riverIllegalOccupationSelectedId}
                  onSelectId={setRiverIllegalOccupationSelectedId}
                  onClose={handleCloseRiverIllegalOccupation}
                />
              </MapSideListPanel>
            </div>
          )}
          {riverIllegalOccupationDetailOpen && riverIllegalOccupationSelectedId && (
            <div className="pointer-events-auto flex h-full shrink-0 flex-col">
              <MapSideListPanel
                width={riverIllegalOccupationDetailWidth}
                minWidth={RIVER_ILLEGAL_OCCUPATION_DETAIL_MIN_WIDTH}
                maxWidth={RIVER_ILLEGAL_OCCUPATION_DETAIL_MAX_WIDTH}
                leftOffsetPx={riverIllegalOccupationDetailLeftPx}
                onWidthChange={setRiverIllegalOccupationDetailWidth}
                contentClassName="overflow-hidden"
                serEng={RIVER_ILLEGAL_OCCUPATION_OPENED_KEY}
              >
                <RiverIllegalOccupationDetailPanel
                  key={riverIllegalOccupationSelectedId}
                  cardId={riverIllegalOccupationSelectedId}
                  onClose={() => setRiverIllegalOccupationSelectedId(null)}
                  onSaved={setRiverIllegalOccupationSelectedId}
                  onDeleted={() => setRiverIllegalOccupationSelectedId(null)}
                />
              </MapSideListPanel>
            </div>
          )}
          {odorDashboard2Open && (
            <OdorDashboard2Shell
              leftOffsetPx={odorDashboard2PanelLeftPx}
              onTotalWidthChange={setOdorDashboard2TotalWidth}
              onClose={handleCloseOdorDashboard2}
              onOpenAlertList={handleOpenOdorAlertFromDashboard2}
            />
          )}
          {odorAlertOpen && (
            <OdorAlertShell
              leftOffsetPx={odorAlertPanelLeftPx}
              onTotalWidthChange={setOdorAlertTotalWidth}
              onClose={handleCloseOdorAlert}
            />
          )}
          {odorAlertView2Open && (
            <OdorAlertView2Shell
              leftOffsetPx={odorAlertView2PanelLeftPx}
              onTotalWidthChange={setOdorAlertView2TotalWidth}
              onClose={handleCloseOdorAlertView2}
            />
          )}
          {systemKeyFromUrl === "odorAdminV2" && (
          <OdorAdminV2Host
            openedWindows={openedWindows}
            setOpened={setOpened}
            leftOffsetPx={odorAdminV2PanelLeftPx}
            onTotalWidthChange={setOdorAdminV2TotalWidth}
            systemActive
          />
          )}
          {systemKeyFromUrl === "odorAdmin" && <OdorAlertPopupHost enabled />}
          {odorReportViewOpen && (
            <OdorReportViewShell
              leftOffsetPx={odorReportViewPanelLeftPx}
              onTotalWidthChange={setOdorReportViewTotalWidth}
              onClose={handleCloseOdorReportView}
            />
          )}
          {odorSystemStatusOpen && (
            <OdorSystemStatusShell
              leftOffsetPx={odorSystemStatusPanelLeftPx}
              onTotalWidthChange={setOdorSystemStatusTotalWidth}
              onClose={handleCloseOdorSystemStatus}
            />
          )}
          {populationChangeOpen && (
            <>
              <PopulationChangeDetailOpenSync
                onOpenChange={setPopulationChangeDetailSelected}
              />
              <div className="pointer-events-auto shrink-0">
                <MapSideListPanel
                  width={populationChangePanelWidth}
                  minWidth={POPULATION_CHANGE_PANEL_MIN_WIDTH}
                  maxWidth={POPULATION_CHANGE_PANEL_MAX_WIDTH}
                  leftOffsetPx={populationChangePanelLeftPx}
                  onWidthChange={setPopulationChangePanelWidth}
                  serEng="populationChange"
                  contentClassName="overflow-hidden"
                >
                  <PopulationChangePanel onClose={handleClosePopulationChange} />
                </MapSideListPanel>
              </div>
              {populationChangeDetailOpen && (
                <div className="pointer-events-auto shrink-0">
                  <MapSideListPanel
                    width={populationChangeDetailWidth}
                    minWidth={POPULATION_CHANGE_DETAIL_MIN_WIDTH}
                    maxWidth={POPULATION_CHANGE_DETAIL_MAX_WIDTH}
                    leftOffsetPx={populationChangeDetailLeftPx}
                    onWidthChange={setPopulationChangeDetailWidth}
                    serEng="populationChange"
                    contentClassName="overflow-hidden"
                  >
                    <PopulationChangeDetailPanel />
                  </MapSideListPanel>
                </div>
              )}
            </>
          )}
          <div className="flex-1 min-w-0 relative">
            <div className="pointer-events-auto">
              <MapSearchBar
                listPanelWidth={totalListPanelWidth}
                onInputBottomChange={setSearchBarInputBottomPx}
              />
            </div>
            <div className="absolute inset-0 pointer-events-none p-4">
              {populationChangeOpen && (
                <PopulationChangeMapLegend mapPaddingLeft={mapPaddingLeft} />
              )}
              {bikeRoadOpen && (
                <BikeRoadMapLegend open={bikeRoadOpen} mapPaddingLeft={mapPaddingLeft} />
              )}
              {riverBasicPlanOpen && <RiverBasicPlanMapDrawingFromMapHandler />}
              {(roadLedgerOpen || roadLedgerDetailOpen || Boolean(mapContext?.roadLedgerFacilityModal)) && (
              <RoadLedgerFacilityAttrModal
                overlayLeftPx={
                  roadLedgerOpen
                    ? roadLedgerListLeftPx
                    : roadLedgerDetailLeftPx
                }
                overlayWidthPx={
                  (roadLedgerOpen ? roadLedgerListWidth : 0) +
                  (roadLedgerDetailOpen ? roadLedgerDetailWidth : 0)
                }
              />
              )}
              {(localRoadLedgerOpen || localRoadLedgerDetailOpen || Boolean(mapContext?.localRoadLedgerFacilityModal)) && (
              <LocalRoadLedgerFacilityAttrModal
                overlayLeftPx={localRoadLedgerListLeftPx}
                overlayWidthPx={
                  localRoadLedgerListWidth +
                  (localRoadLedgerDetailOpen ? localRoadLedgerDetailWidth : 0)
                }
              />
              )}
              {mapContext?.selectedDetail && (
              <SerWriteAccessProvider serEng="dataQuery">
                <StandardDetail />
              </SerWriteAccessProvider>
              )}
              {memoAddTable && (
                <SerWriteAccessProvider serEng={waterAdminMenu?.kind === "memo" ? waterAdminMenu.serEng : "memo"}>
                  <MemoDetailPanel
                    mode="add"
                    addTableName={memoAddTable}
                    onClose={() => setMemoAddTable(null)}
                    onCreated={(newRowKey) => {
                      setMemoAddTable(null)
                      setMemoListRefreshKey((k) => k + 1)
                      setMemoDetailId(newRowKey)
                    }}
                  />
                </SerWriteAccessProvider>
              )}
              {memoDetailId && (
                <SerWriteAccessProvider serEng={waterAdminMenu?.kind === "memo" ? waterAdminMenu.serEng : "memo"}>
                  <MemoDetailPanel
                    mode="edit"
                    detailId={memoDetailId}
                    onClose={() => setMemoDetailId(null)}
                    onSaved={() => setMemoListRefreshKey((k) => k + 1)}
                    onDeleted={() => {
                      setMemoDetailId(null)
                      setMemoListRefreshKey((k) => k + 1)
                    }}
                  />
                </SerWriteAccessProvider>
              )}
              {waterAdminMenu?.kind === "complaint" && waterComplaintAdd && (
                <SerWriteAccessProvider serEng={waterAdminMenu.serEng}>
                  <WaterComplaintFloat
                    mode="add"
                    tableName={waterAdminMenu.tables[0]?.tableName ?? ""}
                    menuLabel={waterAdminMenu.label}
                    serEng={waterAdminMenu.serEng}
                    onClose={() => setWaterComplaintAdd(false)}
                    onListRefresh={() => setWaterComplaintRefreshKey((k) => k + 1)}
                    onCreated={(key) => {
                      setWaterComplaintAdd(false)
                      setWaterComplaintFly(true)
                      setWaterComplaintKey(key)
                      setWaterComplaintRefreshKey((k) => k + 1)
                    }}
                  />
                </SerWriteAccessProvider>
              )}
              {waterAdminMenu?.kind === "complaint" && waterComplaintKey != null && (
                <SerWriteAccessProvider serEng={waterAdminMenu.serEng}>
                  <WaterComplaintFloat
                    key={waterComplaintKey}
                    mode="edit"
                    tableName={waterAdminMenu.tables[0]?.tableName ?? ""}
                    menuLabel={waterAdminMenu.label}
                    serEng={waterAdminMenu.serEng}
                    compKey={waterComplaintKey}
                    fly={waterComplaintFly}
                    detailFocus={waterDetailFocus}
                    onClose={() => setWaterComplaintKey(null)}
                    onListRefresh={() => setWaterComplaintRefreshKey((k) => k + 1)}
                  />
                </SerWriteAccessProvider>
              )}
              {complaintManagementOpen && complaintCatAdd && complaintCatAddTable ? (
                <SerWriteAccessProvider serEng="complaint">
                  <WaterComplaintFloat
                    mode="add"
                    tableName={complaintCatAddTable}
                    menuLabel={complaintMenuLabelForTable(complaintCatAddTable)}
                    serEng="complaint"
                    useDefineFields={complaintCommonUi}
                    onClose={() => setComplaintCatAdd(false)}
                    onListRefresh={() => setComplaintListRefreshKey((k) => k + 1)}
                    onCreated={(key) => {
                      setComplaintCatAdd(false)
                      setComplaintCatTable(complaintCatAddTable)
                      setComplaintCatFly(true)
                      setComplaintCatKey(key)
                      setComplaintListRefreshKey((k) => k + 1)
                    }}
                  />
                </SerWriteAccessProvider>
              ) : null}
              {complaintManagementOpen &&
              complaintCatKey != null &&
              complaintCatTable &&
              !complaintCatAdd ? (
                <SerWriteAccessProvider serEng="complaint">
                  <WaterComplaintFloat
                    key={`${complaintCatTable}:${complaintCatKey}:${complaintCommonUi}`}
                    mode="edit"
                    tableName={complaintCatTable}
                    menuLabel={complaintMenuLabelForTable(complaintCatTable)}
                    serEng="complaint"
                    useDefineFields={complaintCommonUi}
                    compKey={complaintCatKey}
                    fly={complaintCatFly}
                    detailFocus={complaintCatDetailFocus}
                    onClose={() => {
                      setComplaintCatKey(null)
                      setComplaintCatTable("")
                      setComplaintCatFly(false)
                      setComplaintCatDetailFocus(null)
                    }}
                    onListRefresh={() => setComplaintListRefreshKey((k) => k + 1)}
                  />
                </SerWriteAccessProvider>
              ) : null}
              {complaintAddOpen && (
                <SerWriteAccessProvider serEng="complaint">
                  <ComplaintAdd
                    onClose={() => setComplaintAddOpen(false)}
                    onCreated={() => setComplaintListRefreshKey((k) => k + 1)}
                  />
                </SerWriteAccessProvider>
              )}
              {mapContext?.complaintDetail && (
              <SerWriteAccessProvider serEng="complaint">
                <ComplaintDetail
                  commonUi={complaintCommonUi}
                  onListRefresh={() => setComplaintListRefreshKey((k) => k + 1)}
                />
              </SerWriteAccessProvider>
              )}

              {mapContext?.addressInfoDetail && <AddressInfoDetail />}
              {mapContext?.mapRightClickMenu && <MapRightClickMenu />}
            </div>
            <div className="pointer-events-auto">
              {systemFeedbackKind != null && (
              <SystemFeedbackModal
                open
                kind={systemFeedbackKind}
                onClose={() => setSystemFeedbackKind(null)}
              />
              )}
              {protoUserAccountOpen && (
              <UserAccountProtoPanel
                open={protoUserAccountOpen}
                onClose={() => setProtoUserAccountOpen(false)}
                onSelectShootingRequest={(id) => setMyInfoShootingModalId(id)}
                onOpenSystemFeedback={() => setSystemFeedbackKind('systemFeedback')}
                onOpenDataUploadRequest={() => setSystemFeedbackKind('dataUploadRequest')}
                onOpenLedger={(item) => {
                  void (async () => {
                    const key = String(item.notifKey ?? "")
                    const scope = String(item.systemScope ?? "").trim()
                    if (key.startsWith("cons-alert:")) {
                      const parsed = parseConsAlertNotifKey(key)
                      if (!parsed) return
                      const serEng = String(item.serEng ?? "").trim() || (
                        parsed.kind === "swl" ? "sewerConstructionLedger" : "wtlConstructionLedger"
                      )
                      const current = new URLSearchParams(
                        Array.from(searchParams.entries())
                      )
                      const curList =
                        systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)
                          ?.serviceList ?? []
                      let targetSys = systemKeyFromUrl
                      if (!isOpenedTokenAllowedForServiceList(serEng, curList)) {
                        const found = systemListForOpened.find((s) =>
                          isOpenedTokenAllowedForServiceList(serEng, s.serviceList ?? [])
                        )
                        if (found?.sys_key) {
                          targetSys = found.sys_key
                          current.set("system", found.sys_key)
                        }
                      } else if (scope && systemListForOpened.some((s) => s.sys_key === scope)) {
                        targetSys = scope
                      }
                      if (!(await ensureSystemAccess(targetSys))) return
                      current.set("opened", getOpenedKeyForSerEng(serEng))
                      pushMapQuery(current)
                      requestOpenConsFromAlert(parsed.kind, parsed.consCode)
                      setProtoUserAccountOpen(false)
                      return
                    }
                    if (key.startsWith("occup-expiry:")) {
                      const prefix = key.split(":")[1] ?? ""
                      const serEng =
                        String(item.serEng ?? "").trim() ||
                        getOccupationLedgerBinding({ prefix })?.serEng ||
                        getOccupationLedgerBinding({ system: item.systemScope })?.serEng
                      if (!serEng) return
                      const current = new URLSearchParams(
                        Array.from(searchParams.entries())
                      )
                      const curList =
                        systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)
                          ?.serviceList ?? []
                      let targetSys = systemKeyFromUrl
                      if (!isOpenedTokenAllowedForServiceList(serEng, curList)) {
                        const found = systemListForOpened.find((s) =>
                          isOpenedTokenAllowedForServiceList(serEng, s.serviceList ?? [])
                        )
                        if (found?.sys_key) {
                          targetSys = found.sys_key
                          current.set("system", found.sys_key)
                        }
                      } else if (scope && systemListForOpened.some((s) => s.sys_key === scope)) {
                        targetSys = scope
                      }
                      if (!(await ensureSystemAccess(targetSys))) return
                      current.set("opened", serEng)
                      pushMapQuery(current)
                      setOccupationLedgerDetailId(item.targetId)
                      setProtoUserAccountOpen(false)
                      return
                    }
                    const usageSys =
                      (scope && systemListForOpened.some((s) => s.sys_key === scope)
                        ? scope
                        : "") ||
                      systemListForOpened.find((s) =>
                        isOpenedTokenAllowedForServiceList(
                          USAGE_DATA_AS_OPENED_KEY,
                          s.serviceList ?? []
                        )
                      )?.sys_key ||
                      systemKeyFromUrl
                    if (!(await ensureSystemAccess(usageSys))) return
                    const current = new URLSearchParams(
                      Array.from(searchParams.entries())
                    )
                    if (usageSys && usageSys !== systemKeyFromUrl) {
                      current.set("system", usageSys)
                    }
                    current.set("opened", USAGE_DATA_AS_OPENED_KEY)
                    pushMapQuery(current)
                    setUsageDataAsDetailId(item.targetId)
                    setProtoUserAccountOpen(false)
                  })()
                }}
                onOpenFee={(item) => {
                  void (async () => {
                    const key = String(item.notifKey ?? "")
                    const prefixFromKey = key.match(/^use-fee-due:(water|road|public):/)?.[1]
                    const feeSerEng =
                      String(item.serEng ?? "").trim() ||
                      getUseFeeBinding({
                        prefix: prefixFromKey,
                        system: item.systemScope || systemKeyFromUrl,
                      }).serEng
                    const current = new URLSearchParams(
                      Array.from(searchParams.entries())
                    )
                    const curList =
                      systemListForOpened.find((s) => s.sys_key === systemKeyFromUrl)
                        ?.serviceList ?? []
                    let targetSys = systemKeyFromUrl
                    if (!isOpenedTokenAllowedForServiceList(feeSerEng, curList)) {
                      const found = systemListForOpened.find((s) =>
                        isOpenedTokenAllowedForServiceList(feeSerEng, s.serviceList ?? [])
                      )
                      if (found?.sys_key) {
                        targetSys = found.sys_key
                        current.set("system", found.sys_key)
                      }
                    } else {
                      const scope = String(item.systemScope ?? "").trim()
                      if (scope && systemListForOpened.some((s) => s.sys_key === scope)) {
                        targetSys = scope
                      }
                    }
                    if (!(await ensureSystemAccess(targetSys))) return
                    current.set("opened", feeSerEng)
                    pushMapQuery(current)
                    setUseFeeDetailId(item.targetId)
                    setProtoUserAccountOpen(false)
                  })()
                }}
                onOpenMissingGeom={(item) => {
                  void (async () => {
                    const matched = /^wu-(\d+):fu-(\d+)$/.exec(String(item.targetId ?? ""))
                    if (!matched) return
                    const scope = String(item.systemScope ?? "").trim()
                    const aerialSys =
                      (scope && systemListForOpened.some((s) => s.sys_key === scope)
                        ? scope
                        : "") ||
                      systemListForOpened.find((s) =>
                        isOpenedTokenAllowedForServiceList(
                          AERIAL_DRONE_OPENED_KEY,
                          s.serviceList ?? []
                        )
                      )?.sys_key ||
                      systemKeyFromUrl
                    if (!(await ensureSystemAccess(aerialSys))) return
                    if (aerialSys && aerialSys !== systemKeyFromUrl) {
                      const current = new URLSearchParams(
                        Array.from(searchParams.entries())
                      )
                      current.set("system", aerialSys)
                      current.set("opened", AERIAL_DRONE_OPENED_KEY)
                      pushMapQuery(current)
                    } else {
                      setOpened([AERIAL_DRONE_OPENED_KEY])
                    }
                    setAerialGeomFocus({
                      unitId: `wu-${matched[1]}`,
                      fileId: `fu-${matched[2]}`,
                      token: Date.now(),
                    })
                    setProtoUserAccountOpen(false)
                  })()
                }}
                onOpenDataRequest={() => {
                  setProtoUserAccountOpen(false)
                  window.location.assign(dataRequestNavHref())
                }}
              />
              )}
              {notifAccessDeniedOpen && (
              <ResourceAccessDeniedDialog
                open={notifAccessDeniedOpen}
                onOpenChange={setNotifAccessDeniedOpen}
                resource="system"
                sysKey={notifAccessDeniedSysKey}
              />
              )}
            </div>
          </div>
        </div>
      </div>
      </PopulationChangeProvider>
    </SearchBarOffsetContext.Provider>
  )
}

function isLayerClickDetailBlankPath(pathname: string | null | undefined): boolean {
  return String(pathname ?? "").includes("/map/layer-click-detail")
}

export default function MapLayoutClient({
  children,
  indexLogoSrc,
  projectName = "",
}: {
  children: React.ReactNode
  indexLogoSrc: string
  projectName?: string
}) {
  const pathname = usePathname()
  if (isLayerClickDetailBlankPath(pathname)) {
    return <>{children}</>
  }

  return (
    <MapContextProvider>
      <ParcelAnalysisProvider>
        <ChangeHistoryProvider>
          <Suspense fallback={<div className="relative w-full h-screen overflow-hidden bg-slate-100 pl-[65px]" />}>
            <MapLayoutContent indexLogoSrc={indexLogoSrc} projectName={projectName}>{children}</MapLayoutContent>
          </Suspense>
        </ChangeHistoryProvider>
      </ParcelAnalysisProvider>
    </MapContextProvider>
  )
}
