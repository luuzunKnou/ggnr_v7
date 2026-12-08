/**
 * KRAS 연계 조회 이력 «시연용 더미» 시드.
 * 해당 프로젝트 DB 의 실제 usr(아이디·이름·부서)로 land_linkage_query_log 에 KRAS 호출 이력을 만든다.
 * 더미 행은 llq_group_key 가 'demo-kras-' 로 시작하므로 --clear 로 일괄 삭제할 수 있다.
 *
 * 사용 (기본은 미리보기, DB 쓰기 없음):
 *   npx tsx scripts/seed-kras-demo-query-log.ts river_yd dev
 *   npx tsx scripts/seed-kras-demo-query-log.ts river_yd dev --apply [--groups=40] [--days=14]
 *   npx tsx scripts/seed-kras-demo-query-log.ts river_yd dev --clear
 */
import pg from 'pg';
import { loadProjectEnv } from './load-project-env';
import {
  krasMsgChange,
  krasMsgLandInfo,
  krasMsgLandRow,
  krasMsgLandUse,
  krasMsgMove,
  krasMsgPrice,
  krasMsgShare,
} from '../src/lib/krasQueryLogMessage';

const GROUP_PREFIX = 'demo-kras-';

/** 개인정보 포함 서비스(landLinkageQueryLogService 의 LLQ_PII_KRAS_SVC_IDS 와 동일) */
const PII_SVC = new Set(['KRAS000002', 'KRAS000003', 'KRAS000007']);

/**
 * 접속페이지(채널)별 실제 호출 조합 — landLinkageService 와 동일.
 * - parcelInfo·privateLandAnalysis·cadastralResurvey·smallPublicPlan: 필지정보 탭(토지대장 002 + 이용계획 025)
 * - parcelAnalysis: 필지 여러 개를 한 번에(필지별 002·025, 공시가 없는 필지는 KOREPS 보강)
 * - parcelModal: 모달 종류별 1건(공유지연명부 003 / 이동연혁 006 / 변동연혁 007 / 공시지가 KOREPS)
 * - officialPrice: 공시지가 조회(KOREPS)
 */
const INFO_TAB_SVCS = ['KRAS000002', 'KRAS000025'];
type Scenario = {
  channel: string;
  weight: number;
  /** 한 묶음에 들어가는 필지 수 */
  pnuCount: () => number;
  /** 필지 1개당 호출 서비스 */
  svcsPerPnu: () => string[];
};
const CHANNELS: Scenario[] = [
  { channel: 'parcelInfo', weight: 6, pnuCount: () => 1, svcsPerPnu: () => INFO_TAB_SVCS },
  { channel: 'parcelModal', weight: 3, pnuCount: () => 1, svcsPerPnu: () => ['KRAS000003'] },
  { channel: 'parcelModal', weight: 1, pnuCount: () => 1, svcsPerPnu: () => ['KRAS000006'] },
  { channel: 'parcelModal', weight: 2, pnuCount: () => 1, svcsPerPnu: () => ['KRAS000007'] },
  { channel: 'parcelModal', weight: 1, pnuCount: () => 1, svcsPerPnu: () => ['KOREPS00011'] },
  {
    channel: 'parcelAnalysis',
    weight: 4,
    pnuCount: () => 2 + rnd(5),
    svcsPerPnu: () =>
      Math.random() < 0.3 ? [...INFO_TAB_SVCS, 'KOREPS00011'] : INFO_TAB_SVCS,
  },
  { channel: 'privateLandAnalysis', weight: 3, pnuCount: () => 1, svcsPerPnu: () => INFO_TAB_SVCS },
  { channel: 'cadastralResurvey', weight: 2, pnuCount: () => 1, svcsPerPnu: () => INFO_TAB_SVCS },
  { channel: 'smallPublicPlan', weight: 2, pnuCount: () => 1, svcsPerPnu: () => INFO_TAB_SVCS },
  { channel: 'officialPrice', weight: 2, pnuCount: () => 1, svcsPerPnu: () => ['KOREPS00011'] },
];
/** 이력 화면에서 허용하는 접속페이지(채널) 목록 */
const CHANNEL_ORDER = [...new Set(CHANNELS.map((x) => x.channel))];

/** 전부 마스킹으로 남기는 구간(며칠 전 ~ 며칠 전). 6~9일 전 = 4일간 */
const MASK_FROM = Number(process.env.DEMO_MASK_FROM ?? 6);
const MASK_TO = Number(process.env.DEMO_MASK_TO ?? 9);

/** 실제 로깅(landLinkageService)과 같은 문구 함수로 서비스별 성공 메시지 생성 */
function okMessage(channel: string, svcId: string, maskOwnerNm: boolean, maskWide: boolean): string {
  const n = (min: number, max: number) => min + rnd(max - min + 1);
  switch (svcId) {
    case 'KRAS000002':
      // 필지분석은 소유 정보를 쓰지 않는 단순 보강 호출
      return channel === 'parcelAnalysis'
        ? krasMsgLandRow()
        : krasMsgLandInfo({ maskOwnerNm, maskWide, hasOwner: true });
    case 'KRAS000003':
      return krasMsgShare({ count: n(1, 6), maskOwnerNm });
    case 'KRAS000006':
      return krasMsgMove(n(1, 8));
    case 'KRAS000007':
      return krasMsgChange({ count: n(1, 6), maskOwnerNm });
    case 'KRAS000025':
      return krasMsgLandUse(n(1, 5));
    default:
      return krasMsgPrice({ count: n(1, 10), year: '2026', price: n(20, 120) * 1000 });
  }
}

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}

function rnd(n: number): number {
  return Math.floor(Math.random() * n);
}

function pick<T>(arr: T[]): T {
  return arr[rnd(arr.length)];
}

function pickWeighted<T extends { weight: number }>(arr: T[]): T {
  const total = arr.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * total;
  for (const x of arr) {
    r -= x.weight;
    if (r < 0) return x;
  }
  return arr[arr.length - 1];
}

/** 19자리 PNU 더미(시군구 5 + 읍면동리 5 + 대지구분 1 + 본번 4 + 부번 4) */
function fakePnu(sgg: string, existing: string[]): string {
  if (existing.length && Math.random() < 0.7) return pick(existing);
  const dong = String(10 + rnd(30)).padStart(2, '0') + '0' + String(rnd(30)).padStart(2, '0');
  const bon = String(1 + rnd(900)).padStart(4, '0');
  const bu = String(rnd(5)).padStart(4, '0');
  return `${sgg}${dong}1${bon}${bu}`.slice(0, 19);
}

async function main() {
  const project = process.argv[2]?.trim();
  const type = process.argv[3]?.trim() || 'dev';
  if (!project || project.startsWith('--')) {
    console.error('usage: npx tsx scripts/seed-kras-demo-query-log.ts <project> [dev|demo|prod] [--apply|--clear]');
    process.exit(1);
  }
  const apply = process.argv.includes('--apply');
  const clear = process.argv.includes('--clear');
  const groups = Math.min(500, Math.max(1, Number(arg('groups')) || 200));
  const days = Math.min(90, Math.max(1, Number(arg('days')) || 15));

  if (type.toLowerCase() === 'prod') {
    console.error('prod 에는 더미 이력을 넣지 않습니다.');
    process.exit(1);
  }

  loadProjectEnv(project, type);
  const sgg = (process.env.SGG_CODE || '47770').slice(0, 5);
  const client = new pg.Client({
    host: process.env.DATABASE_HOST,
    port: process.env.DATABASE_PORT ? parseInt(process.env.DATABASE_PORT, 10) : 5432,
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    connectionTimeoutMillis: 20000,
  });
  await client.connect();
  console.log(`[${project}/${type}] ${process.env.DATABASE_HOST}/${process.env.DATABASE_NAME}`);

  try {
    if (clear) {
      const del = await client.query(`DELETE FROM land_linkage_query_log WHERE llq_group_key LIKE $1`, [
        `${GROUP_PREFIX}%`,
      ]);
      console.log(`삭제: ${del.rowCount ?? 0}건`);
      return;
    }

    const users = (
      await client.query(
        `SELECT usr_id, usr_name, ug_name FROM usr
         WHERE COALESCE(usr_is_del, false) = false
           AND lower(usr_id) <> 'su'
           AND COALESCE(btrim(usr_name), '') <> ''
         ORDER BY usr_id`
      )
    ).rows as Array<{ usr_id: string; usr_name: string; ug_name: string | null }>;
    if (!users.length) throw new Error('usr 에 사용할 사용자가 없습니다.');

    const pnuRows = await client.query(
      `SELECT DISTINCT llq_pnu FROM land_linkage_query_log
       WHERE llq_pnu IS NOT NULL AND length(llq_pnu) = 19 AND llq_group_key NOT LIKE $1 LIMIT 200`,
      [`${GROUP_PREFIX}%`]
    );
    const realPnus = pnuRows.rows.map((r) => String(r.llq_pnu));

    // 실제 적재 이력과 같은 값(업무 시스템 river = 하천행정 통합관리 시스템)
    const appSys = 'river';
    const appSysNm = '하천행정 통합관리 시스템';

    console.log(`사용자 ${users.length}명, 실제 PNU 재사용 후보 ${realPnus.length}건, 묶음 ${groups}개, 최근 ${days}일`);
    console.log('사용자 예:', users.slice(0, 5).map((u) => `${u.usr_id}/${u.usr_name}/${u.ug_name ?? '-'}`).join(', '));

    const now = Date.now();
    // 모든 사용자가 고르게 나오도록 섞은 순서로 순환 배정
    const shuffled = [...users].sort(() => Math.random() - 0.5);
    // 날짜별(0=오늘 … days-1) 균등 배정: 묶음 g 를 (g % days) 일 전 업무시간(08~19시)에 둔다
    const dayOrder = Array.from({ length: groups }, (_, i) => i % days).sort(() => Math.random() - 0.5);
    const rows: unknown[][] = [];
    for (let g = 0; g < groups; g++) {
      const u = shuffled[g % shuffled.length];
      // 접속페이지를 고르게 분산 + 사용자마다 회차(round)별로 다른 페이지를 쓰게 한다(gcd(3,7)=1 → 7회차까지 중복 없음)
      const round = Math.floor(g / shuffled.length);
      const chName = CHANNEL_ORDER[((g % shuffled.length) + 3 * round) % CHANNEL_ORDER.length];
      const c = pickWeighted(CHANNELS.filter((x) => x.channel === chName));
      const pnus = Array.from(new Set(Array.from({ length: c.pnuCount() }, () => fakePnu(sgg, realPnus))));
      const d = new Date(now);
      d.setDate(d.getDate() - dayOrder[g]);
      d.setHours(8 + rnd(12), rnd(60), rnd(60), 0);
      // 오늘 분은 현재 시각을 넘지 않게
      const at = d.getTime() > now ? new Date(now - rnd(60) * 60_000) : d;
      // 마스킹 스냅샷은 묶음 단위로 동일. 통합제어 ON 구간(MASK_FROM~MASK_TO일 전)은 전부 마스킹, 그 외는 약 12%만 마스킹
      const daysAgo = dayOrder[g];
      const inMaskWindow = daysAgo >= MASK_FROM && daysAgo <= MASK_TO;
      const piiMasked = inMaskWindow || Math.random() < 0.12;
      // 통합제어 ON(구간)은 소유자명만, KRAS 권한 회수(구간 밖)는 등록번호·주소까지 마스킹
      const maskOwnerNm = piiMasked;
      const maskWide = piiMasked && !inMaskWindow;
      const ip = `192.168.${100 + rnd(30)}.${10 + rnd(200)}`;
      const groupKey = `${GROUP_PREFIX}${at.getTime().toString(36)}-${g}`;
      for (const pnu of pnus) {
        for (const svcId of c.svcsPerPnu()) {
          const isKoreps = svcId.startsWith('KOREPS');
          const hasPii = PII_SVC.has(svcId);
          const callAt = new Date(at.getTime() + rnd(900));
          rows.push([
            groupKey,
            callAt.toISOString(),
            u.usr_id,
            ip,
            c.channel,
            isKoreps ? 'koreps' : 'kras',
            appSys,
            appSysNm,
            svcId,
            pnu,
            sgg,
            'ok',
            80 + rnd(420),
            200,
            okMessage(c.channel, svcId, maskOwnerNm, maskWide),
            hasPii,
            hasPii ? callAt.toISOString() : null,
            piiMasked,
          ]);
        }
      }
    }
    console.log(`생성 대상 ${rows.length}행 (더미)`);
    if (!apply) {
      console.log('미리보기만 했습니다. 반영하려면 --apply 를 붙이세요.');
      return;
    }

    await client.query('BEGIN');
    for (const r of rows) {
      await client.query(
        `INSERT INTO land_linkage_query_log
         (llq_group_key, llq_at, llq_user, llq_ip, llq_channel, llq_system, llq_app_sys, llq_app_sys_nm,
          llq_svc_id, llq_pnu, llq_sgg, llq_status, llq_ms, llq_http, llq_message,
          llq_has_pii, llq_pii_viewed_at, llq_pii_masked)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        r
      );
    }
    await client.query('COMMIT');
    console.log(`반영 완료: ${rows.length}행. 삭제는 --clear`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
