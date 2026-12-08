import {
  MOCK_ODOR_COMPLAINT_LINKS,
  type OdorComplaintHistoryMock,
  type OdorComplaintLinkMock,
  type OdorComplaintStatus,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { ODOR_ACTION_TYPE_OPTIONS } from './odorActionConfig'

const CIVIL = ODOR_ACTION_TYPE_OPTIONS[0]
const SURVEY = ODOR_ACTION_TYPE_OPTIONS[1]

/**
 * 조치내역 목업.
 * - 민원 조치: 민원 관리 목업(cp-1~6)마다 1건씩 연결. 제목·위치·상태·이력은 원 민원과 같다
 *   (연동 저장소가 저장 시 양쪽을 맞춘다).
 * - 현장 조사: 원 민원 없이 독립적으로 등록된 조사 건.
 * 실 연동 시 이 배열만 API 응답 변환으로 교체한다.
 */
const CIVIL_ACTIONS: OdorComplaintLinkMock[] = MOCK_ODOR_COMPLAINT_LINKS.map((c, i) => ({
  ...c,
  id: `ac-${i + 1}`,
  type: CIVIL,
  relatedComplaintId: c.id,
}))

function hist(
  key: number,
  date: string,
  user: string,
  state: OdorComplaintStatus,
  content: string
): OdorComplaintHistoryMock {
  return {
    compdKey: key,
    compdDate: date,
    compdCu: user,
    compdCt: '악취팀',
    compdCg: '환경과',
    compdState: state,
    compdContent: content,
  }
}

/** 현장 조사 — 민원인·연락처 없음 */
const SURVEY_ACTIONS: OdorComplaintLinkMock[] = [
  {
    id: 'ac-7',
    title: '장량동 공영주차장 일대 악취 농도 조사',
    emdNm: '장량동',
    status: '완료',
    type: SURVEY,
    receivedAt: '2026-11-24T10:00:00+09:00',
    dueAt: '2026-11-26T18:00:00+09:00',
    sensorLabel: '공영주차장',
    content: '맨홀 주변 야간 악취 재발 여부 확인. 측정 결과 주의 등급 이하로 확인됨.',
    locationNote: '장량동 공영주차장 인근',
    lon: 129.3702,
    lat: 36.0345,
    histories: [
      hist(7001, '2026-11-24', '홍길동', '접수', '정기 현장 조사 일정 등록.'),
      hist(7002, '2026-11-24', '홍길동', '처리중', '휴대용 측정기로 3개 지점 측정.'),
      hist(7003, '2026-11-25', '홍길동', '완료', '농도 정상 범위. 추가 조치 불필요.'),
    ],
  },
  {
    id: 'ac-8',
    title: '양덕동 시장 일대 하수구 악취 원인 조사',
    emdNm: '양덕동',
    status: '처리중',
    type: SURVEY,
    receivedAt: '2026-11-25T09:30:00+09:00',
    dueAt: '2026-11-28T18:00:00+09:00',
    sensorLabel: '순자수산',
    content: '야간 악취 민원 다발 구간. 우수토실·하수관로 점검 병행.',
    locationNote: '양덕동 시장 일대',
    lon: 129.3679,
    lat: 36.0369,
    histories: [
      hist(7011, '2026-11-25', '김담당', '접수', '민원 다발 구간 현장 조사 착수 결정.'),
      hist(7012, '2026-11-26', '김담당', '처리중', '하수관로 CCTV 조사 의뢰, 시료 채취.'),
    ],
  },
  {
    id: 'ac-9',
    title: '죽도시장 뒷골목 악취 현장 확인',
    emdNm: '죽도동',
    status: '접수',
    type: SURVEY,
    receivedAt: '2026-11-26T08:40:00+09:00',
    dueAt: '2026-11-28T12:00:00+09:00',
    content: '상가 뒷골목 배수구 주변 악취 확인 요청.',
    locationNote: '죽도시장 인근',
    lon: 129.3661,
    lat: 36.0291,
    histories: [hist(7021, '2026-11-26', '박담당', '접수', '현장 조사 접수. 일정 조율 중.')],
  },
  {
    id: 'ac-10',
    title: '흥해읍 중앙로 맨홀 점검 조사',
    emdNm: '흥해읍',
    status: '완료',
    type: SURVEY,
    receivedAt: '2026-11-23T13:20:00+09:00',
    dueAt: '2026-11-25T18:00:00+09:00',
    sensorLabel: '선산회식당',
    content: '맨홀 뚜껑 개방 의심 구간 일제 점검. 3곳 복구 확인.',
    locationNote: '흥해읍 중앙로',
    lon: 129.3685,
    lat: 36.0359,
    histories: [
      hist(7031, '2026-11-23', '이담당', '접수', '맨홀 일제 점검 계획 등록.'),
      hist(7032, '2026-11-24', '이담당', '처리중', '중앙로 맨홀 12곳 점검.'),
      hist(7033, '2026-11-25', '이담당', '완료', '뚜껑 이탈 3곳 복구. 결과 보고서 첨부.'),
    ],
  },
  {
    id: 'ac-11',
    title: '우창동 주거단지 하수 악취 정밀 조사',
    emdNm: '우창동',
    status: '지연',
    type: SURVEY,
    receivedAt: '2026-11-23T15:00:00+09:00',
    dueAt: '2026-11-25T18:00:00+09:00',
    content: '아파트 인근 반복 악취. 측정 장비 대기로 조사 지연.',
    locationNote: '우창동 주거단지',
    lon: 129.3718,
    lat: 36.0522,
    histories: [
      hist(7041, '2026-11-23', '정담당', '접수', '정밀 조사 요청 접수.'),
      hist(7042, '2026-11-24', '정담당', '처리중', '1차 측정 실시, 2차 측정 예정.'),
      hist(7043, '2026-11-26', '정담당', '지연', '장비 수급 지연으로 2차 측정 미실시.'),
    ],
  },
  {
    id: 'ac-12',
    title: '환호동 영일대 해안 산책로 악취 조사',
    emdNm: '환호동',
    status: '접수',
    type: SURVEY,
    receivedAt: '2026-11-26T10:15:00+09:00',
    dueAt: '2026-11-29T18:00:00+09:00',
    content: '관광객 이용 구간 맨홀 악취. 주말 전 현장 확인 예정.',
    locationNote: '영일대 해안 산책로',
    lon: 129.3802,
    lat: 36.0609,
    histories: [hist(7051, '2026-11-26', '한담당', '접수', '현장 조사 접수.')],
  },
  {
    id: 'ac-13',
    title: '양덕동 정기 순찰 — 저감설비 가동 상태 확인',
    emdNm: '양덕동',
    status: '완료',
    type: SURVEY,
    receivedAt: '2026-11-22T09:00:00+09:00',
    dueAt: '2026-11-22T18:00:00+09:00',
    sensorLabel: '순자수산',
    content: '저감설비 가동·소모품 상태 정기 확인. 이상 없음.',
    locationNote: '양덕동 저감설비 설치 지점',
    lon: 129.3684,
    lat: 36.0364,
    histories: [
      hist(7061, '2026-11-22', '김담당', '접수', '정기 순찰 등록.'),
      hist(7062, '2026-11-22', '김담당', '처리중', '설비 가동·필터 상태 점검.'),
      hist(7063, '2026-11-22', '김담당', '완료', '이상 없음.'),
    ],
  },
  {
    id: 'ac-14',
    title: '장량동 인근 하수관로 접합부 악취 조사',
    emdNm: '장량동',
    status: '처리중',
    type: SURVEY,
    receivedAt: '2026-11-26T11:00:00+09:00',
    dueAt: '2026-11-29T18:00:00+09:00',
    sensorLabel: '공영주차장',
    content: '경보 반복 발생 지점 인근 접합부 누수·역류 여부 확인.',
    locationNote: '장량동 하수관로 접합부',
    lon: 129.3695,
    lat: 36.0338,
    histories: [
      hist(7071, '2026-11-26', '홍길동', '접수', '경보 반복 지점 조사 착수.'),
      hist(7072, '2026-11-27', '홍길동', '처리중', '접합부 육안·가스 측정 진행.'),
    ],
  },
]

export const MOCK_ODOR_ACTION_ITEMS: OdorComplaintLinkMock[] = [
  ...CIVIL_ACTIONS,
  ...SURVEY_ACTIONS,
]
