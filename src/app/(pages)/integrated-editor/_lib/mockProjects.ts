/** 통합편집기 프로젝트 — UI 시안용 목업 데이터 (백엔드·DB 연동 없음, 새로고침 시 초기화) */
export type IntegratedEditorProject = {
  id: string;
  title: string;
  description: string;
  layerCount: number;
  owner: string;
  createdAt: string;
  updatedAt: string;
};

export const MOCK_PROJECTS: IntegratedEditorProject[] = [
  {
    id: 'mock-1',
    title: '어린이보호구역 정책현황',
    description: '어린이보호구역 + 통학로·CCTV·횡단보도 레이어 묶음',
    layerCount: 5,
    owner: '교통정책과',
    createdAt: '2026-10-20T09:12:00+09:00',
    updatedAt: '2026-11-03T16:40:00+09:00',
  },
  {
    id: 'mock-2',
    title: '공공데이터 시각화 - 노인복지시설',
    description: '경로당·복지관 위치와 도보 접근권역',
    layerCount: 3,
    owner: '복지정책과',
    createdAt: '2026-10-28T14:05:00+09:00',
    updatedAt: '2026-11-02T10:21:00+09:00',
  },
  {
    id: 'mock-3',
    title: '침수위험지역 관리',
    description: '침수흔적도·배수시설·우수관로 참조',
    layerCount: 4,
    owner: '안전정책과',
    createdAt: '2026-09-15T11:00:00+09:00',
    updatedAt: '2026-10-30T09:05:00+09:00',
  },
  {
    id: 'mock-4',
    title: '도시재생 사업구역',
    description: '사업구역 경계와 주요 거점시설',
    layerCount: 2,
    owner: '도시재생과',
    createdAt: '2026-08-02T15:30:00+09:00',
    updatedAt: '2026-10-11T13:48:00+09:00',
  },
];

export function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
