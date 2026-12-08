/** 공유자료함 — 화면 시안용 가짜 데이터·타입 (서버·DB 연결 없음, 새로고침하면 처음으로 돌아감) */

export const SHARED_DOCS_OPENED_KEY = 'sharedDocs'

export const ME = { name: '홍길동', dept: '상하수도사업소' }

export type FolderKind = 'work' | 'dept' | 'shared' | 'trash'

export type DocFolder = {
  id: string
  parentId: string | null
  name: string
  kind: FolderKind
  /** 업무 자료함의 담당자 */
  owner?: string
  /** 업무 진행 상태(인수인계용) */
  status?: string
  pending?: string
}

export type DocVersion = {
  no: number
  date: string
  by: string
  memo: string
  size: string
}

export type DocFile = {
  id: string
  folderId: string
  name: string
  versions: DocVersion[]
  /** 연결된 위치(시설) 설명 */
  location?: { label: string; count: number }
  /** 온나라 결재문서 연결(파일 대신 번호만) */
  approvalNo?: string
  /** 지금 내려받아 고치는 사람 */
  editingBy?: string
  deleted?: string
  /** 폴더형(사진 묶음) */
  photoCount?: number
}

export type Perm = 'edit' | 'view' | 'none'
export type PermRow = { target: string; perm: Perm; external?: boolean }

export const INITIAL_FOLDERS: DocFolder[] = [
  { id: 'w', parentId: null, name: '업무 자료함', kind: 'work' },
  {
    id: 'w1',
    parentId: 'w',
    name: '하수관로 정비사업 2026',
    kind: 'work',
    owner: '홍길동',
    status: '공사 중',
    pending: '3공구 민원 1건 남음',
  },
  { id: 'w1a', parentId: 'w1', name: '설계', kind: 'work' },
  { id: 'w1b', parentId: 'w1', name: '공사', kind: 'work' },
  { id: 'w1c', parentId: 'w1', name: '준공', kind: 'work' },
  { id: 'w1d', parentId: 'w1', name: '민원', kind: 'work' },
  {
    id: 'w2',
    parentId: 'w',
    name: '상수관망 유지관리',
    kind: 'work',
    owner: '홍길동',
    status: '상시',
    pending: '누수 신고 2건 처리 중',
  },
  { id: 'w2a', parentId: 'w2', name: '누수 보수', kind: 'work' },
  { id: 'w2b', parentId: 'w2', name: '관망도 갱신', kind: 'work' },
  {
    id: 'w3',
    parentId: 'w',
    name: '배수지 개량공사',
    kind: 'work',
    owner: '이주무',
    status: '설계 중',
    pending: '-',
  },
  { id: 'd', parentId: null, name: '부서 공용', kind: 'dept' },
  { id: 'd1', parentId: 'd', name: '시설물 대장 자료', kind: 'dept' },
  { id: 'd2', parentId: 'd', name: '지침·양식', kind: 'dept' },
  { id: 's', parentId: null, name: '다른 부서 공유받음', kind: 'shared' },
  { id: 's1', parentId: 's', name: '건설과 · 소규모 공공시설 정비 2026', kind: 'shared' },
  { id: 't', parentId: null, name: '휴지통 (30일 보관)', kind: 'trash' },
]

const v = (no: number, date: string, by: string, memo: string, size: string): DocVersion => ({
  no,
  date,
  by,
  memo,
  size,
})

export const INITIAL_FILES: DocFile[] = [
  {
    id: 'f1',
    folderId: 'w1a',
    name: '실시설계도.dwg',
    versions: [
      v(1, '2026-10-15 10:00', '홍길동', '최초', '18.2MB'),
      v(2, '2026-10-30 11:20', '홍길동', '측량 결과 반영', '18.9MB'),
      v(3, '2026-11-10 17:02', '홍길동', '2공구 추가', '21.4MB'),
      v(4, '2026-11-25 09:30', '이주무', '감리 지적 반영', '21.7MB'),
      v(5, '2026-12-02 14:10', '김담당', '3공구 관경 변경 반영', '22.0MB'),
    ],
    location: { label: '3공구 하수관로 12건', count: 12 },
    editingBy: '이주무',
  },
  {
    id: 'f2',
    folderId: 'w1a',
    name: '물량산출서.xlsx',
    versions: [
      v(1, '2026-10-20 15:00', '홍길동', '최초', '412KB'),
      v(2, '2026-11-12 10:11', '이주무', '2공구 물량 추가', '455KB'),
      v(3, '2026-11-28 16:40', '이주무', '관경 변경 단가 반영', '461KB'),
    ],
  },
  {
    id: 'f3',
    folderId: 'w1a',
    name: '설계설명서.hwp',
    versions: [v(1, '2026-10-18 09:12', '홍길동', '최초', '1.2MB'), v(2, '2026-11-26 13:05', '홍길동', '감리 의견 반영', '1.3MB')],
  },
  {
    id: 'f4',
    folderId: 'w1a',
    name: '실시설계 승인',
    versions: [v(1, '2026-10-14 17:00', '홍길동', '결재 완료', '-')],
    approvalNo: '상하수도사업소-1234',
  },
  {
    id: 'f5',
    folderId: 'w1b',
    name: '현장사진_3공구',
    versions: [v(1, '2026-12-01 18:20', '김담당', '12월 1주 사진', '96MB')],
    photoCount: 41,
    location: { label: '맨홀 4건', count: 4 },
  },
  {
    id: 'f6',
    folderId: 'w1b',
    name: '착공계.hwp',
    versions: [v(1, '2026-10-15 10:30', '홍길동', '최초', '210KB')],
  },
  {
    id: 'f7',
    folderId: 'w1b',
    name: '공정표.xlsx',
    versions: [v(1, '2026-10-16 09:00', '홍길동', '최초', '88KB'), v(2, '2026-11-30 17:45', '김담당', '12월 공정 갱신', '91KB')],
  },
  {
    id: 'f8',
    folderId: 'w1d',
    name: '민원_누수_읍내리.hwp',
    versions: [v(1, '2026-11-01 09:40', '홍길동', '접수', '64KB'), v(2, '2026-11-03 16:00', '홍길동', '처리 결과 추가', '71KB')],
    location: { label: '하수관로 SP-2026-0312', count: 1 },
  },
  {
    id: 'f9',
    folderId: 'w2a',
    name: '누수보수_대장.xlsx',
    versions: [
      v(1, '2026-01-05 10:00', '홍길동', '2026년 대장 시작', '120KB'),
      v(2, '2026-11-29 11:22', '홍길동', '11월 보수 12건 추가', '188KB'),
    ],
  },
  {
    id: 'f10',
    folderId: 'w2b',
    name: '상수관망도_2026.shp(zip)',
    versions: [v(1, '2026-06-30 18:00', '홍길동', '상반기 갱신', '34MB'), v(2, '2026-11-20 17:00', '홍길동', '신규 관로 3건 반영', '35MB')],
    location: { label: '상수관로 전체', count: 1 },
  },
  {
    id: 'f11',
    folderId: 'w3',
    name: '배수지_기본계획.hwp',
    versions: [v(1, '2026-11-11 10:00', '이주무', '최초', '2.1MB')],
  },
  {
    id: 'f12',
    folderId: 'd1',
    name: '상수도_시설물대장_양식.xlsx',
    versions: [v(1, '2025-03-02 09:00', '박선임', '최초', '76KB'), v(2, '2026-02-10 14:00', '이주무', '항목 2개 추가', '79KB')],
  },
  {
    id: 'f13',
    folderId: 'd2',
    name: '상하수도_업무처리지침_2026.pdf',
    versions: [v(1, '2026-01-02 09:00', '박선임', '최초', '3.4MB')],
  },
  {
    id: 'f14',
    folderId: 's1',
    name: '소규모시설_정비대상_목록.xlsx',
    versions: [v(1, '2026-11-18 15:20', '최건설', '건설과 공유', '140KB')],
    location: { label: '세천 7건', count: 7 },
  },
  {
    id: 'f15',
    folderId: 'w1a',
    name: '실시설계도_최종_수정.dwg',
    versions: [v(1, '2026-09-30 17:00', '홍길동', '옛 PC에서 옮김', '17.9MB')],
    deleted: '2026-12-01',
  },
]

export const INITIAL_PERMS: Record<string, PermRow[]> = {
  w1: [
    { target: '상하수도사업소 (전원)', perm: 'edit' },
    { target: '건설과', perm: 'view' },
    { target: '감리단 (외부 계정)', perm: 'none', external: true },
  ],
}

export const DEFAULT_PERMS: PermRow[] = [
  { target: '상하수도사업소 (전원)', perm: 'edit' },
  { target: '건설과', perm: 'none' },
]

export const STAFF = ['홍길동', '이주무', '김담당', '박후임', '박선임']

/** 지도에서 고를 수 있는 시설 예시(위치 연결 화면용) */
export const SAMPLE_FACILITIES = [
  { id: 'SP-2026-0310', kind: '하수관로', desc: 'D300 · 2019 설치' },
  { id: 'SP-2026-0311', kind: '하수관로', desc: 'D300 · 2019 설치' },
  { id: 'SP-2026-0312', kind: '하수관로', desc: 'D300 · 2019 설치' },
  { id: 'MH-0457', kind: '맨홀', desc: '원형 · 2019 설치' },
  { id: 'MH-0458', kind: '맨홀', desc: '원형 · 2019 설치' },
  { id: 'WP-1120', kind: '상수관로', desc: 'D150 · 2008 설치' },
]

export function latest(f: DocFile): DocVersion {
  return f.versions[f.versions.length - 1]
}

/** 같은 자료인지 판단할 때 쓰는 이름 정리: 최종·수정·날짜·괄호·판 번호를 뺀다 */
export function normalizeDocName(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : ''
  let base = dot > 0 ? name.slice(0, dot) : name
  base = base
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/(진짜)?최종|수정본?|사본|복사본|final|copy/gi, '')
    .replace(/_?v\d+/gi, '')
    .replace(/\d{4}[-.]?\d{2}[-.]?\d{2}|\d{6,8}/g, '')
    .replace(/[\s_\-.]+/g, '')
    .toLowerCase()
  return base + ext
}

export function nowText(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function fileIcon(name: string, photo?: boolean): string {
  if (photo) return '🖼'
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (['dwg', 'dxf'].includes(ext)) return '📐'
  if (['xlsx', 'xls', 'csv'].includes(ext)) return '📊'
  if (['hwp', 'hwpx', 'doc', 'docx'].includes(ext)) return '📝'
  if (ext === 'pdf') return '📕'
  if (name.includes('shp')) return '🗺'
  return '📄'
}
