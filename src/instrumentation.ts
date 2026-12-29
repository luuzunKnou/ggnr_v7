/**
 * Next.js 서버(Node) 기동 시 타이머만 등록(기동 직후 연계 실행 없음).
 * 재난안전데이터: safetydata.config 의 일/주/월·interval 스케줄.
 * KAIS: kais.config 의 KAIS_REFRESH_SCHEDULE.
 * KRAS: krasLayerSync.config 매일 01:00 (목록·지적·읍면동·주제도·토지기본·소유현황·공시지가 파일).
 * 점사용료(차세대): useFeeSync.config 의 USE_FEE_SYNC_SCHEDULE — GGNR_ENV=prod 일 때만 등록.
 * FMS 안전점검: fmsSync.config 의 FMS_SYNC_SCHEDULE.
 * 사진·동영상 폴더: aerial/drone 아래 폴더를 1분마다 읽어 작업·파일 등록.
 * 도로영상 위치 맞춤: 슈퍼 계정이 영상을 열 때 남긴 분석 요청을 1분마다 확인해 하나씩 이어서 모두 분석.
 * 데이터요청 ZIP 보관 삭제: runtime.env DATA_REQUEST_KEEP=일수(숫자, 빈값=끔). 매일 0시(KST), 달력 날짜만(시각 무시) n일 전 파일 삭제.
 * nssm 로그 백업: start 전용, 매일 00:00 (C:\\logs → backup). type=demo 이면 백업 후 GNMS 로그 연계.
 * 공공 보안등: SECURITY_LIGHT_SYNC=1 이면 매일 03:00 슬롯·매월 1·2·3일 분량(~950페이지) → safemap 즉시 upsert (미완료 시 ~5일 이어받기). 새 회차는 지난 첫 매칭 페이지의 두 페이지 앞에서 시작.
 * 공공 가로등: STREET_LIGHT_SYNC=1 이면 매일 05:00 슬롯·매월 1·2·3일 분량 → street_lamp 즉시 upsert (미완료 시 ~5일 이어받기). 새 회차는 지난 첫 매칭 페이지의 두 페이지 앞에서 시작.
 * interval(분)은 시계 격자(예 5분→:00,:05,…)에 맞춤. (next dev에서는 5분 interval만 daily 1회로 축소)
 * - process.env DISABLE_*_SCHEDULER=1 또는 runtime.env DISABLED_SCHEDULERS=useFeeSync,kais,…
 * GNMS 기초데이터: 기동 후 백그라운드에서 GeoServer 응답을 확인한 뒤 public_layer 테이블을 검사하고 없으면 수신·적재. DISABLE_GNMS_BASEDATA_BOOT=1 또는 DISABLED_SCHEDULERS=gnmsBaseDataBoot 로 끈다.
 *
 * 앱 layer 테이블: 도로점용대장·공통점용(9)·점사용료(3)·차세대 연계(ngl_error_log·ngl_query_table)·메모·민원(comp/compd)·영상·공사대장·보상편입용지 등 — 없으면 CREATE, public에만 있으면 layer로 이동.
 *
 * instrumentation은 edge/nodejs 둘 다 컴파일되므로, pg를 쓰는 스케줄러는
 * NEXT_RUNTIME === 'nodejs' 분기 안에서만 동적 import 한다.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const g = globalThis as typeof globalThis & { __ggnrIntegrationSchedulersRegistered?: boolean };
    if (g.__ggnrIntegrationSchedulersRegistered) return;
    g.__ggnrIntegrationSchedulersRegistered = true;

    const { isSchedulerDisabledInRuntime, SCHEDULER_CODES } = await import(
      '@/lib/runtimeEnvFile'
    );

    try {
      const { flushPendingVersionHistory } = await import('@/service/flushPendingVersionHistory');
      await flushPendingVersionHistory();
    } catch (e) {
      console.warn(
        '[instrumentation] pending version history flush skipped:',
        e instanceof Error ? e.message : e
      );
    }

    try {
      const { ensureLayerAppTables } = await import('@/service/ensureLayerAppTables');
      const ensured = await ensureLayerAppTables();
      if (ensured.created.length || ensured.moved.length) {
        console.info(
          '[instrumentation] layer app tables:',
          [
            ensured.created.length ? `created=${ensured.created.join(',')}` : '',
            ensured.moved.length ? `moved=${ensured.moved.join(',')}` : '',
          ]
            .filter(Boolean)
            .join(' ')
        );
      }
      if (ensured.errors.length) {
        console.warn('[instrumentation] layer app tables errors:', ensured.errors.join(' | '));
      }
    } catch (e) {
      console.warn(
        '[instrumentation] layer app tables ensure skipped:',
        e instanceof Error ? e.message : e
      );
    }

    const skipSafety =
      process.env.DISABLE_SAFETYDATA_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.safetydata);
    if (!skipSafety) {
      const { startSafetydataScheduler } = await import('@/integrations/safetydataScheduler');
      startSafetydataScheduler();
    } else {
      console.info('[instrumentation] safetydata scheduler skipped');
    }

    const skipKais =
      process.env.DISABLE_KAIS_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.kais);
    if (!skipKais) {
      const { startKaisScheduler } = await import('@/integrations/kaisScheduler');
      startKaisScheduler();
    } else {
      console.info('[instrumentation] KAIS scheduler skipped');
    }

    const skipKrasLayer =
      process.env.DISABLE_KRAS_LAYER_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.krasLayer);
    if (!skipKrasLayer) {
      const { startKrasLayerScheduler } = await import('@/integrations/krasLayerScheduler');
      startKrasLayerScheduler();
    } else {
      console.info('[instrumentation] KRAS layer scheduler skipped');
    }

    const skipNssm =
      process.env.DISABLE_NSSM_LOG_BACKUP_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.nssmLogBackup);
    if (!skipNssm) {
      const { startNssmLogBackupScheduler } = await import('@/integrations/nssmLogBackupScheduler');
      startNssmLogBackupScheduler();
    } else {
      console.info('[instrumentation] nssm log backup scheduler skipped');
    }

    const ggnrEnv = (process.env.GGNR_ENV ?? '').trim().toLowerCase();
    const skipUseFee =
      ggnrEnv !== 'prod' ||
      process.env.DISABLE_USE_FEE_SYNC_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.useFeeSync);
    if (!skipUseFee) {
      const { startUseFeeSyncScheduler } = await import('@/integrations/useFeeSyncScheduler');
      startUseFeeSyncScheduler();
    } else {
      console.info(
        `[instrumentation] use-fee sync scheduler skipped (GGNR_ENV=${ggnrEnv || '(empty)'} — prod only; or DISABLE_USE_FEE_SYNC_SCHEDULER / DISABLED_SCHEDULERS=useFeeSync)`
      );
    }

    const skipFms =
      process.env.DISABLE_FMS_SYNC_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.fmsSync);
    if (!skipFms) {
      const { startFmsSyncScheduler } = await import('@/integrations/fmsSyncScheduler');
      startFmsSyncScheduler();
    } else {
      console.info(
        '[instrumentation] fms sync scheduler skipped (DISABLE_FMS_SYNC_SCHEDULER or DISABLED_SCHEDULERS=fmsSync)'
      );
    }

    const skipAerialDroneFolder =
      process.env.DISABLE_AERIAL_DRONE_FOLDER_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.aerialDroneFolder);
    if (!skipAerialDroneFolder) {
      const { startAerialDroneFolderScheduler } = await import(
        '@/integrations/aerialDroneFolderScheduler'
      );
      startAerialDroneFolderScheduler();
    } else {
      console.info(
        '[instrumentation] aerial drone folder scheduler skipped (DISABLE_AERIAL_DRONE_FOLDER_SCHEDULER or DISABLED_SCHEDULERS=aerialDroneFolder)'
      );
    }

    const skipRoadVideoTrack =
      process.env.DISABLE_ROAD_VIDEO_TRACK_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.roadVideoTrack);
    if (!skipRoadVideoTrack) {
      const { startRoadVideoTrackScheduler } = await import('@/integrations/roadVideoTrackScheduler');
      startRoadVideoTrackScheduler();
    } else {
      console.info(
        '[instrumentation] road video track scheduler skipped (DISABLE_ROAD_VIDEO_TRACK_SCHEDULER or DISABLED_SCHEDULERS=roadVideoTrack)'
      );
    }

    const skipDataRequestCleanup =
      process.env.DISABLE_DATA_REQUEST_CLEANUP_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.dataRequestCleanup);
    if (!skipDataRequestCleanup) {
      const { startDataRequestCleanupScheduler } = await import(
        '@/integrations/dataRequestCleanupScheduler'
      );
      startDataRequestCleanupScheduler();
    } else {
      console.info(
        '[instrumentation] data request cleanup scheduler skipped (DISABLE_DATA_REQUEST_CLEANUP_SCHEDULER or DISABLED_SCHEDULERS=dataRequestCleanup)'
      );
    }

    const skipSecurityLightSync =
      process.env.DISABLE_SECURITY_LIGHT_SYNC_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.securityLightSync);
    if (!skipSecurityLightSync) {
      const { startSecurityLightSyncScheduler } = await import(
        '@/integrations/securityLightSyncScheduler'
      );
      startSecurityLightSyncScheduler();
    } else {
      console.info(
        '[instrumentation] security light sync scheduler skipped (DISABLE_SECURITY_LIGHT_SYNC_SCHEDULER or DISABLED_SCHEDULERS=securityLightSync)'
      );
    }

    const skipStreetLightSync =
      process.env.DISABLE_STREET_LIGHT_SYNC_SCHEDULER === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.streetLightSync);
    if (!skipStreetLightSync) {
      const { startStreetLightSyncScheduler } = await import(
        '@/integrations/streetLightSyncScheduler'
      );
      startStreetLightSyncScheduler();
    } else {
      console.info(
        '[instrumentation] street light sync scheduler skipped (DISABLE_STREET_LIGHT_SYNC_SCHEDULER or DISABLED_SCHEDULERS=streetLightSync)'
      );
    }

    const skipGnmsBaseDataBoot =
      process.env.DISABLE_GNMS_BASEDATA_BOOT === '1' ||
      isSchedulerDisabledInRuntime(SCHEDULER_CODES.gnmsBaseDataBoot);
    if (!skipGnmsBaseDataBoot) {
      void import('@/service/gnmsBaseDataBootService')
        .then(({ startGnmsBaseDataBoot }) => {
          startGnmsBaseDataBoot();
        })
        .catch((e) => {
          console.warn(
            '[instrumentation] GNMS base-data boot skipped:',
            e instanceof Error ? e.message : e
          );
        });
    } else {
      console.info(
        '[instrumentation] GNMS base-data boot skipped (DISABLE_GNMS_BASEDATA_BOOT or DISABLED_SCHEDULERS=gnmsBaseDataBoot)'
      );
    }
  }
}
