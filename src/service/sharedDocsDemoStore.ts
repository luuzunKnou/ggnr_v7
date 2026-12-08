/**
 * 공유자료함 시안 — "한글·엑셀로 바로 열기" 시연용 저장소 (#3590).
 * DB를 쓰지 않고 GGNR_DATA_DIR/shared_docs_demo/{파일id}/ 에 판별 파일과 meta.json만 둔다.
 * 열기 표(ticket)는 메모리에만 두고 12시간 뒤 버린다.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { NextRequest } from 'next/server'
import * as XLSX from 'xlsx'
import { getBasePath } from '@/lib/basePath'

export type DemoVersion = { no: number; date: string; by: string; size: string; file: string }
type Meta = { name: string; baseNo: number; versions: DemoVersion[] }
export type Ticket = { token: string; id: string; name: string; baseNo: number; by: string; created: number; helperSeen: boolean }

const TICKET_TTL_MS = 12 * 60 * 60 * 1000
const g = globalThis as unknown as { __sharedDocsTickets?: Map<string, Ticket> }
const tickets = (g.__sharedDocsTickets ??= new Map<string, Ticket>())

export const OPENABLE_EXT = ['.hwp', '.hwpx', '.xlsx', '.xls']

function rootDir(): string {
  return path.join(process.env.GGNR_DATA_DIR || 'd:/ggnr_data_dir', 'shared_docs_demo')
}

function safeId(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error('잘못된 파일 번호입니다.')
  return id
}

export function sizeText(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(n / 1024))}KB`
}

function nowText(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function readMeta(id: string): Promise<Meta | null> {
  try {
    return JSON.parse(await fs.readFile(path.join(rootDir(), safeId(id), 'meta.json'), 'utf8')) as Meta
  } catch {
    return null
  }
}

async function writeMeta(id: string, meta: Meta): Promise<void> {
  await fs.writeFile(path.join(rootDir(), safeId(id), 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
}

/** 시안 가짜 파일에 실제 내용이 없으면 예시 파일을 만들어 둔다 */
async function seed(id: string, name: string, baseNo: number): Promise<Meta> {
  const dir = path.join(rootDir(), safeId(id))
  await fs.mkdir(dir, { recursive: true })
  const ext = path.extname(name).toLowerCase()
  const target = path.join(dir, `seed${ext}`)
  if (ext === '.xlsx' || ext === '.xls') {
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([
      [name.replace(/\.[^.]+$/, '')],
      ['공유자료함 시안 예시 파일입니다. 고쳐서 저장하면 새 판으로 올라갑니다.'],
      [],
      ['번호', '항목', '수량', '비고'],
      [1, '예시 항목', 10, ''],
    ])
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
    await fs.writeFile(target, XLSX.write(wb, { type: 'buffer', bookType: ext === '.xls' ? 'xls' : 'xlsx' }) as Buffer)
  } else {
    // 한글 예시: 저장소에 있는 빈 양식 하나를 복사
    const formDir = path.join(process.cwd(), 'src', 'app', '(pages)', 'map', '_mapContents', 'road', 'roadDoc', 'file')
    const forms = (await fs.readdir(formDir)).filter((f) => f.toLowerCase().endsWith('.hwp'))
    if (!forms.length) throw new Error('예시 한글 파일이 없습니다.')
    await fs.copyFile(path.join(formDir, forms[0]), target)
  }
  const meta: Meta = { name, baseNo, versions: [] }
  await writeMeta(id, meta)
  return meta
}

async function latestPath(id: string, meta: Meta): Promise<string> {
  const dir = path.join(rootDir(), safeId(id))
  const last = meta.versions[meta.versions.length - 1]
  return path.join(dir, last ? last.file : `seed${path.extname(meta.name).toLowerCase()}`)
}

export function createTicket(p: { id: string; name: string; baseNo: number; by: string }): Ticket {
  const now = Date.now()
  for (const [k, t] of tickets) if (now - t.created > TICKET_TTL_MS) tickets.delete(k)
  const t: Ticket = { token: randomBytes(18).toString('base64url'), ...p, id: safeId(p.id), created: now, helperSeen: false }
  tickets.set(t.token, t)
  return t
}

export function getTicket(token: string): Ticket | null {
  const t = tickets.get(token)
  if (!t || Date.now() - t.created > TICKET_TTL_MS) return null
  return t
}

/** 도우미가 파일을 받을 때 */
export async function readLatest(t: Ticket): Promise<{ abs: string; name: string }> {
  t.helperSeen = true
  const meta = (await readMeta(t.id)) ?? (await seed(t.id, t.name, t.baseNo))
  return { abs: await latestPath(t.id, meta), name: meta.name }
}

/** 도우미가 저장된 파일을 올릴 때 → 새 판 */
export async function saveVersion(t: Ticket, body: Buffer): Promise<DemoVersion> {
  if (!body.length) throw new Error('빈 파일입니다.')
  const meta = (await readMeta(t.id)) ?? (await seed(t.id, t.name, t.baseNo))
  const no = meta.baseNo + meta.versions.length + 1
  const file = `v${no}${path.extname(meta.name).toLowerCase()}`
  await fs.writeFile(path.join(rootDir(), t.id, file), body)
  const ver: DemoVersion = { no, date: nowText(), by: t.by, size: sizeText(body.length), file }
  meta.versions.push(ver)
  await writeMeta(t.id, meta)
  return ver
}

export async function listVersions(id: string): Promise<DemoVersion[]> {
  return (await readMeta(id))?.versions ?? []
}

/** 도우미가 부를 서버 주소(게이트 뒤면 x-forwarded-* 우선) + basePath */
export function serverBase(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.nextUrl.protocol.replace(/:$/, '') || 'http'
  return `${proto}://${host}${getBasePath()}`
}
